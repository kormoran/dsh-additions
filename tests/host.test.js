import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import {
  INFO_PATH,
  MOVE_PATH,
  MoveError,
  PREFLIGHT_PATH,
  VERSION,
  apply,
  buildHeader,
  createMoveEngine,
  pathsEqual,
  performMove,
  preflightMove,
  rehomeEnvironment,
  reidentifyDeliveryMarkers,
} from '../lib/index.js'
import { cleanupClone } from '../lib/move.js'
import { SOUND_PATH } from '../lib/sounds.js'
import { STATS_PATH } from '../lib/workspace-stats.js'

/**
 * In-memory stand-in for the persistence seam. It enforces the same
 * contiguity rule and the same in-process visibility of a created session.
 */
class MemoryPersistence {
  constructor() {
    this.sessions = new Map()
  }

  async create(header, options) {
    if (this.sessions.has(header.id)) throw new Error(`session ${header.id} already exists`)
    const record = {
      header: structuredClone(header),
      events: [],
      flushed: false,
      inheritedEventCount: options?.inheritedEventCount ?? 0,
    }
    this.sessions.set(header.id, record)
    return this.#handle(record, 'write')
  }

  async open(id, access) {
    const record = this.sessions.get(id)
    if (record === undefined) throw new Error(`session ${id} not found`)
    return this.#handle(record, access)
  }

  #handle(record, access) {
    return {
      id: record.header.id,
      header: record.header,
      inheritedEventCount: record.inheritedEventCount,
      access,
      read: async (offset = 0) => ({ eventState: 'detached', events: record.events.slice(offset) }),
      append: async (batch) => {
        const next = record.events.length
        batch.forEach((event, index) => {
          if (event.seq !== next + index) throw new Error(`non-contiguous batch at seq ${event.seq}`)
        })
        record.events.push(...batch.map((event) => structuredClone(event)))
      },
      flush: async () => {
        record.flushed = true
      },
      close: async () => {},
    }
  }

  async stat(id) {
    const record = this.sessions.get(id)
    if (record === undefined) return undefined
    return {
      header: record.header,
      revision: 'rev',
      eventCount: record.events.length,
      ...(record.flushed ? { location: { kind: 'jsonl', path: `<memory>/${id}` } } : {}),
    }
  }

  async list() {
    return [...this.sessions.values()].map((record) => ({ header: record.header }))
  }
}

/**
 * In-memory stand-in for the `sessionData` service of DSH 0.3.0: creation takes
 * the caller's metadata and seed, opening returns a read-only view of the log.
 * It writes through the same {@link MemoryPersistence} records the tests
 * inspect, so a clone is visible from both seams.
 */
class MemorySessionData {
  /** @param persistence - the backing store the data writes through. */
  constructor(persistence) {
    this.persistence = persistence
  }

  /**
   * @param target - a Session id, or a complete header.
   * @param metaOrOptions - header metadata for the id form, options for the header form.
   * @param maybeOptions - seed and inherited cut for the id form.
   * @returns the writable data.
   */
  async create(target, metaOrOptions, maybeOptions) {
    const byId = typeof target === 'string'
    const header = byId
      ? { version: 4, id: target, createdAt: Date.now(), isSeeded: false, ...(metaOrOptions ?? {}) }
      : structuredClone(target)
    const options = (byId ? maybeOptions : metaOrOptions) ?? {}
    if (this.persistence.sessions.has(header.id)) {
      throw Object.assign(new Error(`session ${header.id} already exists`), {
        name: 'SessionAlreadyExistsError',
        sessionId: header.id,
      })
    }
    const record = {
      header,
      events: structuredClone(options.seed ?? []),
      flushed: false,
      inheritedEventCount: Number(options.inheritedEventCount ?? 0),
    }
    this.persistence.sessions.set(header.id, record)
    return {
      header: record.header,
      inheritedEventCount: record.inheritedEventCount,
      append: async (batch) => {
        record.events.push(...structuredClone(batch))
      },
      readEvents: async () => structuredClone(record.events),
      snapshotEvents: () => record.events,
      flush: async () => {
        record.flushed = true
      },
      close: async () => {},
    }
  }

  /**
   * @param id - stored Session identity.
   * @param options - `{ mode }` access options.
   * @returns the read-only data view.
   */
  async open(id, options) {
    const record = this.persistence.sessions.get(id)
    if (record === undefined) {
      throw Object.assign(new Error(`session ${id} not found`), {
        name: 'SessionPersistenceNotFoundError',
        sessionId: id,
      })
    }
    return {
      header: record.header,
      inheritedEventCount: record.inheritedEventCount,
      seq: record.events.length,
      mode: options?.mode,
      readEvents: async () => structuredClone(record.events),
      snapshotEvents: () => record.events,
    }
  }
}

/**
 * Registry stand-in over real directories: symbols resolve through `realpath`
 * like the shipped registry, and attaching records the accounted id.
 */
class FakeRegistry {
  constructor() {
    this.records = new Map()
    this.environmentDirs = new Map()
    this.archived = []
    this.archiveError = undefined
    this.environments = {
      get: (id) => {
        const path = this.environmentDirs.get(id)
        return path === undefined ? undefined : { id, resources: [{ kind: 'dir', path }], createdAt: '', updatedAt: '' }
      },
      require: (id) => {
        const environment = this.environments.get(id)
        if (environment === undefined) throw new Error(`unknown environment ${id}`)
        return environment
      },
      mainDirectory: (id) => this.environments.require(id).resources[0].path,
      setResources: async () => {
        throw new Error('not implemented in the fake')
      },
      unavailable: async () => [],
    }
  }

  get(id) {
    return [...this.records.values()].find((workspace) => workspace.id === id)
  }

  list() {
    return [...this.records.values()]
  }

  async resolveByPath(path) {
    const info = await stat(path)
    if (!info.isDirectory()) throw new Error('ENOTDIR')
    return this.records.get(await realpath(path))
  }

  async create(path) {
    const canonical = await realpath(path)
    if (this.records.has(canonical)) return this.records.get(canonical)
    const environmentId = `env-${this.environmentDirs.size + 1}`
    const workspace = {
      id: `ws-${this.records.size + 1}`,
      defaultEnvironmentId: environmentId,
      title: canonical.split(/[\\/]/u).pop() || canonical,
      sessionIds: [],
      attachSession: async (sessionId) => {
        const id = String(sessionId)
        if (workspace.sessionIds.some((owned) => String(owned) === id)) return
        for (const other of this.records.values()) {
          if (other !== workspace && other.sessionIds.some((owned) => String(owned) === id)) {
            throw new Error(`session ${id} is already owned by workspace "${other.id}"`)
          }
        }
        workspace.sessionIds.push(sessionId)
      },
    }
    this.environmentDirs.set(environmentId, canonical)
    this.records.set(canonical, workspace)
    return workspace
  }

  async findByMainDirectory(path) {
    const workspace = this.records.get(await realpath(path))
    return workspace === undefined ? [] : [workspace]
  }

  resolveBySession(sessionId) {
    return [...this.records.values()].find((workspace) =>
      workspace.sessionIds.some((owned) => String(owned) === String(sessionId)),
    )
  }

  async archiveSession(sessionId, options) {
    if (this.archiveError !== undefined) throw this.archiveError
    this.archived.push({ sessionId, options })
  }
}

/**
 * @param seq - event sequence number.
 * @returns one durable-looking event.
 */
function event(seq) {
  return { type: 'user/message', seq, time: 1_700_000_000_000 + seq, data: { text: `message ${seq}` } }
}

/**
 * Build a host-context stand-in over the two fakes.
 * @param options - source sessions to install.
 * @returns the context, its parts, and a directory helper.
 */
async function harness(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'additions-'))
  const sourceDir = join(root, 'source-project')
  const targetDir = join(root, 'target-project')
  await mkdir(sourceDir, { recursive: true })
  await mkdir(targetDir, { recursive: true })

  const persistence = new MemoryPersistence()
  const sessionData = new MemorySessionData(persistence)
  const registry = new FakeRegistry()
  const live = new Map()

  const ctx = {
    sessions: {
      get: (id) => live.get(id),
      list: () => [...live.values()],
    },
    sessionData,
    sessionPersistence: persistence,
    workspaceRegistry: registry,
    logger: { warn() {} },
    // The activity waterfall is what the registry's archive admission uses;
    // tests declare the reported families per case.
    waterfall: (name, request, next) => Promise.resolve(options.activity ?? next?.() ?? []),
  }

  const sourceWorkspace = await registry.create(sourceDir)
  const targetWorkspace = await registry.create(targetDir)

  if (options.live) {
    const { header, events } = options.live
    const fullHeader = {
      version: 4,
      id: 'session-live',
      createdAt: 1,
      cwd: sourceDir,
      isSeeded: false,
      ...header,
    }
    live.set(fullHeader.id, {
      id: fullHeader.id,
      header: fullHeader,
      inheritedEventCount: options.live.inheritedEventCount ?? 0,
      snapshotEvents: () => events,
    })
    sourceWorkspace.sessionIds.push(fullHeader.id)
  }

  if (options.stored) {
    const { header, events } = options.stored
    const fullHeader = {
      version: 4,
      id: 'session-cold',
      createdAt: 1,
      cwd: sourceDir,
      isSeeded: false,
      ...header,
    }
    const record = {
      header: fullHeader,
      events: events.map((item) => structuredClone(item)),
      flushed: true,
      inheritedEventCount: options.stored.inheritedEventCount ?? 0,
    }
    persistence.sessions.set(fullHeader.id, record)
    sourceWorkspace.sessionIds.push(fullHeader.id)
  }

  return {
    ctx,
    persistence,
    sessionData,
    registry,
    live,
    root,
    sourceDir,
    targetDir,
    sourceWorkspace,
    targetWorkspace,
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
}

test('moving a live chat writes a new persisted log under the target workspace', async () => {
  const parts = await harness({
    live: { header: { id: 'session-live', agentPreset: 'standard' }, events: [event(0), event(1), event(2)] },
  })
  try {
    const result = await performMove(parts.ctx, { archiveSource: true }, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })

    assert.match(result.sessionId, /^session-[0-9a-f-]{36}$/u)
    assert.equal(result.workspacePath, await realpath(parts.targetDir))
    assert.equal(result.events, 3)
    assert.equal(result.archived, true)
    assert.equal(result.validated, true)

    const stored = await parts.persistence.stat(result.sessionId)
    assert.ok(stored, 'the clone is visible through persistence')
    assert.equal(stored.header.cwd, await realpath(parts.targetDir))
    assert.equal(stored.header.isSeeded, false)
    assert.equal(stored.header.agentPreset, 'standard')
    assert.deepEqual(
      parts.persistence.sessions.get(result.sessionId).events.map((item) => item.seq),
      [0, 1, 2],
    )

    assert.deepEqual(parts.targetWorkspace.sessionIds, [result.sessionId])
    assert.deepEqual(parts.registry.archived, [{ sessionId: 'session-live', options: { stopActivity: true } }])
  } finally {
    await parts.cleanup()
  }
})

test('a fork-derived chat stays seeded so its copied end-seed marker remains valid', async () => {
  const marker = { type: 'session/end-seed', seq: 3, time: 4, data: { inherited: true } }
  const parts = await harness({
    live: {
      header: { isSeeded: true },
      inheritedEventCount: 3,
      events: [event(0), event(1), event(2), marker],
    },
  })
  try {
    const result = await performMove(parts.ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    const record = parts.persistence.sessions.get(result.sessionId)
    assert.equal(record.header.isSeeded, true)
    assert.equal(record.inheritedEventCount, 3)
    assert.equal(record.events.at(-1).type, 'session/end-seed')
  } finally {
    await parts.cleanup()
  }
})

test('moving a cold chat reads its log through Session data without write ownership', async () => {
  const parts = await harness({ stored: { events: [event(0), event(1)] } })
  try {
    const opened = []
    const originalOpen = parts.sessionData.open.bind(parts.sessionData)
    parts.sessionData.open = async (id, options) => {
      opened.push({ id, mode: options?.mode })
      return originalOpen(id, options)
    }

    const result = await performMove(parts.ctx, { archiveSource: false }, {
      sessionId: 'session-cold',
      workspaceId: parts.targetWorkspace.id,
    })

    assert.equal(opened[0].id, 'session-cold')
    assert.equal(opened[0].mode, 'read')
    assert.ok(opened.length >= 2, 'the clone is re-opened for validation')
    assert.equal(result.source.live, false)
    assert.equal(result.events, 2)
    assert.equal(result.archived, false)
    assert.equal(parts.registry.archived.length, 0)
  } finally {
    await parts.cleanup()
  }
})

test('a Cordis-like context refuses an uninjected service without breaking the move', async () => {
  const parts = await harness({ live: { events: [event(0), event(1)] } })
  try {
    // Cordis throws on a direct read of a service the plugin does not inject;
    // the optional persistence lookup must go through ctx.get instead.
    const cordisLike = {
      sessions: parts.ctx.sessions,
      sessionData: parts.ctx.sessionData,
      workspaceRegistry: parts.ctx.workspaceRegistry,
      logger: { warn() {} },
      get: (name) => (name === 'sessionPersistence' ? parts.persistence : undefined),
    }
    Object.defineProperty(cordisLike, 'sessionPersistence', {
      get() {
        throw new Error('cannot get property "sessionPersistence" without inject')
      },
    })

    const result = await performMove(cordisLike, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    assert.match(result.sessionId, /^session-/u)
    assert.ok(await parts.persistence.stat(result.sessionId), 'the clone was written')
  } finally {
    await parts.cleanup()
  }
})

test('the move checkpoints the clone so its title reaches the list', async () => {
  const parts = await harness({ live: { events: [event(0), event(1)] } })
  try {
    const wrote = []
    const ctx = {
      sessions: {
        ...parts.ctx.sessions,
        prepare: (data, options) => {
          // DSH 0.4.0-rc.1 appends a seed-boundary marker to a non-empty seed.
          const record = parts.persistence.sessions.get(data.header.id)
          record.events.push({
            type: 'session/end-seed',
            seq: record.events.length,
            time: 1_700_000_000_999,
            data: {},
          })
          return { id: data.header.id, mode: options.mode, data }
        },
      },
      sessionData: parts.ctx.sessionData,
      workspaceRegistry: parts.ctx.workspaceRegistry,
      logger: { warn() {} },
      get: (name) =>
        name === 'sessionProjectionCache'
          ? {
              write: async (session) => {
                wrote.push(session)
              },
            }
          : undefined,
    }

    const result = await performMove(ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    assert.equal(wrote.length, 1, 'the clone checkpoint was written')
    assert.equal(wrote[0].id, result.sessionId)
    assert.equal(wrote[0].mode, 'create')
    assert.equal(result.events, 2, 'the receipt counts the source events')
    const stored = parts.persistence.sessions.get(result.sessionId)
    assert.equal(stored.events.at(-1).type, 'session/end-seed', 'the store marker is validated and kept')
    assert.equal(stored.events.length, 3)
  } finally {
    await parts.cleanup()
  }
})

test('a failing checkpoint write does not fail the move', async () => {
  const parts = await harness({ live: { events: [event(0), event(1)] } })
  try {
    const ctx = {
      sessions: {
        ...parts.ctx.sessions,
        prepare: (data, options) => ({ id: data.header.id, mode: options.mode, data }),
      },
      sessionData: parts.ctx.sessionData,
      workspaceRegistry: parts.ctx.workspaceRegistry,
      logger: { warn() {} },
      get: (name) =>
        name === 'sessionProjectionCache'
          ? {
              write: async () => {
                throw new Error('cache unavailable')
              },
            }
          : undefined,
    }

    const result = await performMove(ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    assert.match(result.sessionId, /^session-/u)
    assert.ok(await parts.persistence.stat(result.sessionId))
  } finally {
    await parts.cleanup()
  }
})

test('an unregistered target directory is adopted as a new workspace', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    const fresh = join(parts.root, 'fresh-project')
    await mkdir(fresh)
    const result = await performMove(parts.ctx, {}, { sessionId: 'session-live', targetPath: fresh })
    assert.equal(result.workspacePath, await realpath(fresh))
    const workspace = await parts.registry.resolveByPath(fresh)
    assert.deepEqual(workspace.sessionIds, [result.sessionId])
  } finally {
    await parts.cleanup()
  }
})

test('a move inside the current workspace is refused', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.sourceWorkspace.id }),
      (error) => error instanceof MoveError && error.code === 'same-workspace',
    )
    assert.equal(parts.persistence.sessions.size, 0, 'nothing was written')
  } finally {
    await parts.cleanup()
  }
})

test('subagent sessions and blank sessions are refused', async () => {
  const subagent = await harness({ live: { header: { origin: 'subagent' }, events: [event(0)] } })
  try {
    await assert.rejects(
      performMove(subagent.ctx, {}, { sessionId: 'session-live', workspaceId: subagent.targetWorkspace.id }),
      (error) => error instanceof MoveError && error.code === 'subagent-session',
    )
  } finally {
    await subagent.cleanup()
  }

  const blank = await harness({ live: { events: [] } })
  try {
    await assert.rejects(
      performMove(blank.ctx, {}, { sessionId: 'session-live', workspaceId: blank.targetWorkspace.id }),
      (error) => error instanceof MoveError && error.code === 'empty-session',
    )
  } finally {
    await blank.cleanup()
  }
})

test('unknown sessions, workspaces, and relative paths are refused with codes', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    const cases = [
      [{ sessionId: 'session-missing', workspaceId: parts.targetWorkspace.id }, 'session-not-found'],
      [{ sessionId: 'session-live', workspaceId: 'ws-missing' }, 'workspace-not-found'],
      [{ sessionId: 'session-live', targetPath: 'relative/dir' }, 'relative-path'],
      [{ sessionId: 'session-live' }, 'missing-target'],
      [{}, 'missing-session'],
    ]
    for (const [input, code] of cases) {
      await assert.rejects(
        performMove(parts.ctx, {}, input),
        (error) => error instanceof MoveError && error.code === code,
        `expected ${code} for ${JSON.stringify(input)}`,
      )
    }
  } finally {
    await parts.cleanup()
  }
})

test('refusals carry a stable code, an English fallback and placeholder details', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-missing', workspaceId: parts.targetWorkspace.id }),
      (error) =>
        error instanceof MoveError &&
        error.code === 'session-not-found' &&
        error.details?.sessionId === 'session-missing' &&
        /was not found/u.test(error.message),
    )
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', targetPath: 'relative/dir' }),
      (error) =>
        error instanceof MoveError &&
        error.code === 'relative-path' &&
        error.details?.path === 'relative/dir',
    )
  } finally {
    await parts.cleanup()
  }
})

test('keepOriginal and archiveSource:false both leave the source visible', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    const kept = await performMove(parts.ctx, { archiveSource: true }, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
      keepOriginal: true,
    })
    assert.equal(kept.archived, false)

    const second = await performMove(parts.ctx, { archiveSource: false }, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    assert.equal(second.archived, false)
    assert.equal(parts.registry.archived.length, 0)
  } finally {
    await parts.cleanup()
  }
})

test('a refused archive does not fail the move', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    parts.registry.archiveError = new Error('session is running')
    const result = await performMove(parts.ctx, { archiveSource: true }, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    assert.equal(result.archived, false)
    assert.equal(result.archiveError, 'session is running')
    assert.ok(await parts.persistence.stat(result.sessionId))
  } finally {
    await parts.cleanup()
  }
})

test('a failed workspace attachment reports the created clone id', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    parts.targetWorkspace.attachSession = async () => {
      throw new Error('directory vanished')
    }
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      (error) =>
        error instanceof MoveError &&
        error.code === 'attach-failed' &&
        error.message.includes('session-'),
    )
    assert.equal(parts.persistence.sessions.size, 1, 'the clone still exists')
  } finally {
    await parts.cleanup()
  }
})

test('the HTTP routes answer with JSON and map expected refusals', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    const routes = new Map()
    const commands = []
    const ctx = {
      ...parts.ctx,
      commands: {
        register: (definition) => {
          commands.push(definition)
          return () => {}
        },
      },
      connection: {
        fetch: {
          register: (route) => {
            routes.set(route.path, route)
            return () => routes.delete(route.path)
          },
        },
      },
      effect: (factory) => factory(),
      inject: (names, factory) => (names.every((name) => ctx[name] !== undefined) ? factory(ctx) : undefined),
    }
    apply(ctx, { archiveSource: true })

    assert.deepEqual(
      [...routes.keys()].sort(),
      [INFO_PATH, MOVE_PATH, PREFLIGHT_PATH, SOUND_PATH, STATS_PATH].sort(),
    )
    assert.deepEqual(commands.map((entry) => entry.name), ['quit'], 'the slash command is registered')

    const info = await routes.get(INFO_PATH).fetch(new Request(`http://localhost${INFO_PATH}`))
    assert.equal(info.status, 200)
    const infoBody = await info.json()
    assert.equal(infoBody.archiveSource, true)
    assert.equal(infoBody.quit.command, 'quit')
    assert.equal(typeof infoBody.quit.delayMs, 'number')

    const badBody = await routes
      .get(MOVE_PATH)
      .fetch(new Request(`http://localhost${MOVE_PATH}`, { method: 'POST', body: 'not json' }))
    assert.equal(badBody.status, 400)
    assert.equal((await badBody.json()).error.code, 'invalid-body')

    const okResponse = await routes.get(MOVE_PATH).fetch(
      new Request(`http://localhost${MOVE_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      }),
    )
    assert.equal(okResponse.status, 200)
    const body = await okResponse.json()
    assert.equal(body.ok, true)
    assert.match(body.sessionId, /^session-/u)

    const refused = await routes.get(MOVE_PATH).fetch(
      new Request(`http://localhost${MOVE_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'session-live', workspaceId: 'ws-missing' }),
      }),
    )
    assert.equal(refused.status, 404)
    assert.equal((await refused.json()).error.code, 'workspace-not-found')
  } finally {
    await parts.cleanup()
  }
})

test('a moved chat re-points its own delivery markers at the clone', async () => {
  const delivery = (seq, sessionId) => ({
    type: 'session-log-deepseek/delivery-accepted',
    seq,
    time: 1_700_000_000_000 + seq,
    data: { sessionId, sessionFormatVersion: 4, throughSeq: seq - 1 },
  })
  const parts = await harness({ live: { events: [event(0), delivery(1, 'session-live'), event(2)] } })
  try {
    const sourceEvents = parts.live.get('session-live').snapshotEvents()
    const result = await performMove(parts.ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })

    const record = parts.persistence.sessions.get(result.sessionId)
    assert.equal(record.events[1].data.sessionId, result.sessionId)
    assert.equal(record.events[1].data.throughSeq, 0, 'the watermark coordinates are preserved')
    assert.deepEqual(record.events[0], sourceEvents[0], 'ordinary events are appended unchanged')
    assert.equal(sourceEvents[1].data.sessionId, 'session-live', 'the source snapshot is not mutated')
  } finally {
    await parts.cleanup()
  }
})

test('delivery markers inside an inherited prefix keep naming the ancestor', () => {
  const inherited = {
    type: 'session-log-deepseek/delivery-accepted',
    seq: 1,
    data: { sessionId: 'session-parent', sessionFormatVersion: 4, throughSeq: 0 },
  }
  const own = {
    type: 'session-log-deepseek/delivery-accepted',
    seq: 4,
    data: { sessionId: 'session-live', sessionFormatVersion: 4, throughSeq: 3 },
  }
  const events = [event(0), inherited, event(2), { type: 'session/end-seed', seq: 3, data: { inherited: true } }, own]

  const rewritten = reidentifyDeliveryMarkers(events, 'session-clone', 3)
  assert.equal(rewritten[1], inherited, 'the inherited marker object is reused as-is')
  assert.equal(rewritten[4].data.sessionId, 'session-clone')
  assert.equal(rewritten[4].data.throughSeq, 3)
  assert.equal(events[4].data.sessionId, 'session-live', 'the source event is not mutated')
})

test('buildHeader keeps the logical format, preserves the fork cut, and carries the preset', () => {
  const header = buildHeader(
    { version: 4, id: 'session-a', createdAt: 1, cwd: 'C:\\old', isSeeded: true, agentPreset: 'standard' },
    'session-b',
    'C:\\new',
    7,
  )
  assert.equal(header.version, 4)
  assert.equal(header.id, 'session-b')
  assert.equal(header.cwd, 'C:\\new')
  assert.equal(header.isSeeded, true)
  assert.equal(header.agentPreset, 'standard')
  assert.equal('parentSession' in header, false)

  const plain = buildHeader({ version: 4, id: 'session-a', createdAt: 1, isSeeded: false }, 'session-c', 'C:\\new')
  assert.equal(plain.isSeeded, false)
  assert.equal('agentPreset' in plain, false)
})

test('preflight reports movability and refuses a working chat without writing', async () => {
  const idle = await harness({ live: { events: [event(0)] } })
  try {
    const result = await preflightMove(idle.ctx, { sessionId: 'session-live' })
    assert.equal(result.movable, true)
    assert.equal(result.source.events, 1)
    assert.equal(idle.persistence.sessions.size, 0, 'preflight never writes')
    assert.equal(idle.registry.archived.length, 0)
  } finally {
    await idle.cleanup()
  }

  const busy = await harness({ live: { events: [event(0)] }, activity: [{ kind: 'turn' }] })
  try {
    const result = await preflightMove(busy.ctx, { sessionId: 'session-live' })
    assert.equal(result.movable, false)
    assert.equal(result.code, 'source-busy')
    assert.deepEqual(result.details.activity, [{ kind: 'turn' }])
  } finally {
    await busy.cleanup()
  }
})

test('preflight reports the ineligibility codes of the move itself', async () => {
  const subagent = await harness({ live: { header: { origin: 'subagent' }, events: [event(0)] } })
  try {
    assert.equal((await preflightMove(subagent.ctx, { sessionId: 'session-live' })).code, 'subagent-session')
  } finally {
    await subagent.cleanup()
  }
  const blank = await harness({ live: { events: [] } })
  try {
    assert.equal((await preflightMove(blank.ctx, { sessionId: 'session-live' })).code, 'empty-session')
    assert.equal((await preflightMove(blank.ctx, { sessionId: 'session-missing' })).code, 'session-not-found')
    assert.equal((await preflightMove(blank.ctx, { sessionId: 'bad/id' })).code, 'invalid-session-id')
  } finally {
    await blank.cleanup()
  }
})

test('a chat with running work is refused before anything is written', async () => {
  const parts = await harness({
    live: { events: [event(0)] },
    activity: [{ kind: 'turn' }, { kind: 'job', items: [{ id: 'job-1', label: 'build' }] }],
  })
  try {
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      (error) =>
        error instanceof MoveError &&
        error.code === 'source-busy' &&
        error.details?.activity?.length === 2,
    )
    assert.equal(parts.persistence.sessions.size, 0, 'nothing was written')
    assert.deepEqual(parts.targetWorkspace.sessionIds, [])
    assert.equal(parts.registry.archived.length, 0)
  } finally {
    await parts.cleanup()
  }
})

test('a clone that fails validation is neither attached nor archived', async () => {
  const parts = await harness({ live: { events: [event(0), event(1)] } })
  try {
    const originalOpen = parts.sessionData.open.bind(parts.sessionData)
    parts.sessionData.open = async (id, options) => {
      const data = await originalOpen(id, options)
      if (options?.mode !== 'read' || id === 'session-live') return data
      const readEvents = data.readEvents.bind(data)
      return {
        ...data,
        readEvents: async () => (await readEvents()).slice(0, -1),
      }
    }

    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      (error) =>
        error instanceof MoveError &&
        error.code === 'clone-invalid' &&
        error.details?.reason === 'count' &&
        error.details?.cleaned === false,
    )
    assert.deepEqual(parts.targetWorkspace.sessionIds, [], 'the clone was not attached')
    assert.equal(parts.registry.archived.length, 0, 'the original was not archived')
  } finally {
    await parts.cleanup()
  }
})

test('the move engine serializes one chat and answers one requestId once', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    const engine = createMoveEngine()
    const input = { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id, requestId: 'req-1' }
    const [first, second] = await Promise.all([engine.move(parts.ctx, {}, input), engine.move(parts.ctx, {}, input)])
    assert.equal(first.sessionId, second.sessionId, 'one request id answers the same copy')
    assert.equal(parts.persistence.sessions.size, 1, 'only one clone was written')

    const again = await engine.move(parts.ctx, {}, input)
    assert.equal(again.sessionId, first.sessionId, 'a settled request id is replayed')
    assert.equal(parts.persistence.sessions.size, 1)

    const pending = engine.move(parts.ctx, {}, { ...input, requestId: 'req-2' })
    await assert.rejects(
      engine.move(parts.ctx, {}, { ...input, requestId: 'req-3' }),
      (error) => error instanceof MoveError && error.code === 'move-in-progress',
    )
    await pending
  } finally {
    await parts.cleanup()
  }
})

test('paths compare the way the platform filesystem does', () => {
  assert.equal(pathsEqual('C:\\Work\\Chat', 'c:\\work\\chat', 'win32'), true)
  assert.equal(pathsEqual('/Users/x/Work', '/users/x/work', 'darwin'), true)
  assert.equal(pathsEqual('/home/x/Work', '/home/x/work', 'linux'), false)
  assert.equal(pathsEqual('/home/x/Work', '/home/x/Work', 'linux'), true)
  assert.equal(pathsEqual(undefined, '/x', 'linux'), false)
})

test('a log without a usable format version is refused', async () => {
  const parts = await harness({ live: { header: { version: 0 }, events: [event(0)] } })
  try {
    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      (error) => error instanceof MoveError && error.code === 'unsupported-format',
    )
  } finally {
    await parts.cleanup()
  }
})

test('cleanupClone removes an absolute artifact and leaves a relative one alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'additions-cleanup-'))
  try {
    const artifact = join(root, '--cwd--', 'session-x', 'session.v4.jsonl.zstd')
    await mkdir(dirname(artifact), { recursive: true })
    await writeFile(artifact, 'bytes')
    const ctx = {
      logger: { warn() {} },
      sessionPersistence: { stat: async () => ({ header: {}, revision: 'r', location: { kind: 'jsonl', path: artifact } }) },
    }
    assert.equal(await cleanupClone(ctx, 'session-x'), true)
    assert.equal(existsSync(artifact), false)
    assert.equal(existsSync(dirname(artifact)), false, 'the empty session directory is removed')

    const relative = {
      logger: { warn() {} },
      sessionPersistence: { stat: async () => ({ location: { path: '<memory>/session-x' } }) },
    }
    assert.equal(await cleanupClone(relative, 'session-x'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a copied log keeps job ownership and child identities, and re-points only delivery', async () => {
  const delivery = {
    type: 'session-log-deepseek/delivery-accepted',
    seq: 1,
    time: 1_700_000_000_001,
    data: { sessionId: 'session-live', sessionFormatVersion: 4, throughSeq: 0 },
  }
  const job = {
    type: 'job/registered',
    seq: 2,
    time: 1_700_000_000_002,
    data: { jobId: 'job-1', owner: 'session-live', kind: 'pwsh', label: 'build', startedAt: 1 },
  }
  const catalog = {
    type: 'subagent/catalog',
    seq: 3,
    time: 1_700_000_000_003,
    data: { childId: 'session-child', childCreatedAt: 1, version: 0, mode: 'one-shot' },
  }
  const text = {
    type: 'assistant/message',
    seq: 4,
    time: 1_700_000_000_004,
    data: { content: [{ type: 'text', text: 'session-live is mentioned here' }] },
  }
  const parts = await harness({ live: { events: [event(0), delivery, job, catalog, text] } })
  try {
    const result = await performMove(parts.ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    const copied = parts.persistence.sessions.get(result.sessionId).events
    assert.equal(copied[1].data.sessionId, result.sessionId, 'the delivery watermark names the clone')
    assert.equal(copied[2].data.owner, 'session-live', 'copied history does not transfer job ownership')
    assert.equal(copied[3].data.childId, 'session-child', 'the catalog keeps naming its child')
    assert.equal(copied[4].data.content[0].text, 'session-live is mentioned here', 'free text is untouched')
  } finally {
    await parts.cleanup()
  }
})

test('the move re-points the effective environment/change to the target workspace', async () => {
  const events = [
    event(0),
    { type: 'environment/change', seq: 1, time: 1_700_000_000_001, data: { id: 'env-source-old' } },
    event(2),
    { type: 'environment/change', seq: 3, time: 1_700_000_000_003, data: { id: 'env-source' } },
  ]
  const parts = await harness({ live: { events } })
  try {
    const result = await performMove(parts.ctx, {}, {
      sessionId: 'session-live',
      workspaceId: parts.targetWorkspace.id,
    })
    const copied = parts.persistence.sessions.get(result.sessionId).events
    assert.equal(copied[1].data.id, 'env-source-old', 'earlier records stay as history')
    assert.equal(copied[3].data.id, parts.targetWorkspace.defaultEnvironmentId, 'the record in force follows the target')
    assert.equal(events[3].data.id, 'env-source', 'the source events are not mutated')
  } finally {
    await parts.cleanup()
  }
})

test('a session already accounted by the target workspace is refused even with a different cwd', async () => {
  const parts = await harness({ live: { events: [event(0)] } })
  try {
    parts.sourceWorkspace.sessionIds = parts.sourceWorkspace.sessionIds.filter((id) => id !== 'session-live')
    parts.targetWorkspace.sessionIds.push('session-live')

    await assert.rejects(
      performMove(parts.ctx, {}, { sessionId: 'session-live', workspaceId: parts.targetWorkspace.id }),
      (error) => error instanceof MoveError && error.code === 'same-workspace',
    )
    assert.equal(parts.persistence.sessions.size, 0, 'nothing was written')
  } finally {
    await parts.cleanup()
  }
})

test('rehomeEnvironment rewrites only the record in force and copies that event', () => {
  const earlier = { type: 'environment/change', seq: 0, time: 1, data: { id: 'env-a' } }
  const other = { type: 'user/message', seq: 1, time: 2, data: {} }
  const last = { type: 'environment/change', seq: 2, time: 3, data: { id: 'env-a' } }
  const events = [earlier, other, last]

  const result = rehomeEnvironment(events, 'env-b')
  assert.equal(result[0], earlier, 'an earlier record is reused')
  assert.equal(result[1], other, 'unrelated events are reused')
  assert.equal(result[2].data.id, 'env-b')
  assert.equal(last.data.id, 'env-a', 'the source event is not mutated')
  assert.equal(rehomeEnvironment(events, 'env-a'), events, 'a record already in force needs no copy')
  assert.equal(rehomeEnvironment(events), events, 'no target environment leaves the events alone')

  const withoutEnvironment = [other]
  assert.equal(rehomeEnvironment(withoutEnvironment, 'env-b'), withoutEnvironment)
})

test('the host version served by /info matches package.json', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(VERSION, manifest.version, 'bump both together: index.js VERSION and package.json')
})
