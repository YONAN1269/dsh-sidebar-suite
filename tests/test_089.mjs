// dsh-sidebar-suite 1.1.7 — G3: a disposed plugin must not delete on quit.
//
// 1.1.6 registered the quit hook with `process.once('exit', wrapped)` keyed on
// `globalThis[EXIT_HOOK_KEY]`, and only ever handled "a newer instance replaces
// the older one". There was no disposer at all (the module's single
// `removeListener` lives inside that replacement path), so disabling the plugin
// — which runs every `ctx.effect` disposer — stopped the scheduler and left the
// exit listener armed. Quitting DSH then deleted sessions the user had just
// been told were no longer managed by a disabled plugin.
//
// 1.1.7 registers the hook through `hostCtx.effect(...)`, exactly like the daily
// scheduler: the disposer removes the listener, drops the global handle and
// makes any already-captured handler inert. The "newer instance replaces the
// older one" contract survives, and a ctx without `effect` (tests, old hosts)
// keeps the old behaviour instead of throwing.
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
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\n', 'utf8')

  // ---- G3a: injected exit hook — disposed means inert --------------------
  // The test-only injection path (opts.hooks.onExit) is how the suites drive
  // the quit hook without exiting Node. A disabled plugin must neutralise it
  // too, otherwise the regression test cannot see the production behaviour.
  const handlers = []
  const injected = await boot('injected', { hooks: { onExit(handler) { handlers.push(handler) } } })
  const injectedDir = makeSession('ws-dispose', 'session-dispose-injected')
  await injected.host.track('session-dispose-injected')
  check('G3a setup: the quit hook was injected', handlers.length === 1, String(handlers.length))
  check('G3a setup: the hook is live before disposal', injected.host.state.hooks === true)
  for (const dispose of injected.ctx.disposers) dispose()
  check('G3a: disposal is reported through the host state', injected.host.state.hooks === false,
    String(injected.host.state.hooks))
  for (const handler of handlers) {
    try { handler() } catch (error) { check('G3a: the disposed handler threw', false, String(error)) }
  }
  check('G3 exit hook: a disposed plugin no longer deletes on quit',
    fs.existsSync(injectedDir),
    'session dir exists=' + fs.existsSync(injectedDir) +
    ' tracked=' + JSON.stringify(injected.host.state.tracked))
  check('G3a: the id is still tracked after the false quit',
    injected.host.state.tracked.includes('session-dispose-injected'),
    JSON.stringify(injected.host.state.tracked))

  // ---- G3b: the real process hook — disposed means uninstalled ----------
  const real = await boot('process')
  const h1 = globalThis[EXIT_KEY]
  check('G3b setup: a process exit listener was installed', typeof h1 === 'function' &&
    exitListeners().includes(h1))
  const realDir = makeSession('ws-dispose', 'session-dispose-process')
  await real.host.track('session-dispose-process')

  // A hot reload applies the same singleton host with a NEW ctx. The new one
  // must take the hook over (1.1.6 contract) instead of leaving two listeners.
  const reloadRoutes = new Map()
  const ctx2 = makeEffectCtx(reloadRoutes)
  real.host.register(ctx2)
  const h2 = globalThis[EXIT_KEY]
  check('G3b: a re-apply replaces the previous process listener',
    typeof h2 === 'function' && h2 !== h1 &&
    exitListeners().includes(h2) && !exitListeners().includes(h1),
    JSON.stringify({ total: exitListeners().length }))

  // Cordis disposes the OLD scope after the new one is up: its disposer must
  // not disarm the hook the new scope now owns.
  for (const dispose of real.ctx.disposers) dispose()
  check('G3b: a stale disposer leaves the new hook installed',
    globalThis[EXIT_KEY] === h2 && exitListeners().includes(h2))

  for (const dispose of ctx2.disposers) dispose()
  check('G3b: disposing the current scope removes the process listener',
    globalThis[EXIT_KEY] === undefined && !exitListeners().includes(h2),
    JSON.stringify({ key: typeof globalThis[EXIT_KEY], total: exitListeners().length }))
  // Node would not call it any more, but a handler captured earlier (a queued
  // 'exit' emission, a test double) must not be able to delete either.
  try { h2() } catch (error) { check('G3b: the disposed handler threw', false, String(error)) }
  check('G3b: a captured handler is inert after disposal', fs.existsSync(realDir),
    'session dir exists=' + fs.existsSync(realDir))

  // ---- G3c: a ctx without effect keeps the old behaviour ----------------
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
  check('G3c: nothing was registered through a missing effect',
    plainHost.state.exitHookCtx === null)

  // ---- G3d: source contract -------------------------------------------
  check('G3d: the hook is registered through ctx.effect',
    /function installExitHook\(hostCtx\)[\s\S]{0,1200}?hostCtx\.effect\(/.test(HOST_SRC))
  check('G3d: the disposer removes the listener and the global handle',
    /process\.removeListener\('exit'[\s\S]{0,200}?delete globalThis\[EXIT_HOOK_KEY\]/.test(HOST_SRC))
  check('G3d: register passes the ctx in',
    /installExitHook\(hostCtx\)/.test(HOST_SRC))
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
