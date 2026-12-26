const $ = id => document.getElementById(id),
    base = '/api/matches/demo/',
    all = s => [...document.querySelectorAll(s)]
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
let balls = JSON.parse(localStorage.balls || '[]'),
    user = JSON.parse(sessionStorage.user || 'null'),
    next, connected = false,
    previous = false
const last = () => balls.at(-1),
    dialog = document.querySelector('dialog')

function error(e) {
    $('error').textContent = e.message;
    setTimeout(() => $('error').textContent = '', 4500)
}
async function request(url, data) {
    let r = await fetch(url, data ? {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + user?.token
        },
        body: JSON.stringify(data)
    } : {})
    let result = await r.json()
    if (!r.ok) {
        if (r.status === 401 && user) {
            sessionStorage.clear();
            user = null;
            account()
        }
        throw Error(result.error)
    }
    return result
}

function account() {
    $('login').textContent = user ? 'Sign out' : 'Sign in'
}
account()
$('login').onclick = () => {
    if (user) {
        sessionStorage.clear();
        user = null;
        account();
        render()
    } else dialog.showModal()
}
$('close').onclick = () => dialog.close()
$('auth').onsubmit = async e => {
    e.preventDefault()
    try {
        user = await request('/api/auth/' + e.submitter.value, {
            name: $('name').value,
            email: $('email').value,
            password: $('password').value
        })
        sessionStorage.user = JSON.stringify(user);
        account();
        dialog.close();
        $('auth').reset();
        render()
    } catch (err) {
        document.querySelector('output').textContent = err.message
    }
}
all('nav button').forEach((b, i) => b.onclick = () => {
    all('nav button').forEach((x, j) => {
        x.classList.toggle('on', i === j);
        x.setAttribute('aria-pressed', i === j);
        $(['feed', 'card', 'chat'][j]).hidden = i !== j
    })
})

function badge(x) {
    return '<u class="' + (x.wicket ? 'out' : x.batterRuns >= 4 ? 'big' : '') + '">' + (x.wicket ? 'W' : x.extraType ? ({
        'wide': 'Wd',
        'leg-bye': 'Lb',
        'bye': 'B',
        'no-ball': 'Nb'
    })[x.extraType] : x.totalRuns) + '</u>'
}

function sum(rows, key) {
    return rows.reduce((s, x) => s + Number(x[key]), 0)
}

function scorecard(rows) {
    if (!rows.length) return
    const r = rows.at(-1)

    function table(key, heads, values) {
        return '<table><tr>' + heads.split(' ').map(h => '<th>' + h + '</th>').join('') + '</tr>' + [...new Set(rows.map(x => x[key]))].map(n => '<tr><td>' + n + '</td>' + values(rows.filter(x => x[key] === n)).map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') + '</table>'
    }
    let stands = [0]
    for (let x of rows) {
        stands[stands.length - 1] += x.totalRuns;
        if (x.wicket) stands.push(0)
    }
    const keepFocus = document.activeElement === $('switch')
    $('card').innerHTML = '<button id="switch">' + (previous ? 'Latest innings' : 'Previous innings') + '</button><h3>' + r.team + ' · ' + r.score + '/' + r.wickets + '</h3>' +
        table('batter', 'Batting R B 4s 6s', a => [sum(a, 'batterRuns'), a.filter(x => x.extraType !== 'wide').length, ...[4, 6].map(n => a.filter(x => x.batterRuns === n).length)]) +
        '<p>Extras ' + sum(rows, 'extraRuns') + '</p>' + table('bowler', 'Bowling O R W', a => [Math.floor(sum(a, 'legal') / 6) + '.' + sum(a, 'legal') % 6, sum(a.filter(x => !['bye', 'leg-bye'].includes(x.extraType)), 'totalRuns'), sum(a, 'wicket')]) +
        '<h3>Fall of wickets</h3>' + (rows.filter(x => x.wicket).map(x => x.score + '/' + x.wickets + ' · ' + x.batter + ' (' + x.overs + ')').join('<br>') || 'None yet') + '<h3>Partnerships</h3>' + stands.join(' / ') + ' runs'
    $('switch').disabled = !balls.some(x => x.innings === last().innings - 1)
    if (keepFocus) $('switch').focus({
        preventScroll: true
    })
    $('switch').onclick = () => {
        previous = !previous;
        render();
        $('switch').focus()
    }
}

function render() {
    const r = last();
    if (!r) return
    const rows = balls.filter(x => x.innings === r.innings),
        over = rows.filter(x => x.over === r.over)
    $('time').textContent = 'Updated ' + new Date(r.timestamp).toLocaleTimeString()
    $('score').innerHTML = '<span>' + r.team + '</span> &nbsp; vs &nbsp; ' + (r.target ? 'Mumbai Tide' : 'Delhi Fire') + ' · Innings ' + (r.target ? 2 : 1) + '<br><b>' + r.score + '/' + r.wickets + '</b> &nbsp; ' + r.overs + ' / 10 ov &nbsp; · &nbsp; CRR ' + r.runRate.toFixed(2) +
        '<br>' + (r.result || (r.target ? 'Need ' + (r.target - r.score) + ' from ' + (60 - r.legalBalls) + ' balls · ' : '') + (r.end ? 'Innings complete' : r.pair.join(' & ') + ' &nbsp; · &nbsp; ' + r.bowler + ' bowling'))
    $('strip').innerHTML = 'Over ' + r.over + ' &nbsp;' + over.map(badge).join('') + ' &nbsp; ' + r.overRuns + ' runs'
    let feed = $('feed'),
        old = feed.scrollHeight,
        offset = feed.scrollTop
    feed.innerHTML = balls.slice(-12).reverse().map(x => '<div class="row"><small>' + (x.over - 1) + '.' + x.delivery + '<br>#' + x.seq + '</small>' + badge(x) + '<div>' + (x.commentary ? esc(x.commentary) : x.bowler + ' to ' + x.batter + ' · ' + (x.wicket ? 'Wicket' : x.totalRuns + ' runs')) + (x.complete ? '<br><small>End of over ' + x.over + ' · ' + x.overRuns + ' runs</small>' : '') + '</div></div>').join('')
    if (offset) feed.scrollTop = offset + feed.scrollHeight - old
    scorecard(balls.filter(x => x.innings === r.innings - Number(previous)))
    next = r.end || r.over === 10 ? {
        innings: r.innings + 1,
        over: 1
    } : {
        innings: r.innings,
        over: r.over + 1
    }
    $('next').textContent = 'Match ' + Math.ceil(next.innings / 2) + ' · Innings ' + (next.innings % 2 || 2) + ' · Over ' + next.over + ' · Locks on first ball'
    $('pick').textContent = sessionStorage[user?.user.id + JSON.stringify(next)] || ''
    localStorage.balls = JSON.stringify(balls)
}
all('#choices button').forEach(b => b.onclick = async () => {
    if (!user) return dialog.showModal()
    try {
        const key = user.user.id + JSON.stringify(next);
        await request(base + 'predictions', {
            ...next,
            bucket: b.textContent
        });
        sessionStorage[key] = 'Saved · ' + b.textContent;
        render()
    } catch (e) {
        error(e)
    }
})

function board(list) {
    $('rank').innerHTML = list.map((x, i) => '<div class="row">' + (i + 1) + '. ' + esc(x.name) + '<b>' + x.points + ' pts</b></div>').join('') || 'No picks yet. Be the first.'
}

function chat(x) {
    let row = document.createElement('div');
    row.className = 'row';
    row.textContent = x.name + ' · ' + x.text;
    $('log').append(row);
    if ($('log').children.length > 100) $('log').firstChild.remove()
    $('log').scrollTop = $('log').scrollHeight
}
for (const id of ['ask', 'talk']) $(id).onsubmit = async e => {
    e.preventDefault();
    const field = $(id).querySelector('input')
    try {
        if (id === 'ask') $('answer').textContent = (await request(base + 'ask', {
            question: field.value
        })).answer
        else {
            if (!user) return dialog.showModal();
            await request(base + 'chat', {
                text: field.value
            })
        }
        field.value = ''
    } catch (e) {
        error(e)
    }
}
all('.chip').forEach(b => b.onclick = () => {
    $('ask').firstElementChild.value = b.textContent;
    $('ask').requestSubmit()
})

function retry() {
    connected = false;
    $('status').textContent = 'Offline · retrying';
    setTimeout(start, 1600)
}
async function start() {
    try {
        const [m] = await request('/api/matches')
        showSummary(m.summary)
        $('privacy').textContent = m.ai ? 'Display names, chat and questions may be processed by Groq.' : 'Local commentary and match statistics'
        $('log').replaceChildren();
        m.chat.forEach(chat)
        if (!last() || last().seq > m.state.seq) {
            balls = (await request(base + 'balls?since=' + Math.max(0, m.state.seq - 300))).balls;
            render()
        }
        $('status').textContent = 'Catching up'
        const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?matchId=demo&since=' + last().seq)
        liveSocket = ws
        ws.onclose = retry
        ws.onmessage = ({
            data
        }) => {
            const x = JSON.parse(data)
            if (x.type === 'ready') {
                connected = true;
                setupPush(m.pushKey).catch(error);
                $('status').textContent = '● Live'
                request(base + 'leaderboard').then(v => board(v.leaderboard)).catch(error)
                request(base + 'balls?since=' + Math.max(0, last().seq - 14)).then(v => {
                    for (let b of v.balls) {
                        let found = balls.find(y => y.seq === b.seq);
                        if (found && b.commentary) found.commentary = b.commentary
                    }
                    render()
                }).catch(error)
                render()
            }
            if (x.type === 'ball' && x.seq > last().seq) {
                if (x.seq !== last().seq + 1) return ws.close();
                balls.push(x);
                balls = balls.slice(-300);
                if (connected) render()
            }
            if (x.type === 'commentary') {
                let b = balls.find(y => y.seq === x.seq);
                if (b) {
                    b.commentary = x.commentary;
                    render()
                }
            }
            if (x.type === 'leaderboard') board(x.leaderboard)
            if (x.type === 'chat') chat(x)
            if (x.type === 'summary') showSummary(x)
            if (x.type === 'alerts') {
                if (x.error) return error(new Error(x.error))
                $('alerts').textContent = x.enabled ? 'Turn alerts off' : 'Wicket alerts'
            }
        }
    } catch (e) {
        retry()
    }
}
let liveSocket

function showSummary(summary) {
    if (!summary) return
    $('summary').hidden = false
    $('summary').innerHTML = '<h2>Last innings · ' + esc(summary.score) + '</h2><small>' + esc(summary.team) + ' · Match ' + Math.ceil(summary.innings / 2) + '</small><ul>' + summary.highlights.map(h => '<li>' + esc(h) + '</li>').join('') + '</ul>'
}
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
if (Speech && window.isSecureContext) {
    $('voice').hidden = false
    $('voice').onclick = () => {
        const rec = new Speech()
        rec.lang = 'en-IN'
        rec.onstart = () => {
            $('voice').textContent = 'Listening…';
            $('voice').disabled = true
        }
        rec.onend = () => {
            $('voice').textContent = 'Voice question';
            $('voice').disabled = false
        }
        rec.onerror = () => error(new Error('Voice input unavailable. Type your question instead.'))
        rec.onresult = e => {
            $('ask').firstElementChild.value = e.results[0][0].transcript
            $('ask').requestSubmit()
        }
        rec.start()
    }
}
async function setupPush(key) {
    if (!key || !('PushManager' in window) || !('serviceWorker' in navigator) || !window.isSecureContext) return
    const reg = await navigator.serviceWorker.ready
    const manager = reg.pushManager
    $('alerts').hidden = false
    $('alerts').textContent = await manager.getSubscription() ? 'Turn alerts off' : 'Wicket alerts'
    $('alerts').onclick = async () => {
        if (!user) return dialog.showModal()
        try {
            if (!connected) throw Error('Wait for the match to reconnect.')
            const old = await manager.getSubscription()
            const sub = old || await manager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: key
            })
            liveSocket.send(JSON.stringify({
                type: 'alerts',
                token: user.token,
                enabled: !old,
                subscription: sub.toJSON()
            }))
            if (old) await old.unsubscribe()
        } catch (e) {
            error(e)
        }
    }
}
render();
start()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')