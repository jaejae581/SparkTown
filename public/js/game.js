import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import {
  SHOP_ITEMS,
  getPixelIconUrl,
  getShopItemById,
  getApngLoopInfo,
  PIXEL_TIERS,
  MAX_PIXELS_PER_COLOR,
  getTotalPixelsFromCounts,
  getConverterUpgradeCost,
  getUnitProduce,
  getUnitUpgradeCost
} from './shop-items.js';
import { MergeBattleEngine, createPixelDigitSvg } from './merge-battle.js';
import { PixelBoxEngine } from './pixel-box.js';
import { NotebookCanvas } from './notebook.js';
import { AnswerPad } from './handwriting.js';
import {
  isSoundEnabled,
  setSoundEnabled,
  playCorrectSound,
  playWrongSound,
  playBuySound
} from './sound.js';
import { showToast, showConfirmModal } from './ui.js';

let session = null;
let currentProblem = null;
const PRODUCE_INTERVAL_MS = 10000;
let saveTimerId = null;
let produceRafId = null;
let dirty = false;
let onStudentLogoutCallback = null;
let mergeBattle = null;
let bgPixelBox = null;
let notebook = null;
let answerPad = null;
let wrongBlinkTimer = null;
let selectedShopItemId = SHOP_ITEMS[0].id;
let activePopoverIdx = null;
let popoverPinned = false;
let popoverHoverTimer = null;

function markDirty() {
  dirty = true;
}

async function flushSave() {
  if (!session || !dirty) return;
  dirty = false;
  try {
    await saveStudentGameState(session.teacherUid, session.student.id, session.student.gameState);
  } catch (_) {
    dirty = true;
  }
}

function decomposeTotalToCounts(total) {
  let rem = Math.max(0, Math.floor(Number(total) || 0));
  const counts = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let t = PIXEL_TIERS.length - 1; t >= 0; t--) {
    const val = PIXEL_TIERS[t].value;
    const take = Math.min(MAX_PIXELS_PER_COLOR, Math.floor(rem / val));
    counts[t] = take;
    rem -= take * val;
  }
  return counts;
}

function normalizeGameState(raw) {
  const base = createInitialGameState();
  if (!raw || typeof raw !== 'object') return base;
  const rawPx = Number.isFinite(Number(raw.pixels)) ? Number(raw.pixels) : 0;
  let pixelCounts = null;
  if (Array.isArray(raw.pixelCounts) && raw.pixelCounts.length === PIXEL_TIERS.length) {
    pixelCounts = raw.pixelCounts.map((c) => Math.min(MAX_PIXELS_PER_COLOR, Math.max(0, Math.floor(Number(c) || 0))));
  } else {
    pixelCounts = decomposeTotalToCounts(rawPx);
  }
  return {
    pixels: getTotalPixelsFromCounts(pixelCounts),
    pixelCounts,
    totalSolved: Number.isFinite(Number(raw.totalSolved)) ? Number(raw.totalSolved) : 0,
    streak: Number.isFinite(Number(raw.streak)) ? Number(raw.streak) : 0,
    ownedIcons: Array.isArray(raw.ownedIcons) ? raw.ownedIcons : [],
    townBoard: Array.isArray(raw.townBoard) ? raw.townBoard : [],
    _seeded5000: Boolean(raw._seeded5000)
  };
}

let lastCapToastAt = 0;

function getActiveCycloneInfo() {
  if (!mergeBattle) return null;
  let cycloneIdx = -1;
  let cycloneTile = null;
  mergeBattle.board.forEach((tile, idx) => {
    if (tile && tile.id === 'cyclone' && tile.enabled !== false) {
      if (!cycloneTile || (tile.lv || 1) > (cycloneTile.lv || 1)) {
        cycloneTile = tile;
        cycloneIdx = idx;
      }
    }
  });
  if (!cycloneTile) return null;
  let cyclonePos = null;
  const cellEl = document.querySelector(`.board-cell[data-board-idx="${cycloneIdx}"]`);
  if (cellEl) {
    const r = cellEl.getBoundingClientRect();
    cyclonePos = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  }
  return { tile: cycloneTile, idx: cycloneIdx, pos: cyclonePos };
}

function addTierPixels(amount, burstOriginPos = null) {
  if (!session || amount <= 0) return;
  const gs = session.student.gameState;
  const cyclone = getActiveCycloneInfo();

  if (cyclone) {
    const maxTier = Math.min(PIXEL_TIERS.length - 1, cyclone.tile.lv || 1);
    const prevCounts = [...gs.pixelCounts];
    gs.pixelCounts[0] = (gs.pixelCounts[0] || 0) + amount;

    for (let t = 0; t < maxTier; t++) {
      const carry = Math.floor(gs.pixelCounts[t] / 10);
      if (carry > 0) {
        const roomNext = Math.max(0, MAX_PIXELS_PER_COLOR - (gs.pixelCounts[t + 1] || 0));
        const actualCarry = Math.min(carry, roomNext);
        if (actualCarry > 0) {
          gs.pixelCounts[t] -= actualCarry * 10;
          gs.pixelCounts[t + 1] = (gs.pixelCounts[t + 1] || 0) + actualCarry;
        }
      }
    }
    for (let t = 0; t < PIXEL_TIERS.length; t++) {
      gs.pixelCounts[t] = Math.min(MAX_PIXELS_PER_COLOR, gs.pixelCounts[t] || 0);
    }

    const changed = gs.pixelCounts.some((c, i) => c !== prevCounts[i]);
    if (!changed) {
      const now = Date.now();
      if (now - lastCapToastAt > 4000) {
        lastCapToastAt = now;
        showToast('픽셀 보관함 상한 도달 (변환기 업그레이드 필요)', 'error');
      }
      return;
    }

    gs.pixels = getTotalPixelsFromCounts(gs.pixelCounts);
    if (bgPixelBox) {
      if (burstOriginPos) {
        bgPixelBox.spawnBurstPixelsFrom(burstOriginPos, Math.min(8, amount), 0);
      }
      bgPixelBox.syncToCounts(gs.pixelCounts, cyclone.pos, cyclone.pos);
    }
    renderTopStats();
    renderShopDetail();
    return;
  }

  const cur0 = gs.pixelCounts[0] || 0;
  const room = Math.max(0, MAX_PIXELS_PER_COLOR - cur0);
  const add0 = Math.min(room, amount);

  if (add0 <= 0) {
    const now = Date.now();
    if (now - lastCapToastAt > 4000) {
      lastCapToastAt = now;
      showToast('흰색 픽셀 100개 상한 (변환기 필요)', 'error');
    }
    return;
  }

  gs.pixelCounts[0] = cur0 + add0;
  gs.pixels = getTotalPixelsFromCounts(gs.pixelCounts);
  if (bgPixelBox) {
    if (burstOriginPos) {
      bgPixelBox.spawnBurstPixelsFrom(burstOriginPos, Math.min(8, add0), 0);
    } else {
      for (let i = 0; i < add0; i++) {
        bgPixelBox.spawnPixel(true, 0);
      }
    }
  }
  renderTopStats();
  renderShopDetail();
}

function spendTotalPixels(price, suckTargetPos = null) {
  if (!session || price <= 0) return false;
  const gs = session.student.gameState;
  if ((gs.pixels || 0) < price) return false;

  const nextTotal = gs.pixels - price;
  // 기존 자릿값을 최대한 보존하면서 차감(부족한 잔액은 가장 낮은 상위 색 1개를 분해)
  const counts = [...gs.pixelCounts];
  let rem = price;
  for (let t = 0; t < PIXEL_TIERS.length && rem > 0; t++) {
    const val = PIXEL_TIERS[t].value;
    if (counts[t] > 0) {
      const canUse = Math.min(counts[t], Math.floor(rem / val));
      if (canUse > 0) {
        counts[t] -= canUse;
        rem -= canUse * val;
      }
    }
  }
  if (rem > 0) {
    // 남은 금액보다 큰 가장 낮은 단계 1개를 깨서 총액 기준으로 재분배
    for (let t = 0; t < PIXEL_TIERS.length; t++) {
      if (counts[t] > 0 && PIXEL_TIERS[t].value >= rem) {
        counts[t] -= 1;
        let change = PIXEL_TIERS[t].value - rem;
        for (let k = t - 1; k >= 0 && change > 0; k--) {
          const kv = PIXEL_TIERS[k].value;
          const add = Math.min(MAX_PIXELS_PER_COLOR - counts[k], Math.floor(change / kv));
          counts[k] += add;
          change -= add * kv;
        }
        rem = 0;
        break;
      }
    }
  }
  if (rem > 0) {
    // 최후 폴백: 전체 합계 재분해
    gs.pixelCounts = decomposeTotalToCounts(nextTotal);
  } else {
    gs.pixelCounts = counts;
  }
  gs.pixels = getTotalPixelsFromCounts(gs.pixelCounts);

  if (bgPixelBox) {
    bgPixelBox.syncToCounts(gs.pixelCounts, suckTargetPos);
  }
  return true;
}

function runConverterCycle() {
  if (!session || !mergeBattle) return;
  let cycloneIdx = -1;
  let cycloneTile = null;
  mergeBattle.board.forEach((tile, idx) => {
    if (tile && tile.id === 'cyclone' && tile.enabled !== false) {
      if (!cycloneTile || (tile.lv || 1) > (cycloneTile.lv || 1)) {
        cycloneTile = tile;
        cycloneIdx = idx;
      }
    }
  });
  if (!cycloneTile) return;

  const gs = session.student.gameState;
  const maxTier = Math.min(PIXEL_TIERS.length - 1, cycloneTile.lv || 1);
  let converted = false;

  for (let t = 0; t < maxTier; t++) {
    while ((gs.pixelCounts[t] || 0) >= 10 && (gs.pixelCounts[t + 1] || 0) < MAX_PIXELS_PER_COLOR) {
      gs.pixelCounts[t] -= 10;
      gs.pixelCounts[t + 1] = (gs.pixelCounts[t + 1] || 0) + 1;
      converted = true;
    }
  }

  if (converted) {
    gs.pixels = getTotalPixelsFromCounts(gs.pixelCounts);
    let cyclonePos = null;
    const cellEl = document.querySelector(`.board-cell[data-board-idx="${cycloneIdx}"]`);
    if (cellEl) {
      const r = cellEl.getBoundingClientRect();
      cyclonePos = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    }
    if (bgPixelBox) {
      bgPixelBox.syncToCounts(gs.pixelCounts, cyclonePos, cyclonePos);
    }
    markDirty();
    renderTopStats();
    renderShopDetail();
  }
}

function renderTopStats() {
  const px = session.student.gameState.pixels || 0;
  document.getElementById('stat-pixels').textContent = px.toLocaleString('ko-KR');
  if (activePopoverIdx !== null && mergeBattle) {
    const tile = mergeBattle.board[activePopoverIdx];
    const pop = document.getElementById('board-unit-popover');
    if (tile && pop && !pop.classList.contains('hidden')) {
      const upgBtn = pop.querySelector('[data-unit-upgrade]');
      if (upgBtn) {
        const meta = getShopItemById(tile.id);
        const cost = getUnitUpgradeCost(meta, tile.lv || 1);
        upgBtn.disabled = cost === null || px < cost;
      }
    }
  }
}

function closeUnitPopover() {
  if (popoverHoverTimer) {
    clearTimeout(popoverHoverTimer);
    popoverHoverTimer = null;
  }
  activePopoverIdx = null;
  popoverPinned = false;
  if (mergeBattle) {
    mergeBattle.inspectedIndex = null;
  }
  const pop = document.getElementById('board-unit-popover');
  if (pop) {
    pop.classList.add('hidden');
    pop.innerHTML = '';
  }
}

function scheduleHoverClose() {
  if (popoverPinned) return;
  if (popoverHoverTimer) clearTimeout(popoverHoverTimer);
  popoverHoverTimer = setTimeout(() => {
    popoverHoverTimer = null;
    if (!popoverPinned) {
      closeUnitPopover();
    }
  }, 180);
}

function upgradeBoardUnit(boardIdx) {
  if (!session || !mergeBattle) return;
  const tile = mergeBattle.board[boardIdx];
  if (!tile || tile.kind !== 'icon') return;
  const meta = getShopItemById(tile.id);
  const curLv = tile.lv || 1;
  const cost = getUnitUpgradeCost(meta, curLv);
  if (cost === null) return;
  if ((session.student.gameState.pixels || 0) < cost) {
    showToast(`${cost.toLocaleString('ko-KR')} PX 필요`, 'error');
    return;
  }

  let cellPos = null;
  const cellEl = document.querySelector(`.board-cell[data-board-idx="${boardIdx}"]`);
  if (cellEl) {
    const r = cellEl.getBoundingClientRect();
    cellPos = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  }
  if (!spendTotalPixels(cost, cellPos)) return;

  tile.lv = curLv + 1;
  mergeBattle.emitBoardState();
  mergeBattle.renderBoard();
  playBuySound();
  if (tile.id === 'cyclone') {
    runConverterCycle();
  }
  markDirty();
  renderTopStats();
  renderShop();
  flushSave();
  openUnitPopover(boardIdx, tile);
}

function openUnitPopover(boardIdx, tile, pinned = true) {
  if (!session || !mergeBattle || !tile || tile.kind !== 'icon') {
    closeUnitPopover();
    return;
  }
  if (popoverHoverTimer) {
    clearTimeout(popoverHoverTimer);
    popoverHoverTimer = null;
  }
  if (popoverPinned && !pinned && activePopoverIdx !== boardIdx) {
    return;
  }
  if (pinned) {
    popoverPinned = true;
  }
  const pop = document.getElementById('board-unit-popover');
  const stage = document.getElementById('battle-stage');
  const cellEl = document.querySelector(`.board-cell[data-board-idx="${boardIdx}"]`);
  if (!pop || !stage || !cellEl) return;

  const meta = getShopItemById(tile.id);
  if (!meta) return;
  activePopoverIdx = boardIdx;

  const lv = tile.lv || 1;
  const isCyclone = tile.id === 'cyclone';
  const isOn = tile.enabled !== false;
  const upgCost = getUnitUpgradeCost(meta, lv);
  const px = session.student.gameState.pixels || 0;

  let roleText = '';
  let curText = '';
  let nextText = '';

  if (isCyclone) {
    const maxConvIdx = Math.min(PIXEL_TIERS.length - 1, lv);
    roleText = '하위 픽셀 10개를 상위 색 1개로 자동 압축';
    curText = `변환 범위: ${PIXEL_TIERS[0].name} → ${PIXEL_TIERS[maxConvIdx].name} (${isOn ? '작동 중' : '정지'})`;
    nextText = upgCost !== null
      ? `다음 Lv.${lv + 1}: ${PIXEL_TIERS[Math.min(PIXEL_TIERS.length - 1, lv + 1)].name} 단계 해금`
      : '최고 단계 도달';
  } else {
    const curProduce = getUnitProduce(meta, lv);
    const nextProduce = getUnitProduce(meta, lv + 1);
    roleText = '10초마다 마을에 픽셀을 생산';
    curText = `현재 생산: +${curProduce.toLocaleString('ko-KR')} PX / 10초`;
    nextText = upgCost !== null
      ? `다음 Lv.${lv + 1}: +${nextProduce.toLocaleString('ko-KR')} PX / 10초`
      : '최고 레벨 도달';
  }

  pop.innerHTML = `
    <div class="unit-pop-header">
      <img class="unit-pop-icon" src="${getPixelIconUrl(tile.id, tile.color)}" alt="${meta.name}" />
      <div class="unit-pop-title-wrap">
        <span class="unit-pop-name">${meta.name}</span>
        <span class="unit-pop-lv">Lv.${lv}</span>
      </div>
      <button type="button" class="unit-pop-close" aria-label="닫기">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
      </button>
    </div>
    <div class="unit-pop-body">
      <div class="unit-pop-role">${roleText}</div>
      <div class="unit-pop-stat">${curText}</div>
      <div class="unit-pop-next">${nextText}</div>
    </div>
    <div class="unit-pop-actions">
      ${isCyclone ? `<button type="button" class="${isOn ? 'btn-mint' : 'btn-secondary'}" data-unit-toggle>${isOn ? '상태 ON' : '상태 OFF'}</button>` : ''}
      <button type="button" class="btn-primary" data-unit-upgrade ${upgCost === null || px < upgCost ? 'disabled' : ''}>
        ${upgCost !== null ? `업그레이드 ${upgCost.toLocaleString('ko-KR')} PX` : '최고 레벨'}
      </button>
    </div>
  `;

  pop.querySelector('.unit-pop-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeUnitPopover();
    mergeBattle.selected = null;
    mergeBattle.renderBoard();
  });

  pop.querySelector('[data-unit-toggle]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    tile.enabled = !(tile.enabled !== false);
    mergeBattle.emitBoardState();
    mergeBattle.renderBoard();
    if (tile.enabled !== false) {
      runConverterCycle();
    }
    markDirty();
    flushSave();
    openUnitPopover(boardIdx, tile);
  });

  pop.querySelector('[data-unit-upgrade]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    upgradeBoardUnit(boardIdx);
  });

  pop.classList.remove('hidden');

  const stageRect = stage.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();
  const popW = pop.offsetWidth || 248;
  const popH = pop.offsetHeight || 160;

  let left = cellRect.left - stageRect.left - popW - 8;
  if (left < 8) {
    left = Math.min(stageRect.width - popW - 8, cellRect.right - stageRect.left + 8);
  }

  let top = cellRect.top - stageRect.top + 4;
  top = Math.max(8, Math.min(stageRect.height - popH - 8, top));

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function renderSettingsInfo() {
  if (!session) return;
  document.getElementById('setting-stu-name').textContent = session.student.name || '-';
  document.getElementById('setting-class-name').textContent = session.teacherName || session.classCode || '-';
  document.getElementById('setting-total-solved').textContent = (
    session.student.gameState.totalSolved || 0
  ).toLocaleString('ko-KR');
  document.getElementById('setting-sound-toggle').checked = isSoundEnabled();
}

const shopThumbCache = new Map();

function createShopVisualElement(item, large = false) {
  const url = getPixelIconUrl(item.id, item.color);
  if (large) {
    const img = document.createElement('img');
    img.className = 'shop-icon-img';
    img.style.width = '52px';
    img.style.height = '52px';
    img.src = url;
    img.alt = item.name;
    return img;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 68;
  canvas.height = 68;
  canvas.className = 'shop-icon-img';
  canvas.setAttribute('aria-label', item.name);
  const ctx = canvas.getContext('2d');

  let cachedImg = shopThumbCache.get(url);
  if (!cachedImg) {
    cachedImg = new Image();
    cachedImg.src = url;
    shopThumbCache.set(url, cachedImg);
  }

  const drawStatic = () => {
    if (!cachedImg.complete || cachedImg.naturalWidth <= 0) return;
    ctx.clearRect(0, 0, 68, 68);
    ctx.drawImage(cachedImg, 0, 0, 68, 68);
  };

  if (cachedImg.complete && cachedImg.naturalWidth > 0) {
    drawStatic();
  } else {
    cachedImg.addEventListener('load', drawStatic, { once: true });
  }
  return canvas;
}

function getSelectedShopItem() {
  return SHOP_ITEMS.find((it) => it.id === selectedShopItemId) || SHOP_ITEMS[0];
}

function renderShopDetail() {
  if (!session) return;
  const item = getSelectedShopItem();
  const px = session.student.gameState.pixels || 0;

  const previewStage = document.getElementById('shop-preview-stage');
  previewStage.className = 'shop-preview-stage';
  previewStage.innerHTML = '';
  previewStage.appendChild(createShopVisualElement(item, true));

  document.getElementById('shop-detail-name').textContent = item.name;
  document.getElementById('shop-detail-price').textContent = `${item.price} PX`;
  document.getElementById('shop-detail-desc').textContent = item.desc || '';

  const buyBtn = document.getElementById('btn-shop-buy');
  buyBtn.disabled = px < item.price;
}

function completeShopPurchase(item, boardIdx, targetClientPos = null) {
  if (!session || !mergeBattle) return false;
  const gs = session.student.gameState;
  if ((gs.pixels || 0) < item.price) return false;

  const ok = mergeBattle.placeShopItem(item, boardIdx);
  if (!ok) return false;

  let targetPos = targetClientPos;
  if (!targetPos) {
    const cellEl = document.querySelector(`.board-cell[data-board-idx="${boardIdx}"]`);
    if (cellEl) {
      const r = cellEl.getBoundingClientRect();
      targetPos = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    }
  }
  spendTotalPixels(item.price, targetPos);

  playBuySound();
  if (item.id === 'cyclone') {
    runConverterCycle();
  }
  markDirty();
  renderTopStats();
  renderShop();
  flushSave();
  return true;
}

function buyToPiggyBank(item, dropClientPos = null) {
  if (!session || !bgPixelBox) return false;
  const gs = session.student.gameState;
  if ((gs.pixels || 0) < item.price) return false;

  const spawnedBody = bgPixelBox.spawnPiggyItem(item, true, dropClientPos);
  spendTotalPixels(item.price, dropClientPos || null);
  bgPixelBox.emitItemsState();

  playBuySound();
  markDirty();
  renderTopStats();
  renderShop();
  flushSave();
  return true;
}

function attachShopDrag(cardEl, item) {
  cardEl.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let ghostEl = null;

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const canAfford = session && (session.student.gameState.pixels || 0) >= item.price;

      if (!dragging && Math.hypot(dx, dy) > 8 && canAfford && mergeBattle && !mergeBattle.isOver && !mergeBattle.isTurnLocked) {
        dragging = true;
        selectedShopItemId = item.id;
        renderShop();

        ghostEl = document.createElement('div');
        ghostEl.className = 'drag-ghost-tile';
        ghostEl.style.width = '54px';
        ghostEl.style.height = '54px';
        ghostEl.style.display = 'flex';
        ghostEl.style.alignItems = 'center';
        ghostEl.style.justifyContent = 'center';
        ghostEl.appendChild(createShopVisualElement(item, true));
        document.body.appendChild(ghostEl);
      }

      if (dragging && ghostEl) {
        ghostEl.style.left = `${ev.clientX - 27}px`;
        ghostEl.style.top = `${ev.clientY - 27}px`;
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

      if (dragging) {
        const elBelow = document.elementFromPoint(ev.clientX, ev.clientY);
        const cell = elBelow ? elBelow.closest('.board-cell') : null;
        if (cell) {
          const dstIdx = Number(cell.dataset.boardIdx);
          if (completeShopPurchase(item, dstIdx, { clientX: ev.clientX, clientY: ev.clientY })) {
            return;
          }
        } else if (elBelow && elBelow.closest('#battle-stage') && !elBelow.closest('.merge-board')) {
          if (buyToPiggyBank(item, { clientX: ev.clientX, clientY: ev.clientY })) {
            return;
          }
        }
      } else {
        selectedShopItemId = item.id;
        renderShop();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
}

function renderShop() {
  if (!session) return;
  const gs = session.student.gameState;
  const px = gs.pixels || 0;
  const grid = document.getElementById('shop-grid');
  grid.innerHTML = '';

  SHOP_ITEMS.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'shop-card';
    if (item.id === selectedShopItemId) card.classList.add('is-selected');
    if (px < item.price) card.classList.add('is-unaffordable');

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'shop-thumb-wrap';
    thumbWrap.appendChild(createShopVisualElement(item, false));

    const priceEl = document.createElement('div');
    priceEl.className = 'shop-item-price tabular-nums';
    priceEl.textContent = `${item.price} PX`;

    card.appendChild(thumbWrap);
    card.appendChild(priceEl);
    attachShopDrag(card, item);
    grid.appendChild(card);
  });

  renderShopDetail();
}

function updateInlineCheckState() {
  const val = document.getElementById('math-answer-input').value.trim();
  const isReady = /^\d+(\.\d+)?$/.test(val);
  document.getElementById('btn-submit-math-inline').disabled = !isReady;
}

function nextMathProblem() {
  currentProblem = generateMathProblem(session.mathSettings);
  document.getElementById('math-problem-text').textContent = `${currentProblem.a} ${currentProblem.symbol} ${currentProblem.b} =`;
  document.getElementById('math-answer-input').value = '';
  if (answerPad) answerPad.clear();
  if (notebook) notebook.clear();
  updateInlineCheckState();
}

function submitMathAnswer() {
  const input = document.getElementById('math-answer-input');
  const raw = input.value.trim();
  if (!raw || !currentProblem) return;

  const userNum = Number(raw);
  const gs = session.student.gameState;
  if (!Number.isFinite(userNum)) return;

  if (userNum === currentProblem.answer) {
    gs.totalSolved = (gs.totalSolved || 0) + 1;
    gs.streak = (gs.streak || 0) + 1;

    addTierPixels(1);
    if (mergeBattle) {
      mergeBattle.recordSolvedProblem();
    }

    playCorrectSound();
    markDirty();
    renderTopStats();
    renderShop();
    nextMathProblem();
  } else {
    gs.streak = 0;
    input.value = '';
    if (answerPad) answerPad.clear();
    updateInlineCheckState();
    playWrongSound();
    markDirty();

    const box = document.getElementById('nb-answer-box');
    box.classList.remove('is-wrong');
    void box.offsetWidth;
    box.classList.add('is-wrong');
    if (wrongBlinkTimer) clearTimeout(wrongBlinkTimer);
    wrongBlinkTimer = setTimeout(() => {
      box.classList.remove('is-wrong');
    }, 920);
  }
}

function switchRightTab(tabName) {
  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rightTab === tabName);
  });
  document.getElementById('panel-tab-math').classList.toggle('hidden', tabName !== 'math');
  document.getElementById('panel-tab-shop').classList.toggle('hidden', tabName !== 'shop');

  if (tabName === 'math') {
    if (notebook) notebook.resize();
    if (answerPad) answerPad.resize();
  } else {
    renderShop();
  }
}

export function startGameSession(sessionData, onLogout) {
  session = sessionData;
  session.student.gameState = normalizeGameState(session.student.gameState);
  onStudentLogoutCallback = onLogout;
  selectedShopItemId = SHOP_ITEMS[0].id;

  const bgCanvas = document.getElementById('bg-pixel-canvas');
  if (bgPixelBox) bgPixelBox.stop();
  if (bgCanvas) {
    bgPixelBox = new PixelBoxEngine(
      bgCanvas,
      (updatedItems) => {
        if (!session) return;
        session.student.gameState.ownedIcons = updatedItems;
        markDirty();
      },
      (itemData, dstIdx) => {
        if (!mergeBattle) return false;
        return mergeBattle.placeShopItem(itemData, dstIdx);
      }
    );
    const validIconIds = new Set(SHOP_ITEMS.map((s) => s.id));
    const prevOwned = session.student.gameState.ownedIcons || [];
    const initialEmojis = prevOwned.filter((it) => it && validIconIds.has(it.id));
    if (initialEmojis.length !== prevOwned.length) {
      session.student.gameState.ownedIcons = initialEmojis;
      markDirty();
    }
    if (session.student.name === '일번' && !session.student.gameState._seeded5000) {
      session.student.gameState.pixelCounts = [0, 0, 0, 5, 0, 0, 0, 0];
      session.student.gameState.pixels = 5000;
      session.student.gameState._seeded5000 = true;
      markDirty();
    }
    if (dirty) {
      flushSave();
    }
    bgPixelBox.start(
      session.student.gameState.pixelCounts,
      initialEmojis,
      `sparktown_px_layout_${session.student.id}`
    );
  }

  if (mergeBattle) mergeBattle.destroy();
  mergeBattle = new MergeBattleEngine({
    onDungeonClear: (reward) => {
      if (!session) return;
      addTierPixels(reward);
      playBuySound();
      markDirty();
      renderTopStats();
      renderShop();
      flushSave();
    },
    onActionSound: () => {
      playBuySound();
    },
    onDropToPiggyBank: (tileData, dropPos) => {
      if (bgPixelBox) {
        bgPixelBox.spawnPiggyItem(tileData, true, dropPos);
        bgPixelBox.emitItemsState();
        markDirty();
        flushSave();
      }
    },
    onBoardChange: (boardState) => {
      if (!session) return;
      session.student.gameState.townBoard = boardState;
      runConverterCycle();
      markDirty();
      flushSave();
    },
    onUpgradeConverter: (boardIdx, tile) => {
      upgradeBoardUnit(boardIdx);
    },
    onConverterToggle: (tile) => {
      if (tile && tile.enabled !== false) {
        runConverterCycle();
      }
    },
    onSelectBoardUnit: (boardIdx, tile) => {
      openUnitPopover(boardIdx, tile, true);
    },
    onCloseBoardUnit: () => {
      closeUnitPopover();
    },
    onHoverBoardUnit: (boardIdx, tile) => {
      if (bgPixelBox?.draggingItemBody) return;
      openUnitPopover(boardIdx, tile, false);
    },
    onLeaveBoardUnit: () => {
      scheduleHoverClose();
    }
  });
  mergeBattle.loadBoardState(session.student.gameState.townBoard || []);

  if (notebook) notebook.destroy();
  notebook = new NotebookCanvas(
    document.getElementById('notebook-stage'),
    document.getElementById('notebook-sheet'),
    document.getElementById('notebook-canvas')
  );

  if (answerPad) answerPad.destroy();
  answerPad = new AnswerPad(
    document.getElementById('answer-canvas'),
    (recognized) => {
      document.getElementById('math-answer-input').value = recognized;
      updateInlineCheckState();
    }
  );
  answerPad.setTool('pen');

  document.querySelectorAll('[data-nb-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.nbTool === 'pen');
  });

  renderTopStats();
  renderShop();
  switchRightTab('math');
  nextMathProblem();

  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = setInterval(() => {
    flushSave();
  }, 8000);

  if (produceRafId) cancelAnimationFrame(produceRafId);
  const stepProduction = () => {
    if (!session) return;
    if (mergeBattle && mergeBattle.mode === 'town') {
      const now = Date.now();
      let totalProduced = 0;

      mergeBattle.board.forEach((tile, idx) => {
        if (!tile || tile.kind !== 'icon') return;
        const meta = getShopItemById(tile.id);
        if (!meta || !meta.produce) return;

        if (!tile.lastProducedAt) tile.lastProducedAt = now;
        const elapsed = now - tile.lastProducedAt;
        const ratio = Math.min(1, elapsed / PRODUCE_INTERVAL_MS);

        const cellEl = document.querySelector(`.board-cell[data-board-idx="${idx}"]`);
        const fillEl = cellEl ? cellEl.querySelector('.tile-produce-fill') : null;
        if (fillEl) {
          fillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
        }

        if (elapsed >= PRODUCE_INTERVAL_MS) {
          tile.lastProducedAt = now;
          if (fillEl) fillEl.style.transform = 'scaleX(0)';
          const produced = getUnitProduce(meta, tile.lv || 1);
          totalProduced += produced;

          if (cellEl) {
            const tileEl = cellEl.querySelector('.num-tile');
            if (tileEl) {
              tileEl.classList.remove('is-producing-pop');
              void tileEl.offsetWidth;
              tileEl.classList.add('is-producing-pop');

              const staticEl = tileEl.querySelector('.board-icon-static');
              const animEl = tileEl.querySelector('.board-icon-anim');
              if (staticEl && animEl) {
                const iconUrl = getPixelIconUrl(tile.id, tile.color);
                getApngLoopInfo(iconUrl).then((info) => {
                  if (!animEl.isConnected) return;
                  if (tileEl._animResetTimer) clearTimeout(tileEl._animResetTimer);
                  if (tileEl._activeBlobUrl) {
                    URL.revokeObjectURL(tileEl._activeBlobUrl);
                    tileEl._activeBlobUrl = null;
                  }

                  const duration = info?.durationMs || 1200;
                  if (info?.blob) {
                    const blobUrl = URL.createObjectURL(info.blob);
                    tileEl._activeBlobUrl = blobUrl;
                    animEl.src = blobUrl;
                  }

                  staticEl.classList.add('hidden');
                  animEl.classList.remove('hidden');

                  tileEl._animResetTimer = setTimeout(() => {
                    animEl.classList.add('hidden');
                    staticEl.classList.remove('hidden');
                    tileEl.classList.remove('is-producing-pop');
                    if (tileEl._activeBlobUrl) {
                      URL.revokeObjectURL(tileEl._activeBlobUrl);
                      tileEl._activeBlobUrl = null;
                    }
                  }, duration);
                });
              }
            }

            const r = cellEl.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;

            const floatEl = document.createElement('div');
            floatEl.className = 'produce-float-text';
            floatEl.textContent = `+${produced}`;
            floatEl.style.left = `${cx}px`;
            floatEl.style.top = `${r.top + 8}px`;
            document.body.appendChild(floatEl);
            setTimeout(() => floatEl.remove(), 980);

            addTierPixels(produced, { clientX: cx, clientY: cy });
          } else {
            addTierPixels(produced);
          }
        }
      });

      if (totalProduced > 0) {
        markDirty();
        renderTopStats();
        renderShopDetail();
      }
    }
    produceRafId = requestAnimationFrame(stepProduction);
  };
  produceRafId = requestAnimationFrame(stepProduction);
}

export function stopGameSession() {
  closeUnitPopover();
  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = null;
  if (produceRafId) cancelAnimationFrame(produceRafId);
  produceRafId = null;
  if (bgPixelBox) {
    bgPixelBox.stop();
    bgPixelBox = null;
  }
  if (mergeBattle) {
    mergeBattle.destroy();
    mergeBattle = null;
  }
  if (notebook) {
    notebook.destroy();
    notebook = null;
  }
  if (answerPad) {
    answerPad.destroy();
    answerPad = null;
  }
  session = null;
}

export function initGameEvents() {
  const unitPop = document.getElementById('board-unit-popover');
  if (unitPop) {
    unitPop.addEventListener('mouseenter', () => {
      if (popoverHoverTimer) {
        clearTimeout(popoverHoverTimer);
        popoverHoverTimer = null;
      }
    });
    unitPop.addEventListener('mouseleave', () => {
      scheduleHoverClose();
    });
  }

  document.addEventListener('pointerdown', (e) => {
    if (activePopoverIdx === null) return;
    if (e.target.closest('#board-unit-popover') || e.target.closest('.board-cell .num-tile')) return;
    closeUnitPopover();
    if (mergeBattle) {
      mergeBattle.selected = null;
      mergeBattle.renderBoard();
    }
  });

  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchRightTab(btn.dataset.rightTab);
    });
  });

  document.getElementById('btn-shop-buy').addEventListener('click', () => {
    buyToPiggyBank(getSelectedShopItem());
  });

  document.querySelectorAll('[data-nb-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tool = btn.dataset.nbTool;
      document.querySelectorAll('[data-nb-tool]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (notebook) notebook.setTool(tool);
      if (answerPad) answerPad.setTool(tool);
    });
  });

  document.getElementById('btn-nb-clear').addEventListener('click', () => {
    if (notebook) notebook.clear();
    if (answerPad) answerPad.clear();
    document.getElementById('math-answer-input').value = '';
    updateInlineCheckState();
  });

  document.getElementById('answer-canvas').addEventListener('pointerdown', () => {
    document.getElementById('btn-submit-math-inline').disabled = true;
  });

  document.getElementById('btn-submit-math').addEventListener('click', submitMathAnswer);
  document.getElementById('btn-submit-math-inline').addEventListener('click', submitMathAnswer);
  const answerInputEl = document.getElementById('math-answer-input');
  answerInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitMathAnswer();
    }
  });
  answerInputEl.addEventListener('input', () => {
    if (answerPad) answerPad.renderText(answerInputEl.value);
    updateInlineCheckState();
  });

  const applyAnswerKey = (key) => {
    if (key === 'back') {
      answerInputEl.value = answerInputEl.value.slice(0, -1);
    } else if (key === '.') {
      if (!answerInputEl.value.includes('.')) {
        answerInputEl.value = (answerInputEl.value || '0') + '.';
      }
    } else {
      answerInputEl.value += key;
    }
    if (answerPad) answerPad.renderText(answerInputEl.value);
    updateInlineCheckState();
  };

  document.querySelectorAll('[data-nb-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyAnswerKey(btn.dataset.nbKey);
    });
  });

  window.addEventListener('keydown', (e) => {
    if (!session) return;
    if (!document.getElementById('view-game').classList.contains('active')) return;
    if (document.getElementById('panel-tab-math').classList.contains('hidden')) return;
    if (!document.getElementById('student-settings-modal').classList.contains('hidden')) return;
    if (!document.getElementById('modal-overlay').classList.contains('hidden')) return;
    if (document.activeElement === answerInputEl) return;

    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      applyAnswerKey(e.key);
    } else if (e.key === '.') {
      e.preventDefault();
      applyAnswerKey('.');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      applyAnswerKey('back');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitMathAnswer();
    }
  });

  const settingsModal = document.getElementById('student-settings-modal');
  document.getElementById('btn-open-settings').addEventListener('click', () => {
    renderSettingsInfo();
    settingsModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-settings').addEventListener('click', () => {
    settingsModal.classList.add('hidden');
  });
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      settingsModal.classList.add('hidden');
    }
  });

  document.getElementById('setting-sound-toggle').addEventListener('change', (e) => {
    setSoundEnabled(e.target.checked);
  });

  document.getElementById('btn-student-logout').addEventListener('click', async () => {
    const ok = await showConfirmModal({
      title: '■ 로그아웃',
      message: '로그아웃하시겠습니까?',
      confirmText: '로그아웃',
      danger: true
    });
    if (!ok) return;
    settingsModal.classList.add('hidden');
    await flushSave();
    stopGameSession();
    if (onStudentLogoutCallback) onStudentLogoutCallback();
  });
}
