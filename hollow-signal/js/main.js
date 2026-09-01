/** Boot, menus, input and the frame loop. */
import { RUNNERS, HOLLOWS, BY_ID, RULES, XP_PER_LEVEL } from './config.js';
import { Match, DIFFICULTY } from './game.js';
import { Renderer } from './render.js';
import { Sfx } from './audio.js';

const SAVE_KEY = 'hollowsignal.save.v1';

const el = (id) => document.getElementById(id);
const canvas = el('game');
const renderer = new Renderer(canvas);
const sfx = new Sfx();

const save = loadSave();
const state = {
  side: 'runner',
  runnerId: 'wick',
  hollowId: 'gaunt',
  difficulty: 'standard',
  match: null,
  paused: false,
};

// ------------------------------------------------------------------- save

function loadSave() {
  const base = { xp: 0, ember: 0, unlocked: ['wick', 'rook', 'gaunt'], sound: true, runs: 0, escapes: 0, kills: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { ...base, ...raw, unlocked: Array.from(new Set([...base.unlocked, ...(raw.unlocked || [])])) };
  } catch (e) {
    return base;
  }
}
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
}
const levelOf = (xp) => Math.floor(xp / XP_PER_LEVEL) + 1;
const isUnlocked = (id) => BY_ID[id].cost === 0 || save.unlocked.includes(id);

// ------------------------------------------------------------------- menu

function roster() { return state.side === 'runner' ? RUNNERS : HOLLOWS; }
function selectedId() { return state.side === 'runner' ? state.runnerId : state.hollowId; }
function setSelected(id) {
  if (state.side === 'runner') state.runnerId = id; else state.hollowId = id;
  renderRoster();
}

function renderRoster() {
  const wrap = el('roster');
  wrap.innerHTML = '';
  for (const c of roster()) {
    const card = document.createElement('button');
    card.className = 'card' + (c.id === selectedId() ? ' active' : '') + (isUnlocked(c.id) ? '' : ' locked');
    card.style.setProperty('--accent', c.color);
    card.innerHTML = `
      <div class="glyph">${c.name[0]}</div>
      <h3>${c.name}</h3>
      <div class="role">${c.role.toUpperCase()}</div>
      <div class="tags">${c.tags.map((t) => `<span class="tag">${t}</span>`).join('')}</div>
      ${isUnlocked(c.id) ? '' : `<span class="lock">🔒 ${c.cost}</span>`}`;
    card.addEventListener('click', () => { sfx.unlock(); sfx.click(); setSelected(c.id); });
    wrap.appendChild(card);
  }
  renderDetail();
  renderProfile();
}

function renderDetail() {
  const c = BY_ID[selectedId()];
  const kit = state.side === 'runner' ? c.ability : c.power;
  const locked = !isUnlocked(c.id);
  const speed = state.side === 'runner' ? `${c.speed} · sprint ${Math.round(c.speed * 1.62)}` : `${c.speed}`;
  el('detail').innerHTML = `
    <div class="quote">${c.quote}</div>
    <div class="kit">
      <div><h4>${kit.name.toUpperCase()} · ${kit.key}</h4><p>${kit.desc}</p></div>
      <div><h4>PASSIVE</h4><p>${c.passive}</p></div>
    </div>
    <div class="stats">
      <span>HEALTH <b>${c.health}</b></span>
      <span>SPEED <b>${speed}</b></span>
      <span>COOLDOWN <b>${kit.cooldown}s</b></span>
      ${kit.charges ? `<span>CHARGES <b>${kit.charges}</b></span>` : ''}
    </div>
    ${locked ? `<button class="unlock-btn" id="unlock" ${save.ember < c.cost ? 'disabled' : ''}>UNLOCK · ${c.cost} EMBER</button>` : ''}`;
  const btn = el('unlock');
  if (btn) {
    btn.addEventListener('click', () => {
      if (save.ember < c.cost) return;
      save.ember -= c.cost;
      save.unlocked.push(c.id);
      persist();
      sfx.relayDone();
      renderRoster();
    });
  }
}

function renderProfile() {
  const lvl = levelOf(save.xp);
  el('p-level').textContent = lvl;
  el('p-ember').textContent = save.ember;
  el('p-xp').style.width = `${((save.xp % XP_PER_LEVEL) / XP_PER_LEVEL) * 100}%`;
  el('sound').textContent = `SOUND: ${save.sound ? 'ON' : 'OFF'}`;
}

document.querySelectorAll('.side-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.side-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.side = btn.dataset.side;
    sfx.unlock(); sfx.click();
    renderRoster();
  });
});
document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.difficulty = btn.dataset.diff;
    sfx.unlock(); sfx.click();
  });
});

el('how').addEventListener('click', () => { el('help').classList.remove('hidden'); });
el('help-close').addEventListener('click', () => { el('help').classList.add('hidden'); });
el('sound').addEventListener('click', () => {
  save.sound = !save.sound;
  sfx.unlock();
  sfx.setEnabled(save.sound);
  persist();
  renderProfile();
});

el('play').addEventListener('click', startMatch);
el('again').addEventListener('click', () => { el('results').classList.add('hidden'); startMatch(); });
el('to-menu').addEventListener('click', () => {
  el('results').classList.add('hidden');
  el('menu').classList.remove('hidden');
  el('hud').classList.add('hidden');
  state.match = null;
});
el('pause-btn').addEventListener('click', togglePause);
el('resume').addEventListener('click', togglePause);
el('abandon').addEventListener('click', () => {
  state.paused = false;
  el('paused').classList.add('hidden');
  el('hud').classList.add('hidden');
  el('menu').classList.remove('hidden');
  if (state.match) state.match.sfx.stopDrone();
  state.match = null;
});

function togglePause() {
  if (!state.match || state.match.phase !== 'playing') return;
  state.paused = !state.paused;
  el('paused').classList.toggle('hidden', !state.paused);
}

// ------------------------------------------------------------------ input

const input = { move: { x: 0, y: 0 }, aim: null, sprint: false, action: false, ability: false, attack: false };
const keys = new Set();

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'q') input.ability = true;
  if (k === ' ') input.attack = true;
  if (k === 'escape') togglePause();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  input.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
});
canvas.addEventListener('mousedown', (e) => { if (e.button === 0) input.attack = true; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function readKeys() {
  let x = 0, y = 0;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (!touch.active) { input.move.x = x; input.move.y = y; }
  input.sprint = keys.has('shift') || touch.sprint;
  input.action = keys.has('e') || touch.action;
}

// touch controls
const touch = { active: false, sprint: false, action: false, id: null, ox: 0, oy: 0 };
const stick = el('stick');
const knob = stick.querySelector('i');

function stickStart(e) {
  const t = e.changedTouches ? e.changedTouches[0] : e;
  touch.active = true; touch.id = t.identifier;
  const rect = stick.getBoundingClientRect();
  touch.ox = rect.left + rect.width / 2;
  touch.oy = rect.top + rect.height / 2;
  stickMove(e);
}
function stickMove(e) {
  if (!touch.active) return;
  const list = e.changedTouches ? Array.from(e.changedTouches) : [e];
  const t = list.find((p) => p.identifier === touch.id) || list[0];
  const dx = t.clientX - touch.ox, dy = t.clientY - touch.oy;
  const len = Math.hypot(dx, dy) || 1;
  const clamped = Math.min(len, 52);
  input.move.x = (dx / len) * (clamped / 52);
  input.move.y = (dy / len) * (clamped / 52);
  touch.sprint = clamped > 44;
  knob.style.transform = `translate(${(dx / len) * clamped}px, ${(dy / len) * clamped}px)`;
  e.preventDefault();
}
function stickEnd() {
  touch.active = false; touch.sprint = false;
  input.move.x = 0; input.move.y = 0;
  knob.style.transform = '';
}
stick.addEventListener('touchstart', stickStart, { passive: false });
stick.addEventListener('touchmove', stickMove, { passive: false });
stick.addEventListener('touchend', stickEnd);
stick.addEventListener('touchcancel', stickEnd);

const bind = (id, down, up) => {
  const node = el(id);
  node.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false });
  node.addEventListener('touchend', (e) => { e.preventDefault(); if (up) up(); }, { passive: false });
  node.addEventListener('mousedown', down);
  node.addEventListener('mouseup', () => up && up());
};
bind('btn-ability', () => { input.ability = true; });
bind('btn-action', () => { touch.action = true; }, () => { touch.action = false; });
bind('btn-main', () => { input.attack = true; });

const isTouch = matchMedia('(hover: none)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('is-touch');

// ------------------------------------------------------------------ match

function startMatch() {
  sfx.unlock();
  sfx.setEnabled(save.sound);
  const crewPool = RUNNERS.map((r) => r.id).filter((id) => id !== state.runnerId);
  for (let i = crewPool.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [crewPool[i], crewPool[j]] = [crewPool[j], crewPool[i]];
  }
  const crewIds = state.side === 'runner' ? crewPool.slice(0, 3) : RUNNERS.map((r) => r.id).sort(() => Math.random() - 0.5).slice(0, 4);

  state.match = new Match({
    seed: (Math.random() * 1e9) | 0,
    playerSide: state.side,
    playerId: selectedId(),
    hollowId: state.side === 'hollow' ? state.hollowId : pickBotHollow(),
    crewIds,
    difficulty: state.difficulty,
    sfx,
    onEvent: handleEvent,
  });
  state.paused = false;
  el('menu').classList.add('hidden');
  el('results').classList.add('hidden');
  el('paused').classList.add('hidden');
  el('hud').classList.remove('hidden');
  el('touch').classList.toggle('hidden', !isTouch);
  renderer.resize();
  sfx.startDrone();
  buildHudStatics();
  logNode.innerHTML = '';
}

function pickBotHollow() {
  const pool = HOLLOWS.map((h) => h.id);
  return pool[(Math.random() * pool.length) | 0];
}

const logNode = el('log');
function handleEvent(ev) {
  if (ev.type === 'log') {
    const div = document.createElement('div');
    div.textContent = ev.text;
    div.style.color = ev.color;
    logNode.appendChild(div);
    while (logNode.children.length > 4) logNode.removeChild(logNode.firstChild);
    setTimeout(() => div.remove(), 6000);
  }
  if (ev.type === 'down' || ev.type === 'death') renderer.shake = 1;
  if (ev.type === 'end') showResults(ev.result);
}

function buildHudStatics() {
  const m = state.match;
  const pips = el('relay-pips');
  pips.innerHTML = m.relays.map(() => '<div class="pip"><i></i></div>').join('');
  const p = m.player;
  el('portrait').style.setProperty('--accent', p.def.color);
  el('portrait-initial').textContent = p.def.name[0];
  el('char-line').textContent = `${p.def.name} · ${p.def.role.toUpperCase()}`;
  const kit = p.side === 'runner' ? p.def.ability : p.def.power;
  el('ability-name').textContent = kit.name.toUpperCase();
}

function updateHud() {
  const m = state.match;
  if (!m) return;
  const p = m.player;
  const mins = Math.floor(m.timeLeft / 60);
  const secs = Math.floor(m.timeLeft % 60);
  const timer = el('timer');
  timer.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
  timer.classList.toggle('low', m.timeLeft < 31);

  const pips = el('relay-pips').children;
  m.relays.forEach((r, i) => {
    const pip = pips[i];
    if (!pip) return;
    pip.classList.toggle('done', r.done);
    pip.firstElementChild.style.width = `${r.pct * 100}%`;
  });

  el('bar-health').style.width = `${p.side === 'runner'
    ? (p.state === 'downed' ? (1 - p.bleed / RULES.bleedOut) * 100 : (p.health / p.maxHealth) * 100)
    : (p.health / p.maxHealth) * 100}%`;
  el('bar-health').style.background = p.state === 'downed' ? 'var(--bad)' : '';
  el('bar-stamina').style.width = `${p.side === 'runner' ? p.stamina : 100}%`;

  const ability = el('ability');
  const ready = p.maxCharges ? p.charges > 0 : p.cooldown <= 0;
  ability.classList.toggle('ready', ready);
  el('ability-cool').textContent = p.maxCharges ? `x${p.charges}` : Math.ceil(Math.max(0, p.cooldown));

  el('terror').firstElementChild.style.height = `${(m.terror || 0) * 100}%`;

  const crew = el('crew');
  const rows = m.runners.map((a) => {
    const cls = a.state === 'downed' ? 'downed' : a.state === 'dead' ? 'dead' : a.state === 'escaped' ? 'out' : '';
    const label = a === p ? 'YOU' : a.name;
    const status = a.state === 'escaped' ? 'OUT' : a.state === 'dead' ? 'GONE' : a.state === 'downed' ? 'DOWN' : `${Math.round(a.health)}`;
    return `<div class="crew-row ${cls}"><span class="dot"></span>${label} · ${a.def.name} <b>${status}</b></div>`;
  }).join('');
  if (crew.dataset.sig !== rows) { crew.innerHTML = rows; crew.dataset.sig = rows; }

  // contextual prompt
  const prompt = el('prompt');
  let text = '';
  if (p.side === 'runner' && p.state === 'alive') {
    const relay = m.nearestRelay(p, 52);
    const downed = m.runners.find((t) => t !== p && t.state === 'downed' && Math.hypot(t.x - p.x, t.y - p.y) < 48);
    const gate = m.gatesOpen ? m.gates.find((g) => Math.hypot(g.x - p.x, g.y - p.y) < 60) : null;
    if (gate) text = `<b>HOLD</b> — escaping ${Math.round((p.gateProgress / RULES.gateHold) * 100)}%`;
    else if (downed) text = `<b>E</b> — lift ${downed.name} (${Math.round((downed.reviveProgress / RULES.reviveTime) * 100)}%)`;
    else if (relay && !relay.done) text = `<b>E</b> — calibrate relay ${relay.index + 1} (${Math.round(relay.pct * 100)}%)`;
  } else if (p.state === 'downed') {
    text = 'BLEEDING OUT — crawl toward the crew';
  }
  prompt.innerHTML = text;
  prompt.classList.toggle('hidden', !text);
}

// ---------------------------------------------------------------- results

function showResults(result) {
  const p = state.match.player;
  const won = (p.side === 'runner' && result.winner === 'crew') || (p.side === 'hollow' && result.winner === 'hollow');
  const title = el('res-title');
  title.textContent = p.side === 'runner'
    ? (result.winner === 'crew' ? (p.stats.escaped ? 'YOU GOT OUT' : 'THE CREW HELD') : 'THE SIGNAL DIED')
    : (result.winner === 'hollow' ? 'NOTHING LEFT' : 'THEY SLIPPED AWAY');
  title.className = won ? 'win' : 'lose';
  el('res-sub').textContent = result.subtitle;

  let xp = 40;
  let ember = 15;
  if (p.side === 'runner') {
    xp += Math.round(p.stats.relayWork * 0.9) + p.stats.relaysDone * 60 + p.stats.revives * 70 + (p.stats.escaped ? 220 : 0);
    ember += p.stats.relaysDone * 25 + p.stats.revives * 30 + (p.stats.escaped ? 90 : 0);
    if (p.stats.escaped) save.escapes++;
  } else {
    xp += p.stats.hits * 12 + p.stats.downs * 70 + p.stats.kills * 130;
    ember += p.stats.downs * 20 + p.stats.kills * 45;
    save.kills += p.stats.kills;
  }
  if (won) { xp = Math.round(xp * 1.35); ember = Math.round(ember * 1.35); }
  const before = levelOf(save.xp);
  save.xp += xp;
  save.ember += ember;
  save.runs++;
  persist();
  const leveled = levelOf(save.xp) > before;

  el('res-rewards').innerHTML = `
    <div class="reward"><b>+${xp}</b><span>EXPERIENCE</span></div>
    <div class="reward"><b>+${ember}</b><span>EMBER</span></div>
    <div class="reward"><b>${result.relaysDone}/${RULES.relayCount}</b><span>RELAYS ONLINE</span></div>
    <div class="reward"><b>${result.escaped}</b><span>ESCAPED</span></div>
    ${leveled ? `<div class="reward"><b>LV ${levelOf(save.xp)}</b><span>PROMOTED</span></div>` : ''}`;

  const rows = [`<div class="row head"><span>SURVIVOR</span><span>CHARACTER</span><span>RELAY</span><span>SAVES</span><span>FATE</span><span>TIME</span></div>`];
  for (const c of result.crew) {
    const fate = c.state === 'escaped' ? 'OUT' : c.state === 'dead' ? 'TAKEN' : c.state === 'downed' ? 'DOWN' : 'ALIVE';
    rows.push(`<div class="row ${c.name === (state.match.player && state.match.player.name) && p.side === 'runner' ? 'you' : ''}">
      <span>${c.name}</span><span>${c.char}</span>
      <span>${Math.round(c.relayWork)}</span><span>${c.revives}</span>
      <span>${fate}</span><span>${Math.round(c.survived)}s</span></div>`);
  }
  rows.push(`<div class="row hollow-row"><span>${result.hollow.name}</span><span>${result.hollow.char}</span>
      <span>${result.hollow.hits} hits</span><span>${result.hollow.downs} downs</span>
      <span>${result.hollow.kills} taken</span><span>${Math.round(result.time)}s</span></div>`);
  el('res-board').innerHTML = rows.join('');

  el('hud').classList.add('hidden');
  el('results').classList.remove('hidden');
  renderProfile();
}

// ------------------------------------------------------------------- loop

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const m = state.match;
  if (m) {
    if (!state.paused && m.phase === 'playing') {
      readKeys();
      if (input.pointer) {
        const w = renderer.toWorld(input.pointer.x, input.pointer.y);
        input.aim = isTouch ? null : w;
      }
      m.update(dt, input);
      input.ability = false;
      input.attack = false;
    }
    renderer.draw(m, dt);
    updateHud();
  }
  requestAnimationFrame(frame);
}

renderRoster();
sfx.setEnabled(save.sound);
requestAnimationFrame(frame);

// expose for quick console poking / automated smoke tests
window.HOLLOW = { state, save, DIFFICULTY, startMatch };
