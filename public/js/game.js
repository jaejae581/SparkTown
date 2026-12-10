import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import { SHOP_ITEMS, getPixelIconUrl } from './shop-items.js';
import { PixelBoxEngine } from './pixel-box.js';
import { showToast, showConfirmModal } from './ui.js';

let session = null;
let currentProblem = null;
let saveTimerId = null;
let dirty = false;
let onStudentLogoutCallback = null;
let pixelBox = null;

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
  const gs = session.student.gameState;
  const px = gs.pixels || 0;
  const iconCount = (gs.ownedIcons || []).length;

  document.getElementById('stat-pixels').textContent = px.toLocaleString('ko-KR');
  document.getElementById('stat-icons').textContent = iconCount.toLocaleString('ko-KR');
  document.getElementById('stat-solved').textContent = (gs.totalSolved || 0).toLocaleString('ko-KR');
  document.getElementById('streak-badge').textContent = `연속 ${gs.streak || 0}`;
  document.getElementById('pixel-count-badge').textContent = `${px} PX`;
  document.getElementById('shop-pixel-balance').textContent = `보유 ${px} PX`;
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
      gs.pixels -= item.price;
      gs.ownedIcons.push({ id: item.id, color: item.color });

      if (pixelBox) {
        pixelBox.consumePixels(item.price);
        pixelBox.spawnIcon(item.id, item.color, true);
      }

      markDirty();
      renderTopStats();
      renderShop();
      flushSave();
      showToast(`${item.name} 구매 완료`, 'success');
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
  const feedback = document.getElementById('math-feedback');
  const gs = session.student.gameState;

  if (!Number.isFinite(userNum)) return;

  if (userNum === currentProblem.answer) {
    gs.pixels = (gs.pixels || 0) + 1;
    gs.totalSolved = (gs.totalSolved || 0) + 1;
    gs.streak = (gs.streak || 0) + 1;

    if (pixelBox) {
      pixelBox.spawnPixel(true);
    }

    feedback.className = 'math-feedback correct';
    feedback.textContent = '정답 · +1 PX';
    markDirty();
    renderTopStats();
    renderShop();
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

  document.getElementById('game-student-name').textContent = session.student.name;
  document.getElementById('game-class-name').textContent = session.teacherName || session.classCode;

  const canvas = document.getElementById('pixel-canvas');
  if (pixelBox) pixelBox.stop();
  pixelBox = new PixelBoxEngine(canvas);
  pixelBox.start(
    session.student.gameState.pixels,
    session.student.gameState.ownedIcons
  );

  renderTopStats();
  renderShop();
  switchRightTab('math');
  nextMathProblem();
  setSaveStatus('동기화 완료');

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
