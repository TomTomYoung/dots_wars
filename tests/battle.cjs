// Run the actual simulation embedded in the downloadable, standalone HTML.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const model = page.match(/<script>([\s\S]*?)\/\/ Browser interface/);
assert.ok(model, 'Missing game simulation');
const {
  orbitWorld, orbitStep, short, wrap, cut, spin, setPose, Q, clashAt,
  duel, initialShape, step, updatePos
} = vm.runInNewContext(model[1] + `\n({
  orbitWorld, orbitStep, short, wrap, cut, spin, setPose, Q, clashAt,
  duel, initialShape, step, updatePos
})`);

const idle = {x: 0, y: 0, z: 0};
const right = {x: 1, y: 0, z: 0};
function arena(count = 411) {
  const g = orbitWorld(1052, 525, () => {}, 7761);
  assert.equal(g.units.length, 411);
  g.units.length = count;
  return g;
}

function verifyBodies(g) {
  const occupied = new Set();
  for (const a of g.units) {
    assert.equal(a.cells[0], a.core);
    assert.equal(cut(a, {}).length, 0, a.name + ' has disconnected pixels');
    for (const c of a.cells) {
      assert.ok(c.hp > 0 && c.hp <= c.max);
      const pixel = wrap(a.x + c.dx, g.w) + g.w * wrap(a.y + c.dy, g.h);
      assert.ok(!occupied.has(pixel), 'Overlapping pixel on ' + a.name);
      occupied.add(pixel);
    }
  }
}

test('Space starts at 1 px. Offscreen opponents attack and absorb each other', () => {
  const g = arena();
  assert.equal(g.w, g.viewW * 10);
  assert.equal(g.h, g.viewH * 10);
  assert.equal(g.p.cells.length, 1);
  assert.equal(new Set(g.units.map(a => a.kind)).size, 11);
  verifyBodies(g);
  let offscreen = false;
  for (let tick = 0; tick < 180; tick++) {
    orbitStep(g, tick < 68 ? right : idle);
    offscreen ||= g.ledger.some(e => !e.player && !e.mutual && e.amount > 0 && (
      Math.abs(short(e.x - g.p.x, g.w)) > g.viewW / 2 ||
      Math.abs(short(e.y - g.p.y, g.h)) > g.viewH / 2
    ));
  }
  assert.ok(offscreen && g.cpuKills > 0 && g.cpuGains > 0);
  assert.equal(g.p.cells.length, 2);
  assert.equal(g.kills, 1);
  verifyBodies(g);
});

test('Both seams support travel, collision, absorption and victory', () => {
  const free = arena(2);
  free.p.x = free.w - 1;
  free.p.y = free.h - 1;
  orbitStep(free, {x: 1, y: 1, z: 0});
  assert.equal(free.p.x, 0);
  assert.equal(free.p.y, 0);
  for (const vertical of [true, false]) {
    const g = arena(2);
    g.p.x = g.w - 1;
    g.p.y = g.h - 1;
    g.e.x = vertical ? g.p.x : 0;
    g.e.y = vertical ? 0 : g.p.y;
    if (vertical) {
      g.p.q = 1;
      g.p.angle = Q;
      setPose(g.p);
    }
    orbitStep(g, vertical ? {x: 0, y: 1, z: 0} : right);
    assert.equal(g.over, 'win');
    assert.equal(g.p.cells.length, 2);
    assert.equal(g.kills, 1);
    verifyBodies(g);
  }
});

test('Simultaneous turns repel without damage, then require cooldown', () => {
  const g = arena(2);
  g.e.x = g.p.x + 1;
  spin(g, g.e, -1);
  orbitStep(g, {...right, z: 1});
  assert.ok(g.p.ix < 0 && g.e.ix > 0);
  assert.equal(g.p.core.hp, g.p.core.max);
  assert.equal(g.e.core.hp, g.e.core.max);
  assert.equal(spin(g, g.p, 1), false);
});

test('A second knockout in the same frame does not switch the spectator target', () => {
  const g = arena(4);
  const [p, killer, b, c] = g.units;
  for (const [victim, attacker] of [[p, killer], [c, b]]) {
    victim.core.hp = 1;
    attacker.moving = true;
    clashAt(g, victim, attacker, {
      c: victim.core, d: attacker.core, nx: attacker === killer ? 1 : -1, ny: 0
    });
  }
  orbitStep(g, idle);
  assert.equal(g.over, 'lose');
  assert.equal(g.cpuKills, 1);
  assert.equal(g.death, killer);
  assert.equal(g.rank, 4);
});

test('Test Mode keeps the Lv.10 hammer, including its detachable nine-pixel branch', () => {
  for (const core of [false, true]) {
    const g = duel(2, initialShape(), 1);
    g.p.x = 10;
    g.p.y = 8;
    g.e.x = core ? 9 : 11;
    g.e.y = core ? 8 : 9;
    g.p.q = core ? 2 : 1;
    g.p.angle = g.p.q * Q;
    if (core) g.e.core.hp = 1;
    updatePos(g.p);
    updatePos(g.e);
    step(g, core ? {x: -1, y: 0, z: 0} : {x: 0, y: 1, z: 0}, idle);
    assert.equal(g.p.cells.length, core ? 11 : 10);
    assert.equal(g.e.cells.length, core ? 0 : 1);
    assert.equal(g.over, core ? 'win' : null);
  }
});
