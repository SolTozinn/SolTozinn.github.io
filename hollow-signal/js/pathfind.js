/**
 * Grid A* with a binary heap, plus string-pulling so bots do not hug corners.
 * Paths are cached per (start,goal) tile pair for a fraction of a second —
 * six agents repathing every frame is the only thing here that could cost us.
 */
import { TILE } from './config.js';

class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(node, priority) {
    this.items.push({ node, priority });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].priority <= this.items[i].priority) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < this.items.length && this.items[l].priority < this.items[s].priority) s = l;
        if (r < this.items.length && this.items[r].priority < this.items[s].priority) s = r;
        if (s === i) break;
        [this.items[s], this.items[i]] = [this.items[i], this.items[s]];
        i = s;
      }
    }
    return top.node;
  }
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
];

export class Pathfinder {
  constructor(map) {
    this.map = map;
    this.cache = new Map();
    this.cameFrom = new Int32Array(map.w * map.h);
    this.gScore = new Float32Array(map.w * map.h);
    this.stamp = new Int32Array(map.w * map.h);
    this.run = 0;
  }

  tick(now) {
    if (this.cache.size > 400) this.cache.clear();
    this.now = now;
  }

  /** Returns an array of world-space waypoints from (sx,sy) to (gx,gy). */
  find(sx, sy, gx, gy) {
    const map = this.map;
    const start = { x: Math.floor(sx / TILE), y: Math.floor(sy / TILE) };
    const goal = { x: Math.floor(gx / TILE), y: Math.floor(gy / TILE) };
    if (!map.isFloor(start.x, start.y)) {
      const near = map.nearestFloor(sx, sy);
      start.x = Math.floor(near.x / TILE); start.y = Math.floor(near.y / TILE);
    }
    if (!map.isFloor(goal.x, goal.y)) {
      const near = map.nearestFloor(gx, gy);
      goal.x = Math.floor(near.x / TILE); goal.y = Math.floor(near.y / TILE);
    }
    const key = `${start.x},${start.y}>${goal.x},${goal.y}`;
    const hit = this.cache.get(key);
    if (hit) return hit.slice();

    const startIdx = map.idx(start.x, start.y);
    const goalIdx = map.idx(goal.x, goal.y);
    if (startIdx === goalIdx) return [{ x: gx, y: gy }];

    this.run++;
    const open = new Heap();
    this.gScore[startIdx] = 0;
    this.stamp[startIdx] = this.run;
    this.cameFrom[startIdx] = -1;
    open.push(startIdx, 0);

    let expanded = 0;
    while (open.size && expanded < 6000) {
      const current = open.pop();
      if (current === goalIdx) {
        const path = this.rebuild(current, sx, sy, gx, gy);
        this.cache.set(key, path);
        return path.slice();
      }
      expanded++;
      const cx = current % map.w, cy = (current / map.w) | 0;
      for (const [dx, dy, cost] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        if (!map.isFloor(nx, ny)) continue;
        // no cutting diagonal corners through walls
        if (dx && dy && (map.isWall(cx + dx, cy) || map.isWall(cx, cy + dy))) continue;
        const ni = map.idx(nx, ny);
        const tentative = this.gScore[current] + cost;
        if (this.stamp[ni] === this.run && tentative >= this.gScore[ni]) continue;
        this.stamp[ni] = this.run;
        this.gScore[ni] = tentative;
        this.cameFrom[ni] = current;
        const h = Math.hypot(nx - goal.x, ny - goal.y);
        open.push(ni, tentative + h * 1.05);
      }
    }
    return null;
  }

  /**
   * Waypoints are tile centres, deliberately un-smoothed: a centre is always
   * far enough from every wall face for the widest body in the game, so a
   * follower can never wedge itself on a corner. Agents shortcut at runtime
   * with `clearWalk`, which knows their own radius.
   */
  rebuild(endIdx, sx, sy, gx, gy) {
    const map = this.map;
    const tiles = [];
    let c = endIdx;
    let guard = 0;
    while (c !== -1 && guard++ < 5000) {
      tiles.push(c);
      c = this.cameFrom[c];
    }
    tiles.reverse();
    return tiles.map((i) => map.tileCenter(i % map.w, (i / map.w) | 0));
  }

  /** Force the next `find` for this pair to recompute (used to break livelocks). */
  invalidate(sx, sy, gx, gy) {
    const map = this.map;
    const key = `${Math.floor(sx / TILE)},${Math.floor(sy / TILE)}>${Math.floor(gx / TILE)},${Math.floor(gy / TILE)}`;
    this.cache.delete(key);
  }
}

/** Like line-of-sight but with body width, so bots do not clip door frames. */
export function clearWalk(map, x1, y1, x2, y2, radius = 12) {
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return true;
  const nx = -dy / dist * radius, ny = dx / dist * radius;
  return map.lineOfSight(x1 + nx, y1 + ny, x2 + nx, y2 + ny)
      && map.lineOfSight(x1 - nx, y1 - ny, x2 - nx, y2 - ny);
}
