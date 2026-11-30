// dsh-sidebar-suite 1.1.7 — G2: a tracking file we cannot read must never be
// overwritten.
//
// 1.1.6 quarantined an unreadable store by renaming it to a FIXED
// `<store>.corrupt`, and swallowed a rename failure (`void error`) before going
// on to `rename(tmp, path)`. Two failures followed from that:
//
//   * if the rename refused (a `.corrupt` already on disk as a directory, a
//     transient lock, a read-only attribute), the store's bytes — the only
//     record of the sessions it still held — were replaced with no backup at
//     all, while `track()` reported ok:true;
//   * the fixed name meant a second failure overwrote the first bundle of
//     forensic bytes, so even a successful backup could not be kept twice.
//
// 1.1.7 splits the two failure modes and stops writing:
//   * unreadable (a `code`, not a parse error) — abort, touch nothing: the file
//     on disk may be perfectly good, only unreadable right now;
//   * corrupt (SyntaxError) — quarantine under a unique
//     `.corrupt-<pid>-<ms>-<seq>` name, and abort as well when that fails.
//
// Everything runs against a throwaway DSH_HOME. No machine-specific paths.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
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

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-087-'))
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
  const mod = await import(HOST + '?v087=' + tag + '-' + seq)
  const routes = new Map()
  const ctx = makeCtx(routes)
  const host = mod.createTempSessionHost(ctx, hostOptions)
  host.register(ctx)
  await routes.get('/api/dsh-temp-session.status')
    .fetch(new Request('http://localhost/api/dsh-temp-session.status'))
  return { host, routes, mod }
}

/**
 * Make an existing file's bytes unreadable WITHOUT destroying them, and put it
 * back afterwards. On Windows a deny ACE (`icacls`) is the only way to keep the
 * file intact while refusing the open; on POSIX the mode bits do the same job
 * when the suite runs unprivileged.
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

function readFails() {
  try {
    fs.readFileSync(STORE, 'utf8')
    return false
  } catch (error) {
    return !!error && error.code !== 'ENOENT'
  }
}

function corruptBackups() {
  try {
    return fs.readdirSync(DATA_DIR).filter((name) => name.indexOf('temp-sessions.json.corrupt') === 0)
  } catch (error) {
    void error
    return []
  }
}

/** Byte-exact fingerprint, so "the file did not change" cannot be argued with. */
function sha256(target) {
  return createHash('sha256').update(fs.readFileSync(target)).digest('hex')
}

/** `<home>/sessions/<workspace>/<sessionId>/` — the layout the purge walks. */
function makeSession(sessionId, workspace) {
  const dir = path.join(HOME, 'sessions', workspace || 'ws-alpha', sessionId)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'chat.json'), '{"id":"' + sessionId + '"}', 'utf8')
  return dir
}

try {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\n', 'utf8')

  // ---- G2a: an unreadable store is left exactly where it is --------------
  // The store holds the only record of two temporary sessions. The read fails;
  // a save must then refuse instead of replacing it with an empty list.
  const original = JSON.stringify({ version: 1, sessions: ['session-keep-a', 'session-keep-b'] }, null, 2)
  fs.writeFileSync(STORE, original, 'utf8')
  const denied = setReadDenied(STORE, true)
  check('G2a setup: the deny-read rule was applied', denied === true,
    'platform=' + process.platform)
  check('G2a setup: the store is genuinely unreadable and still on disk', readFails() === true,
    'readFails=' + readFails())
  const a = await boot('unreadable')
  check('G2a setup: loadStore reported the failure instead of "no file"',
    a.host.state.storeLoadOk === false &&
    a.host.state.storeUnreadable === true &&
    a.host.state.storeCorrupt === false,
    JSON.stringify({
      storeLoadOk: a.host.state.storeLoadOk,
      storeUnreadable: a.host.state.storeUnreadable,
      storeCorrupt: a.host.state.storeCorrupt,
    }))
  const trackWhileUnreadable = await a.host.track('session-newcomer')
  check('G2 store guard: a torn tracking file does not cost the ids it still held',
    trackWhileUnreadable && trackWhileUnreadable.ok === false,
    JSON.stringify(trackWhileUnreadable))
  check('G2a: the unusable read is refused rather than papered over',
    !!(trackWhileUnreadable && typeof trackWhileUnreadable.error === 'string' &&
      trackWhileUnreadable.error.length > 0),
    JSON.stringify(trackWhileUnreadable))
  setReadDenied(STORE, false)
  check('G2a: the original store bytes are untouched',
    fs.readFileSync(STORE, 'utf8') === original,
    JSON.stringify(fs.readFileSync(STORE, 'utf8').slice(0, 120)))
  const afterA = JSON.parse(fs.readFileSync(STORE, 'utf8'))
  check('G2a: both ids the file still held are still in it',
    afterA.sessions.includes('session-keep-a') && afterA.sessions.includes('session-keep-b'),
    JSON.stringify(afterA))
  check('G2a: no quarantine was invented for an unreadable file',
    corruptBackups().length === 0, JSON.stringify(corruptBackups()))
  const statusA = await (await a.routes.get('/api/dsh-temp-session.status').fetch(
    new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G2a: the detail page can see the store is quarantined',
    typeof statusA.storeQuarantined === 'string' && statusA.storeQuarantined.length > 0,
    JSON.stringify(statusA.storeQuarantined))

  // ---- G2b: a corrupt store is quarantined under a unique name -----------
  // A torn write (crash mid-save) leaves half a JSON document. Its bytes are
  // the only record of those ids, so each failure must keep its own bundle:
  // a fixed `.corrupt` name let the second failure overwrite the first.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\n', 'utf8')
  const tornOne = '{"version":1,"sessions":["session-torn-one","session-torn-two"'
  fs.writeFileSync(STORE, tornOne, 'utf8')
  const b = await boot('torn-1')
  check('G2b setup: a torn document is classified as corrupt, not unreadable',
    b.host.state.storeCorrupt === true && b.host.state.storeUnreadable === false,
    JSON.stringify({ corrupt: b.host.state.storeCorrupt, unreadable: b.host.state.storeUnreadable }))
  await b.host.track('session-after-torn-1')
  const firstBackups = corruptBackups()
  check('G2b: the torn bytes are preserved in a quarantine file', firstBackups.length === 1,
    JSON.stringify(firstBackups))
  check('G2b: the quarantine name carries the pid and a timestamp',
    /\.corrupt-\d+-\d+/.test(firstBackups[0] || ''), JSON.stringify(firstBackups))
  const firstBytes = firstBackups.length === 1
    ? fs.readFileSync(path.join(DATA_DIR, firstBackups[0]), 'utf8')
    : ''
  check('G2b: the quarantined bytes are the torn document itself', firstBytes === tornOne,
    JSON.stringify(firstBytes))

  const tornTwo = '{"version":1,"sessions":["session-torn-three"'
  fs.writeFileSync(STORE, tornTwo, 'utf8')
  // A second, independent failure. Same pid, very likely the same millisecond:
  // the name must still not collide with the first bundle.
  const c = await boot('torn-2')
  await c.host.track('session-after-torn-2')
  const bothBackups = corruptBackups()
  check('G2b: two failures do not overwrite each other', bothBackups.length === 2,
    JSON.stringify(bothBackups))
  const surviving = bothBackups.map((name) => fs.readFileSync(path.join(DATA_DIR, name), 'utf8')).sort()
  check('G2b: both torn documents are still readable afterwards',
    surviving.includes(tornOne) && surviving.includes(tornTwo),
    JSON.stringify(surviving))

  // ---- G2d: the quit path must not act on records it could not read -----
  // QA A6: `track()` was guarded, the store write was guarded, the boot purge
  // was guarded — but the EXIT path was not. `purgeSync()` read `state.tracked`
  // and deleted every directory in it, then rewrote the very store it was
  // forbidden to touch. `state.tracked` is only as good as its last load: when
  // the file breaks mid-session the list is a memory of the past, and the ids
  // still on disk are exactly the ones that never made it into it. Those
  // sessions then become unreachable — never cleaned up again.
  //
  // 1.1.7 makes the exit path follow the same rule as its three siblings: when
  // the tracking file is unreadable or corrupt, skip the whole pass — no
  // directory, no trash prune, no write — and say so in `lastPurge`.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\nKEEP_DELETED=off\n', 'utf8')
  const keepA = makeSession('session-keep-a')
  const keepB = makeSession('session-keep-b')
  const healthyStore = JSON.stringify({ version: 1, sessions: ['session-keep-a', 'session-keep-b'] }, null, 2)
  fs.writeFileSync(STORE, healthyStore, 'utf8')
  const d = await boot('quit-unreadable')
  check('G2d setup: the two tracked sessions are loaded while the file is fine',
    d.host.state.tracked.length === 2 && d.host.state.storeUnreadable === false,
    JSON.stringify(d.host.state.tracked))

  // The file breaks mid-session: it is now something that cannot be read OR
  // written (a half-mounted OneDrive placeholder behaves the same way). The
  // failed write makes track() roll back through loadStore(), which is what
  // classifies the failure — the same route the field report took.
  fs.rmSync(STORE)
  fs.mkdirSync(STORE)
  // A real directory for the newcomer, exactly like keepA/keepB. The rejected
  // track must not delete it: "we could not record it" != "delete what is on
  // disk". This is the half of the known limitation ("a session created while
  // the store was locked is never cleaned up by this plugin") that was never
  // asserted — it was only inferred from the code.
  const newcomerDir = makeSession('session-other-9')
  const newcomer = await d.host.track('session-other-9')
  check('G2d setup: the store is classified as unreadable after the failed track',
    d.host.state.storeUnreadable === true && d.host.state.storeLoadOk === false &&
    newcomer.ok === false,
    JSON.stringify({
      unreadable: d.host.state.storeUnreadable,
      loadOk: d.host.state.storeLoadOk,
      track: newcomer,
    }))

  // ... and the lock clears a second later, exactly as these things do. The
  // bytes on disk are again a normal readable file — while this process still
  // holds a list it could not verify and a flag saying so.
  fs.rmdirSync(STORE)
  fs.writeFileSync(STORE, healthyStore, 'utf8')
  const hashBefore = sha256(STORE)
  const prunesBefore = d.host.state.trashPrunes
  const quitReport = d.host.purgeSync('process-exit', { keepDeleted: false, keepDeletedDays: 7 })
  const quitLastPurge = d.host.state.lastPurge
  check('G2d quit path: sessions whose records could not be read are not deleted',
    fs.existsSync(keepA) && fs.existsSync(keepB),
    JSON.stringify({ a: fs.existsSync(keepA), b: fs.existsSync(keepB) }))
  check('G2d quit path: the tracking file is not rewritten by a refused purge',
    sha256(STORE) === hashBefore,
    JSON.stringify({ same: sha256(STORE) === hashBefore }))
  // 1.1.7: skipping the session purge must not also skip the trash retention
  // pass — that one is driven by entry mtimes, not by the tracking file, and the
  // sibling "nothing tracked" branch prunes for the same reason: a machine that
  // always quits in this state would otherwise never expire the trash.
  check('G2d quit path: the trash retention pass still runs',
    typeof prunesBefore === 'number' && d.host.state.trashPrunes === prunesBefore + 1,
    JSON.stringify({ before: prunesBefore, after: d.host.state.trashPrunes }))
  check('G2d quit path: the skip names the real reason',
    /unreadable/.test(String(quitReport && quitReport.skipped)) &&
    /unreadable/.test(String(quitLastPurge && quitLastPurge.skipped)),
    JSON.stringify({ report: quitReport && quitReport.skipped, lastPurge: quitLastPurge && quitLastPurge.skipped }))
  check('G2d quit path: a skipped pass reports that nothing was removed',
    !!quitReport && quitReport.removed === 0 && quitReport.tried === 0 &&
    Array.isArray(quitReport.kept) && quitReport.kept.length === 2,
    JSON.stringify(quitReport))
  // The other half: refusing to account for the newcomer is not refusing to
  // DELETE it. A purge that skipped on the unreadable store, or one that never
  // had the id, must leave the session's bytes alone — a rejected track is a
  // bookkeeping failure, not a delete order.
  check('G2d quit path: the session whose track was rejected is not deleted',
    fs.existsSync(newcomerDir) === true,
    'newcomer dir exists=' + fs.existsSync(newcomerDir) +
    ' tracked=' + JSON.stringify(d.host.state.tracked))

  // ---- G2e: a manual purge that cannot record itself is not "ok" --------
  // The route answered `{ ok: true, ...report }` unconditionally, so a purge
  // that deleted every directory and then failed to write the tracking file
  // read as a clean success: the page said "Moved to Recently deleted: 2" while
  // the store still listed those ids. Half of it worked; the answer has to say
  // which half.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\nKEEP_DELETED=off\n', 'utf8')
  const purgeId = 'session-purge-manual'
  const purgeDir = makeSession(purgeId, 'ws-purge')
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: [purgeId] }, null, 2), 'utf8')
  const purgeBoot = await boot('purge-route')
  check('G2e setup: the session is tracked', purgeBoot.host.state.tracked.includes(purgeId),
    JSON.stringify(purgeBoot.host.state.tracked))
  // The record file becomes unwritable mid-run: something that cannot be read
  // AND cannot be renamed over.
  fs.rmSync(STORE)
  fs.mkdirSync(STORE)
  const purgeResponse = await (await purgeBoot.routes.get('/api/dsh-temp-session.purge')
    .fetch(new Request('http://localhost/api/dsh-temp-session.purge', { method: 'POST' }))).json()
  check('G2e: a purge that could not record itself does not answer ok:true',
    !!purgeResponse && purgeResponse.ok === false, JSON.stringify(purgeResponse && purgeResponse.ok))
  check('G2e: the answer names the record write as the failure',
    !!purgeResponse && purgeResponse.storeWriteFailed === true &&
    typeof purgeResponse.error === 'string' && purgeResponse.error.length > 0,
    JSON.stringify({ flag: purgeResponse && purgeResponse.storeWriteFailed, error: purgeResponse && purgeResponse.error }))
  check('G2e: the sessions really were removed, so this is a half-success',
    fs.existsSync(purgeDir) === false, JSON.stringify(fs.existsSync(purgeDir)))
  fs.rmdirSync(STORE)

  // ...and the ordinary path still reports plain success.
  fs.writeFileSync(CONFIG, 'DELETE_ON_EXIT=off\nKEEP_DELETED=off\n', 'utf8')
  const happyId = 'session-purge-ok'
  makeSession(happyId, 'ws-purge-ok')
  fs.writeFileSync(STORE, JSON.stringify({ version: 1, sessions: [happyId] }, null, 2), 'utf8')
  const happyBoot = await boot('purge-ok')
  const happyResponse = await (await happyBoot.routes.get('/api/dsh-temp-session.purge')
    .fetch(new Request('http://localhost/api/dsh-temp-session.purge', { method: 'POST' }))).json()
  check('G2e: a normal manual purge still reports success',
    !!happyResponse && happyResponse.ok === true && happyResponse.removed >= 1,
    JSON.stringify({ ok: happyResponse && happyResponse.ok, removed: happyResponse && happyResponse.removed }))

  // ---- G2f: the quarantine wording matches what actually happened ------
  // The status reason said "its bytes were parked next to it" as soon as the
  // store was classified corrupt — but the parking happens on the next WRITE, so
  // for every store that had not been written yet the page claimed a forensic
  // copy that did not exist.
  const tornForWording = '{"version":1,"sessions":["session-wording-torn"'
  fs.writeFileSync(STORE, tornForWording, 'utf8')
  const w = await boot('quarantine-wording')
  const wordingBefore = await (await w.routes.get('/api/dsh-temp-session.status')
    .fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G2f: before any write the reason promises the park instead of claiming it',
    typeof wordingBefore.storeQuarantined === 'string' &&
    /next write will park/.test(wordingBefore.storeQuarantined) &&
    !/parked at/.test(wordingBefore.storeQuarantined),
    JSON.stringify(wordingBefore.storeQuarantined))
  await w.host.track('session-wording-kept')
  const parkedAt = w.host.state.storeQuarantinedAt
  check('G2f: the park really happened, and the recorded path holds the torn bytes',
    typeof parkedAt === 'string' && /\.corrupt-\d+-\d+/.test(parkedAt) &&
    fs.existsSync(parkedAt) && fs.readFileSync(parkedAt, 'utf8') === tornForWording,
    JSON.stringify(parkedAt))

  // The two sentences, with the corrupt state held still on purpose: a
  // successful write legitimately clears it, and what is being pinned here is
  // that the wording follows the parked PATH and not the classification alone.
  w.host.state.storeCorrupt = true
  w.host.state.storeQuarantinedAt = ''
  w.host.state.storeReadError = 'store read failed: Unexpected end of JSON input'
  const unParked = await (await w.routes.get('/api/dsh-temp-session.status')
    .fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G2f: without a parked path the reason promises the park, it does not claim it',
    typeof unParked.storeQuarantined === 'string' &&
    /next write will park/.test(unParked.storeQuarantined) &&
    !/parked at/.test(unParked.storeQuarantined),
    JSON.stringify(unParked.storeQuarantined))
  w.host.state.storeQuarantinedAt = 'C:/tmp/temp-sessions.json.corrupt-123-456-1'
  const parked = await (await w.routes.get('/api/dsh-temp-session.status')
    .fetch(new Request('http://localhost/api/dsh-temp-session.status'))).json()
  check('G2f: with a parked path the reason names the file',
    typeof parked.storeQuarantined === 'string' &&
    /parked at: C:\/tmp\/temp-sessions\.json\.corrupt-123-456-1/.test(parked.storeQuarantined),
    JSON.stringify(parked.storeQuarantined))

  // ---- G2c: source contract — no write without a safe destination --------
  // A refused quarantine cannot be produced portably at runtime (the rename
  // either succeeds or the whole data directory is unwritable, which fails the
  // write anyway). So the contract is pinned in the source: the branch that
  // could not move the old bytes aside must return false BEFORE the temp file
  // is written, and the swallow-and-continue of 1.1.6 must be gone.
  const saveBody = (HOST_SRC.split('async function saveStoreNow()')[1] || '').split('async function')[0]
  check('G2c: a failed quarantine aborts the write instead of overwriting',
    /if \(!quarantined\)\s*\{?\s*return false/.test(saveBody),
    'saveStoreNow has no abort-after-failed-quarantine branch')
  check('G2c: an unreadable store is refused before the temp file is written',
    /if \(state\.storeUnreadable\) \{[\s\S]{0,400}?return false/.test(saveBody),
    'saveStoreNow does not refuse an unreadable store')
  check('G2c: the fixed-name quarantine is gone, the failure is no longer swallowed',
    !saveBody.includes('`${path}.corrupt`') &&
    !/await rename\(path, `${path}\.corrupt`\)\s*\}\s*catch \(error\) \{\s*void error/.test(saveBody))
} catch (error) {
  check('test harness did not throw', false, (error && error.stack) || String(error))
} finally {
  process.removeAllListeners('exit')
  try { setReadDenied(STORE, false) } catch (error) { void error }
  try { fs.rmSync(HOME, { recursive: true, force: true }) }
  catch (error) { console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message) }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
if (fail > 0) process.exitCode = 1
