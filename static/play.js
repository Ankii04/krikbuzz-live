// Metres from the middle of the pitch. The keeper is at negative z.
// A recorded delivery always produces the same play, including on replay.
export const clamp = (x) => Math.max(0, Math.min(x, 1))
export const mix = (a, b, f) => a + (b - a) * f
export const smooth = (f) => clamp(f) ** 2 * (3 - 2 * clamp(f))
export const RELEASE = 0.8, CONTACT = 1.36, STRIKE = -8.55, STUMPS = -10.06
const START_RUN = CONTACT + 0.18
const pi = Math.PI

export function project(x, z, h = 0) {
  const k = 1 / (1 - z * 0.0065)
  return [931 + x * 14.1 * k, 515 + (z * 4.04) / (1 - z * 0.011) - h * 15.8 * k, k]
}

// Fit the far and near halves of the white rope in the stadium artwork.
export function ropeX(z) {
  const [, y, k] = project(0, z)
  const dy = (y - 560) / (y < 560 ? 138 : 210)
  return (920 * Math.sqrt(Math.max(0, 1 - dy * dy)) + 11) / (14.1 * k)
}

export const field = [
  [-12, -12], [13, -13], [22, -5], [-32, -2], [34, 3],
  [-17, 9], [12, 14], [29, 22], [-25, 24],
]

export function plan(r) {
  const seed = (Math.imul(r.seq, 2654435761) >>> 0)
  const side = (seed >>> 17) & 1 ? 1 : -1
  const kind = r.wicket ? (r.dismissal || 'wicket') :
    r.extraType || ['dot', 'single', 'double', 'triple', 'four', '', 'six'][r.batterRuns]
  const runs = ['bye', 'leg-bye'].includes(kind) ? 1 :
    ['single', 'double', 'triple'].includes(kind) ? r.batterRuns : 0
  const crossing = [0, 1.34, 1.25, 1.19][runs]
  const finish = START_RUN + crossing * runs
  const boundary = kind === 'four' || kind === 'six'
  const caught = kind === 'caught'
  const six = kind === 'six'
  const pad = kind === 'lbw' || kind === 'leg-bye'
  const variant = (seed >>> 9) % 5
  let z = [-8, 1, 8, -4, 13][variant]
  let x = [0, 15, 30, 46][runs] + variant * 0.85
  if (boundary) {
    z = (six ? [-16, -11, -18, -13, -8] : [-9, -1, -15, -5, -12])[variant]
    x = ropeX(z)
  } else if (caught) {
    x = 18 + variant * 3
  } else if (kind === 'bye') {
    z = -21
    x = 9
  } else if (kind === 'leg-bye') {
    x = 12
    z = -3
  }
  x *= side
  const chase = boundary || caught || runs > 0
  let fielder = -1, gap = Infinity
  const pickup = [0, 0.86, 1.96, 2.94][runs]
  // Set the chasing player before the run-up. No teleport to the ball.
  const reach = boundary ? 13 : caught ? 6.2 : pickup * 5.8
  if (chase) field.forEach(([a, b], index) => {
    const dist = Math.hypot(a - x, b - z)
    if (dist < gap) { gap = dist; fielder = index }
  })
  const from = chase ? field[fielder].map((v, i) =>
    mix(i ? z : x, v, Math.min(1, reach / Math.max(0.01, gap)))) : []
  const flight = six ? 2.03 : kind === 'four' ? 1.59 : caught ? 1.42 : pickup
  const decision = kind === 'lbw' ? 1.06 : kind === 'bowled' ? 0.09 :
    caught ? flight + 0.08 : boundary ? flight : kind === 'wicket' ? 0.6 : 0.39
  const result = runs ? finish : CONTACT + decision
  const end = r.intervalMs ? r.intervalMs / 1000 : result + 1.42
  return { r, kind, side, variant, runs, crossing, finish, boundary, caught, pad, x, z,
    fielder, from, flight, pickup, result, end, releaseThrow: CONTACT + pickup + 0.27,
    returned: finish + 0.31 }
}

export function running(p, t) {
  if (!p.runs || t <= START_RUN) return { u: 0, done: 0, stride: 0, turn: 0, forward: 1 }
  const progress = Math.min(p.runs, (t - START_RUN) / p.crossing)
  const done = Math.min(p.runs, Math.floor(progress + 1e-8))
  const leg = Math.min(p.runs - 1, done)
  const f = clamp(progress - leg)
  const forward = leg % 2 ? -1 : 1
  const u = mix(f, smooth(f), 0.45)
  const turn = smooth((f - 0.79) / 0.2) * (1 - smooth((t - p.finish) / 0.22))
  return { u: forward === 1 ? u : 1 - u, done, turn, forward,
    stride: done === p.runs ? 0 : Math.sin(progress * 10 * pi) }
}

function arc(a, b, u, seconds) {
  return mix(a, b, u) + 4.905 * seconds ** 2 * u * (1 - u)
}

// Low drives lose vertical speed on each impact and roll for the last metres.
function skip(seconds) {
  if (seconds < 0.41) return 0.54 + 0.8 * seconds - 4.905 * seconds ** 2
  let dt = seconds - 0.41
  for (const duration of [0.38, 0.21, 0.12]) {
    if (dt < duration) return 0.04 + 4.905 * dt * (duration - dt)
    dt -= duration
  }
  return 0.04
}

export function chasePosition(p, t) {
  const f = clamp((t - CONTACT - 0.1) / (p.flight - 0.1))
  const u = p.boundary ? f * 0.68 : mix(f, smooth(f), 0.45)
  return [mix(p.from[0], p.x, u), mix(p.from[1], p.z, u), f]
}

export function ball(p, t) {
  const { kind, side, x, z, flight } = p
  const dt = t - CONTACT
  if (t < RELEASE) return null
  const line = kind === 'wide' ? 1.85 * side : kind === 'bye' ? 0.62 * side : 0
  const height = p.pad || kind === 'bowled' ? 0.36 : 0.54
  if (dt < 0) {
    const f = (t - RELEASE) / (CONTACT - RELEASE)
    const bounce = 0.69
    const h = f < bounce ? arc(2.22, 0.04, f / bounce, 0.39)
      : arc(0.04, height, (f - bounce) / (1 - bounce), 0.17)
    return [mix(-0.65, line, f), mix(kind === 'no-ball' ? 7.8 : 9.0, STRIKE, f), h]
  }
  if (kind === 'bowled') {
    if (dt < 0.06) return [0, mix(STRIKE, STUMPS, dt / 0.06), mix(height, 0.43, dt / 0.06)]
    const u = clamp((dt - 0.06) / 0.65)
    return [side * u * 2.7, STUMPS - u * 2.4, arc(0.43, 0.04, u, 0.52)]
  }
  if (kind === 'lbw') {
    const u = clamp(dt / 0.55)
    return [-0.85 * u, STRIKE + u * 1.5, arc(height, 0.04, u, 0.4)]
  }
  if (kind === 'wide' || kind === 'wicket') {
    const u = clamp(dt / 0.25)
    return [line, mix(STRIKE, -15, u), mix(height, 0.83, u)]
  }
  if (!p.boundary && !p.runs && !p.caught) {
    const u = clamp(dt / 0.67)
    return [side * (1 - (1 - u) ** 2) * 2.3, STRIKE + 3.2 * u, skip(1.3 * dt)]
  }
  if (kind === 'six') {
    // The ball is still well above the rope. First contact is in the stands.
    const u = clamp(dt / flight)
    if (u < 1) return [x * u, mix(STRIKE, z, u), arc(height, 5.4, u, 3.32)]
    if (dt > flight + 0.31) return null
    const f = (dt - flight) / 0.31
    return [x * (1 + f * 0.047), z - 5.5 * f, mix(5.4, 0.8, f)]
  }
  if (p.caught) {
    const u = clamp(dt / flight)
    return [x * u, mix(STRIKE, z, u), arc(height, 2.10, u, 2.18) -
      0.73 * smooth((dt - flight) / 0.34)]
  }
  if (kind === 'four') {
    const u = clamp(dt / flight)
    const f = 1.26 * u - 0.26 * u * u + 0.025 * smooth((dt - flight) / 0.12)
    return [x * f, mix(STRIKE, z, f), skip(dt * 2.12)]
  }
  if (dt <= p.pickup) {
    const u = clamp(dt / p.pickup)
    const f = 1 - (1 - u) ** 1.34
    if (kind === 'bye') return [mix(line, x, u ** 2), mix(STRIKE, z, f), skip(dt * 1.42)]
    return [x * f, mix(STRIKE, z, f), p.pad ? Math.max(0.04, height - 3.5 * dt * dt) : skip(dt * 1.8)]
  }
  if (t < p.releaseThrow) return [x, z, mix(0.04, 1.92, smooth((dt - p.pickup) / 0.27))]
  const u = clamp((t - p.releaseThrow) / (p.returned - p.releaseThrow))
  return [mix(x, 0, u), mix(z, -11.9, u), arc(1.92, 0.98, u, 0.79 + p.runs * 0.32)]
}

export function call(p, t) {
  if (t < p.result) {
    const done = running(p, t).done
    if (done) return done + (done === 1 ? ' RUN' : ' RUNS')
    if (p.kind === 'lbw' && t > CONTACT + 0.22) return 'APPEAL'
    return ''
  }
  return ({ six: 'SIX', four: 'FOUR', bowled: 'BOWLED', caught: 'CAUGHT',
    lbw: 'OUT · LBW', wicket: 'WICKET', single: '1 RUN', double: '2 RUNS', triple: '3 RUNS',
    dot: 'DOT BALL', wide: 'WIDE', 'no-ball': 'NO BALL', bye: '1 BYE', 'leg-bye': '1 LEG BYE' })[p.kind]
}
