import {
  clamp, mix, smooth, plan, project, chasePosition, field, running, ball, call,
  RELEASE, CONTACT, STRIKE, STUMPS,
} from './play.js'

const pi = Math.PI
const blue = ['#0648c1', '#29a9ff', '#081e54', '#a5e5ff']
const red = ['#c0172f', '#ff452f', '#690e27', '#ffc56e']
const umpire = ['#ffffff', '#e1eafa', '#121e34', '#fff']

// The camera frames the pitch, follows a shot, then returns for the next ball.
// Clamp it against the visible crop so phones can follow the ball to either rope.
export function camera(p, t, width) {
  const dt = t - CONTACT
  const zoomIn = smooth((t - 0.12) / 1.1)
  const focus = smooth((dt + 0.05) / 0.64)
  const reset = smooth((t - p.end + 0.78) / 0.72)
  let zoom = 1.45 + zoomIn * 0.48
  let x = 931, y = 516 - 12 * zoomIn
  if (p.boundary || p.caught) {
    const target = project(p.x, p.z)
    const f = clamp(dt / p.flight)
    const travel = p.kind === 'four' ? 1.26 * f - 0.26 * f * f : f
    const follow = smooth((dt + 0.03) / 0.48)
    zoom = mix(zoom, p.caught ? 2.35 : p.kind === 'six' ? 1.82 : 1.37, follow)
    x += (target[0] - x) * travel * follow * (width < 1350 ? 0.96 : 0.79)
    y = mix(y, target[1] - 6, follow)
  } else if (p.runs) {
    const target = project(p.x, p.z)
    const span = Math.abs(target[0] - 931)
    const tracking = focus * (1 - smooth((t - p.releaseThrow) / (p.returned - p.releaseThrow)))
    zoom = mix(zoom, Math.max(1.04, Math.min(1.88, width / (span + 164))), tracking)
    x += (target[0] - 931) * tracking * 0.5
    y = mix(y, 512, focus)
  } else if (p.r.wicket) {
    const close = focus * (1 - smooth((dt - 0.96) / 0.78))
    zoom = mix(zoom, 4.1, close)
    y = mix(y, 473, close)
  }
  // Keep the apex and the throw back to the keeper below the score display.
  const pos = ball(p, t)
  if (pos && dt > 0) {
    const [bx, by] = project(...pos)
    const h = Math.max(0, 428 - (517 + (by - y) * zoom))
    y -= h / zoom
    if (p.runs && width < 1200) {
      const edge = (width * 0.425) / zoom
      x = Math.max(bx - edge, Math.min(bx + edge, x))
    }
  }
  zoom = mix(zoom, 1.45, reset)
  const bound = 930 - width / (2 * zoom)
  x = 930 + Math.max(-bound, Math.min(bound, (x - 930) * (1 - reset)))
  y = mix(y, 516, reset)
  y = Math.max(517 / zoom, Math.min(846 - 329 / zoom, y))
  return { x, y, zoom }
}

export function pitchScene(c, backdrop) {
  let near = 360, width = 1860
  const frame = c.canvas.closest('.arena')
  const layout = () => {
    const crop = frame.clientWidth / Math.max(c.canvas.clientWidth, 1)
    width = Math.min(1860, 1860 * crop)
    near = Math.max(360, 930 - 830 * crop)
  }
  new ResizeObserver(layout).observe(frame)
  layout()
  c.lineCap = 'round'
  c.lineJoin = 'round'

  function stroke(x, y, u, v, w, color) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.lineWidth = w
    c.strokeStyle = color
    c.stroke()
  }
  function ellipse(x, y, a, b, color, angle = 0) {
    c.beginPath()
    c.ellipse(x, y, a, b, angle, 0, 2 * pi)
    c.fillStyle = color
    c.fill()
  }
  function stumps(z, hit = -1) {
    const [x, y, k] = project(0, z)
    const down = smooth(hit / 0.22)
    const flash = hit >= 0 && hit < 1.4
    c.save()
    c.translate(x, y)
    c.scale(k, k)
    if (flash) {
      c.shadowColor = '#ff2020'
      c.shadowBlur = 9
    }
    for (const i of [-1, 0, 1]) {
      const a = i * 2
      const angle = down * (i === 0 ? 1.95 : i * 0.22)
      const tip = a + Math.sin(angle) * 12
      const top = -Math.cos(angle) * 12
      stroke(a, 0, tip, top, 1.5, flash ? '#ff334c' : '#fff8e5')
      stroke(a * 0.13 + tip * 0.87, top * 0.87, tip, top, 1.5, flash ? '#fff1a1' : '#fb5650')
    }
    for (const side of [-1, 1]) {
      const u = clamp(hit / (side < 0 ? 0.72 : 0.85))
      const dx = side * (1 + u * (side < 0 ? 18 : 25))
      const dy = -12 * (1 - u) - 71 * u * (1 - u) - 5 * u
      const a = side * 12 * u
      stroke(dx - Math.cos(a), dy - Math.sin(a), dx + Math.cos(a), dy + Math.sin(a), 1.5,
        flash ? '#ffed89' : '#fff')
    }
    c.restore()
  }

  // Joint positions are local to each player's planted foot. Running, bends,
  // pickup, throw, appeal and the umpire's signals use independent limb poses.
  function person(x, z, kit, pose, m = {}) {
    const { stride = 0, lean = 0, bend = 0, jump = 0, face = 1, phase = 0, signal = '' } = m
    const [u, v, k] = project(x, z)
    const batting = pose === 'bat' || pose === 'runner'
    const official = kit === umpire
    const keeper = pose === 'keeper'
    const pads = batting || keeper
    const skin = '#ad6847', shade = '#713c2e'
    const bob = Math.abs(stride) * 1.45
    c.save()
    c.translate(u, v)
    c.scale(k * face, k)
    ellipse(-1, 0.7, 8, 2.1, '#001a2070', -0.09)
    ellipse(6, 2, 13, 1.5, '#04231944', 0.18)
    c.translate(0, -jump)
    const hip = -13.7 - bob + bend * 5.5
    const shoulder = hip - 9.1 + bend * 5.2
    const dx = lean * 4 + bend * 3.2
    const pants = official ? kit[2] : kit[0]
    for (const d of [-1, 1]) {
      const swing = stride * d
      const knee = d * (1.9 + 1.75 * bend) + lean + swing * 4
      const kneeY = hip + 6 - Math.max(0, swing) * 3.4
      const foot = d * (3 + 1.3 * bend) + swing * 3.5 - lean * 2
      const footY = -Math.max(0, -swing) * 5.3
      stroke(d * 1.55, hip, knee, kneeY, 3.65, d === -1 && !official ? kit[2] : pants)
      stroke(knee, kneeY, foot, footY - 1, pads ? 3.9 : 3.1, pads ? '#d6e5f4' : pants)
      stroke(knee - 0.82, kneeY - 0.7, foot - 0.73, footY - 1, 1, pads ? '#fff' : kit[1])
      if (pads) stroke(knee - 1, kneeY + 1, knee + 1, kneeY + 1, 0.75, kit[2])
      stroke(foot - 1.3, footY, foot + 1.8, footY, 2.1, '#fff')
      stroke(foot - 1.3, footY + 0.8, foot + 2, footY + 0.8, 0.72, kit[2])
    }
    stroke(0, hip - 1, dx, shoulder, 7.75, kit[0])
    stroke(-1.4, hip - 2, dx - 1.2, shoulder, 3.3, kit[1])
    stroke(dx - 3.3, shoulder, dx + 3.3, shoulder, 3.7, kit[0])
    stroke(dx - 3.4, shoulder - 0.8, dx - 0.8, shoulder, 1.2, kit[3])
    stroke(-2.8, hip - 0.8, 2.8, hip - 0.8, 1, kit[2])
    if (batting) {
      const dt = phase - CONTACT
      const runner = pose === 'runner'
      const loft = signal === 'six' || signal === 'caught'
      const miss = ['bowled', 'lbw', 'bye', 'leg-bye', 'wide', 'wicket'].includes(signal)
      const set = smooth((phase - 0.47) / 0.69)
      const drive = smooth((dt + 0.14) / 0.28)
      const ease = smooth((dt - 0.51) / 0.65)
      const through = loft ? 5.7 : ['dot', 'no-ball'].includes(signal) ? 3.12 : 4.55
      // All connected shots pass through the same bat/ball contact point.
      const lift = mix(2.96, 1.22, set)
      const swing = miss ? mix(lift, 2.27, drive) : dt < 0
        ? mix(lift, 3.54, smooth((dt + 0.14) / 0.14))
        : mix(3.54, through, smooth(dt / 0.18))
      const a = runner ? 2.45 + stride * 0.3 : mix(swing, 2.92, ease)
      const handX = runner ? 5.4 + stride * 2 : dx + 4.4 - 7 * drive * (miss ? 0.12 : 1)
      const handY = shoulder + 6 - Math.max(0, Math.cos(a)) * 7 + bend * 2.6
      for (const d of [-1, 1]) {
        const hx = runner && d < 0 ? -5 - stride * 3 : handX + d * 0.65
        const hy = runner && d < 0 ? shoulder + 7 : handY
        const elbow = dx + d * 4.4 + (hx - dx) * 0.23
        stroke(dx + d * 3, shoulder, elbow, shoulder + 4, 2.85, kit[0])
        stroke(elbow, shoulder + 4, hx, hy, 2.25, skin)
        ellipse(hx, hy, 1.68, 1.68, '#f1f6ff')
      }
      const bx = Math.sin(a), by = -Math.cos(a)
      stroke(handX, handY, handX + bx * 7, handY + by * 7, 1.72, '#492918')
      stroke(handX + bx * 4.6, handY + by * 4.6, handX + bx * 14.4, handY + by * 14.4, 3.85, '#ad6430')
      stroke(handX + bx * 4, handY + by * 4, handX + bx * 14.3, handY + by * 14.3, 3.15, '#ffe2ad')
      stroke(handX + bx * 6, handY + by * 6, handX + bx * 8, handY + by * 8, 2.8, kit[0])
    } else {
      for (const d of [-1, 1]) {
        const ax = dx + d * 3.5
        let angle = pi - d * (0.28 + stride * 0.6)
        if (pose === 'bowler') angle += d === 1
          ? 2 * pi * smooth((phase - 0.52) / 0.56)
          : 2.7 * Math.sin(pi * clamp((phase - 0.28) / 0.51))
        let hx = ax + Math.sin(angle) * 10, hy = shoulder - Math.cos(angle) * 10
        if (keeper) { hx = dx + d * 1.65; hy = shoulder + 5 }
        if (signal === 'appeal' || signal === 'six') {
          hx = ax + d * (signal === 'six' ? 0.5 : 3.7)
          hy = shoulder - 10.6
        } else if (signal === 'out' && d === 1) {
          hx = ax + 1.6
          hy = shoulder - 10.2
          stroke(hx, hy, hx, hy - 3, 1.1, skin)
        } else if (signal === 'wide' || (signal === 'no-ball' && d === 1)) {
          hx = ax + d * 10
          hy = shoulder
        } else if (signal === 'four' && d === 1) {
          hx = dx + 2 + 10 * Math.cos(phase * 8)
          hy = shoulder + 1.3
        } else if (signal === 'bye' && d === 1) {
          hx = ax + 1; hy = shoulder - 10
        } else if (signal === 'leg-bye' && d === 1) {
          hx = 4; hy = hip + 3
        } else if (signal === 'catch') {
          hx = d * 1.35
          hy = -30 + 10.5 * smooth(phase / 0.34)
        } else if (signal === 'pick') {
          hx = 0.8 + d * 1.4
          hy = Math.min(-1.5, shoulder + 11)
        } else if (signal === 'throw' && d === 1) {
          hx = dx + 7 * Math.sin(phase * 9)
          hy = shoulder - 8
        }
        const ex = mix(ax, hx, 0.49) + (signal === 'catch' || keeper ? d * 1.5 : 0)
        const ey = mix(shoulder, hy, 0.49) + (signal === 'four' || signal === 'pick' ? 2.35 : 0)
        stroke(ax, shoulder, ex, ey, 2.9, kit[0])
        stroke(ex, ey, hx, hy, 2.32, official ? kit[0] : skin)
        ellipse(hx, hy, keeper ? 2.4 : 1.45, keeper ? 2.5 : 1.4, keeper ? '#fff' : skin)
      }
    }
    const head = shoulder - 4.25 + (signal === 'walk' ? 1.5 : 0)
    ellipse(dx, head, 3, 3.52, shade)
    ellipse(dx - 0.62, head + 0.18, 2.48, 2.89, skin)
    ellipse(dx, head - 1.92, pads ? 3.68 : 3.3, pads ? 3.2 : 2.53, kit[2])
    stroke(dx - 3.5, head - 1.2, dx + 1, head - 1.1, 1.1, kit[3])
    if (pads) {
      stroke(dx - 3, head + 0.25, dx + 2, head + 0.22, 0.75, kit[2])
      stroke(dx - 2.9, head + 1.6, dx + 1.5, head + 1.6, 0.65, kit[2])
    }
    if (official) stroke(dx - 5, head - 1, dx + 5, head - 1, 1.55, '#fff')
    c.restore()
  }

  function action(t, p, zoom) {
    const { r, side, kind } = p
    const bowling = r.target ? blue : red, batting = r.target ? red : blue
    const dt = t - CONTACT
    const stop = t - p.result
    const stride = Math.sin(t * 19)
    const appeal = kind === 'lbw' && dt > 0.16 && dt < 1.4
    const out = r.wicket && stop >= 0
    const signal = out ? 'out' : stop >= 0 && (p.boundary || r.extraType) ? kind : ''
    const celebrate = out && stop > 0.25
    const actors = []
    const add = (x, z, ...rest) => actors.push([x, z, ...rest])
    field.forEach(([a, b], i) => {
      if (i !== p.fielder) {
        const follow = dt > 0 && Math.sign(a) === side && (p.runs || p.boundary)
        const f = follow ? smooth(dt / 1.1) : 0
        add(a + side * 2.4 * f, b, bowling, 'field', {
          stride: follow && f < 1 ? stride : 0,
          lean: follow && f < 1 ? side * 0.4 : 0,
          bend: dt < 0 ? smooth(t) * 0.2 : 0,
          signal: (appeal || celebrate) && i < 3 ? 'appeal' : '',
        })
        return
      }
      const [x, z, f] = chasePosition(p, t)
      const hands = dt - p.flight
      const catching = p.caught && hands > -0.3
      const bending = p.runs && Math.abs(hands) < 0.24
      const throwing = p.runs && hands >= 0.18 && hands < 0.48
      const moving = f > 0 && f < 1
      add(x, z, bowling, 'field', {
        stride: moving ? stride : 0, lean: moving ? 0.45 * side : 0,
        bend: bending ? 1 - smooth(Math.abs(hands) / 0.24) : 0,
        jump: catching ? 3 * (1 - smooth(Math.abs(hands) / 0.28)) : 0,
        phase: hands,
        signal: catching ? 'catch' : throwing ? 'throw' : bending ? 'pick' : '',
      })
    })
    add(-17, -9, umpire, 'umpire')
    const gather = p.runs ? smooth(dt / 1.15) : 0
    const keeperX = kind === 'wide' ? 1.85 * side * smooth((dt + 0.28) / 0.49) :
      p.r.wicket ? -0.84 * smooth((dt + 0.32) / 0.46) : 0
    add(keeperX, mix(-15, -11.9, gather), bowling, 'keeper', {
      bend: appeal || celebrate ? 0 : 0.62,
      signal: appeal || celebrate ? 'appeal' : '',
      stride: gather > 0 && gather < 1 ? stride : 0,
    })
    const run = running(p, t)
    const moving = p.runs && t >= CONTACT + 0.18
    const walk = out ? clamp((stop - 0.42) / 1.5) : 0
    const stance = kind === 'lbw' ? 0.23 : kind === 'bowled' ? 0.48 + 0.55 * smooth((dt + 0.28) / 0.3) : 0.44
    const lane = p.runs ? smooth((dt - 0.08) / 0.44) : 0
    add(mix(stance, -1.04, lane) - 4.8 * walk,
      mix(STRIKE, 9.45, run.u) + walk * 1.6 - 0.8 * lane * (1 - run.u),
      batting, moving || walk > 0 ? 'runner' : 'bat', {
        phase: t, signal: walk ? 'walk' : kind, stride: walk ? Math.sin(stop * 12) * 0.65 : run.stride,
        face: moving ? -run.forward : 1,
        lean: moving ? 0.32 : walk ? -0.44 : -0.33,
        bend: moving ? run.turn * 0.75 : p.pad ? 0.42 * smooth((dt + 0.18) / 0.22) : 0,
      })
    add(1.65, mix(9.46, -9.47, run.u), batting, 'runner', {
      stride: -run.stride, face: run.forward, bend: run.turn * 0.75, lean: moving ? 0.35 : 0,
    })
    const step = smooth((t - RELEASE) / 0.56)
    add(0.28 + step * 1.46, 14.8, umpire, 'umpire', { signal, phase: stop })
    const endZ = kind === 'no-ball' ? 7.8 : 9
    const followThrough = smooth((t - RELEASE) / 0.66)
    add(-1.12 - 1.08 * followThrough, mix(17.5, endZ, clamp(t / RELEASE)) - 5.5 * followThrough,
      bowling, t < 1.51 ? 'bowler' : 'field', {
        phase: t, stride: t < 1.37 ? stride : 0,
        lean: 0.27 + Math.sin(pi * clamp((t - RELEASE) / 0.4)) * 0.56,
        jump: 2.1 * Math.sin(pi * clamp((t - 0.55) / 0.31)),
        signal: appeal || celebrate ? 'appeal' : '',
      })
    actors.sort((a, b) => a[1] - b[1])
    let nearStumps = false, farStumps = false
    for (const actor of actors) {
      if (!farStumps && actor[1] > STUMPS) {
        stumps(STUMPS, kind === 'bowled' ? dt - 0.06 : -1)
        farStumps = true
      }
      if (!nearStumps && actor[1] > -STUMPS) {
        stumps(-STUMPS)
        nearStumps = true
      }
      person(...actor)
    }
    // Trace the pad impact separately from the real ball. Stumps stay upright.
    if (kind === 'lbw' && dt >= 0 && dt < 1.58) {
      const [x, y] = project(0, STRIKE, 0.36)
      const [u, v] = project(0, STUMPS, 0.43)
      c.save()
      c.globalAlpha = 1 - smooth((dt - 1.15) / 0.43)
      c.setLineDash([1.2, 1.15])
      stroke(x, y, u, v, 1.2, '#fd3e37')
      c.setLineDash([])
      c.beginPath()
      c.arc(x, y, 3.1 + smooth(dt / 0.4) * 1.6, 0, 2 * pi)
      c.lineWidth = 0.85
      c.strokeStyle = '#ffe785'
      c.stroke()
      c.restore()
    }
    const pos = ball(p, t)
    if (pos && t < p.end - 0.74) {
      const [bx, by] = project(...pos)
      const [sx, sy] = project(pos[0], pos[1])
      const airborne = clamp(pos[2] / 9)
      const radius = (4.05 + 1.15 * airborne) / Math.sqrt(zoom)
      ellipse(sx, sy, radius * 1.35, radius * 0.58, 'rgba(15,25,14,' + (0.56 - 0.4 * airborne) + ')')
      const steps = p.boundary || p.caught ? 20 : 11
      let prev
      for (let i = steps; i >= 0; i--) {
        const earlier = ball(p, t - i * 0.012)
        if (!earlier) continue
        const point = project(...earlier)
        const f = 1 - i / steps
        if (prev) {
          const color = p.kind === 'six' ? '255,211,78' : '253,255,222'
          stroke(prev[0], prev[1], point[0], point[1], radius * 1.38 * f, 'rgba(' + color + ',' + 0.84 * f + ')')
        }
        prev = point
      }
      c.shadowColor = '#ffd14c'
      c.shadowBlur = 6
      ellipse(bx, by, radius, radius, '#fff')
      c.shadowBlur = 0
      if (dt >= 0 && dt < 0.13 && !r.extraType && !r.wicket) {
        const [x, y] = project(0, STRIKE, 0.54)
        ellipse(x, y, 5, 5, 'rgba(255,230,153,' + 0.6 * (1 - dt / 0.13) + ')')
      }
    }
    if (p.boundary && stop >= 0 && stop <= 0.8) {
      const [x, y] = project(p.x, p.z, kind === 'six' ? 5.4 : 0)
      c.save()
      c.globalAlpha = 1 - smooth(stop / 0.8)
      for (let i = 0; i < 9; i++) {
        const theta = i * 2.4
        const d = 5 + (12 + i * 3.4) * smooth(stop / 0.63)
        const u = x + Math.cos(theta) * d, v = y + Math.sin(theta) * d * 0.52
        stroke(u, v, u + 2 * Math.cos(theta), v + Math.sin(theta), 2.45, '#ffe178')
      }
      c.restore()
    }
  }
  // Small pin lights in the crowd and moving team flags near the camera.
  function fans(t, cheer) {
    for (let i = 0; i < 110; i++) {
      const x = 30 + ((i * 787.51) % 1800)
      const y = 299 + ((i * 47.3) % 116)
      const light = Math.max(0, Math.sin(t * 3 + i * 13.62) - 0.9) * 8.3
      if (light) {
        ellipse(x, y, 2.3, 2.3, 'rgba(255,255,255,' + light + ')')
        ellipse(x, y, 5, 5, 'rgba(191,224,255,' + light * 0.18 + ')')
      }
    }
    for (const side of [1, -1]) {
      c.save()
      const narrow = near > 420
      c.translate(side === 1 ? near : 1860 - near, narrow ? 815 : 883)
      c.scale(side * (narrow ? 0.74 : 1), narrow ? 0.74 : 1)
      c.rotate(0.18 + 0.072 * Math.sin(t * 1.8) + cheer * 0.15)
      stroke(0, 0, 0, -220, 5, '#b1beca')
      const colors = side === 1 ? ['#0744bd', '#007cff'] : ['#c5151b', '#ff4e21']
      for (let i = 0; i < 34; i++) {
        const wave = (n) => (15 * Math.sin(t * 3.8 - n * 0.16) * n) / 34 + 2 * Math.cos(n * 0.25)
        const y = wave(i),
          yy = wave(i + 1)
        const light = (Math.sin(i * 0.19 - t * 3.8) + 1) * 0.5
        c.beginPath()
        c.moveTo(i * 4, -218 + y)
        c.lineTo((i + 1) * 4 + 1, -218 + yy)
        c.lineTo((i + 1) * 4 + 1, -139 + yy)
        c.lineTo(i * 4, -139 + y)
        c.closePath()
        c.fillStyle = colors[0]
        c.fill()
        c.globalAlpha = light * 0.9
        c.fillStyle = colors[1]
        c.fill()
        c.globalAlpha = 0.9
        c.fillStyle = '#fff'
        c.fillRect(i * 4, -156 + y - i, 4.3, 6)
        c.globalAlpha = 1
      }
      c.restore()
    }
  }
  return (p, t, clock) => {
    c.clearRect(0, 0, 1860, 846)
    c.save()
    const ready = backdrop.complete && backdrop.naturalWidth
    const cam = ready ? camera(p, t, width) : { x: 930, y: 517, zoom: 1 }
    c.translate(930, 517)
    c.scale(cam.zoom, cam.zoom)
    c.translate(-cam.x, -cam.y)
    if (ready) c.drawImage(backdrop, 0, 0, 1860, 846)
    action(t, p, cam.zoom)
    const cheer = p.r.wicket || p.boundary ? Math.sin(pi * clamp((t - p.result) / 1.25)) : 0
    fans(clock, cheer)
    c.restore()
  }
}

export function createStadium({ $, icon, read, save, notify }) {
  const hero = $('hero'),
    canvas = $('playfield'),
    tag = $('callout')
  const ctx = canvas.getContext('2d')
  const backdrop = new Image()
  backdrop.src = new URL('./stands.webp', import.meta.url).href
  const draw = ctx && pitchScene(ctx, backdrop)
  let paused = read('kb-paused', matchMedia('(prefers-reduced-motion: reduce)').matches)
  let compact = read('kb-compact', false)
  let expanded = false,
    visible = true,
    current = null,
    latest = null,
    liveStart = 0,
    replaying = false,
    replayPausedAt = null,
    online = false,
    playing = false
  let start = -3000,
    frame = 0,
    previousTime = 0,
    sounded = false
  const ambient = new Audio(),
    cheer = new Audio()
  ambient.volume = 0.32
  ambient.loop = true
  cheer.volume = 0.48
  function button(id, name, label) {
    $(id).title = label
    $(id).setAttribute('aria-label', label)
    $(id).innerHTML = icon(name)
  }
  function canPlay() {
    return (online || replaying) && visible && !document.hidden && !compact &&
      (replaying ? replayPausedAt === null : !paused)
  }
  function sound() {
    if (!playing || !canPlay()) {
      ambient.pause()
      cheer.pause()
    } else {
      ambient.play().catch(() => {
        if (!canPlay() || !playing) return
        playing = false
        button('audio', 'mute', 'Turn on crowd sound')
        notify('Crowd sound is unavailable.', 'error')
      })
    }
  }
  $('audio').onclick = () => {
    playing = !playing
    if (playing && !ambient.src) {
      ambient.src = new URL('./crowd.mp3', import.meta.url).href
      cheer.src = new URL('./cheer.mp3', import.meta.url).href
    }
    button('audio', playing ? 'sound' : 'mute', playing ? 'Mute crowd' : 'Turn on crowd sound')
    sound()
  }
  function backToLive() {
    replaying = false
    compact = read('kb-compact', false)
    if (compact && expanded) focusMode(false)
    replayPausedAt = null
    current = latest
    start = liveStart
    sounded = true
    cheer.pause()
    refresh()
  }
  $('go-live').onclick = backToLive
  function animate(now) {
    if (!canPlay() || !current || !draw) return
    frame = requestAnimationFrame(animate)
    if (now - previousTime < 16) return
    previousTime = now
    // An explicit replay runs at 70% speed. Live scores keep arriving independently.
    const t = Math.max(0, (now - start) / 1000) * (replaying ? 0.7 : 1)
    if (replaying && t >= current.end) {
      backToLive()
      return
    }
    draw(current, Math.min(t, current.end), now / 1000)
    const label = t < current.end - 0.18 ? call(current, t) : ''
    if (label !== tag.textContent || tag.hidden !== !label) {
      tag.textContent = label
      tag.dataset.type = current.r.wicket ? 'wicket' : current.boundary ? 'boundary' : 'run'
      tag.hidden = !label
    }
    if (playing && !sounded && (current.r.wicket || current.boundary) && t >= current.result && t < current.end) {
      sounded = true
      cheer.currentTime = 0
      cheer.play().catch(() => {})
    }
  }
  function refresh() {
    cancelAnimationFrame(frame)
    tag.hidden = true
    hero.classList.toggle('stadium', !compact)
    hero.classList.toggle('expanded', expanded)
    hero.classList.toggle('replaying', replaying)
    $('replay-board').hidden = !replaying
    $('mode').hidden = replaying
    $('mode').setAttribute('aria-label', compact ? 'Stadium view' : 'Compact score view')
    $('mode').title = compact ? 'Show animated stadium' : 'Show compact score'
    $('mode').innerHTML =
      icon(compact ? 'live' : 'card') + '<span>' + (compact ? 'Stadium view' : 'Compact') + '</span>'
    for (const id of ['motion', 'audio', 'expand']) $(id).hidden = compact
    const stopped = replaying ? replayPausedAt !== null : paused
    $('audio').disabled = stopped
    button('motion', stopped ? 'play' : 'pause', stopped ? 'Play animation' : 'Pause animation')
    button('expand', expanded ? 'shrink' : 'expand', expanded ? 'Exit stadium view' : 'Expand stadium')
    if (canPlay() && current) frame = requestAnimationFrame(animate)
    else if (current && draw && !compact && !replaying) draw(current, 0, 0)
    sound()
  }
  function focusMode(active) {
    expanded = active
    document.body.classList.toggle('theatre', active)
    for (const el of document.querySelectorAll('header,.grid,footer')) el.inert = active
    refresh()
    $('expand').focus({ preventScroll: true })
  }
  $('expand').onclick = () => focusMode(!expanded)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    if (expanded) focusMode(false)
    else if (replaying) backToLive()
  })
  $('motion').onclick = () => {
    if (replaying) {
      if (replayPausedAt === null) replayPausedAt = performance.now()
      else {
        start += performance.now() - replayPausedAt
        replayPausedAt = null
      }
    } else {
      paused = !paused
      save('kb-paused', paused)
    }
    refresh()
  }
  $('mode').onclick = () => {
    if (expanded) focusMode(false)
    compact = !compact
    save('kb-compact', compact)
    refresh()
    $('mode').focus({ preventScroll: true })
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  }).observe(hero)
  document.addEventListener('visibilitychange', refresh)
  refresh()
  return {
    replay(r) {
      if (!draw) return notify('Animation is unavailable in this browser.', 'error')
      compact = false
      replaying = true
      replayPausedAt = null
      current = plan(r)
      start = performance.now()
      sounded = false
      $('replay-over').textContent = 'Replay · ' + (r.over - 1) + '.' + r.delivery + ' · #' + r.seq
      $('replay-pair').textContent = r.bowler + ' to ' + r.batter
      refresh()
      hero.scrollIntoView({ block: 'center', behavior: 'instant' })
      $('go-live').focus({ preventScroll: true })
    },
    synchronize(r, connected) {
      const changed = online !== connected || !latest
      const fresh = r && (!latest || r.seq !== latest.r.seq || r.timestamp !== latest.r.timestamp)
      if (fresh) latest = plan(r)
      if (fresh || (connected && !online)) {
        liveStart = performance.now()
        if (!replaying) {
          start = liveStart
          sounded = false
          current = latest
        }
      }
      online = connected
      if (replaying) return
      if (changed) refresh()
      else if (!canPlay() && current && draw && !compact && visible) draw(current, 0, 0)
    },
  }
}
