import {
  ARMY_UNITS,
  getArmyUnitById,
  getArmyUnitStats
} from './shop-items.js';

const GRID_COLS = 40;
const GRID_ROWS = 28;
const PLAYER_START_ROW = 14;

function buildWave1() {
  const list = [];
  for (let c = 12; c <= 27; c++) list.push({ r: 7, c, type: 'circle', lv: 1 });
  for (let c = 15; c <= 24; c++) list.push({ r: 5, c, type: 'square', lv: 1 });
  return list;
}

function buildWave2() {
  const list = [];
  for (let c = 13; c <= 26; c++) list.push({ r: 7, c, type: 'square', lv: 1 });
  for (let c = 10; c <= 29; c += 2) list.push({ r: 3, c, type: 'triangle', lv: 1 });
  return list;
}

function buildWave3() {
  const list = [];
  for (let c = 13; c <= 26; c++) list.push({ r: 7, c, type: 'square', lv: 2 });
  for (let c = 4; c <= 7; c++) {
    list.push({ r: 6, c, type: 'diamond', lv: 1 });
    list.push({ r: 6, c: 39 - c, type: 'diamond', lv: 1 });
  }
  for (let c = 12; c <= 27; c += 2) list.push({ r: 3, c, type: 'triangle', lv: 2 });
  return list;
}

function buildWave4() {
  const list = [];
  list.push({ r: 7, c: 20, type: 'hexagon', lv: 1 });
  for (let c = 10; c <= 29; c += 2) list.push({ r: 9, c, type: 'square', lv: 2 });
  for (let c = 11; c <= 28; c += 5) list.push({ r: 3, c, type: 'pentagon', lv: 1 });
  return list;
}

function buildWave5() {
  const list = [];
  list.push({ r: 7, c: 13, type: 'hexagon', lv: 1 });
  list.push({ r: 7, c: 26, type: 'hexagon', lv: 1 });
  for (let c = 5; c <= 8; c++) {
    list.push({ r: 6, c, type: 'diamond', lv: 2 });
    list.push({ r: 6, c: 39 - c, type: 'diamond', lv: 2 });
  }
  for (let c = 12; c <= 27; c += 4) list.push({ r: 2, c, type: 'pentagon', lv: 1 });
  for (let c = 10; c <= 29; c += 2) list.push({ r: 4, c, type: 'triangle', lv: 2 });
  return list;
}

export const DUNGEON_WAVES = [
  { id: 1, name: '기본 전선', reward: 25, enemies: buildWave1() },
  { id: 2, name: '궁수 지원', reward: 45, enemies: buildWave2() },
  { id: 3, name: '기병 포위', reward: 70, enemies: buildWave3() },
  { id: 4, name: '거인 돌파', reward: 110, enemies: buildWave4() },
  { id: 5, name: '엘리트 군단', reward: 160, enemies: buildWave5() }
];

function computeDamage(attacker, defender) {
  let dmg = attacker.atk;
  if (attacker.bonusVs) {
    if (attacker.bonusVs[defender.type]) {
      dmg *= attacker.bonusVs[defender.type];
    } else if (defender.isBig && attacker.bonusVs._big) {
      dmg *= attacker.bonusVs._big;
    }
  }
  const armorMult = defender.armor?.[attacker.atkType] ?? 1.0;
  return Math.max(1, Math.round(dmg * armorMult));
}

export class ArmyBattleEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.cols = GRID_COLS;
    this.rows = GRID_ROWS;
    this.width = 400;
    this.height = 400;
    this.dpr = window.devicePixelRatio || 1;
    this.cellSize = 20;
    this.offsetX = 0;
    this.offsetY = 0;

    this.waveIndex = 0;
    this.phase = 'prep'; // 'prep' | 'fight' | 'result'
    this.selectedBrush = 'circle';

    this.maxCost = 30;
    this.unitLevels = {};

    this.playerPlacements = new Map();
    this.units = [];
    this.dyingUnits = [];
    this.gasParticles = [];
    this.projectiles = [];
    this.beams = [];
    this.ripples = [];
    this.frenzyUntil = 0;

    this.painting = false;
    this.rafId = null;
    this.lastFrameAt = performance.now();
    this.frameCount = 0;
    this.spatialBuckets = new Map();
    this.bigUnits = [];
    this.bucketSize = 24;

    this.boundResize = () => this.resize();
    this.boundPointerDown = (e) => this.onPointerDown(e);
    this.boundPointerMove = (e) => this.onPointerMove(e);
    this.boundPointerUp = () => {
      this.painting = false;
    };

    this.bindEvents();
    this.resize();
  }

  bindEvents() {
    window.addEventListener('resize', this.boundResize);
    this.canvas.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
  }

  start() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameAt = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameAt) / 1000));
      this.lastFrameAt = now;
      this.update(dt, now);
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.width = Math.max(240, Math.floor(rect.width));
    this.height = Math.max(240, Math.floor(rect.height));
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    const padX = 24;
    const padTop = 36;
    const padBottom = 104;
    const availW = Math.max(120, this.width - padX * 2);
    const availH = Math.max(120, this.height - padTop - padBottom);
    this.cellSize = Math.floor(Math.min(availW / this.cols, availH / this.rows));
    this.offsetX = Math.floor((this.width - this.cellSize * this.cols) / 2);
    this.offsetY = Math.floor(padTop + (availH - this.cellSize * this.rows) / 2);
  }

  setConfig({ maxCost, unitLevels }) {
    if (Number.isFinite(maxCost)) this.maxCost = maxCost;
    if (unitLevels) this.unitLevels = { ...this.unitLevels, ...unitLevels };
    this.callbacks.onCostChange?.(this.getUsedCost(), this.maxCost);
  }

  setWaveIndex(idx) {
    this.waveIndex = Math.max(0, Math.min(DUNGEON_WAVES.length - 1, idx));
    this.resetToPrep(false);
    this.callbacks.onWaveChange?.(this.waveIndex, DUNGEON_WAVES[this.waveIndex]);
  }

  setBrush(brush) {
    this.selectedBrush = brush;
  }

  getUsedCost() {
    let total = 0;
    this.playerPlacements.forEach((p) => {
      const meta = getArmyUnitById(p.type);
      total += meta ? meta.cost : 1;
    });
    return total;
  }

  clearPlacements() {
    if (this.phase !== 'prep') return;
    this.playerPlacements.clear();
    this.callbacks.onCostChange?.(0, this.maxCost);
  }

  resetToPrep(clearUnits = false) {
    this.phase = 'prep';
    if (clearUnits) this.playerPlacements.clear();
    this.units = [];
    this.dyingUnits = [];
    this.gasParticles = [];
    this.projectiles = [];
    this.beams = [];
    this.ripples = [];
    this.frenzyUntil = 0;
    this.callbacks.onPhaseChange?.('prep');
    this.callbacks.onCostChange?.(this.getUsedCost(), this.maxCost);
  }

  cellCenter(r, c) {
    return {
      x: this.offsetX + (c + 0.5) * this.cellSize,
      y: this.offsetY + (r + 0.5) * this.cellSize
    };
  }

  screenToCell(sx, sy) {
    const c = Math.floor((sx - this.offsetX) / this.cellSize);
    const r = Math.floor((sy - this.offsetY) / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return null;
    return { r, c };
  }

  onPointerDown(e) {
    if (e.button !== 0 || this.phase !== 'prep') return;
    this.painting = true;
    this.paintAtEvent(e);
  }

  onPointerMove(e) {
    if (!this.painting || this.phase !== 'prep') return;
    this.paintAtEvent(e);
  }

  paintAtEvent(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cell = this.screenToCell(sx, sy);
    if (!cell || cell.r < PLAYER_START_ROW) return;

    const k = `${cell.r},${cell.c}`;
    if (this.selectedBrush === 'eraser') {
      if (this.playerPlacements.delete(k)) {
        this.callbacks.onCostChange?.(this.getUsedCost(), this.maxCost);
      }
      return;
    }

    const meta = getArmyUnitById(this.selectedBrush);
    if (!meta) return;

    const existing = this.playerPlacements.get(k);
    if (existing && existing.type === this.selectedBrush) return;

    const existingCost = existing ? (getArmyUnitById(existing.type)?.cost || 0) : 0;
    const nextCost = this.getUsedCost() - existingCost + meta.cost;
    if (nextCost > this.maxCost) {
      this.callbacks.onToast?.(`코스트 상한(${this.maxCost}) 초과`, 'error');
      this.painting = false;
      return;
    }

    this.playerPlacements.set(k, { r: cell.r, c: cell.c, type: this.selectedBrush });
    this.callbacks.onCostChange?.(nextCost, this.maxCost);
  }

  createEntity(team, type, lv, x, y, colorOverride = null) {
    const meta = getArmyUnitById(type);
    if (!meta) return null;
    const stats = getArmyUnitStats(meta, lv);
    // 1 타일 단위를 cellSize * 0.85 정도로 매핑해 사거리 비율 유지
    const tilePx = this.cellSize * 0.85;
    const drawR = this.cellSize * 0.41 * (meta.sizeScale || 1.0);
    const isMeleeType = meta.atkType === 'melee' || meta.atkType === 'cavalry';
    const computedRange = isMeleeType
      ? drawR + this.cellSize * (type === 'hexagon' ? 0.28 : 0.35)
      : Math.max(this.cellSize * 0.8, stats.rangeTiles * tilePx);
    return {
      team,
      type,
      x,
      y,
      hp: stats.hp,
      maxHp: stats.hp,
      atk: stats.atk,
      speed: stats.speedTiles * tilePx * 0.45,
      range: computedRange,
      cooldownMax: stats.cooldown,
      cooldown: Math.random() * 0.25,
      angle: team === 'player' ? -Math.PI / 2 : Math.PI / 2,
      color: colorOverride || (team === 'player' ? '#38bdf8' : '#ef476f'),
      sizeScale: meta.sizeScale || 1.0,
      isBig: meta.isBig,
      atkType: meta.atkType,
      aoeRadius: (meta.aoeRadiusTiles || 0) * tilePx,
      pierce: meta.pierce,
      bonusVs: meta.bonusVs,
      armor: meta.armor,
      hitFlash: 0,
      lungeTimer: 0,
      lungeDist: 0,
      lungeDx: 0,
      lungeDy: 0
    };
  }

  startBattle() {
    if (this.phase !== 'prep') return false;
    if (this.playerPlacements.size === 0) {
      this.callbacks.onToast?.('병력을 1기 이상 배치 필요', 'error');
      return false;
    }

    this.units = [];
    this.dyingUnits = [];
    this.gasParticles = [];
    this.projectiles = [];
    this.beams = [];
    this.ripples = [];
    this.frenzyUntil = 0;

    this.playerPlacements.forEach((p) => {
      const pos = this.cellCenter(p.r, p.c);
      const ent = this.createEntity('player', p.type, this.unitLevels[p.type] || 1, pos.x, pos.y);
      if (ent) this.units.push(ent);
    });

    const wave = DUNGEON_WAVES[this.waveIndex];
    wave.enemies.forEach((en) => {
      const pos = this.cellCenter(en.r, en.c);
      const ent = this.createEntity('enemy', en.type, en.lv || 1, pos.x, pos.y);
      if (ent) this.units.push(ent);
    });

    this.phase = 'fight';
    this.callbacks.onPhaseChange?.('fight');
    return true;
  }

  triggerMathReinforcement() {
    if (this.phase !== 'fight') return;
    const now = performance.now();
    this.frenzyUntil = now + 4500;

    for (let i = 0; i < 3; i++) {
      const c = 14 + i * 6;
      const pos = this.cellCenter(18, c);
      const ent = this.createEntity('player', 'triangle', this.unitLevels.triangle || 1, pos.x, pos.y, '#38bdf8');
      if (ent) {
        this.units.push(ent);
        this.ripples.push({ x: pos.x, y: pos.y, r: 4, maxR: 28, color: '#ffd166', alpha: 1 });
      }
    }
  }

  dealHit(attacker, target) {
    if (target.hp <= 0) return;
    const dmg = computeDamage(attacker, target);
    target.hp -= dmg;
    target.hitFlash = 0.14;
    if (target.hp <= 0) {
      this.spawnDeathFx(target);
    }
  }

  spawnDeathFx(u) {
    this.dyingUnits.push({
      x: u.x,
      y: u.y,
      type: u.type,
      color: u.color,
      angle: u.angle,
      sizeScale: u.sizeScale,
      life: 0.22,
      maxLife: 0.22
    });
    const count = u.isBig ? 14 : 7;
    const baseR = Math.max(3, this.cellSize * 0.22 * Math.min(2.2, u.sizeScale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (18 + Math.random() * 38) * Math.min(1.8, u.sizeScale);
      this.gasParticles.push({
        x: u.x + Math.cos(a) * baseR * 0.4,
        y: u.y + Math.sin(a) * baseR * 0.4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: baseR * (0.55 + Math.random() * 0.65),
        color: u.color,
        life: 0.38 + Math.random() * 0.18,
        maxLife: 0.56
      });
    }
  }

  update(dt, now) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += (rp.maxR - rp.r) * dt * 6;
      rp.alpha -= dt * 2;
      if (rp.alpha <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.dyingUnits.length - 1; i >= 0; i--) {
      this.dyingUnits[i].life -= dt;
      if (this.dyingUnits[i].life <= 0) this.dyingUnits.splice(i, 1);
    }
    for (let i = this.gasParticles.length - 1; i >= 0; i--) {
      const gp = this.gasParticles[i];
      gp.x += gp.vx * dt;
      gp.y += gp.vy * dt;
      gp.vx *= 0.92;
      gp.vy *= 0.92;
      gp.life -= dt;
      if (gp.life <= 0) this.gasParticles.splice(i, 1);
    }

    if (this.phase !== 'fight') return;

    this.frameCount += 1;
    this.buildSpatialGrid();

    const isFrenzy = now < this.frenzyUntil;
    const playerMult = isFrenzy ? 1.55 : 1.0;

    let playerAlive = 0;
    let enemyAlive = 0;
    const players = [];
    const enemies = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0) continue;
      if (u.team === 'player') {
        playerAlive++;
        players.push(u);
      } else {
        enemyAlive++;
        enemies.push(u);
      }
    }

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0) continue;

      const mult = u.team === 'player' ? playerMult : 1.0;
      u.cooldown = Math.max(0, u.cooldown - dt * mult);
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);
      if (u.lungeTimer > 0) u.lungeTimer = Math.max(0, u.lungeTimer - dt);

      // 1) 공간 분할 그리드에서 주변 적 먼저 탐색
      let target = null;
      let bestCenterDist = Infinity;
      let bestEdgeDist = Infinity;
      const searchR = Math.max(u.range + this.cellSize * 2, this.cellSize * 6);
      this.forEachNearbyUnit(u.x, u.y, searchR, (o) => {
        if (o.hp <= 0 || o.team === u.team) return;
        const cd = Math.hypot(o.x - u.x, o.y - u.y);
        const oR = this.cellSize * 0.41 * o.sizeScale;
        const ed = Math.max(0, cd - oR);
        if (ed < bestEdgeDist) {
          bestEdgeDist = ed;
          bestCenterDist = cd;
          target = o;
        }
      });

      // 2) 주변에 적이 없으면 상대 진영에서 주기적으로(8프레임마다) 타겟 갱신
      if (!target) {
        if (u._cachedTarget && u._cachedTarget.hp > 0 && (this.frameCount + i) % 8 !== 0) {
          target = u._cachedTarget;
          bestCenterDist = Math.hypot(target.x - u.x, target.y - u.y);
          bestEdgeDist = Math.max(0, bestCenterDist - this.cellSize * 0.41 * target.sizeScale);
        } else {
          const oppList = u.team === 'player' ? enemies : players;
          for (let j = 0; j < oppList.length; j++) {
            const o = oppList[j];
            const cd = Math.hypot(o.x - u.x, o.y - u.y);
            const ed = Math.max(0, cd - this.cellSize * 0.41 * o.sizeScale);
            if (ed < bestEdgeDist) {
              bestEdgeDist = ed;
              bestCenterDist = cd;
              target = o;
            }
          }
          u._cachedTarget = target;
        }
      } else {
        u._cachedTarget = target;
      }

      if (!target) continue;

      const dx = target.x - u.x;
      const dy = target.y - u.y;
      u.angle = Math.atan2(dy, dx);

      let sepX = 0;
      let sepY = 0;
      const myR = this.cellSize * 0.42 * u.sizeScale;
      this.forEachNearbyUnit(u.x, u.y, myR + this.cellSize * 1.5, (o) => {
        if (o === u || o.hp <= 0) return;
        const minSep = myR + this.cellSize * 0.42 * o.sizeScale;
        const sx = u.x - o.x;
        const sy = u.y - o.y;
        const sd = Math.hypot(sx, sy);
        if (sd > 0.01 && sd < minSep) {
          const push = (minSep - sd) / minSep;
          sepX += (sx / sd) * push * 60;
          sepY += (sy / sd) * push * 60;
        }
      });

      if (bestEdgeDist > u.range) {
        const inv = bestCenterDist > 0.001 ? 1 / bestCenterDist : 0;
        const vx = dx * inv * u.speed * mult + sepX;
        const vy = dy * inv * u.speed * mult + sepY;
        u.x += vx * dt;
        u.y += vy * dt;
      } else {
        u.x += sepX * dt * 0.5;
        u.y += sepY * dt * 0.5;
        if (u.cooldown <= 0) {
          u.cooldown = u.cooldownMax;

          if (u.atkType === 'bolt') {
            const endX = u.x + Math.cos(u.angle) * u.range;
            const endY = u.y + Math.sin(u.angle) * u.range;
            this.beams.push({ x1: u.x, y1: u.y, x2: endX, y2: endY, color: u.color, life: 0.22, maxLife: 0.22, width: 3 });
            this.units.forEach((o) => {
              if (o.hp <= 0 || o.team === u.team) return;
              const distToRay = this.pointToSegmentDist(o.x, o.y, u.x, u.y, endX, endY);
              if (distToRay <= this.cellSize * 0.55 * o.sizeScale) {
                this.dealHit(u, o);
              }
            });
          } else if (u.atkType === 'shell') {
            // Pentagon: 뒤로 살짝 반동하며 포물선 곡사포 발사
            u.lungeTimer = 0.18;
            u.lungeDist = 4;
            u.lungeDx = -Math.cos(u.angle);
            u.lungeDy = -Math.sin(u.angle);
            const dist = Math.hypot(target.x - u.x, target.y - u.y);
            this.projectiles.push({
              kind: 'shell',
              sx: u.x,
              sy: u.y,
              tx: target.x,
              ty: target.y,
              x: u.x,
              y: u.y,
              t: 0,
              duration: Math.max(0.55, Math.min(1.35, dist / 170)),
              arcHeight: Math.max(36, Math.min(88, dist * 0.38)),
              attacker: u,
              aoeRadius: u.aoeRadius,
              color: u.color
            });
          } else if (u.atkType === 'arrow') {
            this.projectiles.push({
              kind: 'arrow',
              x: u.x,
              y: u.y,
              target,
              attacker: u,
              speed: 280,
              aoeRadius: 0,
              color: u.color
            });
          } else if (u.aoeRadius > 0) {
            // Hexagon: 적 외곽 접촉 직전까지 쫀득하게 뻗었다가 부드럽게 복귀
            const myDrawR = this.cellSize * 0.41 * u.sizeScale;
            const gap = Math.max(0, bestEdgeDist - myDrawR);
            const impactX = u.x + Math.cos(u.angle) * myDrawR;
            const impactY = u.y + Math.sin(u.angle) * myDrawR;
            u.lungeTimer = 0.18;
            u.lungeDist = Math.max(2.5, Math.min(9, gap * 0.78));
            u.lungeDx = Math.cos(u.angle);
            u.lungeDy = Math.sin(u.angle);
            this.ripples.push({ x: impactX, y: impactY, r: 4, maxR: u.aoeRadius, color: u.color, alpha: 0.55 });
            this.units.forEach((o) => {
              if (o.hp <= 0 || o.team === u.team) return;
              const oR = this.cellSize * 0.41 * o.sizeScale;
              if (Math.hypot(o.x - impactX, o.y - impactY) - oR <= u.aoeRadius) {
                this.dealHit(u, o);
              }
            });
          } else {
            // 근접 유닛: 적 외곽 접촉 직전까지 쫀득하게 뻗었다가 부드럽게 복귀
            const myDrawR = this.cellSize * 0.41 * u.sizeScale;
            const gap = Math.max(0, bestEdgeDist - myDrawR);
            u.lungeTimer = 0.18;
            u.lungeDist = Math.max(2.5, Math.min(9, gap * 0.78));
            u.lungeDx = Math.cos(u.angle);
            u.lungeDy = Math.sin(u.angle);
            this.dealHit(u, target);
          }
        }
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.kind === 'shell') {
        pr.t = Math.min(1, pr.t + dt / pr.duration);
        pr.x = pr.sx + (pr.tx - pr.sx) * pr.t;
        pr.y = pr.sy + (pr.ty - pr.sy) * pr.t;
        if (pr.t >= 1) {
          this.ripples.push({ x: pr.tx, y: pr.ty, r: 4, maxR: pr.aoeRadius, color: pr.color, alpha: 0.9 });
          for (let p = 0; p < 5; p++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 20 + Math.random() * 35;
            this.gasParticles.push({
              x: pr.tx,
              y: pr.ty,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              r: 4 + Math.random() * 3,
              color: pr.color,
              life: 0.3,
              maxLife: 0.3
            });
          }
          this.units.forEach((o) => {
            if (o.hp <= 0 || o.team === pr.attacker.team) return;
            const oR = this.cellSize * 0.41 * o.sizeScale;
            if (Math.hypot(o.x - pr.tx, o.y - pr.ty) - oR <= pr.aoeRadius) {
              this.dealHit(pr.attacker, o);
            }
          });
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      if (!pr.target || pr.target.hp <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }
      const dx = pr.target.x - pr.x;
      const dy = pr.target.y - pr.y;
      const d = Math.hypot(dx, dy);
      const targetR = this.cellSize * 0.41 * (pr.target.sizeScale || 1);
      if (d < 8 + targetR) {
        this.dealHit(pr.attacker, pr.target);
        this.projectiles.splice(i, 1);
      } else {
        pr.x += (dx / d) * pr.speed * dt;
        pr.y += (dy / d) * pr.speed * dt;
      }
    }

    this.units = this.units.filter((u) => u.hp > 0);
    this.resolveUnitCollisions();

    if (playerAlive === 0 || enemyAlive === 0) {
      const victory = enemyAlive === 0 && playerAlive > 0;
      this.phase = 'result';
      const wave = DUNGEON_WAVES[this.waveIndex];
      this.callbacks.onBattleEnd?.({
        victory,
        waveIndex: this.waveIndex,
        waveName: wave.name,
        reward: victory ? wave.reward : 0
      });
    }
  }

  buildSpatialGrid() {
    this.bucketSize = Math.max(18, this.cellSize * 2.2);
    this.spatialBuckets.clear();
    this.bigUnits = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0) continue;
      u._id = i;
      if (u.isBig) {
        this.bigUnits.push(u);
        continue;
      }
      const bx = Math.floor(u.x / this.bucketSize);
      const by = Math.floor(u.y / this.bucketSize);
      const key = (bx << 16) ^ (by & 0xffff);
      let arr = this.spatialBuckets.get(key);
      if (!arr) {
        arr = [];
        this.spatialBuckets.set(key, arr);
      }
      arr.push(u);
    }
  }

  forEachNearbyUnit(x, y, radius, cb) {
    const minBx = Math.floor((x - radius) / this.bucketSize);
    const maxBx = Math.floor((x + radius) / this.bucketSize);
    const minBy = Math.floor((y - radius) / this.bucketSize);
    const maxBy = Math.floor((y + radius) / this.bucketSize);
    for (let by = minBy; by <= maxBy; by++) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        const arr = this.spatialBuckets.get((bx << 16) ^ (by & 0xffff));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          cb(arr[k]);
        }
      }
    }
    for (let k = 0; k < this.bigUnits.length; k++) {
      cb(this.bigUnits[k]);
    }
  }

  resolveUnitCollisions() {
    const minX = this.offsetX;
    const maxX = this.offsetX + this.cols * this.cellSize;
    const minY = this.offsetY;
    const maxY = this.offsetY + this.rows * this.cellSize;
    const n = this.units.length;

    for (let pass = 0; pass < 3; pass++) {
      if (pass > 0) this.buildSpatialGrid();
      for (let i = 0; i < n; i++) {
        const a = this.units[i];
        if (a.hp <= 0) continue;
        const ra = this.cellSize * 0.42 * a.sizeScale;
        this.forEachNearbyUnit(a.x, a.y, ra + this.cellSize * 1.2, (b) => {
          if (b._id <= a._id || b.hp <= 0) return;
          const rb = this.cellSize * 0.42 * b.sizeScale;
          const minDist = ra + rb;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let d = Math.hypot(dx, dy);
          if (d < minDist) {
            if (d < 0.001) {
              dx = 0.01;
              dy = 0;
              d = 0.01;
            }
            const overlap = (minDist - d) * 0.65;
            const nx = dx / d;
            const ny = dy / d;
            const totalW = a.sizeScale + b.sizeScale;
            const pushA = b.sizeScale / totalW;
            const pushB = a.sizeScale / totalW;
            a.x -= nx * overlap * pushA;
            a.y -= ny * overlap * pushA;
            b.x += nx * overlap * pushB;
            b.y += ny * overlap * pushB;
          }
        });
        a.x = Math.max(minX + ra, Math.min(maxX - ra, a.x));
        a.y = Math.max(minY + ra, Math.min(maxY - ra, a.y));
      }
    }
  }

  pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = '#111528';
    ctx.fillRect(0, 0, this.width, this.height);

    const boardW = this.cols * this.cellSize;
    const boardH = this.rows * this.cellSize;

    ctx.fillStyle = '#151c33';
    ctx.fillRect(this.offsetX, this.offsetY, boardW, boardH);

    ctx.strokeStyle = '#1e2747';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= this.cols; c++) {
      const x = this.offsetX + c * this.cellSize;
      ctx.moveTo(x, this.offsetY);
      ctx.lineTo(x, this.offsetY + boardH);
    }
    for (let r = 0; r <= this.rows; r++) {
      const y = this.offsetY + r * this.cellSize;
      ctx.moveTo(this.offsetX, y);
      ctx.lineTo(this.offsetX + boardW, y);
    }
    ctx.stroke();

    const midY = this.offsetY + PLAYER_START_ROW * this.cellSize;
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = this.phase === 'prep' ? '#ffd166' : '#334166';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(this.offsetX, midY);
    ctx.lineTo(this.offsetX + boardW, midY);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#334166';
    ctx.lineWidth = 2;
    ctx.strokeRect(this.offsetX, this.offsetY, boardW, boardH);

    if (this.phase === 'prep') {
      const wave = DUNGEON_WAVES[this.waveIndex];
      wave.enemies.forEach((en) => {
        const meta = getArmyUnitById(en.type);
        const pos = this.cellCenter(en.r, en.c);
        this.drawUnitShape(ctx, pos.x, pos.y, en.type, '#ef476f', Math.PI / 2, meta?.sizeScale || 1);
      });

      this.playerPlacements.forEach((p) => {
        const meta = getArmyUnitById(p.type);
        const pos = this.cellCenter(p.r, p.c);
        this.drawUnitShape(ctx, pos.x, pos.y, p.type, '#38bdf8', -Math.PI / 2, meta?.sizeScale || 1);
      });
    } else {
      // 원형 가스 소멸 파티클 (유닛 아래/주변)
      this.gasParticles.forEach((gp) => {
        const ratio = Math.max(0, gp.life / gp.maxLife);
        ctx.save();
        ctx.globalAlpha = ratio * 0.72;
        ctx.fillStyle = gp.color;
        ctx.beginPath();
        ctx.arc(gp.x, gp.y, Math.max(1, gp.r * (0.4 + 0.6 * ratio)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 작아지며 소멸하는 사망 유닛
      this.dyingUnits.forEach((du) => {
        const ratio = Math.max(0, du.life / du.maxLife);
        ctx.save();
        ctx.globalAlpha = ratio;
        this.drawUnitShape(ctx, du.x, du.y, du.type, '#e2e8f0', du.angle, du.sizeScale * ratio);
        ctx.restore();
      });

      this.units.forEach((u) => {
        let lungeProg = 0;
        if (u.lungeTimer > 0) {
          // 0 -> 1 진행도 (앞 30% 빠르게 치고, 뒤 70% 부드럽게 복귀)
          const t = 1 - u.lungeTimer / 0.18;
          if (t < 0.3) {
            const p = t / 0.3;
            lungeProg = 1 - (1 - p) * (1 - p);
          } else {
            const p = (t - 0.3) / 0.7;
            lungeProg = (1 - p) * (1 - p);
          }
        }
        const lungeDist = lungeProg * (u.lungeDist || 4);
        const drawX = u.x + (u.lungeDx || 0) * lungeDist;
        const drawY = u.y + (u.lungeDy || 0) * lungeDist;

        const flashRatio = u.hitFlash > 0 ? u.hitFlash / 0.14 : 0;
        const drawColor = flashRatio > 0 ? '#ffffff' : u.color;
        const flashPop = 0.24 / Math.sqrt(Math.max(1, u.sizeScale));
        const drawScale = u.sizeScale * (1 + flashRatio * flashPop);

        this.drawUnitShape(ctx, drawX, drawY, u.type, drawColor, u.angle, drawScale);
        if (u.hp < u.maxHp) {
          const bw = this.cellSize * 0.75 * u.sizeScale;
          ctx.fillStyle = '#000';
          ctx.fillRect(drawX - bw / 2, drawY - this.cellSize * 0.45 * u.sizeScale - 4, bw, 3);
          ctx.fillStyle = u.team === 'player' ? '#10b981' : '#ef476f';
          ctx.fillRect(drawX - bw / 2, drawY - this.cellSize * 0.45 * u.sizeScale - 4, bw * Math.max(0, u.hp / u.maxHp), 3);
        }
      });

      this.projectiles.forEach((pr) => {
        if (pr.kind === 'shell') {
          const arc = 4 * pr.t * (1 - pr.t);
          // 착탄 지점 조준 링 + 포탄 바닥 그림자
          ctx.save();
          ctx.strokeStyle = pr.color;
          ctx.globalAlpha = 0.25 + pr.t * 0.35;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(pr.tx, pr.ty, pr.aoeRadius * (0.35 + 0.65 * (1 - pr.t)), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.beginPath();
          ctx.arc(pr.x, pr.y, 4, 0, Math.PI * 2);
          ctx.fill();

          // 포물선 고도에 따라 위로 솟고 커지는 포탄
          const shellY = pr.y - arc * pr.arcHeight;
          const shellR = 4.2 * (1 + arc * 0.9);
          ctx.fillStyle = pr.color;
          ctx.beginPath();
          ctx.arc(pr.x, shellY, shellR, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.fillStyle = pr.color;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, 3, 0, Math.PI * 2);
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
    }

    this.ripples.forEach((rp) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, rp.alpha);
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    ctx.restore();
  }

  drawPoly(ctx, r, sides, rot) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i * Math.PI * 2) / sides;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  drawUnitShape(ctx, x, y, type, color, angle, sizeScale = 1.0) {
    const r = Math.max(2, this.cellSize * 0.41 * sizeScale);

    // 1. 테두리 없는 깔끔한 그림자 레이어 (회전 영향 없이 우하단 고정)
    ctx.save();
    ctx.translate(x + Math.max(1.5, r * 0.16), y + Math.max(2, r * 0.24));
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    this.drawShapePath(ctx, type, r);
    ctx.restore();

    // 2. 본체 (검은 테두리 없이 솔리드 컬러)
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillStyle = color;
    this.drawShapePath(ctx, type, r);
    ctx.restore();
  }

  drawShapePath(ctx, type, r) {
    if (type === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'square') {
      ctx.fillRect(-r, -r, r * 2, r * 2);
    } else if (type === 'triangle') {
      this.drawPoly(ctx, r * 1.15, 3, -Math.PI / 2);
    } else if (type === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.35);
      ctx.lineTo(r * 0.56, 0);
      ctx.lineTo(0, r * 1.35);
      ctx.lineTo(-r * 0.56, 0);
      ctx.closePath();
      ctx.fill();
    } else if (type === 'pentagon') {
      this.drawPoly(ctx, r * 1.05, 5, -Math.PI / 2);
    } else if (type === 'hexagon') {
      this.drawPoly(ctx, r * 1.02, 6, 0);
    }
  }
}
