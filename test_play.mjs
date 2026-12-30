// Node 22.12+    node --test test_play.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { ball, call, chasePosition, CONTACT, plan, project, RELEASE, ropeX, running, STUMPS } from './static/play.js'
import { camera } from './static/stadium.js'
import { feedRow, scorecard } from './static/stats.js'

function delivery(kind, seq = 12) {
  const wicket = ['lbw', 'bowled', 'caught', 'wicket'].includes(kind)
  const extraType = typeof kind === 'string' && !wicket ? kind : null
  const batterRuns = typeof kind === 'number' ? kind : 0
  return { seq, batterRuns, wicket, extraType, totalRuns: batterRuns + Number(!!extraType),
    dismissal: wicket && kind !== 'wicket' ? kind : null, fielder: kind === 'caught' ? 'N Bose' : null,
    over: 1, delivery: 1, pair: [], batter: 'I Khan', bowler: 'A Sen', legal: true, innings: 1 }
}

test('one crease-to-crease crossing per run, then the ball comes back to the keeper', () => {
  for (const n of [1, 2, 3]) {
    const p = plan(delivery(n))
    assert.equal(p.runs, n)
    for (let i = 0; i <= n; i++) {
      const time = p.finish - (n - i) * p.crossing
      const runner = running(p, time)
      assert.equal(runner.done, i)
      assert.ok(Math.abs(runner.u - i % 2) < 1e-6)
      if (i < n) assert.ok(Math.abs(running(p, time + p.crossing / 2).u - 0.5) < 1e-6)
    }
    assert.equal(call(p, p.finish), n === 1 ? '1 RUN' : n + ' RUNS')
    const [x, z] = ball(p, p.returned)
    assert.ok(Math.hypot(x, z + 11.9) < 1e-6)
    assert.ok(p.returned > p.finish && p.returned < p.end)
    const grab = CONTACT + p.pickup
    assert.ok(Math.hypot(...ball(p, grab).slice(0, 2).map((v, i) => v - chasePosition(p, grab)[i])) < 0.01)
  }
})

test('a four rolls across the rope and a six clears it on the full', () => {
  for (let seq = 1; seq <= 40; seq++) {
    for (const n of [4, 6]) {
      const p = plan(delivery(n, seq))
      assert.equal(p.runs, 0)
      const [x, z, h] = ball(p, p.result)
      assert.ok(Math.abs(Math.abs(x) - ropeX(z)) < 1e-6)
      assert.ok(n === 4 ? h < 0.05 : h > 5)
      assert.ok(Math.abs(ball(p, p.result + 0.14)[0]) > Math.abs(x))
      assert.equal(call(p, p.result - 0.1), '')
      assert.equal(call(p, p.result), n === 6 ? 'SIX' : 'FOUR')
      if (n === 6) {
        for (let t = CONTACT; t < p.result; t += 0.02) assert.ok(ball(p, t)[2] > 0.5)
      }
    }
  }
})

test('pad deflection and appeal, broken stumps, held catch, and older wickets differ', () => {
  const lbw = plan(delivery('lbw')), bowled = plan(delivery('bowled')), caught = plan(delivery('caught'))
  assert.equal(call(lbw, CONTACT + 0.4), 'APPEAL')
  assert.equal(call(lbw, lbw.result), 'OUT · LBW')
  assert.ok(ball(lbw, CONTACT + 0.4)[1] > ball(lbw, CONTACT)[1])
  assert.equal(ball(bowled, CONTACT + 0.06)[1], STUMPS)
  assert.equal(call(bowled, bowled.result), 'BOWLED')
  const landing = CONTACT + caught.flight
  assert.ok(ball(caught, landing)[2] > 2)
  assert.deepEqual(chasePosition(caught, landing).slice(0, 2), ball(caught, landing).slice(0, 2))
  assert.equal(call(caught, caught.result), 'CAUGHT')
  assert.equal(call(plan(delivery('wicket')), 3), 'WICKET')
  for (const [kind, label] of [['lbw', 'LBW'], ['bowled', 'Bowled'], ['caught', 'Caught by N Bose']]) {
    const row = delivery(kind)
    assert.match(feedRow(row), new RegExp(label))
    assert.match(scorecard([row]), new RegExp(label))
  }
})

test('extras do not all trigger a run or a dismissal', () => {
  for (const kind of [0, 'wide', 'no-ball', 'bye', 'leg-bye']) {
    const p = plan(delivery(kind))
    assert.equal(p.runs, Number(kind === 'bye' || kind === 'leg-bye'))
    assert.ok(call(p, p.result))
    assert.ok(!p.r.wicket)
  }
})

test('ball stays visible below the scoreboard on desktop and cropped phone screens', () => {
  for (const kind of [0, 1, 2, 3, 4, 6, 'caught', 'lbw', 'bowled', 'bye', 'leg-bye', 'wide', 'no-ball']) {
    for (let seq = 1; seq <= 16; seq++) {
      const p = plan(delivery(kind, seq))
      for (let t = RELEASE; t < p.end - 0.74; t += 0.04) {
        const pos = ball(p, t)
        if (!pos) continue
        const [u, v] = project(...pos)
        for (const width of [620, 830, 1250, 1860]) {
          const { x, y, zoom } = camera(p, t, width)
          const h = 517 + (v - y) * zoom
          const d = Math.abs((u - x) * zoom)
          assert.ok(h >= 401 && h < 650 && d < width / 2 - 5, JSON.stringify({ kind, seq, t, width, d, h }))
        }
      }
    }
  }
})
