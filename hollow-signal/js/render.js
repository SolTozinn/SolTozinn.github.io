/** Canvas rendering: the facility, the fog, and everything moving inside it. */
import { TILE, PALETTE, RULES } from './config.js';
import { dist } from './entities.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, scale: 1 };
    this.shake = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(320, rect.width);
    this.h = Math.max(240, rect.height);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
  }

  /** World -> screen. */
  toScreen(x, y) {
    return {
      x: (x - this.cam.x) * this.cam.scale + this.w / 2,
      y: (y - this.cam.y) * this.cam.scale + this.h / 2,
    };
  }

  toWorld(sx, sy) {
    return {
      x: (sx - this.w / 2) / this.cam.scale + this.cam.x,
      y: (sy - this.h / 2) / this.cam.scale + this.cam.y,
    };
  }

  draw(match, dt) {
    const ctx = this.ctx;
    const view = match.player && match.player.onField ? match.player : match.hollow;
    const targetScale = Math.max(0.62, Math.min(1.15, this.w / (26 * TILE)));
    this.cam.scale += (targetScale - this.cam.scale) * Math.min(1, dt * 6);
    this.cam.x += (view.x - this.cam.x) * Math.min(1, dt * 8);
    this.cam.y += (view.y - this.cam.y) * Math.min(1, dt * 8);
    this.shake = Math.max(0, this.shake - dt * 3);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, this.w, this.h);

    if (this.shake > 0) {
      ctx.save();
      ctx.translate((Math.random() - 0.5) * this.shake * 12, (Math.random() - 0.5) * this.shake * 12);
    }

    this.drawTiles(match, view);
    this.drawObjects(match);
    this.drawRelays(match);
    this.drawGates(match);
    this.drawParticles(match);
    this.drawActors(match, view);
    this.drawPopups(match);

    if (this.shake > 0) ctx.restore();

    this.drawVignette(match);
    this.drawSkillCheck(match);
    this.drawAuras(match, view);
  }

  visibleTileRange() {
    const tl = this.toWorld(0, 0);
    const br = this.toWorld(this.w, this.h);
    return {
      x0: Math.max(0, Math.floor(tl.x / TILE) - 1),
      y0: Math.max(0, Math.floor(tl.y / TILE) - 1),
      x1: Math.floor(br.x / TILE) + 1,
      y1: Math.floor(br.y / TILE) + 1,
    };
  }

  drawTiles(match, view) {
    const ctx = this.ctx;
    const map = match.map;
    const s = this.cam.scale;
    const { x0, y0, x1, y1 } = this.visibleTileRange();
    for (let ty = y0; ty <= Math.min(map.h - 1, y1); ty++) {
      for (let tx = x0; tx <= Math.min(map.w - 1, x1); tx++) {
        const i = map.idx(tx, ty);
        const vis = match.vis[i];
        const seen = match.seen[i];
        if (!vis && !seen) continue;
        const p = this.toScreen(tx * TILE, ty * TILE);
        const size = TILE * s + 1;
        const wall = map.tiles[i] === 1;
        if (wall) {
          ctx.fillStyle = vis ? PALETTE.wall : PALETTE.wallSeen;
          ctx.fillRect(p.x, p.y, size, size);
          // lit lip on any face that meets open floor: reads as height
          if (vis) {
            ctx.fillStyle = PALETTE.wallEdge;
            if (!map.isWall(tx, ty + 1)) ctx.fillRect(p.x, p.y + size - Math.max(2, 3 * s), size, Math.max(2, 3 * s));
            if (!map.isWall(tx, ty - 1)) ctx.fillRect(p.x, p.y, size, Math.max(1, 2 * s));
          }
        } else {
          const alt = (tx + ty) % 2 === 0;
          ctx.fillStyle = vis ? (alt ? PALETTE.floor : PALETTE.floorAlt) : PALETTE.floorSeen;
          ctx.fillRect(p.x, p.y, size, size);
          if (vis) {
            ctx.strokeStyle = 'rgba(120,150,190,0.05)';
            ctx.lineWidth = 1;
            ctx.strokeRect(p.x + 0.5, p.y + 0.5, size - 1, size - 1);
          }
        }
      }
    }
    // soft light falloff around the viewer
    const c = this.toScreen(view.x, view.y);
    const grad = ctx.createRadialGradient(c.x, c.y, 40 * s, c.x, c.y, 13 * TILE * s);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.7, 'rgba(2,4,8,0.22)');
    grad.addColorStop(1, 'rgba(2,4,8,0.8)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  drawRelays(match) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    const wick = match.player && match.player.def.id === 'wick';
    for (const relay of match.relays) {
      const i = match.map.idx(relay.tx, relay.ty);
      const known = match.vis[i] || match.seen[i] || wick || relay.done;
      if (!known) continue;
      const p = this.toScreen(relay.x, relay.y);
      const r = 17 * s;
      const pulse = 1 + Math.sin(relay.hum) * 0.06;
      ctx.save();
      ctx.globalAlpha = match.vis[i] ? 1 : 0.45;
      ctx.fillStyle = relay.done ? 'rgba(126,242,157,0.14)' : 'rgba(255,198,92,0.10)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6 * pulse, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = relay.done ? PALETTE.relayDone : PALETTE.relay;
      ctx.lineWidth = Math.max(1.5, 3 * s);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();

      ctx.fillStyle = relay.done ? 'rgba(126,242,157,0.35)' : 'rgba(16,22,32,0.9)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r - 3 * s, 0, Math.PI * 2); ctx.fill();

      if (!relay.done && relay.pct > 0) {
        ctx.strokeStyle = PALETTE.relayDone;
        ctx.lineWidth = Math.max(2, 4 * s);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 6 * s, -Math.PI / 2, -Math.PI / 2 + relay.pct * Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = relay.done ? '#0b1a12' : '#ffd98a';
      ctx.font = `${Math.round(13 * s)}px ui-monospace, monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(relay.done ? '✓' : String(relay.index + 1), p.x, p.y + 1);
      ctx.restore();
    }
  }

  drawGates(match) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    for (const gate of match.gates) {
      const i = match.map.idx(gate.tx, gate.ty);
      if (!match.vis[i] && !match.seen[i] && !match.gatesOpen) continue;
      const p = this.toScreen(gate.x, gate.y);
      const r = 30 * s;
      ctx.save();
      const open = match.gatesOpen;
      ctx.globalAlpha = open ? 0.9 : 0.35;
      ctx.strokeStyle = open ? PALETTE.gate : '#40506a';
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.setLineDash([8 * s, 6 * s]);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (open) {
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r);
        g.addColorStop(0, 'rgba(138,180,255,0.5)');
        g.addColorStop(1, 'rgba(138,180,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = open ? '#cfe0ff' : '#5d6f8c';
      ctx.font = `${Math.round(11 * s)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(open ? 'EXIT' : 'SEALED', p.x, p.y + 4 * s);
      ctx.restore();
    }
  }

  drawObjects(match) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    const playerIsHollow = match.player && match.player.side === 'hollow';
    for (const o of match.objects) {
      const i = match.map.idx(Math.floor(o.x / TILE), Math.floor(o.y / TILE));
      const visible = match.vis[i];
      const p = this.toScreen(o.x, o.y);
      ctx.save();
      if (o.kind === 'flare') {
        const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, o.radius * s * 0.6);
        g.addColorStop(0, 'rgba(255,209,102,0.55)');
        g.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, o.radius * s * 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff0c0';
        ctx.beginPath(); ctx.arc(p.x, p.y, 5 * s, 0, Math.PI * 2); ctx.fill();
      } else if (o.kind === 'snare') {
        if (visible || !playerIsHollow) {
          ctx.strokeStyle = 'rgba(255,159,110,0.75)';
          ctx.lineWidth = Math.max(1, 2 * s);
          ctx.beginPath(); ctx.arc(p.x, p.y, o.radius * s, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(p.x - o.radius * s, p.y); ctx.lineTo(p.x + o.radius * s, p.y);
          ctx.stroke();
        }
      } else if (o.kind === 'thorn') {
        if (visible || playerIsHollow) {
          ctx.strokeStyle = 'rgba(126,242,157,0.7)';
          ctx.lineWidth = Math.max(1, 2 * s);
          for (let k = 0; k < 7; k++) {
            const ang = (k / 7) * Math.PI * 2 + o.age * 0.3;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x + Math.cos(ang) * o.radius * s, p.y + Math.sin(ang) * o.radius * s);
            ctx.stroke();
          }
        }
      } else if (o.kind === 'echo') {
        if (visible) {
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#c58aff';
          ctx.beginPath(); ctx.arc(p.x, p.y, 14 * s, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }
  }

  drawActors(match, view) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    const now = match.time;
    const player = match.player;
    const order = [...match.runners, match.hollow].filter((a) => a.onField);

    for (const a of order) {
      const ti = match.map.idx(Math.floor(a.x / TILE), Math.floor(a.y / TILE));
      let visible = !!match.vis[ti] && match.map.lineOfSight(view.x, view.y, a.x, a.y);
      const revealed = now < a.revealUntil;
      if (a === player) visible = true;
      if (player && player.side === 'runner' && a.side === 'runner') visible = true;   // crew always know each other
      if (player && player.side === 'hollow' && a.side === 'hollow') visible = true;
      if (revealed) visible = true;
      if (a.side === 'hollow' && now < a.phaseUntil && a !== player) visible = visible && (now % 0.4 < 0.2);
      if (a.side === 'hollow' && a.def.id === 'veil' && a !== player && dist(a, view) > RULES.terrorRadius * 0.5 && !revealed) visible = false;
      if (!visible) continue;

      const p = this.toScreen(a.x, a.y);
      const r = a.r * s;
      const color = a.def.color;
      ctx.save();
      if (a.state === 'downed') ctx.globalAlpha = 0.75;
      if (a.side === 'hollow' && now < a.phaseUntil) ctx.globalAlpha = 0.4;

      // shadow
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y + r * 0.7, r * 1.05, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();

      if (a.side === 'hollow') {
        const aura = ctx.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, r * 3);
        aura.addColorStop(0, 'rgba(255,77,109,0.28)');
        aura.addColorStop(1, 'rgba(255,77,109,0)');
        ctx.fillStyle = aura;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 3, 0, Math.PI * 2); ctx.fill();
      }

      // body
      ctx.fillStyle = a.state === 'downed' ? '#6b2233' : color;
      ctx.beginPath();
      if (a.state === 'downed') ctx.ellipse(p.x, p.y, r * 1.15, r * 0.65, a.facing, 0, Math.PI * 2);
      else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.stroke();

      if (a === player) {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = Math.max(1, 1.5 * s);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.7, 0, Math.PI * 2); ctx.stroke();
      }

      // facing wedge
      if (a.state !== 'downed') {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a.facing) * r * 1.35, p.y + Math.sin(a.facing) * r * 1.35);
        ctx.lineTo(p.x + Math.cos(a.facing + 2.5) * r * 0.7, p.y + Math.sin(a.facing + 2.5) * r * 0.7);
        ctx.lineTo(p.x + Math.cos(a.facing - 2.5) * r * 0.7, p.y + Math.sin(a.facing - 2.5) * r * 0.7);
        ctx.closePath(); ctx.fill();
      }

      // attack arc telegraph
      if (a.side === 'hollow' && a.windup > 0) {
        const atk = a.def.attack;
        ctx.fillStyle = 'rgba(255,77,109,0.18)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, atk.range * s, a.facing - atk.arc / 2, a.facing + atk.arc / 2);
        ctx.closePath(); ctx.fill();
      }

      // status ring
      if (now < a.rootUntil || now < a.stunUntil) {
        ctx.strokeStyle = '#ff9f6e';
        ctx.lineWidth = Math.max(1.5, 2.5 * s);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.5, 0, Math.PI * 2); ctx.stroke();
      }

      // name + health
      const label = a === player ? 'YOU' : a.name;
      ctx.font = `${Math.round(10 * s)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = a.side === 'hollow' ? '#ffb3c0' : 'rgba(223,231,242,0.85)';
      ctx.fillText(label, p.x, p.y - r - 12 * s);

      if (a.side === 'runner') {
        const bw = 34 * s, bh = 4 * s;
        const frac = a.state === 'downed'
          ? 1 - a.bleed / RULES.bleedOut
          : a.health / a.maxHealth;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(p.x - bw / 2, p.y - r - 9 * s, bw, bh);
        ctx.fillStyle = a.state === 'downed' ? '#ff4d6d' : (frac > 0.6 ? '#7ef29d' : frac > 0.3 ? '#ffc65c' : '#ff4d6d');
        ctx.fillRect(p.x - bw / 2, p.y - r - 9 * s, bw * Math.max(0, frac), bh);
        if (a.state === 'downed' && a.reviveProgress > 0) {
          ctx.fillStyle = '#8ab4ff';
          ctx.fillRect(p.x - bw / 2, p.y - r - 9 * s + bh, bw * (a.reviveProgress / RULES.reviveTime), bh * 0.6);
        }
      }
      ctx.restore();
    }
  }

  drawParticles(match) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    for (const p of match.particles) {
      const sp = this.toScreen(p.x, p.y);
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(sp.x, sp.y, p.size * s, p.size * s);
    }
    ctx.globalAlpha = 1;
  }

  drawPopups(match) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    ctx.textAlign = 'center';
    for (const p of match.popups) {
      const sp = this.toScreen(p.x, p.y);
      ctx.globalAlpha = Math.min(1, p.life);
      ctx.fillStyle = p.color;
      ctx.font = `${Math.round(13 * s)}px ui-monospace, monospace`;
      ctx.fillText(p.text, sp.x, sp.y);
    }
    ctx.globalAlpha = 1;
  }

  /** Off-screen markers: objectives, noise, teammates in trouble. */
  drawAuras(match, view) {
    const ctx = this.ctx;
    const player = match.player;
    if (!player) return;
    const marks = [];
    if (player.side === 'runner') {
      for (const r of match.relays) if (!r.done && (player.def.id === 'wick' || match.gatesOpen === false)) {
        marks.push({ x: r.x, y: r.y, color: r.pct > 0 ? '#ffd98a' : '#7d6a3f', text: `R${r.index + 1}` });
      }
      if (match.gatesOpen) for (const g of match.gates) marks.push({ x: g.x, y: g.y, color: PALETTE.gate, text: 'EXIT' });
      for (const t of match.runners) {
        if (t === player || t.state !== 'downed') continue;
        marks.push({ x: t.x, y: t.y, color: '#ff4d6d', text: 'DOWN' });
      }
    } else {
      for (const r of match.relays) if (!r.done && r.workers.length) marks.push({ x: r.x, y: r.y, color: '#ffd98a', text: 'WORK' });
      for (const t of match.runners) if (t.onField && match.time < t.revealUntil) marks.push({ x: t.x, y: t.y, color: '#ff4d6d', text: t.name });
    }
    for (const n of (match.noiseMarkers || [])) marks.push({ x: n.x, y: n.y, color: '#ffc65c', text: 'NOISE' });

    const pad = 34;
    for (const m of marks) {
      const p = this.toScreen(m.x, m.y);
      const onScreen = p.x > pad && p.x < this.w - pad && p.y > pad && p.y < this.h - pad;
      if (onScreen) continue;
      const cx = this.w / 2, cy = this.h / 2;
      const ang = Math.atan2(p.y - cy, p.x - cx);
      const rx = (this.w / 2 - pad) / Math.abs(Math.cos(ang) || 0.0001);
      const ry = (this.h / 2 - pad) / Math.abs(Math.sin(ang) || 0.0001);
      const rad = Math.min(rx, ry);
      const ex = cx + Math.cos(ang) * rad, ey = cy + Math.sin(ang) * rad;
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(m.text, ex, ey - 9);
      ctx.restore();
    }
  }

  drawVignette(match) {
    const ctx = this.ctx;
    const terror = match.terror || 0;
    const g = ctx.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.25, this.w / 2, this.h / 2, this.h * 0.85);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(${Math.round(14 + terror * 48)},0,${Math.round(8 + terror * 10)},${0.42 + terror * 0.2})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);

    const p = match.player;
    if (p && p.onField && p.side === 'runner') {
      const hurt = 1 - p.health / p.maxHealth;
      if (p.state === 'downed' || hurt > 0.35) {
        ctx.fillStyle = `rgba(120,10,30,${p.state === 'downed' ? 0.22 : hurt * 0.16})`;
        ctx.fillRect(0, 0, this.w, this.h);
      }
    }
  }

  drawSkillCheck(match) {
    const sc = match.skillCheck;
    if (!sc) return;
    const ctx = this.ctx;
    const p = this.toScreen(sc.relay.x, sc.relay.y);
    const R = 52;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = 'rgba(223,231,242,0.35)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = '#7ef29d';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, 0, R, sc.zoneStart - Math.PI / 2, sc.zoneStart + sc.zoneSize - Math.PI / 2); ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sc.angle - Math.PI / 2) * R, Math.sin(sc.angle - Math.PI / 2) * R);
    ctx.stroke();

    ctx.fillStyle = 'rgba(223,231,242,0.8)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPACE', 0, R + 20);
    ctx.restore();
  }
}
