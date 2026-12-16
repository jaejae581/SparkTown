import {
  getShopItemById,
  getBuildingUpgradeCost,
  getBuildingStatSummary
} from './shop-items.js';

const TILE_SIZE = 68;
const INITIAL_UNLOCK_RADIUS = 1; // 3x3 around (0,0)

function keyOf(gx, gy) {
  return `${gx},${gy}`;
}

function parseKey(key) {
  const [x, y] = key.split(',').map(Number);
  return { gx: x, gy: y };
}

function hashCoord(gx, gy) {
  let h = Math.imul(gx, 374761393) + Math.imul(gy, 668265263);
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

export function getUnlockCost(gx, gy) {
  const dist = Math.abs(gx) + Math.abs(gy);
  if (dist <= 1) return 0;
  return 3 + (dist - 1) * 2;
}

export class InfiniteGridEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.camX = 0;
    this.camY = 0;
    this.zoom = 1;
    this.minZoom = 0.45;
    this.maxZoom = 2.1;

    this.unlocked = new Set();
    this.buildings = new Map();
    this.clearedNests = new Set();
    this.nestHp = new Map();

    this.enemies = [];
    this.projectiles = [];
    this.beams = [];
    this.packets = [];
    this.ripples = [];
    this.floatingTexts = [];

    this.wave = 0;
    this.waveActive = false;
    this.coreHp = 100;
    this.coreMaxHp = 100;

    this.overclockUntil = 0;
    this.placementItemId = null;
    this.selectedKey = null;
    this.hoverTile = null;

    this.pointer = {
      down: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false
    };

    this.rafId = null;
    this.lastFrameAt = performance.now();
    this.width = 0;
    this.height = 0;
    this.dpr = window.devicePixelRatio || 1;

    this.boundResize = () => this.resize();
    this.boundPointerDown = (e) => this.onPointerDown(e);
    this.boundPointerMove = (e) => this.onPointerMove(e);
    this.boundPointerUp = (e) => this.onPointerUp(e);
    this.boundWheel = (e) => this.onWheel(e);
    this.boundContextMenu = (e) => {
      e.preventDefault();
      if (this.placementItemId) {
        this.setPlacementItem(null);
      } else if (this.selectedKey) {
        this.selectTile(null);
      }
    };

    this.initDefaultGrid();
    this.bindEvents();
    this.resize();
  }

  initDefaultGrid() {
    this.unlocked.clear();
    this.buildings.clear();
    this.clearedNests.clear();
    this.nestHp.clear();

    for (let y = -INITIAL_UNLOCK_RADIUS; y <= INITIAL_UNLOCK_RADIUS; y++) {
      for (let x = -INITIAL_UNLOCK_RADIUS; x <= INITIAL_UNLOCK_RADIUS; x++) {
        this.unlocked.add(keyOf(x, y));
      }
    }
    this.buildings.set('0,0', {
      id: 'core',
      lv: 1,
      angle: 0,
      cooldown: 0
    });
  }

  loadState(saved) {
    this.initDefaultGrid();
    if (!saved || typeof saved !== 'object') return;

    if (Array.isArray(saved.unlocked) && saved.unlocked.length > 0) {
      this.unlocked = new Set(saved.unlocked);
      this.unlocked.add('0,0');
    }
    if (Array.isArray(saved.clearedNests)) {
      this.clearedNests = new Set(saved.clearedNests);
    }
    if (saved.buildings && typeof saved.buildings === 'object') {
      Object.entries(saved.buildings).forEach(([k, val]) => {
        if (!val || !val.id) return;
        if (k === '0,0') return;
        if (!getShopItemById(val.id)) return;
        this.buildings.set(k, {
          id: val.id,
          lv: Math.max(1, Number(val.lv) || 1),
          angle: 0,
          cooldown: 0,
          produceTimer: 0
        });
      });
    }
  }

  serializeState() {
    const buildingsObj = {};
    this.buildings.forEach((b, k) => {
      if (k === '0,0') return;
      buildingsObj[k] = { id: b.id, lv: b.lv || 1 };
    });
    return {
      unlocked: Array.from(this.unlocked),
      buildings: buildingsObj,
      clearedNests: Array.from(this.clearedNests)
    };
  }

  emitChange() {
    this.callbacks.onStateChange?.(this.serializeState());
  }

  bindEvents() {
    window.addEventListener('resize', this.boundResize);
    this.canvas.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    this.canvas.addEventListener('wheel', this.boundWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.boundContextMenu);
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.canvas.removeEventListener('wheel', this.boundWheel);
    this.canvas.removeEventListener('contextmenu', this.boundContextMenu);
  }

  start() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameAt = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameAt) / 1000));
      this.lastFrameAt = now;
      this.update(dt, now);
      this.render(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.width = Math.max(200, Math.floor(rect.width));
    this.height = Math.max(200, Math.floor(rect.height));
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  centerCamera() {
    this.camX = 0;
    this.camY = 0;
    this.zoom = 1;
  }

  screenToWorld(sx, sy) {
    return {
      wx: (sx - this.width / 2) / this.zoom + this.camX,
      wy: (sy - this.height / 2) / this.zoom + this.camY
    };
  }

  worldToScreen(wx, wy) {
    return {
      sx: this.width / 2 + (wx - this.camX) * this.zoom,
      sy: this.height / 2 + (wy - this.camY) * this.zoom
    };
  }

  screenToGrid(sx, sy) {
    const { wx, wy } = this.screenToWorld(sx, sy);
    return {
      gx: Math.round(wx / TILE_SIZE),
      gy: Math.round(wy / TILE_SIZE)
    };
  }

  getTileTerrain(gx, gy) {
    if (Math.abs(gx) <= 1 && Math.abs(gy) <= 1) return 'normal';
    const k = keyOf(gx, gy);
    if (this.clearedNests.has(k)) return 'normal';
    const h = hashCoord(gx, gy);
    const dist = Math.abs(gx) + Math.abs(gy);
    if (dist >= 3 && h < 0.065) return 'enemy_nest';
    if (h >= 0.065 && h < 0.19) return 'vein';
    if (h >= 0.19 && h < 0.27) return 'boost';
    return 'normal';
  }

  isAdjacentToUnlocked(gx, gy) {
    return (
      this.unlocked.has(keyOf(gx + 1, gy)) ||
      this.unlocked.has(keyOf(gx - 1, gy)) ||
      this.unlocked.has(keyOf(gx, gy + 1)) ||
      this.unlocked.has(keyOf(gx, gy - 1))
    );
  }

  setPlacementItem(itemId) {
    this.placementItemId = itemId || null;
    if (this.placementItemId) {
      this.selectedKey = null;
      this.callbacks.onSelectBuilding?.(null);
    }
    this.callbacks.onPlacementChange?.(this.placementItemId);
  }

  selectTile(key) {
    this.selectedKey = key;
    if (!key) {
      this.callbacks.onSelectBuilding?.(null);
      return;
    }
    const b = this.buildings.get(key);
    if (!b || b.id === 'core') {
      this.selectedKey = null;
      this.callbacks.onSelectBuilding?.(null);
      return;
    }
    const meta = getShopItemById(b.id);
    this.callbacks.onSelectBuilding?.({
      key,
      building: b,
      meta,
      upgradeCost: getBuildingUpgradeCost(meta, b.lv),
      statSummary: getBuildingStatSummary(meta, b.lv)
    });
  }

  upgradeSelected() {
    if (!this.selectedKey) return false;
    const b = this.buildings.get(this.selectedKey);
    if (!b || b.id === 'core') return false;
    const meta = getShopItemById(b.id);
    const cost = getBuildingUpgradeCost(meta, b.lv);
    if (cost === null) {
      this.callbacks.onToast?.('최대 레벨 도달', 'info');
      return false;
    }
    if (!this.callbacks.onSpendPixels?.(cost)) {
      this.callbacks.onToast?.(`필요 자원: ${cost} PX`, 'error');
      return false;
    }
    b.lv += 1;
    const { gx, gy } = parseKey(this.selectedKey);
    this.ripples.push({ wx: gx * TILE_SIZE, wy: gy * TILE_SIZE, r: 8, maxR: 52, color: '#ffd166', alpha: 1 });
    this.callbacks.onSound?.('buy');
    this.emitChange();
    this.selectTile(this.selectedKey);
    return true;
  }

  demolishSelected() {
    if (!this.selectedKey || this.selectedKey === '0,0') return false;
    const b = this.buildings.get(this.selectedKey);
    if (!b) return false;
    const meta = getShopItemById(b.id);
    const refund = Math.max(1, Math.floor((meta?.price || 4) * 0.5));
    this.buildings.delete(this.selectedKey);
    this.callbacks.onGainPixels?.(refund);
    this.callbacks.onToast?.(`철거 완료 (+${refund} PX)`, 'success');
    this.callbacks.onSound?.('buy');
    this.selectTile(null);
    this.emitChange();
    return true;
  }

  triggerMathSpark() {
    const now = performance.now();
    this.overclockUntil = Math.max(now, this.overclockUntil) + 6000;
    if (this.overclockUntil - now > 12000) {
      this.overclockUntil = now + 12000;
    }
    this.ripples.push({
      wx: 0,
      wy: 0,
      r: 12,
      maxR: 260,
      color: '#ffd166',
      alpha: 0.95
    });

    // Zap nearest living enemy or enemy nest in range of any building
    if (this.enemies.length > 0) {
      let nearest = this.enemies[0];
      let bestD = Infinity;
      this.enemies.forEach((e) => {
        const d = Math.hypot(e.wx, e.wy);
        if (d < bestD) {
          bestD = d;
          nearest = e;
        }
      });
      if (nearest) {
        nearest.hp -= 8;
        this.beams.push({
          x1: 0,
          y1: 0,
          x2: nearest.wx,
          y2: nearest.wy,
          color: '#ffd166',
          life: 0.25,
          maxLife: 0.25,
          width: 3.5
        });
        this.floatingTexts.push({
          wx: nearest.wx,
          wy: nearest.wy - 12,
          text: '-8',
          color: '#ffd166',
          life: 0.7
        });
      }
    }
  }

  startWave() {
    if (this.waveActive) {
      this.callbacks.onToast?.('웨이브 진행 중', 'info');
      return;
    }
    this.wave += 1;
    this.waveActive = true;
    this.coreHp = this.coreMaxHp;

    // Pick spawn points along outer boundary of unlocked tiles
    const boundary = [];
    this.unlocked.forEach((k) => {
      const { gx, gy } = parseKey(k);
      if (!this.isFullySurrounded(gx, gy)) {
        boundary.push({ gx, gy });
      }
    });

    const count = 4 + this.wave * 2;
    for (let i = 0; i < count; i++) {
      const sp = boundary[Math.floor(Math.random() * boundary.length)] || { gx: 2, gy: 0 };
      const angle = Math.atan2(sp.gy, sp.gx) + (Math.random() - 0.5) * 0.4;
      const dist = Math.hypot(sp.gx, sp.gy) + 2.2 + i * 0.55;
      const wx = Math.cos(angle) * dist * TILE_SIZE;
      const wy = Math.sin(angle) * dist * TILE_SIZE;
      const isTank = i % 3 === 2;
      const maxHp = (isTank ? 18 : 9) + this.wave * 4;
      this.enemies.push({
        type: isTank ? 'square' : 'triangle',
        wx,
        wy,
        hp: maxHp,
        maxHp,
        speed: isTank ? 28 : 44,
        reward: isTank ? 4 : 2,
        angle: Math.atan2(-wy, -wx)
      });
    }

    this.callbacks.onWaveUpdate?.({ wave: this.wave, active: true });
    this.callbacks.onToast?.(`웨이브 ${this.wave} 시작`, 'info');
  }

  isFullySurrounded(gx, gy) {
    return (
      this.unlocked.has(keyOf(gx + 1, gy)) &&
      this.unlocked.has(keyOf(gx - 1, gy)) &&
      this.unlocked.has(keyOf(gx, gy + 1)) &&
      this.unlocked.has(keyOf(gx, gy - 1))
    );
  }

  onPointerDown(e) {
    if (e.button !== 0) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.pointer = {
      down: true,
      startX: sx,
      startY: sy,
      lastX: sx,
      lastY: sy,
      moved: false
    };
  }

  onPointerMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (this.pointer.down) {
      const dx = sx - this.pointer.lastX;
      const dy = sy - this.pointer.lastY;
      if (Math.hypot(sx - this.pointer.startX, sy - this.pointer.startY) > 5) {
        this.pointer.moved = true;
      }
      if (this.pointer.moved) {
        this.camX -= dx / this.zoom;
        this.camY -= dy / this.zoom;
      }
      this.pointer.lastX = sx;
      this.pointer.lastY = sy;
    }

    if (sx >= 0 && sy >= 0 && sx <= this.width && sy <= this.height) {
      this.hoverTile = this.screenToGrid(sx, sy);
    } else {
      this.hoverTile = null;
    }
  }

  onPointerUp(e) {
    if (!this.pointer.down) return;
    const wasMoved = this.pointer.moved;
    this.pointer.down = false;

    if (wasMoved) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sx < 0 || sy < 0 || sx > this.width || sy > this.height) return;

    const { gx, gy } = this.screenToGrid(sx, sy);
    this.handleTileClick(gx, gy);
  }

  onWheel(e) {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = this.screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    const after = this.screenToWorld(sx, sy);
    this.camX += before.wx - after.wx;
    this.camY += before.wy - after.wy;
  }

  handleTileClick(gx, gy) {
    const k = keyOf(gx, gy);

    // 1. Unlocked tile
    if (this.unlocked.has(k)) {
      const existing = this.buildings.get(k);
      if (this.placementItemId) {
        if (existing) {
          this.callbacks.onToast?.('이미 건물이 배치된 칸', 'error');
          return;
        }
        const meta = getShopItemById(this.placementItemId);
        if (!meta) return;
        if (!this.callbacks.onSpendPixels?.(meta.price)) {
          this.callbacks.onToast?.(`필요 자원: ${meta.price} PX`, 'error');
          return;
        }
        this.buildings.set(k, {
          id: meta.id,
          lv: 1,
          angle: 0,
          cooldown: 0,
          produceTimer: 0
        });
        this.ripples.push({
          wx: gx * TILE_SIZE,
          wy: gy * TILE_SIZE,
          r: 8,
          maxR: 48,
          color: meta.color,
          alpha: 1
        });
        this.callbacks.onSound?.('buy');
        this.emitChange();
        this.selectTile(k);
        return;
      }

      if (existing && existing.id !== 'core') {
        this.selectTile(this.selectedKey === k ? null : k);
      } else {
        this.selectTile(null);
      }
      return;
    }

    // 2. Locked tile adjacent to unlocked
    if (this.isAdjacentToUnlocked(gx, gy)) {
      const terrain = this.getTileTerrain(gx, gy);
      if (terrain === 'enemy_nest') {
        this.callbacks.onToast?.('포탑을 근처에 지어 적 거점 파괴 필요', 'info');
        return;
      }
      const cost = getUnlockCost(gx, gy);
      if (!this.callbacks.onSpendPixels?.(cost)) {
        this.callbacks.onToast?.(`타일 해금 필요: ${cost} PX`, 'error');
        return;
      }
      this.unlocked.add(k);
      this.ripples.push({
        wx: gx * TILE_SIZE,
        wy: gy * TILE_SIZE,
        r: 10,
        maxR: 56,
        color: '#2dd4bf',
        alpha: 1
      });
      this.callbacks.onSound?.('buy');
      this.emitChange();
      return;
    }

    this.selectTile(null);
  }

  getSynergyInfo(gx, gy) {
    let speedMult = 1;
    let connectedMiners = 0;
    const terrain = this.getTileTerrain(gx, gy);
    if (terrain === 'boost') speedMult *= 1.5;

    this.buildings.forEach((other, ok) => {
      const op = parseKey(ok);
      const dist = Math.hypot(op.gx - gx, op.gy - gy);
      if (other.id === 'amplifier' && dist > 0 && dist <= 2.35) {
        speedMult *= 1 + (0.35 + (other.lv - 1) * 0.12);
      }
      if (other.id === 'miner' && dist > 0 && dist <= 2.35) {
        connectedMiners += 1;
      }
    });

    return { speedMult, connectedMiners, terrain };
  }

  findPacketTarget(gx, gy, id) {
    if (id === 'miner') {
      let bestProc = null;
      let bestD = 3.6;
      this.buildings.forEach((b, k) => {
        if (b.id !== 'processor') return;
        const p = parseKey(k);
        const d = Math.hypot(p.gx - gx, p.gy - gy);
        if (d <= bestD) {
          bestD = d;
          bestProc = p;
        }
      });
      if (bestProc) return bestProc;
    }
    return { gx: 0, gy: 0 };
  }

  update(dt, now) {
    const isOverclock = now < this.overclockUntil;
    const globalMult = isOverclock ? 2.0 : 1.0;

    // Update buildings
    this.buildings.forEach((b, k) => {
      const { gx, gy } = parseKey(k);
      if (b.id === 'core') {
        b.angle += dt * (isOverclock ? 2.2 : 0.7);
        return;
      }
      const meta = getShopItemById(b.id);
      if (!meta) return;
      const syn = this.getSynergyInfo(gx, gy);
      const lvScale = 1 + (b.lv - 1) * 0.45;

      if (b.id === 'miner' || b.id === 'processor') {
        b.angle += dt * 1.4 * syn.speedMult * globalMult;
        b.produceTimer = (b.produceTimer || 0) + dt * syn.speedMult * globalMult;
        if (b.produceTimer >= meta.intervalSec) {
          b.produceTimer -= meta.intervalSec;
          let amount = Math.round(meta.produce * lvScale);
          if (b.id === 'miner' && syn.terrain === 'vein') {
            amount *= 2;
          }
          if (b.id === 'processor') {
            amount += syn.connectedMiners * 2;
          }
          this.callbacks.onGainPixels?.(amount);

          const target = this.findPacketTarget(gx, gy, b.id);
          this.packets.push({
            x1: gx * TILE_SIZE,
            y1: gy * TILE_SIZE,
            x2: target.gx * TILE_SIZE,
            y2: target.gy * TILE_SIZE,
            t: 0,
            color: meta.color
          });
          this.floatingTexts.push({
            wx: gx * TILE_SIZE,
            wy: gy * TILE_SIZE - 14,
            text: `+${amount}`,
            color: meta.color,
            life: 0.75
          });
        }
      } else if (b.id === 'amplifier') {
        b.angle += dt * 0.9 * globalMult;
      } else if (meta.role === 'combat') {
        b.cooldown = Math.max(0, (b.cooldown || 0) - dt * syn.speedMult * globalMult);
        const rangePx = meta.range * TILE_SIZE;
        const bx = gx * TILE_SIZE;
        const by = gy * TILE_SIZE;

        // Acquire target: living enemies first, then nearby enemy nests
        let target = null;
        let bestDist = rangePx;

        this.enemies.forEach((en) => {
          const d = Math.hypot(en.wx - bx, en.wy - by);
          if (d <= bestDist) {
            bestDist = d;
            target = { kind: 'enemy', ref: en, wx: en.wx, wy: en.wy };
          }
        });

        if (!target) {
          // Check adjacent/nearby locked enemy nests within range
          const rTiles = Math.ceil(meta.range);
          for (let dy = -rTiles; dy <= rTiles; dy++) {
            for (let dx = -rTiles; dx <= rTiles; dx++) {
              const nx = gx + dx;
              const ny = gy + dy;
              const nk = keyOf(nx, ny);
              if (this.unlocked.has(nk)) continue;
              if (this.getTileTerrain(nx, ny) !== 'enemy_nest') continue;
              const nwx = nx * TILE_SIZE;
              const nwy = ny * TILE_SIZE;
              const d = Math.hypot(nwx - bx, nwy - by);
              if (d <= bestDist) {
                bestDist = d;
                target = { kind: 'nest', key: nk, gx: nx, gy: ny, wx: nwx, wy: nwy };
              }
            }
          }
        }

        if (target) {
          const desired = Math.atan2(target.wy - by, target.wx - bx) + Math.PI / 2;
          b.angle = desired;

          if (b.cooldown <= 0) {
            b.cooldown = meta.intervalSec;
            const dmg = Math.round(meta.damage * lvScale);

            if (b.id === 'turret_laser') {
              this.beams.push({
                x1: bx,
                y1: by,
                x2: target.wx,
                y2: target.wy,
                color: meta.color,
                life: 0.18,
                maxLife: 0.18,
                width: 3
              });
              this.applyTargetDamage(target, dmg, meta.color);
            } else {
              this.projectiles.push({
                wx: bx,
                wy: by,
                target,
                speed: 320,
                dmg,
                color: meta.color
              });
            }
          }
        }
      }
    });

    // Update packets
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i];
      p.t += dt * 1.8;
      if (p.t >= 1) this.packets.splice(i, 1);
    }

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const tx = pr.target.kind === 'enemy' ? pr.target.ref.wx : pr.target.wx;
      const ty = pr.target.kind === 'enemy' ? pr.target.ref.wy : pr.target.wy;
      const dx = tx - pr.wx;
      const dy = ty - pr.wy;
      const d = Math.hypot(dx, dy);
      if (d < 12) {
        this.applyTargetDamage(pr.target, pr.dmg, pr.color);
        this.projectiles.splice(i, 1);
      } else {
        pr.wx += (dx / d) * pr.speed * dt;
        pr.wy += (dy / d) * pr.speed * dt;
      }
    }

    // Update enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const en = this.enemies[i];
      if (en.hp <= 0) {
        this.callbacks.onGainPixels?.(en.reward);
        this.ripples.push({ wx: en.wx, wy: en.wy, r: 4, maxR: 26, color: '#ef476f', alpha: 1 });
        this.enemies.splice(i, 1);
        continue;
      }
      const dx = -en.wx;
      const dy = -en.wy;
      const d = Math.hypot(dx, dy);
      if (d < 18) {
        this.coreHp = Math.max(0, this.coreHp - 10);
        this.ripples.push({ wx: 0, wy: 0, r: 10, maxR: 48, color: '#ef476f', alpha: 1 });
        this.enemies.splice(i, 1);
        if (this.coreHp <= 0) {
          this.enemies = [];
          this.waveActive = false;
          this.coreHp = this.coreMaxHp;
          this.callbacks.onWaveUpdate?.({ wave: this.wave, active: false });
          this.callbacks.onToast?.('코어 방어 실패 — 재정비 완료', 'error');
          break;
        }
      } else {
        en.angle = Math.atan2(dy, dx);
        en.wx += (dx / d) * en.speed * dt;
        en.wy += (dy / d) * en.speed * dt;
      }
    }

    if (this.waveActive && this.enemies.length === 0) {
      this.waveActive = false;
      const bonus = 10 + this.wave * 5;
      this.callbacks.onGainPixels?.(bonus);
      this.callbacks.onWaveUpdate?.({ wave: this.wave, active: false });
      this.callbacks.onToast?.(`웨이브 ${this.wave} 방어 완료 (+${bonus} PX)`, 'success');
    }

    // Update beams, ripples, floatingTexts
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += (rp.maxR - rp.r) * dt * 6;
      rp.alpha -= dt * 1.8;
      if (rp.alpha <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.wy -= dt * 22;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    this.callbacks.onOverclockTick?.(Math.max(0, Math.ceil((this.overclockUntil - now) / 1000)));
  }

  applyTargetDamage(target, dmg, color) {
    if (target.kind === 'enemy') {
      target.ref.hp -= dmg;
      this.floatingTexts.push({
        wx: target.ref.wx,
        wy: target.ref.wy - 10,
        text: `-${dmg}`,
        color,
        life: 0.45
      });
    } else if (target.kind === 'nest') {
      if (this.clearedNests.has(target.key)) return;
      const maxHp = 25 + (Math.abs(target.gx) + Math.abs(target.gy)) * 5;
      const cur = this.nestHp.has(target.key) ? this.nestHp.get(target.key) : maxHp;
      const next = cur - dmg;
      this.floatingTexts.push({
        wx: target.wx,
        wy: target.wy - 10,
        text: `-${dmg}`,
        color,
        life: 0.45
      });
      if (next <= 0) {
        this.nestHp.delete(target.key);
        this.clearedNests.add(target.key);
        this.unlocked.add(target.key);
        this.ripples.push({ wx: target.wx, wy: target.wy, r: 10, maxR: 72, color: '#ffd166', alpha: 1 });
        this.callbacks.onGainPixels?.(25);
        this.callbacks.onToast?.('적 거점 파괴 (+25 PX · 타일 해금)', 'success');
        this.emitChange();
      } else {
        this.nestHp.set(target.key, next);
      }
    }
  }

  render(now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Background
    ctx.fillStyle = '#111528';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    // Visible grid bounds
    const halfW = this.width / (2 * this.zoom);
    const halfH = this.height / (2 * this.zoom);
    const minGx = Math.floor((this.camX - halfW) / TILE_SIZE) - 1;
    const maxGx = Math.ceil((this.camX + halfW) / TILE_SIZE) + 1;
    const minGy = Math.floor((this.camY - halfH) / TILE_SIZE) - 1;
    const maxGy = Math.ceil((this.camY + halfH) / TILE_SIZE) + 1;

    // 2. Subtle infinite grid lines & dots
    ctx.strokeStyle = '#1b223d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = minGx; gx <= maxGx; gx++) {
      const x = gx * TILE_SIZE - TILE_SIZE / 2;
      ctx.moveTo(x, minGy * TILE_SIZE - TILE_SIZE / 2);
      ctx.lineTo(x, maxGy * TILE_SIZE + TILE_SIZE / 2);
    }
    for (let gy = minGy; gy <= maxGy; gy++) {
      const y = gy * TILE_SIZE - TILE_SIZE / 2;
      ctx.moveTo(minGx * TILE_SIZE - TILE_SIZE / 2, y);
      ctx.lineTo(maxGx * TILE_SIZE + TILE_SIZE / 2, y);
    }
    ctx.stroke();

    // 3. Draw unlocked & frontier locked tiles
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const k = keyOf(gx, gy);
        const cx = gx * TILE_SIZE;
        const cy = gy * TILE_SIZE;
        const half = TILE_SIZE / 2 - 3;
        const isUnlocked = this.unlocked.has(k);
        const terrain = this.getTileTerrain(gx, gy);
        const isHover = this.hoverTile && this.hoverTile.gx === gx && this.hoverTile.gy === gy;

        if (isUnlocked) {
          ctx.fillStyle = isHover ? '#212a4a' : '#1a213b';
          ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
          ctx.strokeStyle = this.selectedKey === k ? '#ffd166' : '#334166';
          ctx.lineWidth = this.selectedKey === k ? 2.5 : 1.5;
          ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);

          if (terrain === 'vein') {
            this.drawPolygon(ctx, cx, cy, 13, 6, 0, 'rgba(45, 212, 191, 0.14)', '#2dd4bf', 1.2);
          } else if (terrain === 'boost') {
            this.drawPolygon(ctx, cx, cy, 13, 4, 0, 'rgba(255, 209, 102, 0.14)', '#ffd166', 1.2);
          }
        } else if (this.isAdjacentToUnlocked(gx, gy) || terrain === 'enemy_nest') {
          if (terrain === 'enemy_nest') {
            ctx.fillStyle = '#241425';
            ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
            ctx.strokeStyle = '#ef476f';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);
            this.drawPolygon(ctx, cx, cy, 15, 6, now * 0.0008, '#111528', '#ef476f', 2.2);

            const maxHp = 25 + (Math.abs(gx) + Math.abs(gy)) * 5;
            const cur = this.nestHp.has(k) ? this.nestHp.get(k) : maxHp;
            if (cur < maxHp) {
              ctx.fillStyle = '#000';
              ctx.fillRect(cx - 18, cy + 19, 36, 4);
              ctx.fillStyle = '#ef476f';
              ctx.fillRect(cx - 18, cy + 19, 36 * Math.max(0, cur / maxHp), 4);
            }
          } else if (this.isAdjacentToUnlocked(gx, gy)) {
            ctx.fillStyle = isHover ? '#192240' : '#12172a';
            ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = isHover ? '#2dd4bf' : '#334166';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);
            ctx.restore();

            if (isHover) {
              const cost = getUnlockCost(gx, gy);
              ctx.fillStyle = '#2dd4bf';
              ctx.font = '700 11px Pretendard, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(`+${cost}`, cx, cy);
            }
          }
        }
      }
    }

    // 4. Connection lines (Resource routes & Amplifier links)
    this.buildings.forEach((b, k) => {
      const { gx, gy } = parseKey(k);
      const x1 = gx * TILE_SIZE;
      const y1 = gy * TILE_SIZE;

      if (b.id === 'miner' || b.id === 'processor') {
        const target = this.findPacketTarget(gx, gy, b.id);
        ctx.save();
        ctx.strokeStyle = b.id === 'miner' ? 'rgba(45, 212, 191, 0.35)' : 'rgba(255, 209, 102, 0.35)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(target.gx * TILE_SIZE, target.gy * TILE_SIZE);
        ctx.stroke();
        ctx.restore();
      } else if (b.id === 'amplifier') {
        this.buildings.forEach((other, ok) => {
          if (ok === k) return;
          const op = parseKey(ok);
          const d = Math.hypot(op.gx - gx, op.gy - gy);
          if (d <= 2.35) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(op.gx * TILE_SIZE, op.gy * TILE_SIZE);
            ctx.stroke();
          }
        });
      }
    });

    // 5. Flowing resource packets
    this.packets.forEach((p) => {
      const px = p.x1 + (p.x2 - p.x1) * p.t;
      const py = p.y1 + (p.y2 - p.y1) * p.t;
      ctx.fillStyle = p.color;
      ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
    });

    // 6. Selected building range ring
    if (this.selectedKey && this.buildings.has(this.selectedKey)) {
      const b = this.buildings.get(this.selectedKey);
      const meta = getShopItemById(b.id);
      if (meta && meta.range > 0) {
        const { gx, gy } = parseKey(this.selectedKey);
        ctx.strokeStyle = meta.color;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(gx * TILE_SIZE, gy * TILE_SIZE, meta.range * TILE_SIZE, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // 7. Buildings
    this.buildings.forEach((b, k) => {
      const { gx, gy } = parseKey(k);
      this.drawBuilding(ctx, gx * TILE_SIZE, gy * TILE_SIZE, b);
    });

    // 8. Placement ghost preview
    if (this.placementItemId && this.hoverTile) {
      const hk = keyOf(this.hoverTile.gx, this.hoverTile.gy);
      const canPlace = this.unlocked.has(hk) && !this.buildings.has(hk);
      const meta = getShopItemById(this.placementItemId);
      if (meta) {
        const hx = this.hoverTile.gx * TILE_SIZE;
        const hy = this.hoverTile.gy * TILE_SIZE;
        ctx.save();
        ctx.globalAlpha = canPlace ? 0.65 : 0.25;
        if (meta.range > 0) {
          ctx.strokeStyle = canPlace ? meta.color : '#ef476f';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(hx, hy, meta.range * TILE_SIZE, 0, Math.PI * 2);
          ctx.stroke();
        }
        this.drawBuilding(ctx, hx, hy, { id: meta.id, lv: 1, angle: 0 });
        ctx.restore();
      }
    }

    // 9. Enemies
    this.enemies.forEach((en) => {
      ctx.save();
      ctx.translate(en.wx, en.wy);
      ctx.rotate(en.angle);
      if (en.type === 'triangle') {
        this.drawPolygon(ctx, 0, 0, 11, 3, 0, '#111528', '#ef476f', 2.2);
      } else {
        this.drawPolygon(ctx, 0, 0, 12, 4, Math.PI / 4, '#111528', '#fb923c', 2.4);
      }
      ctx.restore();

      ctx.fillStyle = '#000';
      ctx.fillRect(en.wx - 12, en.wy - 18, 24, 4);
      ctx.fillStyle = '#ef476f';
      ctx.fillRect(en.wx - 12, en.wy - 18, 24 * Math.max(0, en.hp / en.maxHp), 4);
    });

    // 10. Projectiles & Beams
    this.projectiles.forEach((pr) => {
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(pr.wx, pr.wy, 4, 0, Math.PI * 2);
      ctx.fill();
    });

    this.beams.forEach((bm) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, bm.life / bm.maxLife);
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = bm.width;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();
    });

    // 11. Ripples & Floating Texts
    this.ripples.forEach((rp) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, rp.alpha);
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rp.wx, rp.wy, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    this.floatingTexts.forEach((ft) => {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.6);
      ctx.fillStyle = ft.color;
      ctx.font = '800 12px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.wx, ft.wy);
      ctx.restore();
    });

    ctx.restore();
    ctx.restore();
  }

  drawPolygon(ctx, cx, cy, r, sides, rot, fill, stroke, lineWidth = 2) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i * Math.PI * 2) / sides;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  drawBuilding(ctx, cx, cy, b) {
    if (b.id === 'core') {
      ctx.fillStyle = '#12172a';
      ctx.fillRect(cx - 20, cy - 20, 40, 40);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(cx - 20, cy - 20, 40, 40);
      this.drawPolygon(ctx, cx, cy, 12, 4, b.angle || 0, '#ffd166', '#000', 1.5);
      if (this.waveActive) {
        ctx.fillStyle = '#000';
        ctx.fillRect(cx - 18, cy + 23, 36, 4);
        ctx.fillStyle = '#10b981';
        ctx.fillRect(cx - 18, cy + 23, 36 * (this.coreHp / this.coreMaxHp), 4);
      }
      return;
    }

    const meta = getShopItemById(b.id);
    const color = meta?.color || '#38bdf8';

    if (b.id === 'miner') {
      this.drawPolygon(ctx, cx, cy, 19, 6, 0, '#12172a', color, 2.4);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(b.angle || 0);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(8, 0);
      ctx.moveTo(0, -8);
      ctx.lineTo(0, 8);
      ctx.stroke();
      ctx.restore();
    } else if (b.id === 'processor') {
      this.drawPolygon(ctx, cx, cy, 19, 8, Math.PI / 8, '#12172a', color, 2.4);
      this.drawPolygon(ctx, cx, cy, 10, 3, b.angle || 0, null, color, 2);
    } else if (b.id === 'amplifier') {
      this.drawPolygon(ctx, cx, cy, 19, 4, 0, '#12172a', color, 2.4);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.id === 'turret_basic') {
      ctx.fillStyle = '#12172a';
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(b.angle || 0);
      ctx.fillStyle = color;
      ctx.fillRect(-3, -19, 6, 15);
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (b.id === 'turret_laser') {
      this.drawPolygon(ctx, cx, cy, 18, 3, -Math.PI / 2, '#12172a', color, 2.4);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(b.angle || 0);
      ctx.fillStyle = color;
      ctx.fillRect(-2, -21, 4, 17);
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if ((b.lv || 1) > 1) {
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 10px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`L${b.lv}`, cx + 15, cy - 14);
    }
  }
}
