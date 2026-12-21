// f2: CPU of botPlay with ROLL_HXPEN on/off over the same boards (robots in all seats), and the replay stats
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const N = +process.argv[2] || 50, seed = process.argv[3] || 'f2cost';
for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
const run = (pen) => {
  globalThis.ROLL_HXPEN = pen; let ms = 0, n = 0, mx = 0; const st0 = { ...B.botHxStats() };
  for (let g = 0; g < N; g++) {
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction); if (!ct) continue;
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct); globalThis.BOT_EXP = ['end'];
      const t0 = process.hrtime.bigint(); const card = B.botPlay(t, s); const dt = Number(process.hrtime.bigint() - t0) / 1e6;
      ms += dt; n++; if (dt > mx) mx = dt;
      applyPlay(t.play, ct, s, card);
    }
  }
  const st = B.botHxStats();
  console.log(`pen ${pen}: msCard ${(ms / n).toFixed(3)} max ${mx.toFixed(1)}  hx calls ${st.calls - st0.calls} botPlayH ${st.h - st0.h} lays ${st.lays - st0.lays} hit ${st.hit - st0.hit} ms ${(st.ms - st0.ms).toFixed(0)} (per card ${((st.ms - st0.ms) / n).toFixed(3)}) botPlayH/card ${((st.h - st0.h) / n).toFixed(1)}`);
};
for (const p of (process.argv[4] || '0,3,0,3').split(',')) run(+p);
