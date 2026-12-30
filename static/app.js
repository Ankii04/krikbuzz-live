import { esc, icon, players, playerDetails, scorecard, feedRow, analysis, badge } from './stats.js'

import { createStadium } from './stadium.js'
const $ = (id) => document.getElementById(id)
const all = (sel) => [...document.querySelectorAll(sel)]
const base = '/api/matches/demo/'
const dialog = $('account')
const last = () => balls.at(-1)
const innings = (n) => balls.filter((x) => x.innings === n)
function read(key, fallback, session = false) {
  try {
    return JSON.parse((session ? sessionStorage : localStorage).getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
function save(key, value, session = false) {
  try {
    const storage = session ? sessionStorage : localStorage
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(value))
  } catch {
    notify('Device storage unavailable. Changes apply to this page only.')
  }
}
let user = read('user', null, true)
let balls = read('kb-score', [])
if (
  !Array.isArray(balls) ||
  !balls.every(
    (x, i) =>
      x?.type === 'ball' &&
      Array.isArray(x.pair) &&
      Number.isSafeInteger(x.seq) &&
      [
        'score',
        'wickets',
        'timestamp',
        'innings',
        'batterRuns',
        'totalRuns',
        'over',
        'legalBalls',
        'delivery',
        'runRate',
        'overRuns',
        'extraRuns',
        'cycle',
      ].every((key) => Number.isFinite(x[key])) &&
      typeof x.batter === 'string' &&
      typeof x.bowler === 'string' &&
      (!i || x.seq === balls[i - 1].seq + 1),
  )
)
  balls = []
let view = 'live',
  previous = false,
  next,
  boardRows = [],
  picks = [],
  pendingPick = false
let connected = false,
  liveSocket,
  retryTimer,
  retries = 0,
  cacheTimer,
  currentSheet
let onlineAttempt = false,
  answerInnings,
  boardVersion = 0,
  pickVersion = 0
const time = (ts) =>
  new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
function notify(message, id = 'notice') {
  const node = $(id)
  clearTimeout(node.timer)
  node.textContent = message
  node.timer = setTimeout(() => (node.textContent = ''), 4500)
}
const error = (e) => notify(e.message || 'Please try again.', 'error')
const stadium = createStadium({ $, icon, read, save, notify })
function theme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon')
  $('theme').title = dark ? 'Light mode' : 'Dark mode'
  $('theme').setAttribute('aria-label', $('theme').title)
}
theme(read('kb-dark', matchMedia('(prefers-color-scheme: dark)').matches))
$('theme').onclick = () => {
  const dark = document.documentElement.dataset.theme !== 'dark'
  theme(dark)
  save('kb-dark', dark)
}

async function request(url, data, auth = false) {
  const token = auth && user?.token
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (data) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(url, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw Error('Connection unavailable. Please try again.')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    if (response.status === 401 && token && token === user?.token) setUser(null)
    throw Error(result?.error || 'The server could not complete this request.')
  }
  return result
}
function setUser(value) {
  user = value
  save('user', value, true)
  picks = []
  pickVersion++
  $('login').querySelector('span').textContent = user ? 'Sign out' : 'Sign in'
  $('login').title = user ? 'Sign out ' + user.user.name : 'Sign in'
  $('my-picks').hidden = !user
  renderNext()
  board(boardRows)
  if (user && connected) loadPicks().catch(error)
}
function signIn() {
  dialog.querySelector('output').textContent = ''
  dialog.showModal()
}
$('login').onclick = async () => {
  if (!user) return signIn()
  $('login').disabled = true
  try {
    await request('/api/auth/logout', {}, true)
    notify('Signed out.')
  } catch {
    notify('Signed out on this device. The server session may last until expiry.', 'error')
  } finally {
    setUser(null)
    $('login').disabled = false
  }
}
$('close').onclick = () => dialog.close()
dialog.onclose = () => $('auth').reset()
$('auth').onsubmit = async (e) => {
  e.preventDefault()
  const mode = e.submitter.value
  const output = dialog.querySelector('output')
  if (mode === 'signup' && !$('name').value.trim()) {
    output.textContent = 'Choose a display name to create an account.'
    return $('name').focus()
  }
  all('#auth button').forEach((b) => (b.disabled = true))
  output.textContent = ''
  try {
    const result = await request('/api/auth/' + mode, {
      name: $('name').value,
      email: $('email').value,
      password: $('password').value,
    })
    setUser(result)
    dialog.close()
    notify('Signed in as ' + result.user.name)
  } catch (err) {
    output.textContent = err.message
  } finally {
    all('#auth button').forEach((b) => (b.disabled = false))
  }
}

function sheet(title, content, id) {
  currentSheet = id
  $('sheet-title').textContent = title
  $('sheet-body').innerHTML = content
  if (!$('sheet').open) $('sheet').showModal()
}
$('dismiss').onclick = () => $('sheet').close()
$('sheet').onclose = () => (currentSheet = null)
$('results').onclick = async () => {
  sheet('Recent results', 'Loading results…', 'results')
  try {
    const { results } = await request(base + 'results')
    if (currentSheet !== 'results') return
    $('sheet-body').innerHTML =
      results
        .map(
          (x) => `<section class="result">
            <small>Match ${x.cycle} · ${esc(new Date(x.timestamp).toLocaleString())}</small>
            ${x.scores.map((t) => `<div><span>${esc(t.team)}</span><b>${t.score}/${t.wickets} (${t.overs} ov)</b></div>`).join('')}
            <strong>${esc(x.result)}</strong></section>`,
        )
        .join('') || '<p>The first match is still in progress.</p>'
  } catch (e) {
    if (currentSheet === 'results') $('sheet-body').textContent = e.message
  }
}
$('share').onclick = async () => {
  const r = last()
  const text = `Krikbuzz · Simulated T10 · Match ${r.cycle}\nMumbai Tide ${$('mumbai').textContent} vs Delhi Fire ${$('delhi').textContent}\n${$('equation').textContent} · #${r.seq}`
  try {
    if (navigator.share) await navigator.share({ text })
    else {
      await navigator.clipboard.writeText(text)
      notify('Score copied.')
    }
  } catch (e) {
    if (e.name !== 'AbortError')
      sheet('Share score', '<p>Select and copy this score.</p><pre>' + esc(text) + '</pre>', 'copy')
  }
}
function rankList(rows) {
  return (
    rows
      .map(
        (x, i) =>
          `<div class="row rank"><span>${i + 1}</span><div>${esc(x.name)}${x.userId === user?.user.id ? ' (you)' : ''}<small>${x.played} settled</small></div><b>${x.points} pts</b></div>`,
      )
      .join('') || '<p>No picks yet. Make the first prediction.</p>'
  )
}
function board(rows) {
  boardRows = rows
  $('rank').innerHTML = rankList(rows.slice(0, 5))
  if (currentSheet === 'board') $('sheet-body').innerHTML = rankList(rows)
}
$('showAll').onclick = $('leaders').onclick = () => sheet('Leaderboard', rankList(boardRows), 'board')
function showSummary(x) {
  $('summary').hidden = !x
  if (x)
    $('summary').innerHTML =
      `<h2>Innings recap</h2><p>${esc(x.team)} · ${esc(x.score)} · Match ${Math.ceil(x.innings / 2)}</p><ul>${x.highlights.map((h) => '<li>' + esc(h) + '</li>').join('')}</ul>`
}
function renderNext() {
  if (!last()) return
  const r = last()
  next =
    r.end || r.over === 10 ? { innings: r.innings + 1, over: 1 } : { innings: r.innings, over: r.over + 1 }
  const selected = picks.find((p) => p.innings === next.innings && p.over === next.over)
  const team = next.innings % 2 ? 'Mumbai Tide' : 'Delhi Fire'
  $('next').textContent = `How many runs will ${team} score in over ${next.over}?`
  $('pick').textContent = selected
    ? 'Saved · ' + selected.bucket + ' runs'
    : !connected
      ? 'Waiting to reconnect…'
      : ''
  all('#choices button').forEach((b) => {
    b.disabled = !connected || pendingPick || Boolean(selected)
    b.setAttribute('aria-pressed', String(b.textContent === selected?.bucket))
    b.title = 'Locks on the first ball of over ' + next.over
  })
}
async function loadPicks() {
  if (!user) return
  const version = ++pickVersion
  const result = await request(base + 'picks', null, true)
  if (version !== pickVersion) return
  picks = result.picks
  renderNext()
  if (currentSheet === 'picks') showPicks()
}
function showPicks() {
  sheet(
    'My predictions',
    picks
      .map(
        (p) =>
          `<div class="result"><small>Match ${Math.ceil(p.innings / 2)} · Innings ${p.innings % 2 || 2} · Over ${p.over}</small><div>${esc(p.bucket)} runs <b>${p.points === null ? 'Pending' : p.points + ' pts'}</b></div></div>`,
      )
      .join('') || '<p>No predictions yet. Pick a run range before the first ball.</p>',
    'picks',
  )
}
$('my-picks').onclick = () => {
  showPicks()
  loadPicks().catch(error)
}
all('#choices button').forEach(
  (b) =>
    (b.onclick = async () => {
      if (!user) return signIn()
      if (pendingPick || !connected) return
      const owner = user
      pendingPick = true
      renderNext()
      try {
        const pick = await request(base + 'predictions', { ...next, bucket: b.textContent }, true)
        if (user === owner) {
          ++pickVersion
          picks = [
            { ...pick, points: null },
            ...picks.filter((p) => p.innings !== pick.innings || p.over !== pick.over),
          ].slice(0, 12)
          notify('Prediction saved for over ' + pick.over + '.')
        }
      } catch (e) {
        error(e)
        loadPicks().catch(() => {})
      } finally {
        pendingPick = false
        renderNext()
      }
    }),
)

function switchView(id) {
  view = id
  all('#views button').forEach((b) => {
    const target = b.getAttribute('aria-controls')
    b.setAttribute('aria-pressed', String(target === id))
    $(target).hidden = target !== id
  })
  $('commentary').hidden = id !== 'live'
  renderView()
  if (id === 'chat') $('log').scrollTop = $('log').scrollHeight
}
all('#views button').forEach((b) => (b.onclick = () => switchView(b.getAttribute('aria-controls'))))
$('home').onclick = () => {
  switchView('live')
  window.scrollTo(0, 0)
}
$('switch').onclick = () => {
  previous = !previous
  renderView()
}
$('filter').onchange = () => {
  $('feed').scrollTop = 0
  renderFeed()
}
document.querySelector('.centre').onclick = (e) => {
  const b = e.target.closest('[data-player]')
  if (b)
    sheet(
      b.dataset.player,
      playerDetails(innings(Number(b.dataset.innings)), b.dataset.role, b.dataset.player),
      'player',
    )
}

$('feed').addEventListener('click', (e) => {
  const row = e.target.closest('.replay-ball')?.closest('[data-seq]')
  if (!row) return
  const delivery = balls.find((x) => x.seq === Number(row.dataset.seq))
  if (delivery) stadium.replay(delivery)
})

function renderFeed() {
  if (!last() || view !== 'live') return
  const kind = $('filter').value
  const rows = innings(last().innings)
    .filter(
      (x) =>
        kind === 'all' ||
        (kind === 'key' && (x.wicket || x.batterRuns >= 4)) ||
        (kind === 'boundary' && x.batterRuns >= 4) ||
        (kind === 'out' && x.wicket),
    )
    .reverse()
  const feed = $('feed')
  feed.classList.remove('loading')
  const offset = feed.scrollTop,
    height = feed.scrollHeight
  // Reuse already visible rows as new deliveries arrive.
  if (
    feed.lastElementChild &&
    rows.length &&
    feed.lastElementChild.dataset.seq === String(rows.at(-1).seq) &&
    feed.dataset.filter === kind &&
    feed.dataset.innings === String(last().innings)
  ) {
    const seq = Number(feed.firstElementChild.dataset.seq)
    feed.insertAdjacentHTML(
      'afterbegin',
      rows
        .filter((x) => x.seq > seq)
        .map(feedRow)
        .join(''),
    )
  } else {
    feed.innerHTML =
      rows.map(feedRow).join('') || '<p class="padded">No matching deliveries in this innings yet.</p>'
  }
  feed.dataset.filter = kind
  feed.dataset.innings = last().innings
  feed.scrollTop = offset && offset + feed.scrollHeight - height
}
function renderView() {
  if (!last() || view === 'chat') return
  const rows = innings(last().innings)
  // A ball update must not discard keyboard focus on a player.
  const focused = document.activeElement?.dataset?.player
  if (view === 'live') {
    $('players').classList.remove('loading')
    $('players').innerHTML = players(rows)
    renderFeed()
  } else if (view === 'card') {
    const prior = innings(last().innings - 1)
    if (!prior.length) previous = false
    $('switch').disabled = !prior.length
    $('switch').textContent = previous ? 'Latest innings' : 'Previous innings'
    const active = previous ? prior : rows
    $('full').innerHTML = scorecard(active)
  } else $('stats').innerHTML = analysis(rows)
  if (focused)
    (
      all('#' + view + ' .player').find((b) => b.dataset.player === focused) ||
      document.querySelector('#views [aria-pressed=true]')
    ).focus({ preventScroll: true })
}

function team(id, r, active) {
  $(id).textContent = r ? r.score + '/' + r.wickets : 'Yet to bat'
  $(id).classList.toggle('waiting', !r)
  $(id + 'Overs').textContent = r ? r.overs + ' / 10 ov' : '2nd innings'
  $(id).parentElement.classList.toggle('batting', active)
}
function render() {
  const r = last()
  if (!r) return
  stadium.synchronize(r, connected)
  $('ticker-meta').textContent = 'Latest delivery · ' + (r.over - 1) + '.' + r.delivery + ' · #' + r.seq
  $('ticker-line').textContent = r.commentary || r.bowler + ' to ' + r.batter
  $('score').classList.remove('pending')
  $('share').disabled = false
  $('fixture').textContent = 'Match ' + r.cycle
  $('time').textContent = 'Updated ' + time(r.timestamp)
  const defending = r.target && innings(r.innings - 1).at(-1)
  team('mumbai', r.target ? defending : r, !r.target && !r.end)
  team('delhi', r.target ? r : null, !!r.target && !r.end)
  const remaining = 60 - r.legalBalls
  const required = r.target - r.score
  const need = r.target && !r.end
  const note =
    r.result ||
    (r.end
      ? 'Delhi Fire need ' + (r.score + 1) + ' to win'
      : need
        ? `Delhi Fire need ${required} run${required === 1 ? '' : 's'} from ${remaining} ball${remaining === 1 ? '' : 's'}`
        : 'Mumbai Tide batting first')
  $('equation').textContent = note + (r.freeHit && !r.end ? ' · Free hit' : '')
  $('rates').innerHTML =
    `<span title="Current run rate">CRR <b>${r.runRate.toFixed(2)}</b></span>` +
    (need
      ? `<span title="Required run rate">RRR <b>${((6 * required) / remaining).toFixed(2)}</b></span>`
      : `<span>Balls left <b>${r.end ? 0 : remaining}</b></span>`)
  const rows = innings(r.innings).filter((x) => x.over === r.over)
  $('over').textContent = 'Over ' + r.over
  $('badges').innerHTML =
    rows.map(badge).join('') +
    (r.end ? '' : '<span class="ball empty"></span>'.repeat(6 - rows.filter((x) => x.legal).length))
  $('overRuns').textContent = r.overRuns + ' run' + (r.overRuns === 1 ? '' : 's')
  if (answerInnings && answerInnings !== r.innings) {
    $('answer').textContent = 'New innings. Ask a question about ' + r.team + '.'
    answerInnings = null
  }
  renderView()
  renderNext()
}

function chat(x) {
  const log = $('log')
  const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 50
  const row = document.createElement('div')
  row.className = 'row'
  row.innerHTML = '<b>' + esc(x.name) + '</b><span>' + esc(x.text) + '</span>'
  log.append(row)
  if (log.children.length > 100) log.firstChild.remove()
  if (follow) log.scrollTop = log.scrollHeight
}
$('talk').onsubmit = async (e) => {
  e.preventDefault()
  if (!user) return signIn()
  const field = $('talk').querySelector('input')
  const text = field.value.trim()
  if (!text) return error(Error('Enter a message.'))
  if (!connected) return error(Error('Wait for chat to reconnect.'))
  const submit = $('talk').querySelector('button')
  submit.disabled = true
  try {
    await request(base + 'chat', { text }, true)
    if (field.value.trim() === text) field.value = ''
  } catch (e) {
    error(e)
  } finally {
    submit.disabled = false
  }
}
function askQuestion(q) {
  $('ask').querySelector('input').value = q
  $('ask').requestSubmit()
}
all('.chip').forEach((b) => (b.onclick = () => askQuestion(b.textContent)))
$('ask').onsubmit = async (e) => {
  e.preventDefault()
  const field = $('ask').querySelector('input')
  const question = field.value.trim()
  if (!question || $('ask').getAttribute('aria-busy') === 'true') return
  $('answer').textContent = 'Checking deliveries…'
  $('ask').setAttribute('aria-busy', 'true')
  all('.chip,#ask button').forEach((b) => (b.disabled = true))
  try {
    const result = await request(base + 'ask', { question })
    answerInnings = result.innings
    $('answer').textContent =
      result.innings === last()?.innings
        ? result.answer
        : 'The innings changed. Ask again for the new score.'
    if (field.value.trim() === question) field.value = ''
  } catch (e) {
    $('answer').textContent = e.message
  } finally {
    $('ask').setAttribute('aria-busy', 'false')
    all('.chip,#ask button').forEach((b) => (b.disabled = false))
  }
}
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
if (Speech && window.isSecureContext) {
  $('voice').hidden = false
  $('voice').onclick = () => {
    const rec = new Speech()
    rec.lang = 'en-IN'
    rec.onstart = () => {
      $('voice').disabled = true
      $('answer').textContent = 'Listening…'
    }
    rec.onend = () => {
      $('voice').disabled = false
      if ($('answer').textContent === 'Listening…')
        $('answer').textContent = 'No speech detected. Try typing your question.'
    }
    rec.onerror = () => ($('answer').textContent = 'Voice unavailable. Type your question instead.')
    rec.onresult = (e) => askQuestion(e.results[0][0].transcript)
    try {
      rec.start()
    } catch {
      rec.onerror()
    }
  }
}
function alertState(on) {
  const b = $('alerts')
  b.title = on ? 'Turn off wicket alerts' : 'Turn on wicket alerts'
  b.setAttribute('aria-label', b.title)
  b.setAttribute('aria-pressed', String(on))
  b.disabled = false
}
async function setupPush(key) {
  if (!key || !('PushManager' in window) || !('serviceWorker' in navigator) || !window.isSecureContext)
    return
  const manager = (await navigator.serviceWorker.ready).pushManager
  const existing = await manager.getSubscription()
  $('alerts').hidden = false
  alertState(!!existing)
  $('alerts').onclick = async () => {
    if (!user) return signIn()
    $('alerts').disabled = true
    try {
      const old = await manager.getSubscription()
      if (!connected) throw Error('Wait for the match to reconnect.')
      const sub = old || (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
      liveSocket.send(
        JSON.stringify({ type: 'alerts', token: user.token, enabled: !old, subscription: sub.toJSON() }),
      )
      if (old) await old.unsubscribe()
    } catch (e) {
      $('alerts').disabled = false
      error(Error('Could not change wicket alerts. Check your connection and notification permissions.'))
    }
  }
}
function cache() {
  clearTimeout(cacheTimer)
  if (balls.length) save('kb-score', balls)
}
function persistSoon() {
  clearTimeout(cacheTimer)
  cacheTimer = setTimeout(cache, 240)
}
window.addEventListener('pagehide', cache)
function status(text, state = '') {
  $('status').textContent = text
  $('status').dataset.state = state
}
function retry() {
  connected = false
  stadium.synchronize(last(), false)
  clearTimeout(retryTimer)
  status('Offline', 'off')
  renderNext()
  if (!last()) {
    $('equation').textContent = 'Match unavailable. Retrying…'
    $('players').classList.remove('loading')
    $('players').innerHTML = '<p class="padded">No saved score yet. Waiting for a connection.</p>'
    $('feed').classList.remove('loading')
    $('feed').textContent = ''
  } else $('time').textContent = 'Last saved ' + time(last().timestamp)
  retryTimer = setTimeout(start, Math.min(15000, 1200 * 2 ** Math.min(4, retries++)) + Math.random() * 250)
}
function receive(event, ws, m, first) {
  const x = JSON.parse(event.data)
  if (x.type === 'ready') {
    if (x.seq !== last()?.seq) {
      balls = []
      ws.close()
      return
    }
    connected = true
    retries = 0
    status('Live', 'live')
    setupPush(m.pushKey).catch(error)
    if (!first) {
      const v = boardVersion
      request(base + 'leaderboard')
        .then((x) => {
          if (ws === liveSocket && v === boardVersion) board(x.leaderboard)
        })
        .catch(error)
    }
    loadPicks().catch(error)
    render()
    persistSoon()
  } else if (x.type === 'ball') {
    if (x.seq <= last().seq) return
    if (x.seq !== last().seq + 1) return ws.close()
    if (x.innings !== last().innings) {
      previous = false
      balls = innings(last().innings)
    }
    balls.push(x)
    if (connected) {
      render()
      persistSoon()
      if (x.wicket || x.end || x.complete || x.batterRuns >= 4)
        $('announcement').textContent =
          `${x.team} ${x.score} for ${x.wickets}, ${x.overs} overs. ${x.result || ''}`
    }
  } else if (x.type === 'commentary') {
    const found = balls.find((y) => y.seq === x.seq)
    if (found) {
      found.commentary = x.commentary
      if (x.seq === last().seq) $('ticker-line').textContent = x.commentary
      const line = document.querySelector('#feed [data-seq="' + x.seq + '"] .line')
      if (line) line.textContent = x.commentary
      persistSoon()
    }
  } else if (x.type === 'leaderboard') {
    ++boardVersion
    board(x.leaderboard)
    if (
      user &&
      picks.some(
        (p) =>
          p.points === null &&
          (p.innings < last().innings ||
            (p.innings === last().innings && (last().end || p.over <= last().over))),
      )
    )
      loadPicks().catch(error)
  } else if (x.type === 'chat') chat(x)
  else if (x.type === 'summary') showSummary(x)
  else if (x.type === 'alerts') {
    $('alerts').disabled = false
    if (x.error) return error(Error(x.error))
    alertState(x.enabled)
    notify(x.enabled ? 'Wicket alerts on.' : 'Wicket alerts off.')
  }
}
async function start() {
  if (onlineAttempt || connected) return
  clearTimeout(retryTimer)
  onlineAttempt = true
  try {
    let first = !last()
    let [m] = await request('/api/matches' + (first ? '?view=centre' : '?since=' + last().seq))
    // A local restart may have replaced the journal. Compare the cached
    // delivery, not only its sequence number, before accepting a cursor.
    if (
      !first &&
      (last().seq > m.state.seq ||
        last().innings < m.state.innings - 1 ||
        last().timestamp !== m.cursorTime)
    ) {
      ;[m] = await request('/api/matches?view=centre')
      first = true
    }
    if (first) {
      balls = m.balls
      board(m.leaderboard)
      $('feed').replaceChildren()
      render()
    } else {
      // Refresh delayed lines without moving the durable delivery cursor.
      const pending = balls.find((x) => !x.commentary)
      if (pending) {
        const data = await request(base + 'balls?since=' + (pending.seq - 1))
        for (const b of data.balls) {
          const cached = balls.find((y) => y.seq === b.seq)
          if (cached && b.commentary) cached.commentary = b.commentary
        }
        $('feed').replaceChildren()
      }
    }
    showSummary(m.summary)
    $('privacy').hidden = !m.ai
    $('privacy').textContent = m.ai ? 'Groq may process display names, questions and chat.' : ''
    $('log').replaceChildren()
    m.chat.forEach(chat)
    status('Syncing')
    const ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        '/ws?matchId=demo&since=' +
        last().seq,
    )
    liveSocket = ws
    const timer = setTimeout(() => {
      if (!connected) ws.close()
    }, 15000)
    ws.onclose = () => {
      clearTimeout(timer)
      if (ws === liveSocket) {
        liveSocket = null
        onlineAttempt = false
        retry()
      }
    }
    ws.onmessage = (e) => {
      if (ws === liveSocket) receive(e, ws, m, first)
    }
  } catch {
    onlineAttempt = false
    retry()
  }
}
window.addEventListener('online', start)
window.addEventListener('offline', () => {
  if (liveSocket) liveSocket.close()
  else if (!onlineAttempt) retry()
})
setUser(user)
render()
start()
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => notify('Offline reload unavailable.', 'error'))
