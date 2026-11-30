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
const { constrainActuation } = await bundle('src/driverApp/actuationLimits.ts')
const key = { actuationMm: 1.5, rapidTrigger: false, splitSensitivity: false, rtPressMm: 0.3, rtReleaseMm: 0.3, continuous: false, deadzoneEnabled: true, topDeadzoneMm: 0.2, bottomDeadzoneMm: 0.2, releaseMm: 1.2 }

test('the release point never sits deeper than the actuation point', () => {
  assert.equal(constrainActuation({ ...key, releaseMm: 2 }, 4).releaseMm, 1.5)
  assert.equal(constrainActuation({ ...key, actuationMm: 1 }, 4).releaseMm, 1)
  assert.equal(constrainActuation(key, 4).releaseMm, 1.2)
  assert.equal(constrainActuation({ ...key, releaseMm: undefined }, 4).releaseMm, undefined)
})

test('the deadzones never meet; the bottom one gives way', () => {
  const k = constrainActuation({ ...key, topDeadzoneMm: 3, bottomDeadzoneMm: 2 }, 4)
  assert.equal(k.topDeadzoneMm, 3)
  assert.equal(k.bottomDeadzoneMm, 0.9)
  assert.equal(constrainActuation(key, 4), key) // unchanged settings stay the same object
})
