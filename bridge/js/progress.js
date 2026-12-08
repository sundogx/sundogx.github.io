// ======================= Your progress (feature: progress) =======================
// One window that answers "am I getting better, and did I practise today?":
// - a daily goal (answers in the practice screens plus boards finished), today's count, the streak of days the goal
//   was met and the last four weeks as a calendar;
// - every skill week by week over the last 8 weeks: the share right this week, the change against the 7 weeks before
//   it, and a bar per week. At the table (your History boards, judged double dummy as in "Where the IMPs went"):
//   the contract against par, declarer play, defence, the opening lead. In the practice screens: each screen's
//   answers, logged by progLog (js/stats.js) from the day this feature arrived.
// Each row has a Practise button to the matching screen. Opened from the home page's Review group, Options and
// History. Loaded after the page (index.html's perf15 loader); uses stats.js, leaks.js and app.js helpers at run time.

const Progress = {
  WEEKS: 8,
  GOALS: [5, 10, 20, 30, 50],
  // [key, label, where to practise: [function name, Your mistakes kind]]
  TABLE: [
    ['contract', 'Contracts (against par)', ['startDrills', 'bid']],
    ['pdecl', 'Declarer play', ['startDrills', 'decl']],
    ['pdef', 'Defence', ['startDrills', 'def']],
    ['plead', 'Opening lead', ['startDrills', 'lead']],
  ],
  SCREENS: [
    ['bid', 'Bidding practice', ['startBidPractice']], ['conv', 'Conventions', ['startConventions']],
    ['fc', 'What do you bid?', ['startFlashcards']], ['mist', 'Your mistakes', ['startDrills']],
    ['lead', 'Lead practice', ['startLeadTrainer']], ['count', 'Counting practice', ['startCounting']],
    ['def', 'Defence practice', ['startDefence']], ['decl', 'Declarer practice', ['startDeclarer']],
    ['score', 'Scoring', ['startScoring']], ['eval', 'Hand evaluation', ['startHandEval']], // feature: handeval
  ],
};

const progDayMs = 864e5;
// local midnight of a 'YYYY-MM-DD' key, and the key's day number (days since 1970 in local time; DST-proof)
const progKeyNum = k => { const [y, m, d] = k.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / progDayMs); };
const progNum = t => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / progDayMs); };
const progNumKey = n => new Date(n * progDayMs).toISOString().slice(0, 10);

// how one History board counts for each table skill: { skill: right (bool) }, only for what can be judged yet
Progress.boardMarks = function (r) {
  const out = {};
  if (r.par && typeof Leaks !== 'undefined') out.contract = !Leaks.bid(r);
  const rv = r.rv;
  if (rv && typeof Leaks !== 'undefined' && rv.v === Leaks.V && r.h.contract) {
    if (r.role === 'declarer') out.pdecl = !(rv.decl > 0);
    if (r.role === 'defender') {
      out.pdef = !(rv.def > 0);
      const t0 = r.h.tricks && r.h.tricks[0], first = t0 && t0.cards && t0.cards[0];
      if (first && first.seat === r.seat) out.plead = !(rv.lead > 0);
    }
  }
  return out;
};

// all the numbers the window shows, for "today" = day number `now` (pure: the Node test calls it)
// d: progData(); boards: History records; returns { goal, today, streak, best, cal: [{n, c}], skills: { key: weeks[] } }
Progress.compute = function (d, boards, now) {
  const W = Progress.WEEKS, act = new Map(), skills = {};
  const cell = (k, w) => { const a = skills[k] || (skills[k] = Array.from({ length: W }, () => [0, 0])); return a[w]; };
  for (const [key, e] of Object.entries(d.days || {})) {
    if (!/^\d{4}-\d\d-\d\d$/.test(key) || !e || typeof e !== 'object') continue;
    const n = progKeyNum(key), w = Math.floor((now - n) / 7);
    for (const [k, c] of Object.entries(e)) {
      if (!Array.isArray(c)) continue;
      if (!PROG_NOACT[k]) act.set(n, (act.get(n) || 0) + (c[1] | 0));
      if (w >= 0 && w < W) { const x = cell(k, w); x[0] += c[0] | 0; x[1] += c[1] | 0; }
    }
  }
  for (const r of boards) {
    const n = progNum(r.date), w = Math.floor((now - n) / 7);
    act.set(n, (act.get(n) || 0) + 1);
    if (w < 0 || w >= W) continue;
    const m = Progress.boardMarks(r);
    for (const k in m) { const x = cell(k, w); x[1]++; if (m[k]) x[0]++; }
  }
  const goal = d.goal, met = n => (act.get(n) || 0) >= goal;
  let streak = 0;
  for (let n = met(now) ? now : now - 1; met(n); n--) streak++;
  let best = 0, run = 0, prev = null;
  for (const n of [...act.keys()].sort((a, b) => a - b)) {
    if (!met(n)) { run = 0; prev = n; continue; }
    run = prev === n - 1 && run ? run + 1 : 1; prev = n; best = Math.max(best, run);
  }
  const cal = [];
  for (let n = now - 27; n <= now; n++) cal.push({ n, c: act.get(n) || 0 });
  return { goal, today: act.get(now) || 0, streak, best, cal, skills };
};

// this week against the 7 weeks before: { pct, n, prevPct, prevN, change } (pct null when nothing this week)
Progress.trend = function (weeks) {
  const [a, b] = weeks[0], prev = weeks.slice(1).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]);
  const pct = b ? Math.round(100 * a / b) : null, prevPct = prev[1] ? Math.round(100 * prev[0] / prev[1]) : null;
  // a change is shown only with enough answers on both sides to mean something
  const change = pct !== null && prevPct !== null && b >= 3 && prev[1] >= 3 ? pct - prevPct : null;
  return { pct, n: b, prevPct, prevN: prev[1], change };
};

const progPct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
// 8 bars, oldest left; the bar's height is the share right that week, an empty week is a dot on the base line
function progBarsSVG(weeks, label) {
  const W = Progress.WEEKS, bw = 8, gap = 3, H = 26;
  const bars = weeks.slice().reverse().map(([a, b], i) => {
    const x = i * (bw + gap);
    if (!b) return `<rect class="pg-none" x="${x}" y="${H - 2}" width="${bw}" height="2"/>`;
    const h = Math.max(2, Math.round((H - 2) * a / b));
    return `<rect class="${i === W - 1 ? 'pg-now' : 'pg-bar'}" x="${x}" y="${H - h}" width="${bw}" height="${h}"><title>${progWeekName(W - 1 - i)}: ${a} of ${b}</title></rect>`;
  }).join('');
  const text = weeks.slice().reverse().map(([a, b], i) => `${progWeekName(W - 1 - i)} ${b ? progPct(a, b) : 'none'}`).join(', ');
  return `<svg class="pgbars" viewBox="0 0 ${W * (bw + gap) - gap} ${H}" width="${W * (bw + gap) - gap}" height="${H}" role="img" aria-label="${esc(label)} by week: ${text}">${bars}</svg>`;
}
const progWeekName = w => w === 0 ? 'this week' : w === 1 ? 'last week' : `${w} weeks ago`;

function progRowsHTML(list, skills, empty) {
  const rows = list.map(([k, label, go]) => {
    const weeks = skills[k] || Array.from({ length: Progress.WEEKS }, () => [0, 0]);
    if (!weeks.some(x => x[1])) return '';
    const t = Progress.trend(weeks);
    const ch = t.change === null ? '<span class="note">–</span>'
      : t.change > 0 ? `<span class="pg-up" title="Up from ${t.prevPct}% (${t.prevN}) in the 7 weeks before">▲ ${t.change}</span>`
      : t.change < 0 ? `<span class="pg-down" title="Down from ${t.prevPct}% (${t.prevN}) in the 7 weeks before">▼ ${-t.change}</span>`
      : `<span class="note" title="The same as the 7 weeks before">= 0</span>`;
    const chText = t.change === null ? 'no change to show' : t.change > 0 ? `up ${t.change} points` : t.change < 0 ? `down ${-t.change} points` : 'no change';
    return `<tr><th scope="row">${label}</th><td>${progBarsSVG(weeks, label)}</td>
      <td class="num">${t.pct === null ? '<span class="note">–</span>' : `${t.pct}%<span class="note pg-n"> (${t.n})</span>`}</td>
      <td class="num" aria-label="${chText}">${ch}</td>
      <td><button class="lnk" data-proggo="${go[0]}"${go[1] ? ` data-progkind="${go[1]}"` : ''} aria-label="Practise: ${esc(label)}">Practise</button></td></tr>`;
  }).join('');
  return rows ? `<table class="reslist pgtab"><tr><th>Skill</th><th>8 weeks</th><th class="num">7 days</th><th class="num">Change</th><th><span class="sr">Practise</span></th></tr>${rows}</table>`
    : `<p class="note">${empty}</p>`;
}

// perf28: one formatter, kept: toLocaleDateString with options builds a new one per call (28 calendar days took ~35 ms at
// 4x CPU, again on each 2 s refresh). Same options, same text (Intl.DateTimeFormat is what toLocaleDateString uses).
let progFmtC = null;
const progFmt = () => progFmtC || (progFmtC = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }));
Progress.html = function () {
  const d = progData(), now = progNum(Date.now()), p = Progress.compute(d, Stats.list, now);
  const fmt = n => progFmt().format(new Date(n * progDayMs));
  const metDays = p.cal.filter(x => x.c >= p.goal).length;
  const first = new Date(p.cal[0].n * progDayMs).getUTCDay(), lead = (first + 6) % 7; // Monday first
  const cal = Array.from({ length: lead }, () => '<i class="pgc pad"></i>').join('') + p.cal.map(x =>
    `<i class="pgc ${x.c >= p.goal ? 'met' : x.c ? 'some' : ''}${x.n === now ? ' now' : ''}" title="${fmt(x.n)}: ${x.c}"></i>`).join('');
  const pct = Math.min(100, Math.round(100 * p.today / p.goal));
  const goalSel = `<select id="pgGoal" aria-label="Daily goal">${Progress.GOALS.map(g => `<option value="${g}" ${g === p.goal ? 'selected' : ''}>${g} a day</option>`).join('')}</select>`;
  const tableEmpty = Stats.list.length ? 'Your boards of the last 8 weeks are still being checked double dummy, or you haven\'t declared or defended any.' : 'Play some boards: each one is judged double dummy here.';
  return `<h3>Your progress</h3>
    <div class="pghead">
      <div class="pgtoday"><b>Today: ${p.today} of ${p.goal}</b>${p.today >= p.goal ? ' <span class="pg-up">✓ goal met</span>' : ''}
        <div class="pgmeter" role="progressbar" aria-label="Today's goal" aria-valuemin="0" aria-valuemax="${p.goal}" aria-valuenow="${Math.min(p.today, p.goal)}"><span style="width:${pct}%"></span></div>
        <div class="note">Streak: <b>${p.streak} day${p.streak === 1 ? '' : 's'}</b> · best ${p.best}</div>
        <label class="row note" style="gap:6px;margin-top:6px">Daily goal ${goalSel}</label></div>
      <div class="pgcalw"><div class="note">Last 4 weeks</div><div class="pgcal" role="img" aria-label="Goal met on ${metDays} of the last 28 days">${cal}</div></div>
    </div>
    <p class="note">The goal counts answers in the practice screens and boards played. The streak is the days in a row you met it (today counts once you meet it).</p>
    <h4 class="pgh">At the table</h4>
    ${progRowsHTML(Progress.TABLE, p.skills, tableEmpty)}
    <p class="note">Your boards in History, judged double dummy: the contract right when it loses nothing against par; the play right when your cards gave no trick away.</p>
    <h4 class="pgh">Practice screens</h4>
    ${progRowsHTML(Progress.SCREENS, p.skills, 'Answers in the practice screens show here from today on.')}
    <p class="note">7 days: the share right in the last 7 days (answers in brackets). Change: in points, against the 7 weeks before. Kept in this browser only.</p>`;
};

Progress.show = async function () {
  if (typeof Stats !== 'undefined') await Stats.open();
  const html = redSym(Progress.html());
  const m = modal(html);
  m.querySelector('.box').classList.add('pgbox');
  Progress.sig = html;
  Progress.wire(m);
  // the table rows fill in as History's boards are checked (leaks.js does that while this or History is open)
  if (typeof Leaks !== 'undefined') Leaks.box = m;
  clearInterval(Progress.timer);
  Progress.timer = setInterval(() => {
    if (!m.isConnected) { clearInterval(Progress.timer); return; }
    const a = document.activeElement;
    if (a && a.tagName === 'SELECT' && m.contains(a)) return; // not while the goal list may be open
    const html = redSym(Progress.html()); if (html === Progress.sig) return;
    Progress.sig = html;
    const box = m.querySelector('.box'), top = box.querySelector('.mtop'), f = a && m.contains(a) && a.dataset ? a.dataset.proggo : '';
    box.innerHTML = ''; if (top) box.appendChild(top);
    box.insertAdjacentHTML('beforeend', html.replace(/^(\s*)<h3([ >][\s\S]*?)<\/h3>/, '$1<h2$2</h2>')); // as modal() does
    Progress.wire(m);
    if (f) { const b = box.querySelector(`[data-proggo="${f}"]`); if (b) b.focus({ preventScroll: true }); }
  }, 2000);
};
Progress.wire = function (m) {
  const sel = m.querySelector('#pgGoal'); if (!sel) return;
  sel.addEventListener('change', () => {
    const d = progData(); d.goal = +sel.value || 10; Local.set(PROG_KEY, d);
    Progress.homeChip();
    Progress.show().then(() => { const s = document.getElementById('pgGoal'); if (s) s.focus(); });
  });
};

// the home page's button in the Review group: "Your progress" with today's count against the goal (js/stats.js draws it)
Progress.homeChip = () => progHomeChip();

window.showProgress = () => Progress.show();
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('[data-progress]')) { Progress.show(); return; }
  const go = e.target.closest('[data-proggo]'); if (!go) return;
  const name = go.dataset.proggo, fn = window[name];
  if (go.dataset.progkind) try { localStorage.setItem('bridge-dr-kind', go.dataset.progkind); } catch (er) { }
  if (typeof fn !== 'function' && typeof window.lazyOpen !== 'function') return;
  closeModal();
  // a screen whose file hasn't run yet (index.html's perf15 loader) opens once it has
  if (typeof window.lazyOpen === 'function') window.lazyOpen(name); else if (typeof fn === 'function') fn();
});
// The session's first date format loads the browser's date data (~29 ms at 4x CPU, perf28): done once in idle time
// after this file loads, so opening the window doesn't pay it. /* feature: convworker29 */
setTimeout(() => { const f = () => { try { progFmt().format(0); } catch (e) { } }; if (typeof requestIdleCallback === 'function') requestIdleCallback(f, { timeout: 5000 }); else f(); }, 1500);
