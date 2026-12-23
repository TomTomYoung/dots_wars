// node tests/compare.cjs original.html 7761 1200
const fs=require('node:fs'),assert=require('node:assert/strict');
const seed=Number(process.argv[3]||7761),ticks=Number(process.argv[4]||1200);
function setup(file){
 const code=fs.readFileSync(file,'utf8').split('<script>')[1].split('// Browser interface')[0];
 const api=Function(code+';return {orbitWorld,orbitStep,nearest}')();
 return {api,g:api.orbitWorld(1052,525,()=>{},seed),elapsed:[],cpu:0};
}
const versions=[setup(process.argv[2]),setup(__dirname+'/../index.html')];
for(const {g} of versions)assert.equal(g.total,140811);
const idle={x:0,y:0,z:0},right={x:1,y:0,z:0};
const move=process.argv[5]==='play';
function run(v,n){
 const {g,api}=v,before=process.cpuUsage();
 for(let i=0;i<n;i++){
  const t=performance.now();
  api.orbitStep(g,move&&g.frame<68?right:idle);
  v.elapsed.push(performance.now()-t);
  if(g.over==='lose'){
   g.focus=g.death?.cells.length?g.death:g.leader;
   g.watching=true;g.over=null;g.e=api.nearest(g,g.focus);
  }
  assert(!g.over,'unexpected end at '+g.frame);
 }
 const cpu=process.cpuUsage(before);v.cpu+=cpu.user+cpu.system;
}
function compare(){
 const [a,b]=versions.map(v=>v.g);
 for(const key of ['allHits','cpuGains','cpuKills','kills','stolen','frame'])assert.equal(a[key],b[key]);
 assert.equal(a.roster.size,b.roster.size);
 assert.equal(a.units.length,b.units.length);
 for(let i=0;i<a.units.length;i++)assert.deepEqual(body(a.units[i]),body(b.units[i]));
 function body(u){return [u.uid,u.x,u.y,u.angle,u.speed,u.duration,u.recovery,u.cells.map(c=>[c.x,c.y,c.hp,c.atk,c.def])]}
 const it=b.roster.values();
 for(const s of a.roster){
  const t=it.next().value;
  assert(s.uid===t.uid&&s.key===t.key&&s.hp===t.hp&&s.course===t.course&&s.k===t.k);
  if(s.pack||t.pack){
   const points=p=>p.pack?.map(c=>[c.uid,c.key,c.hp]);
   assert.deepEqual(points(s),points(t));
  }
 }
}
for(let i=0;i<ticks;i+=40){
 for(let k=0;k<2;k++)run(versions[(i/40+k)%2],Math.min(ticks-i,40));
 if((i+40)%400===0||i+40>=ticks)compare();
}
for(const [i,v] of versions.entries()){
 const a=v.elapsed.sort((a,b)=>a-b);
 console.log(JSON.stringify({version:i?'optimized':'original',seed,ticks,meanCPUms:v.cpu/ticks/1000,meanWallMs:a.reduce((s,t)=>s+t,0)/ticks,p50:a[Math.floor(ticks*.5)],p95:a[Math.floor(ticks*.95)],p99:a[Math.floor(ticks*.99)],over25:a.filter(t=>t>25).length,hits:v.g.allHits}));
}
