import {
  getOrInitTeacherProfile,
  listStudents,
  createStudent,
  updateStudentPin,
  deleteStudent,
  saveMathSettings,
  logoutTeacher
} from './firebase-service.js';
import { generateMathProblem } from './math-engine.js';
import { showToast, showConfirmModal, showPromptModal } from './ui.js';

let currentTeacher = null;
let onTeacherLogoutCallback = null;

function readMathSettingsFromForm() {
  const ops = [];
  document.querySelectorAll('#form-math-settings input[name="op"]:checked').forEach((cb) => {
    ops.push(cb.value);
  });
  return {
    operations: ops.length > 0 ? ops : ['add'],
    minNum: Number(document.getElementById('cfg-min-num').value) || 1,
    maxNum: Number(document.getElementById('cfg-max-num').value) || 20,
    mulMax: Number(document.getElementById('cfg-mul-max').value) || 9,
    allowNegative: document.getElementById('cfg-allow-negative').checked,
    divExactOnly: document.getElementById('cfg-div-exact').checked
  };
}

function applyMathSettingsToForm(settings) {
  const ops = new Set(settings.operations || ['add', 'sub']);
  document.querySelectorAll('#form-math-settings input[name="op"]').forEach((cb) => {
    cb.checked = ops.has(cb.value);
  });
  document.getElementById('cfg-min-num').value = settings.minNum ?? 1;
  document.getElementById('cfg-max-num').value = settings.maxNum ?? 20;
  document.getElementById('cfg-mul-max').value = settings.mulMax ?? 9;
  document.getElementById('cfg-allow-negative').checked = Boolean(settings.allowNegative);
  document.getElementById('cfg-div-exact').checked = settings.divExactOnly !== false;
  updatePreviewExpression();
}

function updatePreviewExpression() {
  const settings = readMathSettingsFromForm();
  const sample = generateMathProblem(settings);
  document.getElementById('cfg-preview-expr').textContent = sample.expression;
}

async function refreshRoster() {
  if (!currentTeacher) return;
  const students = await listStudents(currentTeacher.uid);
  const tbody = document.getElementById('roster-tbody');
  const emptyEl = document.getElementById('roster-empty');
  const countBadge = document.getElementById('stu-count-badge');

  countBadge.textContent = `${students.length}명`;
  tbody.innerHTML = '';

  if (students.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  students.forEach((stu) => {
    const gs = stu.gameState || {};
    const iconCount = Array.isArray(gs.ownedIcons) ? gs.ownedIcons.length : 0;
    const tr = document.createElement('tr');

    const nameTd = document.createElement('td');
    nameTd.textContent = stu.name;
    nameTd.style.fontWeight = '800';

    const pinTd = document.createElement('td');
    pinTd.className = 'tabular-nums';
    pinTd.textContent = stu.pin || '----';

    const pixelTd = document.createElement('td');
    pixelTd.className = 'tabular-nums';
    pixelTd.textContent = `${gs.pixels || 0} PX`;

    const iconTd = document.createElement('td');
    iconTd.className = 'tabular-nums';
    iconTd.textContent = `${iconCount}개`;

    const solvedTd = document.createElement('td');
    solvedTd.className = 'tabular-nums';
    solvedTd.textContent = `${gs.totalSolved || 0}`;

    const actionTd = document.createElement('td');
    const actionWrap = document.createElement('div');
    actionWrap.className = 'roster-actions';

    const btnPin = document.createElement('button');
    btnPin.type = 'button';
    btnPin.className = 'btn-mini btn-mini-sky';
    btnPin.textContent = 'PIN 변경';
    btnPin.addEventListener('click', async () => {
      const nextPin = await showPromptModal({
        title: '■ PIN 변경',
        label: `${stu.name} 학생의 새 비밀번호 4자리`,
        placeholder: '숫자 4자리',
        maxLength: 4,
        pattern: /^\d{4}$/
      });
      if (!nextPin) return;
      try {
        await updateStudentPin(currentTeacher.uid, stu.id, nextPin);
        showToast('비밀번호 변경 완료', 'success');
        await refreshRoster();
      } catch (err) {
        showToast(err.message || '변경 실패', 'error');
      }
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'btn-mini btn-mini-danger';
    btnDel.textContent = '삭제';
    btnDel.addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: '■ 학생 삭제',
        message: `${stu.name} 학생과 진행 기록을 삭제하시겠습니까?`,
        confirmText: '삭제',
        danger: true
      });
      if (!ok) return;
      try {
        await deleteStudent(currentTeacher.uid, stu.id);
        showToast('학생 삭제 완료', 'success');
        await refreshRoster();
      } catch (err) {
        showToast(err.message || '삭제 실패', 'error');
      }
    });

    actionWrap.appendChild(btnPin);
    actionWrap.appendChild(btnDel);
    actionTd.appendChild(actionWrap);

    tr.appendChild(nameTd);
    tr.appendChild(pinTd);
    tr.appendChild(pixelTd);
    tr.appendChild(iconTd);
    tr.appendChild(solvedTd);
    tr.appendChild(actionTd);
    tbody.appendChild(tr);
  });
}

export async function openTeacherDashboard(user, onLogout) {
  onTeacherLogoutCallback = onLogout;
  currentTeacher = await getOrInitTeacherProfile(user.uid, user.email);
  if (!currentTeacher) {
    showToast('교사 정보를 불러올 수 없습니다.', 'error');
    return;
  }

  document.getElementById('tch-header-name').textContent = currentTeacher.displayName || '학급 관리';
  document.getElementById('tch-class-code').textContent = currentTeacher.classCode || '------';

  // 이 기기에서 학생이 바로 학급 코드 없이도 입력할 수 있도록 마지막 학급 코드 기억
  if (currentTeacher.classCode) {
    localStorage.setItem('sparktown_last_class_code', currentTeacher.classCode);
  }

  applyMathSettingsToForm(currentTeacher.mathSettings);
  await refreshRoster();
}

export function initTeacherEvents() {
  document.getElementById('btn-copy-class-link').addEventListener('click', async () => {
    if (!currentTeacher?.classCode) return;
    const url = `${window.location.origin}${window.location.pathname}?class=${currentTeacher.classCode}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('학생 접속 링크 복사 완료', 'success');
    } catch (_) {
      showToast(`학급 코드: ${currentTeacher.classCode}`, 'info');
    }
  });

  document.getElementById('btn-teacher-logout').addEventListener('click', async () => {
    const ok = await showConfirmModal({
      title: '■ 로그아웃',
      message: '교사 계정에서 로그아웃하시겠습니까?',
      confirmText: '로그아웃',
      danger: true
    });
    if (!ok) return;
    await logoutTeacher();
    currentTeacher = null;
    if (onTeacherLogoutCallback) onTeacherLogoutCallback();
  });

  document.getElementById('form-add-student').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentTeacher) return;
    const nameInput = document.getElementById('new-stu-name');
    const pinInput = document.getElementById('new-stu-pin');
    try {
      await createStudent(currentTeacher.uid, nameInput.value, pinInput.value);
      nameInput.value = '';
      pinInput.value = '';
      nameInput.focus();
      showToast('학생 등록 완료', 'success');
      await refreshRoster();
    } catch (err) {
      showToast(err.message || '학생 등록 실패', 'error');
    }
  });

  const settingsForm = document.getElementById('form-math-settings');
  settingsForm.addEventListener('change', updatePreviewExpression);
  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentTeacher) return;
    const opsChecked = document.querySelectorAll('#form-math-settings input[name="op"]:checked').length;
    if (opsChecked === 0) {
      showToast('최소 1개 이상의 연산을 선택하세요.', 'error');
      return;
    }
    const nextSettings = readMathSettingsFromForm();
    try {
      await saveMathSettings(currentTeacher.uid, nextSettings);
      currentTeacher.mathSettings = nextSettings;
      showToast('출제 설정 저장 완료', 'success');
    } catch (err) {
      showToast(err.message || '설정 저장 실패', 'error');
    }
  });
}
