/**
 * HOLLOW SIGNAL — tuning and roster.
 *
 * All distances are in world units (1 tile = TILE units), all durations in
 * seconds, all speeds in units/second.
 */

export const TILE = 44;

export const RULES = {
  matchTime: 300,          // survive this long and the crew wins by default
  relayCount: 5,           // relays that must be brought online
  relayWork: 100,          // progress points per relay
  relayRate: 9,            // points/sec for a single runner
  relayStackPenalty: 0.8,  // each extra runner on a relay contributes this much
  relayMissPenalty: 9,     // progress lost on a failed calibration
  relayRegress: 2.2,       // points/sec a relay decays while unattended & damaged
  gateHold: 5,             // seconds standing in the gate to escape
  reviveTime: 7,
  bleedOut: 55,
  crawlSpeed: 46,
  downedHealth: 100,       // "health" of a downed runner = bleedout scale
  hitInvuln: 0.9,          // i-frames after taking a hit
  staminaMax: 88,
  staminaDrain: 24,
  staminaGain: 12,
  staminaDelay: 1.5,       // pause before stamina regenerates
  terrorRadius: 620,       // heartbeat range
  noiseRelayMiss: 480,     // how far a botched calibration is heard
  lockerHideTime: 0.35,
};

/** Shared visual language. */
export const PALETTE = {
  bg: '#05070c',
  floor: '#18212e',
  floorAlt: '#141c28',
  floorSeen: '#0f151e',
  wall: '#070a10',
  wallSeen: '#05080d',
  wallEdge: '#2b3a4e',
  fog: '#04060a',
  runner: '#7fe3d0',
  hollow: '#ff4d6d',
  relay: '#ffc65c',
  relayDone: '#7ef29d',
  gate: '#8ab4ff',
};

/**
 * Runners (the crew). Every one has a passive that is always on and an
 * active ability on a cooldown.
 */
export const RUNNERS = [
  {
    id: 'wick',
    name: 'WICK',
    role: 'Lamplighter',
    quote: '"Light it up. Let it see us coming."',
    color: '#ffd166',
    cost: 0,
    health: 100,
    speed: 118,
    ability: {
      name: 'Flarelight',
      key: 'Q',
      cooldown: 26,
      duration: 9,
      radius: 430,
      desc: 'Drops a burning flare. Reveals the Hollow inside its glow and blinds it if it walks through.',
    },
    passive: 'Sees relay auras across the whole map.',
    tags: ['Info', 'Easy'],
  },
  {
    id: 'rook',
    name: 'ROOK',
    role: 'Engineer',
    quote: '"Give me ten seconds and a live wire."',
    color: '#8ab4ff',
    cost: 0,
    health: 100,
    speed: 116,
    ability: {
      name: 'Overclock',
      key: 'Q',
      cooldown: 34,
      duration: 8,
      radius: 150,
      desc: 'Slams 22% into the relay you are working and doubles crew repair speed on it.',
    },
    passive: 'Repairs 15% faster and calibration windows are wider.',
    tags: ['Objective', 'Easy'],
  },
  {
    id: 'mox',
    name: 'MOX',
    role: 'Field Medic',
    quote: '"Stay down. I said stay down."',
    color: '#7ef29d',
    cost: 450,
    health: 110,
    speed: 114,
    ability: {
      name: 'Stimshot',
      key: 'Q',
      cooldown: 30,
      heal: 45,
      radius: 190,
      desc: 'Heals the nearest wounded crewmate — or yourself if nobody else is hurt.',
    },
    passive: 'Revives in half the time and picks up speed while carrying the wounded.',
    tags: ['Support', 'Medium'],
  },
  {
    id: 'bell',
    name: 'BELL',
    role: 'Decoy Runner',
    quote: '"Chase the echo, not the girl."',
    color: '#c58aff',
    cost: 700,
    health: 90,
    speed: 124,
    ability: {
      name: 'Echo',
      key: 'Q',
      cooldown: 28,
      duration: 10,
      desc: 'Leaves a running phantom of yourself. Hollow AI commits to it until it is struck.',
    },
    passive: 'Fastest runner alive, and her footsteps make no noise.',
    tags: ['Evasion', 'Medium'],
  },
  {
    id: 'ash',
    name: 'ASH',
    role: 'Saboteur',
    quote: '"Everything breaks. Some things twice."',
    color: '#ff9f6e',
    cost: 900,
    health: 95,
    speed: 118,
    ability: {
      name: 'Snare',
      key: 'Q',
      cooldown: 24,
      charges: 2,
      stun: 2.6,
      desc: 'Plants a wire snare. The first Hollow through it is rooted and revealed.',
    },
    passive: 'Recovers from stuns and grabs noticeably faster.',
    tags: ['Control', 'Hard'],
  },
];

/**
 * Hollows (the hunters). `power` is the active, `attack` is the basic swing
 * every Hollow shares with per-character numbers.
 */
export const HOLLOWS = [
  {
    id: 'gaunt',
    name: 'GAUNT',
    role: 'The Brute',
    quote: '"It does not run. It arrives."',
    color: '#ff4d6d',
    cost: 0,
    health: 1000,
    speed: 147,
    attack: { damage: 34, cooldown: 1.5, range: 62, arc: 1.25, windup: 0.22 },
    power: {
      name: 'Lunge',
      key: 'Q',
      cooldown: 11,
      duration: 0.9,
      speed: 470,
      damage: 40,
      desc: 'Charges forward. Anything caught is hit hard and knocked off its line.',
    },
    passive: 'Breaks through the crew\'s snares in half the time.',
    tags: ['Chase', 'Easy'],
  },
  {
    id: 'veil',
    name: 'VEIL',
    role: 'The Stalker',
    quote: '"You already looked right at it."',
    color: '#b388ff',
    cost: 600,
    health: 850,
    speed: 150,
    attack: { damage: 30, cooldown: 1.5, range: 58, arc: 1.2, windup: 0.18 },
    power: {
      name: 'Phase',
      key: 'Q',
      cooldown: 18,
      duration: 3.4,
      speed: 178,
      desc: 'Goes translucent and walks through walls. Cannot swing until it re-forms.',
    },
    passive: 'Invisible to runners beyond half the terror radius.',
    tags: ['Stealth', 'Medium'],
  },
  {
    id: 'choir',
    name: 'CHOIR',
    role: 'The Voice',
    quote: '"Six throats. One note."',
    color: '#ffd166',
    cost: 850,
    health: 900,
    speed: 141,
    attack: { damage: 28, cooldown: 1.6, range: 58, arc: 1.2, windup: 0.2 },
    power: {
      name: 'Wail',
      key: 'Q',
      cooldown: 16,
      range: 420,
      arc: 0.75,
      damage: 22,
      slow: 3.5,
      desc: 'Screams in a cone. Damages, slows, and lights up everyone it touches.',
    },
    passive: 'Every relay calibration miss is heard from anywhere on the map.',
    tags: ['Ranged', 'Medium'],
  },
  {
    id: 'marrow',
    name: 'MARROW',
    role: 'The Gardener',
    quote: '"Stand still. It grows either way."',
    color: '#7ef29d',
    cost: 1100,
    health: 950,
    speed: 143,
    attack: { damage: 32, cooldown: 1.5, range: 60, arc: 1.2, windup: 0.2 },
    power: {
      name: 'Thornbed',
      key: 'Q',
      cooldown: 13,
      charges: 3,
      root: 2.4,
      damage: 14,
      desc: 'Sows a thorn bed. Roots and bleeds the first runner to cross it.',
    },
    passive: 'Feels the tremor of any relay being worked within 700 units.',
    tags: ['Trap', 'Hard'],
  },
];

export const BY_ID = {};
for (const c of RUNNERS) BY_ID[c.id] = { ...c, side: 'runner' };
for (const c of HOLLOWS) BY_ID[c.id] = { ...c, side: 'hollow' };

/** Crew names for the bots so the scoreboard reads like a lobby. */
export const BOT_NAMES = [
  'delta_ok', 'quietfox', 'hexcrawl', 'nine_lives', 'palegull', 'tinman',
  'sable', 'northwire', 'oddjob', 'ferris', 'lowbeam', 'moth',
];

export const XP_PER_LEVEL = 900;
