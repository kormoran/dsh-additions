/**
 * Diagnostic probe for the DSH 0.3.0 session-data clone path.
 *
 * It composes the shipped Session store, the JSONL persistence backend and the
 * persisted Session-data provider from the local dsh installation, reads real
 * stored sessions read-only, and then exercises three paths in a temporary
 * root: the raw clone sequence (`create` with seed → `flush` → `close` →
 * read-back open), the production `performMove` on a cold chat, and the
 * production `performMove` on a live Session prepared and entered in the same
 * store.
 *
 * The real session root is never written.
 *
 * Usage:
 *   node scripts/probe-move.mjs [path-to-dsh-node_modules/@deepseek-ai]
 */

import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const packages =
  process.argv[2] ??
  process.env.DSH_PACKAGES ??
  join(
    process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'),
    'npm',
    'node_modules',
    '@deepseek-ai',
    'dsh',
    'node_modules',
    '@deepseek-ai',
  )

const importPackage = (relative) => import(pathToFileURL(join(packages, relative)).href)

const { Context } = await importPackage('cordis/lib/index.js')
const { default: SessionStore } = await importPackage('dsh-session-store/lib/index.js')
const jsonlPlugin = await importPackage('dsh-session-persistence-jsonl/lib/index.js')
const { default: PersistedSessionData } = await importPackage('dsh-session-data-persisted/lib/index.js')
const { performMove, rehomeEnvironment, reidentifyDeliveryMarkers } = await import('../lib/move.js')

const realRoot = join(homedir(), '.dsh', 'sessions')
if (!existsSync(realRoot)) {
  console.error(`no real session root at ${realRoot}`)
  process.exit(1)
}

/**
 * Compose a context with the store, the backend and the data provider.
 * @param root - session root the backend serves.
 * @returns the context.
 */
async function compose(root) {
  const context = new Context()
  await context.plugin(SessionStore)
  await context.plugin(jsonlPlugin, { root })
  await context.plugin(PersistedSessionData)
  return context
}

/**
 * Print a caught failure with its stable code and details.
 * @param label - prefix.
 * @param error - the failure.
 */
function report(label, error) {
  console.log(`${label}: ${error?.name}: ${error?.message}`)
  if (error?.code !== undefined) console.log(`  code: ${error.code}`)
  if (error?.details !== undefined) console.log(`  details: ${JSON.stringify(error.details)?.slice(0, 500)}`)
  const stack = String(error?.stack ?? '').split('\n').slice(0, 7).join('\n')
  if (stack !== '') console.log(stack)
}

const workRoot = await mkdtemp(join(tmpdir(), 'additions-probe-'))
const targetDir = join(workRoot, 'target workspace')
const sourceDir = join(workRoot, 'source workspace')
await mkdir(targetDir, { recursive: true })
await mkdir(sourceDir, { recursive: true })

try {
  const reader = await compose(realRoot)
  const writer = await compose(join(workRoot, 'session-root'))
  const snapshots = await reader.sessionPersistence.list()
  const current = snapshots.filter(
    (snapshot) => snapshot.formatStatus === 'current' && snapshot.location !== undefined,
  )
  console.log(`real sessions: ${snapshots.length} total, ${current.length} current`)

  const attached = []
  const archived = []
  const workspace = {
    id: 'ws-target',
    defaultEnvironmentId: 'env-target',
    title: 'target',
    sessionIds: attached,
    async attachSession(id) {
      attached.push(String(id))
    },
  }
  const registry = {
    get: (id) => (id === 'ws-target' ? workspace : undefined),
    list: () => [workspace],
    environments: {
      mainDirectory: (id) => {
        if (id !== 'env-target') throw new Error(`unknown environment ${id}`)
        return targetDir
      },
    },
    async resolveByPath(path) {
      if (path !== targetDir) throw new Error('ENOENT')
      return workspace
    },
    async create() {
      return workspace
    },
    async archiveSession(id, options) {
      archived.push({ id, options })
    },
  }

  // 1. raw clone sequence, aimed at delivery-marked and fork-derived logs
  let testedMarked = 0
  let testedSeeded = 0
  let testedOpenTurn = 0
  for (const snapshot of current.slice(0, 150)) {
    if (testedMarked >= 3 && testedSeeded >= 1 && testedOpenTurn >= 2) break
    const sourceId = snapshot.header.id
    try {
      const source = await reader.sessionData.open(sourceId, { mode: 'read' })
      const events = await source.readEvents()
      const markers = events.filter((event) => event.type === 'session-log-deepseek/delivery-accepted').length
      const seeded = source.header.isSeeded === true
      const openTurns =
        events.filter((event) => event.type === 'turn/start').length -
        events.filter((event) => event.type === 'turn/end').length
      if (markers === 0 && !seeded && openTurns <= 0) continue
      const cloneId = `session-probe-${String(sourceId).slice(-8)}`
      const written = reidentifyDeliveryMarkers(events, cloneId, Number(source.inheritedEventCount ?? 0))
      const data = await writer.sessionData.create(
        cloneId,
        {
          cwd: targetDir,
          isSeeded: source.header.isSeeded === true,
          ...(typeof source.header.agentPreset === 'string' ? { agentPreset: source.header.agentPreset } : {}),
        },
        {
          seed: written,
          inheritedEventCount: source.header.isSeeded === true ? Number(source.inheritedEventCount ?? 0) : 0,
        },
      )
      try {
        await data.flush()
      } finally {
        await data.close()
      }
      const copy = await writer.sessionData.open(cloneId, { mode: 'read' })
      const copied = await copy.readEvents()
      console.log(
        `\n[raw] ${sourceId} seeded=${seeded} markers=${markers} openTurns=${openTurns}: OK ${copied.length}/${events.length}`,
      )
      if (markers > 0) testedMarked += 1
      if (seeded) testedSeeded += 1
      if (openTurns > 0) testedOpenTurn += 1
    } catch (error) {
      console.log(`\n[raw] ${sourceId} markers=${markers} seeded=${seeded} openTurns=${openTurns}`)
      report('CREATE FAILED', error)
    }
  }
  console.log(`\n[raw] tested marked=${testedMarked} seeded=${testedSeeded} openTurn=${testedOpenTurn}`)

  // 1b. a log naming a saved environment is accepted and the effective record is re-homed
  {
    const source = await reader.sessionData.open(current[0].header.id, { mode: 'read' })
    const sourceEvents = await source.readEvents()
    const oldEnvironment = [
      ...sourceEvents,
      { type: 'environment/change', seq: sourceEvents.length, time: Date.now(), data: { id: 'env-old' } },
    ]
    const envCloneId = `session-env-${Date.now().toString(36)}`
    const envSeed = rehomeEnvironment(
      reidentifyDeliveryMarkers(oldEnvironment, envCloneId, 0),
      workspace.defaultEnvironmentId,
    )
    try {
      const envData = await writer.sessionData.create(envCloneId, { cwd: targetDir, isSeeded: false }, { seed: envSeed })
      try {
        await envData.flush()
      } finally {
        await envData.close()
      }
      const envCopy = await writer.sessionData.open(envCloneId, { mode: 'read' })
      const envEvents = await envCopy.readEvents()
      const lastEnv = [...envEvents].reverse().find((e) => e.type === 'environment/change')
      console.log(
        `[env] old=env-old -> clone=${lastEnv?.data?.id} target=${workspace.defaultEnvironmentId}: ${lastEnv?.data?.id === workspace.defaultEnvironmentId ? 'OK' : 'MISMATCH'}`,
      )
    } catch (error) {
      report('[env] CLONE FAILED', error)
    }
  }

  // 2. cold move through the production engine
  const sourceId = current[0]?.header.id
  if (sourceId !== undefined) {
    const created = new Set()
    const hybridData = {
      open(id, options) {
        return created.has(String(id)) ? writer.sessionData.open(id, options) : reader.sessionData.open(id, options)
      },
      create(id, meta, options) {
        created.add(String(id))
        return writer.sessionData.create(id, meta, options)
      },
    }
    const hybridPersistence = {
      async stat(id, options) {
        const own = await writer.sessionPersistence.stat(id, options)
        return own ?? (await reader.sessionPersistence.stat(id, options))
      },
    }
    const coldCtx = {
      sessions: { get: () => undefined, list: () => [] },
      sessionData: hybridData,
      sessionPersistence: hybridPersistence,
      workspaceRegistry: registry,
      logger: { warn() {} },
    }
    console.log(`\n[cold] performMove from ${sourceId}`)
    try {
      const result = await performMove(coldCtx, {}, { sessionId: sourceId, workspaceId: 'ws-target' })
      console.log(`[cold] OK ${JSON.stringify({ sessionId: result.sessionId, events: result.events, archived: result.archived })}`)
    } catch (error) {
      report('[cold] MOVE FAILED', error)
    }

    // 3. live move: build a Session in this store, then move it as an open chat
    const source = await reader.sessionData.open(sourceId, { mode: 'read' })
    const events = await source.readEvents()
    const liveId = `session-live-${Date.now().toString(36)}`
    try {
      const liveData = await writer.sessionData.create(liveId, { cwd: sourceDir }, { seed: events })
      const live = writer.sessions.prepare(liveData, { mode: 'create' })
      await liveData.flush()
      writer.sessions.enter(live)
      writer.sessions.announce(live)
      const liveCtx = {
        sessions: writer.sessions,
        sessionData: writer.sessionData,
        sessionPersistence: writer.sessionPersistence,
        workspaceRegistry: registry,
        logger: { warn() {} },
      }
      console.log(`\n[live] performMove from ${liveId} (get=${writer.sessions.get(liveId) === undefined ? 'undefined' : 'live'})`)
      const result = await performMove(liveCtx, {}, { sessionId: liveId, workspaceId: 'ws-target' })
      console.log(`[live] OK ${JSON.stringify({ sessionId: result.sessionId, events: result.events, archived: result.archived })}`)
    } catch (error) {
      report('[live] MOVE FAILED', error)
    }
  }
} finally {
  await rm(workRoot, { recursive: true, force: true })
}
