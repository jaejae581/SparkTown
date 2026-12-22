import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export const DEFAULT_MATH_SETTINGS = {
  operations: ['add', 'sub'],
  minNum: 1,
  maxNum: 20,
  mulMax: 9,
  allowNegative: false,
  divExactOnly: true
};

export function createInitialGameState() {
  return {
    pixels: 0,
    pixelCounts: [0, 0, 0, 0, 0, 0, 0, 0],
    totalSolved: 0,
    streak: 0,
    ownedIcons: [],
    townBoard: []
  };
}

let app = null;
let auth = null;
let db = null;
const usingFirebase = isFirebaseConfigured();

const COL_TEACHERS = 'sparktown_teachers';
const COL_CLASS_CODES = 'sparktown_classCodes';

if (usingFirebase) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

// ====================================================
// 로컬 폴백 저장소 (Firebase 설정 전 UI/기능 테스트용)
// ====================================================
const LOCAL_DB_KEY = 'sparktown_local_db_v1';

function readLocalDb() {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return {
    currentTeacherUid: null,
    teachers: {},
    classCodes: {}
  };
}

function writeLocalDb(data) {
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(data));
}

function generateClassCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function isCloudMode() {
  return usingFirebase;
}

// ====================================================
// 교사 인증 (Firebase Auth / 로컬 폴백)
// ====================================================
export function subscribeTeacherAuth(callback) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.currentTeacherUid ? local.teachers[local.currentTeacherUid] : null;
    callback(teacher ? { uid: teacher.uid, email: teacher.email } : null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    callback(user ? { uid: user.uid, email: user.email } : null);
  });
}

function formatAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
    return new Error('Firebase 콘솔 Authentication에서 이메일/비밀번호 로그인을 활성화하세요.');
  }
  if (code === 'auth/email-already-in-use') {
    return new Error('이미 등록된 교사 이메일입니다.');
  }
  if (code === 'auth/invalid-email') {
    return new Error('올바른 이메일 형식이 아닙니다.');
  }
  if (code === 'auth/weak-password') {
    return new Error('비밀번호는 6자리 이상이어야 합니다.');
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return new Error('이메일 또는 비밀번호가 일치하지 않습니다.');
  }
  return err instanceof Error ? err : new Error('인증 처리 중 오류가 발생했습니다.');
}

export async function loginTeacher(email, password) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const found = Object.values(local.teachers).find((t) => t.email === email);
    if (!found) throw new Error('등록되지 않은 교사 계정입니다.');
    if (found.password !== password) throw new Error('비밀번호가 일치하지 않습니다.');
    local.currentTeacherUid = found.uid;
    writeLocalDb(local);
    return { uid: found.uid, email: found.email };
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return { uid: cred.user.uid, email: cred.user.email };
  } catch (err) {
    throw formatAuthError(err);
  }
}

export async function registerTeacher(email, password, displayName) {
  if (!usingFirebase) {
    const local = readLocalDb();
    if (Object.values(local.teachers).some((t) => t.email === email)) {
      throw new Error('이미 등록된 이메일입니다.');
    }
    const uid = 'local_teacher_' + Date.now();
    const classCode = generateClassCode();
    local.teachers[uid] = {
      uid,
      email,
      password,
      displayName: displayName || email.split('@')[0],
      classCode,
      mathSettings: { ...DEFAULT_MATH_SETTINGS },
      students: {}
    };
    local.classCodes[classCode] = uid;
    local.currentTeacherUid = uid;
    writeLocalDb(local);
    return { uid, email };
  }

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    const classCode = generateClassCode();
    const teacherData = {
      email,
      displayName: displayName || email.split('@')[0],
      classCode,
      mathSettings: { ...DEFAULT_MATH_SETTINGS },
      createdAt: serverTimestamp()
    };
    await setDoc(doc(db, COL_TEACHERS, uid), teacherData);
    await setDoc(doc(db, COL_CLASS_CODES, classCode), {
      teacherUid: uid,
      displayName: teacherData.displayName
    });
    return { uid, email };
  } catch (err) {
    throw formatAuthError(err);
  }
}

export async function logoutTeacher() {
  if (!usingFirebase) {
    const local = readLocalDb();
    local.currentTeacherUid = null;
    writeLocalDb(local);
    return;
  }
  await signOut(auth);
}

// ====================================================
// 교사 프로필 & 연산 출제 설정
// ====================================================
export async function getOrInitTeacherProfile(uid, email) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.teachers[uid];
    if (!teacher) return null;
    return {
      uid: teacher.uid,
      email: teacher.email,
      displayName: teacher.displayName,
      classCode: teacher.classCode,
      mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(teacher.mathSettings || {}) }
    };
  }

  const ref = doc(db, COL_TEACHERS, uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data();
    return {
      uid,
      email: data.email || email,
      displayName: data.displayName || (email ? email.split('@')[0] : '교사'),
      classCode: data.classCode,
      mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(data.mathSettings || {}) }
    };
  }

  // 최초 Google 로그인 등으로 문서가 없는 경우 자동 생성
  const classCode = generateClassCode();
  const initial = {
    email: email || '',
    displayName: email ? email.split('@')[0] : '교사',
    classCode,
    mathSettings: { ...DEFAULT_MATH_SETTINGS },
    createdAt: serverTimestamp()
  };
  await setDoc(ref, initial);
  await setDoc(doc(db, COL_CLASS_CODES, classCode), {
    teacherUid: uid,
    displayName: initial.displayName
  });
  return {
    uid,
    ...initial
  };
}

export async function saveMathSettings(teacherUid, mathSettings) {
  if (!usingFirebase) {
    const local = readLocalDb();
    if (local.teachers[teacherUid]) {
      local.teachers[teacherUid].mathSettings = { ...mathSettings };
      writeLocalDb(local);
    }
    return;
  }
  await updateDoc(doc(db, COL_TEACHERS, teacherUid), {
    mathSettings,
    updatedAt: serverTimestamp()
  });
}

// ====================================================
// 교사용 학생 명단 관리 (생성 / 수정 / 삭제 / 조회)
// ====================================================
export async function listStudents(teacherUid) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.teachers[teacherUid];
    if (!teacher) return [];
    return Object.values(teacher.students || {}).sort((a, b) =>
      a.name.localeCompare(b.name, 'ko')
    );
  }
  const snap = await getDocs(collection(db, COL_TEACHERS, teacherUid, 'students'));
  const list = [];
  snap.forEach((d) => {
    list.push({ id: d.id, ...d.data() });
  });
  return list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
}

export async function createStudent(teacherUid, name, pin) {
  const cleanName = name.trim();
  const cleanPin = pin.trim();
  if (!cleanName) throw new Error('학생 이름을 입력하세요.');
  if (!/^\d{4}$/.test(cleanPin)) throw new Error('비밀번호는 숫자 4자리여야 합니다.');

  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.teachers[teacherUid];
    if (!teacher) throw new Error('교사 정보를 찾을 수 없습니다.');
    const exists = Object.values(teacher.students || {}).some((s) => s.name === cleanName);
    if (exists) throw new Error('같은 이름의 학생이 이미 존재합니다.');
    const id = 'stu_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const student = {
      id,
      name: cleanName,
      pin: cleanPin,
      gameState: createInitialGameState(),
      createdAt: Date.now()
    };
    teacher.students[id] = student;
    writeLocalDb(local);
    return student;
  }

  const colRef = collection(db, COL_TEACHERS, teacherUid, 'students');
  const dupSnap = await getDocs(query(colRef, where('name', '==', cleanName)));
  if (!dupSnap.empty) {
    throw new Error('같은 이름의 학생이 이미 존재합니다.');
  }

  const newRef = doc(colRef);
  const studentData = {
    name: cleanName,
    pin: cleanPin,
    gameState: createInitialGameState(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(newRef, studentData);
  return { id: newRef.id, ...studentData };
}

export async function updateStudentPin(teacherUid, studentId, newPin) {
  const cleanPin = String(newPin || '').trim();
  if (cleanPin.length < 4) throw new Error('비밀번호는 4자 이상이어야 합니다.');
  if (!usingFirebase) {
    const local = readLocalDb();
    const stu = local.teachers[teacherUid]?.students?.[studentId];
    if (stu) {
      stu.pin = cleanPin;
      writeLocalDb(local);
    }
    return;
  }
  await updateDoc(doc(db, COL_TEACHERS, teacherUid, 'students', studentId), {
    pin: cleanPin,
    updatedAt: serverTimestamp()
  });
}

export async function changeStudentPassword(teacherUid, studentId, currentPin, newPin) {
  const cur = String(currentPin || '').trim();
  const next = String(newPin || '').trim();
  if (!cur) throw new Error('현재 비밀번호를 입력하세요.');

  let actualPin = '';
  if (!usingFirebase) {
    const local = readLocalDb();
    const stu = local.teachers[teacherUid]?.students?.[studentId];
    if (!stu) throw new Error('학생 정보를 찾을 수 없습니다.');
    actualPin = String(stu.pin || '');
  } else {
    const snap = await getDoc(doc(db, COL_TEACHERS, teacherUid, 'students', studentId));
    if (!snap.exists()) throw new Error('학생 정보를 찾을 수 없습니다.');
    actualPin = String(snap.data().pin || '');
  }

  if (cur !== actualPin) {
    throw new Error('현재 비밀번호가 일치하지 않습니다.');
  }
  if (next.length < 4) {
    throw new Error('새 비밀번호는 4자 이상이어야 합니다.');
  }
  if (next === cur) {
    throw new Error('현재와 다른 비밀번호를 입력하세요.');
  }

  await updateStudentPin(teacherUid, studentId, next);
}

export async function deleteStudent(teacherUid, studentId) {
  if (!usingFirebase) {
    const local = readLocalDb();
    if (local.teachers[teacherUid]?.students?.[studentId]) {
      delete local.teachers[teacherUid].students[studentId];
      writeLocalDb(local);
    }
    return;
  }
  await deleteDoc(doc(db, COL_TEACHERS, teacherUid, 'students', studentId));
}

// ====================================================
// 학생 로그인 & 진행도 동기화
// ====================================================
export async function resolveClassCode(classCode) {
  const code = classCode.trim().toUpperCase();
  if (!code) throw new Error('학급 코드를 입력하세요.');

  if (!usingFirebase) {
    const local = readLocalDb();
    const teacherUid = local.classCodes[code];
    if (!teacherUid || !local.teachers[teacherUid]) {
      throw new Error('존재하지 않는 학급 코드입니다.');
    }
    return {
      teacherUid,
      classCode: code,
      displayName: local.teachers[teacherUid].displayName
    };
  }

  const snap = await getDoc(doc(db, COL_CLASS_CODES, code));
  if (!snap.exists()) {
    throw new Error('존재하지 않는 학급 코드입니다.');
  }
  const data = snap.data();
  return {
    teacherUid: data.teacherUid,
    classCode: code,
    displayName: data.displayName || '학급'
  };
}

export async function loginStudent(classCode, name, pin) {
  const cleanName = name.trim();
  const cleanPin = pin.trim();
  if (!cleanName) throw new Error('이름을 입력하세요.');
  if (cleanPin.length < 4) throw new Error('비밀번호 4자 이상을 입력하세요.');

  const classInfo = await resolveClassCode(classCode);
  const teacherUid = classInfo.teacherUid;

  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.teachers[teacherUid];
    const student = Object.values(teacher.students || {}).find((s) => s.name === cleanName);
    if (!student) throw new Error('명단에 없는 학생 이름입니다.');
    if (student.pin !== cleanPin) throw new Error('비밀번호가 일치하지 않습니다.');
    return {
      teacherUid,
      classCode: classInfo.classCode,
      teacherName: classInfo.displayName,
      mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(teacher.mathSettings || {}) },
      student: JSON.parse(JSON.stringify(student))
    };
  }

  const colRef = collection(db, COL_TEACHERS, teacherUid, 'students');
  const snap = await getDocs(query(colRef, where('name', '==', cleanName)));
  if (snap.empty) {
    throw new Error('명단에 없는 학생 이름입니다.');
  }

  let matched = null;
  snap.forEach((d) => {
    const data = d.data();
    if (data.pin === cleanPin) {
      matched = { id: d.id, ...data };
    }
  });

  if (!matched) {
    throw new Error('비밀번호가 일치하지 않습니다.');
  }

  const teacherSnap = await getDoc(doc(db, COL_TEACHERS, teacherUid));
  const teacherData = teacherSnap.exists() ? teacherSnap.data() : {};

  return {
    teacherUid,
    classCode: classInfo.classCode,
    teacherName: classInfo.displayName,
    mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(teacherData.mathSettings || {}) },
    student: {
      id: matched.id,
      name: matched.name,
      gameState: matched.gameState || createInitialGameState()
    }
  };
}

export async function fetchStudentSessionData(teacherUid, studentId) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const teacher = local.teachers[teacherUid];
    const student = teacher?.students?.[studentId];
    if (!teacher || !student) return null;
    return {
      teacherUid,
      classCode: teacher.classCode,
      teacherName: teacher.displayName,
      mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(teacher.mathSettings || {}) },
      student: JSON.parse(JSON.stringify(student))
    };
  }

  const [teacherSnap, studentSnap] = await Promise.all([
    getDoc(doc(db, COL_TEACHERS, teacherUid)),
    getDoc(doc(db, COL_TEACHERS, teacherUid, 'students', studentId))
  ]);
  if (!teacherSnap.exists() || !studentSnap.exists()) return null;

  const teacherData = teacherSnap.data();
  const studentData = studentSnap.data();
  return {
    teacherUid,
    classCode: teacherData.classCode,
    teacherName: teacherData.displayName || '학급',
    mathSettings: { ...DEFAULT_MATH_SETTINGS, ...(teacherData.mathSettings || {}) },
    student: {
      id: studentSnap.id,
      name: studentData.name,
      gameState: studentData.gameState || createInitialGameState()
    }
  };
}

export async function saveStudentGameState(teacherUid, studentId, gameState) {
  if (!usingFirebase) {
    const local = readLocalDb();
    const stu = local.teachers[teacherUid]?.students?.[studentId];
    if (stu) {
      stu.gameState = JSON.parse(JSON.stringify(gameState));
      writeLocalDb(local);
    }
    return;
  }

  await updateDoc(doc(db, COL_TEACHERS, teacherUid, 'students', studentId), {
    gameState,
    updatedAt: serverTimestamp()
  });
}
