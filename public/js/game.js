import { saveStudentGameState, createInitialGameState } from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import { SHOP_ITEMS, getPixelIconUrl } from './shop-items.js';
import { MergeBattleEngine } from './merge-battle.js';
import { NotebookCanvas } from './notebook.js';
import { AnswerPad } from './handwriting.js';
import {
  isSoundEnabled,
  setSoundEnabled,
  playCorrectSound,
  playWrongSound,
  playBuySound
} from './sound.js';
import { showConfirmModal } from './ui.js';

let session = null;
let currentProblem = null;
let saveTimerId = null;
let dirty = false;
let onStudentLogoutCallback = null;
let mergeBattle = null;
let notebook = null;
let answerPad = null;
let wrongBlinkTimer = null;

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

    if (mergeBattle) {
      mergeBattle.addSolvedTile();
    }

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
    }, 580);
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

  if (mergeBattle) mergeBattle.destroy();
  mergeBattle = new MergeBattleEngine({
    onDungeonClear: (reward) => {
      if (!session) return;
      session.student.gameState.pixels = (session.student.gameState.pixels || 0) + reward;
      playBuySound();
      markDirty();
      renderTopStats();
      renderShop();
      flushSave();
    },
    onActionSound: () => {
      playBuySound();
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

  // 기본 도구 '쓰기' 활성화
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
}

export function stopGameSession() {
  if (saveTimerId) clearInterval(saveTimerId);
  saveTimerId = null;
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

  // 공책 도구 전환 (쓰기 / 지우개 / 이동)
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

  // 게임 화면에서 포커스 없이도 바로 숫자 타이핑/백스페이스/엔터 제출 가능
  window.addEventListener('keydown', (e) => {
    const viewGame = document.getElementById('view-game');
    if (!viewGame || !viewGame.classList.contains('active') || !session) return;
    if (document.activeElement === answerInputEl) return;
    if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
    if (!document.getElementById('student-settings-modal').classList.contains('hidden')) return;
    if (!document.getElementById('modal-overlay').classList.contains('hidden')) return;
    if (document.getElementById('panel-tab-math').classList.contains('hidden')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      answerInputEl.value += e.key;
      if (answerPad) answerPad.renderText(answerInputEl.value);
      updateInlineCheckState();
    } else if (e.key === '.') {
      e.preventDefault();
      if (!answerInputEl.value.includes('.')) {
        answerInputEl.value = (answerInputEl.value || '0') + '.';
        if (answerPad) answerPad.renderText(answerInputEl.value);
        updateInlineCheckState();
      }
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      answerInputEl.value = answerInputEl.value.slice(0, -1);
      if (answerPad) answerPad.renderText(answerInputEl.value);
      updateInlineCheckState();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitMathAnswer();
    }
  });

  // 하단 2행 숫자 키패드 (입력/지우기 시 노란 필기 칸에도 반영)
  document.querySelectorAll('[data-nb-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.nbKey;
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
