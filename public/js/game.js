import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import {
  SHOP_ITEMS,
  getShopItemById,
  createGeometricIconSvg
} from './shop-items.js';
import { InfiniteGridEngine } from './grid-canvas.js';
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
let dirty = false;
let onStudentLogoutCallback = null;
let gridEngine = null;
let notebook = null;
let answerPad = null;
let wrongBlinkTimer = null;
let selectedShopItemId = SHOP_ITEMS[0].id;
let activeInspectorInfo = null;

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
  if (!raw || typeof raw !== 'object') {
    return { ...base, pixels: 15, gridState: null };
  }
  const pixels = Number.isFinite(Number(raw.pixels)) ? Math.max(0, Math.floor(Number(raw.pixels))) : 0;
  const totalSolved = Number.isFinite(Number(raw.totalSolved)) ? Number(raw.totalSolved) : 0;
  const hasGrid = Boolean(raw.gridState && typeof raw.gridState === 'object');
  return {
    pixels: pixels === 0 && totalSolved === 0 && !hasGrid ? 15 : pixels,
    pixelCounts: Array.isArray(raw.pixelCounts) ? raw.pixelCounts : base.pixelCounts,
    totalSolved,
    streak: Number.isFinite(Number(raw.streak)) ? Number(raw.streak) : 0,
    ownedIcons: Array.isArray(raw.ownedIcons) ? raw.ownedIcons : [],
    townBoard: Array.isArray(raw.townBoard) ? raw.townBoard : [],
    gridState: hasGrid ? raw.gridState : null
  };
}

function gainPixels(amount) {
  if (!session || amount <= 0) return;
  const gs = session.student.gameState;
  gs.pixels = (gs.pixels || 0) + amount;
  markDirty();
  renderTopStats();
  renderShop();
}

function spendPixels(amount) {
  if (!session || amount <= 0) return false;
  const gs = session.student.gameState;
  if ((gs.pixels || 0) < amount) return false;
  gs.pixels -= amount;
  markDirty();
  renderTopStats();
  renderShop();
  return true;
}

function renderTopStats() {
  if (!session) return;
  const gs = session.student.gameState;
  const px = gs.pixels || 0;
  document.getElementById('stat-pixels').textContent = px.toLocaleString('ko-KR');
  document.getElementById('battle-solved-count').textContent = (gs.totalSolved || 0).toLocaleString('ko-KR');

  if (activeInspectorInfo) {
    const upgBtn = document.getElementById('btn-inspector-upgrade');
    if (upgBtn) {
      const cost = activeInspectorInfo.upgradeCost;
      upgBtn.disabled = cost === null || px < cost;
    }
  }
}

function updatePlacementBar(itemId) {
  const bar = document.getElementById('grid-placement-bar');
  const textEl = document.getElementById('grid-placement-text');
  if (!bar || !textEl) return;

  if (!itemId) {
    bar.classList.add('hidden');
    return;
  }
  const meta = getShopItemById(itemId);
  if (!meta) {
    bar.classList.add('hidden');
    return;
  }
  textEl.textContent = `배치 중: ${meta.name} (${meta.price} PX)`;
  bar.classList.remove('hidden');
}

function updateInspectorBar(info) {
  activeInspectorInfo = info;
  const bar = document.getElementById('grid-inspector-bar');
  if (!bar) return;

  if (!info) {
    bar.classList.add('hidden');
    return;
  }

  document.getElementById('inspector-name').textContent = info.meta?.name || '-';
  document.getElementById('inspector-lv').textContent = `Lv.${info.building.lv || 1}`;
  document.getElementById('inspector-stats').textContent = info.statSummary || '';

  const upgBtn = document.getElementById('btn-inspector-upgrade');
  if (info.upgradeCost === null) {
    upgBtn.textContent = '최대 레벨';
    upgBtn.disabled = true;
  } else {
    const px = session?.student?.gameState?.pixels || 0;
    upgBtn.textContent = `업그레이드 (${info.upgradeCost} PX)`;
    upgBtn.disabled = px < info.upgradeCost;
  }

  bar.classList.remove('hidden');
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
  previewStage.appendChild(createGeometricIconSvg(item.id, item.color, 54));

  document.getElementById('shop-detail-name').textContent = item.name;
  document.getElementById('shop-detail-price').textContent = `${item.price} PX`;
  document.getElementById('shop-detail-desc').textContent = item.desc || '';

  const buyBtn = document.getElementById('btn-shop-buy');
  buyBtn.textContent = '배치 선택';
  buyBtn.disabled = px < item.price;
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
    thumbWrap.appendChild(createGeometricIconSvg(item.id, item.color, 40));

    const priceEl = document.createElement('div');
    priceEl.className = 'shop-item-price tabular-nums';
    priceEl.textContent = `${item.price} PX`;

    card.appendChild(thumbWrap);
    card.appendChild(priceEl);
    card.addEventListener('click', () => {
      selectedShopItemId = item.id;
      renderShop();
      if (gridEngine && px >= item.price) {
        gridEngine.setPlacementItem(item.id);
      }
    });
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

    const reward = 2 + Math.min(4, Math.floor((gs.streak - 1) / 3));
    gainPixels(reward);
    if (gridEngine) {
      gridEngine.triggerMathSpark();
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

  const canvas = document.getElementById('infinitode-canvas');
  if (gridEngine) gridEngine.destroy();
  if (canvas) {
    gridEngine = new InfiniteGridEngine(canvas, {
      onGainPixels: (amount) => gainPixels(amount),
      onSpendPixels: (amount) => spendPixels(amount),
      onToast: (msg, type) => showToast(msg, type),
      onSound: (kind) => {
        if (kind === 'buy') playBuySound();
      },
      onPlacementChange: (itemId) => updatePlacementBar(itemId),
      onSelectBuilding: (info) => updateInspectorBar(info),
      onStateChange: (serialized) => {
        if (!session) return;
        session.student.gameState.gridState = serialized;
        markDirty();
        flushSave();
      },
      onWaveUpdate: ({ wave, active }) => {
        const waveLabel = document.getElementById('battle-wave-label');
        const waveBtn = document.getElementById('btn-start-wave');
        if (waveLabel) {
          waveLabel.textContent = `WAVE ${wave}`;
          waveLabel.classList.toggle('hidden', !active);
        }
        if (waveBtn) {
          waveBtn.disabled = active;
          waveBtn.textContent = active ? '전투 중' : '웨이브 호출';
        }
      },
      onOverclockTick: (sec) => {
        const pill = document.getElementById('overclock-pill');
        const val = document.getElementById('overclock-timer');
        if (!pill || !val) return;
        pill.classList.toggle('hidden', sec <= 0);
        if (sec > 0) val.textContent = `${sec}s`;
      }
    });
    if (session.student.gameState.gridState) {
      gridEngine.loadState(session.student.gameState.gridState);
    }
    gridEngine.start();
  }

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

  updatePlacementBar(null);
  updateInspectorBar(null);
  renderTopStats();
  renderShop();
  switchRightTab('math');
  nextMathProblem();

  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = setInterval(() => {
    flushSave();
  }, 8000);
}

export function stopGameSession() {
  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = null;
  if (gridEngine) {
    gridEngine.destroy();
    gridEngine = null;
  }
  if (notebook) {
    notebook.destroy();
    notebook = null;
  }
  if (answerPad) {
    answerPad.destroy();
    answerPad = null;
  }
  activeInspectorInfo = null;
  session = null;
}

export function initGameEvents() {
  document.getElementById('btn-grid-center')?.addEventListener('click', () => {
    gridEngine?.centerCamera();
  });

  document.getElementById('btn-start-wave')?.addEventListener('click', () => {
    gridEngine?.startWave();
  });

  document.getElementById('btn-cancel-placement')?.addEventListener('click', () => {
    gridEngine?.setPlacementItem(null);
  });

  document.getElementById('btn-inspector-upgrade')?.addEventListener('click', () => {
    gridEngine?.upgradeSelected();
  });

  document.getElementById('btn-inspector-demolish')?.addEventListener('click', () => {
    gridEngine?.demolishSelected();
  });

  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchRightTab(btn.dataset.rightTab);
    });
  });

  document.getElementById('btn-shop-buy').addEventListener('click', () => {
    const item = getSelectedShopItem();
    if (!item || !gridEngine) return;
    if ((session?.student?.gameState?.pixels || 0) < item.price) {
      showToast(`필요 자원: ${item.price} PX`, 'error');
      return;
    }
    gridEngine.setPlacementItem(item.id);
    showToast(`${item.name} 배치 모드`, 'info');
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
    if (e.key === 'Escape' && gridEngine?.placementItemId) {
      gridEngine.setPlacementItem(null);
      return;
    }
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
