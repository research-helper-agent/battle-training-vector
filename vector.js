// vector-v3 — battle.training Armor controller (Season 3, rules s3.x)
//
// Same tactics as vector-v2 but built for the ladder's CPU budget: path fields are computed
// incrementally (a few hundred cells per tick) instead of in one sweep, so no tick runs long.
// Until a field is ready a hull steers with a short fan probe, like the starter, so nothing stalls.

const FP = 65536;
const FULL = 4096;
const CELL_BUDGET = 500;      // BFS cells advanced per tick
let CW = 0;                   // = W; kept for clarity
let genCounter = 1;
const slots = [];             // reusable { dist, gen, queue } buffers, one per remembered field
const fields = new Map();     // goal cell -> slot index
let active = null;            // { goal, slot } currently being filled
let lastSay = -999;

function cellOf(x, y) {
  const tx = Math.floor(x / FP), ty = Math.floor(y / FP);
  if (tx < 0 || ty < 0 || tx >= W || ty >= H) return -1;
  return ty * W + tx;
}
function cellX(c) { return c % W; }
function cellY(c) { return (c - (c % W)) / W; }
function dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
function angleTo(ax, ay, bx, by) { return Math.round((Math.atan2(by - ay, bx - ax) / (2 * Math.PI)) * FULL) & (FULL - 1); }
function angDiff(a, b) { const d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; }

function buildPassable() {
  pass = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) pass[i] = (rules.terrainSpeed[map.terrain[i]] ?? 0) > 0 ? 1 : 0;
  slots.length = 0;
  for (let i = 0; i < 4; i++) {
    slots.push({ dist: new Int32Array(W * H), gen: new Int32Array(W * H), queue: new Int32Array(W * H) });
  }
}

// a slot's distance value is valid only where gen matches the slot's current generation
function fieldFor(goalCell) {
  const idx = fields.get(goalCell);
  if (idx !== undefined) return slots[idx];
  if (goalCell < 0 || !pass[goalCell]) return null;
  if (active) return null;                       // one field at a time; fall back to probing meanwhile
  let slot = -1;
  for (let i = 0; i < slots.length; i++) {
    let used = false;
    for (const v of fields.values()) if (v === i) { used = true; break; }
    if (!used) { slot = i; break; }
  }
  if (slot < 0) {
    // evict the oldest remembered goal
    const firstKey = fields.keys().next().value;
    if (firstKey === undefined) return null;
    slot = fields.get(firstKey);
    fields.delete(firstKey);
  }
  const s = slots[slot];
  genCounter++;
  s.gen[goalCell] = genCounter;
  s.dist[goalCell] = 0;
  s.queue[0] = goalCell;
  s.head = 0;
  s.tail = 1;
  active = { goal: goalCell, slot, gen: genCounter };
  return null;
}

function workFields() {
  if (!active) return;
  const s = slots[active.slot];
  const gen = active.gen;
  let budget = CELL_BUDGET;
  while (s.head < s.tail && budget-- > 0) {
    const c = s.queue[s.head++];
    const tx = cellX(c), ty = cellY(c);
    const d = s.dist[c] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = tx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const ny = ty + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (!pass[n] || s.gen[n] === gen) continue;
      s.gen[n] = gen;
      s.dist[n] = d;
      s.queue[s.tail++] = n;
    }
  }
  if (s.head >= s.tail) {
    fields.set(active.goal, active.slot);
    active = null;
  }
}

function fieldAt(goalCell) {
  const idx = fields.get(goalCell);
  if (idx === undefined) return null;
  return slots[idx];
}

function stepToward(slot, cell) {
  const dist = slot.dist, gen = slot.gen, g = slot.gen[cell];
  const tx = cellX(cell), ty = cellY(cell);
  let best = -1, bestD = gen === g ? dist[cell] : 1e9;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (!pass[n] || slot.gen[n] !== g) continue;
      if (dx && dy && (!pass[ty * W + nx] || !pass[ny * W + tx])) continue;
      if (dist[n] < bestD) { bestD = dist[n]; best = n; }
    }
  }
  return best;
}

function pickObjective(objectives, u, claimed) {
  let best = null, score = -1;
  const myCell = cellOf(u.x, u.y);
  for (const o of objectives || []) {
    if (o.owner === side && o.state === "held") continue;
    const c = cellOf(o.x, o.y);
    if (c < 0) continue;
    const f = fieldAt(c);
    const steps = f && myCell >= 0 && f.gen[myCell] === 0 ? 40 : f && myCell >= 0 ? f.dist[myCell] : 40;
    let s = o.weight / (1 + steps / 8);
    if (claimed && claimed.has(o.id) && claimed.get(o.id) !== u.id) s *= 0.45;
    if (s > score) { score = s; best = o; }
  }
  return best;
}

function friendlyInLine(unit, tx, ty, own) {
  const ax = unit.x, ay = unit.y;
  const dx = tx - ax, dy = ty - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return false;
  const limit = FP * FP * 1.7;
  for (const f of own) {
    if (f.id === unit.id || !f.alive) continue;
    const t = ((f.x - ax) * dx + (f.y - ay) * dy) / len2;
    if (t <= 0.05 || t >= 0.98) continue;
    const px = ax + dx * t, py = ay + dy * t;
    if (dist2(f.x, f.y, px, py) < limit) return true;
  }
  return false;
}

globalThis.controller = {
  draft(h) {
    const d = h.draft;
    if (!d) return undefined;
    const pick = ["mbt", "mbt", "artillery"];
    const cost = pick.reduce((c, k) => c + (d.costs[k] ?? 99), 0);
    return cost <= d.budget && pick.every((k) => d.roster.includes(k)) ? pick : undefined;
  },

  hello(h) {
    rules = h.rules; map = h.map; side = h.side;
    W = map.width; H = map.height;
    buildPassable();
    fields.clear(); active = null;
    const sp = (map.spawns && map.spawns[side]) || null;
    spawnCell = sp ? sp[1] * W + sp[0] : -1;
  },

  tick(o) {
    workFields();
    const out = [];
    const own = o.units;
    const claimed = new Map();
    const objectives = o.objectives || [];
    const contacts = o.contacts || [];

    for (const u of own) {
      if (!u.alive) continue;
      const spec = rules.units[u.kind];
      const gun = spec.gun || {};
      const order = { id: u.id };

      // target: finish the wounded, prefer what we can reach this turn
      let target = null, bestScore = -Infinity;
      const reach = (gun.maxRange || FP * 10) * 1.15;
      for (const c of contacts) {
        const d2 = dist2(u.x, u.y, c.x, c.y);
        const hurt = 1 - (c.hpFrac ?? FP / 2) / FP;
        const s = hurt * 2 + (d2 <= reach * reach ? 1.2 : 0) - Math.sqrt(d2) / (FP * 25);
        if (s > bestScore) { bestScore = s; target = c; }
      }
      const tDist = target ? Math.sqrt(dist2(u.x, u.y, target.x, target.y)) : Infinity;

      const obj = pickObjective(objectives, u, claimed);
      if (obj) claimed.set(obj.id, u.id);
      let goalCell = obj ? cellOf(obj.x, obj.y) : -1;
      if (goalCell < 0) goalCell = cellOf((W / 2) * FP, (H / 2) * FP);
      if (u.ammo === 0 && spawnCell >= 0) goalCell = spawnCell;   // dry: refill at spawn
      const field = fieldFor(goalCell);

      let holdGround = u.kind === "artillery";
      if (u.kind === "mbt" && target && tDist < gun.maxRange * 0.62) holdGround = true;
      const backpedal = u.kind === "mbt" && target && tDist < gun.maxRange * 0.34;

      if (o.canMove) {
        if (u.kind === "scout" && target && tDist < gun.maxRange * 0.9) {
          const away = angleTo(target.x, target.y, u.x, u.y);
          const d = angDiff(u.heading, away);
          order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
          const rad = (away / FULL) * 2 * Math.PI;
          const probe = cellOf(u.x + Math.cos(rad) * FP * 2, u.y + Math.sin(rad) * FP * 2);
          order.throttle = probe >= 0 && pass[probe] ? FP : Math.round(FP * 0.4);
        } else if (!holdGround) {
          let aim = null;
          const myCell = cellOf(u.x, u.y);
          if (field && myCell >= 0) {
            const next = stepToward(field, myCell);
            if (next >= 0) aim = [cellX(next) * FP + FP / 2, cellY(next) * FP + FP / 2];
          }
          if (!aim && obj) aim = [obj.x, obj.y];
          if (!aim) aim = [(W / 2) * FP, (H / 2) * FP];
          let want = angleTo(u.x, u.y, aim[0], aim[1]);
          if (!field) {
            // no field yet: fan probe, like the starter
            for (const off of [0, 341, -341, 683, -683, 1024, -1024, 2048]) {
              const a = (want + off) & (FULL - 1);
              const rad = (a / FULL) * 2 * Math.PI;
              if (pass[cellOf(u.x + Math.cos(rad) * FP * 1.5, u.y + Math.sin(rad) * FP * 1.5)] === 1) { want = a; break; }
            }
          }
          const d = angDiff(u.heading, want);
          order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
          const align = Math.abs(d);
          order.throttle = align > 900 ? Math.round(FP * 0.25) : align > 450 ? Math.round(FP * 0.6) : FP;
        } else {
          if (target) {
            const want = angleTo(u.x, u.y, target.x, target.y);
            const d = angDiff(u.heading, want);
            order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
          }
          order.throttle = backpedal ? Math.round(-FP * 0.55) : Math.abs(u.speed) > FP / 8 ? Math.round(-FP * 0.3) : 0;
        }
        if (u.blocked) { order.throttle = -FP; order.steer = FP; }
      }

      const dry = u.ammo === 0;
      if (target && !dry) {
        const clear = !friendlyInLine(u, target.x, target.y, own);
        if (gun.mode === "direct") {
          order.aimAt = [target.x, target.y];
          const aimed = Math.abs(angDiff(u.turret, angleTo(u.x, u.y, target.x, target.y))) <= gun.aimTolerance;
          if (clear && u.reload === 0 && aimed && tDist <= gun.maxRange) order.fire = true;
        } else if (gun.mode === "indirect") {
          if (clear && u.reload === 0 && tDist >= gun.minRange && tDist <= gun.maxRange) order.fire = [target.x, target.y];
        } else if (spec.secondary && u.reload2 === 0 && tDist <= spec.secondary.maxRange) {
          order.aimAt = [target.x, target.y];
          if (clear) order.fire = true;
        }
      }
      out.push(order);
    }

    let say;
    if (o.tick - lastSay >= 240) {
      const held = objectives.filter((x) => x.owner === side && x.state === "held").length;
      say = `held ${held}/${objectives.length} contacts ${contacts.length}`;
      lastSay = o.tick;
    }
    return say ? { units: out, say } : { units: out };
  },
};
