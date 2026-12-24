const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const page = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const part = (start, end) => page.slice(page.indexOf(start), page.indexOf(end, page.indexOf(start)));
function setup(w = 1052, h = 525, density = 1) {
  const images = [], lines = [], screenDots = {};
  const markers = {
    save(){}, restore(){}, beginPath(){}, closePath(){}, moveTo(){}, fill(){}, stroke(){},
    fillRect(){}, fillText(){}, lineTo(...p){lines.push(p)}, drawImage(...args){images.push(args)}
  };
  const ctx = {markers, screenDots, density, ice:'#0ff', cream:'#fff', guides:true, mode:'play'};
  vm.runInNewContext(page.split('<script>')[1].split('// Browser interface')[0] +
    part('function direction(', 'function mark(') + part('function rect(', 'function poly(') +
    part('function onScreen(', 'function compass(') + part('let loupeSide=', 'function renderOrbit('), ctx);
  const g = ctx.orbitWorld(1052, 525, () => {}, 7761, 0);
  g.viewW = w; g.viewH = h;
  return {g,ctx,images,lines,layout:()=>ctx.loupeLayout(g,density)};
}
test('Only play with a small live player and guides enabled shows a loupe', () => {
  const {g,ctx,layout} = setup();
  assert.equal(layout().zoom,10);
  for (const m of ['ready','pause','finish','result']) {ctx.mode=m;assert.equal(layout(),null)}
  ctx.mode='play';ctx.guides=false;assert.equal(layout(),null);
  ctx.guides=true;g.watching=true;assert.equal(layout(),null);
  g.watching=false;g.p.cells.length=13;assert.equal(layout(),null);
  g.p.cells.length=12;assert.ok(layout());
  g.p.cells.length=0;assert.equal(layout(),null);
});
test('Sample the battle layer once, at integer scale. Tail points to the core without touching it', () => {
  for (const [w,h,d] of [[1052,525,1],[375,350,1],[750,712,2],[600,198,1],[416,260,1.25]]) {
    const {g,ctx,images,lines,layout}=setup(w,h,d);
    const v=layout();
    assert.equal(v.zoom,10);
    assert(v.x>=0 && v.x+v.bw<=w && v.y>=0 && v.y+v.bh<=h);
    ctx.drawLoupe(g,v);
    assert.equal(images.length,1);
    assert.deepEqual(images[0],[ctx.screenDots,v.sx,v.sy,v.span,v.span,v.x+v.pad,v.y+v.head,v.span*10,v.span*10]);
    const [tx,ty]=lines[2], bx=lines[1][0], by=(lines[1][1]+lines[3][1])/2;
    assert(Math.abs((tx-v.mx)*(by-v.my)-(ty-v.my)*(bx-v.mx))<1e-6);
    assert(Math.hypot(tx-v.mx,ty-v.my)>10*d);
    assert(tx>bx && tx<v.mx);
  }
});
test('Avoid the closest enemy and keep a rotating 12-dot arm inside the crop', () => {
  const {g,ctx,layout}=setup();
  const v=layout();
  g.e.x=g.p.x+v.x+30-v.mx;g.e.y=g.p.y+v.y+30-v.my;
  assert.equal(layout().side,1);
  assert.equal(layout().side,1);
  const shape=Array.from({length:12},(_,x)=>({x,y:0,rgb:[100,100,100]}));
  g.focus=g.p=ctx.makeSide(0,shape,true);
  g.p.turn={from:0};
  for(let i=0;i<=16;i++){
    g.p.angle=i*Math.PI/32;ctx.setPose(g.p);
    const u=layout();
    for(const c of g.p.cells){
      const x=u.mx+c.dx-u.sx,y=u.my+c.dy-u.sy;
      assert(x>=1&&x<u.span-1&&y>=1&&y<u.span-1);
    }
  }
});
