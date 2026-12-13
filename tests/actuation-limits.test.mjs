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
const { constrainActuation, clampToTravel } = await bundle('src/driverApp/actuationLimits.ts')
const key = { actuationMm: 1.5, rapidTrigger: false, splitSensitivity: false, rtPressMm: 0.3, rtReleaseMm: 0.3, continuous: false, deadzoneEnabled: true, topDeadzoneMm: 0.2, bottomDeadzoneMm: 0.2, releaseMm: 1.2 }

test('a release point that is a depth never sits deeper than the actuation point', () => {
  assert.equal(constrainActuation({ ...key, releaseMm: 2 }, 4, true).releaseMm, 1.5)
  assert.equal(constrainActuation({ ...key, actuationMm: 1 }, 4, true).releaseMm, 1)
  assert.equal(constrainActuation(key, 4, true).releaseMm, 1.2)
  assert.equal(constrainActuation({ ...key, releaseMm: undefined }, 4, true).releaseMm, undefined)
  // Rapid Trigger on: the actuation shown is the RT one; the release point is left alone
  assert.equal(constrainActuation({ ...key, rapidTrigger: true, actuationMm: 0.5 }, 4, true).releaseMm, 1.2)
  // boards whose release value is not known to be a depth (RongYuan): left alone
  assert.equal(constrainActuation({ ...key, releaseMm: 2.8 }, 4).releaseMm, 2.8)
})

test('the deadzones never meet; the bottom one gives way', () => {
  const k = constrainActuation({ ...key, topDeadzoneMm: 3, bottomDeadzoneMm: 2 }, 4)
  assert.equal(k.topDeadzoneMm, 3)
  assert.equal(k.bottomDeadzoneMm, 0.9)
  assert.equal(constrainActuation(key, 4), key) // unchanged settings stay the same object
})

test('a shorter switch: depths stop at its travel, the bottom dead zone gives way', () => {
  const deep = { ...key, actuationMm: 3.9, releaseMm: 3.8, rtPressMm: 3.6, rtReleaseMm: 0.3, topDeadzoneMm: 0.2, bottomDeadzoneMm: 3.5 }
  const k = clampToTravel(deep, 3.43)
  assert.deepEqual(
    [k.actuationMm, k.releaseMm, k.rtPressMm, k.rtReleaseMm, k.topDeadzoneMm, k.bottomDeadzoneMm],
    [3.43, 3.43, 3.43, 0.3, 0.2, 3.13]
  )
  assert.equal(clampToTravel(key, 3.43), key) // within travel: the same object
  // only where the board needs it: constrainActuation leaves depths alone unless asked
  assert.equal(constrainActuation(deep, 3.43, false).actuationMm, 3.9)
  assert.equal(constrainActuation(deep, 3.43, false, true).actuationMm, 3.43)
})
