// dsh-sidebar-suite 1.1.9 (in progress) — focus-on-launch fires once per APP
// SESSION, not once per page load.
//
// The 1.1.3 focusOnLaunch switch is implemented as "focus on the first config
// push after the renderer loads". The renderer reloads for many reasons
// (crash recovery, plugin updates applying, host-driven navigation), and every
// reload re-armed the gate — so DSH jumped to the foreground over whatever the
// user was doing, at unpredictable times (2026-12-01 report: 09:10, 09:11,
// 09:28 reloads -> three steals in one morning).
//
// The fix gates the focus on a sessionStorage marker: it survives reloads and
// crash recovery of the same app run and dies with the real window, which is
// exactly "did this app run already focus?".
//
//   G1  a cold start focuses once (the feature must keep working);
//   G2  a RELOAD of the same app session must NOT focus again  <- the fix;
//   G3  the switch off means no focus;
//   G4  unavailable sessionStorage falls through to the old behaviour
//       (the gate must never break the feature);
//   G5  a throwing sessionStorage behaves like G4.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSidebar } from './dom-stub.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const SRC = fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra === undefined ? '' : '  ->  ' + JSON.stringify(extra))) }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

function makeSessionStorage(initial) {
  const map = new Map(initial || [])
  return {
    map,
    stub: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)) },
      removeItem: (k) => { map.delete(k) },
    },
  }
}

function makeStatus() {
  return {
    ok: true,
    env: { plugin: '1.1.8', dshClient: '0.2.3', node: '24.9.0', platform: 'win32' },
    routes: { registered: 14, errors: [], paths: [] },
    tempCount: 0,
    trash: { prunes: 0, kept: 0, bytes: 0 },
    keepDeleted: true,
    configRevision: 3,
  }
}

/**
 * Boot the real bundle in a sandbox and adopt a config controller whose
 * focusOnLaunch flag is `focusOnLaunch`. Returns the counters that the focus
 * path touches: window.focus calls and focus-window route calls.
 */
async function bootClient(opts) {
  const o = opts || {}
  const tree = buildSidebar()
  const doc = tree.doc
  const storage = o.localStorage || new Map()
  const session = o.sessionStorage // { stub } or undefined
  let focusWindowCalls = 0
  let windowFocusCalls = 0
  let windowFocusThrew = o.windowFocusThrows || false

  const fetchStub = async (url) => {
    const text = String(url)
    if (text.indexOf('focus-window') >= 0) { focusWindowCalls += 1; return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }) }
    const name = (text.split('dsh-temp-session.')[1] || '').split('?')[0]
    const body = (function () {
      if (name === 'status') return makeStatus()
      if (name === 'config') return { ok: true, showButton: true, inChatMode: 'hide', buttonStyle: 'pair',
        expandAllSessions: true, rowMenu: true, deleteOnExit: false, scheduleDelete: false,
        scheduleTime: '03:00', maxKept: 20, keepDeleted: true, keepDeletedDays: 7,
        configFile: 'C:/fake/temp-session-config.txt', configRevision: 3, found: true,
        schedule: { enabled: false, time: '03:00', nextRunAt: null, lastRunAt: null } }
      return { ok: true }
    })()
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const timers = { setTimeout(fn) { return setTimeout(fn, 0) }, clearTimeout(id) { clearTimeout(id) }, setInterval() { return 0 }, clearInterval() {} }

  const controller = {
    getSnapshot: () => ({ value: { mode: 'b', tab: 'ext', showQuickSwitch: false, focusOnLaunch: o.focusOnLaunch !== false } }),
    subscribe(cb) { try { cb() } catch (e) { void e } ; return () => {} },
  }
  const configFormsService = {
    get(name) { return name === 'dsh-sidebar-suite' ? controller : null },
  }

  const sandbox = {
    window: {
      __ModuleLoader__: { load(entry) { sandbox.__entry = entry } },
      getComputedStyle: () => ({ position: 'static', display: 'block' }),
      addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
      open() { return null },
      focus() { windowFocusCalls += 1; if (windowFocusThrew) throw new Error('focus denied') },
      setInterval: timers.setInterval, clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    },
    document: doc,
    navigator: { language: 'zh-CN', clipboard: { writeText: () => Promise.resolve() } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: session ? session.stub : undefined,
    fetch: fetchStub,
    Request, Response, URL, URLSearchParams,
    Event: class { constructor(t) { this.type = t } },
    MouseEvent: class { constructor(t) { this.type = t } },
    MutationObserver: class { constructor() {} observe() {} disconnect() {} takeRecords() { return [] } },
    ResizeObserver: class { constructor() {} observe() {} disconnect() {} },
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    requestAnimationFrame: (cb) => timers.setTimeout(cb),
    cancelAnimationFrame: (id) => timers.clearTimeout(id),
    console,
  }
  sandbox.window.document = doc
  sandbox.window.localStorage = sandbox.localStorage
  sandbox.window.sessionStorage = session ? session.stub : undefined
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(SRC, sandbox, { filename: 'client.js' })

  const ReactStub = { createElement: () => null, useState: (v) => [v, () => {}], useEffect() {}, Fragment: 'Fragment' }
  const mod = sandbox.__entry.factory(() => ReactStub)
  const published = {}
  const ctx = {
    locale: { getSnapshot: () => ({ active: 'zh-CN' }), subscribe() { return () => {} }, register() { return () => {} } },
    effect(fn) { return fn() },
    get() { return undefined },
    inject(deps, cb) { if (typeof cb === 'function') cb({ slots: { inject() {}, register() { return () => {} } }, configForms: undefined }) },
    provide(name, value) { published[name] = value },
    get(name) {
      if (name === 'configForms') return configFormsService
      return undefined
    },
  }
  mod.apply(ctx)
  void published

  // configForms adoption happens via ctx.get in the plugin's own wiring; the
  // stub above answers it. Drain the async pipeline so the focus path lands.
  for (let i = 0; i < 4; i += 1) { await settle(); await Promise.resolve() }
  await new Promise((r) => setTimeout(r, 20))
  await settle()

  return { focusCount: windowFocusCalls, routeCount: focusWindowCalls, session }
}

async function main() {
  // ==== G1: cold start focuses once ========================================
  {
    const r = await bootClient({ focusOnLaunch: true, sessionStorage: makeSessionStorage() })
    check('G1: a cold start fires the launch focus (window.focus)', r.focusCount === 1, 'got ' + r.focusCount)
    check('G1: a cold start calls the focus-window route', r.routeCount === 1, 'got ' + r.routeCount)
  }

  // ==== G2: a reload of the same app session must NOT focus ================
  {
    // The marker is produced by the cold run itself (set-then-read contract),
    // not pre-planted by the test.
    const session = makeSessionStorage()
    await bootClient({ focusOnLaunch: true, sessionStorage: session })
    check('G2 setup: the cold run left the session marker', session.map.get('dsbs.focusLaunchDone') === '1',
      JSON.stringify(session.map.get('dsbs.focusLaunchDone')))
    const r2 = await bootClient({ focusOnLaunch: true, sessionStorage: session })
    check('G2: a same-session reload does not steal the foreground', r2.focusCount === 0 && r2.routeCount === 0,
      'focus=' + r2.focusCount + ' route=' + r2.routeCount)
  }

  // ==== G3: the switch off means no focus ==================================
  {
    const r = await bootClient({ focusOnLaunch: false, sessionStorage: makeSessionStorage() })
    check('G3: focusOnLaunch off fires nothing', r.focusCount === 0 && r.routeCount === 0,
      'focus=' + r.focusCount + ' route=' + r.routeCount)
  }

  // ==== G4: unavailable sessionStorage keeps the feature ===================
  {
    const r = await bootClient({ focusOnLaunch: true, sessionStorage: undefined })
    check('G4: no sessionStorage still focuses (feature not broken)', r.focusCount === 1 && r.routeCount === 1,
      'focus=' + r.focusCount + ' route=' + r.routeCount)
  }

  // ==== G5: a throwing sessionStorage keeps the feature ====================
  {
    const throwing = { stub: { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } } }
    const r = await bootClient({ focusOnLaunch: true, sessionStorage: throwing })
    check('G5: a throwing sessionStorage still focuses', r.focusCount === 1 && r.routeCount === 1,
      'focus=' + r.focusCount + ' route=' + r.routeCount)
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed')
  if (fail > 0) process.exitCode = 1
}

main()
