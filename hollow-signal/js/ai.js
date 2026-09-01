/**
 * Bot brains.
 *
 * Both sides run the same shape: pick a goal every few tenths of a second,
 * path to it, and spend the character's ability when its own trigger fires.
 * Difficulty scales reaction distance and how reliably a power gets used,
 * not raw stats — a cheating bot reads as unfair long before it reads as hard.
 */
import { dist } from './entities.js';
import { clearWalk } from './pathfind.js';

const REPATH_INTERVAL = 0.45;

function moveTo(match, a, tx, ty, dt) {
  a.pathAge -= dt;
  const goalMoved = !a.goal || Math.hypot(a.goal.x - tx, a.goal.y - ty) > 46;
  if (!a.path || !a.path.length || a.pathAge <= 0 || goalMoved) {
    a.goal = { x: tx, y: ty };
    a.pathAge = REPATH_INTERVAL + Math.random() * 0.25;
    a.path = match.pf.find(a.x, a.y, tx, ty);
  }
  if (!a.path || !a.path.length) {
    const ang = Math.atan2(ty - a.y, tx - a.x);
    a.wantX = Math.cos(ang); a.wantY = Math.sin(ang);
    return Infinity;
  }

  // drop waypoints already behind us
  let node = a.path[0];
  while (a.path.length > 1 && Math.hypot(node.x - a.x, node.y - a.y) < 16) {
    a.path.shift();
    node = a.path[0];
  }
  // cut the corner when the body actually fits through it
  while (a.path.length > 1 && clearWalk(match.map, a.x, a.y, a.path[1].x, a.path[1].y, a.r + 3)) {
    a.path.shift();
    node = a.path[0];
  }

  const ang = Math.atan2(node.y - a.y, node.x - a.x);
  a.wantX = Math.cos(ang);
  a.wantY = Math.sin(ang);

  unstick(match, a, dt);
  return Math.hypot(tx - a.x, ty - a.y);
}

/**
 * Livelock guard. A body pressed into a corner reports "moving" while going
 * nowhere; when that happens we throw the cached route away and sidestep for
 * a moment so the next path starts from somewhere new.
 */
function unstick(match, a, dt) {
  if (a.sidestep > 0) {
    a.sidestep -= dt;
    a.wantX = a.sideDir.x;
    a.wantY = a.sideDir.y;
    return;
  }
  a.stuckTimer = (a.stuckTimer || 0) + dt;
  if (a.stuckTimer < 0.5) return;
  const moved = Math.hypot(a.x - (a.stuckX ?? a.x), a.y - (a.stuckY ?? a.y));
  a.stuckTimer = 0;
  a.stuckX = a.x; a.stuckY = a.y;
  if (moved > 14) return;
  if (a.goal) match.pf.invalidate(a.x, a.y, a.goal.x, a.goal.y);
  a.path = null;
  a.pathAge = 0;
  const turn = (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + Math.random() * 0.7);
  const ang = Math.atan2(a.wantY || 0, a.wantX || 1) + turn;
  a.sideDir = { x: Math.cos(ang), y: Math.sin(ang) };
  a.sidestep = 0.35 + Math.random() * 0.3;
}

function idle(a) { a.wantX = 0; a.wantY = 0; }

function sees(match, a, b, range) {
  return dist(a, b) < range && match.map.lineOfSight(a.x, a.y, b.x, b.y);
}

// ------------------------------------------------------------------ runners

export function runnerBrain(match, a, dt) {
  a.wantRepair = false;
  a.wantRevive = false;
  const now = match.time;
  const skill = match.difficulty.crewSkill;
  const hollow = match.hollow;

  if (a.state === 'downed') {
    // crawl toward a standing teammate, or away from the Hollow if alone
    const helper = match.runners.find((r) => r.state === 'alive');
    if (helper && dist(a, helper) > 60) moveTo(match, a, helper.x, helper.y, dt);
    else if (dist(a, hollow) < 200) {
      const ang = Math.atan2(a.y - hollow.y, a.x - hollow.x);
      a.wantX = Math.cos(ang); a.wantY = Math.sin(ang);
    } else idle(a);
    return;
  }

  const threatRange = 250 * skill;
  const seen = sees(match, a, hollow, threatRange) && hollow.state === 'alive'
    && !(hollow.def.id === 'veil' && now < hollow.phaseUntil);
  const veryClose = dist(a, hollow) < 190;
  if (seen || veryClose) a.lastSeenHollow = now;
  const threatened = now - (a.lastSeenHollow || -99) < 2.5;

  useRunnerAbility(match, a, threatened, seen);

  if (threatened) {
    a.sprinting = a.stamina > 12;
    fleeFrom(match, a, hollow, dt);
    return;
  }
  a.sprinting = a.stamina > 55 && !match.gatesOpen ? false : a.stamina > 30;

  if (match.gatesOpen) {
    const gate = pickGate(match, a);
    a.sprinting = a.stamina > 10;
    const d = moveTo(match, a, gate.x, gate.y, dt);
    if (d < 26) idle(a);
    return;
  }

  // pick up a downed friend when the Hollow is not sitting on them
  let rescue = null, rd = 900;
  for (const t of match.runners) {
    if (t === a || t.state !== 'downed') continue;
    const d = dist(a, t);
    if (d < rd && dist(t, hollow) > 260) { rd = d; rescue = t; }
  }
  if (rescue) {
    const d = moveTo(match, a, rescue.x, rescue.y, dt);
    if (d < 40) { idle(a); a.wantRevive = true; }
    return;
  }

  const relay = pickRelay(match, a);
  if (relay) {
    const d = moveTo(match, a, relay.x, relay.y, dt);
    if (d < 42) { idle(a); a.wantRepair = true; }
    return;
  }
  // nothing left to do but stay lost
  wander(match, a, dt);
}

function pickRelay(match, a) {
  let best = null, score = -Infinity;
  for (const r of match.relays) {
    if (r.done) continue;
    const crowd = match.runners.filter((x) => x !== a && x.state === 'alive' && dist(x, r) < 60).length;
    if (crowd >= 2) continue;
    const d = dist(a, r);
    const s = -d / 100 + r.pct * 2.2 - crowd * 1.6 - (dist(r, match.hollow) < 260 ? 4 : 0);
    if (s > score) { score = s; best = r; }
  }
  return best;
}

function pickGate(match, a) {
  let best = match.gates[0], score = -Infinity;
  for (const g of match.gates) {
    const s = -dist(a, g) / 120 + dist(g, match.hollow) / 220;
    if (s > score) { score = s; best = g; }
  }
  return best;
}

function fleeFrom(match, a, threat, dt) {
  const now = match.time;
  if (!a.fleeTarget || now - (a.fleeSetAt || 0) > 1.6 || dist(a, a.fleeTarget) < 70) {
    const cells = match.map.floorTiles();
    let best = null, score = -Infinity;
    for (let i = 0; i < 60; i++) {
      const c = cells[(Math.random() * cells.length) | 0];
      const p = match.map.tileCenter(c.x, c.y);
      const dThreat = dist(p, threat);
      const dSelf = dist(p, a);
      if (dSelf < 120 || dSelf > 900) continue;
      const hidden = match.map.lineOfSight(p.x, p.y, threat.x, threat.y) ? 0 : 220;
      const s = dThreat + hidden - dSelf * 0.7;
      if (s > score) { score = s; best = p; }
    }
    a.fleeTarget = best || { x: a.spawnX, y: a.spawnY };
    a.fleeSetAt = now;
  }
  moveTo(match, a, a.fleeTarget.x, a.fleeTarget.y, dt);
}

function wander(match, a, dt) {
  const now = match.time;
  if (!a.wanderTarget || now - (a.wanderSetAt || 0) > 4 || dist(a, a.wanderTarget) < 60) {
    const cells = match.map.floorTiles();
    const c = cells[(Math.random() * cells.length) | 0];
    a.wanderTarget = match.map.tileCenter(c.x, c.y);
    a.wanderSetAt = now;
  }
  moveTo(match, a, a.wanderTarget.x, a.wanderTarget.y, dt);
}

function useRunnerAbility(match, a, threatened, seen) {
  if (a.cooldown > 0 && !a.maxCharges) return;
  if (a.maxCharges && a.charges <= 0) return;
  const roll = () => Math.random() < 0.55 * match.difficulty.crewSkill;
  switch (a.def.id) {
    case 'wick':
      if (threatened && seen && roll()) match.useAbility(a);
      break;
    case 'rook': {
      const relay = match.nearestRelay(a, 60);
      if (relay && !relay.done && relay.pct > 0.15 && roll()) match.useAbility(a);
      break;
    }
    case 'mox': {
      const hurt = match.runners.some((t) => t.onField && (t.state === 'downed' || t.health < t.maxHealth * 0.6) && dist(a, t) < 180);
      if (hurt && roll()) match.useAbility(a);
      break;
    }
    case 'bell':
      if (threatened && dist(a, match.hollow) < 260 && roll()) match.useAbility(a);
      break;
    case 'ash':
      if (threatened && dist(a, match.hollow) < 300 && roll()) match.useAbility(a);
      break;
    default: break;
  }
}

// ------------------------------------------------------------------ hollows

export function hollowBrain(match, a, dt) {
  const now = match.time;
  const skill = match.difficulty.hollowSkill;
  a.thinkAt = (a.thinkAt || 0) - dt;

  if (a.thinkAt <= 0) {
    a.thinkAt = 0.25;
    a.target = chooseTarget(match, a, skill);
  }

  const target = a.target;
  if (!target || !targetValid(match, target)) {
    a.target = null;
    patrol(match, a, dt);
    return;
  }

  const d = dist(a, target);
  if (d < 340) a.facing = Math.atan2(target.y - a.y, target.x - a.x);

  // Veil re-forms the moment it is on top of something — phasing past a
  // runner it cannot hit is the one mistake that makes it harmless
  if (a.def.id === 'veil' && now < a.phaseUntil && d < 110) {
    a.phaseUntil = now;
    a.attackCd = Math.min(a.attackCd, 0.3);
    a.buffUntil = now + 2;
    if (match.blocked(a.x, a.y, a.r)) {
      const spot = match.map.nearestFloor(a.x, a.y);
      a.x = spot.x; a.y = spot.y;
    }
  }

  useHollowPower(match, a, target, d, skill);

  const atk = a.def.attack;
  const reach = atk.range * 0.72 + (target.r || 14);
  if (d < reach && now >= a.phaseUntil && match.map.lineOfSight(a.x, a.y, target.x, target.y)) {
    // hesitate a beat on lower difficulties so a hit feels earned
    a.swingDelay = (a.swingDelay || 0) - dt;
    if (a.swingDelay <= 0) {
      a.swingDelay = 0.15 + (1 - skill) * 0.55;
      match.tryAttack(a);
    }
    if (d < reach * 0.6) { idle(a); return; }
  }

  // camping a downed runner: brief, and only when nothing better is close
  if (target.state === 'downed' && d < 90) {
    a.campUntil = a.campUntil || now + 2.5 + skill * 2;
    if (now < a.campUntil) { idle(a); return; }
  } else {
    a.campUntil = 0;
  }

  moveTo(match, a, target.x, target.y, dt);
}

function targetValid(match, t) {
  if (t.kind === 'echo') return !t.dead;
  if (t.isNoise) return match.time - t.t < 8;
  if (t.isRelay) return !t.done;
  return t.onField;
}

function chooseTarget(match, a, skill) {
  const now = match.time;
  const sightRange = 520 + skill * 260;
  let best = null, score = -Infinity;

  for (const r of match.runners) {
    if (!r.onField) continue;
    const d = dist(a, r);
    const visible = d < sightRange && match.map.lineOfSight(a.x, a.y, r.x, r.y);
    const revealed = now < r.revealUntil;
    if (!visible && !revealed) continue;
    let s = 600 - d;
    if (r.state === 'downed') s -= 260;                     // finish, but do not obsess
    if (r.health < r.maxHealth * 0.4) s += 140;             // press the wounded
    if (revealed && !visible) s -= 120;
    if (r === a.lastTarget) s += 60;                        // commitment beats flip-flopping
    if (s > score) { score = s; best = r; }
  }

  // Bell's phantom is bait the AI is meant to bite on
  for (const o of match.objects) {
    if (o.kind !== 'echo' || o.dead) continue;
    const d = dist(a, o);
    if (d < sightRange && match.map.lineOfSight(a.x, a.y, o.x, o.y)) {
      const s = 640 - d + 40;
      if (s > score) { score = s; best = o; }
    }
  }

  if (best) {
    a.lastTarget = best;
    a.memory = { x: best.x, y: best.y, t: now };
    return best;
  }

  // heard a botched calibration
  if (a.noise && now - a.noise.t < 8) {
    return { x: a.noise.x, y: a.noise.y, t: a.noise.t, isNoise: true, r: 10 };
  }

  // otherwise press on to wherever it last had eyes on someone
  if (a.memory && now - a.memory.t < 6) {
    return { x: a.memory.x, y: a.memory.y, t: a.memory.t, isNoise: true, r: 10 };
  }

  // Marrow feels nearby repairs; everyone else has to be close
  const feelRange = a.def.id === 'marrow' ? 700 : 360;
  for (const relay of match.relays) {
    if (relay.done || relay.workers.length === 0) continue;
    if (dist(a, relay) < feelRange) return Object.assign(relay, { isRelay: true, r: 16 });
  }
  return null;
}

function patrol(match, a, dt) {
  const now = match.time;
  if (!a.patrolTarget || now - (a.patrolSetAt || 0) > 6 || dist(a, a.patrolTarget) < 70) {
    let best = null, score = -Infinity;
    const pool = match.gatesOpen ? match.gates : match.relays.filter((r) => !r.done);
    for (const p of (pool.length ? pool : match.relays)) {
      const d = dist(a, p);
      const s = (p.pct !== undefined ? p.pct * 260 : 160) - d * 0.5 + Math.random() * 200;
      if (s > score) { score = s; best = p; }
    }
    a.patrolTarget = best ? { x: best.x, y: best.y } : match.map.crewSpawn;
    a.patrolSetAt = now;
  }
  moveTo(match, a, a.patrolTarget.x, a.patrolTarget.y, dt);
}

function useHollowPower(match, a, target, d, skill) {
  if (a.maxCharges ? a.charges <= 0 : a.cooldown > 0) return;
  if (Math.random() > 0.5 * skill + 0.15) return;
  const los = match.map.lineOfSight(a.x, a.y, target.x, target.y);
  switch (a.def.id) {
    case 'gaunt':
      if (los && d > 90 && d < 320) {
        a.facing = Math.atan2(target.y - a.y, target.x - a.x);
        match.useAbility(a);
      }
      break;
    case 'veil':
      if (d > 260 || !los) match.useAbility(a);
      break;
    case 'choir':
      if (los && d < a.def.power.range * 0.8) {
        a.facing = Math.atan2(target.y - a.y, target.x - a.x);
        match.useAbility(a);
      }
      break;
    case 'marrow':
      if (d < 420 && (target.isRelay || d > 120)) match.useAbility(a);
      break;
    default: break;
  }
}
