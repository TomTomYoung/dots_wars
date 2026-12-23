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
  placeStar, visitStars, survivors, starColors, nearest,
  duel, initialShape, step, updatePos, makeSide, hullPixel, removeStar
} = vm.runInNewContext(model[1] + `\n({
  orbitWorld, orbitStep, short, wrap, cut, spin, setPose, Q, clashAt,
  placeStar, visitStars, survivors, starColors, nearest,
  duel, initialShape, step, updatePos, makeSide, hullPixel, removeStar
})`);

const idle = {x: 0, y: 0, z: 0};
const right = {x: 1, y: 0, z: 0};
function arena(count = 411, stars = 0) {
  const g = orbitWorld(1052, 525, () => {}, 7761, stars);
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
      assert.ok(!g.stars.has(pixel), 'Body covers a drifting star');
      assert.ok(!occupied.has(pixel), 'Overlapping pixel on ' + a.name);
      occupied.add(pixel);
    }
  }
}

test('Space starts at 1 px. Offscreen opponents attack and absorb each other', () => {
  const g = orbitWorld(1052, 525, () => {}, 7761);
  assert.equal(g.total, 140811);
  assert.equal(g.stars.size, 140400);
  const initial = [];
  visitStars(g, g.p.x, g.p.y, g.viewW / 2, g.viewH / 2, (s, dx, dy) => {
    const x = (g.viewW >> 1) + dx, y = (g.viewH >> 1) + dy;
    if (x >= 0 && x < g.viewW && y >= 0 && y < g.viewH) initial.push(s);
  });
  assert.equal(initial.length, 1404);
  const opening = Array.from(g.stars.values(), s => [s, s.key]);
  const firstX = g.e.x;
  for (const s of initial) assert.equal(g.stars.get(s.y * g.w + s.x), s);
  assert.equal(g.w, g.viewW * 10);
  assert.equal(g.h, g.viewH * 10);
  assert.equal(g.p.cells.length, 1);
  assert.equal(new Set(g.units.map(a => a.kind)).size, 11);
  verifyBodies(g);
  let offscreen = false;
  for (let tick = 0; tick < 180; tick++) {
    orbitStep(g, tick < 68 ? right : idle);
    if (tick === 19) {
      const moved = opening.filter(([s, key]) => s.key !== key).length;
      assert.ok(moved > 140000, moved + ' stars changed position');
      assert.ok(g.units.find(a => a.uid === 1).x < firstX);
    }
    offscreen ||= g.ledger.some(e => !e.player && !e.mutual && e.amount > 0 && (
      Math.abs(short(e.x - g.p.x, g.w)) > g.viewW / 2 ||
      Math.abs(short(e.y - g.p.y, g.h)) > g.viewH / 2
    ));
  }
  assert.ok(offscreen && g.cpuKills > 0 && g.cpuGains > 0);
  assert.equal(g.p.cells.length, 2);
  assert.equal(g.kills, 1);
  assert.ok(g.units.some(a => a.kind === 'spark' && a.moving));
  assert.ok(g.ledger.some(e => !e.player && /微星/.test(e.winner + e.loser)));
  assert.equal(survivors(g), g.total - g.kills - g.cpuKills);
  for (const s of g.stars.values()) {
    assert.equal(s.owner, s);
    for (const p of s.pack || [s]) {
      assert.equal(p.owner, s);
      assert.equal(g.stars.get(p.x + g.w * p.y), p);
      assert.equal(g.starGrid[p.bin][p.at], p);
    }
  }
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
    g.p.core.hp = 25;
    if (core) g.e.core.hp = 1;
    updatePos(g.p);
    updatePos(g.e);
    step(g, core ? {x: -1, y: 0, z: 0} : {x: 0, y: 1, z: 0}, idle);
    assert.equal(g.p.cells.length, core ? 11 : 10);
    assert.equal(g.e.cells.length, core ? 0 : 1);
    assert.equal(g.p.core.hp, core ? 25 + Math.floor(g.e.core.max / 2) : 25);
    assert.equal(g.over, core ? 'win' : null);
  }
});


test('Every star color uses one real pixel. A frontal hit transfers it exactly once', () => {
  for (let i = 0; i < starColors.length; i++) {
    const g = arena(2);
    const p = g.p;
    const rgb = starColors[i];
    const x = p.x + p.cells.length;
    const s = {uid: 800 + i, x, y: p.y, tint: i};
    placeStar(g, s);
    assert.equal(nearest(g, p).uid, s.uid);
    orbitStep(g, right);
    assert.equal(g.stars.size, 0);
    assert.equal(g.kills, 1);
    assert.equal(p.cells.length, 2);
    assert.equal(p.cells.at(-1).rgb, rgb);
    assert.equal(p.cells.at(-1).hp, rgb[0]);
    assert.equal(g.ledger[0].amount, 1);
    assert.equal(g.ledger[0].loser, '微星 ' + s.uid);
    assert.equal(survivors(g), 2);
    verifyBodies(g);
  }
});

test('A star survives a rear hit, wakes up and can defeat the player', () => {
  const g = arena(2);
  const p = g.p;
  p.x = 0;
  const s = {uid: 929, x: g.w - 1, y: p.y, tint: 6};
  placeStar(g, s);
  g.e = nearest(g, p);
  const star = g.e;
  assert.equal(star.drifting, true);
  orbitStep(g, {x: -1, y: 0, z: 0});
  assert.equal(g.stars.size, 0);
  assert.ok(g.units.includes(star));
  assert.equal(star.core.hp, star.core.max);
  assert.equal(star.drifting, false);
  p.core.hp = 1;
  for (let t = 0; t < 240 && !g.over; t++) orbitStep(g, idle);
  assert.equal(g.over, 'lose');
  assert.equal(g.death, star);
  assert.equal(star.cells.length, 2);
});

test('Two stars can fight and grow independently on the other side of the map', () => {
  const g = arena(2);
  const s = {uid: 700, x: 13, y: 9, tint: 0};
  const t = {uid: 701, x: 10, y: 9, tint: 6};
  placeStar(g, s);
  placeStar(g, t);
  g.nextScout = 0;
  for (let i = 0; i < 30 && !g.cpuKills; i++) orbitStep(g, idle);
  const hunter = g.units.find(a => a.uid === t.uid);
  assert.equal(hunter.cells.length, 2);
  assert.equal(g.cpuKills, 1);
  assert.equal(hunter.k, 1);
  assert.equal(g.stars.size, 0);
  assert.equal(g.ledger[0].winner, '微星 701');
  assert.equal(g.ledger[0].loser, '微星 700');
});

test('A surviving star keeps the match running when all other ships are gone', () => {
  const g = arena(2);
  g.e.x = g.p.x + 1;
  placeStar(g, {uid: 801, x: g.p.x + 35, y: g.p.y, tint: 5});
  orbitStep(g, right);
  assert.equal(survivors(g), 2);
  assert.equal(g.over, null);
  assert.ok(g.units.some(a => a.uid === 801));
});

test('Rotation sweeps up a drifting star only when a real pixel reaches it', () => {
  const g = arena(2);
  const p = g.p;
  // Pick up the first star with a head-on hit, leaving an arm one pixel long.
  placeStar(g, {uid: 910, x: p.x + 1, y: p.y, tint: 6});
  orbitStep(g, right);
  assert.equal(p.cells.length, 2);
  p.freeze = p.stun = p.ix = p.iy = 0;
  placeStar(g, {uid: 911, x: p.x, y: p.y + 1, tint: 0});
  placeStar(g, {uid: 912, x: p.x, y: p.y - 1, tint: 0});
  orbitStep(g, {...idle, z: 1});
  for (let i = 0; i < 20; i++) orbitStep(g, idle);
  assert.equal(g.kills, 2);
  assert.equal(p.cells.length, 3);
  assert.equal(g.ledger[0].loser, '微星 911');
  assert.equal(g.stars.size, 1);
  assert.equal(g.stars.values().next().value.uid, 912);
  verifyBodies(g);
});

test('Drift wraps across seams and updates the target and the exact hit pixel', () => {
  const g = arena(2);
  const s = {uid: 900, x: g.w - 1, y: 20, tint: 2, q: 0, delay: 1, stride: 10};
  const t = {uid: 901, x: 45, y: 0, tint: 5, q: 3, delay: 1};
  g.p.x = 5;
  g.p.y = 20;
  placeStar(g, s);
  placeStar(g, t);
  g.e = nearest(g, g.p);
  const old = s.key;
  orbitStep(g, idle);
  assert.equal(s.x, 0);
  assert.equal(t.y, g.h - 1);
  assert.equal(g.e.x, s.x);
  assert.equal(g.stars.has(old), false);
  assert.equal(g.stars.get(20 * g.w), s);
  const near = [];
  visitStars(g, 0, 20, 1, 1, p => near.push(p.uid));
  assert.deepEqual(near, [900]);
  verifyBodies(g);
});

test('A drifting star hits an idle ship unopposed. Both take damage head-on', () => {
  for (const input of [idle, right]) {
    const g = arena(2), p = g.p;
    placeStar(g, {uid: 810, x: p.x + 1, y: p.y, q: 2, tint: 6, delay: 1});
    const defenseAtContact = p.core.def;
    orbitStep(g, input);
    const recovery = input === right ? Math.floor(starColors[6][0] / 2) : 0;
    assert.equal(p.core.hp, p.core.max - 106 + defenseAtContact + recovery);
    assert.equal(g.kills, input === idle ? 0 : 1);
    assert.equal(p.cells.length, input === idle ? 1 : 2);
    verifyBodies(g);
  }
});

test('Drifting stars collide without a chase. The captured dot travels with its winner', () => {
  const g = arena(2);
  g.nextScout = Infinity;
  const a = {uid: 820, x: 7, y: 7, q: 0, tint: 6, delay: 1, stride: 10};
  const b = {uid: 821, x: 8, y: 7, q: 2, tint: 0, delay: 7};
  placeStar(g, a);
  placeStar(g, b);
  orbitStep(g, idle);
  assert.equal(g.cpuKills, 1);
  assert.equal(g.stars.size, 1);
  assert.equal(a.pack.length, 2);
  assert.equal(a.hp, 72 - (38 - 33));
  assert.equal(b.owner, a);
  const old = b.key;
  for (let i = 0; i < 10; i++) orbitStep(g, idle);
  assert.notEqual(old, b.key);
  assert.equal(g.stars.get(old), null);
  assert.equal(b.x - a.x, 1);
  assert.equal(g.stars.get(a.key), a);
  assert.equal(g.stars.get(b.key), b);
  assert.equal(g.units.length, 2);
  assert.equal(g.ledger[0].winner, '微星 820');
});


test('The first seed deals 47 damage before restoring 41 HP on knockout', () => {
  const g = arena(2);
  const a = g.p, core = a.core;
  const stats = c => [c.hp, c.max, c.atk, c.def, c.links.length];
  assert.deepEqual(stats(core), [172, 172, 120, 42, 0]);
  const before = [a.speed, a.duration + a.recovery];
  g.e.x = a.x + 1;
  orbitStep(g, right);
  assert.equal(g.kills, 1);
  assert.equal(a.cells.length, 2);
  assert.equal(a.core, core);
  assert.deepEqual(stats(core), [166, 172, 180, 32, 1]);
  assert.deepEqual(stats(a.cells[1]), [82, 82, 134, 11, 1]);
  assert.ok(a.speed < before[0]);
  assert.ok(a.duration + a.recovery > before[1]);
});

test('Only orthogonal attachments modify the central pixel', () => {
  const curve = [[120, 42], [180, 32], [120, 42], [96, 63], [60, 84]];
  const arms = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (const [count, expected] of curve.entries()) {
    const shape = initialShape();
    for (const [x, y] of arms.slice(0, count)) shape.push({x, y, rgb: shape[0].rgb});
    if (count) shape.push({x: 1, y: 1, rgb: shape[0].rgb});
    const {core} = makeSide(0, shape, true);
    assert.deepEqual([core.atk, core.def], expected);
  }
});

test('A hash collision between distant tiles cannot hide a hit or erase another point', () => {
  const g = arena(2);
  const x = 40, y = 40, slot = (x >> 3) + (y >> 3) * g.slotCols + (1 << 19);
  const a = {uid: 920, x, y, tint: 1};
  const b = {uid: 921, x: slot % g.slotCols * 8, y: Math.floor(slot / g.slotCols) * 8, tint: 2};
  const c = {uid: 922, x: x + 1, y, tint: 3};
  for (const s of [a, b, c]) placeStar(g, s);
  for (const s of [a, b, c]) assert.equal(g.stars.get(s.key), s);
  removeStar(g, b);
  assert.equal(g.stars.get(b.key), null);
  assert.equal(g.stars.get(c.key), c);
  removeStar(g, c);
  assert.equal(g.stars.get(a.key), a);
  assert.equal(a.alone, true);
});

test('Dense and sparse hulls have exact pixel masks throughout a turn', () => {
  const shape = initialShape();
  for (let x = 1; x <= 90; x++) shape.push({x, y: 0, rgb: shape[0].rgb});
  for (const length of [10, 91]) {
    const a = makeSide(0, shape.slice(0, length), true);
    a.turn = {from: 0};
    for (let i = 0; i <= 12; i++) {
      a.angle = Q * i / 12;
      setPose(a);
      for (const c of a.cells) assert.equal(hullPixel(a, c.dx, c.dy), c);
      assert.equal(!!a.span, length === 10);
      assert.equal(hullPixel(a, -1, -1), undefined);
      if (i) assert.equal(hullPixel(a, length - 1, 0), undefined);
    }
  }
});

test('A KO uses half of the enemy core maximum, preserving damage on other inherited dots', () => {
  const g = arena(3);
  const [a, , b] = g.units;
  const broken = b.core, damaged = b.cells[1], count = b.cells.length;
  a.core.hp = 20;
  a.moving = true;
  broken.hp = 1;
  damaged.hp = 17;
  clashAt(g, a, b, {c: a.core, d: broken, nx: 1, ny: 0});
  assert.equal(a.cells.length, 1 + count);
  assert.equal(broken.max, 251);
  assert.equal(a.core.hp, 145);
  assert.ok(a.cells.includes(broken) && a.cells.includes(damaged));
  assert.equal(broken.hp, broken.max);
  assert.equal(damaged.hp, 17);
});

test('When the enemy moves first, recovery and the displayed gain stop at the player maximum', () => {
  const g = arena(2), {p, e} = g;
  const gains = [];
  g.notify = (type, value) => { if (type === 'gain') gains.push(value.healed); };
  p.core.hp = p.core.max - 6;
  p.moving = true;
  clashAt(g, e, p, {c: e.core, d: p.core, nx: -1, ny: 0});
  assert.equal(g.kills, 1);
  assert.equal(p.core.hp, p.core.max);
  assert.deepEqual(gains, [6]);
});

test('Breaking a hull pixel does not heal the player', () => {
  const g = arena(3), [p, , b] = g.units;
  p.core.hp = 55;
  p.moving = true;
  const tip = b.cells.find(c => c !== b.core && c.links.length === 1);
  tip.hp = 1;
  clashAt(g, p, b, {c: p.core, d: tip, nx: 1, ny: 0});
  assert.ok(p.cells.includes(tip));
  assert.equal(g.kills, 0);
  assert.equal(p.core.hp, 55);
});

test('Mutual core destruction never heals or revives the player', () => {
  const g = arena(2), {p, e} = g;
  p.core.hp = e.core.hp = 1;
  p.moving = e.moving = true;
  clashAt(g, p, e, {c: p.core, d: e.core, nx: 1, ny: 0});
  assert.equal(p.cells.length, 0);
  assert.equal(e.cells.length, 0);
  assert.ok(p.core.hp <= 0);
  assert.equal(g.kills, 0);
});
