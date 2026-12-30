// All statistics are derived from the same ordered innings as the live feed.
export const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  )
export const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`
const sum = (rows, key) => rows.reduce((a, x) => a + Number(x[key]), 0)
const overs = (n) => Math.floor(n / 6) + '.' + (n % 6)
const rate = (runs, n, factor) => (n ? ((factor * runs) / n).toFixed(2) : '–')
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

function dismissal(x) {
  if (x.dismissal === 'lbw') return 'LBW'
  if (x.dismissal === 'caught') return x.fielder ? 'Caught by ' + x.fielder : 'Caught'
  if (x.dismissal === 'bowled') return 'Bowled'
  return 'Wicket'
}

export function badge(x) {
  const kind = x.wicket
    ? 'out'
    : x.batterRuns === 6
      ? 'six'
      : x.batterRuns === 4
        ? 'four'
        : x.extraType
          ? 'extra'
          : ''
  const label = x.wicket
    ? 'W'
    : ({ wide: 'Wd', 'leg-bye': 'Lb', bye: 'B', 'no-ball': 'Nb' }[x.extraType] ?? x.totalRuns)
  return `<span class="ball ${kind}" title="${esc(x.wicket ? dismissal(x) : x.extraType || count(x.totalRuns, 'run'))}">${esc(label)}</span>`
}

export function stands(rows) {
  const partnerships = [{ runs: 0, balls: 0 }]
  for (const x of rows) {
    const current = partnerships.at(-1)
    current.runs += x.totalRuns
    current.balls += Number(x.legal)
    if (x.wicket && !x.end) partnerships.push({ runs: 0, balls: 0 })
  }
  return partnerships
}

function batLine(rows) {
  const runs = sum(rows, 'batterRuns')
  const balls = rows.filter((x) => x.extraType !== 'wide').length
  return [
    runs,
    balls,
    ...[4, 6].map((n) => rows.filter((x) => x.batterRuns === n).length),
    rate(runs, balls, 100),
  ]
}

function bowlLine(rows) {
  const legal = sum(rows, 'legal')
  const charged = rows.filter((x) => !['bye', 'leg-bye'].includes(x.extraType))
  const runs = sum(charged, 'totalRuns')
  const maidens = rows.filter(
    (x) => x.complete && !charged.some((y) => y.over === x.over && y.totalRuns),
  ).length
  return [overs(legal), maidens, runs, sum(rows, 'wicket'), rate(runs, legal, 6)]
}

function table(rows, batting, live) {
  const r = rows.at(-1)
  const key = batting ? 'batter' : 'bowler'
  const names = live
    ? batting
      ? r.pair
      : [r.bowler]
    : [...new Set(rows.flatMap((x) => (batting ? [x.batter, ...x.pair] : [x.bowler])))]
  const heads = batting ? ['R', 'B', '4s', '6s', 'SR'] : ['O', 'M', 'R', 'W', 'Econ']
  const label = batting ? 'Batting' : 'Bowling'
  return `<table aria-label="${label}">
      <thead><tr><th scope="col">${label}</th>${heads.map((h) => '<th scope="col">' + h + '</th>').join('')}</tr></thead>
      <tbody>${names
        .map((n) => {
          const mine = rows.filter((x) => x[key] === n)
          const values = batting ? batLine(mine) : bowlLine(mine)
          const active = batting && n === r.pair[0]
          const marker = active ? icon('bat') : !batting && live ? icon('ball') : ''
          const out = batting && mine.find((x) => x.wicket)
          return `<tr><th scope="row"><button class="player" data-player="${esc(n)}" data-role="${key}" data-innings="${r.innings}">${esc(n)}${marker}${active ? '<span class="sr"> on strike</span>' : ''}</button>${out ? '<small>' + esc(dismissal(out)) + '</small>' : ''}</th>${values.map((v) => '<td>' + v + '</td>').join('')}</tr>`
        })
        .join('')}</tbody></table>`
}

export function players(rows) {
  const r = rows.at(-1)
  if (r.end)
    return `<div class="padded"><h2>${esc(r.result || 'Innings complete')}</h2><p>${esc(r.team)} finished on ${r.score}/${r.wickets} in ${r.overs} overs.</p></div>`
  const stand = stands(rows).at(-1)
  return (
    table(rows, true, true) +
    table(rows, false, true) +
    `<div class="partnership"><span>Partnership <b>${stand.runs} (${stand.balls})</b></span><span>Extras <b>${sum(rows, 'extraRuns')}</b></span></div>`
  )
}

export function playerDetails(rows, key, name) {
  const mine = rows.filter((r) => r[key] === name)
  const batting = key === 'batter'
  const labels = batting
    ? ['Runs', 'Balls faced', 'Fours', 'Sixes', 'Strike rate']
    : ['Overs', 'Maidens', 'Runs conceded', 'Wickets', 'Economy']
  const values = batting ? batLine(mine) : bowlLine(mine)
  return `<p>${batting ? 'Batting' : 'Bowling'} · ${esc(rows.at(-1).team)} innings · Through #${rows.at(-1).seq}</p>
        <dl>${labels.map((label, i) => `<div><dt>${label}</dt><dd>${values[i]}</dd></div>`).join('')}</dl>
        <h3>Deliveries</h3><div class="ball-list">${mine.map(badge).join('') || 'Yet to face a delivery'}</div>`
}

export function scorecard(rows) {
  const r = rows.at(-1)
  if (!r) return '<p class="padded">This innings is unavailable.</p>'
  return (
    `<h2 class="innings-title">${esc(r.team)} · ${r.score}/${r.wickets} (${r.overs} ov)</h2>` +
    table(rows, true, false) +
    `<div class="partnership">Extras <b>${sum(rows, 'extraRuns')}</b></div>` +
    table(rows, false, false) +
    `<div class="padded"><h3>Fall of wickets</h3>${
      rows
        .filter((x) => x.wicket)
        .map(
          (x) =>
            `<div class="fall"><b>${x.score}/${x.wickets}</b> ${esc(x.batter)} · ${esc(dismissal(x))} <small>${x.overs} ov</small></div>`,
        )
        .join('') || 'None yet'
    }
        <h3>Partnerships</h3>${stands(rows)
          .map((s) => s.runs + ' (' + s.balls + ')')
          .join(' &nbsp;·&nbsp; ')}</div>`
  )
}

export function analysis(rows) {
  const r = rows.at(-1)
  const groups = Array.from({ length: r.over }, (_, i) => rows.filter((x) => x.over === i + 1))
  const high = Math.max(1, ...groups.map((g) => g.at(-1).overRuns))
  const boundaries = rows.filter((x) => x.batterRuns >= 4)
  return `<div class="padded"><h2>Runs per over</h2><p>${esc(r.team)} · ${r.overs} overs</p>
        <div class="chart">${Array.from({ length: 10 }, (_, i) => {
          const end = groups[i]?.at(-1)
          return `<div class="bar"><b>${end?.overRuns ?? ''}</b><svg viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true">
            ${end ? `<rect x="0" y="${100 - (end.overRuns / high) * 100}" width="20" height="${(end.overRuns / high) * 100}" rx="2" class="${end.complete || end.end ? 'done' : 'progress'}"/>` : ''}</svg><span>${i + 1}</span></div>`
        }).join('')}</div><small>Overs 1–10 · Teal marks an over in progress.</small>
        <dl><div><dt>Boundary runs</dt><dd>${sum(boundaries, 'batterRuns')} from ${boundaries.length + ' ' + (boundaries.length === 1 ? 'boundary' : 'boundaries')}</dd></div>
        <div><dt>Dot balls (incl. wickets)</dt><dd>${rows.filter((x) => x.legal && !x.totalRuns).length}</dd></div>
        <div><dt>Best partnership</dt><dd>${Math.max(...stands(rows).map((s) => s.runs))} runs</dd></div></dl>
        <h3>Over breakdown</h3>${groups
          .reverse()
          .map(
            (g) =>
              `<div class="over-detail"><b>Ov ${g[0].over}</b><div class="ball-list">${g.map(badge).join('')}</div><span>${g.at(-1).overRuns} runs · ${sum(g, 'wicket')} w</span></div>`,
          )
          .join('')}</div>`
}

export function feedRow(x) {
  const text =
    x.commentary ||
    `${x.bowler} to ${x.batter} · ${x.wicket ? dismissal(x) : x.extraType || count(x.totalRuns, 'run')}`
  return `<div class="row" data-seq="${x.seq}"><div class="position">${x.over - 1}.${x.delivery}<small>#${x.seq}</small></div>
        ${badge(x)}<div><span class="line">${esc(text)}</span>${x.complete ? `<small>End of over ${x.over} · ${count(x.overRuns, 'run')}</small>` : ''}</div>
        <button type="button" class="replay-ball" title="Replay delivery" aria-label="Replay ${x.over - 1}.${x.delivery} · ${esc(x.wicket ? dismissal(x) : x.extraType || count(x.totalRuns, 'run'))} · #${x.seq}">${icon('play')}</button></div>`
}
