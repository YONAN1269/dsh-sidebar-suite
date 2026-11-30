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
import { spawnSync } from 'node:child_process'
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

/**
 * Make an existing file's bytes unreadable WITHOUT destroying them, and put it
 * back afterwards. Same helper test_087 uses: on Windows a deny ACE is the only
 * way to keep the file intact while refusing the open; on POSIX the mode bits do
 * it when the suite runs unprivileged.
 */
function setReadDenied(target, deny) {
  if (process.platform === 'win32') {
    const user = process.env.USERNAME || ''
    const args = deny
      ? [target, '/deny', user + ':(R)']
      : [target, '/remove:d', user]
    const result = spawnSync('icacls', args, { encoding: 'utf8' })
    return result.status === 0
  }
  try {
    fs.chmodSync(target, deny ? 0o000 : 0o644)
    return true
  } catch (error) {
    void error
    return false
  }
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

  // ---- G4d: an unreadable config is refused, never rebuilt ------------
  // `existing = false` used to cover two unrelated situations: "there is no
  // file yet" and "the file is there, this read just failed". The second one
  // rewrote the whole file from defaults, so a transient lock cost the user
  // their own keys, comments and key order.
  const handmade = '# my own note — please keep this line\nMAX_KEPT=33\nDELETE_ON_EXIT=off\n'
  writeConfig(handmade)
  const d2 = await boot('unreadable-save')
  check('G4d setup: the hand-written config is loaded',
    d2.host.state.config.maxKept === 33 && d2.host.state.config.deleteOnExit === false,
    JSON.stringify(d2.host.state.config))

  // EISDIR: the path exists and cannot be read, because a directory sits there.
  fs.rmSync(CONFIG)
  fs.mkdirSync(CONFIG)
  const refused = d2.host.saveConfig({ showButton: false })
  check('G4d config save: an unreadable config is refused, not overwritten',
    !!refused && refused.ok === false, JSON.stringify(refused))
  check('G4d: the refusal names the real reason',
    /config not readable/.test(String(refused && refused.error)),
    String(refused && refused.error))
  check('G4d: the path was not replaced by a file',
    fs.existsSync(CONFIG) && fs.statSync(CONFIG).isDirectory(),
    JSON.stringify(fs.existsSync(CONFIG) ? fs.statSync(CONFIG).isDirectory() : 'missing'))
  check('G4d: the refusal does not touch the runtime config',
    d2.host.state.config.maxKept === 33 && d2.host.state.config.deleteOnExit === false,
    JSON.stringify({ maxKept: d2.host.state.config.maxKept, d: d2.host.state.config.deleteOnExit }))
  check('G4d: a refused save leaves no temp file behind',
    fs.readdirSync(DATA_DIR).filter((name) => /\.tmp$/.test(name)).length === 0,
    JSON.stringify(fs.readdirSync(DATA_DIR)))

  // The same refusal with the real file still in place and merely unreadable:
  // this is the "antivirus holds it for a second" case, and every byte the user
  // wrote must survive it.
  fs.rmdirSync(CONFIG)
  writeConfig(handmade)
  const d3 = await boot('denied-save')
  const bytesBefore = fs.readFileSync(CONFIG, 'utf8')
  const denied = setReadDenied(CONFIG, true)
  check('G4d setup: the deny-read rule was applied', denied === true, 'platform=' + process.platform)
  const refusedDenied = denied ? d3.host.saveConfig({ deleteOnExit: true }) : { ok: true }
  setReadDenied(CONFIG, false)
  check('G4d: a file that cannot be read keeps every byte the user wrote',
    refusedDenied && refusedDenied.ok === false && fs.readFileSync(CONFIG, 'utf8') === bytesBefore,
    JSON.stringify({ ok: refusedDenied && refusedDenied.ok, same: fs.readFileSync(CONFIG, 'utf8') === bytesBefore }))
  check('G4d: the hand-written comment survives a refused save',
    fs.readFileSync(CONFIG, 'utf8').indexOf('# my own note') === 0,
    fs.readFileSync(CONFIG, 'utf8').split('\n')[0])

  // ---- G4e: a genuinely missing config still gets written --------------
  // The first save on a fresh profile must keep working: there is nothing to
  // preserve, so the default header + every key is the correct result.
  fs.rmSync(CONFIG)
  const e2 = await boot('missing-save')
  const created = e2.host.saveConfig({ maxKept: 9 })
  check('G4e config save: a genuinely missing config still writes the default file',
    created.ok === true, JSON.stringify(created))
  const createdText = fs.readFileSync(CONFIG, 'utf8')
  const allKeys = ['SHOW_TEMP_BUTTON', 'TEMP_IN_CHAT_MODE', 'TEMP_BUTTON_STYLE',
    'EXPAND_ALL_SESSIONS', 'TEMP_ROW_MENU', 'DELETE_ON_EXIT', 'SCHEDULE_DELETE',
    'SCHEDULE_TIME', 'MAX_KEPT', 'KEEP_DELETED', 'KEEP_DELETED_DAYS']
  check('G4e: the created file carries all 11 keys',
    allKeys.every((key) => new RegExp('^' + key + '=', 'm').test(createdText)),
    allKeys.filter((key) => !new RegExp('^' + key + '=', 'm').test(createdText)))
  check('G4e: the saved value landed in the created file',
    /^MAX_KEPT=9$/m.test(createdText), createdText.slice(0, 120))

  // ---- G4f: a failed re-read keeps a config this process wrote itself ---
  // `configLoaded` only records a successful READ. A save also makes the value
  // authoritative (`found: true`), so a later failed read must not reset the
  // runtime to factory defaults and start deleting on them.
  const f = await boot('found-only')
  f.host.saveConfig({ maxKept: 44 })
  f.host.state.configLoaded = false // simulate: this process never read, only wrote
  fs.rmSync(CONFIG)
  fs.mkdirSync(CONFIG)
  await f.statusRoute.fetch(new Request('http://localhost/api/dsh-temp-session.status'))
  check('G4f: a failed re-read keeps a config this process wrote itself',
    f.host.state.config.maxKept === 44, JSON.stringify(f.host.state.config.maxKept))
  fs.rmdirSync(CONFIG)

  // ---- G4g: source contract — one atomic writer for all three files ----
  const saveBody = (HOST_SRC.split('function saveConfig(patch)')[1] || '').split('function publicConfig')[0]
  check('G4 config write: saveConfig writes through a temp file, like the store and the trash',
    /writeConfigAtomic\(/.test(saveBody), saveBody.slice(0, 200))
  check('G4g: saveConfig no longer writes the target directly',
    !/writeFileSync\(ensureConfigFile\(\)/.test(saveBody))
  check('G4g: only ENOENT may start from the default header',
    /error\.code !== 'ENOENT'/.test(saveBody) && /config not readable/.test(saveBody))
  const atomicBody = (HOST_SRC.split('function writeConfigAtomic(')[1] || '').split('\nasync function')[0]
    .split('\nfunction ')[0]
  check('G4g: the helper uses a unique temp name', /configWriteSeq/.test(atomicBody) &&
    /writeFileSync\(tmp, body/.test(atomicBody), atomicBody.slice(0, 200))
  check('G4g: the helper renames the temp file onto the target',
    /renameSync\(tmp, target\)/.test(atomicBody))
  check('G4g: the helper keeps a direct-write fallback',
    /writeFileSync\(target, body/.test(atomicBody))
  check('G4g: the three switches are parsed three ways',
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
