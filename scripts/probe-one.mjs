/**
 * Read-only probe of specific stored sessions through the real 0.3.0 stack.
 *
 * Usage:
 *   node scripts/probe-one.mjs <session-id> [session-id...]
 *
 * It composes the shipped Session store, JSONL backend and persisted data
 * provider over the real `~/.dsh/sessions` root, then runs `readSource` and
 * `preflightMove` against each id without writing anything.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const packages = join(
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
const { preflightMove, readSource } = await import('../lib/move.js')

const context = new Context()
await context.plugin(SessionStore)
await context.plugin(jsonlPlugin, { root: join(homedir(), '.dsh', 'sessions') })
await context.plugin(PersistedSessionData)

const ctx = {
  sessions: context.sessions,
  sessionData: context.sessionData,
  sessionPersistence: context.sessionPersistence,
  workspaceRegistry: { get: () => undefined, list: () => [] },
  logger: { warn() {} },
}

for (const sessionId of process.argv.slice(2)) {
  console.log(`\n=== ${sessionId} ===`)
  try {
    const source = await readSource(ctx, sessionId)
    console.log(
      `readSource OK: live=${source.live} seeded=${source.header.isSeeded} cwd=${source.header.cwd} events=${source.events.length}`,
    )
  } catch (error) {
    console.log(`readSource FAILED: ${error?.name}: ${error?.message}`)
    if (error?.code !== undefined) console.log(`  code: ${error.code}`)
    console.log(String(error?.stack ?? '').split('\n').slice(0, 6).join('\n'))
  }
  try {
    const preflight = await preflightMove(ctx, { sessionId })
    console.log(`preflight: ${JSON.stringify(preflight).slice(0, 300)}`)
  } catch (error) {
    console.log(`preflight FAILED: ${error?.name}: ${error?.message}`)
  }
}
