import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rolldown } from 'rolldown'

async function bundle(path) {
  const build = await rolldown({ input: path })
  try {
    const { output } = await build.generate({ format: 'esm' })
    return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`)
  } finally { await build.close() }
}
const fx = await bundle('src/driverApp/liveEffects.ts')
const keys = Array.from({ length: 10 }, (_, i) => ({ x: i + 0.5, y: 0.5 }))
const base = { rainbow: false, colors: [0xff0000], speed: 1, brightness: 1 }

test('every effect gives a colour per key, within range', () => {
  for (const { id } of fx.LIVE_EFFECTS) {
    const frame = fx.renderFrame({ ...base, effect: id }, keys, 1234, fx.newMemory(), keys.map(() => 0.5))
    assert.equal(frame.length, keys.length)
    assert.ok(frame.every(c => Number.isInteger(c) && c >= 0 && c <= 0xffffff), id)
  }
})

test('brightness scales, depth follows the key, ripples start on a press', () => {
  const dim = fx.renderFrame({ ...base, effect: 'spectrum', brightness: 0 }, keys, 500, fx.newMemory())
  assert.ok(dim.every(c => c === 0))
  const depth = fx.renderFrame({ ...base, effect: 'depth' }, keys, 0, fx.newMemory(), [1, 0])
  assert.equal(depth[0], 0xff0000)
  assert.equal(depth[1], 0)
  const mem = fx.newMemory()
  fx.renderFrame({ ...base, effect: 'ripple' }, keys, 0, mem, [0])
  assert.equal(mem.ripples.length, 0)
  const pressed = fx.renderFrame({ ...base, effect: 'ripple' }, keys, 10, mem, [1])
  assert.equal(mem.ripples.length, 1)
  assert.ok(pressed[0] > 0)
  // held, not a new press
  fx.renderFrame({ ...base, effect: 'ripple' }, keys, 20, mem, [1])
  assert.equal(mem.ripples.length, 1)
})

test('custom colours: gradients loop for waves, run first to last for depth', () => {
  const p = { ...base, effect: 'wave', colors: [0xff0000, 0x0000ff] }
  assert.equal(fx.colorAt(p, 0), 0xff0000)
  assert.equal(fx.colorAt(p, 0.5), 0x0000ff)
  assert.equal(fx.colorAt(p, 0.25), 0x800080)
  assert.equal(fx.colorAt(p, 1, false), 0x0000ff)
  assert.equal(fx.colorAt({ ...p, colors: [0x123456] }, 0.7), 0x123456)
  // depth: the first colour at a light press, the last at the bottom
  const d = fx.renderFrame({ ...p, effect: 'depth' }, keys, 0, fx.newMemory(), [1])
  assert.equal(d[0], 0x0000ff)
  // breathing takes turns
  const b1 = fx.renderFrame({ ...p, effect: 'breathe' }, keys, 1570, fx.newMemory())[0]
  const b2 = fx.renderFrame({ ...p, effect: 'breathe' }, keys, 1570 + 3142, fx.newMemory())[0]
  assert.ok((b1 & 0xff0000) > 0 && (b1 & 0xff) === 0)
  assert.ok((b2 & 0xff) > 0 && (b2 & 0xff0000) === 0)
})

test('strips for edge lights', () => {
  const strip = fx.renderStrip({ ...base, rainbow: true, effect: 'wave' }, 12, 0)
  assert.equal(strip.length, 12)
  assert.notEqual(strip[0], strip[6])
})
