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

  // ---- G4h: a whole missing line never authorises the boot purge -------
  // The 1.1.7 tri-state parser only covered a value that was cut IN HALF
  // (`of`, `o`). A truncated file loses whole LINES far more easily: the line
  // simply is not there, `kv` has no entry, and `next` — initialised from
  // DEFAULT_CONFIG — kept `deleteOnExit: true`. That read SUCCEEDED, so the
  // boot-purge gate ("a config this process read, whose value is on") was
  // satisfied and every tracked session went. Replaying the file's cut points
  // byte by byte, 65 of 119 truncations read the switch as on; only the ones
  // landing inside the value were caught by 1.1.7's earlier half of the fix.
  //
  // A switch the file does not spell out now means "do not delete", and the
  // reason is reported. Checked the way the defect actually hurts: a tracked
  // session is sitting on disk, the config is short, and the session must
  // survive the boot.
  const FULL_CONFIG = [
    '# 临时会话设置 · 测试夹具（完整文件）',
    '# Temporary session settings (fixture, complete file)',
    'SHOW_TEMP_BUTTON=on',
    'TEMP_IN_CHAT_MODE=hide',
    'DELETE_ON_EXIT=off',
    'SCHEDULE_DELETE=off',
    'SCHEDULE_TIME=03:00',
    'MAX_KEPT=20',
    'KEEP_DELETED=on',
    'KEEP_DELETED_DAYS=7',
    '',
  ].join('\n')
  const G4H_ID = 'session-g4h-keep'
  const g4hDir = path.join(HOME, 'sessions', 'ws-g4h', G4H_ID)
  // Re-armed before every boot: a point that does purge must not make the next
  // point look innocent by having nothing left to delete.
  function armBootPurge() {
    fs.rmSync(g4hDir, { recursive: true, force: true })
    fs.mkdirSync(g4hDir, { recursive: true })
    fs.writeFileSync(path.join(g4hDir, 'chat.json'), '{"id":"' + G4H_ID + '"}', 'utf8')
    fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: [G4H_ID] }, null, 2), 'utf8')
  }

  const cutLines = FULL_CONFIG.split('\n')
  const lineCutFailures = []
  const reasonFailures = []
  for (let keep = 1; keep <= 9; keep += 1) {
    armBootPurge()
    writeConfig(cutLines.slice(0, keep).join('\n'))
    const point = await boot('cut-' + keep)
    const value = point.host.state.config.deleteOnExit
    if (value !== false) lineCutFailures.push('keep=' + keep + ' lines -> deleteOnExit=' + String(value))
    if (fs.existsSync(g4hDir) === false) lineCutFailures.push('keep=' + keep + ' lines -> session deleted')
    // `keep <= 4` drops the DELETE_ON_EXIT line entirely (it is line 5): the
    // damaged file must say so instead of silently disarming the feature.
    if (keep <= 4) {
      const reason = (point.status.configIgnored || []).join(' | ')
      if (reason.indexOf('DELETE_ON_EXIT') < 0) reasonFailures.push('keep=' + keep + ' -> ' + (reason || '(none)'))
    }
  }
  check('G4h config: a missing DELETE_ON_EXIT line never authorises the boot purge',
    lineCutFailures.length === 0, JSON.stringify(lineCutFailures))
  check('G4h: the missing line is reported, so deletion staying off is not silent',
    reasonFailures.length === 0, JSON.stringify(reasonFailures))

  // The same file cut in the middle of that line — a torn write, not a hand
  // edit. Neither `DELETE_ON_EXIT=` nor `=o` / `=of` may re-arm deletion.
  const valueStart = FULL_CONFIG.indexOf('DELETE_ON_EXIT=') + 'DELETE_ON_EXIT='.length
  const tornFailures = []
  for (const delta of [0, 1, 2]) {
    armBootPurge()
    writeConfig(FULL_CONFIG.slice(0, valueStart + delta))
    const point = await boot('midline-' + delta)
    const value = point.host.state.config.deleteOnExit
    if (value !== false) tornFailures.push('cut+' + delta + ' -> deleteOnExit=' + String(value))
    if (fs.existsSync(g4hDir) === false) tornFailures.push('cut+' + delta + ' -> session deleted')
  }
  check('G4h: a value cut in half inside that line does not either',
    tornFailures.length === 0, JSON.stringify(tornFailures))

  // ---- G4i: the normal path and the first run both still delete ---------
  armBootPurge()
  writeConfig(FULL_CONFIG.replace('DELETE_ON_EXIT=off', 'DELETE_ON_EXIT=on'))
  const onBoot = await boot('explicit-on')
  check('G4i config: a complete file with DELETE_ON_EXIT=on still authorises the boot purge',
    onBoot.host.state.config.deleteOnExit === true && onBoot.status.deleteOnExit === true,
    JSON.stringify({ internal: onBoot.host.state.config.deleteOnExit, reported: onBoot.status.deleteOnExit }))
  check('G4i: the tracked session really is gone, so the strict rule did not disarm the purge',
    fs.existsSync(g4hDir) === false,
    JSON.stringify(fs.existsSync(path.join(HOME, 'sessions', 'ws-g4h'))))
  check('G4i: a complete file reports nothing as missing',
    onBoot.status.configIgnored === undefined, JSON.stringify(onBoot.status.configIgnored))

  // A genuine first run has no file at all: ensureConfigFile() seeds the
  // packaged template, and that template spells out all 11 keys — which is
  // exactly why the strict "missing line" rule must not touch a fresh install.
  armBootPurge()
  fs.rmSync(CONFIG, { force: true })
  const firstRun = await boot('first-run')
  const seededText = fs.readFileSync(CONFIG, 'utf8')
  check('G4i first run: the seeded file carries all 11 keys',
    allKeys.every((key) => new RegExp('^' + key + '=', 'm').test(seededText)),
    allKeys.filter((key) => !new RegExp('^' + key + '=', 'm').test(seededText)))
  check('G4i first run: a fresh install still cleans up at startup',
    firstRun.host.state.config.deleteOnExit === true && fs.existsSync(g4hDir) === false,
    JSON.stringify({ deleteOnExit: firstRun.host.state.config.deleteOnExit, alivedir: fs.existsSync(g4hDir) }))
  check('G4i first run: nothing is reported as a missing switch',
    firstRun.status.configIgnored === undefined, JSON.stringify(firstRun.status.configIgnored))

  // ---- G4j: a file with no keys at all is damage, not a first run -------
  // A half-written file (or one the user emptied) leaves comments and blank
  // lines behind. That is not "there is no config", so the defaults — whose
  // deleteOnExit is on — must not stand in for the missing answer.
  armBootPurge()
  writeConfig('# 这个文件被清空了\n\n; nothing but notes\n')
  const commentOnly = await boot('comment-only')
  check('G4j config: a comment-only file switches both deletion paths off',
    commentOnly.host.state.config.deleteOnExit === false &&
    commentOnly.host.state.config.scheduleDelete === false,
    JSON.stringify({
      deleteOnExit: commentOnly.host.state.config.deleteOnExit,
      scheduleDelete: commentOnly.host.state.config.scheduleDelete,
    }))
  check('G4j: both missing keys are reported',
    (commentOnly.status.configIgnored || []).length >= 2,
    JSON.stringify(commentOnly.status.configIgnored))
  check('G4j: the tracked session survives a comment-only config',
    fs.existsSync(g4hDir) === true, JSON.stringify(fs.existsSync(g4hDir)))

  // ---- G4k: one answer to "will this process delete at exit" ------------
  // `publicConfig()` reported the raw file value while `status()` and `probe()`
  // applied the authorisation rule, so with an unreadable config the detail
  // page showed the switch ON and the badge right next to it said nothing would
  // be deleted. Three callers, one helper, one answer.
  fs.rmSync(CONFIG, { force: true })
  fs.mkdirSync(CONFIG)
  const k = await boot('effective-delete')
  const kConfig = await (await k.routes.get('/api/dsh-temp-session.config')
    .fetch(new Request('http://localhost/api/dsh-temp-session.config'))).json()
  const kProbe = await (await k.routes.get('/api/dsh-temp-session.probe')
    .fetch(new Request('http://localhost/api/dsh-temp-session.probe'))).json()
  check('G4k setup: the runtime value is still the factory "on"',
    k.host.state.config.deleteOnExit === true && k.host.state.configLoaded === false,
    JSON.stringify({ value: k.host.state.config.deleteOnExit, loaded: k.host.state.configLoaded }))
  check('G4k: status, config and probe give the same answer',
    k.status.deleteOnExit === false && kConfig.deleteOnExit === false && kProbe.deletesOnExit === false,
    JSON.stringify({
      status: k.status.deleteOnExit,
      config: kConfig.deleteOnExit,
      probe: kProbe.deletesOnExit,
    }))
  fs.rmdirSync(CONFIG)

  // ---- G4l: a lock that lifts is noticed without an mtime change --------
  // The early return in refreshConfigIfChanged() was `stamp unchanged → stop`.
  // A placeholder being hydrated or a scan ending leaves mtime and size alone,
  // so "config unreadable" stuck for the rest of the run: the boot purge stayed
  // disabled and the badge kept warning about a file that had been readable for
  // an hour. No trustworthy answer means no early exit.
  writeConfig(FULL_CONFIG.replace('DELETE_ON_EXIT=off', 'DELETE_ON_EXIT=on'))
  const lockedDenied = setReadDenied(CONFIG, true)
  const l = lockedDenied ? await boot('lock-lifts') : null
  check('G4l setup: the boot read really failed', !!l && l.host.state.configLoaded === false &&
    typeof l.status.configUnread === 'string',
    JSON.stringify(l ? { loaded: l.host.state.configLoaded, unread: l.status.configUnread } : null))
  setReadDenied(CONFIG, false)
  const recovered = l
    ? await (await l.routes.get('/api/dsh-temp-session.status')
      .fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
    : {}
  check('G4l: the config is re-read once the lock lifts, even with the same stamp',
    l && recovered.configUnread === undefined && recovered.deleteOnExit === true,
    JSON.stringify({ unread: recovered.configUnread, deleting: recovered.deleteOnExit }))

  // A save is the other way to obtain a trustworthy answer, so it must clear
  // the stale reason too — otherwise the badge keeps saying "unreadable this
  // run" over a file the user just wrote through the page.
  if (l) l.host.state.configUnread = 'sentinel: a reason from before the recovery'
  const savedAfterRecovery = l ? l.host.saveConfig({ maxKept: 31 }) : { ok: false }
  check('G4l: a successful save clears the stale "unreadable" reason',
    savedAfterRecovery.ok === true && l && l.host.state.configUnread === '',
    JSON.stringify({ ok: savedAfterRecovery.ok, unread: l && l.host.state.configUnread }))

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
