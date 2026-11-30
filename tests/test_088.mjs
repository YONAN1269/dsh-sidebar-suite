// dsh-sidebar-suite 1.1.7 — G1: startup cleanup needs a config we actually read.
//
// parseConfig() returns `{...DEFAULT_CONFIG}` when the file cannot be read, and
// `deleteOnExit` defaults to TRUE. ensureReady() used the parsed value with no
// further question, so a cold start whose config read failed (antivirus lock,
// OneDrive placeholder, EACCES, a directory where the file should be) deleted
// every tracked session at boot — while the user's file said DELETE_ON_EXIT=off
// and purgeOnExit() (1.1.6) already refused to do the same at quit. Verified
// with EISDIR and EPERM: 4/4 deleted.
//
// 1.1.7 makes the boot purge require an AUTHORISED switch: a successful read in
// this process AND deleteOnExit === true. "Cannot read" now lands on "do not
// delete", which is the only safe side for bytes that cannot be restored.
//
// Everything runs against a throwaway DSH_HOME. No machine-specific paths.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const HOST = pathToFileURL(path.join(ROOT, 'lib', 'temp-session-host.mjs')).href
const HOST_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'temp-session-host.mjs'), 'utf8')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? '  ->  ' + extra : '')) }
}

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-088-'))
process.env.DSH_HOME = HOME
const DATA_DIR = path.join(HOME, 'dsh-sidebar-suite')
const STORE = path.join(DATA_DIR, 'temp-sessions.json')
const CONFIG = path.join(DATA_DIR, 'temp-session-config.txt')

function makeCtx(routes) {
  return {
    get(name) {
      if (name === 'connection') return { fetch: { register(spec) { routes.set(spec.path, spec) } } }
      if (name === 'workspaceRegistry') return { archiveSession: async () => true }
      return null
    },
    logger: { debug() {}, warn() {}, info() {}, error() {} },
  }
}

let seq = 0
async function boot(tag, hostOptions) {
  seq += 1
  const mod = await import(HOST + '?v088=' + tag + '-' + seq)
  const routes = new Map()
  const ctx = makeCtx(routes)
  const host = mod.createTempSessionHost(ctx, hostOptions)
  host.register(ctx)
  const statusRoute = routes.get('/api/dsh-temp-session.status')
  const body = await (await statusRoute.fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
  return { host, routes, mod, status: body }
}

/** A minimal on-disk session: <sessions>/<workspace>/<id>/transcript.jsonl. */
function makeSession(workspace, id) {
  const dir = path.join(HOME, 'sessions', workspace, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), '{"title":"t"}\n', 'utf8')
  return dir
}

function storedSessions() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE, 'utf8'))
    return Array.isArray(parsed) ? parsed : parsed.sessions
  } catch (error) {
    return null
  }
}

try {
  fs.mkdirSync(DATA_DIR, { recursive: true })

  // ---- G1: an unreadable config must not delete anything at boot ---------
  // The store lists one session the user wants to keep, and the config file
  // (which says DELETE_ON_EXIT=off in a readable world) is swapped for a
  // same-name directory: every read of it fails with EISDIR, the file itself
  // never disappears.
  const keepDir = makeSession('ws-boot', 'session-user-kept')
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: ['session-user-kept'] }, null, 2), 'utf8')
  fs.mkdirSync(CONFIG)
  const a = await boot('startup-unreadable')
  check('G1 startup purge: an unreadable config does not delete a session the user kept',
    fs.existsSync(keepDir),
    'session dir exists=' + fs.existsSync(keepDir) + ' tracked=' + JSON.stringify(a.host.state.tracked))
  check('G1: the id is still tracked after boot', a.host.state.tracked.includes('session-user-kept'),
    JSON.stringify(a.host.state.tracked))
  check('G1: the store on disk still lists the id',
    (storedSessions() || []).includes('session-user-kept'), JSON.stringify(storedSessions()))
  // The skip is a decision, not a retry: the next poll must not delete it
  // either (readyTask is memoised, and a per-request purge would be worse).
  const secondPoll = await (await a.routes.get('/api/dsh-temp-session.status').fetch(
    new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G1: a later poll does not delete it either',
    fs.existsSync(keepDir) && secondPoll.tempCount === 1,
    JSON.stringify({ exists: fs.existsSync(keepDir), tempCount: secondPoll.tempCount }))

  // ---- G1b: the switch is NOT read as "on", and the reason is visible ----
  check('G1b: deleteOnExit is not reported as on when the config is unreadable',
    a.status.deleteOnExit === false, JSON.stringify(a.status.deleteOnExit))
  check('G1b: the read failure is surfaced on the status route',
    typeof a.status.configUnread === 'string' && a.status.configUnread.length > 0,
    JSON.stringify(a.status.configUnread))
  check('G1b: the internal default is kept, only the reported switch is refused',
    a.host.state.configLoaded === false && a.host.state.config.deleteOnExit === true,
    JSON.stringify({ loaded: a.host.state.configLoaded, value: a.host.state.config.deleteOnExit }))

  // ---- G1c: a normal first run still cleans up --------------------------
  // No config file at all is the ordinary upgrade/first-run path: the host
  // seeds one from the packaged template (DELETE_ON_EXIT=on) and must keep
  // purging. Without this the new gate would silently turn cleanup off for
  // every fresh install.
  fs.rmdirSync(CONFIG)
  const firstRunDir = makeSession('ws-first-run', 'session-first-run')
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: ['session-first-run'] }, null, 2), 'utf8')
  const b = await boot('first-run')
  check('G1c: a first run seeds the config file', fs.existsSync(CONFIG) && fs.statSync(CONFIG).isFile())
  check('G1c: a readable config still authorises the boot purge',
    !fs.existsSync(firstRunDir) && storedSessions() !== null && !storedSessions().includes('session-first-run'),
    'dir=' + fs.existsSync(firstRunDir) + ' store=' + JSON.stringify(storedSessions()))
  check('G1c: the seeded config reports deleteOnExit on', b.status.deleteOnExit === true,
    JSON.stringify(b.status.deleteOnExit))
  check('G1c: a healthy read leaves configUnread empty', b.status.configUnread === undefined,
    JSON.stringify(b.status.configUnread))

  // ---- G1d: source contract — the gate is the authorisation, not the flag -
  const readyBody = (HOST_SRC.split('function ensureReady()')[1] || '').split('function purgeOnExit')[0]
  // 1.1.7: the rule moved into one helper because three callers reported it
  // differently (`publicConfig()` shipped the raw file value). The gate is now
  // the helper, and the helper is where "a successful read AND an explicit on"
  // has to live — pinned here so the rule cannot be relaxed while the call site
  // still looks right.
  const gateBody = (HOST_SRC.split('function effectiveDeleteOnExit()')[1] || '').split('\n}')[0]
  check('G1d: the boot purge requires a successful read AND an explicit on',
    /const authorized = effectiveDeleteOnExit\(\)/.test(readyBody) &&
    /state\.configLoaded === true && state\.config\.deleteOnExit === true/.test(gateBody),
    readyBody.slice(0, 400) + ' || ' + gateBody.slice(0, 200))
  check('G1d: the old bare-flag gate is gone',
    !/if \(state\.config\.deleteOnExit && !state\.bootPurged\)/.test(HOST_SRC))
  check('G1d: the "deletion is the safe direction" rationale is gone',
    !/errs on the side of/.test(HOST_SRC))
} catch (error) {
  check('test harness did not throw', false, (error && error.stack) || String(error))
} finally {
  process.removeAllListeners('exit')
  try { fs.rmSync(HOME, { recursive: true, force: true }) }
  catch (error) { console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message) }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
if (fail > 0) process.exitCode = 1
