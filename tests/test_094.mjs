// dsh-sidebar-suite 1.1.8 (in progress) — G6: the idle heartbeat skips work.
//
// The 1.5 s heartbeat used to run a FULL pass every tick: resolve, measure,
// paint, apply rows — even when nothing on the page had changed. At 66
// sessions that measured ~117 ms per minute of idle CPU, 87% of everything
// the plugin does while the user is not touching it. It exists only as a
// safety net: the real change signals are the observers inside paint(), and
// their one blind spot is the host replacing the observed root itself, which
// kills an observer watching that root's children.
//
// 1.1.8 gives the heartbeat three parts, and this suite pins each one:
//
//   G1  an idle tick is nearly free (compare-first fast path);
//   G2  a root replacement is noticed by a parent-level observer, not by
//       waiting for the next tick;
//   G3  a slow 10 s forced pass repairs what nobody reported;
//   G4  observer events still run a FULL pass (no over-skipping);
//   G5  parent-level noise (unrelated sibling changes) is filtered out, so
//       the fast path survives it.
//
// Red-green: G1/G2/G3 fail on the pre-1.1.8 heartbeat (full pass every tick,
// no parent observer, no slow pass); G4/G5 are regression guards that must
// stay green both before and after.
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

// ---------------------------------------------------------------- timers
// Intervals are registered with their period so a test can fire exactly one
// kind of tick (1.5 s heartbeat vs 10 s fallback) without real time passing.
function makeTimers() {
  let next = 1
  const timeouts = []
  const intervals = []
  return {
    setTimeout(fn, ms) { const id = next; next += 1; timeouts.push({ id, fn, ms }); return id },
    clearTimeout(id) {
      const i = timeouts.findIndex((t) => t.id === id)
      if (i >= 0) timeouts.splice(i, 1)
    },
    setInterval(fn, ms) { const id = next; next += 1; intervals.push({ id, fn, ms }); return id },
    clearInterval(id) {
      const i = intervals.findIndex((t) => t.id === id)
      if (i >= 0) intervals.splice(i, 1)
    },
    fireTimeout(ms) {
      const due = timeouts.filter((t) => t.ms === ms)
      for (const t of due) {
        const i = timeouts.indexOf(t)
        if (i >= 0) timeouts.splice(i, 1)
        t.fn()
      }
      return due.length
    },
    fireInterval(ms, times) {
      const n = times || 1
      let ran = 0
      for (let k = 0; k < n; k += 1) {
        for (const t of intervals.slice()) {
          if (t.ms === ms) { t.fn(); ran += 1 }
        }
      }
      return ran
    },
    intervalsOf(ms) { return intervals.filter((t) => t.ms === ms).length },
  }
}

// ---------------------------------------------------------------- queries
// Count every LOGICAL selector query the bundle makes. The stub's
// Doc.querySelector is implemented on top of El.querySelector, which is
// implemented on top of El.querySelectorAll — wrapping those prototypes
// naively multiplies one real lookup into three counted calls, so the wrap
// counts only the outermost entry (re-entrancy guard below).
let queryCount = 0
let queryDepth = 0
let queryInside = false
function installQueryCounter(protos) {
  for (const proto of protos) {
    if (!proto || proto.__dsbsCounted) continue
    proto.__dsbsCounted = true
    for (const method of ['querySelector', 'querySelectorAll']) {
      const original = proto[method]
      if (typeof original !== 'function') continue
      proto[method] = function (...args) {
        if (queryDepth > 0 && !queryInside) {
          queryInside = true
          try { return original.apply(this, args) } finally { queryInside = false; queryCount += 1 }
        }
        return original.apply(this, args)
      }
    }
  }
}
function queries(fn) {
  const before = queryCount
  queryDepth += 1
  try { fn() } finally { queryDepth -= 1 }
  return queryCount - before
}
async function queriesAsync(fn) {
  const before = queryCount
  queryDepth += 1
  try { await fn() } finally { queryDepth -= 1 }
  return queryCount - before
}

// ---------------------------------------------------------------- host DOM
function makeRoot(doc) {
  const root = doc.createElement('div')
  root.className = 'wtg9ga_scrollArea'
  const nav = doc.createElement('nav')
  nav.className = 'wtg9ga_panelList'
  nav.appendChild(doc.createElement('div'))
  const region = doc.createElement('div')
  region.className = 'wtg9ga_regionArea'
  const workspaces = doc.createElement('div')
  workspaces.setAttribute('data-slot', 'sidebar.workspaces')
  region.appendChild(workspaces)
  root.appendChild(nav)
  root.appendChild(region)
  return { root, nav, region, workspaces }
}

const TEMP_IDS = ['session-094-a', 'session-094-b']
function makeStatus(count, revision) {
  return {
    ok: true,
    env: { plugin: '1.1.7', dshClient: '0.2.3', node: '24.9.0', platform: 'win32' },
    routes: { registered: 14, errors: [], paths: [] },
    tempCount: count,
    trash: { prunes: 0, kept: 0, bytes: 0 },
    keepDeleted: true,
    configRevision: revision,
  }
}

// ---------------------------------------------------------------- sandbox
// `ids` is a live array so a test can empty it and prove the fast path stops
// sweeping once nothing is tagged (G6). `control.revision` lets that test bump
// the status revision, which is what makes the client re-read the id list.
function buildClient(ids) {
  const sessionIds = Array.isArray(ids) ? ids : TEMP_IDS.slice()
  const control = { revision: 3 }
  const timers = makeTimers()
  const tree = buildSidebar()
  const doc = tree.doc
  const storage = new Map()
  const observers = []

  installQueryCounter([doc && Object.getPrototypeOf(doc), tree.root && Object.getPrototypeOf(tree.root)])

  class MutationObserverStub {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this) }
    observe(target) { this.targets.push(target) }
    disconnect() { this.targets = [] }
    takeRecords() { return [] }
  }
  class ResizeObserverStub {
    constructor(callback) { this.callback = callback }
    observe() {}
    disconnect() {}
  }

  const fetchStub = async (url) => {
    const name = (String(url).split('dsh-temp-session.')[1] || '').split('?')[0]
    const body = (function () {
      if (name === 'status') return makeStatus(sessionIds.length, control.revision)
      if (name === 'config') return { ok: true, showButton: true, inChatMode: 'hide', buttonStyle: 'pair',
        expandAllSessions: true, rowMenu: true, deleteOnExit: true, scheduleDelete: false,
        scheduleTime: '03:00', maxKept: 20, keepDeleted: true, keepDeletedDays: 7,
        configFile: 'C:/fake/temp-session-config.txt', configRevision: 3, found: true,
        schedule: { enabled: false, time: '03:00', nextRunAt: null, lastRunAt: null } }
      if (name === 'list') return { ok: true, ids: sessionIds.slice(), count: sessionIds.length, maxKept: 20,
        entries: sessionIds.map((id) => ({ id, title: id })) }
      return { ok: true }
    })()
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const sandbox = {
    window: {
      __ModuleLoader__: { load(entry) { sandbox.__entry = entry } },
      getComputedStyle: () => ({ position: 'static', display: 'block' }),
      addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
      open() { return null },
      setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
      setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    },
    document: doc,
    navigator: { language: 'zh-CN', clipboard: { writeText: () => Promise.resolve() } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    fetch: fetchStub,
    Request, Response, URL, URLSearchParams,
    Event: class { constructor(type) { this.type = type } },
    MouseEvent: class { constructor(type) { this.type = type } },
    MutationObserver: MutationObserverStub,
    ResizeObserver: ResizeObserverStub,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    requestAnimationFrame: (cb) => timers.setTimeout(cb, 0),
    cancelAnimationFrame: (id) => timers.clearTimeout(id),
    console,
  }
  sandbox.window.document = doc
  sandbox.window.localStorage = sandbox.localStorage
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
  }
  mod.apply(ctx)
  const service = published.sidebarSuite || sandbox.window.__dshSidebarSuite
  return { tree, doc, service, timers, observers, sandbox, control }
}

// scheduleSync chains microtasks and 0-ms timeouts; drain both, repeatedly.
async function drain(timers) {
  for (let i = 0; i < 6; i += 1) {
    await settle()
    timers.fireTimeout(0)
    await settle()
  }
}

// Deliver records only to observers actually watching `node` — a real
// MutationObserver does not fire for a detached target, so the parent-level
// records must NOT reach the old root's childList observer.
function fireMutation(observers, node, records) {
  let fired = 0
  for (const o of observers) {
    if (o.targets.indexOf(node) >= 0) { o.callback(records, o); fired += 1 }
  }
  return fired
}

function barsIn(root) {
  return root.querySelectorAll('[data-dsbs-bar]').length
}

// ---------------------------------------------------------------- tests
async function main() {
  // ==== G1: an idle heartbeat is nearly free ==============================
  {
    const app = buildClient()
    await drain(app.timers)
    await drain(app.timers)

    const idle = await queriesAsync(async () => {
      app.timers.fireInterval(1500, 1)
      await drain(app.timers)
    })
    check('G1: an idle 1.5 s tick costs almost no queries', idle <= 3, 'got ' + idle)

    // And it stays cheap: five quiet minutes of ticks. The measured fast path
    // is 2 logical queries per tick (chat-mode probe + temp-row sweep), so the
    // budget is 3 per tick with no slack for a full pass sneaking back in
    // (a full pass measured 45).
    const idle5 = await queriesAsync(async () => {
      app.timers.fireInterval(1500, 5)
      await drain(app.timers)
    })
    check('G1b: five idle ticks together stay cheap', idle5 <= 15, 'got ' + idle5)

    const bar = barsIn(app.tree.root)
    check('G1c: the bar is still mounted after idle ticks', bar === 1, 'got ' + bar)
  }

  // ==== G2: root replacement is caught by the parent observer =============
  {
    const app = buildClient()
    await drain(app.timers)
    const oldRoot = app.tree.root
    const parent = oldRoot.parentNode
    const fresh = makeRoot(app.doc)
    parent.removeChild(oldRoot)
    parent.appendChild(fresh.root)

    const fired = fireMutation(app.observers, parent, [
      { type: 'childList', removedNodes: [oldRoot], addedNodes: [fresh.root] },
    ])
    await drain(app.timers)

    check('G2: a parent-level observer is registered for the root', fired >= 1, 'fired=' + fired)
    check('G2b: the bar re-mounts into the replacement root without a heartbeat tick',
      barsIn(fresh.root) >= 1, 'bars=' + barsIn(fresh.root))
    check('G2c: the detached old root is left alone', barsIn(oldRoot) === 0, 'bars=' + barsIn(oldRoot))
  }

  // ==== G3: the slow pass repairs what nobody reported ====================
  {
    const app = buildClient()
    await drain(app.timers)
    const bar = app.tree.root.querySelector('[data-dsbs-bar]')
    // Sabotage silently: no observer event, no rowsDirty. Only the forced
    // slow pass can notice this.
    bar.parentNode.removeChild(bar)
    await drain(app.timers)

    check('G3: a 10 s fallback interval exists', app.timers.intervalsOf(10000) >= 1,
      'intervals=' + app.timers.intervalsOf(10000))

    // Two quiet heartbeat ticks must NOT repair it (that is the fast path
    // doing its job); the slow pass must.
    app.timers.fireInterval(1500, 2)
    await drain(app.timers)
    check('G3b: idle ticks do not silently repair (they are the fast path)',
      barsIn(app.tree.root) === 0, 'bars=' + barsIn(app.tree.root))

    const repair = await queriesAsync(async () => {
      app.timers.fireInterval(10000, 1)
      await drain(app.timers)
    })
    check('G3c: the 10 s pass repairs the silent loss', barsIn(app.tree.root) >= 1,
      'bars=' + barsIn(app.tree.root))
    check('G3d: the 10 s pass is a FULL pass, not a stub', repair >= 5, 'queries=' + repair)
  }

  // ==== G4: observer events still run a full pass (no over-skipping) =====
  {
    const app = buildClient()
    await drain(app.timers)
    const root = app.tree.root
    const region = root.querySelectorAll('.wtg9ga_regionArea')[0]
    const row = app.doc.createElement('div')
    region.appendChild(row)

    const work = await queriesAsync(async () => {
      fireMutation(app.observers, root, [{ type: 'childList', addedNodes: [row], removedNodes: [] }])
      await drain(app.timers)
    })
    check('G4: a root childList event still runs a full pass', work >= 5, 'queries=' + work)

    const after = await queriesAsync(async () => {
      app.timers.fireInterval(1500, 1)
      await drain(app.timers)
    })
    check('G4b: the tick after a full pass is cheap again', after <= 3, 'got ' + after)
  }

  // ==== G5: parent-level noise is filtered out ===========================
  {
    const app = buildClient()
    await drain(app.timers)
    const parent = app.tree.root.parentNode
    const sibling = app.doc.createElement('div')
    parent.appendChild(sibling)

    const noise = await queriesAsync(async () => {
      fireMutation(app.observers, parent, [{ type: 'childList', addedNodes: [sibling], removedNodes: [] }])
      await drain(app.timers)
    })
    check('G5: an unrelated sibling change does not trigger a full pass', noise <= 3, 'queries=' + noise)
  }

  // ==== G6: the temp-row sweep is skipped when nothing is tagged =========
  // 2.0.2 perf review: `applyTempRows()` is the only document-wide query on
  // the fast path. With no tracked ids and no tagged row it cannot do any
  // work, so the scan must not happen at all — while still untagging a row
  // the moment the tracked set empties (a skipped scan must never leave a
  // stale TEMP badge behind).
  {
    const ids = ['session-094-a']
    const app = buildClient(ids)
    await drain(app.timers)
    await drain(app.timers)

    const row = app.doc.createElement('div')
    row.setAttribute('data-row-key', 'session:session-094-a')
    app.tree.root.appendChild(row)
    fireMutation(app.observers, app.tree.root, [{ type: 'childList', addedNodes: [row], removedNodes: [] }])
    await drain(app.timers)
    check('G6: a tracked temp row is tagged', row.getAttribute('data-dsbs-temp-row') === '1',
      row.getAttribute('data-dsbs-temp-row'))

    ids.length = 0
    app.control.revision = 4
    app.timers.fireInterval(3000, 1)
    await drain(app.timers)
    check('G6b: emptying the tracked set untags the row on the next tick',
      row.hasAttribute('data-dsbs-temp-row') === false)

    const sweepFree = await queriesAsync(async () => {
      app.timers.fireInterval(1500, 5)
      await drain(app.timers)
    })
    check('G6c: with nothing tagged, idle ticks no longer scan the row list', sweepFree <= 5,
      'queries=' + sweepFree)
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed')
  if (fail > 0) process.exitCode = 1
}

main()
