// dsh-sidebar-suite 1.1.7 — G4: the quit hook, driven through the REAL host
// lifecycle, one child process per case.
//
// Why this suite exists, and why it is not test_089.
//
// test_089 builds a fake ctx and calls the disposers itself. That is enough to
// pin the ORDER (dispose then 'exit'), but not enough to pin the SHAPE: the
// first build of this feature shipped a `topFiberState()` whose parent walk was
// one hop short (a fiber's `parent` is a Context, not a Fiber), so it returned
// 'unknown' on every real host — the whole disable/quit judgement was dead
// code — while test_089 stayed green because its fake ctx had
// `fiber.parent = { state }`, a shape Cordis never produces.
//
// So this file refuses to model anything. It builds a real `Context` out of the
// host's own Cordis, calls real `fiber.dispose()`, emits a real 'exit', and then
// asserts on the only thing the user can observe: is the session directory still
// on disk?
//
//   quit            whole tree disposed, then exit    -> must DELETE (1.1.6 core promise)
//   disabled        only the plugin fiber disposed    -> must KEEP   (fa462c3)
//   disabled-perm   same, but KEEP_DELETED=off        -> must KEEP   (else the loss is permanent)
//   reloaded        old fiber disposed, new one live  -> must DELETE (a reload must not disarm)
//   reenabled       disabled, then registered again   -> must DELETE
//
// SKIP WHEN CORDIS IS ABSENT. Cordis is not a dependency of this repo; it comes
// from the desktop host. Point DSH_CORDIS at its lib/index.js, or put the host's
// node_modules on the resolution path, otherwise this suite prints SKIP and the
// run continues. A gate that silently passes when its subject is missing would
// be worse than no gate, so the SKIP is loud and counted separately by
// `run-tests.mjs` (it prints no PASS/FAIL lines at all).
//
// tests/test_093.mjs is the companion that needs no Cordis: it pins the walk's
// shape assumptions and its termination directly.
//
// IN CI THIS SUITE NORMALLY SKIPs. To make it actually run there, set
// DSH_CORDIS=<host>/resources/app/node_modules/@deepseek-ai/cordis/lib/index.js
// (or DSH_APP_DIR=<host>/resources/app). KNOWN_DEV_APP_DIRS below is only a
// local-dev convenience so a dev machine's `npm test` exercises the real gate —
// it must never become the sole source, and it is existsSync-gated so an absent
// path is harmless.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const HOST = path.join(ROOT, 'lib', 'temp-session-host.mjs')
const CASE = process.argv[2] || ''
const require = createRequire(import.meta.url)

// Common install locations of the desktop host's Cordis on a developer machine.
// These are a FALLBACK, not a dependency: each is only used if the file exists,
// and CI is expected to supply DSH_CORDIS / DSH_APP_DIR instead (else SKIP).
const KNOWN_DEV_APP_DIRS = [
  'D:/program/harness/resources/app',
]

/** Cordis is the host's, not ours. Find it, or say so. */
function findCordis() {
  const tried = []
  const push = (p) => { if (p) tried.push(p) }
  push(process.env.DSH_CORDIS)
  const searchPaths = [ROOT, process.cwd()]
  if (process.env.DSH_APP_DIR) searchPaths.push(process.env.DSH_APP_DIR)
  if (process.env.DSH_APP_DIR) searchPaths.push(path.join(process.env.DSH_APP_DIR, 'dsh', 'node_modules'))
  // Resolution order (per the gate spec): env override → `require.resolve`
  // (both package names) → known app-dir locations → SKIP. Nothing here is a
  // single hard-coded source; each candidate is only used if the file exists.
  for (const p of searchPaths) {
    for (const pkg of ['@deepseek-ai/cordis', 'cordis']) {
      try { push(require.resolve(pkg, { paths: [p] })) } catch (error) { void error }
    }
  }
  // The desktop host ships Cordis under its app dir, which is usually not on
  // our module-resolution path. Probe the env override plus the well-known dev
  // locations explicitly; KNOWN_DEV_APP_DIRS is a fallback, not a requirement.
  const appDirs = []
  if (process.env.DSH_APP_DIR) appDirs.push(process.env.DSH_APP_DIR)
  for (const dir of KNOWN_DEV_APP_DIRS) appDirs.push(dir)
  for (const appDir of appDirs) {
    push(path.join(appDir, 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js'))
    push(path.join(appDir, 'dsh', 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js'))
  }
  for (const candidate of tried) {
    try {
      if (candidate && fs.existsSync(candidate)) return { file: candidate, tried }
    } catch (error) { void error }
  }
  return { file: null, tried }
}

// ---------------------------------------------------------------------------
// child: one lifecycle per process, because an 'exit' listener is consumed by
// the first emission and cannot be reused by a second case in the same process.
// ---------------------------------------------------------------------------
async function runCase(cordisFile) {
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbs-092-'))
  process.env.DSH_HOME = HOME
  const SESSION = 'session-g4'
  const dir = path.join(HOME, 'sessions', 'ws-g4', SESSION)
  const data = path.join(HOME, 'dsh-sidebar-suite')
  const cfg = path.join(data, 'temp-session-config.txt')
  let result = 'NO_RESULT'
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'chat.json'), '{"k":"v"}', 'utf8')
    fs.mkdirSync(data, { recursive: true })
    fs.writeFileSync(path.join(data, 'temp-sessions.json'),
      JSON.stringify({ version: 1, sessions: [SESSION] }), 'utf8')
    // off at boot, so the boot pass cannot be mistaken for the quit path
    fs.writeFileSync(cfg, 'DELETE_ON_EXIT=off\nSCHEDULE_DELETE=off\nKEEP_DELETED=off\n', 'utf8')

    const { Context } = await import(pathToFileURL(cordisFile).href)
    const app = new Context()

    /** One apply of the plugin on a fresh child ctx — what a reload really does. */
    async function boot() {
      let ctx = null
      app.plugin((c) => { ctx = c })
      await new Promise((resolve) => setTimeout(resolve, 30))
      const mod = await import(pathToFileURL(HOST).href + '?g4=' + Math.random())
      const host = mod.createTempSessionHost(ctx)
      host.register(ctx)
      await host.ensureReady()
      return { ctx, host }
    }

    const first = await boot()
    await first.host.track(SESSION)
    fs.writeFileSync(cfg, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\nKEEP_DELETED=on\n', 'utf8')

    if (CASE === 'quit') {
      await app.fiber.dispose()                       // the host's shutdown.dispose()
    } else if (CASE === 'disabled') {
      await first.ctx.fiber.dispose()                 // only this plugin's scope
    } else if (CASE === 'disabled-perm') {
      fs.writeFileSync(cfg, 'DELETE_ON_EXIT=on\nSCHEDULE_DELETE=off\nKEEP_DELETED=off\n', 'utf8')
      await first.ctx.fiber.dispose()
    } else if (CASE === 'reloaded') {
      await boot()                                    // new fiber mounts first,
      await first.ctx.fiber.dispose()                 // then the old one lets go
    } else if (CASE === 'reenabled') {
      await first.ctx.fiber.dispose()
      await boot()
    } else {
      throw new Error('unknown case: ' + CASE)
    }

    process.emit('exit')                              // what process.exit() does
    await new Promise((resolve) => setTimeout(resolve, 20))

    let trash = []
    try { trash = fs.readdirSync(path.join(data, 'trash')) } catch (error) { void error }
    const alive = fs.existsSync(dir)
    // A KEEP that quietly moved the bytes is not a KEEP.
    result = (alive ? 'KEEP' : 'DELETE') + ' recoverable=' + (trash.length > 0)
  } finally {
    // process.exit() would skip this block, so it runs here and the exit
    // happens after it, not inside the try.
    try { fs.rmSync(HOME, { recursive: true, force: true }) } catch (error) {
      console.error('CLEANUP_FAIL ' + HOME + ' ' + error.code + ' ' + error.message)
    }
  }
  process.stdout.write('RESULT ' + result + '\n')
  process.exit(0)
}

// ---------------------------------------------------------------------------
// parent: run the five cases, one at a time, and report in the suite format.
// ---------------------------------------------------------------------------
let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? '  ->  ' + extra : '')) }
}

if (CASE) {
  const { file } = findCordis()
  if (!file) { console.log('SKIP test_092 (child): cordis not resolvable'); process.exit(0) }
  await runCase(file)
} else {
  const { file, tried } = findCordis()
  const cases = [
    ['quit', 'DELETE', true],
    ['disabled', 'KEEP', false],
    ['disabled-perm', 'KEEP', false],
    ['reloaded', 'DELETE', true],
    ['reenabled', 'DELETE', true],
  ]
  if (!file) {
    // No PASS/FAIL line at all: a suite that never ran must not look like a
    // suite that passed. One SKIP per case, so the runner reports skips=5
    // (visible and counted separately), never a silent pass=0 fail=0.
    for (const [name] of cases) console.log('SKIP G4 ' + name + ' (cordis not resolvable)')
    console.log('  point DSH_CORDIS at <host>/resources/app/dsh/node_modules/@deepseek-ai/cordis/lib/index.js')
    console.log('  tried: ' + (tried.filter(Boolean).join(', ') || '(nothing)'))
    console.log('\n0 passed, 0 failed (skipped)')
    process.exit(0)
  }

  for (const [name, want, wantRecoverable] of cases) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], {
      encoding: 'utf8',
      env: { ...process.env, DSH_CORDIS: file },
      timeout: 30000,
    })
    const stdout = String(r.stdout || '')
    const line = stdout.split(/\r?\n/).filter((l) => l.indexOf('RESULT ') === 0).pop() || ''
    const fields = line.replace(/^RESULT /, '').split(' ')
    const got = fields[0] || '(no result)'
    const gotRecoverable = (fields[1] || '').replace('recoverable=', '') || '(none)'
    const extra = got === want ? '' : [
      r.status !== 0 ? 'exit=' + r.status : '',
      r.stderr ? 'stderr=' + r.stderr.trim().split('\n')[0].slice(0, 200) : '',
      got === '(no result)'
        ? 'stdout=' + stdout.trim().split('\n').slice(-2).join(' | ').slice(0, 200) + ' cordis=' + file
        : '',
    ].filter(Boolean).join(' ')
    check('G4 ' + name + ' -> ' + want, got === want, extra)
    // The second half of the RESULT line. "A KEEP that quietly moved the bytes
    // is not a KEEP": KEEP must mean nothing moved (recoverable=false), and
    // DELETE with KEEP_DELETED=on must leave the bytes in the trash
    // (recoverable=true). Asserting the two facts separately names what broke.
    check('G4 ' + name + ' -> ' +
      (wantRecoverable ? 'bytes went to trash (recoverable=true)' : 'nothing moved (recoverable=false)'),
      gotRecoverable === String(wantRecoverable),
      'recoverable=' + gotRecoverable + ' want=' + String(wantRecoverable))
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed')
  if (fail > 0) process.exitCode = 1
}
