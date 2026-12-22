import {
  subscribeTeacherAuth,
  loginTeacher,
  registerTeacher,
  logoutTeacher,
  listStudents,
  loginStudent,
  fetchStudentSessionData
} from './firebase-service.js';
import { openTeacherDashboard, initTeacherEvents } from './teacher.js';
import { startGameSession, initGameEvents } from './game.js';
import { showView, showToast } from './ui.js';

const STUDENT_SESSION_KEY = 'sparktown_student_session_v1';
const LAST_CLASS_KEY = 'sparktown_last_class_code';
const DEV_TEACHER_EMAIL = 'sparktown@school.com';
const DEV_TEACHER_PW = '123456';

let isTeacherRegisterMode = false;
let isDevCheatPending = false;

function saveStudentSessionCookie(teacherUid, studentId, classCode) {
  localStorage.setItem(
    STUDENT_SESSION_KEY,
    JSON.stringify({ teacherUid, studentId, classCode })
  );
  if (classCode) {
    localStorage.setItem(LAST_CLASS_KEY, classCode);
  }
}

function clearStudentSessionCookie() {
  localStorage.removeItem(STUDENT_SESSION_KEY);
}

function getStudentSessionCookie() {
  try {
    const raw = localStorage.getItem(STUDENT_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function prefillClassCode() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('class');
  const fromStorage = localStorage.getItem(LAST_CLASS_KEY);
  const code = (fromUrl || fromStorage || '').trim().toUpperCase();
  if (code) {
    document.getElementById('stu-class-code').value = code;
  }
}

function setupLoginEvents() {
  const stuForm = document.getElementById('form-student-login');
  const tchForm = document.getElementById('form-teacher-login');
  const tchModal = document.getElementById('teacher-login-modal');
  const openTchBtn = document.getElementById('btn-open-teacher-login');
  const closeTchBtn = document.getElementById('btn-close-teacher-modal');

  openTchBtn.addEventListener('click', () => {
    tchModal.classList.remove('hidden');
    document.getElementById('tch-email').focus();
  });

  closeTchBtn.addEventListener('click', () => {
    tchModal.classList.add('hidden');
  });

  tchModal.addEventListener('click', (e) => {
    if (e.target === tchModal) {
      tchModal.classList.add('hidden');
    }
  });

  // 교사 로그인 / 회원가입 토글
  const modeToggleBtn = document.getElementById('btn-teacher-mode-toggle');
  const nameGroup = document.getElementById('tch-name-group');
  const submitBtn = document.getElementById('btn-teacher-submit');

  modeToggleBtn.addEventListener('click', () => {
    isTeacherRegisterMode = !isTeacherRegisterMode;
    nameGroup.classList.toggle('hidden', !isTeacherRegisterMode);
    submitBtn.textContent = isTeacherRegisterMode ? '교사 계정 등록' : '교사 로그인';
    modeToggleBtn.textContent = isTeacherRegisterMode ? '기존 교사 로그인' : '신규 교사 계정 생성';
  });

  // 학생 로그인 제출
  stuForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const classCode = document.getElementById('stu-class-code').value;
    const name = document.getElementById('stu-name').value;
    const pin = document.getElementById('stu-pin').value;

    try {
      const sessionData = await loginStudent(classCode, name, pin);
      saveStudentSessionCookie(
        sessionData.teacherUid,
        sessionData.student.id,
        sessionData.classCode
      );
      showView('view-game');
      startGameSession(sessionData, () => {
        clearStudentSessionCookie();
        prefillClassCode();
        showView('view-login');
      });
    } catch (err) {
      showToast(err.message || '로그인 실패', 'error');
    }
  });

  // 교사 로그인 / 등록 제출
  tchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('tch-email').value.trim();
    const password = document.getElementById('tch-password').value;
    const displayName = document.getElementById('tch-display-name').value.trim();

    try {
      const user = isTeacherRegisterMode
        ? await registerTeacher(email, password, displayName)
        : await loginTeacher(email, password);

      tchModal.classList.add('hidden');
      showView('view-teacher');
      await openTeacherDashboard(user, () => {
        prefillClassCode();
        showView('view-login');
      });
    } catch (err) {
      showToast(err.message || '교사 인증 실패', 'error');
    }
  });

  // 개발용 교사 즉시 로그인
  document.getElementById('btn-dev-teacher-login')?.addEventListener('click', async () => {
    if (isDevCheatPending) return;
    isDevCheatPending = true;
    try {
      const user = await loginTeacher(DEV_TEACHER_EMAIL, DEV_TEACHER_PW);
      showView('view-teacher');
      await openTeacherDashboard(user, () => {
        prefillClassCode();
        showView('view-login');
      });
    } catch (err) {
      showToast(err.message || '개발용 교사 로그인 실패', 'error');
    } finally {
      isDevCheatPending = false;
    }
  });

  // 개발용 학생(1~4번째) 즉시 로그인
  document.querySelectorAll('[data-dev-student-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (isDevCheatPending) return;
      const idx = Number(btn.dataset.devStudentIdx);
      isDevCheatPending = true;
      try {
        const user = await loginTeacher(DEV_TEACHER_EMAIL, DEV_TEACHER_PW);
        const students = await listStudents(user.uid);
        const target = students[idx];
        if (!target) {
          await logoutTeacher();
          showToast(`${idx + 1}번째 학생 없음`, 'error');
          return;
        }
        const sessionData = await fetchStudentSessionData(user.uid, target.id);
        await logoutTeacher();
        if (!sessionData) {
          showToast('학생 세션 로드 실패', 'error');
          return;
        }
        saveStudentSessionCookie(
          sessionData.teacherUid,
          sessionData.student.id,
          sessionData.classCode
        );
        showView('view-game');
        startGameSession(sessionData, () => {
          clearStudentSessionCookie();
          prefillClassCode();
          showView('view-login');
        });
      } catch (err) {
        try {
          await logoutTeacher();
        } catch (_) {}
        showToast(err.message || '개발용 학생 로그인 실패', 'error');
      } finally {
        isDevCheatPending = false;
      }
    });
  });
}

async function bootstrap() {
  prefillClassCode();
  setupLoginEvents();
  initTeacherEvents();
  initGameEvents();

  // 1. 저장된 학생 세션이 있으면 즉시 좌/우 분할 게임 화면으로 복귀
  const savedStudent = getStudentSessionCookie();
  if (savedStudent?.teacherUid && savedStudent?.studentId) {
    try {
      const sessionData = await fetchStudentSessionData(
        savedStudent.teacherUid,
        savedStudent.studentId
      );
      if (sessionData) {
        showView('view-game');
        startGameSession(sessionData, () => {
          clearStudentSessionCookie();
          prefillClassCode();
          showView('view-login');
        });
        return;
      }
      clearStudentSessionCookie();
    } catch (_) {
      clearStudentSessionCookie();
    }
  }

  // 2. 교사 로그인 세션 유지 확인
  subscribeTeacherAuth(async (user) => {
    if (isDevCheatPending || getStudentSessionCookie()) return;
    if (user) {
      showView('view-teacher');
      await openTeacherDashboard(user, () => {
        prefillClassCode();
        showView('view-login');
      });
    } else {
      showView('view-login');
    }
  });
}

bootstrap();
