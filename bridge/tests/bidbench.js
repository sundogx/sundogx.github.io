// Speed and identity bench for the robot bidder (round 20).
// Usage: node tests/bidbench.js [bidding.js=js/bidding.js] [deals=20000] [out=-] [mode=both|bot] [BID_OFF a,b|-] [BID_K k=v,..]
// Bids seeded deals (seededRand('auditbid-1'), board dealer and vul) with four robots and prints ms per auction (botCall
// only). Mode 'both' also writes every call and alert, describeCall (no metas: it walks the prefixes) for every call
// and shown() for all 4 seats to out: cmp that file between a saved copy of bidding.js and the edited one to prove a
// speed change leaves every call and text the same. Engine globals are loaded first, so the copy may live anywhere.
const path=require('path');
const ENG=path.join(__dirname,'../js/engine.js');
Object.assign(globalThis, require(ENG));
const B=require(path.resolve(process.argv[2]||path.join(__dirname,'../js/bidding.js')));
const N=+process.argv[3]||20000, OUT=process.argv[4]||'-', MODE=process.argv[5]||'both';
if(process.argv[6]&&process.argv[6]!=='-')globalThis.BID_OFF=process.argv[6].split(',');
if(process.argv[7]){const K={};for(const x of process.argv[7].split(',')){const[k,v]=x.split('=');K[k]=+v}globalThis.BID_K=K}
// SIDES=1 (round 29): the same knobs again as BID_SIDES for both sides (the harness hook that reads each call with its
// maker's knobs): the output must be identical to the run without it.
if(process.env.SIDES){const x={off:globalThis.BID_OFF,k:globalThis.BID_K};globalThis.BID_SIDES={NS:x,EW:x}}
const rnd=seededRand('auditbid-1');const lines=[];let calls=0;
const t0=process.hrtime.bigint();let tb=0n;
for(let g=0;g<N;g++){const hands=deal(rnd),bn=g+1,dl=boardDealer(bn),vul=boardVul(bn);const auction=[];
 const a0=process.hrtime.bigint();
 while(!auctionOver(auction)){const s=auctionTurn(dl,auction);const r=B.botCall(hands[s],s,dl,auction,vul);
  auction.push(r.alert?{call:r.call,by:s,alert:r.alert}:{call:r.call,by:s});if(auction.length>60)break}
 tb+=process.hrtime.bigint()-a0;calls+=auction.length;
 if(MODE==='both'){const o=[bn+' '+auction.map(a=>a.call+(a.alert?'['+a.alert+']':'')).join(' ')];
  for(let i=0;i<auction.length;i++)o.push(' d'+i+' '+B._describe(auction,i,vul));
  for(const s of SEATS)o.push(' s'+s+' '+JSON.stringify(B.shown(auction,s,vul)));
  lines.push(o.join('\n'))}}
const tt=Number(process.hrtime.bigint()-t0)/1e6;
if(OUT!=='-')require('fs').writeFileSync(OUT,lines.join('\n')+'\n');
console.log(JSON.stringify({deals:N,calls,botMsPerAuction:+(Number(tb)/1e6/N).toFixed(4),totalMs:+tt.toFixed(0)}));
