// dsh-sidebar-suite 1.1.7 — G3: the quit hook is a PROCESS-level listener, and
// it must still fire on a normal quit.
//
// Two builds of 1.1.7 got this wrong in opposite directions, so both halves are
// pinned here:
//
//   1.1.6 had no disposer at all: disabling the plugin stopped the scheduler and
//   left the exit listener armed, so quitting DSH deleted sessions on behalf of
//   a plugin the user had switched off.
//
//   An early 1.1.7 fixed that by owning the hook through `hostCtx.effect(...)`,
//   like the daily scheduler. That fixed the annoyance and broke the feature:
//   the desktop host runs `await running.shutdown.shutdown(0)` (which unloads
//   the root fiber and therefore awaits every effect disposer) BEFORE
//   `process.exit()`. The disposer removed the listener one step before the
//   event it was waiting for, so the quit cleanup could never run on any
//   graceful path — only the next launch's boot pass cleaned up.
//
// 1.1.7 ships the 1.1.6 shape: `process.once('exit', wrapped)`, keyed on
// `globalThis[EXIT_HOOK_KEY]`, a new install replacing the previous one, and
// deliberately NO disposer. "A disabled plugin must stop deleting" and
// "quitting must still delete" cannot share one disposer because the host takes
// the same unload path for both. The accepted consequence — a disabled plugin's
// already-tracked sessions are still cleaned up at quit, into the trash where
// they stay restorable for KEEP_DELETED_DAYS — is asserted in G3a rather than
// papered over.
//
// G3d is the guard that would have caught the second bug.
//
// Everything runs against a throwaway DSH_HOME. No machine-specific paths.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const HOST = pathToFileURL(path.join(ROOT, 'lib', 'temp-session-host.mjs')).href
const HOST_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'temp-session-host.mjs'), 'utf8')
const EXIT_KEY = Symbol.for('dsh-sidebar-suite.exit-hook')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? '  ->  ' + extra : '')) }
}

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-089-'))
process.env.DSH_HOME = HOME
const DATA_DIR = path.join(HOME, 'dsh-sidebar-suite')
const STORE = path.join(DATA_DIR, 'temp-sessions.json')
const CONFIG = path.join(DATA_DIR, 'temp-session-config.txt')
const TRASH = path.join(DATA_DIR, 'trash')

/** A ctx that owns effects, the way Cordis does: run now, dispose later. */
function makeEffectCtx(routes) {
  const ctx = {
    effectCalls: 0,
    disposers: [],
    effect(fn) {
      ctx.effectCalls += 1
      const disposer = fn()
      if (typeof disposer === 'function') ctx.disposers.push(disposer)
      return disposer
    },
    get(name) {
      if (name === 'connection') return { fetch: { register(spec) { routes.set(spec.path, spec) } } }
      if (name === 'workspaceRegistry') return { archiveSession: async () => true }
      return null
    },
    logger: { debug() {}, warn() {}, info() {}, error() {} },
  }
  return ctx
}

function makeSession(workspace, id) {
  const dir = path.join(HOME, 'sessions', workspace, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), '{"title":"t"}\n', 'utf8')
  return dir
}

function exitListeners() {
  try {
    return process.listeners('exit')
  } catch (error) {
    void error
    return []
  }
}

function trashEntries() {
  try {
    return fs.readdirSync(TRASH)
  } catch (error) {
    void error
    return []
  }
}

function storeSessions() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE, 'utf8'))
    return Array.isArray(parsed.sessions) ? parsed.sessions : []
  } catch (error) {
    void error
    return []
  }
}

let seq = 0
async function boot(tag, hostOptions) {
  seq += 1
  const mod = await import(HOST + '?v089=' + tag + '-' + seq)
  const routes = new Map()
  const ctx = makeEffectCtx(routes)
  const host = mod.createTempSessionHost(ctx, hostOptions)
  host.register(ctx)
  return { host, routes, mod, ctx }
}

try {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  // DELETE_ON_EXIT=on is what makes an escape here fatal: the quit hook will
  // really delete, so "the session survives" can only mean the hook was gone.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\n', 'utf8')

  // ---- G3a: the injectable seam, and the accepted trade ------------------
  // `opts.hooks.onExit` is how the suites drive the quit path without exiting
  // Node. Disposing the plugin scope no longer neutralises it — that is the
  // trade this release accepts: what the plugin already tracked is cleaned up
  // at quit, into the trash, exactly as 1.1.6 promised when it was created.
  const handlers = []
  const injected = await boot('injected', { hooks: { onExit(handler) { handlers.push(handler) } } })
  const injectedId = 'session-dispose-injected'
  const injectedDir = makeSession('ws-dispose', injectedId)
  await injected.host.track(injectedId)
  check('G3a setup: the quit hook was injected', handlers.length === 1, String(handlers.length))
  check('G3a setup: the hook is live before disposal', injected.host.state.hooks === true)
  for (const dispose of injected.ctx.disposers) dispose()
  check('G3a: the hook is not owned by the plugin scope, so disposal keeps it armed',
    injected.host.state.hooks === true, String(injected.host.state.hooks))
  for (const handler of handlers) {
    try { handler() } catch (error) { check('G3a: the injected handler threw', false, String(error)) }
  }
  check('G3a: a disabled plugin still cleans up its own sessions at quit',
    fs.existsSync(injectedDir) === false,
    'session dir exists=' + fs.existsSync(injectedDir) +
    ' tracked=' + JSON.stringify(injected.host.state.tracked))
  check('G3a: the cleanup is recoverable — the bytes are in the trash',
    trashEntries().length >= 1, JSON.stringify(trashEntries()))
  check('G3a: the id is no longer tracked after the quit pass',
    !injected.host.state.tracked.includes(injectedId),
    JSON.stringify(injected.host.state.tracked))

  // ---- G3b: the real process hook, one per process ----------------------
  const real = await boot('process')
  const h1 = globalThis[EXIT_KEY]
  check('G3b setup: a process exit listener was installed', typeof h1 === 'function' &&
    exitListeners().includes(h1))
  const realId = 'session-dispose-process'
  const realDir = makeSession('ws-dispose', realId)
  await real.host.track(realId)

  // A hot reload imports this module again: a NEW instance, with fresh module
  // state, applies on top of the live one. The new instance must take the hook
  // over instead of leaving two listeners (1.1.6 contract) — a second purge at
  // quit would run against a stale tracked list and race the same store file.
  //
  // DELETE_ON_EXIT is switched off for this one boot so the incoming instance's
  // boot pass does not eat the fixture this section is watching; it goes back
  // to on before G3d, which is the section that needs a real purge.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\n', 'utf8')
  const reload = await boot('process-reload')
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\n', 'utf8')
  const h2 = globalThis[EXIT_KEY]
  check('G3b: a reloaded instance replaces the previous process listener',
    typeof h2 === 'function' && h2 !== h1 &&
    exitListeners().includes(h2) && !exitListeners().includes(h1),
    JSON.stringify({ total: exitListeners().length }))

  // Cordis disposes the OLD scope after the new one is up. Disposal has no say
  // over the hook any more, so the old scope's cleanup is simply a no-op here.
  for (const dispose of real.ctx.disposers) dispose()
  check('G3b: a stale disposer leaves the hook installed',
    globalThis[EXIT_KEY] === h2 && exitListeners().includes(h2))

  for (const dispose of reload.ctx.disposers) dispose()
  check('G3b: disposing the current scope leaves the hook installed too',
    globalThis[EXIT_KEY] === h2 && exitListeners().includes(h2),
    JSON.stringify({ key: typeof globalThis[EXIT_KEY], total: exitListeners().length }))
  check('G3b: the tracked session is untouched by disposal alone',
    fs.existsSync(realDir), 'session dir exists=' + fs.existsSync(realDir))

  // ---- G3c: a ctx without effect still installs the hook ----------------
  // Older Cordis versions and plain test doubles have no effect(); the hook
  // must still install rather than throw or silently do nothing.
  const plainRoutes = new Map()
  const plainCtx = {
    get(name) {
      if (name === 'connection') return { fetch: { register(spec) { plainRoutes.set(spec.path, spec) } } }
      return null
    },
    logger: { debug() {}, warn() {}, info() {}, error() {} },
  }
  seq += 1
  const plainMod = await import(HOST + '?v089=plain-' + seq)
  const plainHost = plainMod.createTempSessionHost(plainCtx)
  plainHost.register(plainCtx)
  // register() fires ensureReady() without awaiting it; let that pass settle so
  // its store read cannot land after this suite removed its throwaway home.
  await new Promise((resolve) => setTimeout(resolve, 30))
  check('G3c: an effect-less ctx still installs the quit hook',
    plainHost.state.hooks === true && typeof globalThis[EXIT_KEY] === 'function')

  // ---- G3d: THE P0 — a normal quit purges after the fiber is disposed ----
  // The desktop host shuts down in this order:
  //   await running.shutdown.shutdown(0)   → unloads the root fiber, i.e. runs
  //                                          every ctx.effect disposer
  //   await send({ type: 'shutdown-complete' })
  //   if (process.connected) process.disconnect()
  //   if (running !== void 0) process.exit()
  // `dispose` is `await app.current?.fiber.dispose()`, so the disposers finish
  // BEFORE 'exit' fires. This case reproduces exactly that: register normally,
  // run every disposer of the owning scope, then emit 'exit' the way the host's
  // process.exit() would. With the hook inside ctx.effect the emission finds no
  // listener and both assertions below are red.
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: [] }, null, 2), 'utf8')
  const quit = await boot('normal-quit')
  const quitId = 'session-normal-quit'
  const quitDir = makeSession('ws-quit', quitId)
  await quit.host.track(quitId)
  check('G3d setup: the session is tracked and on disk',
    quit.host.state.tracked.includes(quitId) && fs.existsSync(quitDir),
    JSON.stringify(quit.host.state.tracked))
  check('G3d setup: exactly one quit listener is armed for this process',
    exitListeners().length === 1, JSON.stringify(exitListeners().length))

  // The fiber teardown: every effect of the scope that owns the plugin runs its
  // disposer. The scheduler stops here; the quit hook must not.
  for (const dispose of quit.ctx.disposers) dispose()
  check('G3d: the fiber teardown really ran (the scheduler is gone)',
    quit.host.state.scheduler.timer === null, String(quit.host.state.scheduler.timer))
  check('G3d: the quit listener survives the fiber teardown',
    typeof globalThis[EXIT_KEY] === 'function' && exitListeners().includes(globalThis[EXIT_KEY]),
    JSON.stringify({ key: typeof globalThis[EXIT_KEY], total: exitListeners().length }))

  try {
    process.emit('exit', 0)
  } catch (error) {
    check('G3d: emitting exit threw', false, String(error))
  }
  check('G3d exit hook: a normal quit still purges after the fiber is disposed',
    fs.existsSync(quitDir) === false,
    'session dir exists=' + fs.existsSync(quitDir) +
    ' tracked=' + JSON.stringify(quit.host.state.tracked))
  check('G3d: the bytes went to the trash, so the delete is recoverable',
    trashEntries().some((name) => name.indexOf(quitId) >= 0), JSON.stringify(trashEntries()))
  check('G3d: the tracking file no longer lists the session',
    storeSessions().length === 0, JSON.stringify(storeSessions()))

  // ---- G3e: source contract -------------------------------------------
  const hookBody = (HOST_SRC.split('const EXIT_HOOK_KEY')[1] || '').split('// daily cleanup scheduler')[0]
  check('G3e: the hook is a plain process listener',
    /process\.once\('exit', wrapped\)/.test(hookBody), hookBody.slice(0, 160))
  check('G3e: the hook is NOT registered through ctx.effect',
    !/hostCtx\.effect\(/.test(hookBody) && !/\.effect\([\s\S]{0,200}?quit cleanup/.test(hookBody),
    'installExitHook still routes through ctx.effect')
  check('G3e: installExitHook takes no ctx', /function installExitHook\(\)/.test(HOST_SRC) &&
    !/function installExitHook\(hostCtx\)/.test(HOST_SRC))
  check('G3e: register installs it without a ctx', /installExitHook\(\)/.test(HOST_SRC))
  check('G3e: no disposer path removes the listener any more',
    !/delete globalThis\[EXIT_HOOK_KEY\]/.test(HOST_SRC))
  // The "why" has to survive in the source, or the next reader will helpfully
  // move this back into ctx.effect and silently break every graceful quit.
  check('G3e: the comment records the host shutdown order that forbids ctx.effect',
    /shutdown\.shutdown\(0\)/.test(HOST_SRC) &&
    /fiber\.dispose\(\)/.test(HOST_SRC) &&
    /process\.exit\(\)/.test(HOST_SRC),
    'installExitHook lost the host-source rationale')
} catch (error) {
  check('test harness did not throw', false, (error && error.stack) || String(error))
} finally {
  try { delete globalThis[EXIT_KEY] } catch (error) { void error }
  process.removeAllListeners('exit')
  try { fs.rmSync(HOME, { recursive: true, force: true }) }
  catch (error) { console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message) }
}

// Same reason as above, once more at the very end: a pending ensureReady() pass
// is the only thing that could re-create the home after the cleanup above.
await new Promise((resolve) => setTimeout(resolve, 30))
try { fs.rmSync(HOME, { recursive: true, force: true }) }
catch (error) { console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message) }

console.log('\n' + pass + ' passed, ' + fail + ' failed')
if (fail > 0) process.exitCode = 1
