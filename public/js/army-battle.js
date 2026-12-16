import {
  ARMY_UNITS,
  getArmyUnitById,
  getArmyUnitStats
} from './shop-items.js';

const GRID_COLS = 30;
const GRID_ROWS = 20;
const PLAYER_START_ROW = 10;

function buildWave1() {
  const list = [];
  for (let c = 9; c <= 20; c++) list.push({ r: 5, c, type: 'circle', lv: 1 });
  for (let c = 11; c <= 18; c++) list.push({ r: 3, c, type: 'square', lv: 1 });
  return list;
}

function buildWave2() {
  const list = [];
  for (let c = 10; c <= 19; c++) list.push({ r: 5, c, type: 'square', lv: 1 });
  for (let c = 8; c <= 21; c += 2) list.push({ r: 2, c, type: 'triangle', lv: 1 });
  return list;
}

function buildWave3() {
  const list = [];
  for (let c = 10; c <= 19; c++) list.push({ r: 5, c, type: 'square', lv: 2 });
  for (let c = 3; c <= 5; c++) {
    list.push({ r: 4, c, type: 'diamond', lv: 1 });
    list.push({ r: 4, c: 29 - c, type: 'diamond', lv: 1 });
  }
  for (let c = 10; c <= 19; c += 2) list.push({ r: 2, c, type: 'triangle', lv: 2 });
  return list;
}

function buildWave4() {
  const list = [];
  list.push({ r: 5, c: 15, type: 'hexagon', lv: 1 });
  for (let c = 8; c <= 21; c += 2) list.push({ r: 6, c, type: 'square', lv: 2 });
  for (let c = 9; c <= 20; c += 4) list.push({ r: 2, c, type: 'pentagon', lv: 1 });
  return list;
}

function buildWave5() {
  const list = [];
  list.push({ r: 5, c: 10, type: 'hexagon', lv: 1 });
  list.push({ r: 5, c: 19, type: 'hexagon', lv: 1 });
  for (let c = 4; c <= 6; c++) {
    list.push({ r: 4, c, type: 'diamond', lv: 2 });
    list.push({ r: 4, c: 29 - c, type: 'diamond', lv: 2 });
  }
  for (let c = 10; c <= 19; c += 3) list.push({ r: 1, c, type: 'pentagon', lv: 1 });
  for (let c = 8; c <= 21; c += 2) list.push({ r: 3, c, type: 'triangle', lv: 2 });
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
    this.projectiles = [];
    this.beams = [];
    this.ripples = [];
    this.frenzyUntil = 0;

    this.painting = false;
    this.rafId = null;
    this.lastFrameAt = performance.now();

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
    return {
      team,
      type,
      x,
      y,
      hp: stats.hp,
      maxHp: stats.hp,
      atk: stats.atk,
      speed: stats.speedTiles * tilePx * 0.45,
      range: Math.max(this.cellSize * 0.8, stats.rangeTiles * tilePx),
      cooldownMax: stats.cooldown,
      cooldown: Math.random() * 0.25,
      angle: team === 'player' ? -Math.PI / 2 : Math.PI / 2,
      color: colorOverride || (team === 'player' ? meta.color : '#ef476f'),
      sizeScale: meta.sizeScale || 1.0,
      isBig: meta.isBig,
      atkType: meta.atkType,
      aoeRadius: (meta.aoeRadiusTiles || 0) * tilePx,
      pierce: meta.pierce,
      bonusVs: meta.bonusVs,
      armor: meta.armor
    };
  }

  startBattle() {
    if (this.phase !== 'prep') return false;
    if (this.playerPlacements.size === 0) {
      this.callbacks.onToast?.('병력을 1기 이상 배치 필요', 'error');
      return false;
    }

    this.units = [];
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
      const c = 8 + i * 3;
      const pos = this.cellCenter(11, c);
      const ent = this.createEntity('player', 'triangle', this.unitLevels.triangle || 1, pos.x, pos.y, '#ffd166');
      if (ent) {
        this.units.push(ent);
        this.ripples.push({ x: pos.x, y: pos.y, r: 4, maxR: 28, color: '#ffd166', alpha: 1 });
      }
    }
  }

  dealHit(attacker, target) {
    const dmg = computeDamage(attacker, target);
    target.hp -= dmg;
    if (target.hp <= 0) {
      this.ripples.push({ x: target.x, y: target.y, r: 3, maxR: 18 * target.sizeScale, color: target.color, alpha: 0.9 });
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

    if (this.phase !== 'fight') return;

    const isFrenzy = now < this.frenzyUntil;
    const playerMult = isFrenzy ? 1.55 : 1.0;

    let playerAlive = 0;
    let enemyAlive = 0;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0) continue;
      if (u.team === 'player') playerAlive++;
      else enemyAlive++;

      const mult = u.team === 'player' ? playerMult : 1.0;
      u.cooldown = Math.max(0, u.cooldown - dt * mult);

      let target = null;
      let bestDist = Infinity;
      for (let j = 0; j < this.units.length; j++) {
        const o = this.units[j];
        if (o.hp <= 0 || o.team === u.team) continue;
        const d = Math.hypot(o.x - u.x, o.y - u.y);
        if (d < bestDist) {
          bestDist = d;
          target = o;
        }
      }

      if (!target) continue;

      const dx = target.x - u.x;
      const dy = target.y - u.y;
      u.angle = Math.atan2(dy, dx);

      let sepX = 0;
      let sepY = 0;
      const myR = this.cellSize * 0.36 * u.sizeScale;
      for (let j = 0; j < this.units.length; j++) {
        if (i === j) continue;
        const o = this.units[j];
        if (o.hp <= 0) continue;
        const minSep = myR + this.cellSize * 0.36 * o.sizeScale;
        const sx = u.x - o.x;
        const sy = u.y - o.y;
        const sd = Math.hypot(sx, sy);
        if (sd > 0.01 && sd < minSep) {
          const push = (minSep - sd) / minSep;
          sepX += (sx / sd) * push * 60;
          sepY += (sy / sd) * push * 60;
        }
      }

      if (bestDist > u.range) {
        const vx = (dx / bestDist) * u.speed * mult + sepX;
        const vy = (dy / bestDist) * u.speed * mult + sepY;
        u.x += vx * dt;
        u.y += vy * dt;
      } else {
        u.x += sepX * dt * 0.5;
        u.y += sepY * dt * 0.5;
        if (u.cooldown <= 0) {
          u.cooldown = u.cooldownMax;

          if (u.atkType === 'bolt') {
            // Chevron: 관통 볼트 레이저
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
          } else if (u.atkType === 'arrow' || u.atkType === 'shell') {
            this.projectiles.push({
              x: u.x,
              y: u.y,
              target,
              attacker: u,
              speed: u.atkType === 'shell' ? 190 : 280,
              aoeRadius: u.aoeRadius,
              color: u.color
            });
          } else if (u.aoeRadius > 0) {
            // Hexagon / Kite: 범위 휩쓸기
            this.ripples.push({ x: target.x, y: target.y, r: 4, maxR: u.aoeRadius, color: u.color, alpha: 0.65 });
            this.units.forEach((o) => {
              if (o.hp <= 0 || o.team === u.team) return;
              if (Math.hypot(o.x - target.x, o.y - target.y) <= u.aoeRadius) {
                this.dealHit(u, o);
              }
            });
          } else {
            this.dealHit(u, target);
          }
        }
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (!pr.target || pr.target.hp <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }
      const dx = pr.target.x - pr.x;
      const dy = pr.target.y - pr.y;
      const d = Math.hypot(dx, dy);
      if (d < 10) {
        if (pr.aoeRadius > 0) {
          this.ripples.push({ x: pr.x, y: pr.y, r: 4, maxR: pr.aoeRadius, color: pr.color, alpha: 0.85 });
          this.units.forEach((o) => {
            if (o.hp <= 0 || o.team === pr.attacker.team) return;
            if (Math.hypot(o.x - pr.x, o.y - pr.y) <= pr.aoeRadius) {
              this.dealHit(pr.attacker, o);
            }
          });
        } else {
          this.dealHit(pr.attacker, pr.target);
        }
        this.projectiles.splice(i, 1);
      } else {
        pr.x += (dx / d) * pr.speed * dt;
        pr.y += (dy / d) * pr.speed * dt;
      }
    }

    this.units = this.units.filter((u) => u.hp > 0);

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
        this.drawUnitShape(ctx, pos.x, pos.y, p.type, meta?.color || '#38bdf8', -Math.PI / 2, meta?.sizeScale || 1);
      });
    } else {
      this.units.forEach((u) => {
        this.drawUnitShape(ctx, u.x, u.y, u.type, u.color, u.angle, u.sizeScale);
        if (u.hp < u.maxHp) {
          const bw = this.cellSize * 0.75 * u.sizeScale;
          ctx.fillStyle = '#000';
          ctx.fillRect(u.x - bw / 2, u.y - this.cellSize * 0.45 * u.sizeScale - 4, bw, 3);
          ctx.fillStyle = u.team === 'player' ? '#10b981' : '#ef476f';
          ctx.fillRect(u.x - bw / 2, u.y - this.cellSize * 0.45 * u.sizeScale - 4, bw * Math.max(0, u.hp / u.maxHp), 3);
        }
      });

      this.projectiles.forEach((pr) => {
        ctx.fillStyle = pr.color;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.aoeRadius > 0 ? 4.5 : 3, 0, Math.PI * 2);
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
    ctx.stroke();
  }

  drawUnitShape(ctx, x, y, type, color, angle, sizeScale = 1.0) {
    const r = Math.max(3.6, this.cellSize * 0.30 * sizeScale);
    ctx.save();
    ctx.translate(x, y);

    // 2.5D 바닥 그림자 (원작 블록 느낌)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.arc(1.5, 2.5, r * 0.95, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(angle + Math.PI / 2);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#090d1a';
    ctx.lineWidth = Math.max(1.2, Math.min(2.6, 1.2 * Math.sqrt(sizeScale)));

    if (type === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (type === 'square') {
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
    } else if (type === 'triangle') {
      this.drawPoly(ctx, r * 1.15, 3, -Math.PI / 2);
    } else if (type === 'diamond') {
      // 원작 기병: 진행 방향으로 길쭉하고 날렵한 마름모
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.35);
      ctx.lineTo(r * 0.56, 0);
      ctx.lineTo(0, r * 1.35);
      ctx.lineTo(-r * 0.56, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === 'pentagon') {
      this.drawPoly(ctx, r * 1.05, 5, -Math.PI / 2);
    } else if (type === 'hexagon') {
      this.drawPoly(ctx, r * 1.02, 6, 0);
    }

    ctx.restore();
  }
}
