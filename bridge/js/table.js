// ===== Table model and actions: shared by the page (practice) and the server =====
// Plain functions over a table object; they use the globals me, toast, rid and T supplied by the app.
// ---------- table model helpers ----------
function newTable({ name, priv, local }) {
  const code = rid(5);
  return {
    id: code, name: name || 'Table ' + code, private: !!priv, local: !!local,
    createdBy: me.id, createdAt: Date.now(), updatedAt: Date.now(), version: 0,
    seats: { N: null, E: null, S: null, W: null },
    board: 0, dealer: 'N', vul: 'None', hands: null, auction: [], contract: null,
    play: { tricks: [] }, phase: 'waiting', claim: null, history: [], chat: [],
    host: me.id, locked: false, allowUndo: true, kibSee: false, friends: !!priv,
    boardLimit: 0, lastActAt: Date.now(), boardStart: null, seed: null, match: null,
  };
}
function mySeat(t = T) { return SEATS.find(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === me.id) || null; }
function playKey(t) { return `${t.id}:${t.board}:${t.play.tricks.map(tr => tr.cards.map(pc => pc.card).join('')).join('|')}`; } // identifies a position in the play
// Friends mode (online): robots' card play is worked out in a player's browser, which then receives the robot's
// cards. Strangers mode keeps every hidden card on the server, and the robots play by heuristic there.
// Only private tables can have it: at a public table a stranger's browser would be handed the robots' cards.
function friendsMode(t) { return !!t.private && (t.friends ?? true); }
function dummySeat(t) { return t.contract ? partnerOf(t.contract.declarer) : null; }
function turnSeat(t) {
  if (t.phase === 'auction') return auctionTurn(t.dealer, t.auction);
  if (t.phase === 'play') return playTurn(t.play, t.contract);
  return null;
}
function controllerOf(t, seat) {
  if (t.phase === 'play' && seat === dummySeat(t)) return t.contract.declarer;
  return seat;
}
function occupant(t, seat) { return t.seats[seat]; }
function seatLabel(t, seat) {
  const o = occupant(t, seat);
  if (!o) return 'Empty seat';
  return o.kind === 'robot' ? 'Robot' : o.name || 'Player';
}
function sysMsg(t, text) { t.chat.push({ sys: true, text, ts: Date.now() }); if (t.chat.length > 120) t.chat.splice(0, t.chat.length - 120); }
function allSeated(t) { return SEATS.every(s => t.seats[s]); }
function isHost(t = T) { return !t.local && t.host === me.id; }
function fixHost(t) {
  const humans = SEATS.map(s => t.seats[s]).filter(o => o && o.kind === 'human');
  if (!humans.some(o => o.id === t.host) && humans.length) { t.host = humans[0].id; sysMsg(t, `${humans[0].name} is now the host`); }
}

// rec (optional): a finished board (from t.history) to deal again, with its dealer and vulnerability
// ("play this deal again", online tables; never in a team match, whose deals are fixed by the seed).
const LOCAL_HISTORY = 200;
function startBoard(t, rec) {
  t.board += 1;
  t.dealer = rec ? rec.dealer : boardDealer(t.board);
  t.vul = rec ? rec.vul : boardVul(t.board);
  t.hands = rec ? structuredClone(rec.hands) : t.seed ? deal(seededRand(t.seed + ':' + t.board)) : (t.local && typeof practiceDeal === 'function' && practiceDeal(t)) || deal(); /* feature: deals */
  t.replayOf = rec ? (rec.replayOf || rec.board) : null;
  t.auction = []; t.contract = null; t.play = { tricks: [] }; t.claim = null;
  t.boardStart = Date.now(); t.lastActAt = Date.now(); t.timeUp = false;
  t.phase = 'auction';
}
function finishBoard(t, declTricks) {
  const c = t.contract;
  const sc = c ? scoreNS(c, declTricks, t.vul) : 0;
  const rec = { board: t.board, dealer: t.dealer, vul: t.vul, hands: t.hands, auction: t.auction, contract: c, tricks: t.play.tricks, declTricks: c ? declTricks : null, scoreNS: sc };
  if (t.replayOf) { // the same deal as that earlier board; vs: N-S IMPs here against N-S there
    rec.replayOf = t.replayOf;
    const o = t.history.find(h => h.board === t.replayOf);
    if (o) rec.vs = { board: o.board, imps: toImps(sc - o.scoreNS) };
  }
  // who played each seat (so totals can follow people who change seats); sub: a robot stood in for them at the end
  if (!t.local) rec.players = Object.fromEntries(SEATS.map(s => {
    const o = t.seats[s];
    return [s, !o ? null : o.kind === 'robot' ? { kind: 'robot' } : { kind: 'human', id: o.id, name: o.name, ...(t.subs && t.subs[s] ? { sub: true } : {}) }];
  }));
  if (t.local) {
    try {
      const prepared = typeof readyPracticeComparison === 'function' && readyPracticeComparison(t);
      if (prepared) rec.other = prepared;
      else {
        const { auction, contract, declTricks, scoreNS } = simulateBoard(t.hands, t.dealer, t.vul);
        rec.other = { auction, contract, declTricks, scoreNS };
      }
    } catch (e) { console.error(e); }
  }
  t.history.push(rec);
  // a practice table keeps its last LOCAL_HISTORY boards in memory (60 are saved); a long session grew it without end.
  // Online tables keep the whole record (the server's copy, team matches). The page's open hand record is an index into it.
  if (t.local && t.history.length > LOCAL_HISTORY) {
    const n = t.history.length - LOCAL_HISTORY; t.history.splice(0, n);
    if (typeof openRecord === 'number' && typeof T !== 'undefined' && t === T) openRecord = openRecord >= n ? openRecord - n : null;
  }
  t.phase = 'done'; t.claim = null;
  sysMsg(t, `Board ${t.board}: ${c ? contractText(c) + ' ' + resultText(c, declTricks) : 'passed out'}, N-S ${sc >= 0 ? '+' : ''}${sc}`);
  t.chat[t.chat.length - 1].res = t.board; // the result line (a team match holds it back from onlookers until both rooms have played the board)
}

// A robot for an empty seat. One put in during a board notes it (since): a person may have played the seat's earlier
// cards, so the other robots do not read them as a robot's (js/bots.js robotSeat).
const robotIn = t => t.phase === 'auction' || t.phase === 'play' ? { kind: 'robot', since: t.board } : { kind: 'robot' };
// ---------- actions (each validated against the freshest state) ----------
const A = {
  sit(t, seat) {
    const o = t.seats[seat];
    if (o && o.kind === 'human') return false;
    if (t.locked && t.host !== me.id) { toast('The host has locked the seats'); return false; }
    const cur = mySeat(t);
    if (cur) t.seats[cur] = null;
    t.seats[seat] = { kind: 'human', id: me.id, name: me.name || 'Player' };
    sysMsg(t, `${me.name || 'A player'} sat ${SEAT_NAME[seat]}`);
    if (allSeated(t) && t.board === 0) startBoard(t);
  },
  robot(t, seat) {
    if (t.seats[seat]) return false;
    t.seats[seat] = robotIn(t);
    if (allSeated(t) && t.board === 0) startBoard(t);
  },
  standUp(t) {
    const s = mySeat(t); if (!s) return false;
    t.seats[s] = null; sysMsg(t, `${me.name || 'A player'} left ${SEAT_NAME[s]}`);
    fixHost(t);
  },
  kick(t, seat) {
    if (t.host !== me.id || !t.seats[seat]) return false;
    const o = t.seats[seat];
    t.seats[seat] = null;
    sysMsg(t, `The host removed ${o.kind === 'robot' ? 'the robot' : o.name} from ${SEAT_NAME[seat]}`);
  },
  settings(t, patch) {
    if (t.host !== me.id) return false;
    if ('friends' in patch && !t.private) { patch = { ...patch }; delete patch.friends; if (!Object.keys(patch).length) { toast('Friends mode is only for private tables'); return false; } }
    Object.assign(t, patch);
    const on = v => v ? 'on' : 'off';
    if ('locked' in patch) sysMsg(t, `Seats ${patch.locked ? 'locked' : 'unlocked'} by the host`);
    if ('allowUndo' in patch) sysMsg(t, `Undo turned ${on(patch.allowUndo)}`);
    if ('friends' in patch) sysMsg(t, patch.friends ? 'Friends mode on: stronger robot card play (robots think in a player\'s browser, which can see their cards)' : 'Strangers mode on: robots\' cards stay on the server');
    if ('boardLimit' in patch) sysMsg(t, patch.boardLimit ? `Time limit set to ${patch.boardLimit} minutes per board` : 'Time limit removed');
    if ('kibSee' in patch) sysMsg(t, `Spectators ${patch.kibSee ? 'can' : 'can no longer'} see all hands`);
  },
  redeal(t) {
    if (t.host !== me.id || t.phase !== 'auction') return false;
    t.board -= 1; startBoard(t); sysMsg(t, `The host redealt board ${t.board}`);
  },
  call(t, seat, call, alert, robot = t.seats?.[seat]?.kind === 'robot') {
    if (t.phase !== 'auction' || auctionTurn(t.dealer, t.auction) !== seat) return false;
    if (!isLegalCall(t.dealer, t.auction, call)) return false;
    t.auction.push({ call, by: seat, robot, ...(alert ? { alert } : {}) });
    t.lastActAt = Date.now();
    if (auctionOver(t.auction)) {
      t.contract = finalContract(t.auction);
      if (!t.contract) finishBoard(t, 0); else t.phase = 'play';
    }
  },
  card(t, seat, card) {
    if (t.phase !== 'play' || t.claim || playTurn(t.play, t.contract) !== seat) return false;
    if (!legalPlays(t.hands, t.play, t.contract, seat).includes(card)) return false;
    applyPlay(t.play, t.contract, seat, card);
    t.lastActAt = Date.now();
    if (completedTricks(t.play).length === 13) finishBoard(t, tricksWon(t.play, t.contract).decl);
  },
  // A claim of n of the remaining tricks (0 concedes them all). Robot opponents answer at once (resolveRobotClaim);
  // the claimer's partner never has to agree. Not while an undo request is open (online), nor by dummy.
  claim(t, seat, n, seenLeft, askPartner) { // seenLeft: the tricks left when the claimer chose n (more tricks may have finished since)
    if (t.phase !== 'play' || t.claim || seat === dummySeat(t)) return false;
    if (t.undoReq) { toast('Answer the undo request first'); return false; }
    const left = 13 - completedTricks(t.play).length;
    if ((seenLeft != null && seenLeft !== left) || n > left) { toast('The number of tricks left changed; claim again'); return false; }
    if (!Number.isInteger(n) || n < 0) return false;
    const opp = sameSide(seat, t.contract.declarer)
      ? [nextSeat(t.contract.declarer), partnerOf(nextSeat(t.contract.declarer))]
      : [t.contract.declarer];
    // a robot's claim is also put to a human partner, so every person at the table can accept or reject it
    const pt = partnerOf(seat), po = occupant(t, pt);
    const need = askPartner && po && po.kind === 'human' ? opp.concat([pt]) : opp;
    t.claim = { by: seat, tricks: n, need, acc: {} };
    const o = occupant(t, seat);
    sysMsg(t, `${SEAT_NAME[seat]}${o && o.kind === 'robot' ? ' (robot)' : ''} claims ${n} of the remaining ${left} tricks`);
    resolveRobotClaim(t);
  },
  respond(t, seat, accept) {
    if (!t.claim || !t.claim.need.includes(seat)) return false;
    if (!accept) { sysMsg(t, `${SEAT_NAME[seat]} rejected the claim. Play continues.`); t.claim = null; return; }
    t.claim.acc[seat] = true; checkClaim(t);
  },
  // A claim can be withdrawn until it is accepted. The claimer's cards are shown only to the opponents who
  // must answer (never to the claimer's partner), so play can go on after a withdrawal or rejection as at a
  // real table: only the claimer's side is hurt by what the opponents saw.
  cancelClaim(t, seat) { if (!t.claim || t.claim.by !== seat) return false; t.claim = null; sysMsg(t, `${SEAT_NAME[seat]} withdrew the claim`); },
  chat(t, text) {
    const s = mySeat(t);
    t.chat.push({ from: me.id, name: me.name || 'Player', seat: s, text, ts: Date.now() });
    if (t.chat.length > 120) t.chat.splice(0, t.chat.length - 120);
  },
  next(t, rec) {
    if (t.phase !== 'done') return false;
    startBoard(t, rec);
    if (rec) sysMsg(t, `Board ${t.board} is board ${t.replayOf} dealt again`);
  },
  undo(t, seat) { if (!t.local && t.allowUndo === false) return false; return doUndo(t, seat); },
  robotStep(t, hint) { // hint: { key, card } worked out ahead (the page's solver); used only if the position is unchanged
    const ts = turnSeat(t); if (!ts) return false;
    if (t.claim) return false;
    if (robotClaim(t)) return;
    const ctrl = controllerOf(t, ts);
    const o = occupant(t, ctrl);
    if (!o || o.kind !== 'robot') return false;
    if (t.phase === 'auction') { const r = botCall(t.hands[ts], ts, t.dealer, t.auction, t.vul); return A.call(t, ts, r.call, r.alert); }
    const ok = hint && hint.key === playKey(t) && legalPlays(t.hands, t.play, t.contract, ts).includes(hint.card);
    return A.card(t, ts, ok ? hint.card : botPlay(t, ts));
  },
};
function checkClaim(t) {
  const c = t.claim; if (!c) return;
  if (!c.need.every(s => c.acc[s])) return;
  const done = tricksWon(t.play, t.contract).decl;
  const left = 13 - completedTricks(t.play).length;
  const declExtra = sameSide(c.by, t.contract.declarer) ? c.tricks : left - c.tricks;
  sysMsg(t, 'Claim accepted');
  finishBoard(t, done + declExtra);
}
// Robot opponents answer a claim at once: they accept it if the claimer's side takes that many tricks double dummy
// (claimAccept in js/bots.js). The server also answers for stand-in robots (src/worker.js tidyPresence).
function resolveRobotClaim(t) {
  const c = t.claim; if (!c) return;
  let ok = null;
  for (const s of c.need) {
    // the claimer's partner answers for themself (a robot declarer controls dummy, but a person at dummy decides)
    const o = occupant(t, sameSide(s, c.by) ? s : controllerOf(t, s));
    if (o && o.kind === 'robot') {
      if (ok === null) ok = claimVerdict(t);
      if (ok === null) return; // the server is still working it out (claimThink)
      if (!ok) { sysMsg(t, `Robot ${SEAT_NAME[s]} rejected the claim. Play continues.`); t.claim = null; return; }
      c.acc[s] = true;
    }
  }
  checkClaim(t);
}
// claimAccept, remembered: the answer depends only on the position, so a claim made again and again (a person
// claiming, being turned down and claiming again, perhaps on purpose to load the server) costs one search.
// think (the server, claimDefer): a claim the first search (maxNodes) can't settle answers null instead of falling
// back to the conservative count; claimThink goes on with it, CLAIM_STEPS - 1 more searches of maxNodes nodes.
const claimMemo = new Map();
const claimMemoKey = (t, by, n, maxNodes) => { const c = t.contract; return [playKey(t), SEATS.map(s => t.hands[s].join('')).join(''), c.strain + c.declarer, by + n, maxNodes].join('|'); };
function claimAnswer(t, by, n, maxNodes = CLAIM_NODES, think = false) {
  const key = claimMemoKey(t, by, n, maxNodes);
  if (claimMemo.has(key)) return claimMemo.get(key);
  let ok; // the page's DD worker may have worked it out with the robot's claim (robotClaimNote), off the main thread
  if (claimAnswerPre.size) { const ak = robotClaimKey(t, by, maxNodes) + ';' + n; if (claimAnswerPre.has(ak)) ok = claimAnswerPre.get(ak); }
  if (ok === undefined && think) { ok = claimWorkStep(key, t, by, n, maxNodes); if (ok === null) return null; }
  if (ok === undefined) ok = claimAccept(t, by, n, maxNodes);
  claimRemember(key, ok);
  return ok;
}
function claimRemember(key, ok) { if (claimMemo.size >= 64) claimMemo.clear(); claimMemo.set(key, ok); }
// (round 32) Claims the first search can't settle. In the page the robots answer at once (a practice table searches
// CLAIM_NODES_PAGE nodes). The server (claimDefer, set by src/table-room.js) has about 10 ms of CPU a request, so
// there the claim stays open (t.claim.think) and the Durable Object's alarm calls claimThink, one more search of
// CLAIM_NODES nodes each time, going on from the work before (claimHoldsStep); after CLAIM_STEPS searches in all
// it decides (claimDecide), by the conservative count if still unsettled. The work is kept in memory for one claim
// at a time (claimWork); a restart or another claim in between costs only time.
let claimDefer = false;
function setClaimDefer(v) { claimDefer = !!v; }
const claimWork = { key: '', st: null };
function claimWorkStep(key, t, by, n, maxNodes) {
  if (claimWork.key !== key) { claimWork.key = key; claimWork.st = {}; }
  return claimHoldsStep(t, by, n, maxNodes, claimWork.st);
}
// The robots' answer to the claim on the table: true or false, or null while the server works it out (t.claim.think).
function claimVerdict(t) {
  const c = t.claim, nodes = t.local ? CLAIM_NODES_PAGE : CLAIM_NODES;
  if (!claimDefer || t.local) return claimAnswer(t, c.by, c.tricks, nodes);
  if (c.think) return null;
  const ok = claimAnswer(t, c.by, c.tricks, nodes, true);
  if (ok === null) c.think = true;
  return ok;
}
// One more search for the open claim (the server's alarm; changes nothing on the table): true or false once settled
// (remembered, so claimDecide and claimVerdict read it), null if not yet.
function claimThink(t) {
  const c = t.claim; if (!c || !c.think) return null;
  const key = claimMemoKey(t, c.by, c.tricks, CLAIM_NODES);
  if (claimMemo.has(key)) return claimMemo.get(key);
  const ok = claimWorkStep(key, t, c.by, c.tricks, CLAIM_NODES);
  if (ok !== null) claimRemember(key, ok);
  return ok;
}
// The open claim's answer is settled, or the searches are used up: the robots answer it (unsettled: the
// conservative count, as claimAccept), stand-ins too (src/table-rules.js tidyPresence reads the remembered answer).
function claimDecide(t) {
  const c = t.claim; if (!c || !c.think) return false;
  const key = claimMemoKey(t, c.by, c.tricks, CLAIM_NODES);
  if (!claimMemo.has(key)) claimRemember(key, c.tricks <= claimTopTricks(t, c.by));
  delete c.think;
  resolveRobotClaim(t);
}
// robotClaimCount answers from the page's DD worker (js/dds-worker.js robotClaimPre, passed on by js/analysis.js): key -> n
// and claimAccept's answer to that claim, when a robot opponent will answer it: answer key -> true/false
const robotClaimPre = new Map(), claimAnswerPre = new Map();
function robotClaimNote(c) {
  if (!c || typeof c.key !== 'string') return;
  // (r32) the maps are shared by every table in a server isolate: drop only the oldest note, so a burst of other
  // tables' checks between one table's check alarm and its card alarm doesn't wipe that table's note
  const put = (m, k, v) => { m.delete(k); if (m.size >= 16) m.delete(m.keys().next().value); m.set(k, v); };
  put(robotClaimPre, c.key, c.n);
  if (typeof c.akey === 'string' && typeof c.ans === 'boolean') put(claimAnswerPre, c.akey, c.ans);
}
// A robot on lead at the start of a trick claims when the rest is clear (robotClaimCount in js/bots.js: the
// double-dummy result, and the same however the cards it can't see lie). Only for its own side's play: a
// defender robot whose partner is a person leaves that to them; and not when time is up (the robots just finish)
// or within two tricks of a claim of its side that was turned down. Shared by practice and the server.
function robotClaim(t) {
  if (t.phase !== 'play' || t.claim || t.timeUp || t.undoReq) return false;
  const by = controllerOf(t, turnSeat(t)), o = occupant(t, by);
  if (!o || o.kind !== 'robot') return false;
  if (by !== t.contract.declarer) { const p = occupant(t, partnerOf(by)); if (!p || p.kind !== 'robot') return false; }
  const done = completedTricks(t.play).length, side = sideOf(by);
  const last = t.robotClaimAt && t.robotClaimAt.b === t.board && t.robotClaimAt.side === side ? t.robotClaimAt.d : -9;
  if (done < last + 2) return false;
  const nodes = t.local ? ROBOT_CLAIM_NODES_PAGE : ROBOT_CLAIM_NODES;
  let known; // the page's DD worker may have worked it out already (robotClaimNote), off the main thread
  if (robotClaimPre.size) { const key = robotClaimKey(t, by, nodes); if (robotClaimPre.has(key)) known = robotClaimPre.get(key); }
  const n = robotClaimCount(t, by, nodes, undefined, known);
  if (n == null) return false;
  t.robotClaimAt = { b: t.board, d: done, side };
  return A.claim(t, by, n, undefined, true) !== false;
}
// Would undoing for this seat take back something after which more became visible: the opening lead
// (dummy goes face up), or a call or card that robots have answered since (their calls or cards were seen)?
// Online, such an undo needs the opponents' agreement (src/worker.js). Practice tables allow any undo.
function undoReveals(t, seat) {
  if (!seat || (t.phase !== 'auction' && t.phase !== 'play')) return false;
  const flat = []; t.play.tricks.forEach(tr => tr.cards.forEach(pc => flat.push(pc)));
  if (t.phase === 'play' && flat.length) {
    let i = flat.length - 1;
    while (i >= 0 && controllerOf(t, flat[i].seat) !== seat) i--;
    if (i >= 0) return i === 0 || i < flat.length - 1;
  }
  if (flat.length) return true; // reopening the auction after the opening lead
  let i = t.auction.length - 1;
  while (i >= 0 && t.auction[i].by !== seat) i--;
  return i >= 0 && (i < t.auction.length - 1 || t.phase === 'play');
}
// Find the last move this player can take back. The UI asks the same question without changing the table.
function undoTarget(t, seat) {
  if (!seat || (t.phase !== 'auction' && t.phase !== 'play') || t.claim) return null;
  if (t.phase === 'play') {
    let played = false;
    const tricks = t.play.tricks;
    for (let trick = tricks.length - 1; trick >= 0; trick--) {
      const cards = tricks[trick].cards;
      for (let card = cards.length - 1; card >= 0; card--) {
        played = true;
        const controller = controllerOf(t, cards[card].seat);
        if (controller === seat) return { trick, card };
        if (occupant(t, controller)?.kind !== 'robot') return null;
      }
    }
    if (played) return null; // no card of yours to undo, and play has already started
  }
  for (let call = t.auction.length - 1; call >= 0; call--) {
    const by = t.auction[call].by;
    if (by === seat) return { call };
    if (occupant(t, by)?.kind !== 'robot') return null;
  }
  return null;
}
function doUndo(t, seat) {
  const target = undoTarget(t, seat);
  if (!target) return false;
  if (target.trick !== undefined) {
    const { trick, card } = target;
    const tricks = t.play.tricks.slice(0, trick);
    if (card) tricks.push({ leader: t.play.tricks[trick].leader, cards: t.play.tricks[trick].cards.slice(0, card) });
    t.play.tricks = tricks;
    sysMsg(t, `${SEAT_NAME[seat]} took back a card`);
    return;
  }
  t.auction = t.auction.slice(0, target.call);
  t.phase = 'auction'; t.contract = null; t.play = { tricks: [] };
  sysMsg(t, `${SEAT_NAME[seat]} took back a call`);
}

function canSee(t, seat) {
  const mine = mySeat(t);
  if (!mine) {
    if (t.kibSee !== false || t.phase === 'done') return true;
    // dummy is face up for everyone once the opening lead is made, except in a team match
    // (there an onlooker could pass on cards the other room hasn't played yet)
    return !t.match && t.phase === 'play' && seat === dummySeat(t) && t.play.tricks.length > 0;
  }
  if (seat === mine || t.phase === 'done') return true;
  if (t.phase === 'play') {
    const dummyUp = t.play.tricks.length > 0;
    if (seat === dummySeat(t) && dummyUp) return true;
    if (mine === dummySeat(t) && seat === t.contract.declarer && dummyUp) return true; // dummy watches partner play
    if (t.claim && t.claim.by === seat && t.claim.need.includes(mine)) return true;
  }
  return false;
}
