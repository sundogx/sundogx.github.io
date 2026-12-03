// Round 28: tests/bidsim.js sq4r,k:sq4q=0 (END=1 play) split into same/different final contract, same/different opening lead,
// and the changed-lead boards replayed with the shorter auction's lead (swapLead). node tests/r28-bidsimdec.js N seed [workers]; OUT=file.jsonl, R=bridge dir.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const R=process.env.R||require('path').join(__dirname,'..')+'/';
const N=+process.argv[2], SEED=process.argv[3], W=+process.argv[4]||4;
if(isMainThread){const all=[];let live=W;for(let w=0;w<W;w++){const wk=new Worker(__filename,{argv:process.argv.slice(2),workerData:{w}});wk.on('message',m=>{for(const x of m)all.push(x)});wk.on('exit',()=>{if(--live===0)rep(all)})}
 function rep(all){const fs=require('fs');fs.writeFileSync(process.env.OUT||'/dev/null',all.map(x=>JSON.stringify(x)).join('\n'));
  const g={};const add=(k,v)=>{const a=g[k]||(g[k]={n:0,s:0,s2:0});a.n++;a.s+=v;a.s2+=v*v};
  for(const x of all){add('all',x.im);add(x.same?'sameCt':'diffCt',x.im);if(x.same){add(x.leadSame?'same/leadSame':'same/leadDiff',x.im);if(!x.leadSame)add('same/leadDiff,swapLead',x.imSwap)}}
  for(const k in g){const a=g[k],m=a.s/a.n;console.log(k.padEnd(28),a.n,'sum',a.s,'±',Math.sqrt(a.n*(a.s2/a.n-m*m)).toFixed(0))}}}
else{Object.assign(globalThis,require(R+'js/engine.js'));const B=require(R+'js/bots.js');
 const feat=['sq4r'],KN={sq4q:0};
 const OLDREAD=!!process.env.OLDREAD,sidesFor=v=>{const on={off:[],k:KN},off={off:feat};return{NS:v==='NS'?on:off,EW:v==='EW'?on:off}}; // round 29: calls read with their side's knobs, in bidding and play (OLDREAD=1: as in round 28)
 function bid(hands,dealer,vul,varSide){const auction=[];if(!OLDREAD)globalThis.BID_SIDES=sidesFor(varSide);while(!auctionOver(auction)){const s=auctionTurn(dealer,auction);const v=varSide&&sideOf(s)===varSide;globalThis.BID_OFF=v?[]:feat;globalThis.BID_K=v?KN:undefined;const r=B.botCall(hands[s],s,dealer,auction,vul);auction.push(r.alert?{call:r.call,by:s,alert:r.alert}:{call:r.call,by:s});if(auction.length>60)break}globalThis.BID_OFF=undefined;globalThis.BID_K=undefined;globalThis.BID_SIDES=undefined;auction.varSide=varSide;return auction}
 function play(hands,vul,auction,lead){const ct=finalContract(auction);if(!ct)return{sc:0};if(!OLDREAD){globalThis.BID_SIDES=sidesFor(auction.varSide);globalThis.BID_K={_sides:auction.varSide||'-'}}const t={hands,auction,contract:ct,play:{tricks:[]},phase:'play',vul};let ld=null;
  for(let i=0;i<52;i++){const s=playTurn(t.play,ct);const c=(i===0&&lead)?lead:B.botPlay(t,s);if(i===0)ld=c;applyPlay(t.play,ct,s,c)}globalThis.BID_SIDES=undefined;globalThis.BID_K=undefined;const tr=tricksWon(t.play,ct).decl;return{sc:scoreNS(ct,tr,vul),ld,tr,ct}}
 const rnd=seededRand('bidsim-'+SEED);const out=[];
 for(let g=0;g<N;g++){const hands=deal(rnd);if(g%W!==workerData.w)continue;const bn=g+1,dl=boardDealer(bn),vul=boardVul(bn);
  const a0=bid(hands,dl,vul,null),k0=a0.map(a=>a.call).join(' ');let p0=null;
  for(const side of['NS','EW']){const a1=bid(hands,dl,vul,side),k1=a1.map(a=>a.call).join(' ');if(k1===k0)continue;if(!p0)p0=play(hands,vul,a0);const p1=play(hands,vul,a1);
   const sg=side==='EW'?-1:1;const im=sg*toImps(p1.sc-p0.sc);const c0=finalContract(a0),c1=finalContract(a1);
   const same=!!c0&&!!c1&&c0.level===c1.level&&c0.strain===c1.strain&&c0.declarer===c1.declarer&&c0.doubled===c1.doubled;
   const r={g:bn,side,k0,k1,im,same,l0:p0.ld,l1:p1.ld,t0:p0.tr,t1:p1.tr};
   if(same){r.leadSame=p0.ld===p1.ld;if(!r.leadSame){const p1s=play(hands,vul,a1,p0.ld);r.imSwap=sg*toImps(p1s.sc-p0.sc);r.t1s=p1s.tr}}
   out.push(r)}}
 parentPort.postMessage(out)}
