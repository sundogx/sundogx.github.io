// Paired comparison of a defence feature (a BOT_OFF key of js/bots.js, e.g. setcash, sluff, trlead): same deals, same
// robot auctions and contracts; the defenders play with the feature on, then off; declarer plays the shipped robot.
// Lower declarer tricks = better defence.
// Usage: node tests/defsim.js [boards=600] feature[,feature] [workers=cores-2] [seed=defsim]
// Baseline: js/bots.js's shipped defaults (BOT_DEFAULT_OFF); "on" removes the features from that list, "off" adds them.
// Deals: engine.js seededRand('defsim-' + seed) (a fresh set for every seed). OLD=1 restores the round 1-18 harness
// exactly: the LCG from seed 4242 (it loses precision in doubles: one cycle of about 10,500 deals, the same deals
// as tests/bidsim.js's old dealer), BOT_OFF=fin,hold,second(+setcash,sluff,trlead) for all four seats.
// The boards are shared out between worker threads and added up in board order: the same output for any number of
// workers (workers=1: one thread, as before).
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
Object.assign(globalThis, require('../js/engine.js'));const B=require('../js/bots.js');
const N=+process.argv[2]||600, feat=process.argv[3].split(','), OLD=!!process.env.OLD, SEED=process.argv[5]||'defsim';
const W=Math.max(1,Math.min(N,+process.argv[4]||Math.max(1,os.cpus().length-2)));
const DEF_OFF=['trlead','holdup','rolldef']; // js/bots.js BOT_DEFAULT_OFF (keep in step)
const oldBase=['fin','hold','second'], oldF=['setcash','sluff','trlead'];
const offOn=OLD?oldBase.concat(oldF.filter(x=>!feat.includes(x))):DEF_OFF.filter(x=>!feat.includes(x));
const offOff=OLD?oldBase.concat(oldF):[...new Set(DEF_OFF.concat(feat))];
const declOff=OLD?null:undefined; // OLD: declarer plays with the variant's list too (as before)
function playOut(hands,auction,ct,offs){const t={hands,auction,contract:ct,play:{tricks:[]}};
 for(let i=0;i<52;i++){const s=playTurn(t.play,ct);globalThis.BOT_OFF=OLD||!sameSide(s,ct.declarer)?offs:declOff;applyPlay(t.play,ct,s,B.botPlay(t,s))}
 globalThis.BOT_OFF=undefined;return tricksWon(t.play,ct).decl}
function dealer(){if(!OLD)return seededRand('defsim-'+SEED);let seed=4242;return()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648}}
function rows(w){const rnd=dealer();
 const out=[];
 for(let g=0;g<N;g++){const hands=deal(rnd);if(g%W!==w)continue;const dl=boardDealer(g+1),auction=[];globalThis.BOT_OFF=OLD?oldBase:undefined;
  while(!auctionOver(auction)){const s=auctionTurn(dl,auction);const r=B.botCall(hands[s],s,dl,auction,boardVul(g+1));auction.push(r.alert?{call:r.call,by:s,alert:r.alert}:{call:r.call,by:s})}
  globalThis.BOT_OFF=undefined;const ct=finalContract(auction);if(!ct)continue;
  const a=playOut(hands,auction,ct,offOff), b=playOut(hands,auction,ct,offOn);
  out.push([g,b-a])}
 return out}
function report(all){let diff=0,sq=0,n=0,changed=0;
 all.sort((x,y)=>x[0]-y[0]);for(const[,d]of all){diff+=d;sq+=d*d;n++;if(d)changed++}
 const mean=diff/n,se=Math.sqrt((sq/n-mean*mean)/n);
 console.log(`features ${feat.join(',')}${OLD?' (old harness)':' seed '+SEED}: boards ${n}, changed ${changed}, declarer tricks change ${mean.toFixed(4)} ± ${se.toFixed(4)} (negative = better defence)`)}
if(!isMainThread)parentPort.postMessage(rows(workerData.w));
else if(W===1)report(rows(0));
else{const all=[];let live=W;
 for(let w=0;w<W;w++){const wk=new Worker(__filename,{argv:process.argv.slice(2),workerData:{w}});
  wk.on('message',m=>all.push(...m));wk.on('error',e=>{console.error(e);process.exitCode=1});
  wk.on('exit',()=>{if(--live===0&&!process.exitCode)report(all)})}}
