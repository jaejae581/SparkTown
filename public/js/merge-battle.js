import { showToast } from './ui.js';
import { getPixelIconUrl, getShopItemById, getApngLoopInfo, getConverterUpgradeCost } from './shop-items.js';

const MAX_BAG_SIZE = 10;
const CLEAR_BONUS_PIXELS = 20;
const boardThumbCache = new Map();

const E24 = '........................';

export const PIXEL_DIGITS = {
  1: [
    E24, E24, E24, E24,
    '..........####..........',
    '.........##..#..........',
    '........##...#..........',
    '........#.#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '..........#..#..........',
    '........###..###........',
    '........#......#........',
    '........########........',
    E24, E24, E24, E24
  ],
  2: [
    E24, E24, E24, E24,
    '........########........',
    '.......#........#.......',
    '.......#..####..#.......',
    '.......###...#..#.......',
    '.............#..#.......',
    '............#..#........',
    '...........#..#.........',
    '..........#..#..........',
    '.........#..#...........',
    '........#..#............',
    '.......#..#.............',
    '.......#..#.............',
    '.......#..#####.........',
    '.......#......#.........',
    '.......#......#.........',
    '.......########.........',
    E24, E24, E24, E24
  ],
  3: [
    E24, E24, E24, E24,
    '........########........',
    '.......#........#.......',
    '.......#..####..#.......',
    '.......###...#..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.........#####..#.......',
    '.........#.....#........',
    '.........#####..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.......###...#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........########........',
    E24, E24, E24, E24, E24
  ],
  4: [
    E24, E24, E24, E24,
    '.......###....###.......',
    '.......#.#....#.#.......',
    '.......#.#....#.#.......',
    '.......#.#....#.#.......',
    '.......#.#....#.#.......',
    '.......#.#....#.#.......',
    '.......#.#....#.#.......',
    '.......#.######.#.......',
    '.......#........#.......',
    '.......#######..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.............####.......',
    E24, E24, E24, E24
  ],
  5: [
    E24, E24, E24, E24,
    '.......##########.......',
    '.......#........#.......',
    '.......#..#######.......',
    '.......#..#.............',
    '.......#..#.............',
    '.......#..######........',
    '.......#........#.......',
    '.......#######..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.......###...#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........########........',
    E24, E24, E24, E24, E24
  ],
  6: [
    E24, E24, E24, E24,
    '........########........',
    '.......#........#.......',
    '.......#..#######.......',
    '.......#..#.............',
    '.......#..#.............',
    '.......#..######........',
    '.......#........#.......',
    '.......#..####..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........########........',
    E24, E24, E24, E24, E24, E24
  ],
  7: [
    E24, E24, E24, E24,
    '.......##########.......',
    '.......#........#.......',
    '.......#..#####.#.......',
    '.......###...#..#.......',
    '............#..#........',
    '............#..#........',
    '...........#..#.........',
    '...........#..#.........',
    '..........#..#..........',
    '..........#..#..........',
    '.........#..#...........',
    '.........#..#...........',
    '.........#..#...........',
    '.........#..#...........',
    '.........####...........',
    E24, E24, E24, E24, E24
  ],
  8: [
    E24, E24, E24, E24,
    '........########........',
    '.......#........#.......',
    '.......#..####..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..####..#.......',
    '........#......#........',
    '.......#..####..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........########........',
    E24, E24, E24, E24, E24, E24
  ],
  9: [
    E24, E24, E24, E24,
    '........########........',
    '.......#........#.......',
    '.......#..####..#.......',
    '.......#..#..#..#.......',
    '.......#..#..#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........######..#.......',
    '.............#..#.......',
    '.............#..#.......',
    '.......###...#..#.......',
    '.......#..####..#.......',
    '.......#........#.......',
    '........########........',
    E24, E24, E24, E24, E24, E24
  ]
};

export function createPixelDigitSvg(lv) {
  const rows = PIXEL_DIGITS[lv] || PIXEL_DIGITS[1];
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'pixel-digit-svg');
  svg.setAttribute('aria-hidden', 'true');

  const fgGroup = document.createElementNS(svgNS, 'g');
  fgGroup.setAttribute('fill', 'currentColor');

  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] !== '#') continue;
      const fr = document.createElementNS(svgNS, 'rect');
      fr.setAttribute('x', String(x));
      fr.setAttribute('y', String(y));
      fr.setAttribute('width', '1');
      fr.setAttribute('height', '1');
      fgGroup.appendChild(fr);
    }
  });

  svg.appendChild(fgGroup);
  return svg;
}

const ENEMY_TYPES = {
  bug: { name: '버그', icon: 'bug', color: '2dd4bf' },
  ghost: { name: '외계인', icon: 'alien', color: '38bdf8' },
  bot: { name: '로봇', icon: 'android', color: 'ffd166' },
  skull: { name: '해골', icon: 'skull', color: 'ef476f' }
};

function getEnemyIconUrl(icon, color) {
  return `https://api.iconify.design/pixelarticons/${icon}.svg?color=%23${color}`;
}

function createWaveEnemies(wave) {
  if (wave === 1) {
    return [
      { ...ENEMY_TYPES.bug, hp: 5, maxHp: 5, atk: 4, cooldown: 3, maxCooldown: 3 },
      { ...ENEMY_TYPES.bug, hp: 6, maxHp: 6, atk: 4, cooldown: 4, maxCooldown: 4 },
      { ...ENEMY_TYPES.ghost, hp: 7, maxHp: 7, atk: 5, cooldown: 4, maxCooldown: 4 },
      null
    ];
  }
  if (wave === 2) {
    return [
      { ...ENEMY_TYPES.bug, hp: 8, maxHp: 8, atk: 5, cooldown: 3, maxCooldown: 3 },
      { ...ENEMY_TYPES.ghost, hp: 10, maxHp: 10, atk: 6, cooldown: 3, maxCooldown: 3 },
      { ...ENEMY_TYPES.bot, hp: 12, maxHp: 12, atk: 7, cooldown: 4, maxCooldown: 4 },
      { ...ENEMY_TYPES.ghost, hp: 9, maxHp: 9, atk: 5, cooldown: 4, maxCooldown: 4 }
    ];
  }
  return [
    { ...ENEMY_TYPES.bot, hp: 14, maxHp: 14, atk: 7, cooldown: 3, maxCooldown: 3 },
    { ...ENEMY_TYPES.skull, hp: 22, maxHp: 22, atk: 10, cooldown: 4, maxCooldown: 4 },
    { ...ENEMY_TYPES.bot, hp: 14, maxHp: 14, atk: 7, cooldown: 3, maxCooldown: 3 },
    { ...ENEMY_TYPES.ghost, hp: 12, maxHp: 12, atk: 6, cooldown: 4, maxCooldown: 4 }
  ];
}

export class MergeBattleEngine {
  constructor({ onDungeonClear, onActionSound, onDropToPiggyBank, onBoardChange, onUpgradeConverter, onConverterToggle, onSelectBoardUnit, onCloseBoardUnit, onHoverBoardUnit, onLeaveBoardUnit }) {
    this.onDungeonClear = onDungeonClear;
    this.onActionSound = onActionSound;
    this.onDropToPiggyBank = onDropToPiggyBank || null;
    this.onBoardChange = onBoardChange || null;
    this.onUpgradeConverter = onUpgradeConverter || null;
    this.onConverterToggle = onConverterToggle || null;
    this.onSelectBoardUnit = onSelectBoardUnit || null;
    this.onCloseBoardUnit = onCloseBoardUnit || null;
    this.onHoverBoardUnit = onHoverBoardUnit || null;
    this.onLeaveBoardUnit = onLeaveBoardUnit || null;

    this.cols = 5;
    this.rows = 5;
    this.maxCols = 5;
    this.maxRows = 5;
    // 5x5 중 중앙 3x2(6칸)만 초기 활성화, 나머지 19칸은 비활성화 상태로 표시
    this.unlockedCells = new Set([6, 7, 8, 11, 12, 13]);
    this.maxWaves = 3;
    this.speedMultiplier = 1;
    this.dyingEnemyIdx = null;
    this.isTurnLocked = false;
    this.inspectedIndex = null;
    this.fxTimers = [];

    this.stageEl = document.getElementById('battle-stage');
    this.fxSvgEl = document.getElementById('battle-fx-svg');
    this.enemyRowEl = document.getElementById('enemy-row');
    this.boardEl = document.getElementById('merge-board');
    this.bagRowEl = document.getElementById('bag-row');
    this.waveLabelEl = document.getElementById('battle-wave-label');
    this.solvedEl = document.getElementById('battle-solved-count');
    this.hpRowEl = document.getElementById('battle-hp-row');
    this.hpWrapEl = document.getElementById('battle-hp-wrap');
    this.hpFillEl = document.getElementById('battle-hp-fill');
    this.hpTextEl = document.getElementById('battle-hp-text');
    this.bagCountEl = document.getElementById('bag-count-text');

    this.enterDungeonBtn = document.getElementById('btn-enter-dungeon');
    this.exitDungeonBtn = document.getElementById('btn-exit-dungeon');

    this.resultOverlayEl = document.getElementById('battle-result-overlay');
    this.resultTagEl = document.getElementById('battle-result-tag');
    this.resultTitleEl = document.getElementById('battle-result-title');
    this.resultStatsEl = document.getElementById('battle-result-stats');
    this.retryBtnEl = document.getElementById('btn-battle-retry');
    this.toTownBtnEl = document.getElementById('btn-battle-to-town');

    this.boundRetry = () => this.enterDungeon();
    this.boundEnterDungeon = () => this.enterDungeon();
    this.boundReturnToTown = () => this.returnToTown();

    this.retryBtnEl?.addEventListener('click', this.boundRetry);
    this.enterDungeonBtn?.addEventListener('click', this.boundEnterDungeon);
    this.exitDungeonBtn?.addEventListener('click', this.boundReturnToTown);
    this.toTownBtnEl?.addEventListener('click', this.boundReturnToTown);

    this.dragState = null;
    this.lastTap = null;
    this.mode = 'town';
    this.resetRun();
  }

  destroy() {
    this.retryBtnEl?.removeEventListener('click', this.boundRetry);
    this.enterDungeonBtn?.removeEventListener('click', this.boundEnterDungeon);
    this.exitDungeonBtn?.removeEventListener('click', this.boundReturnToTown);
    this.toTownBtnEl?.removeEventListener('click', this.boundReturnToTown);
    this.clearFxTimers();
    this.cleanupDrag();
  }

  clearFxTimers() {
    this.fxTimers.forEach((id) => clearTimeout(id));
    this.fxTimers = [];
  }

  scheduleFx(fn, delayMs) {
    const id = setTimeout(fn, delayMs);
    this.fxTimers.push(id);
    return id;
  }

  resetRun() {
    this.clearFxTimers();
    this.hp = 100;
    this.maxHp = 100;
    this.wave = 1;
    this.solvedInRun = 0;
    this.isOver = false;
    this.isTurnLocked = false;
    this.selected = null;
    this.lastTap = null;
    this.dyingEnemyIdx = null;
    if (this.fxSvgEl) this.fxSvgEl.innerHTML = '';

    this.board = Array(this.cols * this.rows).fill(null);
    this.bag = Array(MAX_BAG_SIZE).fill(null);
    this.enemies = [];
    this.targetIdx = -1;
    this.pendingAttackFx = null;
    this.pendingEnemyAttacks = [];
    this.lastMergedIdx = null;
    this.lastSpawnedBagIdx = null;
    this.pendingWaveClear = false;
    this.shouldFlipWave = false;
    this.shopPlacement = null;
    this.applyModeVisibility('town');
    this.setTurnLocked(false);

    this.resultOverlayEl.classList.add('hidden');
    this.renderAll();
  }

  applyModeVisibility(mode) {
    this.mode = mode;
    const isDungeon = mode === 'dungeon';
    this.waveLabelEl?.classList.toggle('hidden', !isDungeon);
    this.enemyRowEl?.classList.toggle('hidden', !isDungeon);
    this.hpRowEl?.classList.toggle('hidden', !isDungeon);
    this.enterDungeonBtn?.classList.toggle('hidden', isDungeon);
    this.exitDungeonBtn?.classList.toggle('hidden', !isDungeon);
  }

  enterDungeon() {
    this.clearFxTimers();
    this.hp = 100;
    this.maxHp = 100;
    this.wave = 1;
    this.isOver = false;
    this.selected = null;
    this.lastTap = null;
    this.dyingEnemyIdx = null;
    this.pendingAttackFx = null;
    this.pendingEnemyAttacks = [];
    this.pendingWaveClear = false;
    this.shouldFlipWave = true;
    this.enemies = createWaveEnemies(1);
    this.targetIdx = this.findFirstLivingEnemy();
    if (this.fxSvgEl) this.fxSvgEl.innerHTML = '';
    this.resultOverlayEl.classList.add('hidden');
    this.applyModeVisibility('dungeon');
    this.setTurnLocked(false);
    this.renderAll();
  }

  returnToTown() {
    this.clearFxTimers();
    this.isOver = false;
    this.selected = null;
    this.lastTap = null;
    this.dyingEnemyIdx = null;
    this.pendingAttackFx = null;
    this.pendingEnemyAttacks = [];
    this.pendingWaveClear = false;
    this.enemies = [];
    this.targetIdx = -1;
    if (this.fxSvgEl) this.fxSvgEl.innerHTML = '';
    this.resultOverlayEl.classList.add('hidden');
    this.applyModeVisibility('town');
    this.setTurnLocked(false);
    this.renderAll();
  }

  setTurnLocked(locked, visualDim = locked) {
    this.isTurnLocked = locked;
    this.setEnemyTurnVisual(visualDim);
  }

  setEnemyTurnVisual(dim) {
    if (this.boardEl) this.boardEl.classList.toggle('is-locked', dim);
    if (this.bagRowEl) this.bagRowEl.classList.toggle('is-locked', dim);
  }

  findFirstLivingEnemy() {
    return this.enemies.findIndex((e) => e && e.hp > 0);
  }

  recordSolvedProblem() {
    if (this.isOver) return;
    this.solvedInRun += 1;
    this.renderTopBar();
  }

  isCellUnlocked(idx) {
    return this.unlockedCells.has(idx);
  }

  emitBoardState() {
    if (!this.onBoardChange) return;
    const serialized = this.board.map((tile) => {
      if (!tile) return null;
      if (tile.kind === 'icon') {
        const obj = { kind: 'icon', id: tile.id, color: tile.color, lv: tile.lv || 1 };
        if (tile.id === 'cyclone') {
          obj.enabled = tile.enabled !== false;
        }
        return obj;
      }
      return { kind: 'tile', lv: tile.lv || 1 };
    });
    this.onBoardChange(serialized);
  }

  loadBoardState(savedBoard) {
    if (!Array.isArray(savedBoard)) return;
    const now = Date.now();
    this.board = Array(this.cols * this.rows).fill(null);
    for (let i = 0; i < this.board.length && i < savedBoard.length; i++) {
      const item = savedBoard[i];
      if (!item || !this.isCellUnlocked(i)) continue;
      if (item.kind === 'icon' && item.id) {
        const safeLv = (item.id !== 'cyclone' && (item.lv || 1) > 5) ? 1 : (item.lv || 1);
        this.board[i] = {
          kind: 'icon',
          id: item.id,
          color: item.color || '#ffd166',
          lv: safeLv,
          enabled: item.enabled !== false,
          lastProducedAt: now
        };
      }
    }
    this.renderBoard();
  }

  canPlaceShopItem(item, dstBoardIdx) {
    if (!item || this.isOver || this.isTurnLocked) return false;
    if (!this.isCellUnlocked(dstBoardIdx)) return false;
    const dstTile = this.board[dstBoardIdx];
    if (item.kind === 'tile') {
      if (!dstTile) return true;
      return dstTile.kind !== 'icon' && dstTile.lv === item.lv && dstTile.lv < 9;
    }
    if (item.kind === 'icon') {
      if (!dstTile) return true;
      if (dstTile.kind === 'icon' && dstTile.id === item.id) {
        const meta = getShopItemById(item.id);
        return Boolean(meta && meta.nextId);
      }
      return false;
    }
    return false;
  }

  placeShopItem(item, dstBoardIdx) {
    if (!this.canPlaceShopItem(item, dstBoardIdx)) return false;
    const dstTile = this.board[dstBoardIdx];

    if (item.kind === 'tile') {
      this.board[dstBoardIdx] = dstTile
        ? { kind: 'tile', lv: item.lv + 1 }
        : { kind: 'tile', lv: item.lv };
    } else {
      const now = Date.now();
      if (dstTile && dstTile.kind === 'icon') {
        const meta = getShopItemById(item.id);
        const nextMeta = meta?.nextId ? getShopItemById(meta.nextId) : null;
        if (nextMeta) {
          this.board[dstBoardIdx] = { kind: 'icon', id: nextMeta.id, color: nextMeta.color, lv: 1, lastProducedAt: now };
        } else {
          this.board[dstBoardIdx] = { kind: 'icon', id: item.id, color: item.color, lv: 1, lastProducedAt: now };
        }
      } else {
        this.board[dstBoardIdx] = {
          kind: 'icon',
          id: item.id,
          color: item.color,
          lv: item.lv || 1,
          enabled: item.enabled !== false,
          lastProducedAt: now
        };
      }
    }

    this.lastMergedIdx = dstBoardIdx;
    this.selected = null;
    if (this.mode === 'dungeon') {
      this.dealDamageToTarget(item.kind === 'tile' ? 1 : 2, dstBoardIdx);
      if (!this.isOver) {
        this.advanceTurn();
      }
    }
    if (this.onActionSound) this.onActionSound(dstTile ? 'merge' : 'place');
    this.emitBoardState();
    this.renderAll();
    if (this.mode === 'dungeon') {
      this.flushPendingAttackFx();
    }
    return true;
  }

  setShopPlacementItem(item, onPlaceConfirm = null) {
    this.shopPlacement = item ? { item, onPlaceConfirm } : null;
    if (this.boardEl) {
      this.boardEl.classList.toggle('is-placing-target', Boolean(item));
    }
    this.renderBoard();
  }

  addSolvedTile() {
    if (this.isOver) return false;
    this.solvedInRun += 1;
    const emptyIdx = this.bag.findIndex((item) => item === null);
    if (emptyIdx === -1) {
      showToast('배낭 가득 참', 'error');
      this.renderTopBar();
      return false;
    }
    this.bag[emptyIdx] = { lv: 1 };
    this.lastSpawnedBagIdx = emptyIdx;
    this.renderTopBar();
    this.renderBag();
    this.renderBoard();
    return true;
  }

  compactBag() {
    const items = this.bag.filter((t) => t !== null);
    this.bag = items.concat(Array(Math.max(0, MAX_BAG_SIZE - items.length)).fill(null));
  }

  getTileAt(loc) {
    if (!loc) return null;
    return loc.zone === 'bag' ? this.bag[loc.index] : this.board[loc.index];
  }

  canDropOrMerge(src, dstBoardIdx) {
    if (!src || this.isOver) return null;
    if (!this.isCellUnlocked(dstBoardIdx)) return null;
    if (src.zone === 'board' && src.index === dstBoardIdx) return null;

    const srcTile = this.getTileAt(src);
    if (!srcTile) return null;

    const dstTile = this.board[dstBoardIdx];
    if (!dstTile) {
      return src.zone === 'bag' || this.mode === 'town' ? 'place' : null;
    }
    if (srcTile.kind === 'icon' && dstTile.kind === 'icon') {
      if (srcTile.id === dstTile.id) {
        const meta = getShopItemById(srcTile.id);
        if (meta && meta.nextId) return 'merge';
      }
      return null;
    }
    if (srcTile.kind === 'icon' || dstTile.kind === 'icon') {
      return null;
    }
    if (dstTile.lv === srcTile.lv && dstTile.lv < 9) {
      return 'merge';
    }
    return null;
  }

  executeAction(src, dstBoardIdx) {
    if (this.isTurnLocked) return false;
    const action = this.canDropOrMerge(src, dstBoardIdx);
    if (!action) return false;

    const srcTile = this.getTileAt(src);
    if (action === 'place') {
      if (src.zone === 'bag') {
        this.bag[src.index] = null;
        this.compactBag();
      } else {
        this.board[src.index] = null;
      }
      this.board[dstBoardIdx] = srcTile.kind === 'icon'
        ? { ...srcTile, lastProducedAt: srcTile.lastProducedAt || Date.now() }
        : { kind: 'tile', lv: srcTile.lv };
      this.lastMergedIdx = dstBoardIdx;
    } else if (action === 'merge') {
      if (src.zone === 'bag') {
        this.bag[src.index] = null;
        this.compactBag();
      } else {
        this.board[src.index] = null;
      }
      if (srcTile.kind === 'icon') {
        const meta = getShopItemById(srcTile.id);
        const nextMeta = meta?.nextId ? getShopItemById(meta.nextId) : null;
        this.board[dstBoardIdx] = nextMeta
          ? { kind: 'icon', id: nextMeta.id, color: nextMeta.color, lv: 1, lastProducedAt: Date.now() }
          : { ...srcTile, lastProducedAt: Date.now() };
      } else {
        this.board[dstBoardIdx] = { kind: 'tile', lv: srcTile.lv + 1 };
      }
      this.lastMergedIdx = dstBoardIdx;
    }

    this.selected = null;
    if (this.mode === 'dungeon') {
      this.dealDamageToTarget(1, dstBoardIdx);
      if (!this.isOver) {
        this.advanceTurn();
      }
    }
    if (this.onActionSound) this.onActionSound(action);
    this.emitBoardState();
    this.onCloseBoardUnit?.();
    this.renderAll();
    if (this.mode === 'dungeon') {
      this.flushPendingAttackFx();
    }
    return true;
  }

  useBoardTile(boardIdx) {
    if (this.mode !== 'dungeon' || this.isOver || this.isTurnLocked) return;
    const tile = this.board[boardIdx];
    if (!tile) return;

    const dmg = Math.max(0, tile.lv - 1);
    this.board[boardIdx] = null;
    this.selected = null;

    if (dmg > 0) {
      this.dealDamageToTarget(dmg, boardIdx);
    }
    if (!this.isOver) {
      this.advanceTurn();
    }
    if (this.onActionSound) this.onActionSound('use');
    this.renderAll();
    this.flushPendingAttackFx();
  }

  dealDamageToTarget(dmg, sourceBoardIdx = null) {
    if (dmg <= 0) return;
    if (this.targetIdx < 0 || !this.enemies[this.targetIdx] || this.enemies[this.targetIdx].hp <= 0) {
      this.targetIdx = this.findFirstLivingEnemy();
    }
    if (this.targetIdx < 0) return;

    const hitIdx = this.targetIdx;
    const enemy = this.enemies[hitIdx];
    if (enemy.displayHp === undefined) {
      enemy.displayHp = enemy.hp;
    }
    enemy.hp = Math.max(0, enemy.hp - dmg);
    this.pendingAttackFx = {
      sourceBoardIdx,
      enemyIdx: hitIdx,
      dmg,
      afterMerge: this.lastMergedIdx === sourceBoardIdx
    };

    if (enemy.hp === 0) {
      this.dyingEnemyIdx = hitIdx;
      const nextIdx = this.findFirstLivingEnemy();
      if (nextIdx === -1) {
        this.pendingWaveClear = true;
      } else {
        this.targetIdx = nextIdx;
      }
    }
  }

  launchArcTrail({ x1, y1, x2, y2, color, cx, cy, durationMs, impactMs, onImpact }) {
    if (!this.fxSvgEl) {
      if (onImpact) onImpact();
      return;
    }

    const svgNS = 'http://www.w3.org/2000/svg';
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', '10');
    path.setAttribute('stroke-linecap', 'round');
    this.fxSvgEl.appendChild(path);

    const len = path.getTotalLength() || 160;
    const tailLen = Math.min(len * 0.45, 100);
    const gapLen = len + tailLen + 20;
    const hitOffset = -(len - tailLen);
    // 선두가 적 카드에 닿는 시점(0.45)과 꼬리가 완전히 따라 들어가는 시점(1.0)을 선형 타임라인으로 정확히 일치시킴
    const impactRatio = 0.45;
    path.style.strokeDasharray = `${tailLen} ${gapLen}`;
    path.style.strokeDashoffset = `${tailLen}`;

    const anim = path.animate(
      [
        { strokeDashoffset: tailLen, opacity: 1, offset: 0 },
        { strokeDashoffset: hitOffset, opacity: 1, offset: impactRatio },
        { strokeDashoffset: -len, opacity: 0.7, offset: 1 }
      ],
      { duration: durationMs, easing: 'linear', fill: 'forwards' }
    );

    if (onImpact) {
      this.scheduleFx(onImpact, Math.round(durationMs * impactRatio));
    }
    anim.onfinish = () => path.remove();
  }

  flushPendingAttackFx() {
    const playerDurationMs = Math.round(520 / this.speedMultiplier);
    const playerImpactMs = Math.round(playerDurationMs * 0.45);
    const enemyDurationMs = Math.round(480 / this.speedMultiplier);
    const enemyImpactMs = Math.round(enemyDurationMs * 0.45);
    const stageRect = this.stageEl.getBoundingClientRect();

    let enemyPhaseStartMs = 0;

    if (this.pendingAttackFx) {
      const { sourceBoardIdx, enemyIdx, dmg } = this.pendingAttackFx;
      this.pendingAttackFx = null;

      const card = this.enemyRowEl.children[enemyIdx];
      const cell = sourceBoardIdx !== null ? this.boardEl.children[sourceBoardIdx] : null;
      if (card && cell) {
        const cellRect = cell.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const x1 = cellRect.left + cellRect.width / 2 - stageRect.left;
        const y1 = cellRect.top + cellRect.height / 2 - stageRect.top;
        const x2 = cardRect.left + cardRect.width / 2 - stageRect.left;
        const y2 = cardRect.top + cardRect.height * 0.48 - stageRect.top;

        // 적 카드 높이의 약 30% 위로 솟구쳤다가 아래로 떨어지는 곡사포 궤적
        const curveDir = x1 <= x2 ? -1 : 1;
        const cx = (x1 + x2) / 2 + curveDir * Math.max(24, Math.abs(x2 - x1) * 0.28);
        const cy = cardRect.top - stageRect.top - cardRect.height * 0.65;

        this.launchArcTrail({
          x1,
          y1,
          x2,
          y2,
          color: '#ffffff',
          cx,
          cy,
          durationMs: playerDurationMs,
          impactMs: playerImpactMs,
          onImpact: () => {
            this.showEnemyHitEffect(enemyIdx, dmg);
          }
        });

        if (this.dyingEnemyIdx === enemyIdx) {
          // 1) 기울어지며 떨리다가 2) 서서히 투명해지고 3) 빈 칸으로 전환
          this.scheduleFx(() => {
            const dyingCard = this.enemyRowEl.children[enemyIdx];
            if (dyingCard) dyingCard.classList.add('is-vanishing');
          }, playerImpactMs + 340);

          this.scheduleFx(() => {
            this.dyingEnemyIdx = null;
            this.renderEnemies();
          }, playerImpactMs + 700);
        }
        // 내 공격이 끝난 뒤 여유 텀을 두고 적 반격 시작
        enemyPhaseStartMs = playerDurationMs + Math.round(240 / this.speedMultiplier);
      } else {
        if (card) this.showEnemyHitEffect(enemyIdx, dmg);
        if (this.dyingEnemyIdx === enemyIdx) {
          this.scheduleFx(() => {
            const dyingCard = this.enemyRowEl.children[enemyIdx];
            if (dyingCard) dyingCard.classList.add('is-vanishing');
          }, 260);
          this.scheduleFx(() => {
            this.dyingEnemyIdx = null;
            this.renderEnemies();
          }, 620);
        }
        enemyPhaseStartMs = Math.round(240 / this.speedMultiplier);
      }
    }

    if (this.pendingWaveClear) {
      this.pendingWaveClear = false;
      this.setTurnLocked(true, false);
      const waveDelayMs = Math.max(enemyPhaseStartMs, playerImpactMs + 950);
      this.scheduleFx(() => {
        this.handleWaveClear();
        this.renderTopBar();
        this.renderEnemies();
        this.setTurnLocked(false, false);
      }, waveDelayMs);
      return;
    }

    const attacks = this.pendingEnemyAttacks;
    this.pendingEnemyAttacks = [];

    if (attacks.length > 0) {
      // 내 공격이 날아가는 동안에는 조작을 막지 않고, 적 반격이 시작되는 시점에만 잠금 + 어둡게 전환
      const hpRect = this.hpWrapEl ? this.hpWrapEl.getBoundingClientRect() : null;
      const staggerMs = enemyDurationMs + Math.round(180 / this.speedMultiplier);

      this.scheduleFx(() => {
        this.setTurnLocked(true, true);
      }, Math.max(0, enemyPhaseStartMs - 140));

      attacks.forEach((atkInfo, order) => {
        const startDelay = enemyPhaseStartMs + order * staggerMs;
        this.scheduleFx(() => {
          const card = this.enemyRowEl.children[atkInfo.enemyIdx];
          if (!card || !hpRect) {
            this.triggerPlayerHitFx();
            if (order === attacks.length - 1) {
              this.setTurnLocked(false, false);
              if (this.hp <= 0) this.showResult(false);
            }
            return;
          }
          const cardRect = card.getBoundingClientRect();
          const x1 = cardRect.left + cardRect.width / 2 - stageRect.left;
          const y1 = cardRect.top + cardRect.height * 0.55 - stageRect.top;
          const x2 = hpRect.left + hpRect.width / 2 - stageRect.left;
          const y2 = hpRect.top + hpRect.height / 2 - stageRect.top;

          const cx = (x1 + x2) / 2 + (x1 <= x2 ? 32 : -32);
          const cy = Math.min(y1, y2) - 24;

          this.launchArcTrail({
            x1,
            y1,
            x2,
            y2,
            color: '#ef476f',
            cx,
            cy,
            durationMs: enemyDurationMs,
            impactMs: enemyImpactMs,
            onImpact: () => {
              this.triggerPlayerHitFx();
            }
          });

          if (order === attacks.length - 1) {
            this.scheduleFx(() => {
              this.setTurnLocked(false, false);
              if (this.hp <= 0) this.showResult(false);
            }, enemyDurationMs + 80);
          }
        }, startDelay);
      });
    }
  }

  triggerPlayerHitFx() {
    if (this.hpWrapEl) {
      this.hpWrapEl.classList.remove('is-hit');
      void this.hpWrapEl.offsetWidth;
      this.hpWrapEl.classList.add('is-hit');
      setTimeout(() => this.hpWrapEl.classList.remove('is-hit'), 160);
    }
    this.stageEl.classList.remove('is-player-hit');
    void this.stageEl.offsetWidth;
    this.stageEl.classList.add('is-player-hit');
    setTimeout(() => this.stageEl.classList.remove('is-player-hit'), 200);
  }

  showEnemyHitEffect(idx, dmg) {
    const card = this.enemyRowEl.children[idx];
    if (!card) return;
    card.classList.remove('is-hit');
    void card.offsetWidth;
    card.classList.add('is-hit');
    if (this.dyingEnemyIdx === idx) {
      card.classList.add('is-dying');
    }
    setTimeout(() => {
      card.classList.remove('is-hit');
      const enemy = this.enemies[idx];
      if (enemy) {
        enemy.displayHp = enemy.hp;
        const hpEl = card.querySelector('.enemy-hp');
        if (hpEl) {
          hpEl.textContent = String(enemy.displayHp);
        }
      }
    }, 110);

    const dmgEl = document.createElement('span');
    dmgEl.className = 'enemy-dmg-float tabular-nums';
    dmgEl.textContent = String(dmg);
    const isLeftSide = Math.random() < 0.5;
    dmgEl.style.left = `${Math.round(isLeftSide ? 8 + Math.random() * 18 : 74 + Math.random() * 18)}%`;
    dmgEl.style.top = `${Math.round(4 + Math.random() * 18)}px`;
    card.appendChild(dmgEl);
    setTimeout(() => dmgEl.remove(), 1100);
  }

  advanceTurn() {
    this.pendingEnemyAttacks = [];
    this.enemies.forEach((enemy, idx) => {
      if (!enemy || enemy.hp <= 0) return;
      enemy.cooldown -= 1;
      if (enemy.cooldown <= 0) {
        this.hp = Math.max(0, this.hp - enemy.atk);
        enemy.cooldown = enemy.maxCooldown;
        this.pendingEnemyAttacks.push({ enemyIdx: idx, atk: enemy.atk });
      }
    });

    if (this.hp <= 0) {
      this.isOver = true;
    }
  }

  handleWaveClear() {
    if (this.wave < this.maxWaves) {
      this.wave += 1;
      this.enemies = createWaveEnemies(this.wave);
      this.targetIdx = this.findFirstLivingEnemy();
      this.shouldFlipWave = true;
      showToast(`WAVE ${this.wave} 시작`, 'success');
    } else {
      this.isOver = true;
      const reward = this.solvedInRun + CLEAR_BONUS_PIXELS;
      if (this.onDungeonClear) {
        this.onDungeonClear(reward, this.solvedInRun);
      }
      this.showResult(true, reward);
    }
  }

  showResult(isClear, reward = 0) {
    this.resultOverlayEl.classList.remove('hidden');
    if (isClear) {
      this.resultTagEl.textContent = '■ CLEAR';
      this.resultTitleEl.textContent = '던전 클리어';
      this.resultStatsEl.textContent =
        `푼 문제: ${this.solvedInRun}개\n` +
        `클리어 보상: +${CLEAR_BONUS_PIXELS} PX\n` +
        `총 획득: +${reward} PX`;
    } else {
      this.resultTagEl.textContent = '■ DEFEAT';
      this.resultTitleEl.textContent = '체력 소진';
      this.resultStatsEl.textContent = `도달 웨이브: ${this.wave}/${this.maxWaves}\n푼 문제: ${this.solvedInRun}개`;
    }
  }

  renderAll() {
    this.renderTopBar();
    this.renderEnemies();
    this.renderBoard();
    this.renderBag();
  }

  renderTopBar() {
    this.waveLabelEl.textContent = `WAVE ${this.wave}/${this.maxWaves}`;
    this.solvedEl.textContent = String(this.solvedInRun);
    const pct = Math.max(0, Math.min(100, Math.round((this.hp / this.maxHp) * 100)));
    this.hpFillEl.style.width = `${pct}%`;
    this.hpFillEl.classList.toggle('is-low', pct <= 30);
    this.hpTextEl.textContent = `${this.hp}/${this.maxHp}`;
  }

  renderEnemies() {
    const flipWave = this.shouldFlipWave;
    this.shouldFlipWave = false;
    this.enemyRowEl.innerHTML = '';
    this.enemies.forEach((enemy, idx) => {
      const card = document.createElement('div');
      const isDying = idx === this.dyingEnemyIdx && enemy && enemy.hp === 0;
      const isDead = !enemy || (enemy.hp <= 0 && !isDying);
      card.className = 'enemy-card';
      if (isDead) {
        card.classList.add('is-dead');
        this.enemyRowEl.appendChild(card);
        return;
      }

      if (flipWave) {
        card.classList.add('is-flipping');
        card.style.setProperty('--flip-delay', `${idx * 260}ms`);
        const backEl = document.createElement('div');
        backEl.className = 'enemy-card-back';
        card.appendChild(backEl);
      }

      if (idx === this.targetIdx && !isDying) {
        card.classList.add('is-targeted');
        const reticle = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        reticle.setAttribute('class', 'target-reticle');
        reticle.setAttribute('viewBox', '0 0 100 100');
        reticle.setAttribute('preserveAspectRatio', 'none');
        reticle.setAttribute('aria-hidden', 'true');
        reticle.innerHTML =
          '<path d="M2 16 V2 H18 M82 2 H98 V16 M2 84 V98 H18 M82 98 H98 V84" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/>';
        card.appendChild(reticle);
      }
      if (enemy.cooldown === 1 && !isDying) {
        card.classList.add('is-urgent');
      }

      const hpEl = document.createElement('div');
      hpEl.className = 'enemy-hp tabular-nums';
      hpEl.textContent = String(enemy.displayHp ?? enemy.hp);

      const spriteWrap = document.createElement('div');
      spriteWrap.className = 'enemy-sprite-wrap';
      const img = document.createElement('img');
      img.className = 'enemy-sprite';
      img.src = getEnemyIconUrl(enemy.icon, enemy.color);
      img.alt = enemy.name;
      spriteWrap.appendChild(img);

      const intentEl = document.createElement('div');
      intentEl.className = 'enemy-intent tabular-nums';
      if (enemy.cooldown === 1) intentEl.classList.add('is-urgent');
      intentEl.textContent = `공격 ${enemy.atk} · ${enemy.cooldown}T`;

      card.addEventListener('click', () => {
        if (this.isOver || enemy.hp <= 0) return;
        this.targetIdx = idx;
        this.renderEnemies();
      });

      const visualGroup = document.createElement('div');
      visualGroup.className = 'enemy-visual-group';
      visualGroup.appendChild(hpEl);
      visualGroup.appendChild(spriteWrap);

      card.appendChild(visualGroup);
      card.appendChild(intentEl);
      this.enemyRowEl.appendChild(card);
    });
  }

  createTileElement(tile, loc) {
    const el = document.createElement('div');
    if (tile.kind === 'icon') {
      el.className = 'num-tile board-icon-tile';
      const url = getPixelIconUrl(tile.id, tile.color);

      if (loc.zone === 'board' && tile.id === 'cyclone') {
        const isOn = tile.enabled !== false;
        if (!isOn) {
          el.classList.add('is-converter-off');
        }
        if (isOn) {
          const animImg = document.createElement('img');
          animImg.className = 'board-icon-img';
          animImg.src = url;
          animImg.alt = tile.id;
          el.appendChild(animImg);
        } else {
          const staticCanvas = document.createElement('canvas');
          staticCanvas.width = 96;
          staticCanvas.height = 96;
          staticCanvas.className = 'board-icon-img';
          const sctx = staticCanvas.getContext('2d');
          let cachedImg = boardThumbCache.get(url);
          if (!cachedImg) {
            cachedImg = new Image();
            cachedImg.src = url;
            boardThumbCache.set(url, cachedImg);
          }
          const drawStatic = () => {
            if (!cachedImg.complete || cachedImg.naturalWidth <= 0) return;
            sctx.clearRect(0, 0, 96, 96);
            sctx.drawImage(cachedImg, 0, 0, 96, 96);
          };
          if (cachedImg.complete && cachedImg.naturalWidth > 0) drawStatic();
          else cachedImg.addEventListener('load', drawStatic, { once: true });
          el.appendChild(staticCanvas);
        }

        const stateBadge = document.createElement('span');
        stateBadge.className = `cyclone-state-badge${isOn ? '' : ' is-off'}`;
        stateBadge.textContent = isOn ? 'ON' : 'OFF';
        el.appendChild(stateBadge);

        const lv = tile.lv || 1;
        const lvBadge = document.createElement('span');
        lvBadge.className = 'cyclone-lv-badge';
        lvBadge.textContent = `Lv.${lv}`;
        el.appendChild(lvBadge);
      } else if (loc.zone === 'board') {
        // 평소(10초 충전 중)에는 정지 캔버스, 생산 완료 시에만 APNG 애니메이션 표시
        const staticCanvas = document.createElement('canvas');
        staticCanvas.width = 96;
        staticCanvas.height = 96;
        staticCanvas.className = 'board-icon-img board-icon-static';
        const sctx = staticCanvas.getContext('2d');
        let cachedImg = boardThumbCache.get(url);
        if (!cachedImg) {
          cachedImg = new Image();
          cachedImg.src = url;
          boardThumbCache.set(url, cachedImg);
        }
        const drawStatic = () => {
          if (!cachedImg.complete || cachedImg.naturalWidth <= 0) return;
          sctx.clearRect(0, 0, 96, 96);
          sctx.drawImage(cachedImg, 0, 0, 96, 96);
        };
        if (cachedImg.complete && cachedImg.naturalWidth > 0) {
          drawStatic();
        } else {
          cachedImg.addEventListener('load', drawStatic, { once: true });
        }
        el.appendChild(staticCanvas);

        const animImg = document.createElement('img');
        animImg.className = 'board-icon-img board-icon-anim hidden';
        animImg.src = url;
        animImg.alt = tile.id;
        el.appendChild(animImg);
        getApngLoopInfo(url);

        const bar = document.createElement('div');
        bar.className = 'tile-produce-bar';
        const fill = document.createElement('div');
        fill.className = 'tile-produce-fill';
        const elapsed = tile.lastProducedAt ? Math.max(0, Date.now() - tile.lastProducedAt) : 0;
        const ratio = Math.min(1, elapsed / 10000);
        fill.style.transform = `scaleX(${ratio.toFixed(4)})`;
        bar.appendChild(fill);
        el.appendChild(bar);

        if ((tile.lv || 1) > 1) {
          const lvBadge = document.createElement('span');
          lvBadge.className = 'cyclone-state-badge';
          lvBadge.textContent = `Lv.${tile.lv}`;
          el.appendChild(lvBadge);
        }
      } else {
        const img = document.createElement('img');
        img.className = 'board-icon-img';
        img.src = url;
        img.alt = tile.id;
        el.appendChild(img);
      }
    } else {
      el.className = `num-tile tile-lv-${tile.lv}`;
      el.appendChild(createPixelDigitSvg(tile.lv));
    }
    if (loc.zone === 'board') {
      if (
        (this.selected && this.selected.zone === loc.zone && this.selected.index === loc.index) ||
        this.inspectedIndex === loc.index
      ) {
        el.classList.add('is-selected');
      }
      if (!this.shopPlacement) {
        el.addEventListener('pointerdown', (e) => this.handleTilePointerDown(e, loc, el));
        if (tile.kind === 'icon') {
          el.addEventListener('mouseenter', () => {
            if (this.dragState) return;
            this.onHoverBoardUnit?.(loc.index, tile);
          });
          el.addEventListener('mouseleave', () => {
            this.onLeaveBoardUnit?.(loc.index);
          });
        }
      }
    } else {
      el.style.cursor = 'default';
    }
    return el;
  }

  renderBoard() {
    this.boardEl.style.setProperty('--board-cols', String(this.cols));
    this.boardEl.innerHTML = '';

    this.board.forEach((tile, idx) => {
      const cell = document.createElement('div');
      const unlocked = this.isCellUnlocked(idx);
      cell.className = unlocked ? 'board-cell' : 'board-cell is-locked-cell';
      cell.dataset.boardIdx = String(idx);

      if (!unlocked) {
        this.boardEl.appendChild(cell);
        return;
      }

      if (this.shopPlacement) {
        const canPlace = this.canPlaceShopItem(this.shopPlacement.item, idx);
        if (canPlace) {
          cell.classList.add('is-place-highlight');
          cell.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.shopPlacement?.onPlaceConfirm) {
              this.shopPlacement.onPlaceConfirm(idx);
            }
          });
        }
      } else if (this.selected) {
        const action = this.canDropOrMerge(this.selected, idx);
        if (action === 'place') cell.classList.add('is-drop-valid');
        if (action === 'merge') cell.classList.add('is-merge-valid');
      }

      if (tile) {
        const tileEl = this.createTileElement(tile, { zone: 'board', index: idx });
        if (this.lastMergedIdx === idx) {
          tileEl.classList.add('is-merged');
        }
        cell.appendChild(tileEl);
      } else if (!this.shopPlacement) {
        if (!this.isOver && this.bag.some((t) => t !== null)) {
          cell.classList.add('is-clickable');
        }
        cell.addEventListener('click', () => {
          if (this.isOver || this.isTurnLocked) return;
          if (this.selected) {
            this.executeAction(this.selected, idx);
            return;
          }
          // 선택된 타일이 없으면 배낭의 제일 왼쪽 타일부터 바로 배치
          const firstBagIdx = this.bag.findIndex((t) => t !== null);
          if (firstBagIdx !== -1) {
            this.executeAction({ zone: 'bag', index: firstBagIdx }, idx);
          } else {
            this.triggerEmptyBagFeedback();
          }
        });
      }

      this.boardEl.appendChild(cell);
    });

    this.lastMergedIdx = null;
    requestAnimationFrame(() => this.syncBagCellSize());
  }

  syncBagCellSize() {
    if (!this.stageEl || !this.boardEl) return;
    const firstCell = this.boardEl.querySelector('.board-cell');
    if (!firstCell) return;
    const w = Math.round(firstCell.getBoundingClientRect().width);
    if (w > 20) {
      this.stageEl.style.setProperty('--battle-cell-size', `${w}px`);
    }
  }

  triggerEmptyBagFeedback() {
    if (this.boardEl) {
      this.boardEl.classList.remove('is-empty-shake');
      void this.boardEl.offsetWidth;
      this.boardEl.classList.add('is-empty-shake');
      setTimeout(() => this.boardEl.classList.remove('is-empty-shake'), 380);
    }

    const toastEl = document.getElementById('battle-board-toast');
    if (toastEl) {
      toastEl.classList.add('is-visible');
      if (this.emptyBagTimer) clearTimeout(this.emptyBagTimer);
      this.emptyBagTimer = setTimeout(() => {
        toastEl.classList.remove('is-visible');
      }, 1250);
    }
  }

  renderBag() {
    if (this.bagCountEl) {
      const filledCount = this.bag.filter((t) => t !== null).length;
      this.bagCountEl.textContent = `${filledCount}/${MAX_BAG_SIZE}`;
    }
    this.bagRowEl.innerHTML = '';

    this.bag.forEach((tile, idx) => {
      const slot = document.createElement('div');
      slot.className = 'bag-slot';
      if (tile) {
        const tileEl = this.createTileElement(tile, { zone: 'bag', index: idx });
        if (this.lastSpawnedBagIdx === idx) {
          tileEl.classList.add('is-merged');
        }
        slot.appendChild(tileEl);
      }
      this.bagRowEl.appendChild(slot);
    });
    this.lastSpawnedBagIdx = null;
  }

  handleTilePointerDown(e, loc, tileEl) {
    if (this.isOver || this.isTurnLocked || e.button > 0) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let ghostEl = null;
    let grabOffsetX = 0;
    let grabOffsetY = 0;

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > 8) {
        dragging = true;
        this.inspectedIndex = null;
        this.selected = loc;
        this.onCloseBoardUnit?.();
        tileEl.classList.add('is-dragging-src');

        const srcTile = this.getTileAt(loc);
        const tileRect = tileEl.getBoundingClientRect();
        grabOffsetX = startX - tileRect.left;
        grabOffsetY = startY - tileRect.top;
        ghostEl = document.createElement('div');
        if (srcTile.kind === 'icon') {
          ghostEl.className = 'num-tile board-icon-tile drag-ghost-tile';
          const img = document.createElement('img');
          img.className = 'board-icon-img';
          img.src = getPixelIconUrl(srcTile.id, srcTile.color);
          img.alt = srcTile.id || 'icon';
          ghostEl.appendChild(img);
        } else {
          ghostEl.className = `num-tile tile-lv-${srcTile.lv} drag-ghost-tile`;
          ghostEl.appendChild(createPixelDigitSvg(srcTile.lv));
        }
        ghostEl.style.width = `${tileRect.width}px`;
        ghostEl.style.height = `${tileRect.height}px`;
        document.body.appendChild(ghostEl);
        this.highlightValidCells(loc);
      }
      if (dragging && ghostEl) {
        ghostEl.style.left = `${ev.clientX - grabOffsetX}px`;
        ghostEl.style.top = `${ev.clientY - grabOffsetY}px`;
      }
    };

    const onUp = (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      if (ghostEl) {
        ghostEl.remove();
        ghostEl = null;
      }
      tileEl.classList.remove('is-dragging-src');

      if (dragging) {
        const elBelow = document.elementFromPoint(ev.clientX, ev.clientY);
        const cell = elBelow ? elBelow.closest('.board-cell') : null;
        if (cell) {
          const dstIdx = Number(cell.dataset.boardIdx);
          if (this.executeAction(loc, dstIdx)) {
            return;
          }
        } else if (
          loc.zone === 'board' &&
          this.onDropToPiggyBank &&
          elBelow &&
          elBelow.closest('#battle-stage') &&
          !elBelow.closest('.merge-board')
        ) {
          const srcTile = this.getTileAt(loc);
          if (srcTile) {
            this.board[loc.index] = null;
            this.selected = null;
            this.emitBoardState();
            this.renderBoard();
            this.onActionSound?.('move');
            this.onDropToPiggyBank(srcTile, { clientX: ev.clientX, clientY: ev.clientY });
            return;
          }
        }
        this.selected = null;
        this.renderBoard();
        this.renderBag();
      } else {
        this.handleTileTap(loc);
      }
    };

    this.dragState = { onMove, onUp };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  cleanupDrag() {
    if (!this.dragState) return;
    window.removeEventListener('pointermove', this.dragState.onMove);
    window.removeEventListener('pointerup', this.dragState.onUp);
    window.removeEventListener('pointercancel', this.dragState.onUp);
    this.dragState = null;
  }

  highlightValidCells(src) {
    Array.from(this.boardEl.children).forEach((cell, idx) => {
      const action = this.canDropOrMerge(src, idx);
      cell.classList.toggle('is-drop-valid', action === 'place');
      cell.classList.toggle('is-merge-valid', action === 'merge');
    });
  }

  handleTileTap(loc) {
    const tappedTile = this.getTileAt(loc);
    if (loc.zone === 'board' && tappedTile?.kind === 'icon') {
      if (this.selected && (this.selected.zone !== loc.zone || this.selected.index !== loc.index)) {
        if (this.executeAction(this.selected, loc.index)) return;
      }
      if (this.inspectedIndex === loc.index) {
        this.inspectedIndex = null;
        this.onCloseBoardUnit?.();
        this.renderBoard();
        return;
      }
      this.selected = null;
      this.inspectedIndex = loc.index;
      this.renderBoard();
      this.onSelectBoardUnit?.(loc.index, tappedTile);
      return;
    }

    const now = Date.now();
    const isDoubleTap =
      this.lastTap &&
      this.lastTap.zone === loc.zone &&
      this.lastTap.index === loc.index &&
      now - this.lastTap.time < 320;

    if (isDoubleTap && loc.zone === 'board') {
      this.lastTap = null;
      this.useBoardTile(loc.index);
      return;
    }

    this.lastTap = { zone: loc.zone, index: loc.index, time: now };

    if (!this.selected) {
      this.selected = loc;
      this.renderBoard();
      this.renderBag();
      return;
    }

    if (this.selected.zone === loc.zone && this.selected.index === loc.index) {
      this.selected = null;
      this.renderBoard();
      this.renderBag();
      return;
    }

    if (loc.zone === 'board') {
      if (this.executeAction(this.selected, loc.index)) {
        return;
      }
    }

    this.selected = loc;
    this.renderBoard();
    this.renderBag();
  }
}
