// dsh-sidebar-suite 1.1.7 — G4: the config file is written atomically, and a
// half-written switch never means "delete more".
//
// Two defects in one file, both leading the same way:
//
//   * `saveConfig()` was the only writer in this module that did not go through
//     tmp + rename (the tracking store and the trash both do). A crash, a power
//     loss or a forced quit mid-write left the file truncated in the middle of a
//     line — e.g. `DELETE_ON_EXIT=of`.
//   * Both deletion switches were parsed as `value !== 'off'`, so that
//     truncation read as ON, and `SCHEDULE_DELETE=o` silently switched the
//     daily cleanup ON. A corrupt config therefore deleted MORE, never less.
//
// 1.1.7: `writeConfigAtomic()` (tmp + rename, unique temp name, same direct-
// write fallback the store uses) is shared by saveConfig(), and the three
// boolean switches are parsed three ways — on / off / unreadable — where
// "unreadable" keeps the last known-good answer and is recorded so the detail
// page can say why the switch did not move.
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

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-090-'))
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
  const mod = await import(HOST + '?v090=' + tag + '-' + seq)
  const routes = new Map()
  const ctx = makeCtx(routes)
  const host = mod.createTempSessionHost(ctx, hostOptions)
  host.register(ctx)
  const statusRoute = routes.get('/api/dsh-temp-session.status')
  const body = await (await statusRoute.fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
  return { host, routes, mod, status: body, statusRoute }
}

function writeConfig(text) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(CONFIG, text, 'utf8')
}

try {
  fs.mkdirSync(DATA_DIR, { recursive: true })

  // ---- G4a: a torn value must not be read as "on" ----------------------
  // The previous read said OFF; a save that was interrupted leaves `of` / `o`
  // behind. Neither may re-arm deletion, and the ignored value must be visible.
  writeConfig('DELETE_ON_EXIT=off\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\nMAX_KEPT=11\n')
  const a = await boot('tristate')
  check('G4a setup: the good values are loaded first',
    a.host.state.config.deleteOnExit === false && a.host.state.config.maxKept === 11,
    JSON.stringify(a.host.state.config))

  writeConfig('DELETE_ON_EXIT=of\nSCHEDULE_DELETE=o\nKEEP_DELETED=\nMAX_KEPT=11\n')
  const tornStatus = await (await a.statusRoute.fetch(
    new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G4b: DELETE_ON_EXIT=of is not read as on',
    a.host.state.config.deleteOnExit === false, JSON.stringify(a.host.state.config.deleteOnExit))
  check('G4b: SCHEDULE_DELETE=o does not switch the daily cleanup on',
    a.host.state.config.scheduleDelete === false, JSON.stringify(a.host.state.config.scheduleDelete))
  check('G4b: the status route does not report deletion as on',
    tornStatus.deleteOnExit === false, JSON.stringify(tornStatus.deleteOnExit))
  check('G4b: a half-written KEEP_DELETED keeps the recoverable behaviour',
    a.host.state.config.keepDeleted === true, JSON.stringify(a.host.state.config.keepDeleted))
  check('G4b: the ignored values are reported, not silently dropped',
    Array.isArray(tornStatus.configIgnored) && tornStatus.configIgnored.length === 3,
    JSON.stringify(tornStatus.configIgnored))
  check('G4b: the reason names the switch that could not be read',
    (tornStatus.configIgnored || []).some((entry) => String(entry).indexOf('DELETE_ON_EXIT') === 0),
    JSON.stringify(tornStatus.configIgnored))
  check('G4b: a value we cannot read does not disturb the ones we can',
    a.host.state.config.maxKept === 11, JSON.stringify(a.host.state.config.maxKept))

  // A cold start whose only value is torn has no previous answer to keep. A
  // deletion switch must then fall back to "do not delete": the default (on)
  // is the more destructive of the two answers, and this is the exact file a
  // truncated write leaves behind.
  writeConfig('DELETE_ON_EXIT=of\n')
  const b = await boot('tristate-cold')
  check('G4b: a torn switch on a cold start does not authorise deletion',
    b.host.state.config.deleteOnExit === false && b.status.deleteOnExit === false,
    JSON.stringify({ internal: b.host.state.config.deleteOnExit, reported: b.status.deleteOnExit }))
  check('G4b: the cold-start fallback is reported too',
    Array.isArray(b.status.configIgnored) && b.status.configIgnored.length >= 1,
    JSON.stringify(b.status.configIgnored))

  // ---- G4c: explicit spellings still work ------------------------------
  writeConfig('DELETE_ON_EXIT=yes\nSCHEDULE_DELETE=TRUE\nKEEP_DELETED=0\n')
  const c = await boot('spellings')
  check('G4c: explicit on/true spellings still switch on',
    c.host.state.config.deleteOnExit === true && c.host.state.config.scheduleDelete === true,
    JSON.stringify({ d: c.host.state.config.deleteOnExit, s: c.host.state.config.scheduleDelete }))
  check('G4c: KEEP_DELETED=0 still means off',
    c.host.state.config.keepDeleted === false, JSON.stringify(c.host.state.config.keepDeleted))
  check('G4c: nothing is reported as ignored when every value is readable',
    c.status.configIgnored === undefined, JSON.stringify(c.status.configIgnored))

  // ---- G4d: saveConfig writes through the atomic helper ----------------
  writeConfig('DELETE_ON_EXIT=off\nMAX_KEPT=11\n')
  const d = await boot('atomic-save')
  const saved = d.host.saveConfig({ maxKept: 12 })
  check('G4d setup: the save succeeded', saved.ok === true, JSON.stringify(saved))
  check('G4d: the value landed in the file',
    /^MAX_KEPT=12$/m.test(fs.readFileSync(CONFIG, 'utf8')), fs.readFileSync(CONFIG, 'utf8'))
  check('G4d: no temp file is left behind',
    fs.readdirSync(DATA_DIR).filter((name) => /\.tmp$/.test(name)).length === 0,
    JSON.stringify(fs.readdirSync(DATA_DIR)))

  // ---- G4e: source contract — one atomic writer for all three files ----
  const saveBody = (HOST_SRC.split('function saveConfig(patch)')[1] || '').split('function publicConfig')[0]
  check('G4 config write: saveConfig writes through a temp file, like the store and the trash',
    /writeConfigAtomic\(/.test(saveBody), saveBody.slice(0, 200))
  check('G4e: saveConfig no longer writes the target directly',
    !/writeFileSync\(ensureConfigFile\(\)/.test(saveBody))
  const atomicBody = (HOST_SRC.split('function writeConfigAtomic(')[1] || '').split('\nasync function')[0]
    .split('\nfunction ')[0]
  check('G4e: the helper uses a unique temp name', /configWriteSeq/.test(atomicBody) &&
    /writeFileSync\(tmp, body/.test(atomicBody), atomicBody.slice(0, 200))
  check('G4e: the helper renames the temp file onto the target',
    /renameSync\(tmp, target\)/.test(atomicBody))
  check('G4e: the helper keeps a direct-write fallback',
    /writeFileSync\(target, body/.test(atomicBody))
  check('G4e: the three switches are parsed three ways',
    /function parseSwitch\(/.test(HOST_SRC) &&
    /SWITCH_ON/.test(HOST_SRC) && /SWITCH_OFF/.test(HOST_SRC))
} catch (error) {
  check('test harness did not throw', false, (error && error.stack) || String(error))
} finally {
  process.removeAllListeners('exit')
  try { fs.rmSync(HOME, { recursive: true, force: true }) }
  catch (error) { console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message) }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
if (fail > 0) process.exitCode = 1
