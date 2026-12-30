// A delivery is authoritative. Positions are illustrative, in metres relative
// to the middle of a 20.12 m pitch. No simulated trajectory is sent to the API.
const clamp = (x) => Math.min(1, Math.max(0, x))
const mix = (a, b, t) => a + (b - a) * t
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
const pi = Math.PI

// Match the perspective of the stands. Positive depth is toward the viewer.
function project(x, z, h = 0) {
  const k = 1 / (1 - z * 0.0065)
  return [931 + x * 14.1 * k, 515 + (z * 4.04) / (1 - z * 0.011) - h * 15.8 * k, k]
}

function pitchScene(c) {
  let near = 360
  const frame = c.canvas.closest('.arena')
  const layout = () => {
    const crop = frame.clientWidth / Math.max(c.canvas.clientWidth, 1)
    near = Math.max(360, 930 - 830 * crop)
  }
  const observer = new ResizeObserver(layout)
  observer.observe(frame)
  layout()
  const blue = ['#0036b8', '#258dff', '#091f58']
  const red = ['#b51221', '#ff5935', '#650817']
  const umpire = ['#ffffff', '#f3faff', '#172238']
  const field = [
    [-15, -14],
    [11, -17],
    [22, -8],
    [-31, -4],
    [34, 2],
    [-19, 8],
    [11, 14],
    [27, 23],
    [-24, 27],
  ]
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
  function stumps(z) {
    const [x, y, k] = project(0, z)
    for (const d of [-2, 0, 2]) stroke(x + d, y, x + d, y - 12 * k, 1.35, '#fffcda')
    stroke(x - 2, y - 12 * k, x + 2, y - 12 * k, 1.4, '#f64840')
  }
  // A compact articulated skeleton: feet, knees, hips, shoulders, arms,
  // helmet, gloves, bat. Each pose is drawn back-to-front in pitch space.
  function person(x, z, kit, pose, phase, stride = 0, lean = 0) {
    const [u, v, k] = project(x, z)
    const bat = pose === 'bat' || pose === 'runner'
    const helmet = kit[2]
    const bob = Math.abs(stride) * 1.3
    c.save()
    c.translate(u, v)
    c.scale(k, k)
    ellipse(-2, 0.7, 9, 2.7, '#001a2080', -0.08)
    ellipse(5, 2, 14, 1.8, '#04231947', 0.18)
    const hip = -13 - bob,
      shoulder = hip - 10 + (pose === 'keeper' ? 5 : 0)
    const dx = lean * 4
    for (const d of [-1, 1]) {
      const knee = d * (2.4 + stride * 2) + lean * 1.5
      const foot = d * (3 - stride * 2.5) + lean
      const footY = -Math.max(0, d * stride) * 4
      stroke(d * 1.7, hip, knee, hip + 6, 3.5, kit === umpire ? helmet : kit[0])
      stroke(
        knee,
        hip + 6,
        foot,
        footY - 1,
        bat ? 3.6 : 3,
        bat ? '#edf3ff' : kit === umpire ? helmet : kit[0],
      )
      stroke(foot - 1, footY, foot + 1.6, footY, 1.9, '#fff')
    }
    stroke(0, hip - 1, dx, shoulder, 7.5, kit[0])
    stroke(1, hip - 2, dx + 1, shoulder, 3.6, kit[1])
    stroke(dx - 3.5, shoulder, dx + 3.5, shoulder, 3.6, kit[0])
    if (bat) {
      const a =
        pose === 'runner'
          ? 2.72
          : mix(2.9, 3.85, smooth((phase - 0.48) / 0.38)) - 3.3 * smooth((phase - 0.94) / 0.27)
      const handX = dx + 4 - 6 * clamp((phase - 0.96) / 0.3)
      const handY = shoulder + 6 - Math.max(0, Math.cos(a)) * 7
      stroke(dx - 3, shoulder, handX, handY, 2.6, kit[0])
      stroke(dx + 3, shoulder, handX, handY, 2.6, '#9e543d')
      stroke(handX, handY, handX + Math.sin(a) * 12, handY - Math.cos(a) * 12, 1.5, '#613a23')
      stroke(
        handX + Math.sin(a) * 4,
        handY - Math.cos(a) * 4,
        handX + Math.sin(a) * 14,
        handY - Math.cos(a) * 14,
        3.5,
        '#f7db9d',
      )
      ellipse(handX, handY, 2.4, 1.9, 'white')
    } else {
      for (const d of [-1, 1]) {
        let angle = pi + d * (0.29 + stride * 0.55)
        if (pose === 'bowler')
          angle +=
            d === 1
              ? 2 * pi * smooth((phase - 0.26) / 0.56)
              : 2.6 * Math.sin(pi * clamp((phase - 0.16) / 0.42))
        const ax = dx + d * 3,
          ay = shoulder
        const elbowX = ax + 4.6 * Math.sin(angle),
          elbowY = ay - 4.6 * Math.cos(angle)
        const handX = elbowX + Math.sin(angle + d * 0.1) * 5,
          handY = elbowY - Math.cos(angle + d * 0.1) * 5
        stroke(ax, ay, elbowX, elbowY, 2.9, kit[0])
        stroke(elbowX, elbowY, handX, handY, 2.2, '#a76342')
        ellipse(handX, handY, 1.25, 1.25, pose === 'keeper' ? '#fff' : '#cf8a61')
      }
    }
    ellipse(dx, shoulder - 4.2, 3, 3.4, '#a66447')
    ellipse(dx, shoulder - 5.8, 3.35, 2.6, helmet)
    stroke(dx - 2.3, shoulder - 7, dx + 1, shoulder - 7.7, 1, kit[1])
    if (kit === umpire) stroke(dx - 5, shoulder - 5, dx + 5, shoulder - 5, 1.6, '#fff')
    c.restore()
  }
  // Accelerated flight. Gravity acts between contacts with the pitch.
  function flight(t, r) {
    const sign = r.seq % 2 ? 1 : -1
    const release = 0.54,
      bounce = 0.91,
      impact = 1.08
    if (t < release) return null
    if (t < impact) {
      const f = clamp((t - release) / (impact - release))
      const h =
        t <= bounce
          ? 2.27 * (1 - ((t - release) / (bounce - release)) ** 2)
          : 4.1 * (t - bounce) - 4.905 * (t - bounce) ** 2
      return project(mix(-0.61, r.extraType === 'wide' ? 1.65 : 0, f), mix(9, -8.5, f), h + 0.06)
    }
    const dt = t - impact
    if (r.wicket || r.extraType) {
      if (dt > 0.22) return null
      return project(r.extraType === 'wide' ? 1.65 : 0, -8.5 - dt * 25, 0.47)
    }
    const boundary = r.batterRuns >= 4
    const duration = r.batterRuns === 6 ? 1.09 : boundary ? 1.06 : r.batterRuns ? 0.8 : 0.41
    if (dt > duration) return null
    const f = dt / duration
    const range = boundary ? 56 : r.batterRuns ? 14 + 6 * r.batterRuns : 3.7
    const x = sign * range * (1 - (1 - f) ** 1.35)
    const z = -8.5 + f * (boundary ? 13 + (r.seq % 3) * 4 : 10)
    const travel = dt * (r.batterRuns === 6 ? 3.4 : 1.6)
    const h =
      r.batterRuns === 6
        ? Math.max(0, 0.57 + 18.1 * travel - 4.905 * travel * travel)
        : Math.max(0.04, 0.54 - 4.905 * travel * travel, 0.27 * (1 - f) * Math.abs(Math.sin(14 * travel)))
    return project(x, z, h)
  }
  function action(t, r) {
    const bowling = r.target ? blue : red,
      batting = r.target ? red : blue
    const run = clamp((t - 1.14) / 1.1)
    const running = r.totalRuns > 0 && r.batterRuns < 4 && !['wide', 'no-ball'].includes(r.extraType)
    const sign = r.seq % 2 ? 1 : -1
    const stride = Math.sin(t * 20)
    for (const [x, z] of field) {
      const chase = sign * x > 0 && !r.wicket && r.totalRuns > 0 && run > 0
      person(
        chase ? x + sign * run * 3.5 : x,
        z,
        bowling,
        'field',
        t,
        chase ? stride : 0,
        chase ? sign * 0.43 : 0,
      )
    }
    person(-17, -9, umpire, 'umpire', t)
    person(0, -16.5, bowling, 'keeper', t, 0, 0.08)
    stumps(-10)
    person(
      0.35,
      running ? mix(-8.5, 8.8, smooth(run)) : -8.5,
      batting,
      'bat',
      r.wicket ? Math.min(0.73, t) : t,
      running && run > 0 ? stride : 0,
      -0.32,
    )
    stumps(10)
    person(
      2.6,
      running ? mix(8.5, -8.7, smooth(run)) : 8.5,
      batting,
      'runner',
      0,
      running && run > 0 ? -stride : 0,
    )
    person(0.05, 14.8, umpire, 'umpire', t)
    person(
      -1.22,
      17.5 - 8.5 * clamp(t / 0.54) - 5.6 * smooth((t - 0.54) / 0.65),
      bowling,
      'bowler',
      t,
      t < 1.04 ? stride : 0,
      0.3 + Math.sin(pi * clamp((t - 0.5) / 0.35)) * 0.6,
    )
    let prev
    for (let j = 12; j >= 0; j--) {
      const p = flight(t - j * 0.013, r)
      if (p && prev)
        stroke(
          prev[0],
          prev[1],
          p[0],
          p[1],
          (13 - j) * 0.27,
          'rgba(255,250,178,' + (0.83 - j * 0.065) + ')',
        )
      prev = p
    }
    if (prev) {
      c.shadowColor = '#ffc945'
      c.shadowBlur = 7
      ellipse(prev[0], prev[1], 3.45, 3.45, '#fff')
      c.shadowBlur = 0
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
  return (r, t, clock) => {
    c.clearRect(0, 0, 1860, 846)
    action(t, r)
    fans(clock, r.wicket || r.batterRuns >= 4 ? Math.sin(pi * clamp((t - 1.08) / 1.28)) : 0)
  }
}

export function createStadium({ $, icon, read, save, notify }) {
  const hero = $('hero'),
    canvas = $('playfield'),
    tag = $('callout')
  const ctx = canvas.getContext('2d')
  const draw = ctx && pitchScene(ctx)
  let paused = read('kb-paused', matchMedia('(prefers-reduced-motion: reduce)').matches)
  let compact = read('kb-compact', false)
  let expanded = false,
    visible = true,
    current = null,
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
    return online && visible && !document.hidden && !compact && !paused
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
  function animate(now) {
    if (!canPlay() || !current || !draw) return
    frame = requestAnimationFrame(animate)
    if (now - previousTime < 32) return
    previousTime = now
    const t = Math.max(0, (now - start) / 1000)
    draw(current, t, now / 1000)
    const big = current.wicket || current.batterRuns >= 4
    const show = big && t > 1.08 && t < 2.38
    if (show && tag.hidden) {
      tag.textContent = current.wicket ? 'WICKET' : current.batterRuns === 6 ? 'SIX!' : 'FOUR!'
      tag.dataset.type = current.wicket ? 'wicket' : 'boundary'
      tag.hidden = false
      if (playing && !sounded) {
        cheer.currentTime = 0
        cheer.play().catch(() => {})
        sounded = true
      }
    } else if (!show) tag.hidden = true
  }
  function refresh() {
    cancelAnimationFrame(frame)
    tag.hidden = true
    hero.classList.toggle('stadium', !compact)
    hero.classList.toggle('expanded', expanded)
    $('mode').setAttribute('aria-label', compact ? 'Stadium view' : 'Compact score view')
    $('mode').title = compact ? 'Show animated stadium' : 'Show compact score'
    $('mode').innerHTML =
      icon(compact ? 'live' : 'card') + '<span>' + (compact ? 'Stadium view' : 'Compact') + '</span>'
    for (const id of ['motion', 'audio', 'expand']) $(id).hidden = compact
    $('audio').disabled = paused
    button('motion', paused ? 'play' : 'pause', paused ? 'Play animation' : 'Pause animation')
    button('expand', expanded ? 'shrink' : 'expand', expanded ? 'Exit stadium view' : 'Expand stadium')
    if (canPlay()) frame = requestAnimationFrame(animate)
    else if (current && draw && !compact) draw(current, 0, 0)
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
    if (e.key === 'Escape' && expanded && !document.querySelector('dialog[open]')) focusMode(false)
  })
  $('motion').onclick = () => {
    paused = !paused
    save('kb-paused', paused)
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
    synchronize(r, connected) {
      const changed = online !== connected || !current
      if (r && (!current || r.seq !== current.seq || r.timestamp !== current.timestamp)) {
        start = connected ? performance.now() : -3000
        sounded = false
        current = r
      }
      online = connected
      if (changed) refresh()
      else if (!canPlay() && current && draw && !compact && visible) draw(current, 0, 0)
    },
  }
}
