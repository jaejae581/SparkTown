import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import { SHOP_ITEMS, getPixelIconUrl } from './shop-items.js';
import { PixelBoxEngine } from './pixel-box.js';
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
let pixelBox = null;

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
    ownedIcons: Array.isArray(raw.ownedIcons) ? raw.ownedIcons : []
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

function renderShop() {
  const gs = session.student.gameState;
  const px = gs.pixels || 0;
  const grid = document.getElementById('shop-grid');
  grid.innerHTML = '';

  SHOP_ITEMS.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'shop-card';

    const img = document.createElement('img');
    img.className = 'shop-icon-img';
    img.src = getPixelIconUrl(item.id, item.color);
    img.alt = item.name;

    const nameEl = document.createElement('div');
    nameEl.className = 'shop-item-name';
    nameEl.textContent = item.name;

    const buyBtn = document.createElement('button');
    buyBtn.type = 'button';
    buyBtn.className = 'btn-primary shop-buy-btn tabular-nums';
    buyBtn.textContent = `${item.price} PX`;
    buyBtn.disabled = px < item.price;

    buyBtn.addEventListener('click', () => {
      if (!session || gs.pixels < item.price) return;
      const newIcon = { id: item.id, color: item.color, angle: 0 };
      gs.pixels -= item.price;
      gs.ownedIcons.push(newIcon);

      if (pixelBox) {
        pixelBox.consumePixels(item.price);
        pixelBox.spawnIcon(newIcon, true);
      }

      playBuySound();
      markDirty();
      renderTopStats();
      renderShop();
      flushSave();
    });

    card.appendChild(img);
    card.appendChild(nameEl);
    card.appendChild(buyBtn);
    grid.appendChild(card);
  });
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
  const gs = session.student.gameState;
  if (!Number.isFinite(userNum)) return;

  if (userNum === currentProblem.answer) {
    gs.pixels = (gs.pixels || 0) + 1;
    gs.totalSolved = (gs.totalSolved || 0) + 1;
    gs.streak = (gs.streak || 0) + 1;

    if (pixelBox) {
      pixelBox.spawnPixel(true);
    }

    playCorrectSound();
    markDirty();
    renderTopStats();
    renderShop();
    nextMathProblem();
  } else {
    gs.streak = 0;
    input.value = '';
    input.focus();
    playWrongSound();
    markDirty();
    showToast('오답', 'error');
  }
}

function switchRightTab(tabName) {
  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rightTab === tabName);
  });
  document.getElementById('panel-tab-math').classList.toggle('hidden', tabName !== 'math');
  document.getElementById('panel-tab-shop').classList.toggle('hidden', tabName !== 'shop');

  if (tabName === 'math') {
    document.getElementById('math-answer-input').focus();
  } else {
    renderShop();
  }
}

export function startGameSession(sessionData, onLogout) {
  session = sessionData;
  session.student.gameState = normalizeGameState(session.student.gameState);
  onStudentLogoutCallback = onLogout;

  const canvas = document.getElementById('pixel-canvas');
  if (pixelBox) pixelBox.stop();
  pixelBox = new PixelBoxEngine(canvas, (updatedIcons) => {
    if (!session) return;
    session.student.gameState.ownedIcons = updatedIcons;
    markDirty();
  });
  pixelBox.start(
    session.student.gameState.pixels,
    session.student.gameState.ownedIcons
  );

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
  if (pixelBox) {
    pixelBox.stop();
    pixelBox = null;
  }
  session = null;
}

export function initGameEvents() {
  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchRightTab(btn.dataset.rightTab);
    });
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

  // 설정 모달 열기/닫기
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
