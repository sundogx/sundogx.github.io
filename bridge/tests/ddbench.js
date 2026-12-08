// A/B benchmark for the double-dummy solver builds (js/wasm/compiled.*). The same seeded positions are solved on
// every build given, interleaved job by job (so machine load hits each build alike), and the results are compared.
// Usage: node tests/ddbench.js [build dir ...]   (default: js/wasm). NM mid-play positions (default 1000),
// NF full deals with every card scored (default 40), NT double-dummy tables (default 10), SEED.
// Prints per build: mean and p95 ms per solve, nodes searched, thousand nodes per second; then the mismatches
// between builds (must be 0). Nodes are independent of machine load; the times are not.
const fs = require('fs'), path = require('path');
const B=path.join(__dirname,'..','js')+'/';
Object.assign(globalThis, require(B+'engine.js'));
const D = require(B+'ddplay.js');
let seed=+process.env.SEED||12345; const rand=()=>{seed=(seed*1103515245+12345)&0x7fffffff; return seed/0x80000000;};
function mkdeal(){const c=[];for(const s of SUITS)for(const r of RANKS)c.push(s+r);for(let i=51;i>0;i--){const j=Math.floor(rand()*(i+1));[c[i],c[j]]=[c[j],c[i]];}const h={};SEATS.forEach((s,i)=>h[s]=c.slice(i*13,i*13+13));return h;}
function job(full){
  const h=mkdeal(), strain='SHDCN'[Math.floor(rand()*5)]; let leader=SEATS[Math.floor(rand()*4)];
  const nPlayed = full?0:4+Math.floor(rand()*32); let trick=[];
  for(let i=0;i<nPlayed;i++){
    const p = trick.length? nextSeat(trick[trick.length-1].seat):leader;
    let cards=h[p]; if(trick.length){const f=cards.filter(c=>c[0]===trick[0].card[0]); if(f.length)cards=f;}
    const c=cards[Math.floor(rand()*cards.length)]; h[p]=h[p].filter(x=>x!==c); trick.push({seat:p,card:c});
    if(trick.length===4){leader=trickWinner({cards:trick},strain);trick=[];}
  }
  return {trump:{S:0,H:1,D:2,C:3,N:4}[strain],first:SEATS.indexOf(leader),trick:trick.map(t=>t.card),pbn:D.ddPBN(h)};
}
(async()=>{
  const dirs=process.argv.length>2?process.argv.slice(2):[path.join(__dirname,'..','js','wasm')];
  const insts=[]; for(const d of dirs){const create=require(path.resolve(d,'compiled.js')); const mod=await WebAssembly.compile(fs.readFileSync(path.resolve(d,'compiled.wasm'))); const i=await D.ddInstance(create,mod); const o=i._dds_solve_board; i.nodes=0; i._dds_solve_board=(...a)=>{const n=o(...a); i.nodes+=n; return n;}; insts.push(i);}
  const NF=+process.env.NF||40, NM=+process.env.NM||1000, NT=+process.env.NT||10;
  const sets={mid:[],full:[]}; for(let i=0;i<NM;i++)sets.mid.push(job(false)); for(let i=0;i<NF;i++)sets.full.push(job(true));
  const tabs=[];for(let i=0;i<NT;i++)tabs.push(D.ddPBN(mkdeal()));
  let mism=0; const res={};
  for(const name of ['mid','full','tab']){
    const ts=insts.map(()=>[]); insts.forEach(i=>i.nodes=0);
    const jobs = name==='tab'?tabs:sets[name];
    jobs.forEach((j,k)=>{
      const outs=[];
      for(let q=0;q<insts.length;q++){const v=(q+k)%insts.length, inst=insts[v]; const t=performance.now();
        const r = name==='tab'? JSON.stringify(D.ddTableRaw(inst,j)) : D.ddSolveRaw(inst,j.trump,j.first,j.trick,j.pbn).map(x=>x.suit+':'+x.rank+':'+x.tricks).join(',');
        ts[v].push(performance.now()-t); outs[v]=r;}
      for(let v=1;v<outs.length;v++) if(outs[v]!==outs[0]){mism++; if(mism<5)console.log('MISMATCH',name,k,dirs[v],outs[0],outs[v]);}
    });
    res[name]=dirs.map((d,v)=>{const a=ts[v].slice().sort((x,y)=>x-y), sum=a.reduce((x,y)=>x+y,0); return {d:path.basename(d),mean:+(sum/a.length).toFixed(3),p95:+a[Math.floor(a.length*.95)].toFixed(3),nodes:insts[v].nodes,knps:name==='tab'?null:Math.round(insts[v].nodes/sum)};});
  }
  console.log(JSON.stringify(res,null,0)); console.log('mismatches',mism);
})();
