import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import { SHOP_ITEMS, getPixelIconUrl, getShopItemById } from './shop-items.js';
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
let saveTimerId = null;
let produceTimerId = null;
let dirty = false;
let onStudentLogoutCallback = null;
let mergeBattle = null;
let bgPixelBox = null;
let notebook = null;
let answerPad = null;
let wrongBlinkTimer = null;
let selectedShopItemId = SHOP_ITEMS[0].id;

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

function normalizeGameState(raw) {
  const base = createInitialGameState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    pixels: Number.isFinite(Number(raw.pixels)) ? Number(raw.pixels) : 0,
    totalSolved: Number.isFinite(Number(raw.totalSolved)) ? Number(raw.totalSolved) : 0,
    streak: Number.isFinite(Number(raw.streak)) ? Number(raw.streak) : 0,
    ownedIcons: Array.isArray(raw.ownedIcons) ? raw.ownedIcons : [],
    _seeded5000: Boolean(raw._seeded5000)
  };
}

function renderTopStats() {
  const px = session.student.gameState.pixels || 0;
  document.getElementById('stat-pixels').textContent = px.toLocaleString('ko-KR');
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

  gs.pixels -= item.price;
  if (bgPixelBox) {
    let targetPos = targetClientPos;
    if (!targetPos) {
      const cellEl = document.querySelector(`.board-cell[data-board-idx="${boardIdx}"]`);
      if (cellEl) {
        const r = cellEl.getBoundingClientRect();
        targetPos = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      }
    }
    bgPixelBox.consumePixels(item.price, targetPos);
  }

  playBuySound();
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

  gs.pixels -= item.price;
  const spawnedBody = bgPixelBox.spawnPiggyItem(item, true, dropClientPos);
  if (dropClientPos) {
    bgPixelBox.consumePixels(item.price, dropClientPos, spawnedBody);
  } else {
    bgPixelBox.scheduleConsumeForBody(item.price, spawnedBody);
  }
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
    gs.pixels = (gs.pixels || 0) + 1;
    gs.totalSolved = (gs.totalSolved || 0) + 1;
    gs.streak = (gs.streak || 0) + 1;

    if (bgPixelBox) {
      bgPixelBox.spawnPixel(true);
    }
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
      session.student.gameState.pixels = 5000;
      session.student.gameState._seeded5000 = true;
      markDirty();
    }
    if (dirty) {
      flushSave();
    }
    bgPixelBox.start(
      session.student.gameState.pixels || 0,
      initialEmojis,
      `sparktown_px_layout_${session.student.id}`
    );
  }

  if (mergeBattle) mergeBattle.destroy();
  mergeBattle = new MergeBattleEngine({
    onDungeonClear: (reward) => {
      if (!session) return;
      session.student.gameState.pixels = (session.student.gameState.pixels || 0) + reward;
      if (bgPixelBox) {
        for (let i = 0; i < reward; i++) {
          bgPixelBox.spawnPixel(true);
        }
      }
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
      }
    }
  });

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

  if (produceTimerId) clearInterval(produceTimerId);
  produceTimerId = setInterval(() => {
    if (!session || !mergeBattle || mergeBattle.mode !== 'town') return;
    let totalProduced = 0;
    for (const tile of mergeBattle.board) {
      if (tile && tile.kind === 'icon') {
        const meta = getShopItemById(tile.id);
        if (meta && meta.produce) {
          totalProduced += meta.produce;
        }
      }
    }
    if (totalProduced > 0) {
      session.student.gameState.pixels = (session.student.gameState.pixels || 0) + totalProduced;
      if (bgPixelBox) {
        const visualDrops = Math.min(12, totalProduced);
        for (let i = 0; i < visualDrops; i++) {
          bgPixelBox.spawnPixel(true);
        }
      }
      markDirty();
      renderTopStats();
      renderShopDetail();
    }
  }, 5000);
}

export function stopGameSession() {
  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = null;
  if (produceTimerId) clearInterval(produceTimerId);
  produceTimerId = null;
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
