// Paired comparison of a bidding feature: one side bids with the feature on, the other with it off.
// A feature is a BID_OFF key of js/bidding.js (e.g. r3g): the other seats bid with it switched off. (pendbl, the old
// BOT_OFF key, is read by nothing now.) An entry k:name=value sets the knob BID_K.name for the side using the feature
// instead (e.g. k:ntq=32; several k: entries combine, and can be mixed with BID_OFF keys).
// Every deal is played twice (feature for N-S, then for E-W) and compared to both sides off; card play by the heuristic
// robots (botPlay). Result: IMPs for the side using the feature, as a sum over all trials ± its standard error, and per board.
// Usage: node tests/bidsim.js [boards=2000] feature[,feature] [seed=99] [workers=cores-2]
// END=1: a table like the server's: phase 'play' (botPlay runs its endgame search, <= 7 cards) and the vulnerability
// (botPlay reads t.vul). Default (as before round 19): neither, the plain heuristic. Slower.
// SHOW=n prints the n largest swings (board, side, both auctions).
// Exact reproduction of a round 1-18 number: LCG=1 BOTOFF=old. Round 18's tests/bidsim18.js numbers: node tests/bidsim18.js
// (= BIDSIM_PREFIX=bidsim18- BOTOFF=old node tests/bidsim.js; same sums and counts, the SE is now clustered by deal).
// Deals: engine.js seededRand('bidsim-' + seed): a fresh, independent set of deals for every seed (use a new seed for
// a confirmation run). LCG=1 restores the old dealer (seed=(seed*1103515245+12345)%2^31 in doubles) for exact
// reproduction of round 1-18 numbers: that LCG loses precision past 2^53, so every seed falls into the same cycle of
// 10,466 states (about 10,500 distinct deals; seed 184 about 200): runs of more boards or other seeds repeat the same
// deals and their standard errors are far too small.
// The standard error is clustered by deal (the N-S and E-W trials of one deal are added before squaring); the per-board
// line keeps the old format (trials taken as independent).
// The boards are shared out between worker threads; the totals are added up in board order, so the output is the
// same for any number of workers (workers=1: everything in one thread, as before).
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
Object.assign(globalThis, require('../js/engine.js'));const B=require('../js/bots.js');
const N=+process.argv[2]||2000, featAll=process.argv[3].split(','), feat=featAll.filter(x=>!x.startsWith('k:')), KN={};
for(const x of featAll.filter(x=>x.startsWith('k:'))){const[k,v]=x.slice(2).split('=');KN[k]=+v}const hasK=Object.keys(KN).length>0;
// Card play: the shipped heuristic robot (BOT_OFF unset, js/bots.js BOT_DEFAULT_OFF). Before round 19 this harness set
// BOT_OFF=fin,hold,second,trlead,balance,pendbl for every seat: 'fin' and 'second' off and 'holdup' on (the stale
// name 'hold' replaced the defaults), i.e. not the shipped robot. BOTOFF=old restores that list; BOTOFF=a,b sets another. A BOTOFF list replaces bots.js's defaults (since round 22 they leave the defenders' rollouts, rolldef, on: with END=1, BOTOFF=trlead,holdup,rolldef gives the round-19 robot).
const BO=process.env.BOTOFF, offAll=BO==='old'?['fin','hold','second','trlead','balance','pendbl']:BO?BO.split(','):undefined, offVar=offAll;
const SEED=process.argv[4]||'99', LCG=!!process.env.LCG, END=!!process.env.END;
const W=Math.max(1,Math.min(N,+process.argv[5]||Math.max(1,os.cpus().length-2)));
// Round 29: every call is read with the knobs of the side that made it (globalThis.BID_SIDES, js/bidding.js
// auctionMetas), in the bidding and in the card play's reading of the auction (shown(), endgame limits), so the side
// without the feature reads the feature side's artificial calls by the feature side's system, as an opponent told the
// system would. Before round 29 the off side read the whole auction with its own knobs, and the card play read every
// auction with all features on: OLDREAD=1 restores that for exact reproduction of older numbers.
const OR=process.env.OLDREAD||'',OLDREAD=OR==='1',OLDBID=OLDREAD||OR==='bid',OLDPLAY=OLDREAD||OR==='play'; // OLDREAD=bid / =play: the old reading in the bidding / the play only (diagnosis)
const sidesFor=varSide=>{const on={off:[],k:hasK?KN:undefined},off={off:feat};return{NS:varSide==='NS'?on:off,EW:varSide==='EW'?on:off}};
const sidesMark=varSide=>({_sides:varSide||'-'}); // only in the play's memo keys (js/bots.js endLimits, js/ddplay.js ddMetas read [BID_OFF, BID_K])
function bid(hands,dealer,vul,varSide){const auction=[];if(!OLDBID)globalThis.BID_SIDES=sidesFor(varSide);
 while(!auctionOver(auction)){const s=auctionTurn(dealer,auction);const v=varSide&&sideOf(s)===varSide;globalThis.BOT_OFF=v?offVar:offAll;globalThis.BID_OFF=v?[]:feat;globalThis.BID_K=v&&hasK?KN:undefined;
  const r=B.botCall(hands[s],s,dealer,auction,vul);auction.push(r.alert?{call:r.call,by:s,alert:r.alert}:{call:r.call,by:s});if(auction.length>60)break}
 globalThis.BOT_OFF=offAll;globalThis.BID_OFF=undefined;globalThis.BID_K=undefined;globalThis.BID_SIDES=undefined;return{auction,key:auction.map(a=>a.call).join(' '),varSide}}
// the score of a bid board, played by the heuristic robots (deterministic: played only when an auction changed)
function play(hands,vul,b){const ct=finalContract(b.auction);if(!ct)return 0;
 if(!OLDPLAY){globalThis.BID_SIDES=sidesFor(b.varSide);globalThis.BID_K=sidesMark(b.varSide)}
 const t={hands,auction:b.auction,contract:ct,play:{tricks:[]}};if(END){t.phase='play';t.vul=vul}for(let i=0;i<52;i++){const s=playTurn(t.play,ct);applyPlay(t.play,ct,s,B.botPlay(t,s))}
 globalThis.BID_SIDES=undefined;globalThis.BID_K=undefined;
 return scoreNS(ct,tricksWon(t.play,ct).decl,vul)}
function dealer(){if(!LCG)return seededRand((process.env.BIDSIM_PREFIX||'bidsim-')+SEED);
 let seed=+SEED;return()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648}} // the old LCG (LCG=1)
// the boards of share w of W (every deal is dealt in every share, to keep the random sequence): [[im, changed, text] x2] per board
function rows(w){const rnd=dealer();const out=[];
 for(let g=0;g<N;g++){const hands=deal(rnd);if(g%W!==w)continue;const bn=g+1,dl=boardDealer(bn),vul=boardVul(bn);
  const b0=bid(hands,dl,vul,null),r=[];let sc0=null;
  for(const side of ['NS','EW']){const b1=bid(hands,dl,vul,side),ch=b1.key!==b0.key;let im=0;
   if(ch){if(sc0===null)sc0=play(hands,vul,b0);im=toImps(play(hands,vul,b1)-sc0);if(side==='EW')im=-im}
   r.push([im,ch,ch&&process.env.SHOW?side+' '+b0.key+' => '+b1.key:''])}
  out.push([g,r])}
 return out}
function report(all){let imps=0,sq=0,n=0,changed=0,nd=0,dsq=0;const sw=[];
 all.sort((a,b)=>a[0]-b[0]);for(const[g,r]of all){let d=0;for(const[im,ch,k]of r){if(ch){changed++;sw.push([im,g+1,k])}imps+=im;sq+=im*im;n++;d+=im}nd++;dsq+=d*d}
 const mean=imps/n,se=Math.sqrt((sq/n-mean*mean)/n),seSum=Math.sqrt(Math.max(0,dsq-imps*imps/nd));
 console.log(`SUM ${featAll.join('+')} seed ${SEED}${LCG?' (old LCG deals)':''}${OR?' (OLDREAD='+OR+')':''}: changed ${changed}, sum ${imps} ± ${seSum.toFixed(0)} IMPs over ${n} trials (${nd} deals; ${(imps/n).toFixed(5)} a board)`);
 const S=+(process.env.SHOW||0);if(S){sw.sort((a,b)=>Math.abs(b[0])-Math.abs(a[0]));for(const x of sw.slice(0,S))console.log(x[0],'board',x[1],x[2])}
 console.log(`${featAll.join('+')}: ${n} trials, auctions changed ${changed}, ${mean.toFixed(3)} ± ${se.toFixed(3)} IMPs per board for the side using it`)}
if(!isMainThread)parentPort.postMessage(rows(workerData.w));
else if(W===1)report(rows(0));
else{const all=[];let live=W;
 for(let w=0;w<W;w++){const wk=new Worker(__filename,{argv:process.argv.slice(2),workerData:{w}});
  wk.on('message',m=>{for(const x of m)all.push(x)});wk.on('error',e=>{console.error(e);process.exitCode=1});
  wk.on('exit',()=>{if(--live===0&&!process.exitCode)report(all)})}}
