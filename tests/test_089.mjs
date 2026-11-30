// dsh-sidebar-suite 1.1.7 — G3: the quit hook must tell a DISABLE from a QUIT.
//
// History, because this file has been wrong twice already:
//
//   1.1.6 had no disposer at all: disabling the plugin stopped the scheduler and
//   left the exit listener armed, so quitting DSH deleted sessions on behalf of
//   a plugin the user had switched off.
//
//   The first 1.1.7 build owned the hook through `ctx.effect` and removed the
//   listener in the disposer. The desktop host runs
//   `await running.shutdown.shutdown(0)` — which unloads the root fiber, i.e.
//   awaits every effect disposer — BEFORE `process.exit()`. So the listener was
//   removed one step before the event it was waiting for, and no graceful quit
//   ever cleaned up.
//
//   The second 1.1.7 build kept the listener forever and gave up on telling the
//   two teardowns apart.
//
// This build keeps the listener and uses the disposer as the one place that
// KNOWS which teardown it is. Measured against a real Cordis, the top fiber's
// state inside the disposer is:
//
//   whole-tree teardown (quitting):  top moved   → purgeRan: true
//   targeted teardown (disabling):   top same    → purgeRan: false
//
// so the disposer records "top state changed?" and the handler acts on it at
// 'exit'. Never a literal: Cordis stores `fiber.state` as a bare number with no
// exported enum.
//
// Four lifecycles, four guards:
//   G3t whole-tree teardown → still purges
//   G3u targeted dispose    → does not purge, record untouched
//   G3r hot reload          → the live instance re-arms the hook
//   G3f unreadable state    → fail open, i.e. still purges (1.1.6 behaviour)
//
// The fake ctx carries a real `fiber.parent` chain whose top `state` the test
// moves, so none of this depends on whether Cordis is installed on the machine.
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

/**
 * Reflect the module-private topFiberState() out of the source so the audit can
 * call it directly. It is not exported on purpose (a test-only export would be
 * a back door into the module); reading the source and rebuilding the function
 * is the same reflection technique the G3e source contracts already use.
 */
function extractTopFiberState() {
  const marker = 'function topFiberState(ctx) {'
  const start = HOST_SRC.indexOf(marker)
  if (start < 0) throw new Error('topFiberState() not found in source')
  let i = HOST_SRC.indexOf('{', start)
  let depth = 0
  for (; i < HOST_SRC.length; i += 1) {
    if (HOST_SRC[i] === '{') depth += 1
    else if (HOST_SRC[i] === '}') { depth -= 1; if (depth === 0) { i += 1; break } }
  }
  const fnSrc = HOST_SRC.slice(start, i)
  // eslint-disable-next-line no-new-func -- deliberate: evaluate the shipped body
  return new Function('return (' + fnSrc + ')')()
}

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-089-'))
process.env.DSH_HOME = HOME
const DATA_DIR = path.join(HOME, 'dsh-sidebar-suite')
const STORE = path.join(DATA_DIR, 'temp-sessions.json')
const CONFIG = path.join(DATA_DIR, 'temp-session-config.txt')
const TRASH = path.join(DATA_DIR, 'trash')

/**
 * A ctx shaped like Cordis': an effect that runs now and disposes later, plus a
 * `fiber` whose top-level ancestor carries a mutable `state`.
 *
 * `topState` is what the code is allowed to COMPARE, never to interpret — the
 * test only ever moves it to a different value to model "the whole tree is
 * being unloaded".
 */
function makeLifecycleCtx(routes, options) {
  const opts = options || {}
  const topState = opts.topState === undefined ? 2 : opts.topState
  // Real Cordis: a fiber's `.parent` is a Context whose `.fiber` is the parent
  // fiber, and the root fiber's parent chain points back at itself (a
  // self-cycle). The fake must copy that shape — a fake whose `parent` IS a
  // fiber let topFiberState() read a Context as a fiber and collapse to
  // 'unknown', so the disable-vs-quit guard was never actually exercised.
  const rootFiber = { state: topState, parent: null }
  rootFiber.parent = { fiber: rootFiber }          // self-cycle at the root
  const between = { fiber: rootFiber }
  const ctx = {
    top: rootFiber,
    fiber: opts.withFiber === false ? undefined : { state: 2, parent: between },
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

// Node 20's ESM loader arms handleProcessExit on .mjs entries, and a SYNTHETIC
// 'exit' emit makes it stamp process.exitCode = 13 ("unfinished top-level
// await") even though nothing failed; Node 22 has no such listener. Reset the
// code after each synthetic quit so the suite's real exit stays 0.
function emitSyntheticExit() {
  process.emit('exit', 0)
  process.exitCode = 0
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

/** Every lifecycle starts from an empty tracking list, as a fresh quit would. */
function resetStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: [] }, null, 2), 'utf8')
}

let seq = 0
async function boot(tag, options) {
  const opts = options || {}
  seq += 1
  const mod = await import(HOST + '?v089=' + tag + '-' + seq)
  const routes = new Map()
  const ctx = makeLifecycleCtx(routes, opts)
  const host = mod.createTempSessionHost(ctx, opts.hostOptions)
  host.register(ctx)
  return { host, routes, mod, ctx }
}

try {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  // DELETE_ON_EXIT=on is what makes an escape here fatal: the quit hook will
  // really delete, so "the session survives" can only mean the hook stood down.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\n', 'utf8')

  // ---- G3s: the fake ctx must carry a REAL fiber chain -------------------
  // If the fake regresses to "parent IS a fiber", topFiberState() reads a
  // Context as a fiber, collapses to 'unknown', and every guard below silently
  // stops meaning anything (that is exactly how 1.1.7 shipped broken). Assert
  // the reflected function actually walks the Context hop: two states in, the
  // same two states out, never 'unknown'.
  const topFiberState = extractTopFiberState()
  const wholeTree = topFiberState(makeLifecycleCtx(new Map(), { topState: 5 }))
  const targeted = topFiberState(makeLifecycleCtx(new Map(), { topState: 2 }))
  check('G3s: the fake fiber chain yields the real top state (whole-tree=5)',
    wholeTree === 5 && wholeTree !== 'unknown', String(wholeTree))
  check('G3s: the fake fiber chain yields the real top state (targeted=2)',
    targeted === 2 && targeted !== 'unknown', String(targeted))

  // ---- G3t: whole-tree teardown — quitting still purges ------------------
  // The host unloads the root fiber (running every disposer) and only then
  // exits. Because the whole tree is going away, the top fiber has moved on by
  // the time our disposer runs — that difference is the entire signal.
  // Node 20's ESM loader arms its own handleProcessExit on .mjs entries
  // (Node 22 does not), so the suite counts OUR listener as a delta over the
  // version's baseline instead of assuming a fixed total (CI matrix: 20 + 22).
  const exitBaseline = exitListeners().length
  resetStore()
  const t = await boot('tree-teardown', { topState: 2 })
  const tId = 'session-tree-teardown'
  const tDir = makeSession('ws-quit', tId)
  await t.host.track(tId)
  check('G3t setup: the session is tracked and on disk',
    t.host.state.tracked.includes(tId) && fs.existsSync(tDir),
    JSON.stringify(t.host.state.tracked))
  check('G3t setup: exactly one quit listener is armed for this process',
    exitListeners().length === exitBaseline + 1, JSON.stringify(exitListeners().length - exitBaseline))
  t.ctx.top.state = 5 // the whole tree is unloading, as measured on real Cordis
  for (const dispose of t.ctx.disposers) dispose()
  check('G3t: the fiber teardown really ran (the scheduler is gone)',
    t.host.state.scheduler.timer === null, String(t.host.state.scheduler.timer))
  check('G3t: the listener is still on the process after the teardown',
    exitListeners().length === exitBaseline + 1 && typeof globalThis[EXIT_KEY] === 'function',
    JSON.stringify({ total: exitListeners().length, key: typeof globalThis[EXIT_KEY] }))
  try {
    emitSyntheticExit()
  } catch (error) {
    check('G3t: emitting exit threw', false, String(error))
  }
  check('G3t tree teardown: quitting still purges',
    fs.existsSync(tDir) === false,
    'session dir exists=' + fs.existsSync(tDir) +
    ' tracked=' + JSON.stringify(t.host.state.tracked))
  check('G3t: the bytes went to the trash, so the delete is recoverable',
    trashEntries().some((name) => name.indexOf(tId) >= 0), JSON.stringify(trashEntries()))
  check('G3t: the tracking file no longer lists the session',
    storeSessions().length === 0, JSON.stringify(storeSessions()))

  // ---- G3u: targeted dispose — disabling stops the quit purge ------------
  // Only this plugin's scope is disposed; the top fiber is untouched, so the
  // disposer must conclude "switched off, not quitting". The listener stays (it
  // cannot be removed without breaking G3t) and simply does nothing.
  resetStore()
  const u = await boot('targeted-dispose', { topState: 2 })
  const uId = 'session-targeted-keep'
  const uDir = makeSession('ws-disabled', uId)
  await u.host.track(uId)
  for (const dispose of u.ctx.disposers) dispose()
  check('G3u setup: the listener is still armed after a targeted teardown',
    exitListeners().length === exitBaseline + 1, JSON.stringify(exitListeners().length - exitBaseline))
  check('G3u: the host knows the hook is no longer owned by a live scope',
    u.host.state.hooks === false, String(u.host.state.hooks))
  // Two separate facts: the listener is STILL on the process (boolean stays
  // true — a disabled plugin never removes it), but it is stood down, which
  // the state field explains. `'suspended'` is the answer to "why did my
  // cleanup stop?", not `'none'` (no hook) or `'installed'` (still live).
  const g3uProbe = u.host.probe()
  check('G3u: a disabled hook is still present on the process (processExitHook === true)',
    g3uProbe.processExitHook === true, String(g3uProbe.processExitHook))
  check('G3u: a disabled hook reports state "suspended", not none/installed',
    g3uProbe.processExitHookState === 'suspended', String(g3uProbe.processExitHookState))
  try {
    emitSyntheticExit()
  } catch (error) {
    check('G3u: emitting exit threw', false, String(error))
  }
  check('G3u targeted dispose: a disabled plugin no longer deletes on quit',
    fs.existsSync(uDir) === true,
    'session dir exists=' + fs.existsSync(uDir) +
    ' tracked=' + JSON.stringify(u.host.state.tracked))
  check('G3u: the id is still in the tracking file',
    storeSessions().includes(uId), JSON.stringify(storeSessions()))

  // ---- G3r: hot reload — the live instance re-arms the hook --------------
  // A reload mounts the new scope BEFORE the old one disposes, so the old
  // scope's cleanup must not suspend the hook the new one just armed.
  resetStore()
  const r = await boot('reload-a', { topState: 2 })
  const rId = 'session-reload'
  const rDir = makeSession('ws-reload', rId)
  await r.host.track(rId)
  const ctxB = makeLifecycleCtx(new Map(), { topState: 2 })
  r.host.register(ctxB)
  check('G3r setup: the new scope owns the hook', r.host.state.exitHookCtx === ctxB)
  for (const dispose of r.ctx.disposers) dispose() // the old scope, no longer owner
  check('G3r setup: the stale disposer did not stand the hook down',
    exitListeners().length === exitBaseline + 1 && r.host.state.exitHookCtx === ctxB,
    JSON.stringify({ total: exitListeners().length }))
  try {
    emitSyntheticExit()
  } catch (error) {
    check('G3r: emitting exit threw', false, String(error))
  }
  check('G3r reload: the session is still cleaned up at quit',
    fs.existsSync(rDir) === false,
    'session dir exists=' + fs.existsSync(rDir))
  check('G3r: the tracking file was written by the live instance',
    storeSessions().length === 0, JSON.stringify(storeSessions()))

  // ---- G3f: the state cannot be read — fail open, keep deleting ----------
  // A ctx without a fiber (old host, test double) gives no signal at all. The
  // rule is "only suspend when the state was read AND is unchanged", so this
  // keeps the 1.1.6 behaviour instead of silently never cleaning up.
  resetStore()
  const f = await boot('no-fiber', { withFiber: false })
  const fId = 'session-no-fiber'
  const fDir = makeSession('ws-unknown', fId)
  await f.host.track(fId)
  for (const dispose of f.ctx.disposers) dispose()
  try {
    emitSyntheticExit()
  } catch (error) {
    check('G3f: emitting exit threw', false, String(error))
  }
  check('G3f fail-open: an unreadable top state keeps the 1.1.6 behaviour',
    fs.existsSync(fDir) === false,
    'session dir exists=' + fs.existsSync(fDir) +
    ' tracked=' + JSON.stringify(f.host.state.tracked))

  // ---- G3n: no hook on the process at all --------------------------------
  // A host that never registered has no listener. The boolean must be a real
  // false (NOT a truthy 'none' string — that would make a hookless process
  // look armed to any `if (probe.processExitHook)`), and the state says 'none'.
  {
    seq += 1
    const mod = await import(HOST + '?v089=no-hook-' + seq)
    const ctx = makeLifecycleCtx(new Map(), {})
    const host = mod.createTempSessionHost(ctx)      // deliberately NOT registered
    await host.ensureReady()
    const noHook = host.probe()
    check('G3n: no hook on the process -> processExitHook === false (a real boolean)',
      noHook.processExitHook === false, String(noHook.processExitHook))
    check('G3n: no hook on the process -> processExitHookState "none"',
      noHook.processExitHookState === 'none', String(noHook.processExitHookState))
  }

  // ---- G3e: source contract -------------------------------------------
  const hookBody = (HOST_SRC.split('const EXIT_HOOK_KEY')[1] || '').split('// daily cleanup scheduler')[0]
  const effectAt = hookBody.indexOf('hostCtx.effect(() => {')
  const disposerBody = effectAt >= 0
    ? hookBody.slice(hookBody.indexOf('return function ()', effectAt),
      hookBody.indexOf("}, 'dsh-sidebar-suite: quit cleanup')", effectAt))
    : ''
  check('G3e: the hook is registered through ctx.effect',
    effectAt >= 0, 'installExitHook does not own an effect')
  check('G3e: the disposer decides the suspension from the top fiber state',
    disposerBody.length > 0 && /topFiberState\(boundCtx\)/.test(disposerBody) &&
    /exitHookSuspended = true/.test(disposerBody), disposerBody.slice(0, 240))
  check('G3e: the disposer never removes the process listener',
    disposerBody.length > 0 && !/process\.removeListener/.test(disposerBody) &&
    !/process\.off\(/.test(disposerBody), disposerBody.slice(0, 240))
  check('G3e: it compares against the state read at mount, never a literal',
    /exitHookTopState !== 'unknown'/.test(disposerBody) &&
    /now === exitHookTopState/.test(disposerBody) &&
    !/===\s*\d/.test(disposerBody), disposerBody.slice(0, 240))
  check('G3e: only "read at mount AND unchanged" suspends the hook',
    /if \(exitHookTopState !== 'unknown' && now === exitHookTopState\)/.test(disposerBody),
    disposerBody.slice(0, 240))
  // This locks the CALL SHAPE, not whether the walk is correct: swapping
  // topFiberState for one that always returns 'unknown' still passes it. The
  // walk's correctness is pinned in test_093 (shape matrix) and test_092 (real
  // lifecycle) — do not delete those two on the strength of this line.
  check('G3e: the mount state is captured in attach, not in the handler',
    /exitHookTopState = hostCtx \? topFiberState\(hostCtx\) : 'unknown'/.test(hookBody) &&
    /if \(exitHookSuspended\) return/.test(hookBody))
  check('G3e: register passes the ctx back in',
    /installExitHook\(hostCtx\)/.test(HOST_SRC))
  // The rationale has to survive in the source, or the next reader will
  // "simplify" this back into a removeListener and break every graceful quit.
  check('G3e: the comment keeps the measured evidence and the host shutdown order',
    /shutdown\.shutdown\(0\)/.test(HOST_SRC) &&
    /fiber\.dispose\(\)/.test(HOST_SRC) &&
    /"mode":"tree"/.test(HOST_SRC) &&
    /"mode":"targeted"/.test(HOST_SRC),
    'the lifecycle rationale was removed from installExitHook')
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
