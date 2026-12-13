import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rolldown } from 'rolldown'

async function bundle(path) {
  const build = await rolldown({ input: path, logLevel: 'silent' })
  try {
    const { output } = await build.generate({ format: 'esm' })
    return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`)
  } finally { await build.close() }
}

const { SparklinkDriver, isSparklinkDevice, layoutFrom } = await bundle('src/drivers/sparklink/driver.ts')
const { InputReportTransport } = await bundle('src/drivers/transport.ts')
const ui = await bundle('src/drivers/keycodes.ts')

const usb = { vendorId: 0x1ca6, productId: 0x0529, productName: 'MG75 MAX' }
const le = v => [v & 0xff, (v >> 8) & 0xff]

/**
 * A v2 board in software, following @sparklinkplayjoy/protocol-keyboard-v2:
 * replies echo group and sub-command; row commands carry 21 little-endian
 * keycodes; layout style words are row:5 col:7 ratio:4 in quarter units;
 * performance values are micrometres.
 */
function fakeBoard({ magnetic = true, rows = [15, 15, 14, 14, 10], profiles = 4, rates = [0, 1, 3, 6], spaceGap = 0, axes = [], extras = false, decor = false } = {}) {
  const N_LAYERS = 4
  const state = { names: ['Game', '', '', ''], profile: 0, rate: 3, writes: [], saves: [], resets: 0, calibrated: null, calibrating: false, os: 0, sleep: 10, shake: 0, pad: 0 }
  // macros: shared by every profile, 16 slots of up to 60 actions
  const macros = Array.from({ length: 16 }, () => ({ header: [0, 0, 0, 0, 0, 0], actions: new Array(60 * 4).fill(0) }))
  const cfg = Array.from({ length: profiles }, () => ({
    keys: Array.from({ length: N_LAYERS }, () => Array.from({ length: 8 }, () => new Array(21).fill(0))),
    perf: new Map(),
    hk: new Map()
  }))
  // a plain staggered board: every key 1u except the row ends
  const style = Array.from({ length: 8 }, () => new Array(21).fill(0))
  const defaults = Array.from({ length: 8 }, () => new Array(21).fill(0))
  let usage = 0x04
  rows.forEach((n, r) => {
    let x = 0
    for (let k = 0; k < n; k++) {
      // spaceGap: the bottom row's keys after the space bar sit further along the matrix
      const c = r === 4 && k > 3 ? k + spaceGap : k
      const ratio = k === 0 && r > 0 ? 3 : r === 4 && k === 3 ? 9 : 1 // 1.5u first key, a space bar
      const w = { 1: 1, 3: 1.5, 9: 6.25 }[ratio]
      style[r][c] = (((r * 4) & 0x1f) << 11) | (((x * 4) & 0x7f) << 4) | ratio
      x += w
      defaults[r][c] = usage <= 0x63 ? usage++ : 0x2c
      for (const p of cfg) p.keys[0][r][c] = defaults[r][c]
      const perf = { mode: 0, normalPress: 1500, normalRelease: 1200, rtFirstTouch: 300, rtPress: 150, rtRelease: 150,
        pressDead: 0, releaseDead: 0, axis: 3, calibrate: 1, axisV2Id: 0x0102, axisRangeMax: 3800, axisCoefficient: 77 }
      for (const p of cfg) p.perf.set(`${r}:${c}`, { ...perf })
    }
  })
  const route = new Map()
  // lighting: keys (area 0) on two LED rows, and an edge strip (area 1)
  const light = {
    0: { base: [3, 4, 80, 50, 0, 2], palette: Array.from({ length: 8 }, (_, i) => [i * 10, 0, 255, 255]) },
    1: { base: [1, 1, 40, 20, 1, 0], palette: Array.from({ length: 8 }, () => [0, 255, 0, 255]) },
    ...(decor ? { 2: { base: [1, 2, 60, 30, 0, 1], palette: Array.from({ length: 8 }, () => [9, 9, 9, 255]) } } : {})
  }
  state.light = light
  // per-key cells of the keys' 6 x 21 LED grid, 9 chunks of 15: B G R flag
  state.cells = Array.from({ length: 135 }, (_, i) => [i, 0, 0, i === 7 ? 0xf0 : 0])
  const reply = req => {
    const out = new Uint8Array(64)
    out[0] = req[0]; out[1] = req[1]
    const p = cfg[state.profile]
    switch ((req[0] << 8) | req[1]) {
      case 0x0102: // device info
        out.set([1, 0x00, 0x16, 0x05, 0x22, 0x01, 1, 2, 3, 4, 1, 0, 0, 0, 0], 2)
        out.set(Buffer.from('2026-11-01'), 29)
        break
      case 0x0103: out.set([magnetic ? 0x02 : 0x01, 0x01, 0x01, extras ? 0x20 : 0x00], 2); break
      case 0x0305: { // style row
        out[2] = req[2]
        style[req[2]].forEach((w, i) => out.set(le(w), 3 + i * 2))
        break
      }
      case 0x0301: out[2] = req[2]; out[3] = req[3]; p.keys[req[2]][req[3]].forEach((k, i) => out.set(le(k), 4 + i * 2)); break
      case 0x0302: {
        const [, , layer, row] = req
        for (let i = 0; i < 21; i++) p.keys[layer][row][i] = req[4 + i * 2] | (req[5 + i * 2] << 8)
        state.writes.push(['row', layer, row])
        out[2] = layer; out[3] = row
        break
      }
      case 0x0306: out[2] = req[2]; out[3] = req[3]; defaults[req[3]].forEach((k, i) => out.set(le(k), 4 + i * 2)); break
      case 0x0401: {
        const v = p.perf.get(`${req[2]}:${req[3]}`)
        out[2] = req[2]; out[3] = req[3]
        if (!v) break
        out[4] = v.mode
        ;[v.normalPress, v.normalRelease, v.rtFirstTouch, v.rtPress, v.rtRelease, v.pressDead, v.releaseDead].forEach((x, i) => out.set(le(x), 5 + i * 2))
        out[19] = v.axis; out[20] = v.calibrate
        out.set([...le(v.axisV2Id), ...le(v.axisRangeMax), ...le(v.axisCoefficient)], 21)
        break
      }
      case 0x0402: {
        const u = i => req[i] | (req[i + 1] << 8)
        p.perf.set(`${req[2]}:${req[3]}`, { mode: req[4], normalPress: u(5), normalRelease: u(7), rtFirstTouch: u(9), rtPress: u(11),
          rtRelease: u(13), pressDead: u(15), releaseDead: u(17), axis: req[19], calibrate: req[20], axisV2Id: u(21), axisRangeMax: u(23), axisCoefficient: u(25) })
        state.writes.push(['perf', req[2], req[3]])
        break
      }
      case 0x0403:
        out[2] = req[2]; out[3] = req[3]
        if (req[2] === 2) for (let c = 0; c < 21; c++) out.set(le(state.calibrated?.has(`${req[3]}:${c}`) ? 2 : 1), 4 + c * 2)
        else (route.get(req[3]) ?? []).forEach((v, i) => out.set(le(v), 4 + i * 2))
        break
      case 0x0201: state.resets++; out[3] = 0xff; break
      case 0x0202: state.saves.push(req[2]); out[3] = req[2]; break
      case 0x0203:
        if (req[2] === 0) out[3] = profiles
        else if (req[2] === 1) out[3] = state.profile
        else if (req[2] === 3) { out[3] = req[3]; out.set(Buffer.from(state.names[req[3]]), 4) }
        else if (req[2] === 4) state.names[req[3]] = Buffer.from(req.subarray(4).filter(b => b)).toString()
        else { state.profile = req[3]; state.writes.push(['profile', req[3]]); out[3] = req[3] }
        break
      case 0x0205:
        if (req[2] === 0) { out[3] = rates.length; out.set(rates, 4) }
        else if (req[2] === 1) out[3] = state.rate
        else { state.rate = req[3]; out[3] = req[3] }
        break
      case 0x020c: out[3] = 10; break
      // the settings only some boards have (extras): system, sleep, anti-shake, gamepad
      case 0x0204:
        if (!extras) { out[0] = 0xff; break }
        if (req[2] === 0) { out[3] = 2; out.set([0, 1], 4) }
        else if (req[2] === 1) out[3] = state.os
        else state.os = req[3]
        break
      case 0x020d:
        if (!extras) { out[0] = 0xff; break }
        if (req[2] === 1) out.set([state.sleep & 0xff, state.sleep >> 8], 3)
        else state.sleep = req[3] | (req[4] << 8)
        break
      case 0x0210:
        if (!extras) { out[0] = 0xff; break }
        if (req[2] === 1) out[3] = state.shake
        else state.shake = req[3]
        break
      case 0x1001: out[2] = 0x81; out[3] = state.pad; break
      case 0x1002: state.pad = req[2]; break
      case 0x0208: out[3] = decor ? 3 : 2; out.set([0, 20, 6, 21, 1, 5, 1, 12, ...(decor ? [2, 4, 1, 8] : [])], 4); break
      case 0x020a: out[3] = 1; break
      case 0x0207: out[3] = axes.length; axes.forEach((a, i) => out.set(le(a), 4 + i * 2)); break
      case 0x0206:
        state.calibrating = req[2] === 0
        if (state.calibrating) state.calibrated = new Set()
        state.writes.push(['calibration', req[2]])
        break
      case 0x0501: {
        out[2] = req[2]; out[3] = req[3]
        const a = light[req[2]]
        if (!a) { out[1] = 0xff; break }
        if (req[3] === 0) out.set(a.base, 4)
        else if (req[3] === 1) out.set(a.palette.flat(), 4)
        else if (req[3] === 2) out.set(a.corr ?? [255, 255, 255], 4)
        break
      }
      case 0x0506: state.caps = [...req.subarray(2, 5)]; break
      case 0x0503: out[2] = req[2]; out[3] = req[3]; out.set(state.cells.slice(req[3] * 15, req[3] * 15 + 15).flat(), 4); break
      case 0x0504: {
        for (let i = 0; i < 15; i++) state.cells[req[3] * 15 + i] = [...req.subarray(4 + i * 4, 8 + i * 4)]
        state.writes.push(['cells', req[3]])
        out[2] = req[2]; out[3] = req[3]
        break
      }
      case 0x0502: {
        const a = light[req[2]]
        if (req[3] === 2) a.corr = [...req.subarray(4, 7)]
        else if (req[3] === 0) a.base = [...req.subarray(4, 10)]
        else if (req[3] === 1) a.palette = Array.from({ length: 8 }, (_, i) => [...req.subarray(4 + i * 4, 8 + i * 4)])
        state.writes.push(['light', req[2], req[3]])
        out[2] = req[2]; out[3] = req[3]
        break
      }
      case 0x020e: out[3] = 16; out.set(le(960), 4); break
      case 0x0701: out[2] = req[2]; out.set(macros[req[2]].header, 3); break
      case 0x0702: macros[req[2]].header = [...req.subarray(3, 9)]; state.writes.push(['macroHeader', req[2]]); out[2] = req[2]; break
      case 0x0703: out[2] = req[2]; out[3] = req[3]; out.set(macros[req[2]].actions.slice(req[3] * 60, req[3] * 60 + 60), 4); break
      case 0x0704: {
        const m = macros[req[2]]
        for (let i = 0; i < 60; i++) m.actions[req[3] * 60 + i] = req[4 + i]
        state.writes.push(['macroPage', req[2], req[3]])
        out[2] = req[2]; out[3] = req[3]
        break
      }
      case 0x0601: { // read: the stored record, whatever its mode
        out[2] = req[2]; out[3] = req[3]
        const rec = p.hk.get(`${req[2]}:${req[3]}`)
        if (rec) out.set(rec.slice(4), 4)
        break
      }
      case 0x0602: {
        const k = `${req[2]}:${req[3]}`
        if (req[4] === 0) p.hk.delete(k)
        else p.hk.set(k, [...req.subarray(0, 40)])
        state.writes.push(['hk', req[2], req[3], req[4]])
        out[2] = req[2]; out[3] = req[3]; out[4] = req[4]
        break
      }
      default: out[0] = 0xff
    }
    return out
  }
  const transport = {
    sent: [],
    async exchange(req, _t, accept) {
      this.sent.push([...req.subarray(0, 4)])
      const r = reply(req)
      if (accept && !accept(r)) throw new Error('Keyboard did not answer')
      return r
    },
    async close() {},
    // reports the board does not answer (live frames, Caps Lock colour)
    async send(req) { (state.sentNoReply ??= []).push([...req]) }
  }
  return { transport, state, cfg, route, style, macros }
}

test('only listed ids on the 0xFFB0 interface count as Sparklink boards', () => {
  const dev = (vendorId, productId, usagePage = 0xffb0) => ({ vendorId, productId, collections: [{ usagePage, usage: 1 }] })
  assert.equal(isSparklinkDevice(dev(0x1ca6, 0x0529)), true)
  assert.equal(isSparklinkDevice(dev(0x1ca6, 0x0529, 0xff00)), false)
  assert.equal(isSparklinkDevice(dev(0x1038, 0x1612)), false) // SteelSeries: 01 02 is a reset there
  assert.equal(isSparklinkDevice(dev(0x3151, 0x4015)), false) // RongYuan's VID, another protocol
})

test('connect reads the board: name, firmware, its own layout and legends, profiles, rates', async () => {
  const { transport } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.equal(d.info.name, 'MG75 MAX')
  assert.equal(d.info.firmwareVersion, '1.2.3.4')
  assert.equal(d.layout.source, 'board')
  assert.equal(d.layout.keys.length, 15 + 15 + 14 + 14 + 10)
  const space = d.layout.keys.find(k => k.w === 6.25)
  assert.ok(space && space.y === 4)
  assert.equal(d.layout.keys[0].label, 'A')
  assert.equal(d.layout.keys[16].w, 1) // second key of row 1 after a 1.5u key
  assert.equal(d.layout.keys[16].x, 1.5)
  assert.equal(d.capabilities.profiles, 4)
  assert.deepEqual(d.capabilities.pollingRates, [8000, 4000, 1000, 125])
  assert.equal(d.capabilities.travelStepMm, 0.01)
  assert.equal(d.capabilities.travelMm, 3.8)
  assert.equal(d.capabilities.layers, 4)
})

test('boards without magnetic switches are turned away', async () => {
  const { transport } = fakeBoard({ magnetic: false })
  await assert.rejects(SparklinkDriver.connect(transport, usb), /without magnetic switches/)
})

test('keymap: rows of 21 codes, only changed rows written, then saved', async () => {
  const { transport, state, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  const map = await d.getKeymap(0, 0)
  assert.equal(map[0], 0x04)
  map[0] = ui.uiConsumer(0xe9) // volume up
  map[1] = ui.uiMouseButton(4) // back
  map[2] = ui.uiMomentaryLayer(2) // Fn2
  map[3] = 0x10000 // L Ctrl
  await d.setKeymap(0, 0, map)
  assert.deepEqual(state.writes, [['row', 0, 0]])
  assert.deepEqual(state.saves, [0x04])
  assert.deepEqual(cfg[0].keys[0][0].slice(0, 4), [0x20e9, 0x4500, 0xf102, 0xe0])
  assert.deepEqual(await d.getKeymap(0, 0), map)
  // board-specific codes survive unchanged and are named
  cfg[0].keys[0][1][0] = 0xf301
  const again = await d.getKeymap(0, 0)
  assert.equal(d.keycodeLabel(again[15]), 'Color')
  // transparent is its own code here; an empty slot does nothing
  assert.equal(d.transparentKeycode, (0x7f << 24) | 1)
  assert.equal(d.keycodeLabel(d.transparentKeycode), '▽')
  assert.ok(d.extraKeycodes().some(k => k.value === d.transparentKeycode && k.label === '▽ Transparent'))
  await d.setKeymap(0, 0, again)
  assert.equal(state.writes.length, 1)
  // Fn layer and another profile: the board switches profile first
  const fn = await d.getKeymap(2, 1)
  fn[5] = 0x3a
  await d.setKeymap(2, 1, fn)
  assert.deepEqual(state.writes.slice(1), [['profile', 2], ['row', 1, 0]])
  assert.equal(cfg[2].keys[1][0][5], 0x3a)
})

test('actuation: modes, one actuation point, untouched switch fields, save', async () => {
  const { transport, state, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  const act = await d.getActuation(0)
  assert.equal(act.length, 68)
  assert.deepEqual(act[0], {
    actuationMm: 1.5, rapidTrigger: false, splitSensitivity: false, rtPressMm: 0.15, rtReleaseMm: 0.15,
    continuous: false, deadzoneEnabled: false, topDeadzoneMm: 0, bottomDeadzoneMm: 0, releaseMm: 1.2
  })
  act[0] = { ...act[0], rapidTrigger: true, continuous: false, actuationMm: 0.4, splitSensitivity: true, rtPressMm: 0.1, rtReleaseMm: 0.2,
    deadzoneEnabled: true, topDeadzoneMm: 0.1, bottomDeadzoneMm: 0.3 }
  act[1] = { ...act[1], rapidTrigger: true, continuous: true }
  await d.setActuation(0, act)
  assert.deepEqual(state.writes, [['perf', 0, 0], ['perf', 0, 1]])
  assert.deepEqual(state.saves, [0x02])
  const k0 = cfg[0].perf.get('0:0')
  assert.equal(k0.mode, 2) // Rapid Trigger, continuous off
  assert.equal(k0.rtFirstTouch, 400); assert.equal(k0.normalPress, 1500) // the plain point stays
  assert.equal(k0.rtPress, 100); assert.equal(k0.rtRelease, 200)
  assert.equal(k0.pressDead, 100); assert.equal(k0.releaseDead, 300)
  assert.equal(k0.axisV2Id, 0x0102); assert.equal(k0.axisCoefficient, 77)
  // the calibrate byte goes out as 0, as the vendor app sends it, so no key is left flagged
  assert.equal(k0.calibrate, 0)
  assert.equal(cfg[0].perf.get('0:1').mode, 1) // continuous
  const back = await d.getActuation(0)
  assert.deepEqual(back[0], { ...act[0], releaseMm: 1.2 })
  assert.equal(back[1].continuous, true)
  // nothing changed: nothing written
  await d.setActuation(0, back)
  assert.equal(state.writes.length, 2)
})

test('live travel is read a row at a time, in micrometres', async () => {
  const { transport, route } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  route.set(0, [0, 1250, 3800])
  const t = await d.readTravel()
  assert.equal(t.length, 68)
  assert.equal(t[1].raw, 1250)
  assert.ok(Math.abs(t[2].travelMm - 3.8) < 1e-9)
})

test('report rate and factory reset', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.deepEqual(await d.getOptions(), { pollingRateHz: 1000 })
  await d.setOptions({ pollingRateHz: 8000 })
  assert.equal(state.rate, 0)
  // the rate it already has: nothing written (the board would re-enumerate)
  const rateWrites = transport.sent.filter(r => r[0] === 0x02 && r[1] === 0x05 && r[2] === 2).length
  await d.setOptions({ pollingRateHz: 8000 })
  assert.equal(transport.sent.filter(r => r[0] === 0x02 && r[1] === 0x05 && r[2] === 2).length, rateWrites)
  await assert.rejects(d.setOptions({ pollingRateHz: 2000 }), /not offered/)
  // the board leaves USB to apply a rate, before or instead of answering:
  // not an error (the workspace waits for it to come back)
  const inner = transport.exchange.bind(transport)
  transport.exchange = async (req, t, accept) => {
    if (req[0] === 0x02 && req[1] === 0x05 && req[2] === 2) throw new Error('Keyboard did not answer')
    return inner(req, t, accept)
  }
  await d.setOptions({ pollingRateHz: 125 })
  transport.exchange = async () => { throw new Error('something else') }
  await assert.rejects(d.setOptions({ pollingRateHz: 125 }), /something else/)
  transport.exchange = inner
  await d.factoryReset()
  assert.equal(state.resets, 1)
})

test('a board that reports no key positions gets a grid of its keys', () => {
  const styles = Array.from({ length: 8 }, () => Array.from({ length: 21 }, () => ({ row: 0, col: 0, ratio: 0 })))
  const base = Array.from({ length: 8 }, (_, r) => Array.from({ length: 21 }, (_, c) => (r < 2 && c < 3 ? 4 + c : 0)))
  const { layout, positions } = layoutFrom(styles, base)
  assert.equal(layout.source, 'grid')
  assert.equal(positions.length, 6)
  assert.deepEqual(positions[3], { row: 1, col: 0 })
})

test('replies are matched on group and sub-command; stray reports are skipped', async () => {
  const listeners = new Set()
  const device = {
    opened: true,
    addEventListener: (_t, l) => listeners.add(l),
    removeEventListener: (_t, l) => listeners.delete(l),
    async close() {},
    async sendReport(_id, data) {
      const req = new Uint8Array(data)
      const emit = bytes => setTimeout(() => listeners.forEach(l => l({ reportId: 0, data: new DataView(Uint8Array.from(bytes).buffer) })), 0)
      emit([0x05, 0x01, 9, 9]) // something else the board pushes
      emit([req[0], req[1], 0x2a])
    }
  }
  const t = new InputReportTransport(device, 0)
  const r = await t.exchange(Uint8Array.from([0x02, 0x0c, 0]), 500, x => x[0] === 0x02 && x[1] === 0x0c)
  assert.equal(r[2], 0x2a)
})

test('advanced keys: SOCD pairs, tap-hold, toggle; vendor-only kinds left alone', async () => {
  const { transport, state, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.deepEqual(d.capabilities.advancedKeys, ['nullBind', 'dynamicKeystroke', 'tapHold', 'toggle', 'macro'])
  // a multi-point trigger someone set in the vendor app on key (1,5)
  cfg[0].hk.set('1:5', [6, 2, 1, 5, 2, 0x14, 0, 0x1a, 0, 0x08, 0, 0xe8, 3, 0xd0, 7, 0xb8, 0x0b])
  assert.deepEqual(await d.getAdvancedKeys(0), [])
  // A = row 2 col 1, D = row 2 col 3 in the fake's layout (key indices 31 and 33)
  const keys = [
    { kind: 'nullBind', layer: 0, key: 31, secondaryKey: 33, behavior: 'primary', bottomOutMm: 0 },
    { kind: 'tapHold', layer: 0, key: 30, tap: 0x29, hold: 0x10000, tappingTermMs: 220, holdOnOtherKeyPress: false },
    { kind: 'toggle', layer: 0, key: 2, keycode: 0x1e, tappingTermMs: 300 }
  ]
  await d.setAdvancedKeys(0, keys)
  const rec = (r, c) => cfg[0].hk.get(`${r}:${c}`)
  // SOCD: both keys, each naming the other, own keycode first, mirrored rule
  const a = rec(2, 1), b = rec(2, 3)
  assert.equal(a[4], 6); assert.deepEqual([a[5], a[6]], [2, 3]); assert.equal(a[13], 1)
  assert.equal(b[4], 6); assert.deepEqual([b[5], b[6]], [2, 1]); assert.equal(b[13], 2)
  assert.equal(a[7] | (a[8] << 8), cfg[0].keys[0][2][1])
  // MT: tap first, hold second, time in ms
  const mt = rec(2, 0)
  assert.equal(mt[4], 3)
  assert.deepEqual([mt[5] | (mt[6] << 8), mt[7] | (mt[8] << 8), mt[9] | (mt[10] << 8)], [0x29, 0xe0, 220])
  const tgl = rec(0, 2)
  assert.deepEqual([tgl[4], tgl[5] | (tgl[6] << 8), tgl[7] | (tgl[8] << 8)], [4, 0x1e, 300])
  // remapping A on the base layer: the SOCD pair takes the new keycode (both records)
  const map = await d.getKeymap(0, 0)
  map[31] = 0x0d // J
  await d.setKeymap(0, 0, map)
  const a2 = rec(2, 1), b2 = rec(2, 3)
  assert.equal(a2[7] | (a2[8] << 8), cfg[0].keys[0][2][1])
  assert.equal(b2[9] | (b2[10] << 8), cfg[0].keys[0][2][1])
  assert.equal(a2[13], 1); assert.equal(b2[13], 2) // rule kept
  // remapping a key outside any pair rewrites no pair
  const hkWrites = state.writes.filter(w => w[0] === 'hk').length
  map[5] = 0x0e
  await d.setKeymap(0, 0, map)
  assert.equal(state.writes.filter(w => w[0] === 'hk').length, hkWrites)
  assert.ok(state.saves.includes(0x05))
  assert.ok(cfg[0].hk.has('1:5')) // the vendor's MPT survives
  // read back exactly what was written
  const back = await d.getAdvancedKeys(0)
  const byKind = k => back.find(x => x.kind === k)
  assert.deepEqual(byKind('nullBind'), keys[0])
  assert.deepEqual(byKind('tapHold'), keys[1])
  assert.deepEqual(byKind('toggle'), keys[2])
  // unchanged: nothing written; removing: cleared, the MPT still there
  const before = state.writes.length
  await d.setAdvancedKeys(0, back)
  assert.equal(state.writes.length, before)
  await d.setAdvancedKeys(0, [])
  assert.equal(cfg[0].hk.size, 1)
  assert.ok(cfg[0].hk.has('1:5'))
  await assert.rejects(d.setAdvancedKeys(0, [{ ...keys[0], behavior: 'distance' }]), /deeper press/)
  await assert.rejects(d.setAdvancedKeys(0, [{ ...keys[2], layer: 1 }]), /base layer/)
})

test('macros: 16 shared slots, played by M0..M15 keycodes on any layer', async () => {
  const { transport, state, cfg, macros } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  // slot 0 holds another profile's macro: not ours to overwrite
  macros[0].header = [1, 2, 0, 1, 0, 0]
  const steps = [
    { keycode: 0x10000, action: 'press', delayMs: 15 },
    { keycode: 0x06, action: 'tap', delayMs: 40 },
    { keycode: 0x10000, action: 'release', delayMs: 0 }
  ]
  const keys = [
    { kind: 'macro', layer: 0, key: 5, steps, mode: 'repeat', repeat: 3 },
    { kind: 'macro', layer: 1, key: 6, steps, mode: 'hold', repeat: 1 },
    { kind: 'tapHold', layer: 0, key: 30, tap: 0x29, hold: 0x10000, tappingTermMs: 200, holdOnOtherKeyPress: false }
  ]
  await d.setAdvancedKeys(0, keys)
  // the repeat-3 macro took slot 1 (slot 0 is protected), the held one slot 2
  assert.equal(cfg[0].keys[0][0][5], 0xf501)
  assert.equal(cfg[0].keys[1][0][6], 0xf502)
  assert.deepEqual(macros[1].header, [1, 4, 0, 3, 0, 0]) // valid, 4 actions, repeat 3, mode 0
  assert.deepEqual(macros[2].header, [1, 4, 0, 1, 0, 4]) // hold
  // action 2 is C pressed with no delay; bit 31 set, keycode 0x06
  const a = macros[1].actions
  assert.deepEqual(a.slice(4, 8), [0x06, 0x00, 0x00, 0x80])
  assert.deepEqual(a.slice(8, 12), [0x06, 0x00, 40, 0x00])
  assert.ok(state.saves.includes(0x06))
  assert.equal(macros[0].header[0], 1)

  const back = await d.getAdvancedKeys(0)
  const m = back.filter(k => k.kind === 'macro')
  assert.equal(m.length, 2)
  assert.equal(m[0].mode, 'repeat'); assert.equal(m[0].repeat, 3)
  assert.deepEqual(m[0].steps.map(s => s.action), ['press', 'press', 'release', 'release'])
  assert.equal(m[1].layer, 1); assert.equal(m[1].mode, 'hold')
  assert.ok(back.some(k => k.kind === 'tapHold'))
  // unchanged: nothing written
  const before = state.writes.length
  await d.setAdvancedKeys(0, back)
  assert.equal(state.writes.length, before)
  // removing the macros: base key back to its default, Fn key falls through
  await d.setAdvancedKeys(0, back.filter(k => k.kind !== 'macro'))
  assert.equal(cfg[0].keys[0][0][5], 0x09)
  assert.equal(cfg[0].keys[1][0][6], 0x0001)
  await assert.rejects(
    d.setAdvancedKeys(0, [{ ...keys[0], steps: Array(61).fill(steps[0]) }]),
    /at most 60/
  )
})

test('DKS: trps bits per keycode, first and bottom-out points in micrometres', async () => {
  const { transport, state, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  const { trpsToActions, actionsToTrps } = await bundle('src/drivers/sparklink/driver.ts')
  // event bits tap, segment bits hold; the vendor's 31 is held to the top of the release
  assert.deepEqual(trpsToActions(0x01), ['tap', 'hold', 'hold', 'hold'])
  assert.deepEqual(trpsToActions(31), ['press', 'hold', 'release', 'hold'])
  assert.deepEqual(trpsToActions(255), ['press', 'hold', 'hold', 'release'])
  assert.deepEqual(trpsToActions(0x02 | 0x40), ['press', 'release', 'press', 'release'])
  assert.deepEqual(trpsToActions(0x04 | 0x80), ['hold', 'tap', 'hold', 'tap'])
  assert.equal(actionsToTrps(['press', 'hold', 'release', 'hold']), 0x02 | 0x18)
  assert.equal(actionsToTrps(['press', 'hold', 'hold', 'hold']), 0x02 | 0x18 | 0x40)
  assert.equal(actionsToTrps(['hold', 'tap', 'hold', 'tap']), 0x04 | 0x80)
  for (const t of [0x01, 0x1a, 0x5a, 0x84, 0x42]) assert.equal(actionsToTrps(trpsToActions(t)), t)

  const dks = {
    kind: 'dynamicKeystroke', layer: 0, key: 16, // row 1 col 1
    keycodes: [0x04, 0x05, 0, 0],
    actions: [['press', 'hold', 'release', 'hold'], ['hold', 'tap', 'hold', 'tap'], ['hold', 'hold', 'hold', 'hold'], ['hold', 'hold', 'hold', 'hold']],
    bottomOutMm: 3.2,
    pressMm: 0.8
  }
  await d.setAdvancedKeys(0, [dks])
  const rec = cfg[0].hk.get('1:1')
  assert.equal(rec[4], 1)
  assert.deepEqual([rec[5] | (rec[6] << 8), rec[7] | (rec[8] << 8), rec[9], rec[11]], [0x04, 0x05, 0, 0])
  assert.deepEqual(rec.slice(13, 17), [0x1a, 0x84, 0, 0])
  assert.deepEqual([rec[17] | (rec[18] << 8), rec[19] | (rec[20] << 8)], [800, 3200])
  assert.ok(state.saves.includes(0x05))
  const back = await d.getAdvancedKeys(0)
  assert.deepEqual(back, [dks])
  const before = state.writes.length
  await d.setAdvancedKeys(0, back)
  assert.equal(state.writes.length, before)
  await assert.rejects(d.setAdvancedKeys(0, [{ ...dks, pressMm: 3.5 }]), /first point/)
})

test('lighting: effect, 0-100 brightness and speed, palette colour, on/off, edge strip', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.equal(d.capabilities.rgb, true)
  const info = d.lightingInfo()
  assert.equal(info.backlight.brightnessMax, 100)
  assert.ok(info.side)
  assert.equal(info.backlight.effects.find(e => e.mode === 0).label, 'Static')
  const s = await d.getLighting()
  // slot 2 of the palette (B=20, G=0, R=255) is the colour
  assert.deepEqual(s.backlight, { mode: 4, speed: 50, brightness: 80, option: 0, rainbow: false, color: 0xff0014 })
  assert.equal(s.backlightOff, false)
  assert.deepEqual(s.side, { mode: 1, speed: 20, brightness: 40, option: 1, rainbow: true, color: 0x00ff00 })

  // a new colour goes into the selected slot; the rest of the palette is untouched
  await d.setBacklight({ ...s.backlight, color: 0x123456, brightness: 100, mode: 10, option: 1 })
  assert.deepEqual(state.light[0].palette[2], [0x56, 0x34, 0x12, 255])
  assert.deepEqual(state.light[0].palette[3], [30, 0, 255, 255])
  assert.deepEqual(state.light[0].base, [3, 10, 100, 50, 1, 2])
  assert.ok(state.saves.includes(0x03))
  // rainbow: slot 0, palette not written
  const writes = state.writes.length
  await d.setBacklight({ ...s.backlight, rainbow: true })
  assert.equal(state.light[0].base[5], 0)
  assert.deepEqual(state.writes.slice(writes), [['light', 0, 0]])
  // picking a colour from rainbow uses slot 1
  await d.setBacklight({ ...s.backlight, rainbow: false, color: 0xff0000 })
  assert.equal(state.light[0].base[5], 1)
  assert.deepEqual(state.light[0].palette[1], [0, 0, 255, 255])

  // off and back on: both LED rows (3) on the keys, plain on (1) for the strip
  await d.setLightsOff({ backlightOff: true, sideOff: true })
  assert.equal(state.light[0].base[0], 0)
  assert.equal(state.light[1].base[0], 0)
  assert.equal((await d.getLighting()).backlightOff, true)
  await d.setLightsOff({ backlightOff: false, sideOff: false })
  assert.equal(state.light[0].base[0], 3)
  assert.equal(state.light[1].base[0], 1)
  // the effect was kept
  assert.equal(state.light[0].base[1], 4)
  // only the upper row lit (2): off and back on brings the upper row back, not both
  state.light[0].base[0] = 2
  await d.setLightsOff({ backlightOff: true })
  await d.setLightsOff({ backlightOff: false })
  assert.equal(state.light[0].base[0], 2)
  await d.setSideLight({ ...s.side, speed: 90 })
  assert.equal(state.light[1].base[3], 90)
})

test('per-key colours: LED cells row * 21 + col, painted flag, overlay or per-key effect', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.deepEqual(d.lightingInfo().perKey, { mode: 16, readable: true, overlay: true })
  // a cell painted in the vendor app: key (1,2) is layout key 17, cell 23
  state.cells[23] = [0x30, 0x20, 0x10, 0xff]
  const colors = await d.getPerKeyColors()
  assert.equal(colors.length, d.layout.keys.length)
  assert.equal(colors[17], 0x102030)
  assert.equal(colors.filter(c => c !== null).length, 1)

  // paint key 0 (cell 0) and key 16 (row 1 col 1 = cell 22); unpaint key 17
  const next = colors.slice()
  next[0] = 0xff8000
  next[16] = 0x0000ff
  next[17] = null
  const base = state.light[0].base[1]
  await d.setPerKeyColors(next, false)
  assert.deepEqual(state.cells[0], [0x00, 0x80, 0xff, 0xff])
  assert.deepEqual(state.cells[22], [0xff, 0, 0, 0xff])
  // unpainted: mark cleared, colour bytes kept
  assert.deepEqual(state.cells[23], [0x30, 0x20, 0x10, 0])
  // only the chunks that changed: 0 (cells 0..14) and 1 (15..29)
  assert.deepEqual(state.writes.filter(w => w[0] === 'cells'), [['cells', 0], ['cells', 1]])
  assert.equal(state.light[0].base[1], base) // effect untouched
  assert.ok(state.saves.includes(0x03))
  // read back; then switch to the per-key effect without rewriting cells
  assert.deepEqual(await d.getPerKeyColors(), next)
  const writes = state.writes.length
  await d.setPerKeyColors(next, true)
  assert.deepEqual(state.writes.slice(writes), [['light', 0, 0]])
  assert.equal(state.light[0].base[1], 16)
})

test('the Sparklink demo board: a 75 % layout that reads and writes like a board', async () => {
  const { demoSparklink } = await bundle('src/drivers/demo/sparklink.ts')
  const d = await demoSparklink()
  assert.equal(d.info.name, 'Demo board')
  assert.equal(d.layout.keys.length, 84)
  // six rows, 16 units wide, Fn on the bottom row
  assert.equal(Math.max(...d.layout.keys.map(k => k.x + k.w)), 16)
  assert.equal(new Set(d.layout.keys.map(k => k.y)).size, 6)
  assert.ok(d.layout.keys.some(k => k.label === 'F12'))
  const keys = await d.getKeymap(0, 0)
  keys[1] = ui.uiHid(0x04)
  await d.setKeymap(0, 0, keys)
  assert.equal((await d.getKeymap(0, 0))[1], ui.uiHid(0x04))
  assert.ok(d.lightingInfo().perKey)
  await d.close()
})

test('calibration: start, every key\'s progress by row and column, finish and save', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.equal(d.capabilities.calibration, true)
  await d.startCalibration()
  assert.equal(state.calibrating, true)
  let p = await d.calibrationProgress()
  assert.equal(p.length, d.layout.keys.length)
  assert.equal(p.filter(Boolean).length, 0)
  // the board learns key (1,2) = layout key 17 and key (0,0)
  state.calibrated.add('1:2'); state.calibrated.add('0:0')
  p = await d.calibrationProgress()
  assert.deepEqual(p.flatMap((ok, i) => (ok ? [i] : [])), [0, 17])
  await d.finishCalibration()
  assert.deepEqual(state.writes.filter(w => w[0] === 'calibration'), [['calibration', 0], ['calibration', 1]])
  assert.equal(state.saves.at(-1), 0x01)
})

test('axis replies are matched on kind and row too (the board streams the others)', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  // a stream frame for another row and kind arrives before the answer
  const inner = transport.exchange.bind(transport)
  transport.exchange = async (req, t, accept) => {
    if (req[0] === 4 && req[1] === 3) {
      const stray = new Uint8Array(64); stray.set([4, 3, 1, (req[3] + 1) % 5])
      assert.equal(accept(stray), false)
      const other = new Uint8Array(64); other.set([4, 3, 0, req[3]])
      assert.equal(accept(other), false)
    }
    return inner(req, t, accept)
  }
  state.calibrated = new Set(['2:3'])
  const p = await d.calibrationProgress()
  assert.equal(p.filter(Boolean).length, 1)
})

test('switch selector: Sparklink catalog ids, three fields per key, only on boards without their own list', async () => {
  const plain = fakeBoard({ axes: [0x0101, 0x0102] })
  const d1 = await SparklinkDriver.connect(plain.transport, usb)
  assert.deepEqual(d1.switchCatalog(), [])
  const { transport, state, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  const cat = d.switchCatalog()
  assert.ok(cat.length > 80)
  const jade = cat.find(c => c.name === 'Magnetic Jade')
  assert.equal(jade.id, 'axis-4112'); assert.equal(jade.travelMm, 3.43); assert.equal(jade.brand, 'Gateron')
  assert.ok(cat.some(c => c.id === 'unset'))
  // the fake's keys carry an id that is not in the catalog
  const setup = await d.getSwitchSetup()
  assert.ok(setup.keySwitch.every(id => id === 'unset'))
  const next = { ...setup, keySwitch: setup.keySwitch.map((id, i) => (i < 2 ? 'axis-4112' : id)) }
  await d.setSwitchSetup(next)
  const k = cfg[0].perf.get('0:1')
  assert.deepEqual([k.axisV2Id, k.axisRangeMax, k.axisCoefficient], [4112, 3430, 22800])
  assert.equal(cfg[0].perf.get('0:2').axisV2Id, 0x0102) // untouched
  assert.deepEqual(state.writes.filter(w => w[0] === 'perf'), [['perf', 0, 0], ['perf', 0, 1]])
  assert.equal(state.saves.at(-1), 0x02)
  assert.deepEqual((await d.getSwitchSetup()).keySwitch.slice(0, 3), ['axis-4112', 'axis-4112', 'unset'])
  await assert.rejects(d.setSwitchSetup({ ...next, keySwitch: next.keySwitch.map(() => 'axis-1') }), /not in the catalog/)
})

test('a shorter switch pulls the key\'s depths back within its travel', async () => {
  const { transport, cfg } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.equal(d.capabilities.switchTravelClamp, true)
  const k = cfg[0].perf.get('0:0')
  Object.assign(k, { normalPress: 3900, normalRelease: 3800, rtFirstTouch: 3700, rtPress: 3600, rtRelease: 300, pressDead: 200, releaseDead: 3500 })
  const setup = await d.getSwitchSetup()
  // Magnetic Jade: 3.43 mm
  await d.setSwitchSetup({ ...setup, keySwitch: setup.keySwitch.map((id, i) => (i === 0 ? 'axis-4112' : id)) })
  const after = cfg[0].perf.get('0:0')
  assert.deepEqual(
    [after.normalPress, after.normalRelease, after.rtFirstTouch, after.rtPress, after.rtRelease, after.pressDead, after.releaseDead],
    [3430, 3430, 3430, 3430, 300, 200, 3130]
  )
})

test('per-key colours: a wide key also lights the unowned LEDs to its right', async () => {
  // the space bar (row 4, col 3, 6.25u) with the next key at col 8
  const { transport, state } = fakeBoard({ spaceGap: 4 })
  const d = await SparklinkDriver.connect(transport, usb)
  const space = d.layout.keys.findIndex(k => k.w > 6)
  const colors = new Array(d.layout.keys.length).fill(null)
  colors[space] = 0x00ff00
  await d.setPerKeyColors(colors, false)
  const lit = state.cells.flatMap((c, i) => (c[3] === 0xff ? [i] : []))
  assert.deepEqual(lit, [87, 88, 89, 90, 91]) // 4 * 21 + 3 .. 7
  assert.equal((await d.getPerKeyColors())[space], 0x00ff00)
})

test('system layout, sleep, anti-shake and gamepad mode, only where the board has them', async () => {
  const plain = await SparklinkDriver.connect(fakeBoard().transport, usb)
  assert.deepEqual(await plain.getOptions(), { pollingRateHz: 1000 })
  const { transport, state } = fakeBoard({ extras: true })
  const d = await SparklinkDriver.connect(transport, usb)
  assert.deepEqual(await d.getOptions(), {
    pollingRateHz: 1000,
    osLayout: 'windows',
    sleepMinutes: 10,
    antiShake: false,
    gamepadModes: ['xbox'],
    gamepadMode: 'off'
  })
  await d.setOptions({ osLayout: 'mac', sleepMinutes: 300, antiShake: true, gamepadMode: 'xbox' })
  assert.deepEqual([state.os, state.sleep, state.shake, state.pad], [1, 300, 1, 1])
  await assert.rejects(d.setOptions({ sleepMinutes: -1 }), /0 or more/)
  // Xbox to generic goes through Keyboard (the SDK's order); the same mode again writes nothing
  await assert.rejects(d.setOptions({ gamepadMode: 'generic' }), /Keyboard first/)
  const writes = transport.sent.filter(r => r[0] === 0x10 && r[1] === 0x02).length
  await d.setOptions({ gamepadMode: 'xbox' })
  assert.equal(transport.sent.filter(r => r[0] === 0x10 && r[1] === 0x02).length, writes)
  await d.setOptions({ gamepadMode: 'off' })
  assert.equal(state.pad, 0)
})

test('profile names: read, written, cut to 32 bytes on a character', async () => {
  const { transport, state } = fakeBoard()
  const d = await SparklinkDriver.connect(transport, usb)
  assert.deepEqual(await d.getProfileNames(), ['Game', '', '', ''])
  await d.setProfileName(1, '  Work  ')
  assert.equal(state.names[1], 'Work')
  await d.setProfileName(2, 'é'.repeat(20))
  assert.equal(state.names[2], 'é'.repeat(16))
  await assert.rejects(d.setProfileName(9, 'x'), /out of range/)
})

test('more light zones, colour correction, Caps Lock colour and live frames', async () => {
  const { transport, state } = fakeBoard({ decor: true })
  const d = await SparklinkDriver.connect(transport, usb)
  const info = d.lightingInfo()
  assert.deepEqual(info.zones.map(z => [z.area, z.label]), [[2, 'Decoration light 2']])
  assert.deepEqual(info.live.zones, [{ area: 1, leds: 12 }, { area: 2, leds: 8 }])
  const lit = await d.getLighting()
  assert.equal(lit.zones[2].mode, 2)
  assert.equal(lit.zonesOff[2], false)
  await d.setZoneLight(2, { ...lit.zones[2], mode: 5 })
  assert.equal(state.light[2].base[1], 5)
  await d.setZoneOff(2, true)
  assert.equal(state.light[2].base[0], 0)
  await assert.rejects(d.setZoneLight(1, lit.zones[2]), /no such light/)
  // colour correction, per area
  assert.deepEqual(await d.getColorCorrection(0), { r: 255, g: 255, b: 255 })
  await d.setColorCorrection(0, { r: 250, g: 300, b: -4 })
  assert.deepEqual(state.light[0].corr, [250, 255, 0])
  // Caps Lock: B G R, answered (the SDK waits for it)
  await d.setCapsLockColor(0x123456)
  assert.deepEqual(state.caps, [0x56, 0x34, 0x12])
  // each light offers as many effects as the board says: the keys' named, the others numbered
  assert.equal(info.backlight.effects.length, 20)
  assert.deepEqual(info.side.effects.map(e => e.label), ['Effect 1', 'Effect 2', 'Effect 3', 'Effect 4', 'Effect 5'])
  assert.equal(info.zones[0].zone.effects.length, 4)
  // a live frame: every key cell in 9 chunks, then the zones; nothing stored
  state.sentNoReply = []
  const keys = d.layout.keys.map((_, i) => (i === 0 ? 0xff0000 : null))
  await d.sendLiveFrame(keys, { 2: [0x00ff00] })
  const frames = state.sentNoReply
  assert.equal(frames.filter(f => f[0] === 0x05 && f[1] === 0x05 && f[2] === 0).length, 9)
  assert.deepEqual(frames.find(f => f[2] === 0 && f[3] === 0).slice(4, 8), [0, 0, 0xff, 0xff])
  assert.deepEqual(frames.find(f => f[2] === 2).slice(4, 8), [0, 0xff, 0, 0xff])
  assert.ok(!state.writes.some(w => w[0] === 'cells'))
})
