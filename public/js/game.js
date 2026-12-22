import { saveStudentGameState, createInitialGameState, changeStudentPassword } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import {
  ARMY_UNITS,
  getArmyUnitStats,
  getArmyUnitUpgradeCost,
  getMaxCostForLevel,
  getCostCapUpgradePrice,
  createGeometricIconSvg
} from './shop-items.js';
import { ShapezEngine, getBuildingIconUrl } from './shapez/shapez-engine.js';
import { ShapezTutorial } from './shapez/shapez-tutorial.js';
import { ShapezUnlockModal } from './shapez/shapez-unlock-modal.js';
import {
  DOCK_BUILDINGS,
  DIR_NAMES,
  DIR_ARROWS,
  UPGRADE_TRACKS,
  getBuildingDef,
  getHubGoal,
  getUpgradeMultiplier,
  getNextUpgradeCost
} from './shapez/shapez-data.js';
import { getShapePreviewUrl } from './shapez/shape-code.js';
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
let shapezEngine = null;
let shapezTutorial = null;
let shapezUnlockModal = null;
let armyEngine = null;
let leftMode = 'town'; // 'town' | 'dungeon'
let notebook = null;
let answerPad = null;
let wrongBlinkTimer = null;
let inspectedBuilding = null;
let pendingChunk = null;
let lastDockTapAt = 0;

function markDirty() {
  dirty = true;
}

async function flushSave() {
  if (!session || !dirty) return;
  if (shapezEngine) {
    session.student.gameState.shapezState = shapezEngine.exportState();
  }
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
    return { ...base, pixels: 0, shapezState: null, armyState: normalizeArmyState(null) };
  }
  const pixels = Number.isFinite(Number(raw.pixels)) ? Math.max(0, Math.floor(Number(raw.pixels))) : 0;
  const totalSolved = Number.isFinite(Number(raw.totalSolved)) ? Number(raw.totalSolved) : 0;
  return {
    pixels,
    totalSolved,
    streak: Number.isFinite(Number(raw.streak)) ? Number(raw.streak) : 0,
    shapezState: raw.shapezState && typeof raw.shapezState === 'object' ? raw.shapezState : null,
    armyState: normalizeArmyState(raw.armyState)
  };
}

function renderTopStats() {
  if (!session) return;
  const gs = session.student.gameState;
  const solvedEl = document.getElementById('battle-solved-count');
  if (solvedEl) solvedEl.textContent = (gs.totalSolved || 0).toLocaleString('ko-KR');

  if (shapezEngine) {
    const goal = getHubGoal(shapezEngine.hubLevel);
    const lvEl = document.getElementById('stat-hub-level');
    const imgEl = document.getElementById('hub-goal-img');
    const progEl = document.getElementById('hub-goal-progress');
    const chunkEl = document.getElementById('stat-chunk-count');
    const devLvInput = document.getElementById('dev-hub-level-input');

    if (lvEl) lvEl.textContent = `LV.${shapezEngine.hubLevel}`;
    if (devLvInput && document.activeElement !== devLvInput) {
      devLvInput.value = String(shapezEngine.hubLevel);
    }
    if (imgEl) imgEl.src = getShapePreviewUrl(goal.shape, 32);
    if (progEl) {
      progEl.textContent = goal.throughputOnly
        ? `${shapezEngine.hubProgress} / ${goal.count}/s`
        : `${shapezEngine.hubProgress} / ${goal.count}`;
    }
    if (chunkEl) chunkEl.textContent = String(shapezEngine.unlockedChunks.size);
  }
}

const selectedVariantBySlot = {};
let openVariantSlot = null;

function renderShapezVariantBar(dockEl, anchorBtn, slotDef) {
  let bar = document.getElementById('shapez-variant-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'shapez-variant-bar';
    bar.className = 'shapez-variant-bar hidden';
    dockEl.appendChild(bar);
  }
  const variants = Array.isArray(slotDef?.variants) ? slotDef.variants : [];
  if (!slotDef || openVariantSlot !== slotDef.id || variants.length <= 1) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }

  bar.innerHTML = '';
  variants.forEach((v) => {
    const vLocked = shapezEngine.hubLevel < v.unlockLevel;
    const vBtn = document.createElement('button');
    vBtn.type = 'button';
    vBtn.className = 'shapez-variant-btn';
    if (shapezEngine.activeTool === v.id) vBtn.classList.add('active');
    if (vLocked) vBtn.classList.add('is-locked');
    vBtn.disabled = vLocked;
    vBtn.title = vLocked ? `${v.name} (LV.${v.unlockLevel} 해금)` : v.name;
    vBtn.setAttribute('aria-label', v.name);

    if (vLocked) {
      vBtn.innerHTML =
        '<svg class="shapez-lock-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1zm2 0h6V7a3 3 0 0 0-6 0v3z" fill="currentColor"/></svg>';
    } else {
      const img = document.createElement('img');
      img.className = 'shapez-variant-icon';
      img.src = getBuildingIconUrl(v.id, 52, { actualShape: true });
      img.alt = v.name;
      img.draggable = false;
      vBtn.appendChild(img);
    }

    const pickVariant = () => {
      if (vLocked) return;
      selectedVariantBySlot[slotDef.id] = v.id;
      openVariantSlot = null;
      shapezEngine.setTool(v.id);
      renderShapezDock();
    };
    vBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      pickVariant();
    });
    vBtn.addEventListener('click', (e) => {
      if (e.detail === 0) pickVariant();
    });
    bar.appendChild(vBtn);
  });

  bar.classList.remove('hidden');
  if (anchorBtn) {
    const center = anchorBtn.offsetLeft + anchorBtn.offsetWidth / 2;
    bar.style.left = `${center}px`;
  }
}

function renderShapezDock() {
  const listEl = document.getElementById('shapez-tool-list');
  const dockEl = listEl?.closest('.shapez-dock');
  if (!listEl || !dockEl || !shapezEngine) return;

  document.querySelectorAll('[data-quick-tool]').forEach((btn) => {
    btn.classList.toggle('active', shapezEngine.activeTool === btn.dataset.quickTool);
  });

  listEl.innerHTML = '';
  let activeVariantAnchor = null;
  let activeVariantSlotDef = null;

  DOCK_BUILDINGS.forEach((b) => {
    const locked = shapezEngine.hubLevel < b.unlockLevel;
    if (b.lateUnlock && locked) return;

    const variants = Array.isArray(b.variants) ? b.variants : null;
    const savedId = selectedVariantBySlot[b.id];
    const savedVariant = variants?.find((v) => v.id === savedId && shapezEngine.hubLevel >= v.unlockLevel);
    const activeVariant = variants?.find((v) => v.id === shapezEngine.activeTool && shapezEngine.hubLevel >= v.unlockLevel);
    const displayDef = activeVariant || savedVariant || b;
    const displayId = displayDef.id;
    if (activeVariant) selectedVariantBySlot[b.id] = activeVariant.id;

    const isActive = shapezEngine.activeTool === displayId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shapez-tool-btn';
    btn.title = locked ? `${b.name} (LV.${b.unlockLevel} 해금)` : displayDef.name;
    btn.setAttribute('aria-label', displayDef.name);
      if (isActive) btn.classList.add('active');
      if (!locked && shapezTutorial?.shouldHighlightDockTool(displayId)) {
        btn.classList.add('is-tutorial-target');
        const arrow = document.createElement('span');
        arrow.className = 'tutorial-dock-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        btn.appendChild(arrow);
      }
      if (locked) btn.classList.add('is-locked');
    btn.disabled = locked;

    if (locked) {
      btn.innerHTML =
        '<svg class="shapez-lock-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1zm2 0h6V7a3 3 0 0 0-6 0v3z" fill="currentColor"/></svg>';
    } else {
      const iconImg = document.createElement('img');
      iconImg.className = 'shapez-tool-icon';
      iconImg.src = getBuildingIconUrl(displayId, 30);
      iconImg.alt = displayDef.name;
      iconImg.draggable = false;
      if (isActive && displayDef.rotatable && displayId !== 'belt') {
        iconImg.style.transform = `rotate(${shapezEngine.placeDir * 90}deg)`;
      }
      btn.appendChild(iconImg);

      if (displayId === 'belt') {
        const modeBadge = document.createElement('span');
        const isPlan = shapezEngine.beltMode === 'plan';
        modeBadge.className = `shapez-belt-mode-badge${isPlan ? ' is-plan' : ''}`;
        modeBadge.textContent = isPlan ? 'L자' : '자유';
        btn.appendChild(modeBadge);
      }

      // 변형이 선택된 경우 우하단에 원래 대표 아이콘 배지 표시
      if (displayId !== b.id) {
        const originBadge = document.createElement('img');
        originBadge.className = 'shapez-tool-origin-badge';
        originBadge.src = getBuildingIconUrl(b.id, 14);
        originBadge.alt = '';
        originBadge.draggable = false;
        btn.appendChild(originBadge);
      }
    }

    if (openVariantSlot === b.id) {
      activeVariantAnchor = btn;
      activeVariantSlotDef = b;
    }

    const selectBuilding = () => {
      if (locked) return;
      const now = performance.now();
      if (now - lastDockTapAt < 260) return;
      lastDockTapAt = now;

      const unlockedVariants = variants
        ? variants.filter((v) => shapezEngine.hubLevel >= v.unlockLevel)
        : [];
      const hasMultipleUnlocked = unlockedVariants.length > 1;

      if (shapezEngine.activeTool === displayId) {
        if (displayId === 'belt') {
          shapezEngine.toggleBeltMode();
        } else if (hasMultipleUnlocked) {
          openVariantSlot = openVariantSlot === b.id ? null : b.id;
        } else if (displayDef.rotatable) {
          shapezEngine.rotatePlaceDir();
        }
      } else {
        openVariantSlot = hasMultipleUnlocked ? b.id : null;
        shapezEngine.setTool(displayId);
      }
      renderShapezDock();
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      selectBuilding();
    });
    btn.addEventListener('click', (e) => {
      if (e.detail === 0) selectBuilding();
    });
    listEl.appendChild(btn);
  });

  renderShapezVariantBar(dockEl, activeVariantAnchor, activeVariantSlotDef);
}

function updateInspectorBar(info) {
  inspectedBuilding = info?.building || null;
  const pop = document.getElementById('grid-inspector-bar');
  const wrap = document.getElementById('town-stage-wrap');
  if (!pop || !wrap) return;

  if (!inspectedBuilding) {
    pop.classList.add('hidden');
    return;
  }

  const def = getBuildingDef(inspectedBuilding.type);
  document.getElementById('inspector-name').textContent = def ? def.name : inspectedBuilding.type;
  document.getElementById('inspector-dir').textContent = def?.rotatable
    ? `${DIR_NAMES[inspectedBuilding.dir] || '-'} (${DIR_ARROWS[inspectedBuilding.dir] || ''})`
    : '고정';
  const descEl = document.getElementById('inspector-desc');
  if (descEl) descEl.textContent = def?.desc || '';
  const rotBtn = document.getElementById('btn-inspector-rotate');
  if (rotBtn) rotBtn.classList.toggle('hidden', !def?.rotatable);
  pop.classList.remove('hidden');

  // 건물 바로 옆에 팝오버 배치 (zoom 보정)
  const z = parseFloat(document.documentElement.style.zoom);
  const zoom = Number.isFinite(z) && z > 0 ? z : 1;
  const wrapRect = wrap.getBoundingClientRect();
  const wrapW = wrapRect.width / zoom;
  const wrapH = wrapRect.height / zoom;
  const popW = pop.offsetWidth || 224;
  const popH = pop.offsetHeight || 120;

  const anchorX = typeof info.clientX === 'number' ? (info.clientX - wrapRect.left) / zoom : wrapW / 2;
  const anchorY = typeof info.clientY === 'number' ? (info.clientY - wrapRect.top) / zoom : wrapH / 2;

  let left = anchorX + 32;
  if (left + popW > wrapW - 64) {
    left = anchorX - popW - 32;
  }
  left = Math.max(12, Math.min(wrapW - popW - 64, left));
  const top = Math.max(104, Math.min(wrapH - popH - 12, anchorY - popH / 2));

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function positionFloatingBar(bar, clientX, clientY) {
  const wrap = document.getElementById('town-stage-wrap');
  if (!bar || !wrap) return;
  const z = parseFloat(document.documentElement.style.zoom);
  const zoom = Number.isFinite(z) && z > 0 ? z : 1;
  const wrapRect = wrap.getBoundingClientRect();
  const wrapW = wrapRect.width / zoom;
  const wrapH = wrapRect.height / zoom;
  const barW = bar.offsetWidth || 130;
  const barH = bar.offsetHeight || 40;

  const ax = typeof clientX === 'number' ? (clientX - wrapRect.left) / zoom : wrapW / 2;
  const ay = typeof clientY === 'number' ? (clientY - wrapRect.top) / zoom : wrapH / 2;

  const left = Math.max(12, Math.min(wrapW - barW - 64, ax + 12));
  const top = Math.max(104, Math.min(wrapH - barH - 12, ay + 12));
  bar.style.left = `${Math.round(left)}px`;
  bar.style.top = `${Math.round(top)}px`;
}

function updateSelectionMenu(info) {
  const bar = document.getElementById('selection-action-bar');
  if (!bar) return;
  if (!info || !info.count) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  positionFloatingBar(bar, info.clientX, info.clientY);
}

function updatePasteMenu(info) {
  const bar = document.getElementById('paste-action-bar');
  const stepBtn = document.getElementById('btn-paste-step');
  const rotBtn = document.getElementById('btn-paste-rotate');
  if (!bar || !stepBtn) return;

  if (!info) {
    bar.classList.add('hidden');
    return;
  }
  stepBtn.textContent = '붙여넣기';
  if (rotBtn) rotBtn.classList.remove('hidden');
  bar.classList.remove('hidden');
  positionFloatingBar(bar, info.clientX, info.clientY);
}

function updateHistoryButtons(canUndo, canRedo) {
  const uBtn = document.getElementById('btn-shapez-undo');
  const rBtn = document.getElementById('btn-shapez-redo');
  if (uBtn) uBtn.disabled = !canUndo;
  if (rBtn) rBtn.disabled = !canRedo;
}

function updateChunkUnlockBar(info) {
  pendingChunk = info || null;
  const bar = document.getElementById('chunk-unlock-bar');
  if (!bar) return;

  if (!info || !shapezEngine) {
    bar.classList.add('hidden');
    return;
  }

  const have = shapezEngine.delivered[info.cost.shape] || 0;
  document.getElementById('chunk-unlock-title').textContent = `구역 (${info.cx}, ${info.cy}) 확장`;
  document.getElementById('chunk-unlock-img').src = getShapePreviewUrl(info.cost.shape, 32);
  document.getElementById('chunk-unlock-cost').textContent = `${have} / ${info.cost.count}`;
  const unlockBtn = document.getElementById('btn-chunk-unlock');
  if (unlockBtn) unlockBtn.disabled = have < info.cost.count;
  bar.classList.remove('hidden');
}

function renderUpgradesPanel() {
  const listEl = document.getElementById('shapez-upgrade-list');
  const storageEl = document.getElementById('shapez-storage-grid');
  if (!listEl || !storageEl || !shapezEngine) return;

  listEl.innerHTML = '';
  UPGRADE_TRACKS.forEach((track) => {
    const lv = shapezEngine.upgrades[track.id] || 1;
    const mult = getUpgradeMultiplier(track.id, lv);
    const nextCost = getNextUpgradeCost(track.id, lv);

    const card = document.createElement('div');
    card.className = 'shapez-upgrade-card';

    const info = document.createElement('div');
    info.className = 'shapez-upgrade-info';
    const title = document.createElement('strong');
    title.className = 'shapez-upgrade-title';
    title.textContent = `${track.name} LV.${lv}`;
    const desc = document.createElement('span');
    desc.className = 'shapez-upgrade-desc';
    desc.textContent = `${track.unitLabel} ×${mult}`;
    info.append(title, desc);

    const action = document.createElement('div');
    action.className = 'shapez-upgrade-action';

    if (nextCost) {
      const have = shapezEngine.delivered[nextCost.shape] || 0;
      const canBuy = have >= nextCost.count;

      const costWrap = document.createElement('span');
      costWrap.className = 'shapez-upgrade-cost';
      const img = document.createElement('img');
      img.className = 'hub-goal-img';
      img.src = getShapePreviewUrl(nextCost.shape, 28);
      img.alt = nextCost.shape;
      const countText = document.createElement('span');
      countText.textContent = `${have}/${nextCost.count}`;
      costWrap.append(img, countText);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-primary btn-sm';
      btn.textContent = '강화';
      btn.disabled = !canBuy;
      btn.addEventListener('click', () => {
        if ((shapezEngine.delivered[nextCost.shape] || 0) < nextCost.count) return;
        shapezEngine.delivered[nextCost.shape] -= nextCost.count;
        shapezEngine.upgrades[track.id] = lv + 1;
        playBuySound();
        markDirty();
        flushSave();
        renderUpgradesPanel();
        showToast(`${track.name} LV.${lv + 1} 강화 완료`, 'success');
      });

      action.append(costWrap, btn);
    } else {
      const maxBadge = document.createElement('span');
      maxBadge.className = 'sys-badge';
      maxBadge.textContent = 'MAX';
      action.appendChild(maxBadge);
    }

    card.append(info, action);
    listEl.appendChild(card);
  });

  // 허브 도형 재고 목록
  storageEl.innerHTML = '';
  const entries = Object.entries(shapezEngine.delivered).filter(([, v]) => v > 0);
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'upgrades-sub';
    empty.textContent = '납품된 도형 없음';
    storageEl.appendChild(empty);
    return;
  }

  entries
    .sort((a, b) => b[1] - a[1])
    .forEach(([code, count]) => {
      const chip = document.createElement('div');
      chip.className = 'shapez-storage-chip';
      const img = document.createElement('img');
      img.className = 'hub-goal-img';
      img.src = getShapePreviewUrl(code, 32);
      img.alt = code;
      const val = document.createElement('span');
      val.className = 'shapez-storage-count';
      val.textContent = count.toLocaleString('ko-KR');
      chip.append(img, val);
      storageEl.appendChild(chip);
    });
}

function renderSettingsInfo() {
  if (!session) return;
  document.getElementById('setting-stu-name').textContent = session.student.name || '-';
  document.getElementById('setting-class-name').textContent = session.teacherName || session.classCode || '-';
  const codeEl = document.getElementById('setting-class-code');
  if (codeEl) codeEl.textContent = session.classCode || '-';
  document.getElementById('setting-sound-toggle').checked = isSoundEnabled();
}

function renderBarracks() {
  if (!session) return;
  const army = session.student.gameState.armyState;
  const maxCost = getMaxCostForLevel(army.maxCostLv);
  const capPrice = getCostCapUpgradePrice(army.maxCostLv);

  document.getElementById('barracks-cap-value').textContent = `${maxCost} 코스트`;
  const capBtn = document.getElementById('btn-upgrade-cost-cap');
  if (capPrice === null) {
    capBtn.textContent = '최대 상한';
    capBtn.disabled = true;
  } else {
    capBtn.textContent = `상한 +6 (${capPrice} 도형)`;
    capBtn.disabled = (shapezEngine?.delivered?.CuCuCuCu || 0) < capPrice;
  }

  const listEl = document.getElementById('barracks-unit-list');
  listEl.innerHTML = '';

  ARMY_UNITS.forEach((u) => {
    const lv = army.unitLevels[u.id] || 1;
    const stats = getArmyUnitStats(u.id, lv);
    const upgCost = getArmyUnitUpgradeCost(u.id, lv);
    const canAfford = upgCost !== null && (shapezEngine?.delivered?.CuCuCuCu || 0) >= upgCost;

    const card = document.createElement('div');
    card.className = 'barracks-unit-card';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'barracks-unit-icon';
    iconWrap.appendChild(createGeometricIconSvg(u.id, u.color, 34));

    const info = document.createElement('div');
    info.className = 'barracks-unit-info';

    const head = document.createElement('div');
    head.className = 'barracks-unit-head';
    const nameEl = document.createElement('strong');
    nameEl.className = 'barracks-unit-name';
    nameEl.textContent = `${u.name} Lv.${lv}`;
    const costTag = document.createElement('span');
    costTag.className = 'barracks-cost-tag tabular-nums';
    costTag.textContent = `코스트 ${u.cost}`;
    head.append(nameEl, costTag);

    const statsEl = document.createElement('div');
    statsEl.className = 'barracks-unit-stats tabular-nums';
    statsEl.textContent = `체력 ${stats.hp} · 공격 ${stats.atk} · 사거리 ${stats.range}`;

    info.append(head, statsEl);

    const upgBtn = document.createElement('button');
    upgBtn.type = 'button';
    upgBtn.className = 'btn-primary btn-sm barracks-upg-btn tabular-nums';
    if (upgCost === null) {
      upgBtn.textContent = 'MAX';
      upgBtn.disabled = true;
    } else {
      upgBtn.textContent = `강화 (${upgCost})`;
      upgBtn.disabled = !canAfford;
      upgBtn.addEventListener('click', () => {
        if (!shapezEngine || (shapezEngine.delivered.CuCuCuCu || 0) < upgCost) {
          showToast(`기본 원형 도형 ${upgCost}개 필요`, 'error');
          return;
        }
        shapezEngine.delivered.CuCuCuCu -= upgCost;
        army.unitLevels[u.id] = lv + 1;
        playBuySound();
        syncArmyConfig();
        renderBarracks();
        renderTopStats();
        markDirty();
        flushSave();
      });
    }

    card.append(iconWrap, info, upgBtn);
    listEl.appendChild(card);
  });
}

function syncArmyConfig() {
  if (!armyEngine || !session) return;
  const army = session.student.gameState.armyState;
  armyEngine.setConfig({
    maxCost: getMaxCostForLevel(army.maxCostLv),
    unitLevels: army.unitLevels
  });
}

function renderWaveTabs() {
  const wrap = document.getElementById('army-wave-tabs');
  if (!wrap || !session || !armyEngine) return;
  const unlocked = session.student.gameState.armyState.maxWaveUnlocked || 1;
  wrap.innerHTML = '';

  DUNGEON_WAVES.forEach((w, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'army-wave-btn tabular-nums';
    if (idx === armyEngine.waveIndex) btn.classList.add('active');
    const isLocked = idx + 1 > unlocked;
    if (isLocked) btn.classList.add('is-locked');
    btn.textContent = `W${w.id}`;
    btn.disabled = isLocked || armyEngine.phase !== 'prep';
    btn.addEventListener('click', () => {
      if (isLocked || armyEngine.phase !== 'prep') return;
      armyEngine.setWaveIndex(idx);
      renderWaveTabs();
    });
    wrap.appendChild(btn);
  });
}

function setLeftMode(mode) {
  leftMode = mode === 'dungeon' ? 'dungeon' : 'town';
  const isDungeon = leftMode === 'dungeon';

  document.getElementById('town-stage-wrap').classList.toggle('hidden', isDungeon);
  document.getElementById('army-stage-wrap').classList.toggle('hidden', !isDungeon);
  document.getElementById('btn-enter-dungeon').classList.toggle('hidden', isDungeon);
  document.getElementById('btn-exit-dungeon').classList.toggle('hidden', !isDungeon);

  if (isDungeon) {
    document.getElementById('army-result-overlay').classList.add('hidden');
    syncArmyConfig();
    renderWaveTabs();
    armyEngine?.resize();
    armyEngine?.resetToPrep(true);
  } else {
    shapezEngine?.resize();
  }
}

function updateInlineCheckState() {
  const val = document.getElementById('math-answer-input').value.trim();
  const btn = document.getElementById('btn-submit-math-inline');
  if (btn) btn.disabled = val.length === 0;
}

function nextMathProblem() {
  currentProblem = generateMathProblem(session.mathSettings);
  document.getElementById('math-problem-text').textContent = `${currentProblem.expression} =`;
  document.getElementById('math-answer-input').value = '';
  if (notebook) notebook.clear();
  if (answerPad) answerPad.clear();
  updateInlineCheckState();
}

// 수학 문제 정답 보상 훅 (추후 보상 방식 확정 시 이 함수만 확장)
function onMathProblemSolved() {
  if (leftMode === 'dungeon' && armyEngine && armyEngine.phase === 'fight') {
    armyEngine.triggerMathReinforcement();
    showToast('긴급 지원군 3기 투입', 'success');
  }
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

    onMathProblemSolved();
    playCorrectSound();
    markDirty();
    renderTopStats();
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
  document.getElementById('panel-tab-upgrades').classList.toggle('hidden', tabName !== 'upgrades');
  document.getElementById('panel-tab-barracks').classList.toggle('hidden', tabName !== 'barracks');

  if (tabName === 'math') {
    if (notebook) notebook.resize();
    if (answerPad) answerPad.resize();
  } else if (tabName === 'upgrades') {
    renderUpgradesPanel();
  } else {
    renderBarracks();
  }
}

export function startGameSession(sessionData, onLogout) {
  session = sessionData;
  session.student.gameState = normalizeGameState(session.student.gameState);
  onStudentLogoutCallback = onLogout;

  const shapezCanvas = document.getElementById('shapez-canvas');
  if (shapezEngine) shapezEngine.stop();
  if (shapezTutorial) shapezTutorial.stop();
  if (shapezCanvas) {
    if (!shapezTutorial) {
      shapezTutorial = new ShapezTutorial({
        onUpdateDock: () => renderShapezDock()
      });
    }
    if (!shapezUnlockModal) {
      shapezUnlockModal = new ShapezUnlockModal();
    }
    shapezEngine = new ShapezEngine(shapezCanvas, {
      onStateChange: () => {
        if (!session) return;
        session.student.gameState.shapezState = shapezEngine.exportState();
        markDirty();
        renderTopStats();
        shapezTutorial?.evaluate();
      },
      onDelivery: () => {
        renderTopStats();
        if (!document.getElementById('panel-tab-upgrades').classList.contains('hidden')) {
          renderUpgradesPanel();
        }
        if (pendingChunk) {
          updateChunkUnlockBar(pendingChunk);
        }
        markDirty();
        shapezTutorial?.evaluate();
      },
      onHubLevelUp: (newLevel, rewardText) => {
        playBuySound();
        renderShapezDock();
        renderTopStats();
        markDirty();
        flushSave();
        showToast(`허브 LV.${newLevel} 달성 · ${rewardText}`, 'success');
        shapezTutorial?.evaluate();
        shapezUnlockModal?.show(newLevel - 1, newLevel, rewardText);
      },
      onRotateDir: () => {
        renderShapezDock();
      },
      onInspectBuilding: (info) => {
        updateChunkUnlockBar(null);
        updateInspectorBar(info);
      },
      onSelectionMenu: (info) => {
        updateSelectionMenu(info);
      },
      onPasteMenu: (info) => {
        updatePasteMenu(info);
      },
      onHistoryChange: (canUndo, canRedo) => {
        updateHistoryButtons(canUndo, canRedo);
      },
      onSelectLockedChunk: (info) => {
        updateInspectorBar(null);
        updateChunkUnlockBar(info);
      }
    });
    shapezEngine.start(session.student.gameState.shapezState);
    shapezTutorial.start(shapezEngine);
  }

  const armyCanvas = document.getElementById('army-canvas');
  if (armyEngine) armyEngine.destroy();
  if (armyCanvas) {
    armyEngine = new ArmyBattleEngine(armyCanvas, {
      onToast: (msg, type) => showToast(msg, type),
      onCostChange: (used, max) => {
        document.getElementById('army-cost-text').textContent = `${used} / ${max}`;
      },
      onWaveChange: () => {},
      onPhaseChange: (phase) => {
        const isPrep = phase === 'prep';
        document.getElementById('btn-army-clear').disabled = !isPrep;
        document.getElementById('btn-army-fight').disabled = !isPrep;
        renderWaveTabs();
      },
      onBattleEnd: ({ victory, waveIndex, waveName }) => {
        const overlay = document.getElementById('army-result-overlay');
        const tag = document.getElementById('army-result-tag');
        const title = document.getElementById('army-result-title');
        const stats = document.getElementById('army-result-stats');
        const nextBtn = document.getElementById('btn-army-next');

        if (victory) {
          playBuySound();
          const army = session.student.gameState.armyState;
          if (waveIndex + 2 > army.maxWaveUnlocked && waveIndex + 2 <= DUNGEON_WAVES.length) {
            army.maxWaveUnlocked = waveIndex + 2;
          }
          markDirty();
          flushSave();

          tag.textContent = '■ VICTORY';
          title.textContent = `WAVE ${waveIndex + 1} 승리`;
          stats.textContent = `${waveName} 돌파`;
          nextBtn.classList.toggle('hidden', waveIndex + 1 >= DUNGEON_WAVES.length);
        } else {
          playWrongSound();
          tag.textContent = '■ DEFEAT';
          title.textContent = `WAVE ${waveIndex + 1} 패배`;
          stats.textContent = '진형 수정 후 재도전';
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
  updateInspectorBar(null);
  updateSelectionMenu(null);
  updatePasteMenu(null);
  updateHistoryButtons(false, false);
  updateChunkUnlockBar(null);
  renderShapezDock();
  renderTopStats();
  renderUpgradesPanel();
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
  if (shapezEngine) {
    shapezEngine.stop();
    shapezEngine = null;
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
  inspectedBuilding = null;
  pendingChunk = null;
  session = null;
}

export function initGameEvents() {
  document.getElementById('shapez-dock')?.addEventListener('contextmenu', (e) => e.preventDefault());
  document.getElementById('shapez-quick-bar')?.addEventListener('contextmenu', (e) => e.preventDefault());

  const setDevHubLevel = (targetLv) => {
    if (!shapezEngine || !session) return;
    const prevLv = shapezEngine.hubLevel;
    const parsed = Math.max(1, Math.floor(Number(targetLv) || 1));
    shapezEngine.hubLevel = parsed;
    shapezEngine.hubProgress = 0;
    renderShapezDock();
    renderTopStats();
    session.student.gameState.shapezState = shapezEngine.exportState();
    markDirty();
    flushSave();
    if (parsed > prevLv) {
      const completedGoal = getHubGoal(parsed - 1);
      shapezUnlockModal?.show(parsed - 1, parsed, completedGoal.rewardText);
    }
  };
  document.getElementById('btn-dev-prev-lv')?.addEventListener('click', () =>
    setDevHubLevel(shapezEngine ? shapezEngine.hubLevel - 1 : 1)
  );
  document.getElementById('btn-dev-next-lv')?.addEventListener('click', () =>
    setDevHubLevel(shapezEngine ? shapezEngine.hubLevel + 1 : 1)
  );
  const devLvInputEl = document.getElementById('dev-hub-level-input');
  if (devLvInputEl) {
    const commitDevInput = () => setDevHubLevel(devLvInputEl.value);
    devLvInputEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        commitDevInput();
        devLvInputEl.blur();
      }
    });
    devLvInputEl.addEventListener('change', commitDevInput);
  }

  document.querySelectorAll('[data-quick-tool]').forEach((btn) => {
    const selectQuick = () => {
      if (!shapezEngine) return;
      const now = performance.now();
      if (now - lastDockTapAt < 260) return;
      lastDockTapAt = now;
      shapezEngine.setTool(btn.dataset.quickTool);
      renderShapezDock();
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      selectQuick();
    });
    btn.addEventListener('click', (e) => {
      if (e.detail === 0) selectQuick();
    });
  });

  document.getElementById('btn-enter-dungeon')?.addEventListener('click', () => {
    setLeftMode('dungeon');
  });

  document.getElementById('btn-exit-dungeon')?.addEventListener('click', () => {
    setLeftMode('town');
  });

  document.getElementById('btn-inspector-rotate')?.addEventListener('click', () => {
    if (!shapezEngine || !inspectedBuilding) return;
    if (shapezEngine.rotateBuildingAt(inspectedBuilding.tx, inspectedBuilding.ty)) {
      const pos = shapezEngine.getBuildingClientPos(inspectedBuilding);
      updateInspectorBar({ building: inspectedBuilding, ...pos });
      markDirty();
    }
  });

  document.getElementById('btn-shapez-undo')?.addEventListener('click', () => {
    shapezEngine?.undo();
  });

  document.getElementById('btn-shapez-redo')?.addEventListener('click', () => {
    shapezEngine?.redo();
  });

  document.getElementById('btn-sel-copy')?.addEventListener('click', () => {
    if (shapezEngine?.copySelection()) {
      showToast('복사 완료 · 붙여넣을 위치를 클릭하세요', 'info');
    }
  });

  document.getElementById('btn-sel-delete')?.addEventListener('click', () => {
    shapezEngine?.deleteSelection();
  });

  document.getElementById('btn-paste-step')?.addEventListener('click', () => {
    if (!shapezEngine || !shapezEngine.pasteAnchor) return;
    shapezEngine.placeClipboardAt(shapezEngine.pasteAnchor.tx, shapezEngine.pasteAnchor.ty);
    shapezEngine.clearClipboard();
  });

  document.getElementById('btn-paste-rotate')?.addEventListener('click', () => {
    if (!shapezEngine || !shapezEngine.pastePreviewActive) return;
    shapezEngine.rotateClipboard();
  });

  document.getElementById('btn-inspector-demolish')?.addEventListener('click', () => {
    if (!shapezEngine || !inspectedBuilding) return;
    const before = shapezEngine.snapshotBuildings();
    shapezEngine.removeBuildingAt(inspectedBuilding.tx, inspectedBuilding.ty);
    shapezEngine.pushUndo(before);
    shapezEngine.selectedKeys.clear();
    shapezEngine.selectedTileKey = null;
    updateInspectorBar(null);
    markDirty();
  });

  document.getElementById('btn-chunk-unlock')?.addEventListener('click', () => {
    if (!shapezEngine || !pendingChunk) return;
    if (shapezEngine.unlockChunk(pendingChunk.cx, pendingChunk.cy)) {
      playBuySound();
      updateChunkUnlockBar(null);
      renderTopStats();
      markDirty();
      flushSave();
      showToast('새 구역 해금 완료', 'success');
    } else {
      showToast('필요 도형 부족', 'error');
    }
  });

  document.getElementById('btn-chunk-cancel')?.addEventListener('click', () => {
    updateChunkUnlockBar(null);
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
    if (!session || !shapezEngine) return;
    const army = session.student.gameState.armyState;
    const price = getCostCapUpgradePrice(army.maxCostLv);
    if (price === null) return;
    if ((shapezEngine.delivered.CuCuCuCu || 0) < price) {
      showToast(`기본 원형 도형 ${price}개 필요`, 'error');
      return;
    }
    shapezEngine.delivered.CuCuCuCu -= price;
    army.maxCostLv += 1;
    playBuySound();
    syncArmyConfig();
    renderBarracks();
    renderTopStats();
    markDirty();
    flushSave();
  });

  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchRightTab(btn.dataset.rightTab);
    });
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

  (function initNotebookPenHover() {
    const cursorEl = document.createElement('div');
    cursorEl.className = 'pen-hover-cursor hidden';
    document.body.appendChild(cursorEl);

    const hideCursor = () => cursorEl.classList.add('hidden');
    const bindCanvasHover = (canvasId, isAnswer) => {
      const el = document.getElementById(canvasId);
      if (!el) return;
      const updatePos = (e) => {
        if (e.pointerType !== 'pen') return;
        const tool = isAnswer ? answerPad?.tool : notebook?.tool;
        const z = parseFloat(document.documentElement.style.zoom);
        const zoom = Number.isFinite(z) && z > 0 ? z : 1;
        cursorEl.classList.remove('hidden', 'is-pen', 'is-eraser', 'is-answer');
        cursorEl.classList.add(tool === 'eraser' ? 'is-eraser' : 'is-pen');
        if (isAnswer) cursorEl.classList.add('is-answer');
        cursorEl.style.left = `${e.clientX / zoom}px`;
        cursorEl.style.top = `${e.clientY / zoom}px`;
      };
      el.addEventListener('pointerenter', updatePos);
      el.addEventListener('pointerover', updatePos);
      el.addEventListener('pointermove', updatePos);
      el.addEventListener('pointerleave', hideCursor);
      el.addEventListener('pointerout', hideCursor);
      el.addEventListener('pointercancel', hideCursor);
      el.addEventListener('mouseout', hideCursor);
    };
    bindCanvasHover('notebook-canvas', false);
    bindCanvasHover('answer-canvas', true);
  })();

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
    if (e.key === 'Escape' && shapezEngine) {
      shapezEngine.setTool('select');
      renderShapezDock();
      return;
    }
    if (!session) return;
    if (!document.getElementById('view-game').classList.contains('active')) return;
    if (document.getElementById('panel-tab-math').classList.contains('hidden')) return;
    if (!document.getElementById('student-settings-modal').classList.contains('hidden')) return;
    if (!document.getElementById('modal-overlay').classList.contains('hidden')) return;
    if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;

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

  document.getElementById('btn-replay-tutorial')?.addEventListener('click', () => {
    settingsModal.classList.add('hidden');
    if (leftMode !== 'town') {
      setLeftMode('town');
    }
    shapezTutorial?.replay(shapezEngine);
  });

  const pwModal = document.getElementById('student-pw-modal');
  const pwForm = document.getElementById('form-student-pw-change');
  const pwCurInput = document.getElementById('stu-pw-current');
  const pwNewInput = document.getElementById('stu-pw-new');
  const pwConfirmInput = document.getElementById('stu-pw-confirm');
  const pwFields = {
    current: { input: pwCurInput, err: document.getElementById('stu-pw-err-current') },
    next: { input: pwNewInput, err: document.getElementById('stu-pw-err-new') },
    confirm: { input: pwConfirmInput, err: document.getElementById('stu-pw-err-confirm') }
  };

  const clearPwErrors = () => {
    Object.values(pwFields).forEach(({ input, err }) => {
      input?.classList.remove('is-error');
      if (err) err.textContent = '';
    });
  };

  const setFieldError = (key, msg) => {
    clearPwErrors();
    const target = pwFields[key];
    if (!target) return;
    target.input?.classList.add('is-error');
    if (target.err) target.err.textContent = msg;
    target.input?.focus();
  };

  const closePwModal = () => {
    pwModal?.classList.add('hidden');
    clearPwErrors();
  };

  Object.values(pwFields).forEach(({ input, err }) => {
    input?.addEventListener('input', () => {
      input.classList.remove('is-error');
      if (err) err.textContent = '';
    });
  });

  document.getElementById('btn-open-pw-change')?.addEventListener('click', () => {
    if (!pwModal) return;
    pwCurInput.value = '';
    pwNewInput.value = '';
    pwConfirmInput.value = '';
    clearPwErrors();
    settingsModal.classList.add('hidden');
    pwModal.classList.remove('hidden');
    pwCurInput.focus();
  });

  document.getElementById('btn-close-pw-modal')?.addEventListener('click', closePwModal);
  document.getElementById('btn-cancel-pw-modal')?.addEventListener('click', closePwModal);

  pwForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!session) return;
    const cur = pwCurInput.value.trim();
    const next = pwNewInput.value.trim();
    const confirm = pwConfirmInput.value.trim();

    if (!cur) {
      setFieldError('current', '현재 비밀번호 미입력');
      return;
    }
    if (next.length < 4) {
      setFieldError('next', '4자 이상 필요');
      showToast('새 비밀번호 4자 이상 필요', 'error');
      return;
    }
    if (next === cur) {
      setFieldError('next', '현재 비밀번호와 동일');
      showToast('현재와 다른 비밀번호 필요', 'error');
      return;
    }
    if (next !== confirm) {
      setFieldError('confirm', '비밀번호 불일치');
      showToast('비밀번호 확인 불일치', 'error');
      return;
    }

    try {
      await changeStudentPassword(session.teacherUid, session.student.id, cur, next);
      closePwModal();
      showToast('비밀번호 변경 완료', 'success');
    } catch (err) {
      const msg = err?.message || '비밀번호 변경 실패';
      if (msg.includes('4자 이상')) {
        setFieldError('next', '4자 이상 필요');
      } else if (msg.includes('다른 비밀번호')) {
        setFieldError('next', '현재 비밀번호와 동일');
      } else {
        setFieldError('current', '비밀번호 불일치');
      }
      showToast(msg, 'error');
    }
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
