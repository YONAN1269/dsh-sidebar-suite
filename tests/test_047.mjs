// dsh-sidebar-suite 0.7.4 — repeatable host contract matrix.
//
// Replaces the one-off manual CDP verification of rc.2 (Grid sidebar) and
// rc.3 (sidebar.session.action slot) with a table-driven suite. Each profile
// describes a host's *observable shape* (DOM classes, declared slots, native
// services). The real client bundle is mounted against it and the resulting
// behaviour is asserted. Adding a future host = adding one row here, no CDP.
//
// Profiles are intentionally named after the DSH versions they model so a
// regression names the host it would break on.
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSidebar, sbTimeout, sbInterval } from './dom-stub.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const SRC = fs.readFileSync(ROOT + '/lib/client.js', 'utf8')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? '  ->  ' + extra : '')) }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

function findAll(node, pred, out) {
  const found = out || []
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) { for (const n of node) findAll(n, pred, found); return found }
  if (pred(node)) found.push(node)
  if (node.children) findAll(node.children, pred, found)
  return found
}

// ---- host profiles ------------------------------------------------------
// grid: rc.2+ sidebar root lives in a flex scrollRegion (two-level tree).
// slot: rc.3+ declares sidebar.session.action inside the New-session row.
// contextMenu / nativeGroups: rc.1 / rc.2 respectively; absent on older hosts.
const PROFILES = [
  { name: 'rc.1 (pre-grid, pre-slot)', grid: false, slot: false, contextMenu: false, nativeGroups: false, remote: false },
  { name: 'rc.2 (grid, no slot)', grid: true, slot: false, contextMenu: true, nativeGroups: true, remote: true },
  { name: 'rc.3 (grid + session slot)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native' },
  { name: 'rc.4 (same client contracts as rc.3)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native' },
  { name: 'rc.5 (current, unpacked app)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app' },
  // 0.8.7 — the nightly channel moved the host back into app.asar (rc.5 shipped
  // it unpacked) and stopped binding the right-click gesture on session rows.
  // Neither changes the client contract, so it is the same shape with new facts.
  // The installer carries an app.asar that the desktop updater unpacks into
  // resources/app on first launch, so both forms exist for this version; the
  // field records what the package ships, the layout check below covers both.
  { name: '0.2.3-alpha.2 (nightly, app.asar installer, no row gesture)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 2.0.0 — the first desktop build on the 0.3 line (0.3.0-rc.1) keeps the same
  // client contract: same scrollRegion/scrollArea tree, same sidebar.session.action
  // hoc slot, same panelList semantic class. Its only plugin-facing breaking
  // change is the removed @deepseek-ai/dsh-client-ui-rewind bundle, which this
  // plugin never imported.
  { name: '0.3.0-rc.1 (first 0.3 desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 2.0.2 — the current desktop build (0.3.0-rc.2, build 7196f87a). Verified
  // against the shipped asar: @deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.2 is
  // the rc.1 build up to the CSS-module hash prefix and the embedded build
  // string; slots.ts / SidebarRoot.tsx / SidebarRoot.module.css are byte-equal.
  // rc.2's only host-side delta is the CUA bundle migration in app-boot, which
  // touches profile composition, not the sidebar. One row per 0.3 build keeps a
  // future host change from landing under a generic "current" label.
  { name: '0.3.0-rc.2 (0.3.0 rc.2 desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 2.0.3 — the current desktop build (0.3.0-rc.3, build 4dc8703c). Verified
  // against the installed asar: the sidebar src files are byte-identical to
  // rc.2 and the bundle differs only in the per-build CSS-module hash prefixes
  // and the embedded build string; the only other host delta is the
  // dsh-client-modules release commit (7196f87 -> 4dc8703). Same client
  // contract, so rc.3 gets its own row instead of riding on "current".
  { name: '0.3.0-rc.3 (0.3.0 rc.3 desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 2.0.4 — the desktop build (0.3.0-rc.4, build 63fc956a). Verified against
  // the installed asar: every src/**, locale and docs file of all 11 host
  // packages is byte-identical to rc.3 and package.json only bumps versions;
  // the only host delta is the embedded build string / commit
  // (4dc8703 -> 63fc956) — the desktop asar sidebar bundle equals the
  // archived rc.3 asar bundle once that string is normalised. Same client
  // contract, so rc.4 got its own row instead of riding on "current".
  { name: '0.3.0-rc.4 (0.3.0 rc.4 desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 2.0.5 — the last 0.3 desktop build (0.3.0-rc.5, build 2166715e). Verified
  // against the installed asar and the archived rc.4 desktop asar: every
  // src/**, locale and docs file of all 11 host packages is byte-identical to
  // rc.4 and package.json only updates version/dependency references. The
  // only bundle deltas are the embedded build string / commit
  // (63fc956 -> 2166715) in ui-sidebar/lib/client.js and
  // dsh-client-modules/lib/index.js; the desktop-asar CSS-module prefixes
  // (wtg9ga / hc2fJa) are unchanged and the normalised bundles are identical.
  // Same client contract, so rc.5 keeps its own row instead of riding on
  // "current".
  { name: '0.3.0-rc.5 (0.3.0 rc.5 desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar' },
  // 3.0.0 — the current desktop build (0.4.0-rc.1, build ffc697be). The runtime
  // moved back inside app.asar. SidebarRoot.tsx only moves pointer tracking to
  // scroll-handoff (removing .quietBars in favour of the
  // data-sidebar-scrollbar-quiet attribute), passes a new `collapsed` prop to
  // sidebar.workspaces, and tweaks the macOS topStrip drag condition; the
  // scrollRegion/scrollArea tree (same four-row grid), panelList/regionArea,
  // new-session row, sidebar.session.action, sidebar.panellist.actions and
  // sidebar.workspaces.session.row.action are all preserved. ui-workspace adds
  // the workspace header/search UI, EditProjectDialog, SearchResultItem and a
  // public connectWorkspace; the right sidebar is split into new packages;
  // plugin-manager and app-boot keep the same engines gate and bundle
  // manifest. Client-facing selectors and slot contracts are unchanged, so
  // 0.4.0-rc.1 gets its own row while sharing the same profile shape.
  { name: '0.4.0-rc.1 (current desktop, app.asar)', grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true, shape: 'grid-slot-native', packaging: 'resources/app.asar', handoff: true },
]

const STATUS_OK = JSON.stringify({
  ok: true,
  env: { plugin: '0.7.4', dshClient: '0.2.2-rc.x', node: '24.9.0', platform: 'win32' },
  routes: { registered: 9, errors: [], paths: ['/api/dsh-temp-session.status', '/api/dsh-temp-session.list', '/api/dsh-temp-session.config', '/api/dsh-temp-session.track', '/api/dsh-temp-session.untrack', '/api/dsh-temp-session.remove', '/api/dsh-temp-session.purge', '/api/dsh-temp-session.probe', '/api/dsh-temp-session.paths'] },
  tempCount: 1,
})

function mountProfile(profile) {
  const tree = buildSidebar({ gridHost: profile.grid, handoff: !!profile.handoff })
  const doc = tree.doc
  const storage = new Map()

  // New-session row with (rc.3+) or without the official action slot.
  const newRow = doc.createElement('div')
  newRow.setAttribute('class', 'wtg9ga_newSessionRow')
  const hostButton = doc.createElement('button')
  hostButton.setAttribute('class', 'wtg9ga_newSession')
  newRow.appendChild(hostButton)
  if (profile.slot) {
    const outlet = doc.createElement('div')
    outlet.setAttribute('data-slot', 'sidebar.session.action')
    newRow.appendChild(outlet)
  }
  tree.root.appendChild(newRow)

  // A temporary session row so both menu paths have a target.
  const row = doc.createElement('div')
  row.setAttribute('data-row-key', 'session:sess-x')
  row.textContent = '会话 sess-x'
  tree.workspaces.appendChild(row)

  class MutationObserverStub { observe() {} disconnect() {} takeRecords() { return [] } }
  class ResizeObserverStub { observe() {} disconnect() {} }
  const ReactStub = {
    createElement(type, props) { return { type, props: props || {}, children: Array.prototype.slice.call(arguments, 2) } },
    useState(initial) { return [initial, () => {}] }, useEffect() {}, Fragment: 'Fragment',
  }
  const slotRegistered = []
  const nativeMenus = []
  let copyCalls = 0
  let copiedText = ''
  const remoteCalls = []
  const fetchStub = async (url) => {
    const u = String(url)
    if (u.includes('api/dsh-temp-session.status')) {
      return new Response(STATUS_OK, { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('api/dsh-temp-session.paths')) {
      return new Response(JSON.stringify({ ok: true, id: 'sess-x', paths: ['C:\\dsbs-test\\sessions\\proj\\sess-x'] }), { status: 200 })
    }
    if (u.includes('api/dsh-temp-session.list')) {
      return new Response(JSON.stringify({ ok: true, ids: ['sess-x'] }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true, ids: ['sess-x'] }), { status: 200 })
  }
  const host = {
    __ModuleLoader__: { load(entry) { sandbox.__entry = entry } },
    getComputedStyle: () => ({ position: 'static', display: 'block' }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    open() { return null }, setTimeout: sbTimeout, clearTimeout, setInterval: sbInterval, clearInterval,
  }
  // A5 — the runtime host gate reads this manifest at apply() time. Only the
  // gate cases set it; the legacy matrix stays "unknown" on purpose so the old
  // structural degradation paths keep their original coverage.
  if (profile.hostVersion) {
    host.__DSH_BOOT__ = { release: { version: profile.hostVersion, commit: 'test' } }
  }
  const sandbox = {
    window: host, document: doc,
    navigator: {
      language: 'zh-CN',
      clipboard: {
        writeText: (text) => { copyCalls += 1; copiedText = String(text); return Promise.resolve() },
      },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k),
    },
    fetch: fetchStub, Request, Response, URL, URLSearchParams, AbortController,
    Event: class { constructor(type) { this.type = type } },
    KeyboardEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init) } },
    MouseEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init) } },
    MutationObserver: MutationObserverStub, ResizeObserver: ResizeObserverStub,
    setTimeout: sbTimeout, clearTimeout, setInterval: sbInterval, clearInterval,
    requestAnimationFrame: (cb) => sbTimeout(cb, 0), cancelAnimationFrame: (id) => clearTimeout(id),
    console, require(name) { return name === 'react' ? ReactStub : null },
  }
  sandbox.window.document = doc
  sandbox.window.localStorage = sandbox.localStorage
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(SRC, sandbox, { filename: 'client.js' })

  const mod = sandbox.__entry.factory(() => ReactStub)
  const slots = {
    inject(name, cb) { if (typeof cb === 'function') cb() },
    register(spec, component) {
      // The real host throws when registering into an undeclared slot; that
      // throw is what drives the plugin's legacy fallback. Model it here.
      if (spec && spec.name === 'sidebar.session.action' && !profile.slot) {
        throw new Error('slot not declared: sidebar.session.action')
      }
      slotRegistered.push({ spec, component }); return () => {}
    },
    entriesOfSlot(name) {
      if (name === 'sidebar.panellist.actions') return profile.nativeGroups ? [{ id: 'more' }] : []
      return []
    },
    subscribe() { return () => {} },
  }
  const contextMenus = { register(c) { nativeMenus.push(c); return () => {} } }
  const remoteSession = {
    openWorkspacePath(request, signal) {
      remoteCalls.push({ request, signal })
      return Promise.resolve({ ok: true })
    },
  }
  const injectedScope = () => {
    const scope = { slots, configForms: undefined }
    if (profile.remote) scope.remote = { session: remoteSession }
    return scope
  }
  const provided = {}
  const ctx = {
    locale: { getSnapshot: () => ({ active: 'zh-CN' }), subscribe() { return () => {} }, register() { return () => {} } },
    effect(fn) { return fn() }, get() { return undefined }, provide(name, value) { provided[name] = value },
    inject(deps, cb) {
      if (typeof cb !== 'function') return
      const scope = injectedScope()
      if (profile.contextMenu) scope.contextMenus = contextMenus
      cb(scope)
    },
  }
  // Older hosts have no contextMenus service: simulate by removing it from
  // the injected scope for those profiles.
  if (!profile.contextMenu) {
    ctx.inject = function (deps, cb) {
      if (typeof cb !== 'function') return
      cb(injectedScope())
    }
  }
  mod.apply(ctx)
  return {
    doc, tree, mod, slotRegistered, nativeMenus, provided,
    copyInfo: () => ({ calls: copyCalls, text: copiedText }),
    remoteCalls,
  }
}

async function main() {
  // The matrix itself must stay the single source of truth for the profiles.
  check('matrix: covers rc.1, rc.2, rc.3, rc.4, rc.5, 0.2.3, 0.3.0-rc.1, 0.3.0-rc.2, 0.3.0-rc.3, 0.3.0-rc.4, 0.3.0-rc.5 and 0.4.0-rc.1',
    PROFILES.length === 12 && ['rc.1', 'rc.2', 'rc.3', 'rc.4', 'rc.5', '0.2.3', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-rc.1']
      .every((v) => PROFILES.map((p) => p.name).join('|').includes(v)))

  const results = []
  for (const profile of PROFILES) {
    const m = mountProfile(profile)
    await settle()

    // Contract 1: sidebar structure resolved on every profile.
    const barExists = m.doc.querySelectorAll('[data-dsbs-bar]').length > 0
    results.push({
      profile: profile.name,
      bar: barExists,
      slot: !!m.slotRegistered.find((r) => r.spec.name === 'sidebar.session.action'),
      menu: m.nativeMenus.length > 0,
    })
    check(profile.name + ': sidebar resolved and control bar mounted', barExists)
    check(profile.name + ': client applied without throwing', !!m.mod && typeof m.mod.apply === 'function')

    // Contract 2: session-action slot only requested on hosts that declare it.
    const seat = !!m.slotRegistered.find((r) => r.spec.name === 'sidebar.session.action')
    check(profile.name + ': session slot registration matches host declaration', seat === profile.slot,
      'got ' + seat + ', want ' + profile.slot)

    // Contract 3: native context menu only registered where the service exists.
    const nativeMenu = m.nativeMenus.length > 0
    check(profile.name + ': native row menu matches host capability', nativeMenu === profile.contextMenu,
      'got ' + nativeMenu + ', want ' + profile.contextMenu)

    // Contract 4: the injected bar sits outside the grid's row on rc.2+.
    if (profile.grid) {
      const scrollRegion = m.tree.scrollRegion
      const bar = m.doc.querySelector('[data-dsbs-bar]')
      check(profile.name + ': control bar is in the flex scrollRegion, not the grid',
        !!scrollRegion && !!bar && bar.parentElement === scrollRegion,
        bar && bar.parentElement && bar.parentElement.className)
      // 0.4.0-rc.1 adds the scrollFade overlay as a sibling after the scroller
      // and switches quiet bars to a data attribute on it; the bar must still
      // land directly before the scroller.
      if (profile.handoff) {
        const srChildren = scrollRegion ? scrollRegion.children : []
        check(profile.name + ': bar stays ahead of scrollArea with scrollFade sibling',
          !!bar && bar.parentElement === scrollRegion
            && srChildren.indexOf(bar) >= 0 && srChildren.indexOf(m.tree.scrollArea) > srChildren.indexOf(bar)
            && !!m.tree.scrollFade && srChildren.includes(m.tree.scrollFade)
            && m.tree.scrollArea.getAttribute('data-sidebar-scrollbar-quiet') === '',
          bar && bar.nextSibling && bar.nextSibling.className)
      }
    }

    // Contract 5: "Open session folder" really takes the path this host has.
    // rc.1 has no Remote session service, so it must copy the path locally
    // instead of silently doing nothing. rc.2+ must call the public Remote
    // with a cancellation signal — not just define a menu row.
    const openDir = nativeMenu && m.nativeMenus[0]
      .resolve({ sessionId: 'sess-x', displayTitle: 'sess-x' })
      .find((a) => a.id === 'openDir')
    if (nativeMenu) {
      check(profile.name + ': native menu exposes openDir', !!openDir && typeof openDir.run === 'function')
      if (openDir) await openDir.run()
      await settle()
      check(profile.name + ': reveal used the public Remote with a signal',
        m.remoteCalls.length === 1 && !!m.remoteCalls[0].signal
          && m.remoteCalls[0].request.action === 'reveal',
        JSON.stringify(m.remoteCalls.map((c) => ({ action: c.request.action, signal: !!c.signal }))))
      check(profile.name + ': no clipboard fallback on a Remote-capable host',
        m.copyInfo().calls === 0, String(m.copyInfo().calls))
    } else {
      const row = m.doc.querySelector('[data-row-key="session:sess-x"]')
      m.doc.dispatchEvent({
        type: 'contextmenu', target: row, clientX: 40, clientY: 60,
        preventDefault() {}, stopPropagation() {},
      })
      await settle()
      const menu = m.doc.querySelector('[data-dsbs-temp-menu]')
      const fallbackAction = menu && Array.from(menu.querySelectorAll('button[data-dsbs-temp-action]'))
        .find((b) => b.getAttribute('data-dsbs-temp-action') === 'openDir')
      check(profile.name + ': DOM fallback still offers openDir', !!fallbackAction)
      if (fallbackAction) fallbackAction.dispatchEvent({ type: 'click', bubbles: true, preventDefault() {} })
      await settle(); await settle()
      check(profile.name + ': no Remote service means local path copy',
        m.copyInfo().calls === 1 && m.copyInfo().text.includes('sess-x')
          && m.remoteCalls.length === 0,
        JSON.stringify(m.copyInfo()))
    }
  }

  // A5 — the runtime host gate. The matrix above stays "unknown" (no boot
  // manifest), so these mounts are the only place a known release is
  // published. The shipped 0.4 desktop build (rc.1, both the plain desktop
  // version string and the local-build commit suffix form) and later 0.4
  // finals must pass; 0.3 (the previous host line) and 0.5 must mount nothing
  // at all and report themselves through the service.
  const GATE_BASE = { grid: true, slot: true, contextMenu: true, nativeGroups: true, remote: true }
  const gateMount = async (version) => {
    const m = mountProfile({ ...GATE_BASE, name: 'gate ' + version, hostVersion: version })
    await settle()
    return m
  }
  const ADMITTED = [
    { version: '0.4.0-rc.1', label: '0.4.0-rc.1' },
    { version: '0.4.0-rc.1-ffc697be', label: '0.4.0-rc.1 build ffc697be' },
    { version: '0.4.0', label: '0.4.0 final' },
  ]
  for (const host of ADMITTED) {
    const current = await gateMount(host.version)
    check('gate: ' + host.label + ' desktop build is admitted',
      current.doc.querySelectorAll('[data-dsbs-bar]').length > 0
        && current.doc.documentElement.getAttribute('data-dsbs-host') === host.version,
      current.doc.documentElement.getAttribute('data-dsbs-host'))
    check('gate: ' + host.label + ' reports the 0.4 line',
      current.provided.sidebarSuite
        && current.provided.sidebarSuite.host.line === '0.4.x'
        && current.provided.sidebarSuite.host.version === host.version
        && current.provided.sidebarSuite.host.supported === true,
      JSON.stringify(current.provided.sidebarSuite && current.provided.sidebarSuite.host))
  }

  const previous = await gateMount('0.3.0-rc.5-2166715e')
  check('gate: a known non-0.4 host (0.3.0-rc.5) mounts no control bar',
    previous.doc.querySelectorAll('[data-dsbs-bar]').length === 0
      && previous.doc.querySelectorAll('[data-dsbs-page]').length === 0)
  check('gate: refused host is still identified for diagnostics',
    previous.doc.documentElement.getAttribute('data-dsbs-host') === '0.3.0-rc.5-2166715e')
  check('gate: refused host reports supported:false to consumers',
    previous.provided.sidebarSuite
      && previous.provided.sidebarSuite.host.version === '0.3.0-rc.5-2166715e'
      && previous.provided.sidebarSuite.host.supported === false,
    JSON.stringify(previous.provided.sidebarSuite && previous.provided.sidebarSuite.host))

  const future = await gateMount('0.5.0')
  check('gate: a future 0.5 host mounts no control bar',
    future.doc.querySelectorAll('[data-dsbs-bar]').length === 0
      && future.doc.querySelectorAll('[data-dsbs-page]').length === 0)

  const PKG = JSON.parse(fs.readFileSync(ROOT + '/package.json', 'utf8'))
  // 3.0.0 — the declared floor is the first 0.4 build this plugin was verified
  // on (rc.1), and the ceiling keeps 0.5 out. The old `0.4.0-0` floor would
  // admit untested 0.4 alpha builds; `rc.1` is the narrowest honest range that
  // still admits rc.1, later 0.4 prereleases/builds and every 0.4 final.
  check('gate: client host line constants match package engines',
    /HOST_LINE_MAJOR = 0/.test(SRC) && /HOST_LINE_MINOR = 4/.test(SRC)
      && PKG.engines.dsh === '>=0.4.0-rc.1 <0.5.0-0', PKG.engines.dsh)

  // Cross-profile invariants: the code paths are shared, so a profile-specific
  // regression must never fork into a second implementation.
  check('matrix: one sidebar resolver for all profiles',
    (SRC.match(/function resolveSidebar\(/g) || []).length === 1)
  check('matrix: one control-bar builder for all profiles',
    (SRC.match(/function buildBar\(/g) || []).length === 1)
  check('matrix: one DOM context-menu fallback for all profiles',
    (SRC.match(/function onTempContextMenu\(/g) || []).length === 1)
  check('matrix: one health badge reader for all profiles',
    (SRC.match(/function readHealth\(/g) || []).length === 1)

  // rc.3+ (through the current 0.4.0-rc.1 desktop build) expose the same
  // CLIENT contract — later differences are packaging (app.asar -> resources/
  // app), checked against the smoke tool rather than pretending they change
  // the sidebar.
  const shaped = PROFILES.filter((p) => p.shape)
  check('matrix: rc.3/rc.4/rc.5/0.2.3/0.3.0-rc.1/0.3.0-rc.2/0.3.0-rc.3/0.3.0-rc.4/0.3.0-rc.5/0.4.0-rc.1 share one client contract by design',
    shaped.length === 10 && new Set(shaped.map((p) => p.shape)).size === 1,
    shaped.map((p) => p.name + ':' + p.shape).join(' | '))
  const SMOKE_SRC = fs.readFileSync(ROOT + '/scripts/smoke-l5.mjs', 'utf8')
  // Both packaging layouts are live in the field: an install may sit at
  // `resources/app.asar`, or the updater may have unpacked it to
  // `resources/app` — which is what the 0.2.3 nightly does on first launch.
  check('matrix: both packaging layouts are covered by the smoke tool',
    PROFILES.find((p) => p.name.startsWith('rc.5 ')).packaging === 'resources/app'
      && PROFILES.find((p) => p.name.includes('0.2.3')).packaging === 'resources/app.asar'
      && SMOKE_SRC.includes('resources/app.asar') && SMOKE_SRC.includes("'resources/app'"))

  // 2.0.2 — the 0.3 desktop launcher can exit 0 without installing anything
  // (subcommand no longer dispatched, or a running instance took over), so the
  // smoke must verify the sandbox profile and exit 3 (SKIP) instead of PASS.
  check('matrix: the smoke proves the install, not just exit 0',
    /existsSync\(join\(profileDir, 'node_modules', 'dsh-sidebar-suite'\)\)/.test(SMOKE_SRC)
      && /if \(ok && !installed\)/.test(SMOKE_SRC)
      && /process\.exit\(3\)/.test(SMOKE_SRC))
  check('matrix: the smoke treats a locked user-data-dir as SKIP',
    /Unable to move the cache/.test(SMOKE_SRC) && /exitCode === 3 \? '结果：不适用/.test(SMOKE_SRC))

  // Guard the matrix table itself against silent narrowing.
  check('matrix: results recorded for every profile', results.length === PROFILES.length)
  console.log('\nHost contract matrix:')
  for (const r of results) {
    console.log('  ' + r.profile.padEnd(28) + ' bar=' + (r.bar ? 'yes' : 'no')
      + '  slot=' + (r.slot ? 'yes' : 'no') + '  nativeMenu=' + (r.menu ? 'yes' : 'no'))
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed')
  if (fail > 0) process.exitCode = 1
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
