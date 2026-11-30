// dsh-sidebar-suite 1.1.7 — G5: `topFiberState()`'s shape contract and its
// termination, with no Cordis and no lifecycle.
//
// Why this suite exists next to test_092.
//
// test_092 is the only proof that the disable/quit judgement is alive on a real
// host, but Cordis is the desktop host's dependency, not this repo's: in CI it
// is usually absent and test_092 prints SKIP. Meanwhile test_089's fake ctx
// models the tree by hand, and the first build of this feature went green there
// while being dead code on every real host, because the fake had
// `fiber.parent = { state }` — a shape Cordis never produces.
//
// That leaves a hole between "the real gate is skipped" and "the fake says ok".
// This suite fills it with the one thing that needs neither: the function's own
// input/output contract, extracted from the shipped source and run in-process.
//
// Division of labour, so nobody deletes one and thinks the other covers it:
//
//   test_089  pins the WIRING  — mount-time read, disposer-time read, ownership
//             (a stale scope must not stand down the live hook), the suspend
//             flag, and the exit path through process.emit('exit').
//   test_093  pins the ARITHMETIC — that the parent walk lands on the real top
//             for every shape Cordis can hand us, and that it stops there
//             instead of spinning to the guard.
//
// Neither is redundant: a correct walk wired to nothing still never runs, and a
// correct wiring calling a walk that returns 'unknown' is 5613c72 — fully green
// on the wiring suite, dead on every real host.
//
// What is pinned:
//   1. a real chain (fiber -> parent Context -> .fiber -> ... -> root, whose
//      parent Context points back at the root) resolves to the ROOT's state
//   2. the older shape (parent is the Fiber itself) still resolves — a host
//      that changes its internals must not silently become fail-open
//   3. a parent that is neither a Fiber nor a Context-with-`.fiber` is
//      'unknown', never "whatever my own fiber says"
//   4. no `ctx.fiber` is 'unknown'
//   5. the walk stops at the root instead of spinning to the 64 guard
//   6. a throwing property is 'unknown', not an exception
//
// The extraction is deliberate: the function is not exported, and adding an
// export just for this suite would make the source contract weaker than the
// behaviour contract. If `topFiberState` is renamed or removed, the suite fails
// loudly instead of passing vacuously.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '')
const HOST_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'temp-session-host.mjs'), 'utf8')

let pass = 0
let fail = 0
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('PASS  ' + name) }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? '  ->  ' + extra : '')) }
}

/** Cut `function name(...) { ... }` out of the shipped source by brace counting. */
function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(')
  if (start < 0) return null
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(start, i + 1)
    }
  }
  return null
}

const body = extractFunction(HOST_SRC, 'topFiberState')
check('G5 setup: topFiberState is still in the shipped source', body !== null,
  body === null ? 'renamed or removed; this suite has nothing to judge' : '')

let topFiberState = null
if (body) {
  try {
    // The function is pure: no imports, no module state, no `this`.
    topFiberState = new Function('return (' + body + ')')()
  } catch (error) {
    check('G5 setup: the extracted function evaluates', false, String(error))
  }
}

/** A chain exactly the way Cordis builds it: a fiber's parent is a Context. */
function realChain(topState, levels) {
  const rootCtx = {}
  const rootFiber = { state: topState, parent: rootCtx }
  rootCtx.fiber = rootFiber            // the root Context points back at the root
  let ctx = rootCtx
  for (let i = 0; i < (levels === undefined ? 2 : levels); i += 1) {
    const fiber = { state: 2, parent: ctx }
    ctx = { fiber }
  }
  return { ctx, root: rootFiber }
}

function readParentCount(chain) {
  // Every fiber in the chain records how often `.parent` was read; 64 reads
  // means the walk was spinning on the root instead of stopping there.
  let reads = 0
  let fiber = chain.ctx.fiber
  const seen = new Set()
  while (fiber && !seen.has(fiber)) {
    seen.add(fiber)
    const target = fiber
    const value = target.parent
    Object.defineProperty(target, 'parent', {
      configurable: true,
      get() { reads += 1; return value },
    })
    fiber = value && value.fiber ? value.fiber : null
  }
  return () => reads
}

if (topFiberState) {
  // ---- 1. the shape that actually occurs --------------------------------
  const real = realChain(5)
  check('G5 real chain: fiber.parent is a Context, the top is 5',
    topFiberState(real.ctx) === 5, 'got=' + String(topFiberState(real.ctx)))

  // ---- 2. the previous shape still works --------------------------------
  const old = { fiber: { state: 2, parent: { state: 5, parent: null } } }
  check('G5 old shape: parent is the Fiber itself, the top is 5',
    topFiberState(old) === 5, 'got=' + String(topFiberState(old)))

  // ---- 3. an unusable parent is "cannot tell", not "my own state" -------
  // This is the one a plausible-looking walk gets wrong: `parent` exists but
  // is neither a Fiber nor a Context-with-`.fiber`, and breaking out of the
  // loop there returns the CURRENT fiber's state (2 at mount, 5 at dispose)
  // and calls it "the top". "Cannot tell" is the only honest answer.
  const unusable = { fiber: { state: 2, parent: {} } }
  check('G5 unusable parent: neither .fiber nor .state resolves to unknown',
    topFiberState(unusable) === 'unknown', 'got=' + String(topFiberState(unusable)))

  const weirdCtx = { fiber: { state: 2, parent: { fiber: null, state: undefined } } }
  check('G5 unusable parent: explicit nulls resolve to unknown',
    topFiberState(weirdCtx) === 'unknown', 'got=' + String(topFiberState(weirdCtx)))

  // ---- 4. nothing to walk ----------------------------------------------
  check('G5 no ctx.fiber: unknown', topFiberState({}) === 'unknown', 'got=' + String(topFiberState({})))
  check('G5 null ctx: unknown', topFiberState(null) === 'unknown', 'got=' + String(topFiberState(null)))

  // ---- 5. the walk stops at the root ------------------------------------
  const spinning = realChain(2)
  const reads = readParentCount(spinning)
  const value = topFiberState(spinning.ctx)
  check('G5 termination: the root resolves to its own state, not the guard',
    value === 2, 'got=' + String(value))
  check('G5 termination: the walk stops at the root instead of spinning',
    reads() <= 6, 'parent reads=' + reads())

  // ---- 6. a hostile chain must not throw --------------------------------
  const hostile = {}
  Object.defineProperty(hostile, 'fiber', {
    get() { throw new Error('nope') },
  })
  let threw = false
  let hostileValue
  try { hostileValue = topFiberState(hostile) } catch (error) { threw = true; void error }
  check('G5 hostile chain: a throwing getter is unknown, not an exception',
    threw === false && hostileValue === 'unknown',
    'threw=' + threw + ' got=' + String(hostileValue))

  const deep = realChain(5, 20)
  check('G5 a deeper chain (20 levels) still reaches the top',
    topFiberState(deep.ctx) === 5, 'got=' + String(topFiberState(deep.ctx)))
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
if (fail > 0) process.exitCode = 1
