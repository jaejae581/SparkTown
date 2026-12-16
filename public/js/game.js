import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import {
  SHOP_ITEMS,
  ARMY_UNITS,
  getShopItemById,
  getArmyUnitStats,
  getArmyUnitUpgradeCost,
  getMaxCostForLevel,
  getCostCapUpgradePrice,
  createGeometricIconSvg
} from './shop-items.js';
import { InfiniteGridEngine } from './grid-canvas.js';
import { ArmyBattleEngine, DUNGEON_WAVES } from './army-battle.js';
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
let armyEngine = null;
let leftMode = 'town'; // 'town' | 'dungeon'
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

function normalizeArmyState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const ul = src.unitLevels && typeof src.unitLevels === 'object' ? src.unitLevels : {};
  const unitLevels = {};
  ARMY_UNITS.forEach((u) => {
    unitLevels[u.id] = Math.max(1, Number(ul[u.id]) || 1);
  });
  return {
    maxCostLv: Math.max(1, Number(src.maxCostLv) || 1),
    maxWaveUnlocked: Math.max(1, Math.min(DUNGEON_WAVES.length, Number(src.maxWaveUnlocked) || 1)),
    unitLevels
  };
}

function normalizeGameState(raw) {
  const base = createInitialGameState();
  if (!raw || typeof raw !== 'object') {
    return { ...base, pixels: 15, gridState: null, armyState: normalizeArmyState(null) };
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
    gridState: hasGrid ? raw.gridState : null,
    armyState: normalizeArmyState(raw.armyState)
  };
}

function gainPixels(amount) {
  if (!session || amount <= 0) return;
  const gs = session.student.gameState;
  gs.pixels = (gs.pixels || 0) + amount;
  markDirty();
  renderTopStats();
  renderShop();
  renderBarracks();
}

function spendPixels(amount) {
  if (!session || amount <= 0) return false;
  const gs = session.student.gameState;
  if ((gs.pixels || 0) < amount) return false;
  gs.pixels -= amount;
  markDirty();
  renderTopStats();
  renderShop();
  renderBarracks();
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
        if (leftMode !== 'town') setLeftMode('town');
        gridEngine.setPlacementItem(item.id);
      }
    });
    grid.appendChild(card);
  });

  renderShopDetail();
}

function renderBarracks() {
  if (!session) return;
  const gs = session.student.gameState;
  const army = gs.armyState;
  const px = gs.pixels || 0;

  const maxCost = getMaxCostForLevel(army.maxCostLv);
  const capPrice = getCostCapUpgradePrice(army.maxCostLv);
  document.getElementById('barracks-cap-value').textContent = `${maxCost} 코스트`;

  const capBtn = document.getElementById('btn-upgrade-cost-cap');
  if (capPrice === null) {
    capBtn.textContent = '최대 상한';
    capBtn.disabled = true;
  } else {
    capBtn.textContent = `상한 +10 (${capPrice} PX)`;
    capBtn.disabled = px < capPrice;
  }

  const listEl = document.getElementById('barracks-unit-list');
  listEl.innerHTML = '';

  ARMY_UNITS.forEach((unit) => {
    const lv = army.unitLevels[unit.id] || 1;
    const stats = getArmyUnitStats(unit, lv);
    const upgPrice = getArmyUnitUpgradeCost(unit, lv);

    const card = document.createElement('div');
    card.className = 'barracks-unit-card';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'barracks-unit-icon';
    iconWrap.appendChild(createGeometricIconSvg(unit.id, unit.color, 32));

    const body = document.createElement('div');
    body.className = 'barracks-unit-body';

    const head = document.createElement('div');
    head.className = 'barracks-unit-head';
    head.innerHTML = `
      <strong class="barracks-unit-name">${unit.name}</strong>
      <span class="sys-badge tabular-nums">Lv.${lv}</span>
      <span class="sys-badge tabular-nums">${unit.cost} 코스트</span>
    `;

    const statLine = document.createElement('div');
    statLine.className = 'barracks-unit-stats tabular-nums';
    statLine.textContent = `체력 ${stats.hp} · 공격 ${stats.atk} · 사거리 ${stats.rangeTiles > 5 ? '원거리' : '근접'}`;

    const descLine = document.createElement('div');
    descLine.className = 'barracks-unit-desc';
    descLine.textContent = unit.desc;

    body.appendChild(head);
    body.appendChild(statLine);
    body.appendChild(descLine);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-primary btn-sm';
    if (upgPrice === null) {
      btn.textContent = '최대';
      btn.disabled = true;
    } else {
      btn.textContent = `강화 (${upgPrice} PX)`;
      btn.disabled = px < upgPrice;
    }
    btn.addEventListener('click', () => {
      if (upgPrice === null) return;
      if (!spendPixels(upgPrice)) {
        showToast(`필요 자원: ${upgPrice} PX`, 'error');
        return;
      }
      army.unitLevels[unit.id] = lv + 1;
      playBuySound();
      syncArmyConfig();
      renderBarracks();
      markDirty();
      flushSave();
    });

    card.appendChild(iconWrap);
    card.appendChild(body);
    card.appendChild(btn);
    listEl.appendChild(card);
  });
}

function syncArmyConfig() {
  if (!session || !armyEngine) return;
  const army = session.student.gameState.armyState;
  armyEngine.setConfig({
    maxCost: getMaxCostForLevel(army.maxCostLv),
    unitLevels: army.unitLevels
  });
}

function renderWaveTabs() {
  if (!session || !armyEngine) return;
  const wrap = document.getElementById('army-wave-tabs');
  if (!wrap) return;
  const maxUnlocked = session.student.gameState.armyState.maxWaveUnlocked || 1;
  wrap.innerHTML = '';

  DUNGEON_WAVES.forEach((w, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'army-wave-btn';
    if (idx === armyEngine.waveIndex) btn.classList.add('active');
    if (idx + 1 < maxUnlocked) btn.classList.add('is-cleared');
    btn.disabled = idx + 1 > maxUnlocked || armyEngine.phase === 'fight';
    btn.textContent = `W${w.id}`;
    btn.title = `${w.name} (+${w.reward} PX)`;
    btn.addEventListener('click', () => {
      document.getElementById('army-result-overlay').classList.add('hidden');
      armyEngine.setWaveIndex(idx);
      renderWaveTabs();
    });
    wrap.appendChild(btn);
  });
}

function setLeftMode(mode) {
  leftMode = mode;
  const isDungeon = mode === 'dungeon';

  document.getElementById('town-stage-wrap').classList.toggle('hidden', isDungeon);
  document.getElementById('army-stage-wrap').classList.toggle('hidden', !isDungeon);
  document.getElementById('btn-grid-center').classList.toggle('hidden', isDungeon);
  document.getElementById('btn-enter-dungeon').classList.toggle('hidden', isDungeon);
  document.getElementById('btn-exit-dungeon').classList.toggle('hidden', !isDungeon);
  document.getElementById('battle-wave-label').classList.toggle('hidden', !isDungeon);

  if (isDungeon) {
    document.getElementById('army-result-overlay').classList.add('hidden');
    syncArmyConfig();
    armyEngine?.resize();
    armyEngine?.resetToPrep(false);
    renderWaveTabs();
    const w = DUNGEON_WAVES[armyEngine?.waveIndex || 0];
    document.getElementById('battle-wave-label').textContent = `WAVE ${w.id}`;
  } else {
    gridEngine?.resize();
  }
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

    if (leftMode === 'dungeon' && armyEngine && armyEngine.phase === 'fight') {
      armyEngine.triggerMathReinforcement();
      showToast('긴급 지원군 3기 투입', 'success');
    } else if (gridEngine) {
      gridEngine.triggerMathSpark();
    }

    playCorrectSound();
    markDirty();
    renderTopStats();
    renderShop();
    renderBarracks();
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
  document.getElementById('panel-tab-barracks').classList.toggle('hidden', tabName !== 'barracks');

  if (tabName === 'math') {
    if (notebook) notebook.resize();
    if (answerPad) answerPad.resize();
  } else if (tabName === 'shop') {
    renderShop();
  } else {
    renderBarracks();
  }
}

export function startGameSession(sessionData, onLogout) {
  session = sessionData;
  session.student.gameState = normalizeGameState(session.student.gameState);
  onStudentLogoutCallback = onLogout;
  selectedShopItemId = SHOP_ITEMS[0].id;

  const townCanvas = document.getElementById('infinitode-canvas');
  if (gridEngine) gridEngine.destroy();
  if (townCanvas) {
    gridEngine = new InfiniteGridEngine(townCanvas, {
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

  const armyCanvas = document.getElementById('army-canvas');
  if (armyEngine) armyEngine.destroy();
  if (armyCanvas) {
    armyEngine = new ArmyBattleEngine(armyCanvas, {
      onToast: (msg, type) => showToast(msg, type),
      onCostChange: (used, max) => {
        document.getElementById('army-cost-text').textContent = `${used} / ${max}`;
      },
      onWaveChange: (idx, w) => {
        document.getElementById('battle-wave-label').textContent = `WAVE ${w.id}`;
      },
      onPhaseChange: (phase) => {
        const isPrep = phase === 'prep';
        document.getElementById('btn-army-clear').disabled = !isPrep;
        document.getElementById('btn-army-fight').disabled = !isPrep;
        renderWaveTabs();
      },
      onBattleEnd: ({ victory, waveIndex, waveName, reward }) => {
        const overlay = document.getElementById('army-result-overlay');
        const tag = document.getElementById('army-result-tag');
        const title = document.getElementById('army-result-title');
        const stats = document.getElementById('army-result-stats');
        const nextBtn = document.getElementById('btn-army-next');

        if (victory) {
          gainPixels(reward);
          playBuySound();
          const army = session.student.gameState.armyState;
          if (waveIndex + 2 > army.maxWaveUnlocked && waveIndex + 2 <= DUNGEON_WAVES.length) {
            army.maxWaveUnlocked = waveIndex + 2;
          }
          markDirty();
          flushSave();

          tag.textContent = '■ VICTORY';
          title.textContent = `WAVE ${waveIndex + 1} 승리`;
          stats.textContent = `${waveName} 돌파 · 보상 +${reward} PX`;
          nextBtn.classList.toggle('hidden', waveIndex + 1 >= DUNGEON_WAVES.length);
        } else {
          playWrongSound();
          tag.textContent = '■ DEFEAT';
          title.textContent = `WAVE ${waveIndex + 1} 패배`;
          stats.textContent = '진형 수정 또는 병영 강화 후 재도전';
          nextBtn.classList.add('hidden');
        }
        renderWaveTabs();
        overlay.classList.remove('hidden');
      }
    });
    syncArmyConfig();
    armyEngine.start();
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

  setLeftMode('town');
  updatePlacementBar(null);
  updateInspectorBar(null);
  renderTopStats();
  renderShop();
  renderBarracks();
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
  if (armyEngine) {
    armyEngine.destroy();
    armyEngine = null;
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

  document.getElementById('btn-enter-dungeon')?.addEventListener('click', () => {
    setLeftMode('dungeon');
  });

  document.getElementById('btn-exit-dungeon')?.addEventListener('click', () => {
    setLeftMode('town');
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

  document.querySelectorAll('[data-army-brush]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-army-brush]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      armyEngine?.setBrush(btn.dataset.armyBrush);
    });
  });

  document.getElementById('btn-army-clear')?.addEventListener('click', () => {
    armyEngine?.clearPlacements();
  });

  document.getElementById('btn-army-fight')?.addEventListener('click', () => {
    armyEngine?.startBattle();
  });

  document.getElementById('btn-army-retry')?.addEventListener('click', () => {
    document.getElementById('army-result-overlay').classList.add('hidden');
    armyEngine?.resetToPrep(false);
  });

  document.getElementById('btn-army-next')?.addEventListener('click', () => {
    document.getElementById('army-result-overlay').classList.add('hidden');
    if (armyEngine) {
      const nextIdx = Math.min(DUNGEON_WAVES.length - 1, armyEngine.waveIndex + 1);
      armyEngine.setWaveIndex(nextIdx);
      renderWaveTabs();
    }
  });

  document.getElementById('btn-upgrade-cost-cap')?.addEventListener('click', () => {
    if (!session) return;
    const army = session.student.gameState.armyState;
    const price = getCostCapUpgradePrice(army.maxCostLv);
    if (price === null) return;
    if (!spendPixels(price)) {
      showToast(`필요 자원: ${price} PX`, 'error');
      return;
    }
    army.maxCostLv += 1;
    playBuySound();
    syncArmyConfig();
    renderBarracks();
    markDirty();
    flushSave();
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
    if (leftMode !== 'town') setLeftMode('town');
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
