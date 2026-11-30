// dsh-sidebar-suite 1.1.7 — G5: the manual cleanup button asks twice.
//
// The detail page's "clean up now" button was the only BULK destructive entrance
// in the product with no confirmation: every other irreversible control on the
// same page (trash row delete, empty trash, per-session delete, keep-all) arms
// on the first click and acts on the second. With KEEP_DELETED on a mis-click was
// recoverable from the trash — but a user who had turned the trash off got one
// irreversible, bulk, disk-level delete from a single stray click, and the
// button did not even say so.
//
// 1.1.7 gives purgeNow() the same 5-second arm contract, and makes the resting
// label tell the truth when the trash is off: "permanently delete N temp
// sessions".
//
// This suite drives the real bundle through the same fake React/timer sandbox
// the other detail-page suites use, so the arm is observed as a user would see
// it: one click, nothing happens; second click, the POST goes out; 5s without a
// second click, the arm expires by itself.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSidebar, sbTimeout } from './dom-stub.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const SRC = fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra === undefined ? '' : '  ->  ' + JSON.stringify(extra))) }
}
const settle = () => new Promise((r) => setTimeout(r, 0))
const CJK = /[\u4e00-\u9fa5]/

function makeTimers() {
  let next = 1
  const timers = []
  return {
    setTimeout(fn, ms) { const id = next; next += 1; timers.push({ id, fn, ms }); return id },
    clearTimeout(id) {
      const i = timers.findIndex((t) => t.id === id)
      if (i >= 0) timers.splice(i, 1)
    },
    setInterval() { const id = next; next += 1; return id },
    clearInterval() {},
    pending(ms) { return timers.filter((t) => ms === undefined || t.ms === ms).length },
    fireTimeout(ms) {
      const due = timers.filter((t) => t.ms === ms)
      for (const timer of due) {
        const i = timers.indexOf(timer)
        if (i >= 0) timers.splice(i, 1)
        timer.fn()
      }
      return due.length
    },
  }
}

function findAll(node, pred, out) {
  const found = out || []
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, pred, found)
    return found
  }
  if (pred(node)) found.push(node)
  if (node.children) findAll(node.children, pred, found)
  return found
}
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (node.children) return node.children.map(textOf).join(' ')
  return ''
}
function buttonWithText(tree, text) {
  return findAll(tree, (n) => n.type === 'button' && textOf(n).indexOf(text) >= 0)[0] || null
}

const TEMP_IDS = ['session-091-alpha', 'session-091-beta']

function makeStatus(keepDeleted, tempCount, opts) {
  const extra = opts || {}
  return {
    ok: true,
    env: { plugin: '1.1.7', dshClient: '0.2.3', node: '24.9.0', platform: 'win32' },
    routes: {
      registered: 14, errors: [],
      paths: ['status', 'list', 'config', 'track', 'untrack', 'remove', 'purge', 'probe', 'paths',
        'trash', 'trash-restore', 'trash-delete', 'trash-empty', 'keep-all']
        .map((n) => '/api/dsh-temp-session.' + n),
    },
    tempCount,
    trash: { prunes: 0, kept: 0, bytes: 0 },
    keepDeleted,
    // 1.1.7: the two reasons the cleanup cannot do its job. Rendered as their
    // own rows in the host-checks badge instead of hiding in the API row.
    storeQuarantined: extra.storeQuarantined,
    configUnread: extra.configUnread,
    configIgnored: extra.configIgnored,
  }
}

function makePolicy(keepDeleted) {
  return {
    ok: true, showButton: true, inChatMode: 'hide', buttonStyle: 'pair',
    expandAllSessions: true, rowMenu: true, deleteOnExit: true, scheduleDelete: false,
    scheduleTime: '03:00', maxKept: 20, keepDeleted, keepDeletedDays: 7,
    configFile: 'C:/fake/temp-session-config.txt', configRevision: 3, configReloads: 1,
    configReloadSource: 'boot', found: true,
    schedule: { enabled: false, time: '03:00', nextRunAt: null, lastRunAt: null },
  }
}

/** Mount the plugin detail page against a stub host and return its controls. */
function mountDetail(options) {
  const opts = options || {}
  const keepDeleted = opts.keepDeleted !== false
  const timers = makeTimers()
  const tree = buildSidebar()
  const doc = tree.doc
  const row = doc.createElement('div')
  row.setAttribute('class', 'wtg9ga_newSessionRow')
  const hostButton = doc.createElement('button')
  hostButton.setAttribute('class', 'wtg9ga_newSession')
  const outlet = doc.createElement('div')
  outlet.setAttribute('data-slot', 'sidebar.session.action')
  const seat = doc.createElement('div')
  seat.setAttribute('data-dsbs-temp-anchor', '')
  seat.setAttribute('data-dsbs-temp-slot', '')
  row.appendChild(hostButton)
  row.appendChild(outlet)
  outlet.appendChild(seat)
  tree.root.appendChild(row)

  const requests = []
  const storage = new Map()
  let stateIdx = 0
  const stateOverrides = []
  const effects = []
  const ReactStub = {
    createElement(type, props) {
      return { type, props: props || {}, children: Array.prototype.slice.call(arguments, 2) }
    },
    useState(initial) {
      const i = stateIdx++
      const value = stateOverrides[i] === undefined ? initial : stateOverrides[i]
      const setter = (next) => {
        stateOverrides[i] = typeof next === 'function' ? next(stateOverrides[i]) : next
      }
      return [value, setter]
    },
    useEffect(fn) { effects.push(fn) },
    Fragment: 'Fragment',
  }
  const fetchStub = async (url, init) => {
    const target = String(url)
    const method = (init && init.method) || 'GET'
    requests.push({ url: target, method })
    const name = (target.split('dsh-temp-session.')[1] || '').split('?')[0]
    const body = (function () {
      if (name === 'status') return makeStatus(keepDeleted, TEMP_IDS.length, opts)
      if (name === 'config') return makePolicy(keepDeleted)
      if (name === 'list') {
        return { ok: true, ids: TEMP_IDS.slice(), count: TEMP_IDS.length, maxKept: 20,
          entries: TEMP_IDS.map((id) => ({ id, title: id })) }
      }
      if (name === 'trash') {
        return { ok: true, keepDeleted, keepDeletedDays: 7, caps: { entries: 20, bytes: 2048 },
          totalBytes: 0, entries: [] }
      }
      if (name === 'purge') {
        return opts.purgeBody || { ok: true, removed: 2, zombies: 0, tried: 2, blocked: [], failed: [] }
      }
      return { ok: true }
    })()
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const host0 = {
    __ModuleLoader__: { load(entry) { sandbox.__entry = entry } },
    getComputedStyle: () => ({ position: 'static', display: 'block' }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    open() { return null },
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
  }
  const sandbox = {
    window: host0,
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
    KeyboardEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init) } },
    MutationObserver: class { constructor(cb) { this.cb = cb } observe() {} disconnect() {} takeRecords() { return [] } },
    ResizeObserver: class { observe() {} disconnect() {} },
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    requestAnimationFrame: (cb) => sbTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    console,
    require(name) { return name === 'react' ? ReactStub : null },
  }
  sandbox.window.document = doc
  sandbox.window.localStorage = sandbox.localStorage
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(SRC, sandbox, { filename: 'client.js' })

  const mod = sandbox.__entry.factory(() => ReactStub)
  const registered = []
  const slots = {
    inject(name, cb) { if (typeof cb === 'function') cb() },
    register(spec, component) { registered.push({ spec, component }); return () => {} },
  }
  const ctx = {
    locale: { getSnapshot: () => ({ active: 'zh-CN' }), subscribe() { return () => {} }, register() { return () => {} } },
    effect(fn) { return fn() },
    get() { return undefined },
    inject(deps, cb) { if (typeof cb === 'function') cb({ slots, configForms: undefined }) },
    provide() {},
  }
  mod.apply(ctx)
  const configEntry = registered.find((r) => r.spec && r.spec.name === 'plugins.bundle.config')
  return {
    requests, effects, timers,
    render() { stateIdx = 0; return configEntry.component() },
  }
}

async function ready(options) {
  const view = mountDetail(options)
  view.render()
  for (const fn of view.effects.splice(0)) fn()
  await settle(); await settle()
  return view
}

function purgeRequests(view) {
  return view.requests.filter((r) => r.url.indexOf('dsh-temp-session.purge') >= 0 && r.method === 'POST')
}

/**
 * The cleanup button, whatever it currently says.
 *
 * Deliberately label-agnostic: the guard must click the real control even on a
 * build whose label is the old "clean up now", otherwise "a single click must
 * not delete" would pass vacuously simply because the wording it looks for does
 * not exist yet.
 */
function purgeButton(tree) {
  return findAll(tree, (n) => n.type === 'button' && (
    textOf(n).indexOf('立即清理') >= 0 ||
    textOf(n).indexOf('永久删除') >= 0 ||
    textOf(n).indexOf('再点一次') >= 0))[0] || null
}

async function main() {
  // ---- G5a: with the trash off, one click must not delete ----------------
  const view = await ready({ keepDeleted: false })
  let tree = view.render()
  const resting = purgeButton(tree)
  check('G5b: the resting label names the real consequence when the trash is off',
    !!resting && textOf(resting).indexOf('永久删除') >= 0 && textOf(resting).indexOf('2') >= 0,
    resting && textOf(resting))

  if (resting) resting.props.onClick()
  await settle(); await settle()
  tree = view.render()
  check('G5 manual cleanup: purgeNow requires a second click, like the trash rows',
    purgeRequests(view).length === 0,
    JSON.stringify(purgeRequests(view).map((r) => r.url)))
  const armed = buttonWithText(tree, '再点一次')
  check('G5a: the first click turns the button into a confirmation',
    !!armed && armed.props.disabled !== true, textOf(tree).slice(0, 260))
  check('G5a: the armed state is visible on the control',
    !!findAll(tree, (n) => !!(n.props && n.props['data-dsbs-purge-arm'] === 'true'))[0])
  check('G5a: the confirmation hint is shown next to the button',
    textOf(tree).indexOf('5 秒') >= 0, textOf(tree).slice(0, 300))

  if (armed) armed.props.onClick()
  await settle(); await settle()
  check('G5a: the second click sends the purge',
    purgeRequests(view).length === 1, JSON.stringify(purgeRequests(view).map((r) => r.url)))

  // ---- G5b: the arm expires by itself ----------------------------------
  // A user who changes their mind must not be able to trigger it later with one
  // stray click, so only the 5s timer may still be pending after arming.
  const expiry = await ready({ keepDeleted: false })
  let expiryTree = expiry.render()
  const firstClick = purgeButton(expiryTree)
  if (firstClick) firstClick.props.onClick()
  await settle(); await settle()
  expiryTree = expiry.render()
  const armedAgain = buttonWithText(expiryTree, '再点一次')
  check('G5b setup: the second view is armed', !!armedAgain)
  const fired = expiry.timers.fireTimeout(5000)
  await settle(); await settle()
  expiryTree = expiry.render()
  check('G5b: the arm expires after five seconds', fired > 0, fired)
  check('G5b: an expired arm is back to the resting label',
    !!buttonWithText(expiryTree, '永久删除') && !buttonWithText(expiryTree, '再点一次'),
    textOf(expiryTree).slice(0, 260))
  const afterExpiry = buttonWithText(expiryTree, '永久删除')
  if (afterExpiry) afterExpiry.props.onClick()
  await settle(); await settle()
  check('G5b: a click after expiry only arms again, it does not purge',
    purgeRequests(expiry).length === 0, JSON.stringify(purgeRequests(expiry).map((r) => r.url)))

  // ---- G5c: with the trash on, the wording stays "clean up" -------------
  const trashOn = await ready({ keepDeleted: true })
  const trashTree = trashOn.render()
  check('G5c: a recoverable cleanup keeps its short label',
    !!buttonWithText(trashTree, '立即清理临时会话') && !buttonWithText(trashTree, '永久删除'),
    textOf(trashTree).slice(0, 220))
  const trashClick = purgeButton(trashTree)
  if (trashClick) trashClick.props.onClick()
  await settle(); await settle()
  check('G5c: even a recoverable bulk delete asks twice',
    purgeRequests(trashOn).length === 0 &&
    !!buttonWithText(trashOn.render(), '再点一次'))

  // ---- G5e: a purge that cannot record itself says which half failed ----
  // The route used to answer `ok: true` unconditionally, so a purge that
  // deleted the directories but could not write the tracking file read as a
  // clean success while the record still listed those ids. That is neither
  // "cleanup failed" nor "cleanup worked" — the page has to say which.
  const halfDone = await ready({
    keepDeleted: false,
    purgeBody: {
      ok: false, storeWriteFailed: true, error: 'store write refused: the tracking file cannot be read',
      reason: 'manual', at: '2026-01-01T00:00:00.000Z', tried: 2, removed: 2, blocked: [], failed: [],
    },
  })
  const halfTree = halfDone.render()
  const halfClick = purgeButton(halfTree)
  if (halfClick) halfClick.props.onClick()
  await settle(); await settle()
  const halfArmed = buttonWithText(halfDone.render(), '再点一次')
  if (halfArmed) halfArmed.props.onClick()
  await settle(); await settle()
  const halfText = textOf(halfDone.render())
  check('G5e: a purge whose record write failed is not reported as success',
    purgeRequests(halfDone).length === 1 && halfText.indexOf('未记账') >= 0,
    halfText.slice(0, 320))
  check('G5e: it is not reported as a plain failure either — the sessions are gone',
    halfText.indexOf('清理失败') < 0, halfText.slice(0, 320))

  // ---- G5d: source contract -------------------------------------------
  const purgeAt = SRC.indexOf('function purgeNow()')
  const purgeBody = purgeAt >= 0 ? SRC.slice(purgeAt, SRC.indexOf('// ---- local trash (0.8.0)', purgeAt)) : ''
  check('G5d: the handler arms before it posts',
    /if \(!purgeArm\)/.test(purgeBody) &&
    purgeBody.indexOf("'api/dsh-temp-session.purge'") > purgeBody.indexOf('if (!purgeArm)'))

  // ---- G5e: the copy is bilingual like the rest of the detail page -----
  const bilStart = SRC.indexOf('BILINGUAL_SETTINGS = {')
  const bilBlock = SRC.slice(bilStart, SRC.indexOf('for (var key in BILINGUAL_SETTINGS)', bilStart))
  for (const key of ['options.purgeConfirm', 'options.purgePermanent']) {
    const at = bilBlock.indexOf("'" + key + "'")
    const line = at >= 0 ? bilBlock.slice(at, at + 300) : ''
    check('G5e: ' + key + ' carries both a Chinese and an English half',
      at >= 0 && CJK.test(line) && /[A-Za-z]/.test(line), line.slice(0, 160))
  }
  check('G5e: the permanent label carries the count placeholder',
    /'options\.purgePermanent': '[^']*\{n\}[^']*'/.test(bilBlock))

  // ---- W. the two reasons the cleanup cannot work are visible ----------
  // Fixes 1 and 2 add `storeQuarantined` / `configUnread` to status(); a field
  // no page reads is a field nobody sees, so both must reach the badge a user
  // actually looks at.
  const healthy = await ready({ keepDeleted: true })
  const healthyText = textOf(healthy.render())
  check('W0: a healthy host shows no cleanup warning',
    healthyText.indexOf('临时会话记录有问题') < 0 && healthyText.indexOf('本轮不会清理') < 0,
    healthyText.slice(0, 200))

  const quarantined = await ready({
    keepDeleted: true,
    storeQuarantined: 'store unreadable, writes are refused until it can be read: EACCES',
    configUnread: 'config not readable: EISDIR',
  })
  // The badge summary is collapsed by default; the row details live behind the
  // toggle, which is where a user who is told "3/5" goes next.
  const expander = findAll(quarantined.render(), (n) => !!(n.props && n.props['data-dsbs-health'] !== undefined))[0]
  if (expander && typeof expander.props.onClick === 'function') expander.props.onClick()
  const warnText = textOf(quarantined.render())
  check('W1: a quarantined store is reported on the detail page',
    warnText.indexOf('临时会话记录有问题') >= 0 && warnText.indexOf('writes are refused') >= 0,
    warnText.slice(0, 400))
  check('W2: an unreadable config says nothing was deleted this run',
    warnText.indexOf('本轮不会清理') >= 0, warnText.slice(0, 400))
  check('W3: both warnings carry the host\'s own reason',
    warnText.indexOf('EACCES') >= 0 && warnText.indexOf('EISDIR') >= 0, warnText.slice(0, 400))

  // ---- W4. the third reason: switch lines the host could not read -------
  // `configIgnored` has been computed since the three-way parser landed and was
  // never rendered anywhere (grep found zero readers in the bundle), so a
  // half-written `DELETE_ON_EXIT=of` silently kept the safer value while looking
  // like a switch that "did not take".
  const ignoredValues = ['DELETE_ON_EXIT=of', 'SCHEDULE_DELETE missing, deletion not authorised']
  const ignoredView = await ready({ keepDeleted: true, configIgnored: ignoredValues })
  const ignoredExpander = findAll(ignoredView.render(),
    (n) => !!(n.props && n.props['data-dsbs-health'] !== undefined))[0]
  if (ignoredExpander && typeof ignoredExpander.props.onClick === 'function') ignoredExpander.props.onClick()
  const ignoredText = textOf(ignoredView.render())
  check('W4: switch lines the host could not read are shown on the detail page',
    ignoredText.indexOf('DELETE_ON_EXIT=of') >= 0, ignoredText.slice(0, 420))
  check('W4: the missing-line reason reaches the page too',
    ignoredText.indexOf('SCHEDULE_DELETE') >= 0, ignoredText.slice(0, 420))
  check('W4: the row explains that the safer value was kept',
    ignoredText.indexOf('更保守') >= 0, ignoredText.slice(0, 420))
  check('W4: it is a fallback row, not a failure — the runtime is safe',
    (function () {
      const badge = findAll(ignoredView.render(),
        (n) => !!(n.props && n.props['data-dsbs-health-state'] !== undefined))[0]
      return !!badge && badge.props['data-dsbs-health-state'] !== 'fail'
    })())
  check('W4 source: readHealth builds the row from status().configIgnored',
    /health\.configIgnored/.test(SRC) && /ignoredSwitches/.test(SRC) &&
    /key: 'configIgnored'/.test(SRC))

  // ---- T. tidy-ups shipped in the same commit -------------------------
  check('T1: the openSessionFolder call has a watchdog like every other tempCall',
    /function openSessionFolder\(id\) \{[\s\S]{0,400}?tempCall\('api\/dsh-temp-session\.paths\?sessionId=' \+ encodeURIComponent\(id\), \{ timeoutMs: WRITE_TIMEOUT_MS \}\)/.test(SRC))
  check('T2: the HOST_ADAPT comment no longer claims it survives hot reload',
    !/survives hot reload/.test(SRC) && /survives re-apply/.test(SRC))

  console.log('\n' + pass + ' passed, ' + fail + ' failed')
  if (fail > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error)
  process.exitCode = 1
})
