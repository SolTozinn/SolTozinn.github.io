/** Actors, relays and the small world objects abilities leave behind. */
import { RULES, TILE } from './config.js';

let nextId = 1;

export class Actor {
  constructor(def, opts) {
    this.id = nextId++;
    this.def = def;
    this.side = def.side;            // 'runner' | 'hollow'
    this.name = opts.name;
    this.isBot = !!opts.isBot;
    this.x = opts.x;
    this.y = opts.y;
    this.r = def.side === 'hollow' ? 17 : 14;
    this.facing = -Math.PI / 2;
    this.vx = 0; this.vy = 0;
    this.maxHealth = def.health;
    this.health = def.health;
    this.baseSpeed = def.speed;
    this.state = 'alive';            // alive | downed | dead | escaped
    this.stamina = RULES.staminaMax;
    this.staminaLock = 0;
    this.sprinting = false;
    this.bleed = 0;                  // downed timer, counts up to RULES.bleedOut
    this.reviveProgress = 0;
    this.gateProgress = 0;
    this.cooldown = 0;               // ability / power cooldown
    this.charges = (def.ability && def.ability.charges) || (def.power && def.power.charges) || 0;
    this.maxCharges = this.charges;
    this.attackCd = 0;
    this.windup = 0;
    this.slowUntil = 0; this.slowFactor = 1;
    this.rootUntil = 0;
    this.stunUntil = 0;
    this.revealUntil = 0;
    this.hurtUntil = 0;
    this.phaseUntil = 0;
    this.lungeUntil = 0;
    this.lungeDir = { x: 0, y: 0 };
    this.buffUntil = 0;              // Rook overclock, Mox carry speed, ...
    this.stepTimer = 0;
    this.path = null;
    this.pathAge = 0;
    this.brain = null;
    this.stats = { relayWork: 0, relaysDone: 0, revives: 0, hits: 0, downs: 0, kills: 0, escaped: false, survived: 0 };
    this.spawnX = opts.x; this.spawnY = opts.y;
  }

  get alive() { return this.state === 'alive'; }
  get onField() { return this.state === 'alive' || this.state === 'downed'; }

  speedNow(now) {
    if (this.state === 'downed') return RULES.crawlSpeed;
    let s = this.baseSpeed;
    if (this.sprinting && this.stamina > 0) s *= 1.62;
    if (now < this.slowUntil) s *= this.slowFactor;
    if (now < this.buffUntil) s *= 1.12;
    if (this.side === 'hollow' && now < this.phaseUntil) s = this.def.power.speed;
    if (now < this.rootUntil || now < this.stunUntil) s = 0;
    return s;
  }

  applySlow(now, factor, duration) {
    this.slowUntil = Math.max(this.slowUntil, now + duration);
    this.slowFactor = Math.min(this.slowFactor === 1 ? factor : Math.min(this.slowFactor, factor), factor);
  }

  clearSlowIfExpired(now) { if (now >= this.slowUntil) this.slowFactor = 1; }
}

export class Relay {
  constructor(site, index) {
    this.x = site.x; this.y = site.y;
    this.tx = site.tx; this.ty = site.ty;
    this.index = index;
    this.progress = 0;
    this.done = false;
    this.workers = [];
    this.sparkTimer = 0;
    this.damaged = 0;      // decay timer after a failed calibration
    this.hum = Math.random() * Math.PI * 2;
  }
  get pct() { return Math.min(1, this.progress / RULES.relayWork); }
}

/** Flares, snares, thorn beds, echoes — anything an ability drops on the floor. */
export class WorldObject {
  constructor(kind, x, y, opts = {}) {
    this.id = nextId++;
    this.kind = kind;            // flare | snare | thorn | echo
    this.x = x; this.y = y;
    this.owner = opts.owner || null;
    this.expires = opts.expires || 0;
    this.radius = opts.radius || 30;
    this.data = opts.data || {};
    this.dead = false;
    this.age = 0;
  }
}

export class Particle {
  constructor(x, y, vx, vy, life, color, size = 3) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.life = life; this.maxLife = life; this.color = color; this.size = size;
  }
}

/** Floating text used for damage numbers and callouts. */
export class Popup {
  constructor(x, y, text, color) {
    this.x = x; this.y = y; this.text = text; this.color = color;
    this.life = 1.2;
  }
}

export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
export function tileOf(o) { return { x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE) }; }
