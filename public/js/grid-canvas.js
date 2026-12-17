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

// 거리에 따른 기하급수적 타일 해금 비용
export function getUnlockCost(gx, gy) {
  const dist = Math.abs(gx) + Math.abs(gy);
  if (dist <= 1) return 0;
  return Math.round(4 * Math.pow(1.42, dist - 1));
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
    this.clearedCrystals = new Set();
    this.crystalHp = new Map();

    this.beams = [];
    this.packets = [];
    this.ripples = [];
    this.floatingTexts = [];

    this.overclockUntil = 0;
    this.placementItemId = null;
    this.selectedKey = null;
    this.hoverTile = null;

    this.touchState = {
      mode: 'none', // 'none' | 'pan' | 'pinch'
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
      pinchDist: 0,
      pinchMidX: 0,
      pinchMidY: 0
    };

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
    this.boundTouchStart = (e) => this.onTouchStart(e);
    this.boundTouchMove = (e) => this.onTouchMove(e);
    this.boundTouchEnd = (e) => this.onTouchEnd(e);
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
    this.clearedCrystals.clear();
    this.crystalHp.clear();

    for (let y = -INITIAL_UNLOCK_RADIUS; y <= INITIAL_UNLOCK_RADIUS; y++) {
      for (let x = -INITIAL_UNLOCK_RADIUS; x <= INITIAL_UNLOCK_RADIUS; x++) {
        this.unlocked.add(keyOf(x, y));
      }
    }
    this.buildings.set('0,0', {
      id: 'core',
      lv: 1,
      angle: 0
    });
  }

  loadState(saved) {
    this.initDefaultGrid();
    if (!saved || typeof saved !== 'object') return;

    if (Array.isArray(saved.unlocked) && saved.unlocked.length > 0) {
      this.unlocked = new Set(saved.unlocked);
      this.unlocked.add('0,0');
    }
    const cleared = saved.clearedCrystals || saved.clearedNests;
    if (Array.isArray(cleared)) {
      this.clearedCrystals = new Set(cleared);
    }
    if (saved.buildings && typeof saved.buildings === 'object') {
      Object.entries(saved.buildings).forEach(([k, val]) => {
        if (!val || !val.id || k === '0,0') return;
        if (!getShopItemById(val.id)) return;
        this.buildings.set(k, {
          id: val.id,
          lv: Math.max(1, Number(val.lv) || 1),
          angle: 0,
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
      clearedCrystals: Array.from(this.clearedCrystals)
    };
  }

  emitChange() {
    this.callbacks.onStateChange?.(this.serializeState());
  }

  bindEvents() {
    this.canvas.style.touchAction = 'none';
    window.addEventListener('resize', this.boundResize);
    this.canvas.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    this.canvas.addEventListener('touchstart', this.boundTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this.boundTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this.boundTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', this.boundTouchEnd, { passive: false });
    this.canvas.addEventListener('wheel', this.boundWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.boundContextMenu);
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    this.canvas.removeEventListener('touchstart', this.boundTouchStart);
    this.canvas.removeEventListener('touchmove', this.boundTouchMove);
    this.canvas.removeEventListener('touchend', this.boundTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.boundTouchEnd);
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
    if (this.clearedCrystals.has(k)) return 'vein';
    const h = hashCoord(gx, gy);
    const dist = Math.abs(gx) + Math.abs(gy);
    if (dist >= 3 && h < 0.065) return 'crystal';
    if (h >= 0.065 && h < 0.20) return 'vein';
    if (h >= 0.20 && h < 0.28) return 'boost';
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

    // Zap nearest frontier crystal if any is adjacent to unlocked territory
    let targetCrystal = null;
    let bestD = Infinity;
    this.unlocked.forEach((uk) => {
      const { gx, gy } = parseKey(uk);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(([dx, dy]) => {
        const nx = gx + dx;
        const ny = gy + dy;
        const nk = keyOf(nx, ny);
        if (this.unlocked.has(nk)) return;
        if (this.getTileTerrain(nx, ny) !== 'crystal') return;
        const d = Math.hypot(nx, ny);
        if (d < bestD) {
          bestD = d;
          targetCrystal = { key: nk, gx: nx, gy: ny };
        }
      });
    });

    if (targetCrystal) {
      const tx = targetCrystal.gx * TILE_SIZE;
      const ty = targetCrystal.gy * TILE_SIZE;
      this.beams.push({ x1: 0, y1: 0, x2: tx, y2: ty, color: '#ffd166', life: 0.25, maxLife: 0.25, width: 3 });
      this.damageCrystal(targetCrystal.key, targetCrystal.gx, targetCrystal.gy, 10, '#ffd166');
    }
  }

  damageCrystal(key, gx, gy, dmg, color) {
    if (this.clearedCrystals.has(key)) return;
    const maxHp = 25 + (Math.abs(gx) + Math.abs(gy)) * 6;
    const cur = this.crystalHp.has(key) ? this.crystalHp.get(key) : maxHp;
    const next = cur - dmg;
    const wx = gx * TILE_SIZE;
    const wy = gy * TILE_SIZE;
    this.floatingTexts.push({ wx, wy: wy - 10, text: `-${dmg}`, color, life: 0.5 });

    if (next <= 0) {
      this.crystalHp.delete(key);
      this.clearedCrystals.add(key);
      this.unlocked.add(key);
      this.ripples.push({ wx, wy, r: 10, maxR: 72, color: '#f472b6', alpha: 1 });
      this.callbacks.onGainPixels?.(30);
      this.callbacks.onToast?.('크리스탈 채굴 완료 (+30 PX · 광맥 변환)', 'success');
      this.emitChange();
    } else {
      this.crystalHp.set(key, next);
    }
  }

  getCanvasPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const z = parseFloat(document.documentElement.style.zoom);
    const cssZoom = Number.isFinite(z) && z > 0 ? z : 1;
    return {
      sx: (clientX - rect.left) / cssZoom,
      sy: (clientY - rect.top) / cssZoom
    };
  }

  onPointerDown(e) {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    const { sx, sy } = this.getCanvasPoint(e.clientX, e.clientY);
    this.pointer = { down: true, startX: sx, startY: sy, lastX: sx, lastY: sy, moved: false };
  }

  onPointerMove(e) {
    if (e.pointerType === 'touch') return;
    const { sx, sy } = this.getCanvasPoint(e.clientX, e.clientY);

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
    if (e.pointerType === 'touch') return;
    if (!this.pointer.down) return;
    const wasMoved = this.pointer.moved;
    this.pointer.down = false;
    if (wasMoved) return;

    const { sx, sy } = this.getCanvasPoint(e.clientX, e.clientY);
    if (sx < 0 || sy < 0 || sx > this.width || sy > this.height) return;

    const { gx, gy } = this.screenToGrid(sx, sy);
    this.handleTileClick(gx, gy);
  }

  onTouchStart(e) {
    e.preventDefault();
    if (e.touches.length === 1) {
      const { sx, sy } = this.getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
      this.touchState.mode = 'pan';
      this.touchState.startX = sx;
      this.touchState.startY = sy;
      this.touchState.lastX = sx;
      this.touchState.lastY = sy;
      this.touchState.moved = false;
    } else if (e.touches.length >= 2) {
      const p1 = this.getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
      const p2 = this.getCanvasPoint(e.touches[1].clientX, e.touches[1].clientY);
      this.touchState.mode = 'pinch';
      this.touchState.moved = true;
      this.touchState.pinchDist = Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy);
      this.touchState.pinchMidX = (p1.sx + p2.sx) / 2;
      this.touchState.pinchMidY = (p1.sy + p2.sy) / 2;
    }
  }

  onTouchMove(e) {
    e.preventDefault();
    if (e.touches.length >= 2) {
      const p1 = this.getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
      const p2 = this.getCanvasPoint(e.touches[1].clientX, e.touches[1].clientY);
      const dist = Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy);
      const midX = (p1.sx + p2.sx) / 2;
      const midY = (p1.sy + p2.sy) / 2;

      if (this.touchState.mode !== 'pinch') {
        this.touchState.mode = 'pinch';
        this.touchState.moved = true;
        this.touchState.pinchDist = dist;
        this.touchState.pinchMidX = midX;
        this.touchState.pinchMidY = midY;
        return;
      }

      const dx = midX - this.touchState.pinchMidX;
      const dy = midY - this.touchState.pinchMidY;
      this.camX -= dx / this.zoom;
      this.camY -= dy / this.zoom;

      if (this.touchState.pinchDist > 10 && dist > 10) {
        const before = this.screenToWorld(midX, midY);
        const rawFactor = dist / this.touchState.pinchDist;
        const factor = Math.max(0.85, Math.min(1.18, rawFactor));
        this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
        const after = this.screenToWorld(midX, midY);
        this.camX += before.wx - after.wx;
        this.camY += before.wy - after.wy;
      }

      this.touchState.pinchDist = dist;
      this.touchState.pinchMidX = midX;
      this.touchState.pinchMidY = midY;
    } else if (e.touches.length === 1 && this.touchState.mode === 'pan') {
      const { sx, sy } = this.getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
      const dx = sx - this.touchState.lastX;
      const dy = sy - this.touchState.lastY;
      if (Math.hypot(sx - this.touchState.startX, sy - this.touchState.startY) > 6) {
        this.touchState.moved = true;
      }
      if (this.touchState.moved) {
        this.camX -= dx / this.zoom;
        this.camY -= dy / this.zoom;
      }
      this.touchState.lastX = sx;
      this.touchState.lastY = sy;
    }
  }

  onTouchEnd(e) {
    if (e.touches.length === 0) {
      if (this.touchState.mode === 'pan' && !this.touchState.moved && e.changedTouches.length > 0) {
        const { sx, sy } = this.getCanvasPoint(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        if (sx >= 0 && sy >= 0 && sx <= this.width && sy <= this.height) {
          const { gx, gy } = this.screenToGrid(sx, sy);
          this.handleTileClick(gx, gy);
        }
      }
      this.touchState.mode = 'none';
    } else if (e.touches.length === 1) {
      const { sx, sy } = this.getCanvasPoint(e.touches[0].clientX, e.touches[0].clientY);
      this.touchState.mode = 'pan';
      this.touchState.lastX = sx;
      this.touchState.lastY = sy;
      this.touchState.moved = true;
    }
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
          produceTimer: 0
        });
        this.ripples.push({ wx: gx * TILE_SIZE, wy: gy * TILE_SIZE, r: 8, maxR: 48, color: meta.color, alpha: 1 });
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

    if (this.isAdjacentToUnlocked(gx, gy)) {
      const terrain = this.getTileTerrain(gx, gy);
      if (terrain === 'crystal') {
        this.callbacks.onToast?.('인접 채굴기 또는 문제 풀이로 채굴 필요', 'info');
        return;
      }
      const cost = getUnlockCost(gx, gy);
      if (!this.callbacks.onSpendPixels?.(cost)) {
        this.callbacks.onToast?.(`타일 해금 필요: ${cost} PX`, 'error');
        return;
      }
      this.unlocked.add(k);
      this.ripples.push({ wx: gx * TILE_SIZE, wy: gy * TILE_SIZE, r: 10, maxR: 56, color: '#2dd4bf', alpha: 1 });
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
          if (b.id === 'miner' && syn.terrain === 'vein') amount *= 2;
          if (b.id === 'processor') amount += syn.connectedMiners * 2;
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

          // Miner adjacent to crystal mines it with a laser!
          if (b.id === 'miner') {
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dy] of dirs) {
              const nx = gx + dx;
              const ny = gy + dy;
              const nk = keyOf(nx, ny);
              if (!this.unlocked.has(nk) && this.getTileTerrain(nx, ny) === 'crystal') {
                this.beams.push({
                  x1: gx * TILE_SIZE,
                  y1: gy * TILE_SIZE,
                  x2: nx * TILE_SIZE,
                  y2: ny * TILE_SIZE,
                  color: '#f472b6',
                  life: 0.2,
                  maxLife: 0.2,
                  width: 2.2
                });
                this.damageCrystal(nk, nx, ny, 3 + b.lv, '#f472b6');
                break;
              }
            }
          }
        }
      } else if (b.id === 'amplifier') {
        b.angle += dt * 0.9 * globalMult;
      }
    });

    for (let i = this.packets.length - 1; i >= 0; i--) {
      this.packets[i].t += dt * 1.8;
      if (this.packets[i].t >= 1) this.packets.splice(i, 1);
    }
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

  render(now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = '#111528';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    const halfW = this.width / (2 * this.zoom);
    const halfH = this.height / (2 * this.zoom);
    const minGx = Math.floor((this.camX - halfW) / TILE_SIZE) - 1;
    const maxGx = Math.ceil((this.camX + halfW) / TILE_SIZE) + 1;
    const minGy = Math.floor((this.camY - halfH) / TILE_SIZE) - 1;
    const maxGy = Math.ceil((this.camY + halfH) / TILE_SIZE) + 1;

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
        } else if (this.isAdjacentToUnlocked(gx, gy) || terrain === 'crystal') {
          if (terrain === 'crystal') {
            ctx.fillStyle = '#23162b';
            ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
            ctx.strokeStyle = '#f472b6';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);
            this.drawPolygon(ctx, cx, cy, 15, 6, now * 0.0007, '#111528', '#f472b6', 2.2);

            const maxHp = 25 + (Math.abs(gx) + Math.abs(gy)) * 6;
            const cur = this.crystalHp.has(k) ? this.crystalHp.get(k) : maxHp;
            if (cur < maxHp) {
              ctx.fillStyle = '#000';
              ctx.fillRect(cx - 18, cy + 19, 36, 4);
              ctx.fillStyle = '#f472b6';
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

    this.packets.forEach((p) => {
      const px = p.x1 + (p.x2 - p.x1) * p.t;
      const py = p.y1 + (p.y2 - p.y1) * p.t;
      ctx.fillStyle = p.color;
      ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
    });

    this.buildings.forEach((b, k) => {
      const { gx, gy } = parseKey(k);
      this.drawBuilding(ctx, gx * TILE_SIZE, gy * TILE_SIZE, b);
    });

    if (this.placementItemId && this.hoverTile) {
      const hk = keyOf(this.hoverTile.gx, this.hoverTile.gy);
      const canPlace = this.unlocked.has(hk) && !this.buildings.has(hk);
      const meta = getShopItemById(this.placementItemId);
      if (meta) {
        const hx = this.hoverTile.gx * TILE_SIZE;
        const hy = this.hoverTile.gy * TILE_SIZE;
        ctx.save();
        ctx.globalAlpha = canPlace ? 0.65 : 0.25;
        this.drawBuilding(ctx, hx, hy, { id: meta.id, lv: 1, angle: 0 });
        ctx.restore();
      }
    }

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
    }

    if ((b.lv || 1) > 1) {
      ctx.fillStyle = '#ffd166';
      ctx.font = '800 10px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`L${b.lv}`, cx + 15, cy - 14);
    }
  }
}
