// ============================================================================
// Firebase SDK Initializer & Pure Cloud Firestore Sync (Robust & Error-Safe)
// ============================================================================

import { initializeApp, deleteApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  createUserWithEmailAndPassword
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where,
  orderBy,
  limit
} from 'firebase/firestore';

// 1. Read Environment Variables from Vite
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && 
  firebaseConfig.apiKey !== 'YOUR_FIREBASE_API_KEY' &&
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== 'YOUR_PROJECT_ID'
);

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    console.log('[Firebase] Connected to Cloud Firestore Project:', firebaseConfig.projectId);
  } catch (err) {
    console.error('[Firebase] Critical Init Error:', err);
  }
}

export { auth, db };

// ============================================================================
// Default Test Configurations (Initial Cloud Firestore Blueprint)
// ============================================================================
const DEFAULT_TEST_CONFIGS = [
  {
    id: 'test_glucose',
    key: 'GLUCOSE',
    name: 'การตรวจวัดระดับน้ำตาล (Glucose)',
    description: 'การทดสอบระดับน้ำตาลในเลือด รายงานผลแยกตามระดับและเครื่องตรวจ',
    type: 'number',
    unit: 'mg/dL',
    enableLevels: true,
    levels: ['LV1', 'LV2', 'LV3'],
    enableMultiMachine: true,
    maxMachines: 3,
    options: [],
    order: 1
  },
  {
    id: 'test_a',
    key: 'TEST_A',
    name: 'Test A (Qualitative)',
    description: 'การทดสอบความไวเชิงคุณภาพ',
    type: 'select',
    unit: '',
    enableLevels: true,
    levels: ['LV1', 'LV2'],
    enableMultiMachine: false,
    maxMachines: 1,
    options: ['Positive (+)', 'Negative (-)', 'Borderline'],
    order: 2
  },
  {
    id: 'test_b',
    key: 'TEST_B',
    name: 'Test B (Single Numeric)',
    description: 'การวัดค่าระดับความเข้มข้นเชิงปริมาณแบบเครื่องเดียว',
    type: 'number',
    unit: 'IU/mL',
    enableLevels: false,
    levels: ['Default'],
    enableMultiMachine: false,
    maxMachines: 1,
    options: [],
    order: 3
  }
];

export function normalizeUserEmail(input) {
  const trimmed = input.trim();
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  return `${trimmed.toLowerCase()}@bkt.com`;
}

// ============================================================================
// 1. Authentication (Firebase Auth)
// ============================================================================
export async function apiLogin(userInput, password) {
  const email = normalizeUserEmail(userInput);
  const username = email.split('@')[0];
  const isSuperAdmin = (email === 'adminbkt@bkt.com' || email === 'admin@bkt.com' || username === 'adminbkt');

  if (!isFirebaseConfigured || !auth || !db) {
    throw new Error('ไม่พบการตั้งค่าเชื่อมต่อ Firebase ในระบบ');
  }

  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    const uid = userCredential.user.uid;
    const userDocRef = doc(db, 'users', uid);
    let userData = null;

    try {
      const userDoc = await getDoc(userDocRef);
      if (userDoc.exists()) {
        userData = { uid, ...userDoc.data() };
        let needsUpdate = false;
        const updates = {};

        if (isSuperAdmin && userData.role !== 'admin') {
          userData.role = 'admin';
          updates.role = 'admin';
          needsUpdate = true;
        }
        if (userData.name && userData.name.includes('(BKT Super Admin)')) {
          userData.name = userData.name.replace(/\s*\(BKT Super Admin\)/g, '').trim();
          updates.name = userData.name;
          needsUpdate = true;
        }
        if (needsUpdate) {
          await setDoc(userDocRef, updates, { merge: true }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Reading user doc from Firestore had notice:', e);
    }

    if (!userData) {
      userData = {
        uid,
        email,
        username,
        name: isSuperAdmin ? 'ผู้ดูแลระบบส่วนกลาง' : `หน่วยงาน ${username.toUpperCase()}`,
        code: isSuperAdmin ? 'ADMIN-HQ' : `LAB-${username.toUpperCase()}`,
        department: isSuperAdmin ? 'ศูนย์บริหารจัดการข้อมูลกลาง' : 'ห้องปฏิบัติการมาตรฐาน',
        contact: 'เจ้าหน้าที่ผู้รับผิดชอบ',
        role: isSuperAdmin ? 'admin' : 'user',
        createdAt: new Date().toISOString()
      };
      await setDoc(userDocRef, userData, { merge: true }).catch(() => {});
    }

    return userData;
  } catch (firebaseErr) {
    console.error('[Firebase Auth Login Error]:', firebaseErr.code, firebaseErr.message);

    // Auto-create superadmin in Firebase Auth if not exists yet
    if (isSuperAdmin && password === 'adminbkt' && (firebaseErr.code === 'auth/invalid-credential' || firebaseErr.code === 'auth/user-not-found')) {
      try {
        const newCred = await createUserWithEmailAndPassword(auth, email, password);
        const uid = newCred.user.uid;
        const adminData = {
          uid,
          email,
          username: 'adminbkt',
          name: 'ผู้ดูแลระบบส่วนกลาง',
          code: 'ADMIN-HQ',
          department: 'ศูนย์บริหารจัดการข้อมูลกลาง',
          contact: 'ผู้ควบคุมระบบส่วนกลาง',
          role: 'admin',
          createdAt: new Date().toISOString()
        };
        await setDoc(doc(db, 'users', uid), adminData, { merge: true }).catch(() => {});
        return adminData;
      } catch (createErr) {
        console.error('Auto-creation of admin failed:', createErr);
      }
    }

    if (firebaseErr.code === 'auth/invalid-credential' || firebaseErr.code === 'auth/user-not-found' || firebaseErr.code === 'auth/wrong-password') {
      throw new Error('ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง');
    }
    throw new Error(`การเข้าสู่ระบบขัดข้อง: ${firebaseErr.message}`);
  }
}

export async function apiLogout() {
  apiInvalidateCache();
  if (isFirebaseConfigured && auth) {
    try {
      await signOut(auth);
    } catch (e) {
      console.warn('Sign out error:', e);
    }
  }
}

export async function apiGetCurrentUser() {
  if (!isFirebaseConfigured || !auth || !db) return null;

  return new Promise((resolve) => {
    let resolved = false;
    const timer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        resolve(null);
      }
    }, 2500);

    try {
      const unsubscribe = onAuthStateChanged(auth, async (user) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        if (typeof unsubscribe === 'function') {
          try { unsubscribe(); } catch (_) {}
        }

        if (user) {
          try {
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
              const fullData = { uid: user.uid, ...userDoc.data() };
              if (fullData.name && fullData.name.includes('(BKT Super Admin)')) {
                fullData.name = fullData.name.replace(/\s*\(BKT Super Admin\)/g, '').trim();
                setDoc(doc(db, 'users', user.uid), { name: fullData.name }, { merge: true }).catch(() => {});
              }
              resolve(fullData);
              return;
            }
          } catch (e) {
            console.warn('Could not read user profile doc:', e);
          }
          const email = user.email || '';
          const isSuperAdmin = (email === 'adminbkt@bkt.com' || email === 'admin@bkt.com');
          const fallback = {
            uid: user.uid,
            email,
            username: email.split('@')[0],
            name: isSuperAdmin ? 'ผู้ดูแลระบบส่วนกลาง' : (email.split('@')[0] || 'User'),
            role: isSuperAdmin ? 'admin' : 'user'
          };
          resolve(fallback);
        } else {
          resolve(null);
        }
      });
    } catch (err) {
      if (!resolved) {
        resolved = true;
        clearTimeout(timer);
        console.warn('onAuthStateChanged error:', err);
        resolve(null);
      }
    }
  });
}

// In-Memory Fast Cache (Instant UI transitions, 0ms latency for repeat reads)
let cacheTestConfigs = null;
let cacheMonthlyLots = null;
let cachePublicLots = null;
let cacheSubmissions = null;
let cacheUserSubmissions = { user: null, data: null };
let cacheUsers = null;

export function apiInvalidateCache() {
  cacheTestConfigs = null;
  cacheMonthlyLots = null;
  cachePublicLots = null;
  cacheSubmissions = null;
  cacheUserSubmissions = { user: null, data: null };
  cacheUsers = null;
}

// ============================================================================
// 2. User Management API (Direct Cloud Firestore Only - Graceful Error Handling)
// ============================================================================
export async function apiGetUsers(forceRefresh = false) {
  if (!isFirebaseConfigured || !db) return [];
  if (!forceRefresh && cacheUsers) return cacheUsers;

  try {
    const snap = await getDocs(collection(db, 'users'));
    const list = [];
    snap.forEach(d => list.push({ uid: d.id, ...d.data() }));
    cacheUsers = list;
    return list;
  } catch (e) {
    console.warn('[Firestore Notice] apiGetUsers returned empty:', e);
    return [];
  }
}

export async function apiCreateUserByAdmin({ email, password, name, code, department, contact, role, isTestAccount = false }) {
  const normEmail = normalizeUserEmail(email);
  const username = normEmail.split('@')[0];

  if (!isFirebaseConfigured || !db) {
    throw new Error('ระบบยังไม่ได้เชื่อมต่อ Firebase');
  }

  const secondaryAppName = `AdminCreator_${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    let cred;
    let isRestored = false;

    try {
      cred = await createUserWithEmailAndPassword(secondaryAuth, normEmail, password);
    } catch (authErr) {
      if (authErr.code !== 'auth/email-already-in-use') {
        throw authErr;
      }

      // Check if user still exists in Firestore users collection
      const existingUsers = await apiGetUsers(true);
      const existsInDb = existingUsers.some(u => (u.email || '').toLowerCase() === normEmail);

      if (existsInDb) {
        throw new Error(`อีเมล ${normEmail} มีอยู่ในตารางผู้ใช้งานแล้ว หากต้องการปรับข้อมูลกรุณากดปุ่มแก้ไข`);
      }

      // Previously deleted from Firestore, but Auth account remains: re-link & restore using original password
      try {
        cred = await signInWithEmailAndPassword(secondaryAuth, normEmail, password);
        isRestored = true;
      } catch (_signInErr) {
        throw new Error(`รหัสผู้ใช้ ${normEmail} เคยถูกสร้างและลบไปแล้ว แต่บัญชียังค้างอยู่ในระบบยืนยันตัวตน (Firebase Auth) กรุณากรอกรหัสผ่านเดิมของบัญชีนี้เพื่อนำกลับมาใช้งานใหม่`);
      }
    }

    const newUid = cred.user.uid;
    const newUserDoc = {
      uid: newUid,
      email: normEmail,
      username,
      name: name || `ศูนย์ทดสอบ ${username}`,
      code: code || `LAB-${username.toUpperCase()}`,
      department: department || 'แผนกห้องปฏิบัติการมาตรฐาน',
      contact: contact || '-',
      role: role || 'user',
      isTestAccount: Boolean(isTestAccount),
      createdAt: new Date().toISOString(),
      ...(isRestored ? { restoredAt: new Date().toISOString() } : {})
    };

    // Save directly to main Cloud Firestore
    await setDoc(doc(db, 'users', newUid), newUserDoc);
    cacheUsers = null;

    return { ...newUserDoc, restored: isRestored };
  } catch (err) {
    if (err.code === 'auth/weak-password') {
      throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
    }
    if (err.code) {
      throw new Error(`ไม่สามารถสร้างผู้ใช้งานในระบบได้: ${err.message}`);
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function apiUpdateUser(uid, updates) {
  if (!isFirebaseConfigured || !db) return;
  try {
    await updateDoc(doc(db, 'users', uid), updates);
    cacheUsers = null;
  } catch (e) {
    console.error('[Firestore Error] apiUpdateUser failed:', e);
    throw new Error('ไม่สามารถอัปเดตข้อมูลผู้ใช้งานบน Cloud Firestore ได้');
  }
}

export async function apiDeleteUser(uid) {
  if (!isFirebaseConfigured || !db) return;
  try {
    await deleteDoc(doc(db, 'users', uid));
    cacheUsers = null;
  } catch (e) {
    console.error('[Firestore Error] apiDeleteUser failed:', e);
    throw new Error('ไม่สามารถลบผู้ใช้งานบน Cloud Firestore ได้');
  }
}

// ============================================================================
// 3. Test Configurations API (Direct Cloud Firestore Only)
// ============================================================================
export async function apiGetTestConfigs(forceRefresh = false) {
  if (!isFirebaseConfigured || !db) return DEFAULT_TEST_CONFIGS;
  if (!forceRefresh && cacheTestConfigs) return cacheTestConfigs;

  try {
    const q = query(collection(db, 'test_configs'), orderBy('order', 'asc'));
    const snap = await getDocs(q);
    const list = [];
    snap.forEach(d => list.push({ id: d.id, ...d.data() }));

    // If completely empty in Firestore, seed initial defaults directly into Firestore
    if (list.length === 0) {
      for (const item of DEFAULT_TEST_CONFIGS) {
        await setDoc(doc(db, 'test_configs', item.id), item).catch(() => {});
      }
      cacheTestConfigs = DEFAULT_TEST_CONFIGS;
      return DEFAULT_TEST_CONFIGS;
    }
    cacheTestConfigs = list;
    return list;
  } catch (e) {
    console.warn('[Firestore Notice] apiGetTestConfigs using default blueprint:', e);
    return DEFAULT_TEST_CONFIGS;
  }
}

export async function apiSaveTestConfig(config) {
  if (!isFirebaseConfigured || !db) throw new Error('ระบบยังไม่ได้เชื่อมต่อ Firebase');

  try {
    const docRef = doc(db, 'test_configs', config.id);
    await setDoc(docRef, config, { merge: true });
    cacheTestConfigs = null;
  } catch (e) {
    console.error('[Firestore Error] apiSaveTestConfig failed:', e);
    throw new Error(`ไม่สามารถบันทึกแบบทดสอบลง Cloud Firestore: ${e.message}`);
  }
}

export async function apiDeleteTestConfig(testId) {
  if (!isFirebaseConfigured || !db) return;

  try {
    await deleteDoc(doc(db, 'test_configs', testId));
    cacheTestConfigs = null;
  } catch (e) {
    console.error('[Firestore Error] apiDeleteTestConfig failed:', e);
    throw new Error(`ไม่สามารถลบแบบทดสอบบน Cloud Firestore: ${e.message}`);
  }
}

// ============================================================================
// 4. Monthly Lot & Secret Answer Key API
// Admin gets full data (with testAnswers); Users get sanitized public data
// ============================================================================
export async function apiGetMonthlyLots(isAdmin = false, forceRefresh = false) {
  if (!isFirebaseConfigured || !db) return {};

  if (isAdmin) {
    if (!forceRefresh && cacheMonthlyLots) return cacheMonthlyLots;
    try {
      const snap = await getDocs(collection(db, 'monthly_lots'));
      const map = {};
      snap.forEach(d => {
        map[d.id] = d.data();
      });
      cacheMonthlyLots = map;
      return map;
    } catch (e) {
      console.warn('[Firestore Notice] apiGetMonthlyLots admin returned empty:', e);
      return {};
    }
  }

  // Regular User: Fetch only public metadata without answers
  if (!forceRefresh && cachePublicLots) return cachePublicLots;
  try {
    const pubSnap = await getDocs(collection(db, 'lot_public'));
    const pubMap = {};
    pubSnap.forEach(d => {
      pubMap[d.id] = d.data();
    });
    cachePublicLots = pubMap;
    return pubMap;
  } catch (e) {
    console.warn('[Firestore Notice] apiGetMonthlyLots public returned empty:', e);
    return {};
  }
}

export async function apiSaveMonthlyLot(lotKey, lotData) {
  if (!isFirebaseConfigured || !db) throw new Error('ระบบยังไม่ได้เชื่อมต่อ Firebase');

  try {
    // 1. Save full data (including secret testAnswers) for Admin
    const docRef = doc(db, 'monthly_lots', lotKey);
    await setDoc(docRef, lotData, { merge: true });

    // 2. Save sanitized public copy (without answers) for Users
    const publicData = {
      lotKey,
      lotNumber: lotData.lotNumber || '',
      year: lotData.year,
      monthIndex: lotData.monthIndex,
      isOpen: lotData.isOpen !== false,
      updatedAt: new Date().toISOString()
    };
    await setDoc(doc(db, 'lot_public', lotKey), publicData, { merge: true }).catch(() => {});

    cacheMonthlyLots = null;
    cachePublicLots = null;
  } catch (e) {
    console.error('[Firestore Error] apiSaveMonthlyLot failed:', e);
    throw new Error(`ไม่สามารถบันทึก Lot ประจำเดือนลง Cloud Firestore: ${e.message}`);
  }
}

// ============================================================================
// 5. Submissions API (Direct Cloud Firestore Only)
// ============================================================================
export async function apiGetSubmissions(forceRefresh = false, userFilter = null) {
  if (!isFirebaseConfigured || !db) return {};
  if (!forceRefresh) {
    if (!userFilter && cacheSubmissions) return cacheSubmissions;
    if (userFilter && cacheUserSubmissions.user === userFilter && cacheUserSubmissions.data) {
      return cacheUserSubmissions.data;
    }
  }

  try {
    const q = userFilter
      ? query(collection(db, 'submissions'), where('username', '==', userFilter))
      : collection(db, 'submissions');
    const snap = await getDocs(q);
    const map = {};
    snap.forEach(d => {
      map[d.id] = d.data();
    });
    if (userFilter) {
      cacheUserSubmissions = { user: userFilter, data: map };
    } else {
      cacheSubmissions = map;
    }
    return map;
  } catch (e) {
    console.warn('[Firestore Notice] apiGetSubmissions returned empty:', e);
    return {};
  }
}

export async function apiSaveSubmission(submissionKey, submissionData) {
  if (!isFirebaseConfigured || !db) throw new Error('ระบบยังไม่ได้เชื่อมต่อ Firebase');

  try {
    const docRef = doc(db, 'submissions', submissionKey);
    await setDoc(docRef, submissionData, { merge: true });
    cacheSubmissions = null;
    cacheUserSubmissions = { user: null, data: null };
  } catch (e) {
    console.error('[Firestore Error] apiSaveSubmission failed:', e);
    throw new Error(`ไม่สามารถบันทึกผลการทดสอบลง Cloud Firestore: ${e.message}`);
  }
}

export async function apiDeleteSubmission(submissionKey) {
  if (!isFirebaseConfigured || !db) return;

  try {
    await deleteDoc(doc(db, 'submissions', submissionKey));
    cacheSubmissions = null;
    cacheUserSubmissions = { user: null, data: null };
  } catch (e) {
    console.error('[Firestore Error] apiDeleteSubmission failed:', e);
    throw new Error(`ไม่สามารถลบผลการทดสอบบน Cloud Firestore: ${e.message}`);
  }
}

// ============================================================================
// 6. Audit Logs API (Traceability & Security Tracking)
// ============================================================================
export async function apiAddAuditLog({ action, category, target, details, actor }) {
  if (!isFirebaseConfigured || !db) return;

  try {
    const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const pad = n => n.toString().padStart(2, '0');
    const timestampStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    const logEntry = {
      id: logId,
      action: action || 'UNKNOWN',
      category: category || 'GENERAL',
      target: target || '-',
      details: details || '',
      actor: {
        uid: actor?.uid || 'anonymous',
        username: actor?.username || actor?.email?.split('@')[0] || 'system',
        name: actor?.name || actor?.username || 'ผู้ใช้งาน',
        role: actor?.role || 'user'
      },
      createdAt: timestampStr,
      createdAtMs: Date.now()
    };

    // Non-blocking fire-and-forget save (returns Promise so callers like logout can await)
    return setDoc(doc(db, 'audit_logs', logId), logEntry).catch(err => {
      console.warn('[Audit Log Notice] Failed to save audit log:', err);
    });
  } catch (e) {
    console.warn('[Audit Log Error]:', e);
  }
}

export async function apiGetAuditLogs(maxEntries = 200) {
  if (!isFirebaseConfigured || !db) return [];

  try {
    const q = query(
      collection(db, 'audit_logs'),
      orderBy('createdAtMs', 'desc'),
      limit(maxEntries)
    );
    const snap = await getDocs(q);
    const list = [];
    snap.forEach(d => list.push(d.data()));
    return list;
  } catch (e) {
    console.warn('[Audit Log Notice] Failed to fetch audit logs:', e);
    return [];
  }
}
