import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

// A fake WebHID: the store follows connect / disconnect events on it.
const listeners = { connect: [], disconnect: [] }
let devices = []
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    hid: {
      getDevices: async () => devices,
      requestDevice: async () => [],
      addEventListener: (type, fn) => listeners[type].push(fn)
    }
  }
})
const fire = (type, device) => listeners[type].forEach(fn => fn({ device }))

// Written out as files: the store's bundle has chunks (the demo boards load
// lazily, and only in a browser build).
async function bundle(path) {
  const build = await rolldown({
    input: path,
    platform: 'browser',
    // Vite's import.meta.glob (RongYuan layouts) is not needed here
    plugins: [{ name: 'no-glob', transform: code => code.replace(/import\.meta\.glob(<[^>]*>)?\(/g, '((..._) => ({}))(') }]
  })
  try {
    const { output } = await build.generate({ format: 'esm' })
    const dir = mkdtempSync(join(tmpdir(), 'openhe-store-'))
    for (const chunk of output) writeFileSync(join(dir, chunk.fileName), chunk.code ?? chunk.source)
    return import(pathToFileURL(join(dir, output[0].fileName)).href)
  } finally { await build.close() }
}
const { driverConnection } = await bundle('src/driverApp/store.ts')
const wait = ms => new Promise(r => setTimeout(r, ms))

test('a board that drops off USB is waited for, then shown as disconnected', async () => {
  let closed = 0
  driverConnection.adopt({ info: { name: 'Board', vendorId: 0x1ca6, productId: 0x3001 }, close: async () => { closed++ } })
  const conn = driverConnection.get()
  assert.equal(conn.state, 'connected')
  const { vendorId, productId } = conn.driver.info
  // another device leaving changes nothing
  fire('disconnect', { vendorId: vendorId + 1, productId })
  assert.equal(driverConnection.get().reconnecting, undefined)
  // the board leaving: still the workspace, waiting for it
  fire('disconnect', { vendorId, productId })
  assert.equal(driverConnection.get().state, 'connected')
  assert.equal(driverConnection.get().reconnecting, true)
  assert.equal(closed, 1)
  // it comes back but nothing can be opened (no granted device): still waiting
  fire('connect', { vendorId, productId })
  await wait(700)
  assert.equal(driverConnection.get().reconnecting, true)
  // leaving the workspace by hand ends the wait
  await driverConnection.disconnect()
  assert.equal(driverConnection.get().state, 'idle')
  assert.equal(driverConnection.get().error, null)
})

test('a board that does not come back is shown as disconnected', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  driverConnection.adopt({ info: { name: 'Board', vendorId: 1, productId: 2 }, close: async () => {} })
  fire('disconnect', { vendorId: 1, productId: 2 })
  assert.equal(driverConnection.get().reconnecting, true)
  t.mock.timers.tick(8000)
  assert.equal(driverConnection.get().state, 'idle')
  assert.equal(driverConnection.get().error, 'The keyboard disconnected.')
})
