import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import {
  BUILDINGS,
  MAX_BUILDING_LEVEL,
  getBuildingSvg,
  getBossSvg,
  calcTownGps,
  getBuildCost,
  getExpandCost,
  canExpandTown
} from './town.js';
import { showToast, showConfirmModal } from './ui.js';

const BOSS_NAMES = ['슬라임 왕', '철갑 고블린', '바위 골렘', '어둠 기사', '스파크 드래곤'];

let session = null; // { teacherUid, classCode, teacherName, mathSettings, student }
let selectedTileIndex = null;
let currentProblem = null;
let idleTimerId = null;
let saveTimerId = null;
let dirty = false;
let onStudentLogoutCallback = null;

function setSaveStatus(text) {
  const el = document.getElementById('save-status-badge');
  if (el) el.textContent = text;
}

function markDirty() {
  dirty = true;
  setSaveStatus('저장 대기');
}

async function flushSave() {
  if (!session || !dirty) return;
  dirty = false;
  setSaveStatus('저장 중');
  try {
    await saveStudentGameState(session.teacherUid, session.student.id, session.student.gameState);
    setSaveStatus('동기화 완료');
  } catch (_) {
    dirty = true;
    setSaveStatus('저장 재시도');
  }
}

function getBossReward(level) {
  return 40 + level * 30;
}

function getBossMaxHp(level) {
  return Math.floor(100 * Math.pow(1.45, level - 1));
}

function renderTopStats() {
  const gs = session.student.gameState;
  const gps = calcTownGps(gs);
  document.getElementById('stat-gold').textContent = Math.floor(gs.gold || 0).toLocaleString('ko-KR');
  document.getElementById('stat-gps').textContent = `+${gps}/초`;
  document.getElementById('stat-solved').textContent = (gs.totalSolved || 0).toLocaleString('ko-KR');
  document.getElementById('streak-badge').textContent = `연속 ${gs.streak || 0}`;
}

function renderBoss() {
  const boss = session.student.gameState.boss || { level: 1, hp: 100, maxHp: 100 };
  const name = BOSS_NAMES[(boss.level - 1) % BOSS_NAMES.length];
  const pct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));

  document.getElementById('boss-level').textContent = boss.level;
  document.getElementById('boss-name').textContent = name;
  document.getElementById('boss-hp').textContent = Math.max(0, Math.floor(boss.hp));
  document.getElementById('boss-max-hp').textContent = boss.maxHp;
  document.getElementById('boss-hp-fill').style.width = `${pct}%`;
  document.getElementById('boss-reward').textContent = getBossReward(boss.level);
  document.getElementById('boss-sprite').innerHTML = getBossSvg(boss.level);
}

function renderTown() {
  const gs = session.student.gameState;
  const gridSize = gs.gridSize || 2;
  const tiles = gs.tiles || [];

  document.getElementById('town-size-badge').textContent = `${gridSize}×${gridSize}`;

  const gridEl = document.getElementById('town-grid');
  gridEl.className = `town-grid grid-${gridSize}`;
  gridEl.innerHTML = '';

  for (let i = 0; i < gridSize * gridSize; i++) {
    const lv = tiles[i] ?? null;
    const tileBtn = document.createElement('button');
    tileBtn.type = 'button';
    tileBtn.className = 'town-tile';

    if (lv === null) {
      tileBtn.classList.add('empty');
      tileBtn.innerHTML = `<span class="tile-empty-label">빈 칸</span>`;
    } else {
      tileBtn.classList.add('occupied');
      if (selectedTileIndex === i) tileBtn.classList.add('selected');
      const info = BUILDINGS[lv] || BUILDINGS[1];
      tileBtn.innerHTML = `
        ${getBuildingSvg(lv)}
        <span class="tile-lv-badge">${lv}단계 · ${info.name}</span>
        <span class="tile-gps-text tabular-nums">+${info.gps}/초</span>
      `;
    }

    tileBtn.addEventListener('click', () => onTileClick(i));
    gridEl.appendChild(tileBtn);
  }

  const buildCost = getBuildCost(gs);
  const hasEmpty = tiles.some((v) => v === null);
  const buyBtn = document.getElementById('btn-buy-building');
  document.getElementById('build-cost').textContent = buildCost;
  buyBtn.disabled = !hasEmpty || gs.gold < buildCost;

  const expandBtn = document.getElementById('btn-expand-town');
  const expandCost = getExpandCost(gridSize);
  if (expandCost === null) {
    expandBtn.textContent = '최대 확장 완료';
    expandBtn.disabled = true;
  } else {
    expandBtn.innerHTML = `영토 확장 (<span id="expand-cost" class="tabular-nums">${expandCost}</span>G)`;
    expandBtn.disabled = !canExpandTown(gs);
  }
}

function onTileClick(index) {
  const gs = session.student.gameState;
  const tiles = gs.tiles;
  const clickedLv = tiles[index];

  if (selectedTileIndex === null) {
    if (clickedLv !== null) {
      selectedTileIndex = index;
      renderTown();
    }
    return;
  }

  if (selectedTileIndex === index) {
    selectedTileIndex = null;
    renderTown();
    return;
  }

  const sourceLv = tiles[selectedTileIndex];
  if (clickedLv === sourceLv && sourceLv < MAX_BUILDING_LEVEL) {
    tiles[index] = sourceLv + 1;
    tiles[selectedTileIndex] = null;
    selectedTileIndex = null;
    markDirty();
    renderAll();
    showToast(`${tiles[index]}단계 ${BUILDINGS[tiles[index]].name} 완성`, 'success');
    return;
  }

  if (clickedLv === null) {
    tiles[index] = sourceLv;
    tiles[selectedTileIndex] = null;
    selectedTileIndex = null;
    markDirty();
    renderTown();
    return;
  }

  selectedTileIndex = index;
  renderTown();
}

function nextMathProblem() {
  currentProblem = generateMathProblem(session.mathSettings);
  document.getElementById('math-problem-text').textContent = currentProblem.expression;
  const input = document.getElementById('math-answer-input');
  input.value = '';
  input.focus();
}

function submitMathAnswer() {
  const input = document.getElementById('math-answer-input');
  const raw = input.value.trim();
  if (!raw || !currentProblem) return;

  const userNum = Number(raw);
  const feedback = document.getElementById('math-feedback');
  const gs = session.student.gameState;

  if (!Number.isFinite(userNum)) return;

  if (userNum === currentProblem.answer) {
    gs.totalSolved = (gs.totalSolved || 0) + 1;
    gs.streak = (gs.streak || 0) + 1;

    const gps = calcTownGps(gs);
    const goldGain = 5 + Math.min(15, gs.streak) + Math.floor(gps * 0.5);
    gs.gold = (gs.gold || 0) + goldGain;

    // 보스 공격
    const dmg = 15 + Math.min(20, gs.streak * 2) + Math.floor(gps * 0.3);
    gs.boss.hp -= dmg;
    let bossMsg = '';
    if (gs.boss.hp <= 0) {
      const reward = getBossReward(gs.boss.level);
      gs.gold += reward;
      gs.boss.level += 1;
      const nextHp = getBossMaxHp(gs.boss.level);
      gs.boss.maxHp = nextHp;
      gs.boss.hp = nextHp;
      bossMsg = ` · 보스 처치 +${reward}G`;
      showToast(`보스 처치 보상 +${reward}G`, 'success');
    }

    feedback.className = 'math-feedback correct';
    feedback.textContent = `정답 +${goldGain}G · 보스 피해 ${dmg}${bossMsg}`;
    markDirty();
    renderAll();
    nextMathProblem();
  } else {
    gs.streak = 0;
    feedback.className = 'math-feedback wrong';
    feedback.textContent = '오답 · 다시 계산';
    input.value = '';
    input.focus();
    markDirty();
    renderTopStats();
  }
}

function renderAll() {
  renderTopStats();
  renderBoss();
  renderTown();
}

export function startGameSession(sessionData, onLogout) {
  session = sessionData;
  if (!session.student.gameState) {
    session.student.gameState = createInitialGameState();
  }
  onStudentLogoutCallback = onLogout;
  selectedTileIndex = null;

  document.getElementById('game-student-name').textContent = session.student.name;
  document.getElementById('game-class-name').textContent = session.teacherName || session.classCode;

  renderAll();
  nextMathProblem();
  setSaveStatus('동기화 완료');

  if (idleTimerId) clearInterval(idleTimerId);
  idleTimerId = setInterval(() => {
    if (!session) return;
    const gs = session.student.gameState;
    const gps = calcTownGps(gs);
    if (gps > 0) {
      gs.gold = (gs.gold || 0) + gps;
      dirty = true;
      renderTopStats();
      renderTown();
    }
  }, 1000);

  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = setInterval(() => {
    flushSave();
  }, 8000);
}

export function stopGameSession() {
  if (idleTimerId) clearInterval(idleTimerId);
  if (saveTimerId) clearInterval(saveTimerId);
  idleTimerId = null;
  saveTimerId = null;
  session = null;
  selectedTileIndex = null;
}

export function initGameEvents() {
  document.getElementById('btn-buy-building').addEventListener('click', () => {
    if (!session) return;
    const gs = session.student.gameState;
    const cost = getBuildCost(gs);
    const emptyIdx = gs.tiles.findIndex((v) => v === null);
    if (emptyIdx === -1 || gs.gold < cost) return;

    gs.gold -= cost;
    gs.tiles[emptyIdx] = 1;
    markDirty();
    renderAll();
    flushSave();
  });

  document.getElementById('btn-expand-town').addEventListener('click', () => {
    if (!session) return;
    const gs = session.student.gameState;
    if (!canExpandTown(gs)) return;

    const oldSize = gs.gridSize || 2;
    const cost = getExpandCost(oldSize);
    const newSize = oldSize + 1;
    const newTiles = new Array(newSize * newSize).fill(null);

    for (let r = 0; r < oldSize; r++) {
      for (let c = 0; c < oldSize; c++) {
        newTiles[r * newSize + c] = gs.tiles[r * oldSize + c];
      }
    }

    gs.gold -= cost;
    gs.gridSize = newSize;
    gs.tiles = newTiles;
    selectedTileIndex = null;
    markDirty();
    renderAll();
    flushSave();
    showToast(`${newSize}×${newSize} 영토 확장 완료`, 'success');
  });

  document.getElementById('form-math-answer').addEventListener('submit', (e) => {
    e.preventDefault();
    submitMathAnswer();
  });

  document.querySelectorAll('.btn-key').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const input = document.getElementById('math-answer-input');
      if (key === 'back') {
        input.value = input.value.slice(0, -1);
      } else if (key === 'minus') {
        if (input.value.startsWith('-')) {
          input.value = input.value.slice(1);
        } else {
          input.value = '-' + input.value;
        }
      } else {
        input.value += key;
      }
      input.focus();
    });
  });

  document.getElementById('btn-student-logout').addEventListener('click', async () => {
    const ok = await showConfirmModal({
      title: '■ 로그아웃',
      message: '현재 진행도를 저장하고 로그아웃하시겠습니까?',
      confirmText: '로그아웃',
      danger: true
    });
    if (!ok) return;
    await flushSave();
    stopGameSession();
    if (onStudentLogoutCallback) onStudentLogoutCallback();
  });
}
