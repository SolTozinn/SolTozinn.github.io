/**
 * Procedural facility generator + tile visibility.
 *
 * The map is a grid of WALL/FLOOR tiles carved by binary space partition:
 * rooms in the leaves, L-corridors between siblings, clutter on top. Relay
 * sites, gates, lockers and spawns are then scattered with minimum-distance
 * rules so no two objectives ever share a corner.
 */
import { TILE } from './config.js';
import { makeRng } from './rng.js';

export const WALL = 1;
export const FLOOR = 0;

export class GameMap {
  constructor(seed, w = 52, h = 42) {
    this.rng = makeRng(seed);
    this.seed = seed;
    this.w = w;
    this.h = h;
    this.tiles = new Uint8Array(w * h).fill(WALL);
    this.rooms = [];
    this.generate();
  }

  idx(x, y) { return y * this.w + x; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  isWall(x, y) { return !this.inBounds(x, y) || this.tiles[this.idx(x, y)] === WALL; }
  isFloor(x, y) { return this.inBounds(x, y) && this.tiles[this.idx(x, y)] === FLOOR; }
  /** World-space wall test, used by movement and raycasts. */
  solidAt(wx, wy) { return this.isWall(Math.floor(wx / TILE), Math.floor(wy / TILE)); }
  tileCenter(x, y) { return { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 }; }

  generate() {
    const rng = this.rng;
    const leaves = [];
    const split = (x, y, w, h, depth) => {
      const canSplit = depth < 5 && (w > 14 || h > 14);
      if (!canSplit || (depth > 2 && rng.chance(0.18))) {
        leaves.push({ x, y, w, h });
        return;
      }
      const horizontal = w < h ? true : h < w ? false : rng.chance(0.5);
      if (horizontal) {
        const cut = Math.floor(h * (0.35 + rng() * 0.3));
        if (cut < 7 || h - cut < 7) { leaves.push({ x, y, w, h }); return; }
        split(x, y, w, cut, depth + 1);
        split(x, y + cut, w, h - cut, depth + 1);
      } else {
        const cut = Math.floor(w * (0.35 + rng() * 0.3));
        if (cut < 7 || w - cut < 7) { leaves.push({ x, y, w, h }); return; }
        split(x, y, cut, h, depth + 1);
        split(x + cut, y, w - cut, h, depth + 1);
      }
    };
    split(1, 1, this.w - 2, this.h - 2, 0);

    for (const leaf of leaves) {
      const rw = Math.max(4, leaf.w - rng.int(2, 4));
      const rh = Math.max(4, leaf.h - rng.int(2, 4));
      const rx = leaf.x + Math.floor((leaf.w - rw) / 2);
      const ry = leaf.y + Math.floor((leaf.h - rh) / 2);
      const room = { x: rx, y: ry, w: rw, h: rh, cx: rx + (rw >> 1), cy: ry + (rh >> 1) };
      this.rooms.push(room);
      this.carveRect(rx, ry, rw, rh);
    }

    // Connect every room to the next one in a shuffled ring so the facility
    // always loops back on itself — dead ends make chases dull.
    const order = this.rng.shuffle(this.rooms.slice());
    for (let i = 0; i < order.length; i++) {
      const a = order[i];
      const b = order[(i + 1) % order.length];
      this.carveCorridor(a.cx, a.cy, b.cx, b.cy);
    }
    for (let i = 0; i < Math.max(2, Math.floor(this.rooms.length / 4)); i++) {
      const a = rng.pick(this.rooms), b = rng.pick(this.rooms);
      this.carveCorridor(a.cx, a.cy, b.cx, b.cy);
    }

    this.addClutter();
    this.keepLargestRegion();
    this.placeFeatures();
  }

  carveRect(x, y, w, h) {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) {
        if (i > 0 && j > 0 && i < this.w - 1 && j < this.h - 1) this.tiles[this.idx(i, j)] = FLOOR;
      }
    }
  }

  carveCorridor(x1, y1, x2, y2) {
    const wide = this.rng.chance(0.45) ? 2 : 1;
    const carve = (x, y) => {
      for (let dy = 0; dy < wide; dy++) {
        for (let dx = 0; dx < wide; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx > 0 && ny > 0 && nx < this.w - 1 && ny < this.h - 1) this.tiles[this.idx(nx, ny)] = FLOOR;
        }
      }
    };
    let x = x1, y = y1;
    const horizFirst = this.rng.chance(0.5);
    if (horizFirst) {
      while (x !== x2) { carve(x, y); x += Math.sign(x2 - x); }
      while (y !== y2) { carve(x, y); y += Math.sign(y2 - y); }
    } else {
      while (y !== y2) { carve(x, y); y += Math.sign(y2 - y); }
      while (x !== x2) { carve(x, y); x += Math.sign(x2 - x); }
    }
    carve(x2, y2);
  }

  /** Pillars and half-walls: the loops that make a chase readable. */
  addClutter() {
    for (const room of this.rooms) {
      if (room.w < 7 || room.h < 7) continue;
      const kind = this.rng.int(0, 3);
      if (kind === 0) {
        for (let i = 0; i < this.rng.int(2, 5); i++) {
          const px = this.rng.int(room.x + 1, room.x + room.w - 2);
          const py = this.rng.int(room.y + 1, room.y + room.h - 2);
          this.tiles[this.idx(px, py)] = WALL;
        }
      } else if (kind === 1) {
        const py = room.y + (room.h >> 1);
        const gap = this.rng.int(room.x + 1, room.x + room.w - 2);
        for (let px = room.x + 1; px < room.x + room.w - 1; px++) {
          if (Math.abs(px - gap) > 1) this.tiles[this.idx(px, py)] = WALL;
        }
      } else if (kind === 2) {
        const px = room.x + (room.w >> 1);
        const gap = this.rng.int(room.y + 1, room.y + room.h - 2);
        for (let py = room.y + 1; py < room.y + room.h - 1; py++) {
          if (Math.abs(py - gap) > 1) this.tiles[this.idx(px, py)] = WALL;
        }
      }
    }
  }

  /** Flood fill from the biggest open area and wall off anything orphaned. */
  keepLargestRegion() {
    const seen = new Int32Array(this.w * this.h).fill(-1);
    const regions = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = this.idx(x, y);
        if (this.tiles[i] === WALL || seen[i] >= 0) continue;
        const id = regions.length;
        const cells = [];
        const stack = [i];
        seen[i] = id;
        while (stack.length) {
          const c = stack.pop();
          cells.push(c);
          const cx = c % this.w, cy = (c / this.w) | 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (!this.inBounds(nx, ny)) continue;
            const ni = this.idx(nx, ny);
            if (this.tiles[ni] === WALL || seen[ni] >= 0) continue;
            seen[ni] = id;
            stack.push(ni);
          }
        }
        regions.push(cells);
      }
    }
    regions.sort((a, b) => b.length - a.length);
    for (let r = 1; r < regions.length; r++) {
      for (const c of regions[r]) this.tiles[c] = WALL;
    }
    this.floorCells = regions[0] || [];
  }

  floorTiles() {
    return this.floorCells.map((c) => ({ x: c % this.w, y: (c / this.w) | 0 }));
  }

  /** Greedy min-distance scatter used for relays, gates, lockers and spawns. */
  scatter(count, minDist, taken = [], filter = null) {
    const cells = this.rng.shuffle(this.floorTiles());
    const out = [];
    for (const c of cells) {
      if (out.length >= count) break;
      if (filter && !filter(c)) continue;
      // keep objectives out of one-tile crevices
      let open = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.isFloor(c.x + dx, c.y + dy)) open++;
      if (open < 3) continue;
      const ok = [...out, ...taken].every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= minDist);
      if (ok) out.push(c);
    }
    return out;
  }

  placeFeatures() {
    const edgeBias = (c) => c.x < 6 || c.y < 5 || c.x > this.w - 7 || c.y > this.h - 6;

    let gates = this.scatter(2, 22, [], edgeBias);
    if (gates.length < 2) gates = this.scatter(2, 12, [], edgeBias);
    if (gates.length < 2) gates = this.scatter(2, 8);
    this.gates = gates.map((g) => ({ ...this.tileCenter(g.x, g.y), tx: g.x, ty: g.y }));

    let relays = this.scatter(5, 11, gates);
    let relaxed = 10;
    while (relays.length < 5 && relaxed > 4) { relays = this.scatter(5, relaxed, gates); relaxed -= 2; }
    this.relaySites = relays.map((r) => ({ ...this.tileCenter(r.x, r.y), tx: r.x, ty: r.y }));

    // Crew spawns cluster together; the Hollow starts as far from them as possible.
    const spawnAnchor = this.rng.pick(this.floorTiles());
    this.crewSpawn = this.tileCenter(spawnAnchor.x, spawnAnchor.y);
    let best = spawnAnchor, bestD = -1;
    for (const c of this.floorTiles()) {
      const d = Math.hypot(c.x - spawnAnchor.x, c.y - spawnAnchor.y);
      if (d > bestD) { bestD = d; best = c; }
    }
    this.hollowSpawn = this.tileCenter(best.x, best.y);
  }

  /** Nearest walkable world position to (wx, wy) — used to un-stick entities. */
  nearestFloor(wx, wy) {
    const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
    if (this.isFloor(tx, ty)) return { x: wx, y: wy };
    for (let r = 1; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          if (this.isFloor(tx + dx, ty + dy)) return this.tileCenter(tx + dx, ty + dy);
        }
      }
    }
    return this.crewSpawn;
  }

  /** Bresenham wall check between two world points. */
  lineOfSight(x1, y1, x2, y2) {
    let tx = Math.floor(x1 / TILE), ty = Math.floor(y1 / TILE);
    const ex = Math.floor(x2 / TILE), ey = Math.floor(y2 / TILE);
    const dx = Math.abs(ex - tx), dy = Math.abs(ey - ty);
    const sx = tx < ex ? 1 : -1, sy = ty < ey ? 1 : -1;
    let err = dx - dy;
    let guard = 0;
    while (guard++ < 400) {
      if (tx === ex && ty === ey) return true;
      if (this.isWall(tx, ty) && guard > 1) return false;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; tx += sx; }
      if (e2 < dx) { err += dx; ty += sy; }
    }
    return false;
  }
}

/**
 * Recursive shadowcasting. Fills `out` (a Uint8Array over the grid) with 1 for
 * every tile the viewer can see, out of a radius given in tiles.
 */
const OCTANTS = [
  [1, 0, 0, 1], [0, 1, 1, 0], [0, -1, 1, 0], [-1, 0, 0, 1],
  [-1, 0, 0, -1], [0, -1, -1, 0], [0, 1, -1, 0], [1, 0, 0, -1],
];

export function computeVisible(map, wx, wy, radiusTiles, out) {
  out.fill(0);
  const ox = Math.floor(wx / TILE), oy = Math.floor(wy / TILE);
  if (!map.inBounds(ox, oy)) return out;
  out[map.idx(ox, oy)] = 1;
  for (const [xx, xy, yx, yy] of OCTANTS) {
    castLight(map, ox, oy, 1, 1.0, 0.0, radiusTiles, xx, xy, yx, yy, out);
  }
  return out;
}

function castLight(map, cx, cy, row, start, end, radius, xx, xy, yx, yy, out) {
  if (start < end) return;
  let newStart = start;
  let blocked = false;
  for (let distance = row; distance <= radius && !blocked; distance++) {
    const deltaY = -distance;
    for (let deltaX = -distance; deltaX <= 0; deltaX++) {
      const currentX = cx + deltaX * xx + deltaY * xy;
      const currentY = cy + deltaX * yx + deltaY * yy;
      const leftSlope = (deltaX - 0.5) / (deltaY + 0.5);
      const rightSlope = (deltaX + 0.5) / (deltaY - 0.5);
      if (!map.inBounds(currentX, currentY) || start < rightSlope) continue;
      if (end > leftSlope) break;
      if (deltaX * deltaX + deltaY * deltaY <= radius * radius) {
        out[map.idx(currentX, currentY)] = 1;
      }
      if (blocked) {
        if (map.isWall(currentX, currentY)) { newStart = rightSlope; continue; }
        blocked = false;
        start = newStart;
      } else if (map.isWall(currentX, currentY) && distance < radius) {
        blocked = true;
        castLight(map, cx, cy, distance + 1, start, leftSlope, radius, xx, xy, yx, yy, out);
        newStart = rightSlope;
      }
    }
  }
}
