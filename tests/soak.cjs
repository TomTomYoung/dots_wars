const fs=require('node:fs'), assert=require('node:assert/strict');
const seed=Number(process.argv[2]||7761), limit=Number(process.argv[3]||24000);
const code=fs.readFileSync(__dirname+'/../index.html','utf8').split('<script>')[1].split('// Browser interface')[0];
const bins=Array(100).fill(0);
let offscreen=0;
function hit(g,a){
 bins[Math.floor(a.x/g.viewW)+10*Math.floor(a.y/g.viewH)]++;
 const x=Math.abs(a.x-g.focus.x),y=Math.abs(a.y-g.focus.y);
 if(Math.min(x,g.w-x)>g.viewW/2||Math.min(y,g.h-y)>g.viewH/2)offscreen++;
}
const {orbitWorld,orbitStep,nearest,wrap}=Function('record',code.replace('g.allHits++;','g.allHits++;record(g,a);')+';return {orbitWorld,orbitStep,nearest,wrap}')(hit);
const g=orbitWorld(1052,525,()=>{},seed);
assert.equal(g.total,140811);
const times=[],idle={x:0,y:0,z:0};
let last=0,prev=0;
function report(){
 const seen=new Set();
 let max=0;
 for(const a of g.units){
  max=Math.max(max,a.cells.length);
  for(const c of a.cells){
   const k=wrap(a.x+c.dx,g.w)+wrap(a.y+c.dy,g.h)*g.w;
   assert(!seen.has(k)&&!g.stars.has(k),'overlap '+g.frame+' '+k);
   seen.add(k);
  }
 }
 let dots=seen.size;
 for(const s of g.roster){
  max=Math.max(max,s.pack?.length||1);
  for(const p of s.pack||[s]){
   assert.equal(g.stars.get(p.x+p.y*g.w)===p,true);
   dots++;
  }
 }
 assert(dots<=g.mass);
 const count=g.units.length+g.stars.size;
 const sorted=times.slice().sort((a,b)=>a-b),q=p=>+sorted[Math.floor(p*(sorted.length-1))].toFixed(3);
 const gains=g.cpuGains+g.stolen;
 console.log(JSON.stringify({seed,tick:g.frame,enemies:count-Number(!!g.p.cells.length),active:g.units.length,dots,max,gains,perSec:+((gains-prev)*40/(g.frame-last)).toFixed(2),hits:g.allHits,offscreen,sectors:bins.filter(Boolean).length,bins:[...bins],rssMiB:Math.round(process.memoryUsage().rss/1048576),peakMiB:Math.round(process.resourceUsage().maxRSS/1024),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576),p50:q(.5),p95:q(.95),p99:q(.99),worst:q(1),over25:times.filter(t=>t>25).length,over:g.over}));
 times.length=0;last=g.frame;prev=gains;
}
while(g.frame<limit&&!g.over){
 const start=performance.now();
 orbitStep(g,idle);
 times.push(performance.now()-start);
 if(g.over==='lose'&&g.units.length+g.stars.size>1){
  g.focus=g.death?.cells.length?g.death:g.leader;
  g.watching=true;g.over=null;g.e=nearest(g,g.focus);
 }
 if(g.frame%1200===0||g.frame===limit||g.over)report();
}
