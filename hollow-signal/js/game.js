/**
 * The match: world state, rules, combat and win conditions.
 *
 * One Hollow hunts a crew of four Runners. The crew brings five relays online
 * and walks out of a gate; the Hollow tries to put all four down before the
 * clock runs out. Everything the player can do, a bot can do too — the human
 * simply takes over one seat.
 */
import { RULES, TILE, BY_ID, BOT_NAMES } from './config.js';
import { GameMap, computeVisible } from './map.js';
import { Pathfinder } from './pathfind.js';
import { Actor, Relay, WorldObject, Particle, Popup, dist } from './entities.js';
import { runnerBrain, hollowBrain } from './ai.js';
import { makeRng } from './rng.js';

export const DIFFICULTY = {
  rookie:    { label: 'ROOKIE',    hollowSkill: 0.4,  hollowSpeed: 0.88, crewSkill: 1.25, bleed: 1.45 },
  standard:  { label: 'STANDARD',  hollowSkill: 0.72, hollowSpeed: 0.96, crewSkill: 1.08, bleed: 1.1 },
  nightmare: { label: 'NIGHTMARE', hollowSkill: 1.0,  hollowSpeed: 1.09, crewSkill: 0.85, bleed: 0.85 },
};

export class Match {
  constructor(opts) {
    this.opts = opts;
    this.seed = opts.seed ?? (Math.random() * 1e9) | 0;
    this.rng = makeRng(this.seed ^ 0x9e3779b9);
    this.difficulty = DIFFICULTY[opts.difficulty] || DIFFICULTY.standard;
    this.sfx = opts.sfx;
    this.onEvent = opts.onEvent || (() => {});

    this.map = new GameMap(this.seed);
    this.pf = new Pathfinder(this.map);
    this.time = 0;
    this.timeLeft = RULES.matchTime;
    this.phase = 'playing';
    this.result = null;
    this.log = [];
    this.particles = [];
    this.popups = [];
    this.objects = [];
    this.skillCheck = null;
    this.nextSkillCheck = 5;
    this.gatesOpen = false;
    this.escapedCount = 0;
    this.heartbeatTimer = 0;

    this.vis = new Uint8Array(this.map.w * this.map.h);
    this.seen = new Uint8Array(this.map.w * this.map.h);

    this.relays = this.map.relaySites.map((s, i) => new Relay(s, i));
    this.gates = this.map.gates.map((g) => ({ ...g, charge: 0 }));

    this.buildActors();
  }

  buildActors() {
    const { playerSide, playerId, hollowId, crewIds } = this.opts;
    const names = this.rng.shuffle(BOT_NAMES.slice());
    this.actors = [];

    const hollowDef = BY_ID[playerSide === 'hollow' ? playerId : hollowId];
    const hollow = new Actor(hollowDef, {
      name: playerSide === 'hollow' ? (this.opts.playerName || 'YOU') : hollowDef.name,
      isBot: playerSide !== 'hollow',
      x: this.map.hollowSpawn.x,
      y: this.map.hollowSpawn.y,
    });
    hollow.baseSpeed *= this.difficulty.hollowSpeed;
    this.hollow = hollow;
    this.actors.push(hollow);

    const crew = [];
    const crewRoster = crewIds.slice(0, playerSide === 'runner' ? 3 : 4);
    if (playerSide === 'runner') {
      const def = BY_ID[playerId];
      crew.push(new Actor(def, {
        name: this.opts.playerName || 'YOU',
        isBot: false,
        ...this.spawnNear(this.map.crewSpawn, 0),
      }));
    }
    crewRoster.forEach((id, i) => {
      const def = BY_ID[id];
      crew.push(new Actor(def, {
        name: names[i] || `crew_${i}`,
        isBot: true,
        ...this.spawnNear(this.map.crewSpawn, i + 1),
      }));
    });
    this.runners = crew;
    this.actors.push(...crew);
    this.player = this.actors.find((a) => !a.isBot);
    this.pushLog(`The signal is dead. Bring five relays online.`, '#9fb4d0');
  }

  spawnNear(anchor, i) {
    const angle = (i / 4) * Math.PI * 2 + this.rng() * 0.6;
    const r = i === 0 ? 0 : 34 + i * 12;
    const p = this.map.nearestFloor(anchor.x + Math.cos(angle) * r, anchor.y + Math.sin(angle) * r);
    return { x: p.x, y: p.y };
  }

  pushLog(text, color = '#dfe7f2') {
    this.log.push({ text, color, t: this.time });
    if (this.log.length > 5) this.log.shift();
    this.onEvent({ type: 'log', text, color });
  }

  // ---------------------------------------------------------------- update

  update(dt, input) {
    if (this.phase !== 'playing') return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.pf.tick(this.time);

    this.updatePlayer(dt, input);
    for (const a of this.actors) {
      if (a.isBot && a.onField) {
        if (a.side === 'hollow') hollowBrain(this, a, dt);
        else runnerBrain(this, a, dt);
      }
    }
    for (const a of this.actors) this.stepActor(a, dt);
    this.updateRelays(dt);
    this.updateObjects(dt);
    this.updateDowned(dt);
    this.updateGates(dt);
    this.updateSkillCheck(dt, input);
    this.updateFx(dt);
    this.updateAudio(dt);
    this.checkWin();

    if (this.player && this.player.onField) {
      const radius = this.player.side === 'hollow' ? 15 : 12;
      computeVisible(this.map, this.player.x, this.player.y, radius, this.vis);
      for (let i = 0; i < this.vis.length; i++) if (this.vis[i]) this.seen[i] = 1;
    }
  }

  // ---------------------------------------------------------------- input

  updatePlayer(dt, input) {
    const p = this.player;
    if (!p || !p.onField) return;
    const now = this.time;
    let mx = input.move.x, my = input.move.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    p.wantX = mx; p.wantY = my;
    p.sprinting = input.sprint && p.state === 'alive' && (mx || my) && p.stamina > 1 && p.side === 'runner';
    if (p.side === 'hollow') p.sprinting = false;

    if (input.aim) {
      const a = Math.atan2(input.aim.y - p.y, input.aim.x - p.x);
      if (Number.isFinite(a)) p.facing = a;
    } else if (mx || my) {
      p.facing = Math.atan2(my, mx);
    }

    // interaction: repair / revive / gate is resolved in their own systems,
    // this only records intent for this frame.
    p.holdAction = !!input.action;

    if (input.ability && p.cooldown <= 0 && now >= p.stunUntil) this.useAbility(p);
    if (p.side === 'hollow' && input.attack) this.tryAttack(p);
    if (p.side === 'runner' && input.attack && this.skillCheck && this.skillCheck.actor === p) {
      this.resolveSkillCheck();
    }
  }

  // ------------------------------------------------------------- movement

  stepActor(a, dt) {
    if (!a.onField) return;
    const now = this.time;
    a.clearSlowIfExpired(now);
    if (a.cooldown > 0) a.cooldown -= dt;
    if (a.attackCd > 0) a.attackCd -= dt;
    if (a.maxCharges && a.charges < a.maxCharges) {
      a.rechargeTimer = (a.rechargeTimer || 0) + dt;
      const per = (a.def.ability || a.def.power).cooldown;
      if (a.rechargeTimer >= per) { a.rechargeTimer = 0; a.charges++; }
    }

    // windup -> swing
    if (a.windup > 0) {
      a.windup -= dt;
      if (a.windup <= 0) this.landAttack(a);
    }

    let speed = a.speedNow(now);
    let dx = a.wantX || 0, dy = a.wantY || 0;

    if (now < a.lungeUntil) {
      dx = a.lungeDir.x; dy = a.lungeDir.y;
      speed = a.def.power.speed;
    }
    if (a.windup > 0) speed *= 0.45;

    // stamina
    if (a.side === 'runner' && a.state === 'alive') {
      if (a.sprinting && (dx || dy)) {
        a.stamina = Math.max(0, a.stamina - RULES.staminaDrain * dt);
        a.staminaLock = RULES.staminaDelay;
        if (a.stamina <= 0) a.sprinting = false;
      } else {
        a.staminaLock = Math.max(0, a.staminaLock - dt);
        if (a.staminaLock <= 0) a.stamina = Math.min(RULES.staminaMax, a.stamina + RULES.staminaGain * dt);
      }
    }

    const mag = Math.hypot(dx, dy);
    if (mag > 0.001 && speed > 0) {
      dx /= mag; dy /= mag;
      if (!(now < a.lungeUntil) && a.state === 'alive' && !(a.side === 'runner' && this.repairingRelay(a))) {
        a.facing = a.isBot || a.side === 'hollow' ? Math.atan2(dy, dx) : a.facing;
      }
      const ghost = a.side === 'hollow' && now < a.phaseUntil;
      this.moveWithCollision(a, dx * speed * dt, dy * speed * dt, ghost);
      a.stepTimer += speed * dt;
      const stepGap = a.side === 'hollow' ? 60 : 52;
      if (a.stepTimer > stepGap) {
        a.stepTimer = 0;
        this.onFootstep(a);
      }
    }

    if (now < a.lungeUntil) this.lungeContact(a);
  }

  moveWithCollision(a, dx, dy, ghost) {
    if (ghost) {
      a.x = Math.max(TILE * 0.6, Math.min(this.map.w * TILE - TILE * 0.6, a.x + dx));
      a.y = Math.max(TILE * 0.6, Math.min(this.map.h * TILE - TILE * 0.6, a.y + dy));
      return;
    }
    let movedX = false, movedY = false;
    if (!this.blocked(a.x + dx, a.y, a.r)) { a.x += dx; movedX = true; }
    else if (!this.blocked(a.x + dx * 0.5, a.y, a.r)) { a.x += dx * 0.5; movedX = true; }
    if (!this.blocked(a.x, a.y + dy, a.r)) { a.y += dy; movedY = true; }
    else if (!this.blocked(a.x, a.y + dy * 0.5, a.r)) { a.y += dy * 0.5; movedY = true; }

    // pressed straight into a corner: slide along whichever face is open
    if (!movedX && !movedY) {
      const step = Math.hypot(dx, dy);
      for (const [sx, sy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        if (!this.blocked(a.x + sx * step, a.y + sy * step, a.r)) {
          a.x += sx * step * 0.7;
          a.y += sy * step * 0.7;
          break;
        }
      }
    }
  }

  blocked(x, y, r) {
    const minX = Math.floor((x - r) / TILE), maxX = Math.floor((x + r) / TILE);
    const minY = Math.floor((y - r) / TILE), maxY = Math.floor((y + r) / TILE);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (!this.map.isWall(tx, ty)) continue;
        const cx = Math.max(tx * TILE, Math.min(x, tx * TILE + TILE));
        const cy = Math.max(ty * TILE, Math.min(y, ty * TILE + TILE));
        if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true;
      }
    }
    return false;
  }

  onFootstep(a) {
    if (a.def.id === 'bell' && a.side === 'runner') return;   // silent passive
    if (a === this.player) this.sfx.step(0.05);
    else if (this.player && dist(a, this.player) < 420 && this.canSee(this.player, a)) this.sfx.step(0.035);
    if (this.rng() < 0.3) {
      this.particles.push(new Particle(a.x, a.y + 8, (this.rng() - 0.5) * 8, (this.rng() - 0.5) * 8, 0.4, '#2b3a4e', 2));
    }
  }

  canSee(from, to) { return this.map.lineOfSight(from.x, from.y, to.x, to.y); }

  // --------------------------------------------------------------- relays

  repairingRelay(a) {
    if (a.side !== 'runner' || a.state !== 'alive') return null;
    if (!(a.holdAction || (a.isBot && a.wantRepair))) return null;
    const relay = this.nearestRelay(a, 52);
    if (!relay || relay.done) return null;
    // cannot work a relay while the reviving system has claimed you
    if (a.revivingTarget) return null;
    return relay;
  }

  nearestRelay(a, range) {
    let best = null, bd = range;
    for (const r of this.relays) {
      const d = dist(a, r);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  updateRelays(dt) {
    const now = this.time;
    for (const relay of this.relays) relay.workers = [];

    for (const a of this.runners) {
      const relay = this.repairingRelay(a);
      if (relay) relay.workers.push(a);
    }

    for (const relay of this.relays) {
      relay.hum += dt * (1 + relay.pct * 3);
      if (relay.done) continue;
      const n = relay.workers.length;
      if (n > 0) {
        let rate = 0;
        relay.workers.forEach((w, i) => {
          let personal = RULES.relayRate * Math.pow(RULES.relayStackPenalty, i);
          if (w.def.id === 'rook') personal *= 1.15;
          if (w.isBot) personal *= this.difficulty.crewSkill;
          rate += personal;
        });
        if (relay.boostUntil && now < relay.boostUntil) rate *= 2;
        relay.progress = Math.min(RULES.relayWork, relay.progress + rate * dt);
        for (const w of relay.workers) w.stats.relayWork += rate * dt / n;
        relay.sparkTimer -= dt;
        if (relay.sparkTimer <= 0) {
          relay.sparkTimer = 0.25;
          this.spark(relay.x, relay.y, '#ffc65c', 3);
          if (relay.workers.includes(this.player)) this.sfx.repairTick();
        }
        // bots occasionally fumble a calibration, which is loud
        for (const w of relay.workers) {
          if (!w.isBot) continue;
          w.fumbleTimer = (w.fumbleTimer || this.rng.int(6, 14)) - dt;
          if (w.fumbleTimer <= 0) {
            w.fumbleTimer = this.rng.int(9, 18);
            if (this.rng() > 0.55 * this.difficulty.crewSkill) this.relayMiss(relay, w);
          }
        }
      } else if (relay.damaged > 0) {
        relay.damaged -= dt;
        relay.progress = Math.max(0, relay.progress - RULES.relayRegress * dt);
      }

      if (relay.progress >= RULES.relayWork && !relay.done) {
        relay.done = true;
        for (const w of relay.workers) w.stats.relaysDone++;
        this.sfx.relayDone();
        this.spark(relay.x, relay.y, '#7ef29d', 26);
        const left = this.relays.filter((r) => !r.done).length;
        this.pushLog(left ? `Relay online — ${left} left.` : `All relays live. The gates are open.`, '#7ef29d');
        this.onEvent({ type: 'relay', left });
        if (left === 0) this.openGates();
      }
    }
  }

  relayMiss(relay, actor) {
    relay.progress = Math.max(0, relay.progress - RULES.relayMissPenalty);
    relay.damaged = 6;
    this.spark(relay.x, relay.y, '#ff4d6d', 18);
    if (actor === this.player) this.sfx.skillBad();
    else if (this.player && dist(relay, this.player) < 700) this.sfx.skillBad();
    this.popups.push(new Popup(relay.x, relay.y - 24, 'MISFIRE', '#ff4d6d'));
    // the Hollow hears it — Choir hears every miss, anywhere
    const heard = this.hollow.def.id === 'choir' || dist(relay, this.hollow) < RULES.noiseRelayMiss;
    if (heard && this.hollow.isBot) this.hollow.noise = { x: relay.x, y: relay.y, t: this.time };
    if (heard && !this.hollow.isBot) {
      this.popups.push(new Popup(relay.x, relay.y - 40, 'NOISE', '#ffc65c'));
      this.noiseMarkers = this.noiseMarkers || [];
      this.noiseMarkers.push({ x: relay.x, y: relay.y, t: this.time });
    }
  }

  updateSkillCheck(dt, input) {
    const p = this.player;
    if (!p || p.side !== 'runner' || !p.onField) return;
    const relay = this.repairingRelay(p);
    if (!relay) {
      if (this.skillCheck) this.skillCheck = null;
      this.nextSkillCheck = 3 + this.rng() * 3;
      return;
    }
    if (this.skillCheck) {
      const sc = this.skillCheck;
      sc.angle += sc.speed * dt;
      if (sc.angle > Math.PI * 2 + sc.zoneStart) {
        this.skillCheck = null;
        this.relayMiss(relay, p);
        this.nextSkillCheck = 4 + this.rng() * 4;
      }
      return;
    }
    this.nextSkillCheck -= dt;
    if (this.nextSkillCheck <= 0) {
      const wide = p.def.id === 'rook' ? 0.55 : 0.38;
      this.skillCheck = {
        actor: p,
        relay,
        angle: 0,
        speed: 3.1 + this.rng() * 0.9,
        zoneStart: 2.2 + this.rng() * 2.6,
        zoneSize: wide,
      };
      this.sfx.tone({ freq: 480, type: 'square', dur: 0.06, gain: 0.09 });
    }
  }

  resolveSkillCheck() {
    const sc = this.skillCheck;
    if (!sc) return;
    this.skillCheck = null;
    const hit = sc.angle >= sc.zoneStart && sc.angle <= sc.zoneStart + sc.zoneSize;
    const perfect = hit && sc.angle <= sc.zoneStart + sc.zoneSize * 0.3;
    if (hit) {
      sc.relay.progress = Math.min(RULES.relayWork, sc.relay.progress + (perfect ? 12 : 6));
      this.sfx.skillGood();
      this.popups.push(new Popup(sc.relay.x, sc.relay.y - 24, perfect ? 'PERFECT' : 'GOOD', perfect ? '#7ef29d' : '#8ab4ff'));
      this.spark(sc.relay.x, sc.relay.y, '#7ef29d', 8);
    } else {
      this.relayMiss(sc.relay, sc.actor);
    }
    this.nextSkillCheck = 4.5 + this.rng() * 4;
  }

  // ---------------------------------------------------------------- gates

  openGates() {
    this.gatesOpen = true;
    this.sfx.gateOpen();
    this.onEvent({ type: 'gates' });
  }

  updateGates(dt) {
    if (!this.gatesOpen) return;
    for (const gate of this.gates) gate.charge = Math.max(0, gate.charge - dt);
    for (const a of this.runners) {
      if (a.state !== 'alive') continue;
      const gate = this.gates.find((g) => dist(a, g) <= 62);
      if (gate) {
        a.gateProgress += dt;
        gate.charge = Math.min(1, gate.charge + dt * 2);
        if (a.gateProgress >= RULES.gateHold) this.escape(a);
      } else {
        a.gateProgress = Math.max(0, a.gateProgress - dt * 1.5);
      }
    }
  }

  escape(a) {
    a.state = 'escaped';
    a.stats.escaped = true;
    a.stats.survived = this.time;
    this.escapedCount++;
    this.sfx.escape();
    this.pushLog(`${a.name} made it out.`, '#7ef29d');
    this.onEvent({ type: 'escape', actor: a });
  }

  // --------------------------------------------------------------- combat

  tryAttack(a) {
    if (a.attackCd > 0 || a.windup > 0) return;
    if (this.time < a.stunUntil || this.time < a.rootUntil) return;
    if (this.time < a.phaseUntil) return;    // must re-form first
    const atk = a.def.attack;
    a.windup = atk.windup;
    a.attackCd = atk.cooldown;
    this.sfx.swing();
  }

  landAttack(a) {
    const atk = a.def.attack;
    let hitAny = false;
    for (const t of this.runners) {
      if (!t.onField) continue;
      const d = dist(a, t);
      if (d > atk.range + t.r) continue;
      const ang = Math.atan2(t.y - a.y, t.x - a.x);
      let delta = Math.abs(((ang - a.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (delta > atk.arc / 2) continue;
      if (!this.map.lineOfSight(a.x, a.y, t.x, t.y)) continue;
      this.damage(t, atk.damage, a);
      hitAny = true;
    }
    for (const o of this.objects) {
      if (o.kind !== 'echo' || o.dead) continue;
      if (dist(a, o) < atk.range + 14) { o.dead = true; this.spark(o.x, o.y, '#c58aff', 16); }
    }
    if (!hitAny) this.sfx.noise({ dur: 0.12, gain: 0.08, filter: 900 });
  }

  damage(target, amount, source) {
    const now = this.time;
    if (!target.onField) return;
    if (target.state === 'downed') { this.finish(target, source); return; }
    if (now < target.hurtUntil) return;
    target.hurtUntil = now + RULES.hitInvuln;
    target.health -= amount;
    target.revealUntil = Math.max(target.revealUntil, now + 3);
    if (source) source.stats.hits++;
    this.sfx.hit();
    this.popups.push(new Popup(target.x, target.y - 26, `-${Math.round(amount)}`, '#ff4d6d'));
    for (let i = 0; i < 10; i++) {
      const ang = this.rng() * Math.PI * 2;
      this.particles.push(new Particle(target.x, target.y, Math.cos(ang) * 90, Math.sin(ang) * 90, 0.5, '#8b1e2f', 3));
    }
    // a hit always breaks momentum
    target.applySlow(now, 0.55, 1.1);
    if (target.health <= 0) this.down(target, source);
  }

  down(target, source) {
    target.state = 'downed';
    target.health = 0;
    target.bleed = 0;
    target.sprinting = false;
    if (source) source.stats.downs++;
    this.sfx.down();
    this.pushLog(`${target.name} is down.`, '#ff4d6d');
    this.onEvent({ type: 'down', actor: target });
  }

  finish(target, source) {
    target.state = 'dead';
    target.stats.survived = this.time;
    if (source) source.stats.kills++;
    this.sfx.defeat();
    this.spark(target.x, target.y, '#8b1e2f', 24);
    this.pushLog(`${target.name} was taken.`, '#ff4d6d');
    this.onEvent({ type: 'death', actor: target });
  }

  updateDowned(dt) {
    const now = this.time;
    for (const a of this.runners) {
      if (a.state !== 'downed') continue;
      a.bleed += dt / this.difficulty.bleed;
      if (a.bleed >= RULES.bleedOut) { this.finish(a, this.hollow); continue; }
      if (this.rng() < dt * 3) {
        this.particles.push(new Particle(a.x, a.y, (this.rng() - 0.5) * 20, (this.rng() - 0.5) * 20, 0.8, '#8b1e2f', 2));
      }
      // hollow standing on top of a downed runner finishes the job
      if (dist(a, this.hollow) < 34 && this.hollow.attackCd <= 0 && this.hollow.windup <= 0 && this.hollow.isBot) {
        this.hollow.attackCd = 1.2;
        this.finish(a, this.hollow);
      }
    }

    // revives
    for (const rescuer of this.runners) {
      rescuer.revivingTarget = null;
      if (rescuer.state !== 'alive') continue;
      const wants = rescuer.holdAction || (rescuer.isBot && rescuer.wantRevive);
      if (!wants) continue;
      let target = null, bd = 48;
      for (const t of this.runners) {
        if (t === rescuer || t.state !== 'downed') continue;
        const d = dist(rescuer, t);
        if (d < bd) { bd = d; target = t; }
      }
      if (!target) continue;
      rescuer.revivingTarget = target;
      const rate = rescuer.def.id === 'mox' ? 2 : 1;
      target.reviveProgress += dt * rate;
      if (this.rng() < dt * 6) this.particles.push(new Particle(target.x, target.y - 6, (this.rng() - 0.5) * 30, -30, 0.6, '#7ef29d', 2));
      if (target.reviveProgress >= RULES.reviveTime) {
        target.reviveProgress = 0;
        target.state = 'alive';
        target.health = Math.round(target.maxHealth * 0.5);
        target.bleed = 0;
        rescuer.stats.revives++;
        rescuer.buffUntil = this.time + 4;
        this.sfx.revive();
        this.pushLog(`${rescuer.name} pulled ${target.name} back up.`, '#7ef29d');
      }
    }
    for (const t of this.runners) {
      if (t.state === 'downed' && !this.runners.some((r) => r.revivingTarget === t)) {
        t.reviveProgress = Math.max(0, t.reviveProgress - dt * 0.6);
      }
    }
  }

  // ------------------------------------------------------------ abilities

  useAbility(a) {
    const def = a.side === 'runner' ? a.def.ability : a.def.power;
    if (!def) return;
    if (a.maxCharges) {
      if (a.charges <= 0) return;
      a.charges--;
      a.cooldown = 1.2;
    } else {
      a.cooldown = def.cooldown;
    }
    const now = this.time;
    switch (a.def.id) {
      case 'wick': {
        this.objects.push(new WorldObject('flare', a.x, a.y, { owner: a, expires: now + def.duration, radius: def.radius }));
        this.sfx.ability();
        this.spark(a.x, a.y, '#ffd166', 18);
        break;
      }
      case 'rook': {
        const relay = this.nearestRelay(a, def.radius);
        if (relay && !relay.done) {
          relay.progress = Math.min(RULES.relayWork, relay.progress + RULES.relayWork * 0.22);
          relay.boostUntil = now + def.duration;
          this.spark(relay.x, relay.y, '#8ab4ff', 22);
          this.popups.push(new Popup(relay.x, relay.y - 30, 'OVERCLOCK', '#8ab4ff'));
        } else {
          a.buffUntil = now + def.duration;
        }
        this.sfx.ability();
        break;
      }
      case 'mox': {
        let target = null, bd = def.radius;
        for (const t of this.runners) {
          if (t === a || !t.onField) continue;
          if (t.state === 'alive' && t.health >= t.maxHealth) continue;
          const d = dist(a, t);
          if (d < bd) { bd = d; target = t; }
        }
        if (!target) target = a;
        if (target.state === 'downed') {
          target.reviveProgress = Math.min(RULES.reviveTime, target.reviveProgress + RULES.reviveTime * 0.4);
        } else {
          target.health = Math.min(target.maxHealth, target.health + def.heal);
          this.popups.push(new Popup(target.x, target.y - 26, `+${def.heal}`, '#7ef29d'));
        }
        this.spark(target.x, target.y, '#7ef29d', 14);
        this.sfx.ability();
        break;
      }
      case 'bell': {
        const dir = a.facing;
        this.objects.push(new WorldObject('echo', a.x, a.y, {
          owner: a, expires: now + def.duration, radius: 16,
          data: { dir, speed: 120, repath: 0, path: null },
        }));
        a.applySlow(now, 1.25, 2.2);   // brief burst of speed for the real Bell
        this.sfx.ability();
        break;
      }
      case 'ash': {
        this.objects.push(new WorldObject('snare', a.x, a.y, { owner: a, expires: now + 90, radius: 34, data: { stun: def.stun } }));
        this.sfx.ability();
        break;
      }
      case 'gaunt': {
        a.lungeUntil = now + def.duration;
        a.lungeDir = { x: Math.cos(a.facing), y: Math.sin(a.facing) };
        a.lungeHits = new Set();
        this.sfx.power();
        break;
      }
      case 'veil': {
        a.phaseUntil = now + def.duration;
        a.attackCd = Math.max(a.attackCd, def.duration);
        this.sfx.power();
        break;
      }
      case 'choir': {
        this.sfx.wail();
        for (const t of this.runners) {
          if (!t.onField) continue;
          const d = dist(a, t);
          if (d > def.range) continue;
          const ang = Math.atan2(t.y - a.y, t.x - a.x);
          const delta = Math.abs(((ang - a.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (delta > def.arc) continue;
          if (!this.map.lineOfSight(a.x, a.y, t.x, t.y)) continue;
          this.damage(t, def.damage, a);
          t.applySlow(now, 0.6, def.slow);
          t.revealUntil = now + 6;
        }
        for (let i = 0; i < 24; i++) {
          const spread = (this.rng() - 0.5) * def.arc * 2;
          const sp = 260 + this.rng() * 220;
          this.particles.push(new Particle(a.x, a.y, Math.cos(a.facing + spread) * sp, Math.sin(a.facing + spread) * sp, 0.5, '#ffd166', 3));
        }
        break;
      }
      case 'marrow': {
        this.objects.push(new WorldObject('thorn', a.x, a.y, {
          owner: a, expires: now + 120, radius: 40,
          data: { root: def.root, damage: def.damage },
        }));
        this.sfx.power();
        break;
      }
      default: break;
    }
  }

  lungeContact(a) {
    const def = a.def.power;
    for (const t of this.runners) {
      if (!t.onField || (a.lungeHits && a.lungeHits.has(t.id))) continue;
      if (dist(a, t) < a.r + t.r + 8) {
        a.lungeHits.add(t.id);
        this.damage(t, def.damage, a);
        a.lungeUntil = 0;
      }
    }
    if (this.blocked(a.x + a.lungeDir.x * 12, a.y + a.lungeDir.y * 12, a.r)) {
      a.lungeUntil = 0;
      this.spark(a.x, a.y, '#ff4d6d', 10);
    }
  }

  updateObjects(dt) {
    const now = this.time;
    for (const o of this.objects) {
      o.age += dt;
      if (o.expires && now > o.expires) o.dead = true;
      if (o.dead) continue;
      switch (o.kind) {
        case 'flare': {
          if (this.rng() < dt * 20) {
            this.particles.push(new Particle(o.x, o.y, (this.rng() - 0.5) * 40, -40 - this.rng() * 40, 0.6, '#ffd166', 3));
          }
          if (dist(o, this.hollow) < o.radius && this.map.lineOfSight(o.x, o.y, this.hollow.x, this.hollow.y)) {
            this.hollow.revealUntil = Math.max(this.hollow.revealUntil, now + 1.5);
            if (dist(o, this.hollow) < 90) this.hollow.applySlow(now, 0.82, 0.6);
          }
          break;
        }
        case 'snare': {
          if (dist(o, this.hollow) < o.radius) {
            o.dead = true;
            const factor = this.hollow.def.id === 'gaunt' ? 0.5 : 1;
            this.hollow.rootUntil = now + o.data.stun * factor;
            this.hollow.revealUntil = now + 6;
            this.hollow.lungeUntil = 0;
            this.sfx.hit();
            this.popups.push(new Popup(this.hollow.x, this.hollow.y - 34, 'SNARED', '#ff9f6e'));
            this.spark(o.x, o.y, '#ff9f6e', 20);
          }
          break;
        }
        case 'thorn': {
          for (const t of this.runners) {
            if (!t.onField || t.state === 'downed') continue;
            if (dist(o, t) < o.radius) {
              o.dead = true;
              t.rootUntil = now + o.data.root;
              t.revealUntil = now + 6;
              this.damage(t, o.data.damage, this.hollow);
              this.popups.push(new Popup(t.x, t.y - 34, 'ROOTED', '#7ef29d'));
              this.spark(o.x, o.y, '#7ef29d', 18);
              break;
            }
          }
          break;
        }
        case 'echo': {
          // the phantom sprints away in a straight-ish line, turning at walls
          const d = o.data;
          d.repath -= dt;
          if (this.blocked(o.x + Math.cos(d.dir) * 22, o.y + Math.sin(d.dir) * 22, 12) || d.repath <= 0) {
            d.dir += (this.rng() - 0.5) * 1.6 + 0.9;
            d.repath = 0.6 + this.rng() * 0.8;
          }
          const nx = Math.cos(d.dir) * d.speed * dt, ny = Math.sin(d.dir) * d.speed * dt;
          if (!this.blocked(o.x + nx, o.y + ny, 12)) { o.x += nx; o.y += ny; }
          if (this.rng() < dt * 12) {
            this.particles.push(new Particle(o.x, o.y, (this.rng() - 0.5) * 20, (this.rng() - 0.5) * 20, 0.5, '#c58aff', 2));
          }
          break;
        }
        default: break;
      }
    }
    this.objects = this.objects.filter((o) => !o.dead);
    if (this.noiseMarkers) this.noiseMarkers = this.noiseMarkers.filter((n) => now - n.t < 6);
  }

  // ------------------------------------------------------------------- fx

  spark(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const sp = 40 + this.rng() * 160;
      this.particles.push(new Particle(x, y, Math.cos(ang) * sp, Math.sin(ang) * sp, 0.3 + this.rng() * 0.5, color, 2 + this.rng() * 2));
    }
  }

  updateFx(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.92; p.vy *= 0.92;
      p.life -= dt;
    }
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.popups) { p.y -= dt * 22; p.life -= dt; }
    this.popups = this.popups.filter((p) => p.life > 0);
  }

  updateAudio(dt) {
    const p = this.player;
    if (!p || !p.onField) { this.sfx.setDrone(0.1); return; }
    const d = dist(p, this.hollow);
    let intensity = 0;
    if (p.side === 'runner') {
      intensity = Math.max(0, 1 - d / RULES.terrorRadius);
      if (this.hollow.state !== 'alive') intensity = 0;
      this.heartbeatTimer -= dt;
      if (intensity > 0.12 && this.heartbeatTimer <= 0) {
        this.heartbeatTimer = 1.15 - intensity * 0.7;
        this.sfx.heartbeat(intensity);
      }
    } else {
      let closest = Infinity;
      for (const r of this.runners) if (r.onField) closest = Math.min(closest, dist(p, r));
      intensity = Number.isFinite(closest) ? Math.max(0, 1 - closest / 700) : 0;
    }
    this.terror = intensity;
    this.sfx.setDrone(Math.min(1, intensity + (this.gatesOpen ? 0.25 : 0)));
  }

  // ------------------------------------------------------------ win check

  /** Runners who are out of the Hollow's reach: escaped, or still up at dawn. */
  survivorCount() {
    return this.runners.filter((a) => a.state === 'escaped' || a.state === 'alive' || a.state === 'downed').length;
  }

  checkWin() {
    const remaining = this.runners.filter((a) => a.onField);
    if (remaining.length === 0) {
      const saved = this.escapedCount;
      if (saved >= 3) this.end('crew', 'Most of the crew walked out.');
      else if (saved === 2) this.end('draw', 'Two out, two left behind.');
      else if (saved === 1) this.end('hollow', 'One got out. The rest did not.');
      else this.end('hollow', 'Nobody made it out.');
      return;
    }
    if (this.timeLeft <= 0) {
      const saved = this.survivorCount();
      if (saved >= 3) this.end('crew', 'Dawn. Whatever it was, it let go.');
      else if (saved === 2) this.end('draw', 'Dawn came late for half the crew.');
      else this.end('hollow', 'Dawn found almost nothing left.');
    }
  }

  end(winner, subtitle) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    for (const a of this.runners) if (a.onField && !a.stats.survived) a.stats.survived = this.time;
    this.result = {
      winner,
      subtitle,
      escaped: this.escapedCount,
      relaysDone: this.relays.filter((r) => r.done).length,
      time: this.time,
      player: this.player ? { ...this.player.stats, name: this.player.name, state: this.player.state } : null,
      crew: this.runners.map((a) => ({ name: a.name, char: a.def.name, state: a.state, ...a.stats })),
      hollow: { name: this.hollow.name, char: this.hollow.def.name, ...this.hollow.stats },
    };
    this.sfx.stopDrone();
    const playerWon = this.player && (this.player.side === 'runner'
      ? (winner === 'crew' || this.player.state === 'escaped')
      : winner === 'hollow');
    if (playerWon) this.sfx.victory(); else this.sfx.defeat();
    this.onEvent({ type: 'end', result: this.result });
  }
}
