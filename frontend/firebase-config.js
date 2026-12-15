// Import the functions you need from the SDKs you need
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js";
import { 
  getAuth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signInAnonymously,
  signOut, 
  onAuthStateChanged, 
  updateProfile,
  sendPasswordResetEmail 
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { 
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  disableNetwork,
  doc, 
  setDoc, 
  getDoc, 
  deleteDoc,
  onSnapshot, 
  collection, 
  getDocs,
  query,
  where,
  limit,
  orderBy,
  startAfter,
  runTransaction 
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  remove,
  onValue,
  push,
  child,
  query as rtdbQuery,
  orderByChild,
  equalTo,
  limitToLast,
  runTransaction as rtdbRunTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyDdQP4WSk-5ODP1SxvpyPHfzpuTalaa4ME",
  authDomain: "websit-f161d.firebaseapp.com",
  databaseURL: "https://websit-f161d-default-rtdb.firebaseio.com",
  projectId: "websit-f161d",
  storageBucket: "websit-f161d.firebasestorage.app",
  messagingSenderId: "713686751904",
  appId: "1:713686751904:web:fa8bc882714a16cc3b07c5",
  measurementId: "G-SE43CCBVEH"
};

// Initialize Firebase App
let app = null;
let analytics = null;
let db = null;
let auth = null;
let rtdb = null;

const FIRESTORE_QUOTA_COOLDOWN_KEY = 'tap_empire_fs_quota_until';
function isFirestoreQuotaBlocked() {
  try {
    const until = parseInt(sessionStorage.getItem(FIRESTORE_QUOTA_COOLDOWN_KEY) || '0', 10);
    return until > Date.now();
  } catch (e) {
    return false;
  }
}
function markFirestoreQuotaBlocked(err) {
  const code = String((err && err.code) || '').toLowerCase();
  const msg = String((err && err.message) || err || '');
  if (code === 'resource-exhausted' || /quota exceeded/i.test(msg)) {
    try {
      sessionStorage.setItem(FIRESTORE_QUOTA_COOLDOWN_KEY, String(Date.now() + 5 * 60 * 1000));
    } catch (e) {}
    if (db && typeof disableNetwork === 'function') {
      disableNetwork(db).catch(() => {});
    }
    return true;
  }
  return false;
}

try {
  app = initializeApp(firebaseConfig);
  console.log("%c[Firebase] Initialized with project: websit-f161d", "color: #38bdf8; font-weight: bold;");

  // Analytics
  isSupported().then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
      window.firebaseAnalytics = analytics;
      if (window.Firebase) window.Firebase.analytics = analytics;
      console.log("%c[Firebase Analytics] Active", "color: #10b981; font-weight: bold;");
    }
  }).catch(() => {});

  // Cloud Firestore Database (IndexedDB Persistent Cache for <5ms warm page loads)
  try {
    try {
      db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      });
    } catch (persistErr) {
      db = getFirestore(app);
    }
    console.log("%c[Firebase Firestore] Connected", "color: #10b981; font-weight: bold;");
  } catch (err) {
    console.warn("[Firebase Firestore] Database init error:", err);
  }

  // Firebase Realtime Database
  try {
    rtdb = getDatabase(app, firebaseConfig.databaseURL);
    console.log("%c[Firebase RTDB] Connected to: " + firebaseConfig.databaseURL, "color: #10b981; font-weight: bold;");
  } catch (err) {
    console.warn("[Firebase RTDB] Database init error:", err);
  }

  // Firebase Authentication
  try {
    auth = getAuth(app);
    console.log("%c[Firebase Auth] Email/Password Ready", "color: #10b981; font-weight: bold;");
  } catch (err) {
    console.warn("[Firebase Auth] Auth init error:", err);
  }
} catch (e) {
  console.error("[Firebase] Initialization error:", e);
}

function isBrowserOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Ensure Firebase Auth has an active user (existing or anonymous) before rule-protected writes.
 */
let _authReadyPromise = null;
async function ensureFirebaseAuthReady(timeoutMs = 3000) {
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;
  if (isBrowserOffline()) return null;
  if (!_authReadyPromise) {
    _authReadyPromise = Promise.resolve(signInAnonymously(auth))
      .then((res) => (res && res.user) || auth.currentUser || null)
      .catch(() => auth.currentUser || null)
      .finally(() => { _authReadyPromise = null; });
  }
  try {
    return await Promise.race([
      _authReadyPromise,
      new Promise((resolve) => setTimeout(() => resolve(auth.currentUser || null), timeoutMs))
    ]);
  } catch (e) {
    return auth.currentUser || null;
  }
}

async function withCloudTimeout(promise, fallbackVal = null, ms = 2500) {
  let tid = null;
  const guarded = Promise.resolve(promise).catch((err) => {
    markFirestoreQuotaBlocked(err);
    return fallbackVal;
  });
  try {
    return await Promise.race([
      guarded,
      new Promise((resolve) => {
        tid = setTimeout(() => resolve(fallbackVal), ms);
      })
    ]);
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

async function withFirestoreWriteTimeout(promise, ms = 2500) {
  let tid = null;
  const guarded = Promise.resolve(promise).then(
    () => true,
    (err) => {
      markFirestoreQuotaBlocked(err);
      return false;
    }
  );
  try {
    return await Promise.race([
      guarded,
      new Promise((resolve) => {
        tid = setTimeout(() => resolve(false), ms);
      })
    ]);
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

async function withRtdbWriteTimeout(promise, ms = 2000) {
  let tid = null;
  const guarded = Promise.resolve(promise).then(
    () => true,
    () => false
  );
  try {
    return await Promise.race([
      guarded,
      new Promise((resolve) => {
        tid = setTimeout(() => resolve(false), ms);
      })
    ]);
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

// Storage Keys
const TASKS_STORAGE_KEY = 'task_game_tasks';
const USERS_STORAGE_KEY = 'task_game_users';
const SYNC_FLAG_KEY = 'task_game_sync_flag';
const SYNC_CHANNEL_NAME = 'nova_task_sync';

// Initialize missing local defaults safely without wiping existing earned balances
try {
  const zeroDefaults = [
    'task_game_coins', 'task_game_stars', 'user_coins', 'user_stars',
    'task_game_coins_alt', 'task_user_tickets', 'user_tickets', 'task_game_tickets',
    'task_user_diamonds', 'user_diamonds', 'completed_tasks_count', 'ads_watched_count'
  ];
  zeroDefaults.forEach((k) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, '0');
  });
  if (!localStorage.getItem('balance_zero_reset_v4')) {
    localStorage.setItem('balance_zero_reset_v4', 'true');
  }

  // Purge legacy mock data keys only once
  if (!localStorage.getItem('task_game_legacy_mock_cleared')) {
    localStorage.removeItem('task_game_stars_rating');
    const existingName = localStorage.getItem('player_username');
    if (!existingName || existingName.toLowerCase().includes('nova') || existingName === 'Demo User') {
      localStorage.setItem('player_username', 'Player');
    }
    if (!localStorage.getItem('player_avatar') || localStorage.getItem('player_avatar') === '⚡') {
      localStorage.setItem('player_avatar', 'avatar-1.png');
    }
    localStorage.setItem('task_game_legacy_mock_cleared', 'true');
  }
} catch (e) {}

// =============================================================================
// FIREBASE AUTHENTICATION (EMAIL & PASSWORD) & FIRESTORE USER SYNC
// =============================================================================

/**
 * Sign up a new user with Email and Password
 * @param {string} email
 * @param {string} password
 * @param {string} displayName
 */
async function signUpWithEmail(email, password, displayName = 'Player') {
  if (!auth) {
    return { success: false, error: 'Firebase Auth is not initialized.' };
  }
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const user = userCredential.user;

    // Update Firebase Auth Display Name if provided
    if (displayName) {
      try {
        await updateProfile(user, { displayName: displayName.trim() });
      } catch (profileErr) {
        console.warn("[Firebase Auth] DisplayName update notice:", profileErr.message);
      }
    }

    // Initialize user record in Cloud Firestore: users/{uid}
    const initialCoins = parseInt(localStorage.getItem('user_coins') || '0', 10);
    const initialStars = parseInt(localStorage.getItem('user_stars') || '0', 10);
    const initialTasks = parseInt(localStorage.getItem('completed_tasks_count') || '0', 10);
    const initialAds = parseInt(localStorage.getItem('ads_watched_count') || '0', 10);
    const initialAvatar = localStorage.getItem('player_avatar') || 'avatar-1.png';

    const userData = {
      uid: user.uid,
      email: user.email,
      displayName: displayName || user.displayName || 'Player',
      avatar: initialAvatar,
      coins: initialCoins,
      stars: initialStars,
      tasksCompleted: initialTasks,
      adsWatched: initialAds,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    if (db && !isFirestoreQuotaBlocked() && !isBrowserOffline()) {
      const userDocRef = doc(db, 'users', user.uid);
      const okFs = await withFirestoreWriteTimeout(setDoc(userDocRef, userData, { merge: true }), 2500);
      if (okFs) {
        console.log("%c[Firebase Firestore] Created user profile:", "color: #10b981; font-weight: bold;", user.uid);
      }
    }

    // Cache locally
    localStorage.setItem('player_logged_in', 'true');
    localStorage.setItem('player_username', userData.displayName);
    localStorage.setItem('player_email', userData.email);
    localStorage.setItem('player_uid', userData.uid);
    localStorage.setItem('player_avatar', userData.avatar);

    notifyAuthChanged(user, userData);

    return { success: true, user, profile: userData };
  } catch (error) {
    console.error("[Firebase Auth] Sign up error:", error);
    return { success: false, code: error.code, error: formatAuthErrorMessage(error) };
  }
}

/**
 * Sign in an existing user with Email and Password
 * @param {string} email
 * @param {string} password
 */
async function signInWithEmail(email, password) {
  if (!auth) {
    return { success: false, error: 'Firebase Auth is not initialized.' };
  }
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
    const user = userCredential.user;

    // Fetch user profile from Firestore + RTDB in parallel for faster login
    let cloudData = null;
    try {
      const fsTask = (db && !isFirestoreQuotaBlocked())
        ? withCloudTimeout(getDoc(doc(db, 'users', user.uid)), null, 2500).then(s => (s && s.exists && s.exists()) ? (s.data() || null) : null).catch((dbErr) => { markFirestoreQuotaBlocked(dbErr); return null; })
        : Promise.resolve(null);
      const rtTask = rtdb
        ? withCloudTimeout(get(ref(rtdb, 'users/' + user.uid)), null, 2500).then(s => (s && s.exists && s.exists()) ? (s.val() || null) : null).catch(() => null)
        : Promise.resolve(null);
      const [fsRes, rtRes] = await Promise.all([fsTask, rtTask]);
      cloudData = fsRes || rtRes || null;
      if (fsRes && rtRes && Number(rtRes.updatedAt || 0) > Number(fsRes.updatedAt || 0)) {
        cloudData = { ...fsRes, ...rtRes };
      }
      if (cloudData) {
        console.log("%c[Firebase Firestore] Loaded user profile from cloud:", "color: #10b981; font-weight: bold;", cloudData);
      }
    } catch (dbErr) {
      console.warn("[Firebase Firestore] Notice fetching user document:", dbErr.message);
    }

    // Apply cloud data to localStorage balances cleanly if available
    if (cloudData) {
      if (typeof cloudData.coins === 'number') {
        localStorage.setItem('user_coins', cloudData.coins.toString());
        localStorage.setItem('task_game_coins', cloudData.coins.toString());
      }
      if (typeof cloudData.stars === 'number') {
        localStorage.setItem('user_stars', cloudData.stars.toString());
        localStorage.setItem('task_game_stars', cloudData.stars.toString());
      }
      if (typeof cloudData.tickets === 'number') {
        localStorage.setItem('task_user_tickets', cloudData.tickets.toString());
        localStorage.setItem('user_tickets', cloudData.tickets.toString());
        localStorage.setItem('task_game_tickets', cloudData.tickets.toString());
      }
      if (typeof cloudData.diamonds === 'number') {
        localStorage.setItem('task_user_diamonds', cloudData.diamonds.toString());
        localStorage.setItem('user_diamonds', cloudData.diamonds.toString());
      }
      if (typeof cloudData.tasksCompleted === 'number') {
        localStorage.setItem('completed_tasks_count', cloudData.tasksCompleted.toString());
        localStorage.setItem('task_game_total_tasks_completed', cloudData.tasksCompleted.toString());
      }
      if (typeof cloudData.adsWatched === 'number') {
        localStorage.setItem('ads_watched_count', cloudData.adsWatched.toString());
        localStorage.setItem('task_game_ads_watched_count', cloudData.adsWatched.toString());
      }
      if (cloudData.displayName) localStorage.setItem('player_username', cloudData.displayName);
      if (cloudData.avatar) localStorage.setItem('player_avatar', cloudData.avatar);
    }

    localStorage.setItem('player_logged_in', 'true');
    localStorage.setItem('player_email', user.email);
    localStorage.setItem('player_uid', user.uid);
    if (!localStorage.getItem('player_username')) {
      localStorage.setItem('player_username', user.displayName || user.email.split('@')[0]);
    }

    startRealtimeUserSync(user.uid);
    initCloudBalances(user.uid);
    notifyAuthChanged(user, cloudData);

    return { success: true, user, profile: cloudData };
  } catch (error) {
    console.error("[Firebase Auth] Sign in error:", error);
    return { success: false, code: error.code, error: formatAuthErrorMessage(error) };
  }
}

/**
 * Sign out current authenticated user
 */
async function signOutUser() {
  if (!auth) {
    localStorage.setItem('player_logged_in', 'false');
    notifyAuthChanged(null, null);
    return { success: true };
  }
  try {
    await signOut(auth);
    localStorage.setItem('player_logged_in', 'false');
    notifyAuthChanged(null, null);
    return { success: true };
  } catch (error) {
    console.error("[Firebase Auth] Sign out error:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Send password reset email
 */
async function sendPasswordReset(email) {
  if (!auth) return { success: false, error: 'Firebase Auth is not initialized.' };
  try {
    await sendPasswordResetEmail(auth, email.trim());
    return { success: true };
  } catch (error) {
    return { success: false, error: formatAuthErrorMessage(error) };
  }
}

/**
 * Real-time listener for Auth State changes
 */
function subscribeToAuth(callback) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      const storedUid = localStorage.getItem('player_uid');
      let effectiveUid = user.uid;

      // Preserve existing persistent player ID so anonymous session refresh does not create a new blank user
      if (user.isAnonymous && storedUid && storedUid !== 'null' && storedUid !== 'undefined') {
        effectiveUid = storedUid;
      } else {
        localStorage.setItem('player_uid', user.uid);
      }

      localStorage.setItem('player_logged_in', 'true');
      if (user.email) localStorage.setItem('player_email', user.email);

      startRealtimeUserSync(effectiveUid);
      const profile = await initCloudBalances(effectiveUid);

      if (typeof callback === 'function') callback(user, profile);
    } else {
      localStorage.setItem('player_logged_in', 'false');
      // If user logs out or session is pending, still sync using existing persistent player_uid
      const storedUid = localStorage.getItem('player_uid');
      if (storedUid && storedUid !== 'null' && storedUid !== 'undefined') {
        startRealtimeUserSync(storedUid);
        initCloudBalances(storedUid);
      }
      if (typeof callback === 'function') callback(null, null);
    }
  });
}

/**
 * Get or create persistent Unique ID for current player (supports Auth UID or device UID)
 * Ensures returning users always keep their existing user ID across visits
 */
function getEffectivePlayerUid() {
  // If authenticated with real account (e.g. Email/Password)
  if (auth && auth.currentUser && !auth.currentUser.isAnonymous && auth.currentUser.uid) {
    localStorage.setItem('player_uid', auth.currentUser.uid);
    return auth.currentUser.uid;
  }
  // Otherwise check persistent localStorage
  let uid = localStorage.getItem('player_uid');
  if (uid && uid !== 'null' && uid !== 'undefined' && uid.trim() !== '') {
    return uid;
  }
  // If auth has anonymous user uid, use that
  if (auth && auth.currentUser && auth.currentUser.uid) {
    uid = auth.currentUser.uid;
    localStorage.setItem('player_uid', uid);
    return uid;
  }
  // Generate stable ID once
  uid = 'usr_' + Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
  localStorage.setItem('player_uid', uid);
  return uid;
}

let _prevDomCoins = null;
let _prevDomStars = null;
let _prevDomTickets = null;

function isAdminRoutePath() {
  return typeof window !== 'undefined' && !!(window.location && /\/admin(\/|$)/i.test(window.location.pathname || ''));
}

function findPlayerHeaderPill(type) {
  if (typeof document === 'undefined' || isAdminRoutePath()) return null;
  const isPlayerEl = (el) => !!(el && !(el.closest && el.closest('#adminTopHeaderBar')));
  const pickFirst = (ids, selectors) => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (isPlayerEl(el)) return el;
    }
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (isPlayerEl(node)) return node;
      }
    }
    return null;
  };

  if (type === 'coins' || type === 'coin' || type === 'coinPill') {
    return pickFirst(
      ['coinPill', 'headerCoinDisplay', 'walletBalanceTop', 'userCoinsDisplay'],
      ['.home-header:not(#adminTopHeaderBar) .coin-pill', '#arcadePassHud #coinPill', '.coin-pill', '.pill-gold']
    );
  }
  if (type === 'tickets' || type === 'ticket' || type === 'ticketPill') {
    return pickFirst(
      ['ticketPill'],
      ['.home-header:not(#adminTopHeaderBar) .ticket-pill', '#arcadePassHud #ticketPill', '.ticket-pill']
    );
  }
  if (type === 'diamonds' || type === 'diamond' || type === 'diamondPill') {
    return pickFirst(
      ['diamondPill'],
      ['.home-header:not(#adminTopHeaderBar) .diamond-pill', '#arcadePassHud #diamondPill', '.diamond-pill']
    );
  }
  return pickFirst(
    ['starPill', 'headerStarDisplay', 'userStarsDisplay'],
    ['.home-header:not(#adminTopHeaderBar) .star-pill', '#arcadePassHud #starPill', '.star-pill', '.pill-star']
  );
}

function triggerPillGainEffect(type, diff) {
  try {
    const isCoins = type === 'coins' || type === 'coin' || type === 'coinPill';
    const isTickets = type === 'tickets' || type === 'ticket' || type === 'ticketPill';
    const isDiamonds = type === 'diamonds' || type === 'diamond' || type === 'diamondPill';
    const pill = findPlayerHeaderPill(type);
    
    if (pill) {
      pill.style.transition = 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.22s ease';
      pill.style.transform = 'scale(1.2)';
      pill.style.boxShadow = isCoins 
        ? '0 0 20px rgba(250, 204, 21, 0.8), 0 0 35px rgba(56, 189, 248, 0.6)' 
        : isTickets
        ? '0 0 20px rgba(192, 132, 252, 0.8), 0 0 35px rgba(168, 85, 247, 0.6)'
        : isDiamonds
        ? '0 0 20px rgba(56, 189, 248, 0.9), 0 0 35px rgba(14, 165, 233, 0.65)'
        : '0 0 20px rgba(250, 204, 21, 0.9), 0 0 35px rgba(234, 179, 8, 0.7)';
      setTimeout(() => {
        pill.style.transform = 'scale(1)';
        pill.style.boxShadow = '';
      }, 260);

      if (diff && diff > 0) {
        const rect = pill.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const floatEl = document.createElement('div');
          floatEl.className = 'currency-gain-float';
          const icon = isCoins ? '🪙' : isTickets ? '🎟️' : isDiamonds ? '💎' : '⭐';
          floatEl.textContent = `+${Number(diff || 0).toLocaleString()} ${icon}`;
          floatEl.style.position = 'fixed';
          floatEl.style.left = `${rect.left + rect.width / 4}px`;
          floatEl.style.top = `${rect.top - 6}px`;
          floatEl.style.zIndex = '999999';
          floatEl.style.fontSize = '13px';
          floatEl.style.fontWeight = '900';
          floatEl.style.color = '#34d399';
          floatEl.style.textShadow = '0 2px 8px rgba(0,0,0,0.9), 0 0 12px rgba(52,211,153,0.8)';
          floatEl.style.pointerEvents = 'none';
          floatEl.style.transition = 'all 0.95s cubic-bezier(0.16, 1, 0.3, 1)';
          floatEl.style.transform = 'translateY(0) scale(1)';
          floatEl.style.opacity = '1';
          document.body.appendChild(floatEl);

          requestAnimationFrame(() => {
            floatEl.style.transform = 'translateY(-28px) scale(1.1)';
            floatEl.style.opacity = '0';
          });
          setTimeout(() => floatEl.remove(), 1000);
        }
      }
    }
  } catch (e) {}
}

function triggerPillDeductionEffect(type, diff) {
  try {
    const isCoins = type === 'coins' || type === 'coin';
    const isTickets = type === 'tickets' || type === 'ticket';
    const isDiamonds = type === 'diamonds' || type === 'diamond';
    const pill = findPlayerHeaderPill(type);
    
    if (pill) {
      pill.style.transition = 'transform 0.18s cubic-bezier(0.18, 0.89, 0.32, 1.28)';
      pill.style.transform = 'scale(1.15)';
      setTimeout(() => {
        pill.style.transform = 'scale(1)';
      }, 200);

      const rect = pill.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const floatEl = document.createElement('div');
        floatEl.className = 'currency-deduct-float';
        const icon = isCoins ? '🪙' : isTickets ? '🎟️' : isDiamonds ? '💎' : '⭐';
        floatEl.textContent = `-${Number(diff || 0).toLocaleString()} ${icon}`;
        floatEl.style.position = 'fixed';
        floatEl.style.left = `${rect.left + rect.width / 4}px`;
        floatEl.style.top = `${rect.top + rect.height}px`;
        floatEl.style.zIndex = '999999';
        floatEl.style.fontSize = '12px';
        floatEl.style.fontWeight = '900';
        floatEl.style.color = isCoins ? '#f59e0b' : isTickets ? '#c084fc' : isDiamonds ? '#38bdf8' : '#eab308';
        floatEl.style.textShadow = '0 2px 8px rgba(0,0,0,0.8), 0 0 10px rgba(245,158,11,0.5)';
        floatEl.style.pointerEvents = 'none';
        floatEl.style.transition = 'all 0.85s cubic-bezier(0.16, 1, 0.3, 1)';
        floatEl.style.transform = 'translateY(0) scale(1)';
        floatEl.style.opacity = '1';
        document.body.appendChild(floatEl);

        requestAnimationFrame(() => {
          floatEl.style.transform = 'translateY(24px) scale(0.9)';
          floatEl.style.opacity = '0';
        });
        setTimeout(() => floatEl.remove(), 900);
      }
    }
  } catch (e) {}
}

function triggerInsufficientFundsNotice(type, required, available) {
  try {
    const isCoins = type === 'coins' || type === 'coin';
    const isTickets = type === 'tickets' || type === 'ticket';
    const isDiamonds = type === 'diamonds' || type === 'diamond';
    const isBronze = type === 'bronze' || type === 'bronze_coins';
    const isSilver = type === 'silver' || type === 'silver_coins';
    const pill = findPlayerHeaderPill(type);
    
    if (pill) {
      pill.style.transition = 'all 0.15s ease';
      pill.style.filter = 'drop-shadow(0 0 10px rgba(239,68,68,0.9))';
      pill.style.transform = 'translateX(-5px)';
      setTimeout(() => { pill.style.transform = 'translateX(5px)'; }, 50);
      setTimeout(() => { pill.style.transform = 'translateX(-4px)'; }, 100);
      setTimeout(() => { pill.style.transform = 'translateX(0)'; pill.style.filter = ''; }, 250);
    }

    const toast = document.createElement('div');
    toast.className = 'insufficient-funds-toast';
    const label = isCoins ? '🪙 Coins' : isTickets ? '🎟️ Tickets' : isDiamonds ? '💎 Diamonds' : isBronze ? '🥉 Bronze Coins' : isSilver ? '🥈 Silver Coins' : '⭐ Stars';
    toast.innerHTML = `<span>❌ Need <b>${Number(required || 0).toLocaleString()}</b> ${label}! (You have <b>${Number(available || 0).toLocaleString()}</b>)</span>`;
    toast.style.position = 'fixed';
    toast.style.top = '65px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%) translateY(-10px)';
    toast.style.zIndex = '999999';
    toast.style.background = 'rgba(15, 23, 42, 0.96)';
    toast.style.border = '1.5px solid #ef4444';
    toast.style.borderRadius = '9999px';
    toast.style.padding = '8px 18px';
    toast.style.color = '#fecaca';
    toast.style.fontSize = '12px';
    toast.style.fontWeight = '800';
    toast.style.boxShadow = '0 10px 25px -5px rgba(239, 68, 68, 0.5)';
    toast.style.pointerEvents = 'none';
    toast.style.transition = 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
    toast.style.opacity = '0';
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateX(-50%) translateY(0)';
    });

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-10px)';
      setTimeout(() => toast.remove(), 350);
    }, 2400);
  } catch (e) {}
}

/**
 * Update all DOM balance indicators across any active page and tab in real time
 */
function updateAllDomBalances(coins, stars, tickets, diamonds, bronzeCoins, silverCoins) {
  const c = typeof coins === 'number' ? coins : parseInt(localStorage.getItem('task_game_coins') || localStorage.getItem('user_coins') || '0', 10);
  const s = typeof stars === 'number' ? stars : parseInt(localStorage.getItem('task_game_stars') || localStorage.getItem('user_stars') || '0', 10);
  const t = typeof tickets === 'number' ? tickets : parseInt(localStorage.getItem('task_user_tickets') || localStorage.getItem('user_tickets') || localStorage.getItem('task_game_tickets') || '0', 10);
  const d = typeof diamonds === 'number' ? diamonds : parseInt(localStorage.getItem('task_user_diamonds') || localStorage.getItem('user_diamonds') || '0', 10);
  const bc = typeof bronzeCoins === 'number' ? Math.round(bronzeCoins * 100) / 100 : Math.round((parseFloat(localStorage.getItem('task_user_bronze_coins') || localStorage.getItem('user_bronze_coins') || '0') || 0) * 100) / 100;
  const sc = typeof silverCoins === 'number' ? silverCoins : parseInt(localStorage.getItem('task_user_silver_coins') || localStorage.getItem('user_silver_coins') || '0', 10);
  const coinsFmt = Number(c || 0).toLocaleString();
  const starsFmt = Number(s || 0).toLocaleString();
  const ticketsFmt = Number(t || 0).toLocaleString();
  const diamondsFmt = Number(d || 0).toLocaleString();
  const bronzeFmt = Number(bc || 0).toLocaleString();
  const silverFmt = Number(sc || 0).toLocaleString();

  if (_prevDomCoins !== null) {
    if (c < _prevDomCoins) triggerPillDeductionEffect('coins', _prevDomCoins - c);
    else if (c > _prevDomCoins) triggerPillGainEffect('coins', c - _prevDomCoins);
  }
  if (_prevDomStars !== null) {
    if (s < _prevDomStars) triggerPillDeductionEffect('stars', _prevDomStars - s);
    else if (s > _prevDomStars) triggerPillGainEffect('stars', s - _prevDomStars);
  }
  if (_prevDomTickets !== null) {
    if (t < _prevDomTickets) triggerPillDeductionEffect('tickets', _prevDomTickets - t);
    else if (t > _prevDomTickets) triggerPillGainEffect('tickets', t - _prevDomTickets);
  }
  _prevDomCoins = c;
  _prevDomStars = s;
  _prevDomTickets = t;

  // All known coin DOM IDs across all games, hub, shop, wallet, leaderboard, profile, admin
  const coinElements = [
    'userCoinsDisplay', 'headerCoinDisplay', 'gameCoinsDisplay', 'shopCoinsDisplayTop', 
    'shopCoinsDisplay', 'walletBalanceTop', 'walletCoinsTop', 'leaderboardCoinsTop', 
    'profileCoinsDisplay', 'userCoinsTop', 'headerCoins', 'statCoinsVal', 
    'playerCoinsDisplay', 'heroCoinsDisplay', 'lobbyCoinsDisplay', 'coinBalance',
    'manageModalCoinsDisplay', 'manageModalCoinsVal', 'editUserCoinsInput', 'adminLiveCoins', 'hudCoins',
    'helpBalanceTop'
  ];
  coinElements.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = c;
      else if (id === 'adminLiveCoins') el.textContent = `${coinsFmt} 🪙`;
      else el.textContent = coinsFmt;
    }
  });

  // Query elements with class or data attributes for coin values
  try {
    document.querySelectorAll('.header-coin-val, .coin-value, [data-balance="coins"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = c;
      else el.textContent = coinsFmt;
    });
  } catch (e) {}

  // All known star DOM IDs across all games, hub, shop, wallet, leaderboard, profile, admin
  const starElements = [
    'userStarsDisplay', 'headerStarDisplay', 'gameStarsDisplay', 'shopStarsDisplayTop', 
    'shopStarsDisplay', 'walletStarsTop', 'leaderboardStarsTop', 'profileStarsDisplay', 
    'userStarsTop', 'statStarsVal', 'headerStars', 
    'playerStarsDisplay', 'lobbyStarsDisplay', 'starBalance',
    'manageModalStarsDisplay', 'manageModalStarsVal', 'editUserStarsInput', 'adminLiveStars', 'hudStars',
    'helpStarsTop'
  ];
  starElements.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = s;
      else if (id === 'adminLiveStars') el.textContent = `${starsFmt} ⭐`;
      else el.textContent = starsFmt;
    }
  });

  // Query elements with class or data attributes for star values
  try {
    document.querySelectorAll('.header-star-val, .star-value, [data-balance="stars"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = s;
      else el.textContent = starsFmt;
    });
  } catch (e) {}

  // All known ticket DOM IDs across all games, hub, shop, wallet, leaderboard, profile, help, admin
  const ticketElements = [
    'hudTickets', 'shopTicketsDisplay', 'shopTicketsDisplayTop', 'walletTicketsTop',
    'profileTicketsDisplay', 'helpTicketsTop', 'unlockModalUserTicketsText', 'userTicketsDisplay',
    'headerTickets', 'statTicketsVal', 'streakTicketsVal', 'playerTicketsDisplay', 
    'lobbyTicketsDisplay', 'ticketBalance', 'manageModalTicketsDisplay', 'modalTicketsTotalText'
  ];
  ticketElements.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = t;
      else if (id === 'adminLiveTickets') el.textContent = `${ticketsFmt} 🎟️`;
      else el.textContent = ticketsFmt;
    }
  });

  try {
    document.querySelectorAll('.header-ticket-val, .ticket-value, [data-balance="tickets"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = t;
      else el.textContent = ticketsFmt;
    });
  } catch (e) {}

  // All known diamond DOM IDs across Quiz / Header / Home / Shop / Wallet / Profile / Help
  const diamondElements = [
    'hudDiamonds', 'userDiamondsDisplay', 'headerDiamondsDisplay', 'shopDiamondsDisplay',
    'shopDiamondsDisplayTop', 'walletDiamondsTop', 'profileDiamondsDisplay', 'helpDiamondsTop',
    'manageModalDiamondsDisplay', 'streakDiamondsVal', 'playerDiamondsDisplay', 'diamondBalance'
  ];
  diamondElements.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = d;
      else el.textContent = diamondsFmt;
    }
  });

  try {
    document.querySelectorAll('.header-diamond-val, .diamond-value, [data-balance="diamonds"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = d;
      else el.textContent = diamondsFmt;
    });
  } catch (e) {}

  // Task-page-only Bronze & Silver Coin balance elements (never rendered in global header pills)
  ['quizBannerBronzeVal', 'userBronzeCoinsDisplay', 'manageModalBronzeCoinsDisplay'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = bc;
      else el.textContent = bronzeFmt;
    }
  });
  try {
    document.querySelectorAll('.bronze-coin-value, [data-balance="bronze_coins"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = bc;
      else el.textContent = bronzeFmt;
    });
  } catch (e) {}

  ['storyBannerSilverVal', 'ultraProBannerSilverVal', 'userSilverCoinsDisplay', 'manageModalSilverCoinsDisplay'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      if (el.tagName === 'INPUT') el.value = sc;
      else el.textContent = silverFmt;
    }
  });
  try {
    document.querySelectorAll('.silver-coin-value, [data-balance="silver_coins"]').forEach(el => {
      if (el.tagName === 'INPUT') el.value = sc;
      else el.textContent = silverFmt;
    });
  } catch (e) {}

  try {
    if (typeof window.syncAllHeaderPlayerAvatars === 'function') {
      window.syncAllHeaderPlayerAvatars();
    }
    if (typeof window.syncUnifiedPlayerHeaderMeta === 'function') {
      window.syncUnifiedPlayerHeaderMeta();
    }
  } catch (e) {}
}
window.updateAllDomBalances = updateAllDomBalances;

// =============================================================================
// SHARED 3D BORDERLESS STICKER AVATAR SYSTEM
// =============================================================================
window.TAP_AVATARS = [
  { id: 'avatar-1.png', label: 'Ninja', fallbackEmoji: '⚡' },
  { id: 'avatar-2.png', label: 'Prince', fallbackEmoji: '👑' },
  { id: 'avatar-3.png', label: 'Fox', fallbackEmoji: '🦊' },
  { id: 'avatar-4.png', label: 'Lion', fallbackEmoji: '🦁' },
  { id: 'avatar-5.png', label: 'Robot', fallbackEmoji: '🤖' },
  { id: 'avatar-6.png', label: 'Gem', fallbackEmoji: '💎' },
  { id: 'avatar-7.png', label: 'Astronaut', fallbackEmoji: '🚀' },
  { id: 'avatar-8.png', label: 'Tiger', fallbackEmoji: '🐯' }
];

const AVATAR_LEGACY_MAP = {
  '⚡': 'avatar-1.png',
  '🥷': 'avatar-1.png',
  '🛡️': 'avatar-1.png',
  '👑': 'avatar-2.png',
  '💰': 'avatar-2.png',
  '🎁': 'avatar-2.png',
  '⭐': 'avatar-2.png',
  '🦊': 'avatar-3.png',
  '🦁': 'avatar-4.png',
  '🤖': 'avatar-5.png',
  '💻': 'avatar-5.png',
  '🎮': 'avatar-5.png',
  '💎': 'avatar-6.png',
  '🛍️': 'avatar-6.png',
  '🚀': 'avatar-7.png',
  '👤': 'avatar-7.png',
  '🐯': 'avatar-8.png',
  '🎯': 'avatar-8.png',
  '🔥': 'avatar-8.png'
};

window.resolvePlayerAvatarFile = function resolvePlayerAvatarFile(raw) {
  const s = String(raw || '').trim();
  const match = s.match(/avatar-([1-8])\.png/i);
  if (match) return `avatar-${match[1]}.png`;
  if (AVATAR_LEGACY_MAP[s]) return AVATAR_LEGACY_MAP[s];
  return 'avatar-1.png';
};

window.getPlayerAvatarSrc = function getPlayerAvatarSrc(raw, basePrefix) {
  const file = window.resolvePlayerAvatarFile(raw);
  let prefix = basePrefix;
  if (!prefix) {
    const isAdmin = typeof window !== 'undefined' && window.location && /\/admin(\/|$)/i.test(window.location.pathname || '');
    prefix = isAdmin ? '../frontend/assets/avatars/' : '../../assets/avatars/';
  }
  return `${prefix}${file}`;
};

const __preloadedAvatarUrls = new Set();
window.preloadPlayerAvatarSrc = function preloadPlayerAvatarSrc(src) {
  if (!src || typeof Image === 'undefined' || __preloadedAvatarUrls.has(src)) return;
  __preloadedAvatarUrls.add(src);
  try {
    const img = new Image();
    img.decoding = 'sync';
    img.src = src;
  } catch (e) {}
};

window.getPlayerAvatarImgHtml = function getPlayerAvatarImgHtml(raw, sizePx = 36, basePrefix = '') {
  const src = window.getPlayerAvatarSrc(raw, basePrefix);
  window.preloadPlayerAvatarSrc(src);
  const px = Number(sizePx) || 36;
  return `<img src="${src}" alt="Avatar" width="${px}" height="${px}" loading="eager" decoding="sync" fetchpriority="high" class="sticker-3d-avatar-img" style="width:${px}px;height:${px}px;object-fit:contain;display:block;background:transparent;border:none;border-radius:0;box-shadow:none;pointer-events:none;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.45));" />`;
};

window.renderPlayerAvatarEl = function renderPlayerAvatarEl(el, raw, sizePx = 36, basePrefix = '') {
  if (!el) return;
  const src = window.getPlayerAvatarSrc(raw, basePrefix);
  window.preloadPlayerAvatarSrc(src);
  const px = Number(sizePx) || 36;
  if (el.style.background !== 'transparent') el.style.background = 'transparent';
  if (el.style.border !== 'none') el.style.border = 'none';
  if (el.style.boxShadow !== 'none') el.style.boxShadow = 'none';
  if (el.style.borderRadius !== '0px' && el.style.borderRadius !== '0') el.style.borderRadius = '0';
  const curImg = typeof el.querySelector === 'function' ? el.querySelector('img.sticker-3d-avatar-img') : null;
  if (curImg) {
    if (curImg.getAttribute('src') !== src) curImg.setAttribute('src', src);
    if (curImg.style.width !== `${px}px`) {
      curImg.style.width = `${px}px`;
      curImg.style.height = `${px}px`;
    }
    return;
  }
  el.innerHTML = window.getPlayerAvatarImgHtml(raw, sizePx, basePrefix);
};

window.syncAllHeaderPlayerAvatars = function syncAllHeaderPlayerAvatars() {
  if (typeof document === 'undefined') return;
  const saved = (typeof localStorage !== 'undefined' ? localStorage.getItem('player_avatar') : '') || 'avatar-1.png';
  document.querySelectorAll('.user-avatar, #headerUserAvatar').forEach((el) => {
    if (!el || el.tagName === 'BUTTON' || (el.getAttribute('onclick') || '').includes('navigateBack')) return;
    if (el.closest && el.closest('#adminTopHeaderBar')) return;
    window.renderPlayerAvatarEl(el, saved, 34);
  });
};

window.injectUnifiedHeaderBarStyles = function injectUnifiedHeaderBarStyles() {
  if (typeof document === 'undefined' || !document.head || isAdminRoutePath()) return;
  if (document.getElementById('unifiedHeaderBarStyles')) return;
  const style = document.createElement('style');
  style.id = 'unifiedHeaderBarStyles';
  style.textContent = `
    .home-header:not(#adminTopHeaderBar) {
      display: flex !important;
      flex-wrap: nowrap !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 0.4rem !important;
      padding: 0.48rem 0.68rem !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-user,
    .home-header:not(#adminTopHeaderBar) .header-left {
      display: flex !important;
      align-items: center !important;
      gap: 0.42rem !important;
      min-width: 0 !important;
      flex: 1 1 auto !important;
    }
    .home-header:not(#adminTopHeaderBar) .user-avatar {
      width: 34px !important;
      height: 34px !important;
      flex-shrink: 0 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    .home-header:not(#adminTopHeaderBar) .user-avatar img.sticker-3d-avatar-img {
      width: 34px !important;
      height: 34px !important;
      object-fit: contain !important;
      display: block !important;
    }
    .home-header:not(#adminTopHeaderBar) .user-meta,
    .home-header:not(#adminTopHeaderBar) .header-title-wrap {
      min-width: 0 !important;
      display: flex !important;
      flex-direction: column !important;
      line-height: 1.15 !important;
    }
    .home-header:not(#adminTopHeaderBar) .user-name,
    .home-header:not(#adminTopHeaderBar) .header-title {
      font-size: 0.82rem !important;
      font-weight: 800 !important;
      color: #ffffff !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
    }
    .home-header:not(#adminTopHeaderBar) .user-level,
    .home-header:not(#adminTopHeaderBar) .header-subtitle {
      font-size: 0.6rem !important;
      font-weight: 800 !important;
      color: #38bdf8 !important;
      letter-spacing: 0.03em !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills {
      order: initial !important;
      flex: 0 0 auto !important;
      width: auto !important;
      display: flex !important;
      align-items: center !important;
      justify-content: flex-end !important;
      flex-wrap: nowrap !important;
      gap: 0.26rem !important;
      margin: 0 !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > .coin-pill,
    .home-header:not(#adminTopHeaderBar) .header-pills > .star-pill,
    .home-header:not(#adminTopHeaderBar) .header-pills > .streak-pill {
      flex: 0 0 auto !important;
      min-width: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 0.22rem !important;
      padding: 0.24rem 0.44rem !important;
      border-radius: 9999px !important;
      font-size: 0.72rem !important;
      font-weight: 800 !important;
      line-height: 1.1 !important;
      white-space: nowrap !important;
      background: rgba(10, 23, 56, 0.94) !important;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.06) !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > .coin-pill {
      border: 1px solid rgba(251, 191, 36, 0.55) !important;
      color: #fde047 !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > .star-pill {
      border: 1px solid rgba(250, 204, 21, 0.55) !important;
      color: #fef08a !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > .streak-pill {
      border: 1px solid rgba(249, 115, 22, 0.55) !important;
      color: #fed7aa !important;
    }
    .home-header:not(#adminTopHeaderBar) #btnProfileAdminAccess {
      order: 4 !important;
      flex: 0 0 auto !important;
      margin: 0 !important;
      padding: 0.22rem 0.38rem !important;
      font-size: 0.66rem !important;
      gap: 0.2rem !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > div img.ui-3d-sticker-sm,
    .home-header:not(#adminTopHeaderBar) .header-pills .streak-logo img {
      width: 15px !important;
      height: 15px !important;
      min-width: 15px !important;
      object-fit: contain !important;
      display: block !important;
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
      flex-shrink: 0 !important;
    }
    .home-header:not(#adminTopHeaderBar) .header-pills > div > span:not(.streak-logo):not(.streak-badge-dot) {
      white-space: nowrap !important;
    }
    #arcadePassHud .pass-header-pills {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      flex-wrap: nowrap !important;
      gap: 0.24rem !important;
      width: 100% !important;
    }
    #arcadePassHud .pass-header-pills > .pass-res-pill {
      flex: 1 1 0 !important;
      min-width: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 0.22rem !important;
      padding: 0.24rem 0.28rem !important;
      white-space: nowrap !important;
      overflow: hidden !important;
    }
    #arcadePassHud .pass-header-pills > .pass-res-pill > span:not(.streak-logo):not(.streak-badge-dot) {
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
    }
    .gbm-bal-card.tickets .gbm-bal-val { color: #e9d5ff; }
    .gbm-bal-card.diamonds .gbm-bal-val { color: #7dd3fc; }
  `;
  document.head.appendChild(style);
};

window.syncUnifiedPlayerHeaderMeta = function syncUnifiedPlayerHeaderMeta() {
  if (typeof document === 'undefined' || isAdminRoutePath()) return;

  window.injectUnifiedHeaderBarStyles();

  let playerName = 'Player';
  let passLevel = 0;
  try {
    const raw = (localStorage.getItem('player_username') || '').trim();
    if (raw) playerName = raw;
    passLevel = Math.max(0, parseInt(localStorage.getItem('task_pass_level') || '0', 10) || 0);
  } catch (e) {}

  document
    .querySelectorAll('#headerUserName, .home-header:not(#adminTopHeaderBar) .user-name:not(#pageCategoryTitle):not(#adminActivePageTitle)')
    .forEach((el) => {
      if (!el || (el.closest && el.closest('#adminTopHeaderBar'))) return;
      el.textContent = playerName;
    });

  const isPassPage = !!document.getElementById('arcadePassHud');
  const isTasksPage = !!document.getElementById('pageCategoryTitle');
  if (!isPassPage && !isTasksPage) {
    document.querySelectorAll('#headerUserLevel, #userRankDisplay').forEach((el) => {
      if (!el || (el.closest && el.closest('#adminTopHeaderBar'))) return;
      el.textContent = `PROFILE • LVL ${passLevel}`;
    });
  } else if (isPassPage) {
    document.querySelectorAll('#headerUserLevel').forEach((el) => {
      el.textContent = `PROFILE • LVL ${passLevel}`;
    });
  }

  if (typeof window.updateDailyStreakHeaderDisplays === 'function') {
    window.updateDailyStreakHeaderDisplays();
  } else {
    let dayNum = 1;
    try {
      const cnt = Math.max(0, parseInt(localStorage.getItem('task_daily_streak_count') || '0', 10) || 0);
      const last = localStorage.getItem('task_daily_streak_last_claim_date') || localStorage.getItem('task_daily_streak_last_date') || '';
      const d = new Date();
      const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      dayNum = last === todayStr ? Math.max(1, cnt) : Math.min(7, cnt + 1);
    } catch (e) {}
    document.querySelectorAll('#userStreakDisplay, .user-streak-display').forEach((el) => {
      if (el.closest && el.closest('#adminTopHeaderBar')) return;
      el.style.display = '';
      el.textContent = `Day ${dayNum}`;
    });
    document.querySelectorAll('#streakPill, .streak-pill').forEach((pill) => {
      if (pill.closest && pill.closest('#adminTopHeaderBar')) return;
      pill.style.display = '';
    });
  }
};

// Global Escape Key Listener for Dialog / Modal Dismissals
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.keyCode === 27) {
      const modalSelectors = [
        '#globalBalanceManagerModal',
        '#rewardedAdModalOverlay',
        '#taskPrizePopupOverlay',
        '#taskVerifyModalOverlay',
        '#taskUnlockModalOverlay',
        '#vipSubscriptionModal',
        '#buyModalOverlay',
        '#voucherModalOverlay',
        '#shopAdModal',
        '#taskPassRoadmapModalOverlay',
        '#activatePassModalOverlay',
        '#leaderboardUserEditModalOverlay',
        '#rollShopSheet',
        '#dailyStreakModalOverlay',
        '#dailyStreakModal',
        '#taskModalOverlay',
        '#userEditModalOverlay',
        '#withdrawCreateModalOverlay',
        '#withdrawApproveModalOverlay'
      ];
      modalSelectors.forEach(sel => {
        try {
          const el = document.querySelector(sel);
          if (el && (el.style.display !== 'none' || el.classList.contains('active'))) {
            el.style.display = 'none';
            el.classList.remove('active');
          }
        } catch(err) {}
      });

      try { if (typeof window.closeVerifyModal === 'function') window.closeVerifyModal(); } catch(err) {}
      try { if (typeof window.closeTaskPrizePopup === 'function') window.closeTaskPrizePopup(); } catch(err) {}
      try { if (typeof window.closeTaskUnlockModal === 'function') window.closeTaskUnlockModal(); } catch(err) {}
      try { if (typeof window.closeSubscriptionModal === 'function') window.closeSubscriptionModal(); } catch(err) {}
      try { if (typeof window.closeBuyModal === 'function') window.closeBuyModal(); } catch(err) {}
      try { if (typeof window.closeVoucherModal === 'function') window.closeVoucherModal(); } catch(err) {}
      try { if (typeof window.closeLeaderboardUserEditModal === 'function') window.closeLeaderboardUserEditModal(); } catch(err) {}
      try { if (typeof window.closeTaskPassRoadmapModal === 'function') window.closeTaskPassRoadmapModal(); } catch(err) {}
      try { if (typeof window.closeActivatePassModal === 'function') window.closeActivatePassModal(); } catch(err) {}
      try { if (typeof window.closeDailyStreakModal === 'function') window.closeDailyStreakModal(); } catch(err) {}
      try { if (typeof window.closeTaskModal === 'function') window.closeTaskModal(); } catch(err) {}
      try { if (typeof window.closeUserEditModal === 'function') window.closeUserEditModal(); } catch(err) {}
      try { if (typeof window.closeWithdrawCreateModal === 'function') window.closeWithdrawCreateModal(); } catch(err) {}
      try { if (typeof window.closeWithdrawApproveModal === 'function') window.closeWithdrawApproveModal(); } catch(err) {}
      try { if (typeof window.closeBalanceManageModal === 'function') window.closeBalanceManageModal(); } catch(err) {}
    }
  });
}

// Flag to prevent recursive cloud sync loops when updating from Firestore
let isInternalSync = false;
const rawSetItem = localStorage.setItem.bind(localStorage);

const CLOUD_STATE_SYNC_KEYS = new Set([
  'task_game_shop_unlocks',
  'task_daily_streak_count',
  'task_daily_streak_last_date',
  'task_daily_streak_penalty_date',
  'task_game_daily_streak_v2',
  'season_6_pass_activated',
  'season_battle_pass_claimed',
  'task_pass_level',
  'task_pass_total_completed',
  'task_pass_active_season_id',
  'task_pass_claim_all_used',
  'task_pass_claim_all_season_id',
  'task_pass_claim_all_at',
  'task_pass_claim_all_summary',
  'tap_empire_pass_history',
  'referral_star_milestones_claimed',
  'user_referral_code',
  'task_game_user_referral_code',
  'task_game_referrals_list',
  'task_referral_count',
  'user_support_tickets',
  'task_vip_pass_active',
  'tap_empire_vip_plan',
  'tap_empire_daily_progression',
  'tap_empire_category_daily_counts',
  'tap_empire_common_completed_ids',
  'tap_empire_story_completed_ids',
  'tap_empire_video_completed_ids',
  'tap_empire_silver_bundles_awarded',
  'tap_empire_star_unlocked_costs',
  'tap_empire_pro_group_state',
  'tap_empire_pending_prizes',
  'task_completed_tasks',
  'task_unlocked_tasks',
  'task_user_bronze_coins',
  'user_bronze_coins',
  'task_user_silver_coins',
  'user_silver_coins',
  'wallet_claimed_offers',
  'wallet_ultra_task_credits',
  'wallet_ultra_total_completed'
]);

// Auto-intercept localStorage.setItem for currency & progression keys to keep keys in sync and trigger cloud save
localStorage.setItem = function(key, val) {
  rawSetItem(key, val);
  if (isInternalSync) return;

  if (key === 'task_game_coins' || key === 'user_coins' || key === 'task_game_stars' || key === 'user_stars' || key === 'task_user_tickets' || key === 'user_tickets' || key === 'task_game_tickets' || key === 'task_user_diamonds' || key === 'user_diamonds' || key === 'task_user_bronze_coins' || key === 'user_bronze_coins' || key === 'task_user_silver_coins' || key === 'user_silver_coins') {
    isInternalSync = true;
    try {
      rawSetItem('tap_empire_local_mutation_at', String(Date.now()));
      if (key === 'task_game_coins') {
        rawSetItem('user_coins', val);
        rawSetItem('task_game_coins_alt', val);
      } else if (key === 'user_coins') {
        rawSetItem('task_game_coins', val);
        rawSetItem('task_game_coins_alt', val);
      } else if (key === 'task_game_stars') rawSetItem('user_stars', val);
      else if (key === 'user_stars') rawSetItem('task_game_stars', val);
      else if (key === 'task_user_tickets') {
        rawSetItem('user_tickets', val);
        rawSetItem('task_game_tickets', val);
      } else if (key === 'user_tickets') {
        rawSetItem('task_user_tickets', val);
        rawSetItem('task_game_tickets', val);
      } else if (key === 'task_game_tickets') {
        rawSetItem('task_user_tickets', val);
        rawSetItem('user_tickets', val);
      } else if (key === 'task_user_diamonds') {
        rawSetItem('user_diamonds', val);
      } else if (key === 'user_diamonds') {
        rawSetItem('task_user_diamonds', val);
      } else if (key === 'task_user_bronze_coins') {
        rawSetItem('user_bronze_coins', val);
      } else if (key === 'user_bronze_coins') {
        rawSetItem('task_user_bronze_coins', val);
      } else if (key === 'task_user_silver_coins') {
        rawSetItem('user_silver_coins', val);
      } else if (key === 'user_silver_coins') {
        rawSetItem('task_user_silver_coins', val);
      }
    } catch (e) {}
    isInternalSync = false;

    updateAllDomBalances();
    // Debounced cloud profile save on currency mutation (prevents write storms)
    scheduleCloudBalanceSync(800);

    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: 'BALANCES_UPDATED', key, val, timestamp: Date.now() });
      ch.close();
    } catch (e) {}

    window.dispatchEvent(new CustomEvent('balance:changed', {
      detail: {
        coins: parseInt(localStorage.getItem('task_game_coins') || '0', 10),
        stars: parseInt(localStorage.getItem('task_game_stars') || '0', 10),
        tickets: parseInt(localStorage.getItem('task_user_tickets') || localStorage.getItem('user_tickets') || localStorage.getItem('task_game_tickets') || '0', 10),
        diamonds: parseInt(localStorage.getItem('task_user_diamonds') || localStorage.getItem('user_diamonds') || '0', 10),
        key,
        val
      }
    }));
  } else if (CLOUD_STATE_SYNC_KEYS.has(key)) {
    rawSetItem('tap_empire_local_mutation_at', String(Date.now()));
    scheduleCloudBalanceSync(800);
  }
};

/**
 * Save current user profile & balances to Firestore & RTDB (users/{uid})
 */
async function saveCurrentProfileToFirestore(userInstance = null) {
  if (!db && !rtdb) return false;
  if (isBrowserOffline()) return false;
  if (_pendingTxLocks.size > 0) return false;
  if (auth && !auth.currentUser) {
    await ensureFirebaseAuthReady(2500);
  }
  if (_pendingTxLocks.size > 0) return false;
  const currentUser = userInstance || (auth ? auth.currentUser : null);
  const uid = currentUser && !currentUser.isAnonymous ? currentUser.uid : getEffectivePlayerUid();
  if (!uid) return false;

  try {
    const coinsRaw = localStorage.getItem('task_game_coins') || localStorage.getItem('user_coins') || '0';
    const starsRaw = localStorage.getItem('task_game_stars') || localStorage.getItem('user_stars') || '0';
    const ticketsRaw = localStorage.getItem('task_user_tickets') || localStorage.getItem('user_tickets') || localStorage.getItem('task_game_tickets') || '0';
    const diamondsRaw = localStorage.getItem('task_user_diamonds') || localStorage.getItem('user_diamonds') || '0';
    const bronzeRaw = localStorage.getItem('task_user_bronze_coins') || localStorage.getItem('user_bronze_coins') || '0';
    const silverRaw = localStorage.getItem('task_user_silver_coins') || localStorage.getItem('user_silver_coins') || '0';
    const tasksRaw = localStorage.getItem('completed_tasks_count') || localStorage.getItem('task_game_total_tasks_completed') || '0';
    const eventTasksRaw = localStorage.getItem('task_game_event_tasks_count') || localStorage.getItem('task_game_event_tasks') || '0';
    const adsRaw = localStorage.getItem('ads_watched_count') || localStorage.getItem('task_game_ads_watched_count') || '0';
    const passLevelRaw = localStorage.getItem('task_pass_level') || '0';
    const passTotalRaw = localStorage.getItem('task_pass_total_completed') || '0';

    const coins = parseInt(coinsRaw, 10);
    const stars = parseInt(starsRaw, 10);
    const tickets = parseInt(ticketsRaw, 10);
    const diamonds = parseInt(diamondsRaw, 10);
    const bronzeCoins = bronzeRaw === null || bronzeRaw === undefined || bronzeRaw === '' ? NaN : Math.round((parseFloat(bronzeRaw) || 0) * 100) / 100;
    const silverCoins = parseInt(silverRaw, 10);
    const tasksCompleted = parseInt(tasksRaw, 10);
    const eventTasks = parseInt(eventTasksRaw, 10);
    const adsWatched = parseInt(adsRaw, 10);
    const passLevel = parseInt(passLevelRaw, 10);
    const passTotalCompleted = parseInt(passTotalRaw, 10);
    const displayName = localStorage.getItem('player_username') || (currentUser ? currentUser.displayName : 'Player');
    const avatar = localStorage.getItem('player_avatar') || 'avatar-1.png';
    const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
    let email = currentUser && currentUser.email ? currentUser.email : (localStorage.getItem('player_email') || '');
    if (!email || !email.includes('@')) {
      email = `${String(uid).replace(/[^a-zA-Z0-9]/g, '')}@player.app`;
    }

    const safeJson = (k) => {
      try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; }
    };

    const saveTs = Math.max(Date.now(), parseInt(localStorage.getItem('tap_empire_local_mutation_at') || '0', 10) || 0);
    const userPayload = {
      uid: String(uid),
      id: String(uid),
      ownerAuthUid: authUid || String(uid),
      email: email,
      displayName: displayName,
      name: displayName,
      displayNameLower: String(displayName || '').trim().toLowerCase(),
      avatar: avatar,
      coins: isNaN(coins) ? 0 : Math.max(0, coins),
      stars: isNaN(stars) ? 0 : Math.max(0, stars),
      tickets: isNaN(tickets) ? 0 : Math.max(0, tickets),
      diamonds: isNaN(diamonds) ? 0 : Math.max(0, diamonds),
      bronzeCoins: isNaN(bronzeCoins) ? 0 : Math.max(0, bronzeCoins),
      silverCoins: isNaN(silverCoins) ? 0 : Math.max(0, silverCoins),
      silverBundlesAwarded: Math.max(0, parseInt(localStorage.getItem('tap_empire_silver_bundles_awarded') || '0', 10) || 0),
      ultraCredits: Math.max(0, parseInt(localStorage.getItem('wallet_ultra_task_credits') || '0', 10) || 0),
      ultraTotalCompleted: Math.max(0, parseInt(localStorage.getItem('wallet_ultra_total_completed') || '0', 10) || 0),
      claimedWalletOffers: safeJson('wallet_claimed_offers') || {},
      tasksCompleted: isNaN(tasksCompleted) ? 0 : Math.max(0, tasksCompleted),
      totalTasks: isNaN(tasksCompleted) ? 0 : Math.max(0, tasksCompleted),
      eventTasks: isNaN(eventTasks) ? 0 : Math.max(0, eventTasks),
      passLevel: isNaN(passLevel) ? 0 : Math.max(0, Math.min(500, passLevel)),
      passTotalCompleted: isNaN(passTotalCompleted) ? 0 : Math.max(0, passTotalCompleted),
      adsWatched: isNaN(adsWatched) ? 0 : Math.max(0, adsWatched),
      completedTasks: safeJson('task_completed_tasks') || {},
      unlockedTasks: safeJson('task_unlocked_tasks') || {},
      commonCompletedIds: safeJson('tap_empire_common_completed_ids') || {},
      storyCompletedIds: safeJson('tap_empire_story_completed_ids') || [],
      videoCompletedIds: safeJson('tap_empire_video_completed_ids') || [],
      starUnlockedCosts: safeJson('tap_empire_star_unlocked_costs') || {},
      proGroupState: safeJson('tap_empire_pro_group_state') || {},
      pendingPrizes: safeJson('tap_empire_pending_prizes') || {},
      dailyStreak: safeJson('task_game_daily_streak_v2') || {},
      dailyStreakCount: Math.max(0, parseInt(localStorage.getItem('task_daily_streak_count') || '0', 10) || 0),
      dailyStreakLastDate: String(localStorage.getItem('task_daily_streak_last_date') || ''),
      dailyStreakPenaltyDate: String(localStorage.getItem('task_daily_streak_penalty_date') || ''),
      dailyProgression: safeJson('tap_empire_daily_progression') || {},
      vipPlan: safeJson('tap_empire_vip_plan') || null,
      vipPassActive: localStorage.getItem('task_vip_pass_active') === 'true',
      categoryDailyCounts: safeJson('tap_empire_category_daily_counts') || {},
      shopUnlocks: safeJson('task_game_shop_unlocks') || {},
      passSeasonId: Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1),
      passActivated: localStorage.getItem('season_6_pass_activated') === 'true',
      passClaimed: safeJson('season_battle_pass_claimed') || {},
      passClaimAllUsed: localStorage.getItem('task_pass_claim_all_used') === 'true',
      passClaimAllSeasonId: Math.max(0, parseInt(localStorage.getItem('task_pass_claim_all_season_id') || '0', 10) || 0),
      passClaimAllAt: Math.max(0, parseInt(localStorage.getItem('task_pass_claim_all_at') || '0', 10) || 0),
      passClaimAllSummary: safeJson('task_pass_claim_all_summary') || null,
      passHistory: safeJson('tap_empire_pass_history') || {},
      referralMilestonesClaimed: safeJson('referral_star_milestones_claimed') || {},
      userReferralCode: String(localStorage.getItem('user_referral_code') || localStorage.getItem('task_game_user_referral_code') || ''),
      referralsList: safeJson('task_game_referrals_list') || [],
      referralCount: Math.max(0, parseInt(localStorage.getItem('task_referral_count') || '0', 10) || 0),
      supportTickets: safeJson('user_support_tickets') || [],
      gameStats: {
        gamesPlayed: parseInt(localStorage.getItem('task_games_played') || '0', 10),
        coinsWonToday: parseInt(localStorage.getItem('task_coins_won_today') || '0', 10),
        winStreak: parseInt(localStorage.getItem('task_win_streak') || '0', 10)
      },
      balanceUpdatedAt: saveTs,
      updatedAt: saveTs
    };

    if (_pendingTxLocks.size > 0 || isBrowserOffline()) return false;

    const writeJobs = [];
    if (db && !isFirestoreQuotaBlocked()) {
      const userRef = doc(db, 'users', String(uid));
      writeJobs.push(withFirestoreWriteTimeout(setDoc(userRef, userPayload, { merge: true }), 2500));
    }

    if (rtdb) {
      writeJobs.push(withRtdbWriteTimeout(update(ref(rtdb, 'users/' + String(uid)), userPayload), 2500));
    }

    if (!writeJobs.length) return false;
    const results = await Promise.all(writeJobs);
    return results.some(Boolean);
  } catch (err) {
    markFirestoreQuotaBlocked(err);
    console.warn("[Firebase] Could not save profile to cloud:", err.message);
    return false;
  }
}

let _lastUserCloudAppliedAt = 0;

function applyIncomingUserCloudData(data, { forceBalanceEvents = false } = {}) {
  if (!data || typeof data !== 'object') return false;
  const incomingUpdatedAt = Number(data.updatedAt || data.lastActive || 0) || 0;
  const localLastReset = parseInt(localStorage.getItem('task_game_last_reset_at') || '0', 10) || 0;
  const isResetNewer = !!(data.resetAt && Number(data.resetAt) > localLastReset);

  if (isResetNewer) {
    resetLocalPlayerSessionKeys();
    rawSetItem('task_game_last_reset_at', String(data.resetAt));
    rawSetItem('tap_empire_local_mutation_at', String(data.resetAt));
  } else {
    if (_pendingTxLocks.size > 0) {
      return false;
    }
    if (_lastUserCloudAppliedAt > 0 && incomingUpdatedAt > 0 && incomingUpdatedAt + 500 < _lastUserCloudAppliedAt) {
      return false;
    }
    const localMutAt = parseInt(localStorage.getItem('tap_empire_local_mutation_at') || '0', 10) || 0;
    if (localMutAt > 0 && !incomingUpdatedAt) {
      scheduleCloudBalanceSync(150);
      return false;
    }
    if (localMutAt > 0 && incomingUpdatedAt > 0 && incomingUpdatedAt <= localMutAt) {
      // Cloud snapshot is older than local unsynced earn/spend: push local up cleanly instead of reverting!
      scheduleCloudBalanceSync(150);
      return false;
    }
  }
  if (incomingUpdatedAt > _lastUserCloudAppliedAt) {
    _lastUserCloudAppliedAt = incomingUpdatedAt;
  }

  let changed = forceBalanceEvents;
  const currentCoins = parseInt(localStorage.getItem('task_game_coins') || '0', 10) || 0;
  const currentStars = parseInt(localStorage.getItem('task_game_stars') || '0', 10) || 0;
  const currentTickets = parseInt(localStorage.getItem('task_user_tickets') || '0', 10) || 0;
  const currentDiamonds = parseInt(localStorage.getItem('task_user_diamonds') || '0', 10) || 0;
  const currentBronze = parseInt(localStorage.getItem('task_user_bronze_coins') || '0', 10) || 0;
  const currentSilver = parseInt(localStorage.getItem('task_user_silver_coins') || '0', 10) || 0;

  const parseLocalObj = (k) => {
    try { const r = JSON.parse(localStorage.getItem(k) || '{}'); return (r && typeof r === 'object') ? r : {}; } catch (e) { return {}; }
  };

  const incomingBalTs = Number(data.balanceUpdatedAt || data.updatedAt || 0) || 0;
  const localMutAtSnapshot = parseInt(localStorage.getItem('tap_empire_local_mutation_at') || '0', 10) || 0;
  const canApplyCurrency = isResetNewer || (localMutAtSnapshot === 0 && forceBalanceEvents) || (incomingBalTs > localMutAtSnapshot);

  isInternalSync = true;
  try {
    if (canApplyCurrency && typeof data.coins === 'number') {
      if (data.coins !== currentCoins) changed = true;
      rawSetItem('task_game_coins', data.coins.toString());
      rawSetItem('user_coins', data.coins.toString());
      rawSetItem('task_game_coins_alt', data.coins.toString());
    }
    if (canApplyCurrency && typeof data.stars === 'number') {
      if (data.stars !== currentStars) changed = true;
      rawSetItem('task_game_stars', data.stars.toString());
      rawSetItem('user_stars', data.stars.toString());
    }
    if (canApplyCurrency && typeof data.tickets === 'number') {
      if (data.tickets !== currentTickets) changed = true;
      rawSetItem('task_user_tickets', data.tickets.toString());
      rawSetItem('user_tickets', data.tickets.toString());
      rawSetItem('task_game_tickets', data.tickets.toString());
    }
    if (canApplyCurrency && typeof data.diamonds === 'number') {
      if (data.diamonds !== currentDiamonds) changed = true;
      rawSetItem('task_user_diamonds', data.diamonds.toString());
      rawSetItem('user_diamonds', data.diamonds.toString());
    }
    if (canApplyCurrency && typeof data.bronzeCoins === 'number') {
      if (data.bronzeCoins !== currentBronze) changed = true;
      rawSetItem('task_user_bronze_coins', data.bronzeCoins.toString());
      rawSetItem('user_bronze_coins', data.bronzeCoins.toString());
    }
    if (canApplyCurrency && typeof data.silverCoins === 'number') {
      if (data.silverCoins !== currentSilver) changed = true;
      rawSetItem('task_user_silver_coins', data.silverCoins.toString());
      rawSetItem('user_silver_coins', data.silverCoins.toString());
    }
    if (typeof data.silverBundlesAwarded === 'number') {
      const localBundles = parseInt(localStorage.getItem('tap_empire_silver_bundles_awarded') || '0', 10) || 0;
      const mergedBundles = isResetNewer ? data.silverBundlesAwarded : Math.max(localBundles, data.silverBundlesAwarded);
      rawSetItem('tap_empire_silver_bundles_awarded', String(Math.max(0, mergedBundles)));
    }
    if (data.completedTasks && typeof data.completedTasks === 'object') {
      const mergedDone = isResetNewer ? data.completedTasks : { ...parseLocalObj('task_completed_tasks'), ...data.completedTasks };
      rawSetItem('task_completed_tasks', JSON.stringify(mergedDone));
      rawSetItem('task_game_completed_tasks', JSON.stringify(mergedDone));
    }
    if (data.unlockedTasks && typeof data.unlockedTasks === 'object') {
      const mergedUnlocked = isResetNewer ? data.unlockedTasks : { ...parseLocalObj('task_unlocked_tasks'), ...data.unlockedTasks };
      rawSetItem('task_unlocked_tasks', JSON.stringify(mergedUnlocked));
    }
    if (data.commonCompletedIds && typeof data.commonCompletedIds === 'object') {
      const mergedCommon = isResetNewer ? data.commonCompletedIds : { ...parseLocalObj('tap_empire_common_completed_ids'), ...data.commonCompletedIds };
      rawSetItem('tap_empire_common_completed_ids', JSON.stringify(mergedCommon));
    }
    if (Array.isArray(data.storyCompletedIds)) {
      let localStory = [];
      try { const p = JSON.parse(localStorage.getItem('tap_empire_story_completed_ids') || '[]'); if (Array.isArray(p)) localStory = p; } catch (e) {}
      const mergedStory = isResetNewer ? data.storyCompletedIds : [...new Set([...localStory, ...data.storyCompletedIds])];
      rawSetItem('tap_empire_story_completed_ids', JSON.stringify(mergedStory));
    }
    if (Array.isArray(data.videoCompletedIds)) {
      let localVideo = [];
      try { const p = JSON.parse(localStorage.getItem('tap_empire_video_completed_ids') || '[]'); if (Array.isArray(p)) localVideo = p; } catch (e) {}
      const mergedVideo = isResetNewer ? data.videoCompletedIds : [...new Set([...localVideo, ...data.videoCompletedIds])];
      rawSetItem('tap_empire_video_completed_ids', JSON.stringify(mergedVideo));
    }
    if (data.starUnlockedCosts && typeof data.starUnlockedCosts === 'object') {
      rawSetItem('tap_empire_star_unlocked_costs', JSON.stringify(data.starUnlockedCosts));
    }
    if (data.proGroupState && typeof data.proGroupState === 'object') {
      rawSetItem('tap_empire_pro_group_state', JSON.stringify(data.proGroupState));
    }
    if (data.dailyStreak && typeof data.dailyStreak === 'object' && Object.keys(data.dailyStreak).length > 0) {
      rawSetItem('task_game_daily_streak_v2', JSON.stringify(data.dailyStreak));
    }
    if (data.dailyProgression && typeof data.dailyProgression === 'object') {
      rawSetItem('tap_empire_daily_progression', JSON.stringify(data.dailyProgression));
    }
    if (data.vipPlan && typeof data.vipPlan === 'object') {
      rawSetItem('tap_empire_vip_plan', JSON.stringify(data.vipPlan));
    }
    if (data.categoryDailyCounts && typeof data.categoryDailyCounts === 'object') {
      rawSetItem('tap_empire_category_daily_counts', JSON.stringify(data.categoryDailyCounts));
    }
    if (typeof data.ultraCredits === 'number') {
      rawSetItem('wallet_ultra_task_credits', String(Math.max(0, data.ultraCredits)));
      changed = true;
    }
    if (typeof data.ultraTotalCompleted === 'number') {
      rawSetItem('wallet_ultra_total_completed', String(Math.max(0, data.ultraTotalCompleted)));
    }
    if (data.claimedWalletOffers && typeof data.claimedWalletOffers === 'object') {
      const mergedWalletOffers = isResetNewer ? data.claimedWalletOffers : { ...parseLocalObj('wallet_claimed_offers'), ...data.claimedWalletOffers };
      rawSetItem('wallet_claimed_offers', JSON.stringify(mergedWalletOffers));
      if (mergedWalletOffers.one_time_offer) {
        rawSetItem('wallet_one_time_offer_claimed', 'true');
      }
      changed = true;
    }
    const resolvedTasksComp = typeof data.tasksCompleted === 'number' ? data.tasksCompleted : data.totalTasks;
    if (typeof resolvedTasksComp === 'number') {
      rawSetItem('completed_tasks_count', resolvedTasksComp.toString());
      rawSetItem('task_game_total_tasks_completed', resolvedTasksComp.toString());
    }
    if (typeof data.eventTasks === 'number') {
      rawSetItem('task_game_event_tasks_count', data.eventTasks.toString());
      rawSetItem('task_game_event_tasks', data.eventTasks.toString());
    }
    if (typeof data.passLevel === 'number') {
      rawSetItem('task_pass_level', String(Math.max(0, Math.min(500, data.passLevel))));
    }
    if (typeof data.passTotalCompleted === 'number') {
      rawSetItem('task_pass_total_completed', String(Math.max(0, data.passTotalCompleted)));
    }
    if (typeof data.adsWatched === 'number') {
      rawSetItem('ads_watched_count', data.adsWatched.toString());
      rawSetItem('task_game_ads_watched_count', data.adsWatched.toString());
    }
    if (data.displayName && data.displayName !== 'Player') {
      rawSetItem('player_username', data.displayName);
    }
    if (data.avatar) {
      rawSetItem('player_avatar', data.avatar);
    }
    if (typeof data.vipPassActive === 'boolean') {
      rawSetItem('task_vip_pass_active', data.vipPassActive ? 'true' : 'false');
    }
    if (data.shopUnlocks && typeof data.shopUnlocks === 'object') {
      rawSetItem('task_game_shop_unlocks', JSON.stringify(data.shopUnlocks));
      changed = true;
    }
    if (typeof data.passSeasonId === 'number' && data.passSeasonId >= 1) {
      const localSeasonId = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
      if (data.passSeasonId > localSeasonId) {
        rawSetItem('task_pass_active_season_id', String(data.passSeasonId));
        changed = true;
      }
    }
    if (typeof data.passActivated === 'boolean') {
      rawSetItem('season_6_pass_activated', data.passActivated ? 'true' : 'false');
      changed = true;
    }
    if (data.passClaimed && typeof data.passClaimed === 'object') {
      const mergedPassClaimed = isResetNewer ? data.passClaimed : { ...parseLocalObj('season_battle_pass_claimed'), ...data.passClaimed };
      rawSetItem('season_battle_pass_claimed', JSON.stringify(mergedPassClaimed));
      changed = true;
    }
    if (typeof data.passClaimAllUsed === 'boolean') {
      const curUsed = localStorage.getItem('task_pass_claim_all_used') === 'true';
      const nextUsed = isResetNewer ? data.passClaimAllUsed : (curUsed || data.passClaimAllUsed);
      rawSetItem('task_pass_claim_all_used', nextUsed ? 'true' : 'false');
      changed = true;
    }
    if (typeof data.passClaimAllSeasonId === 'number' && data.passClaimAllSeasonId >= 0) {
      rawSetItem('task_pass_claim_all_season_id', String(data.passClaimAllSeasonId));
    }
    if (typeof data.passClaimAllAt === 'number' && data.passClaimAllAt >= 0) {
      rawSetItem('task_pass_claim_all_at', String(data.passClaimAllAt));
    }
    if (data.passClaimAllSummary && typeof data.passClaimAllSummary === 'object') {
      rawSetItem('task_pass_claim_all_summary', JSON.stringify(data.passClaimAllSummary));
    }
    if (data.passHistory && typeof data.passHistory === 'object') {
      const mergedHist = isResetNewer ? data.passHistory : { ...parseLocalObj('tap_empire_pass_history'), ...data.passHistory };
      rawSetItem('tap_empire_pass_history', JSON.stringify(mergedHist));
    }
    if (data.pendingPrizes && typeof data.pendingPrizes === 'object') {
      rawSetItem('tap_empire_pending_prizes', JSON.stringify(data.pendingPrizes));
      changed = true;
    }
    if (typeof data.dailyStreakCount === 'number') {
      const syncedStreakStr = String(Math.max(0, data.dailyStreakCount));
      rawSetItem('task_daily_streak_count', syncedStreakStr);
      rawSetItem('task_game_streak_days', syncedStreakStr);
      rawSetItem('user_streak_days', syncedStreakStr);
    }
    if (typeof data.dailyStreakLastDate === 'string' && data.dailyStreakLastDate) {
      rawSetItem('task_daily_streak_last_date', data.dailyStreakLastDate);
    }
    if (typeof data.dailyStreakPenaltyDate === 'string' && data.dailyStreakPenaltyDate) {
      rawSetItem('task_daily_streak_penalty_date', data.dailyStreakPenaltyDate);
    }
    if (data.referralMilestonesClaimed && typeof data.referralMilestonesClaimed === 'object') {
      rawSetItem('referral_star_milestones_claimed', JSON.stringify(data.referralMilestonesClaimed));
    }
    if (typeof data.userReferralCode === 'string' && data.userReferralCode) {
      rawSetItem('user_referral_code', data.userReferralCode);
      rawSetItem('task_game_user_referral_code', data.userReferralCode);
    }
    if (Array.isArray(data.referralsList) && data.referralsList.length > 0) {
      rawSetItem('task_game_referrals_list', JSON.stringify(data.referralsList));
    }
    if (typeof data.referralCount === 'number') {
      rawSetItem('task_referral_count', String(Math.max(0, data.referralCount)));
    }
    if (Array.isArray(data.supportTickets) && data.supportTickets.length > 0) {
      rawSetItem('user_support_tickets', JSON.stringify(data.supportTickets));
    }
    if (data.sunflowerState) {
      rawSetItem('sunflower_game_state', typeof data.sunflowerState === 'string' ? data.sunflowerState : JSON.stringify(data.sunflowerState));
    }
    if (data.honeyBeeState) {
      rawSetItem('honeybee_game_state', typeof data.honeyBeeState === 'string' ? data.honeyBeeState : JSON.stringify(data.honeyBeeState));
    }
    if (data.gameStats) {
      if (typeof data.gameStats.gamesPlayed === 'number') rawSetItem('task_games_played', data.gameStats.gamesPlayed.toString());
      if (typeof data.gameStats.coinsWonToday === 'number') rawSetItem('task_coins_won_today', data.gameStats.coinsWonToday.toString());
      if (typeof data.gameStats.winStreak === 'number') rawSetItem('task_win_streak', data.gameStats.winStreak.toString());
    }
  } finally {
    isInternalSync = false;
  }

  updateAllDomBalances();

  window.dispatchEvent(new CustomEvent('streak:updated', { detail: { streak: parseInt(localStorage.getItem('task_daily_streak_count') || '0', 10) || 0 } }));
  window.dispatchEvent(new CustomEvent('profile:cloudSynced', { detail: data }));

  if (changed) {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: 'COINS_SYNCED', timestamp: Date.now() });
      ch.close();
    } catch (e) {}

    const nextCoins = typeof data.coins === 'number' ? data.coins : currentCoins;
    const nextStars = typeof data.stars === 'number' ? data.stars : currentStars;
    const nextTickets = typeof data.tickets === 'number' ? data.tickets : currentTickets;
    const nextDiamonds = typeof data.diamonds === 'number' ? data.diamonds : currentDiamonds;

    if (forceBalanceEvents) {
      window.dispatchEvent(new CustomEvent('balance:synced', {
        detail: { coins: nextCoins, stars: nextStars, tickets: nextTickets, diamonds: nextDiamonds }
      }));
    }
    window.dispatchEvent(new CustomEvent('balance:changed', {
      detail: { coins: nextCoins, stars: nextStars, tickets: nextTickets, diamonds: nextDiamonds }
    }));
  }
  return true;
}

/**
 * Fetch latest balances and stats from Firestore + RTDB fallback on page open
 */
async function initCloudBalances(targetUid = null) {
  if (!db && !rtdb) return null;
  if (auth && !auth.currentUser) {
    await ensureFirebaseAuthReady(2500);
  }
  const uid = targetUid || getEffectivePlayerUid();
  if (!uid) return null;

  try {
    const fsPromise = (db && !isFirestoreQuotaBlocked())
      ? withCloudTimeout(getDoc(doc(db, 'users', String(uid))), null, 2500)
          .then((snap) => (snap && snap.exists && snap.exists()) ? (snap.data() || null) : null)
          .catch((fsErr) => { markFirestoreQuotaBlocked(fsErr); return null; })
      : Promise.resolve(null);

    const rtPromise = rtdb
      ? withCloudTimeout(get(ref(rtdb, 'users/' + String(uid))), null, 2500)
          .then((rSnap) => (rSnap && rSnap.exists && rSnap.exists()) ? (rSnap.val() || null) : null)
          .catch(() => null)
      : Promise.resolve(null);

    const [fsData, rtData] = await Promise.all([fsPromise, rtPromise]);

    let bestData = fsData;
    if (!bestData && rtData) {
      bestData = rtData;
    } else if (fsData && rtData && Number(rtData.updatedAt || 0) > Number(fsData.updatedAt || 0)) {
      bestData = { ...fsData, ...rtData };
    }

    if (bestData) {
      applyIncomingUserCloudData(bestData, { forceBalanceEvents: true });
      if (db && !isFirestoreQuotaBlocked()) {
        try {
          setDoc(doc(db, 'users', String(uid)), { lastActive: Date.now() }, { merge: true }).catch(() => {});
        } catch (e) {}
      }
      return bestData;
    } else {
      await saveCurrentProfileToFirestore();
      return null;
    }
  } catch (err) {
    console.warn("[Firebase Cloud] Balance fetch note:", err.message);
    return null;
  }
}

let userDocUnsubscribe = null;
let userRtdbUnsubscribe = null;
/**
 * Dual Real-time listener for current user's profile in BOTH Firestore AND RTDB
 */
const _cloudProfileCreatedUids = new Set();
let _userSyncGeneration = 0;
function startRealtimeUserSync(targetUid = null) {
  if (!db && !rtdb) return null;
  const uid = targetUid || getEffectivePlayerUid();
  if (!uid) return null;

  const syncGen = ++_userSyncGeneration;
  let cancelled = false;

  if (userDocUnsubscribe) {
    try { userDocUnsubscribe(); } catch (e) {}
    userDocUnsubscribe = null;
  }
  if (userRtdbUnsubscribe) {
    try { userRtdbUnsubscribe(); } catch (e) {}
    userRtdbUnsubscribe = null;
  }

  const attachListeners = async () => {
    const authUser = (auth && auth.currentUser && auth.currentUser.uid)
      ? auth.currentUser
      : await ensureFirebaseAuthReady(2500);
    if (cancelled || syncGen !== _userSyncGeneration || !authUser || !authUser.uid) return;

    if (db && !isFirestoreQuotaBlocked()) {
      try {
        const userRef = doc(db, 'users', String(uid));
        userDocUnsubscribe = onSnapshot(userRef, (docSnap) => {
          if (docSnap.exists()) {
            applyIncomingUserCloudData(docSnap.data() || {});
          } else if (!_cloudProfileCreatedUids.has(String(uid))) {
            _cloudProfileCreatedUids.add(String(uid));
            saveCurrentProfileToFirestore();
          }
        }, (err) => {
          markFirestoreQuotaBlocked(err);
          console.log("[Firebase] User Firestore sync running in fallback mode.");
        });
      } catch (e) {}
    }

    if (rtdb) {
      try {
        userRtdbUnsubscribe = onValue(ref(rtdb, 'users/' + String(uid)), (snap) => {
          if (snap.exists()) {
            applyIncomingUserCloudData(snap.val() || {});
          }
        }, () => {});
      } catch (e) {}
    }
  };

  attachListeners();

  return () => {
    cancelled = true;
    if (typeof userDocUnsubscribe === 'function') { try { userDocUnsubscribe(); } catch (e) {} }
    if (typeof userRtdbUnsubscribe === 'function') { try { userRtdbUnsubscribe(); } catch (e) {} }
  };
}

// Debounced auto-sync when local balances change
let cloudBalanceTimer = null;
function scheduleCloudBalanceSync(delay = 350) {
  if (cloudBalanceTimer) clearTimeout(cloudBalanceTimer);
  cloudBalanceTimer = setTimeout(() => {
    saveCurrentProfileToFirestore();
  }, delay);
}

// Global FirebaseSync currency management engine for all games & pages
const firebaseSync = {
  get db() { return db; },
  get rtdb() { return rtdb; },
  get auth() { return auth; },
  get userId() { return getEffectivePlayerUid(); },
  get database() {
    return {
      ref: (path) => ({
        set: async (data) => {
          if (isBrowserOffline()) return false;
          const uid = getEffectivePlayerUid();
          const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : uid;
          const cleanSub = String(path || 'state').replace(/^\/+|\/+$/g, '');
          const cleanFsId = `${uid}_${cleanSub.replace(/\//g, '_')}`;
          const jobs = [];
          if (db && !isFirestoreQuotaBlocked()) {
            jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'players_data', cleanFsId), {
              data,
              userId: uid,
              ownerAuthUid: authUid,
              updatedAt: Date.now()
            }, { merge: true }), 2500));
          }
          if (rtdb) {
            jobs.push(withRtdbWriteTimeout(set(ref(rtdb, `players_data/${uid}/${cleanSub}`), {
              data,
              ownerAuthUid: authUid,
              updatedAt: Date.now()
            }), 2500));
          }
          if (!jobs.length) return false;
          const results = await Promise.all(jobs);
          return results.some(Boolean);
        }
      })
    };
  },
  getCoins() {
    return parseInt(localStorage.getItem('task_game_coins') || localStorage.getItem('user_coins') || '0', 10);
  },
  getStars() {
    return parseInt(localStorage.getItem('task_game_stars') || localStorage.getItem('user_stars') || '0', 10);
  },
  setCoins(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('task_game_coins', num.toString());
    localStorage.setItem('user_coins', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  setStars(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('task_game_stars', num.toString());
    localStorage.setItem('user_stars', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  addCoins(amount, reason = 'win') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getCoins();
    const next = current + amt;
    this.setCoins(next);
    console.log(`%c[Firebase Sync] +${amt} Coins added (${reason}). Total: ${next}`, "color: #10b981; font-weight: bold;");
    return next;
  },
  subtractCoins(amount, reason = 'spend') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getCoins();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('coins', amt, current);
      }
      return false;
    }
    const next = Math.max(0, current - amt);
    this.setCoins(next);
    console.log(`%c[Firebase Sync] -${amt} Coins deducted (${reason}). Remaining: ${next}`, "color: #f59e0b; font-weight: bold;");
    return next;
  },
  addStars(amount, reason = 'win') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getStars();
    const next = current + amt;
    this.setStars(next);
    console.log(`%c[Firebase Sync] +${amt} Stars added (${reason}). Total: ${next}`, "color: #10b981; font-weight: bold;");
    return next;
  },
  subtractStars(amount, reason = 'spend') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getStars();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('stars', amt, current);
      }
      return false;
    }
    const next = Math.max(0, current - amt);
    this.setStars(next);
    console.log(`%c[Firebase Sync] -${amt} Stars deducted (${reason}). Remaining: ${next}`, "color: #f59e0b; font-weight: bold;");
    return next;
  },
  getTickets() {
    return parseInt(localStorage.getItem('task_user_tickets') || localStorage.getItem('user_tickets') || localStorage.getItem('task_game_tickets') || '0', 10);
  },
  setTickets(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('task_user_tickets', num.toString());
    localStorage.setItem('user_tickets', num.toString());
    localStorage.setItem('task_game_tickets', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  addTickets(amount, reason = 'win') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getTickets();
    const next = current + amt;
    this.setTickets(next);
    console.log(`%c[Firebase Sync] +${amt} Tickets added (${reason}). Total: ${next}`, "color: #10b981; font-weight: bold;");
    return next;
  },
  subtractTickets(amount, reason = 'spend') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getTickets();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('tickets', amt, current);
      }
      return false;
    }
    const next = Math.max(0, current - amt);
    this.setTickets(next);
    console.log(`%c[Firebase Sync] -${amt} Tickets deducted (${reason}). Remaining: ${next}`, "color: #f59e0b; font-weight: bold;");
    return next;
  },
  syncPlayerCurrenciesImmediate() {
    return saveCurrentProfileToFirestore();
  },
  saveUserData() {
    return saveCurrentProfileToFirestore();
  },
  fetchLatestBalances() {
    return initCloudBalances();
  },
  ticketStarRates: [
    { tickets: 100, stars: 150 },
    { tickets: 500, stars: 750 },
    { tickets: 1000, stars: 1500 }
  ],
  getStarCostForTickets(tickets) {
    const pkg = this.ticketStarRates.find(p => p.tickets === Number(tickets));
    if (pkg) return pkg.stars;
    return Math.round(Number(tickets) * 1.5);
  },
  getTicketsForStars(stars) {
    const pkg = this.ticketStarRates.find(p => p.stars === Number(stars));
    if (pkg) return pkg.tickets;
    return Math.floor(Number(stars) / 1.5);
  },
  buyTicketsWithStars(ticketAmount, explicitStarCost) {
    const starCost = explicitStarCost !== undefined ? explicitStarCost : this.getStarCostForTickets(ticketAmount);
    const currentStars = this.getStars();
    if (currentStars < starCost) {
      return { success: false, error: 'insufficient_stars', needed: starCost, current: currentStars };
    }
    this.subtractStars(starCost, `Exchanged for ${ticketAmount} Tickets`);
    const newTickets = this.addTickets(ticketAmount, `Purchased with ${starCost} Stars`);
    return { success: true, tickets: newTickets, stars: this.getStars() };
  },
  getDiamonds() {
    return parseInt(localStorage.getItem('task_user_diamonds') || localStorage.getItem('user_diamonds') || '0', 10) || 0;
  },
  setDiamonds(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('task_user_diamonds', num.toString());
    localStorage.setItem('user_diamonds', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  addDiamonds(amount, reason = 'win') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const next = this.getDiamonds() + amt;
    this.setDiamonds(next);
    return next;
  },
  subtractDiamonds(amount, reason = 'spend') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getDiamonds();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('diamonds', amt, current);
      }
      return false;
    }
    const next = Math.max(0, current - amt);
    this.setDiamonds(next);
    return next;
  },
  getBronzeCoins() {
    return Math.round((parseFloat(localStorage.getItem('task_user_bronze_coins') || localStorage.getItem('user_bronze_coins') || '0') || 0) * 100) / 100;
  },
  setBronzeCoins(val) {
    const num = Math.max(0, Math.round((parseFloat(val) || 0) * 100) / 100);
    localStorage.setItem('task_user_bronze_coins', num.toString());
    localStorage.setItem('user_bronze_coins', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  addBronzeCoins(amount, reason = 'win') {
    const amt = Math.max(0, Math.round((parseFloat(amount) || 0) * 100) / 100);
    const next = Math.round((this.getBronzeCoins() + amt) * 100) / 100;
    this.setBronzeCoins(next);
    return next;
  },
  subtractBronzeCoins(amount, reason = 'spend') {
    const amt = Math.max(0, Math.round((parseFloat(amount) || 0) * 100) / 100);
    const current = this.getBronzeCoins();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('bronze_coins', amt, current);
      }
      return false;
    }
    const next = Math.max(0, Math.round((current - amt) * 100) / 100);
    this.setBronzeCoins(next);
    return next;
  },
  getSilverCoins() {
    return parseInt(localStorage.getItem('task_user_silver_coins') || localStorage.getItem('user_silver_coins') || '0', 10) || 0;
  },
  setSilverCoins(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('task_user_silver_coins', num.toString());
    localStorage.setItem('user_silver_coins', num.toString());
    updateAllDomBalances();
    saveCurrentProfileToFirestore();
    return num;
  },
  addSilverCoins(amount, reason = 'win') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const next = this.getSilverCoins() + amt;
    this.setSilverCoins(next);
    return next;
  },
  subtractSilverCoins(amount, reason = 'spend') {
    const amt = Math.max(0, parseInt(amount, 10) || 0);
    const current = this.getSilverCoins();
    if (current < amt) {
      if (typeof triggerInsufficientFundsNotice === 'function') {
        triggerInsufficientFundsNotice('silver_coins', amt, current);
      }
      return false;
    }
    const next = Math.max(0, current - amt);
    this.setSilverCoins(next);
    return next;
  },
  getCurrencyBalance(currency = 'coins') {
    const c = String(currency || 'coins').toLowerCase();
    if (c === 'tickets' || c === 'ticket') return this.getTickets();
    if (c === 'stars' || c === 'star') return this.getStars();
    if (c === 'diamonds' || c === 'diamond') return this.getDiamonds();
    if (c === 'bronze' || c === 'bronze_coin' || c === 'bronze_coins') return this.getBronzeCoins();
    if (c === 'silver' || c === 'silver_coin' || c === 'silver_coins') return this.getSilverCoins();
    return this.getCoins();
  },
  spendCurrency(currency = 'coins', amount = 0, reason = 'spend') {
    const c = String(currency || 'coins').toLowerCase();
    if (c === 'tickets' || c === 'ticket') return this.subtractTickets(amount, reason);
    if (c === 'stars' || c === 'star') return this.subtractStars(amount, reason);
    if (c === 'diamonds' || c === 'diamond') return this.subtractDiamonds(amount, reason);
    if (c === 'bronze' || c === 'bronze_coin' || c === 'bronze_coins') return this.subtractBronzeCoins(amount, reason);
    if (c === 'silver' || c === 'silver_coin' || c === 'silver_coins') return this.subtractSilverCoins(amount, reason);
    return this.subtractCoins(amount, reason);
  },
  creditCurrency(currency = 'coins', amount = 0, reason = 'win') {
    const c = String(currency || 'coins').toLowerCase();
    if (c === 'tickets' || c === 'ticket') return this.addTickets(amount, reason);
    if (c === 'stars' || c === 'star') return this.addStars(amount, reason);
    if (c === 'diamonds' || c === 'diamond') return this.addDiamonds(amount, reason);
    if (c === 'bronze' || c === 'bronze_coin' || c === 'bronze_coins') return this.addBronzeCoins(amount, reason);
    if (c === 'silver' || c === 'silver_coin' || c === 'silver_coins') return this.addSilverCoins(amount, reason);
    return this.addCoins(amount, reason);
  },
  getUltraCredits() {
    return Math.max(0, parseInt(localStorage.getItem('wallet_ultra_task_credits') || '0', 10) || 0);
  },
  setUltraCredits(val) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    localStorage.setItem('wallet_ultra_task_credits', String(num));
    saveCurrentProfileToFirestore();
    return num;
  },
  getUltraTotalCompleted() {
    return Math.max(0, parseInt(localStorage.getItem('wallet_ultra_total_completed') || '0', 10) || 0);
  },
  addUltraTaskCompletion(count = 1) {
    const inc = Math.max(0, parseInt(count, 10) || 0);
    const nextCredits = this.getUltraCredits() + inc;
    const nextTotal = this.getUltraTotalCompleted() + inc;
    localStorage.setItem('wallet_ultra_task_credits', String(nextCredits));
    localStorage.setItem('wallet_ultra_total_completed', String(nextTotal));
    saveCurrentProfileToFirestore();
    return { credits: nextCredits, total: nextTotal };
  },
  getClaimedWalletOffers() {
    try {
      const parsed = JSON.parse(localStorage.getItem('wallet_claimed_offers') || '{}');
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (e) {
      return {};
    }
  }
};

const TICKET_TO_STAR_PACKAGES = [
  { tickets: 100, stars: 150 },
  { tickets: 500, stars: 750 },
  { tickets: 1000, stars: 1500 }
];

function getStarCostForTickets(tickets) {
  const pkg = TICKET_TO_STAR_PACKAGES.find(p => p.tickets === Number(tickets));
  if (pkg) return pkg.stars;
  return Math.round(Number(tickets) * 1.5);
}

function getTicketsForStars(stars) {
  const pkg = TICKET_TO_STAR_PACKAGES.find(p => p.stars === Number(stars));
  if (pkg) return pkg.tickets;
  return Math.floor(Number(stars) / 1.5);
}

window.TICKET_TO_STAR_PACKAGES = TICKET_TO_STAR_PACKAGES;
window.getStarCostForTickets = getStarCostForTickets;
window.getTicketsForStars = getTicketsForStars;

window.firebaseSync = firebaseSync;
window.FirebaseCurrency = firebaseSync;
window.playerWallet = firebaseSync;

// Global currency helpers for any purchase, unlock, or gameplay across the entire app
window.useCoins = function(amount, reason = 'spend') {
  return firebaseSync.subtractCoins(amount, reason);
};
window.useStars = function(amount, reason = 'spend') {
  return firebaseSync.subtractStars(amount, reason);
};
window.useTickets = function(amount, reason = 'spend') {
  return firebaseSync.subtractTickets(amount, reason);
};
window.deductCoins = window.useCoins;
window.deductStars = window.useStars;
window.deductTickets = window.useTickets;
window.deductPlayerGoldCoins = function(amount, reason = 'spend') {
  return firebaseSync.subtractCoins(amount, reason);
};
window.winCoins = function(amount, reason = 'win') {
  return firebaseSync.addCoins(amount, reason);
};
window.winStars = function(amount, reason = 'win') {
  return firebaseSync.addStars(amount, reason);
};
window.winTickets = function(amount, reason = 'win') {
  return firebaseSync.addTickets(amount, reason);
};
window.getPlayerCoins = function() {
  return firebaseSync.getCoins();
};
window.getPlayerStars = function() {
  return firebaseSync.getStars();
};
window.getPlayerTickets = function() {
  return firebaseSync.getTickets();
};
window.triggerInsufficientFundsNotice = triggerInsufficientFundsNotice;
window.triggerPillDeductionEffect = triggerPillDeductionEffect;
window.triggerPillGainEffect = triggerPillGainEffect;
window.triggerHeaderPillBounce = triggerPillGainEffect;


// =============================================================================
// GLOBAL BALANCE MANAGER (USE OR WIN COINS & STARS - LIVE FIREBASE SYNCHRONIZER)
// =============================================================================

function injectBalanceManagerUI() {
  if (document.getElementById('globalBalanceManagerModal')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'gbm-styles';
  styleEl.textContent = `
    .gbm-overlay {
      position: fixed;
      inset: 0;
      z-index: 999999;
      background: rgba(3, 8, 22, 0.85);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      animation: gbmFadeIn 0.2s ease-out;
    }
    @keyframes gbmFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .gbm-card {
      width: 100%;
      max-width: 420px;
      background: #09132c;
      border: 1.5px solid #1e3a6a;
      border-radius: 20px;
      padding: 1.25rem;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7), 0 0 30px rgba(56, 189, 248, 0.15);
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      position: relative;
      animation: gbmScaleUp 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      box-sizing: border-box;
    }
    @keyframes gbmScaleUp {
      from { transform: scale(0.92) translateY(10px); opacity: 0; }
      to { transform: scale(1) translateY(0); opacity: 1; }
    }
    .gbm-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
      padding-bottom: 0.75rem;
      border-bottom: 1px solid rgba(56, 189, 248, 0.15);
    }
    .gbm-title-wrap {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .gbm-title-icon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%);
      border: 1.5px solid #38bdf8;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.2rem;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.3);
    }
    .gbm-title {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 800;
      color: #ffffff;
      line-height: 1.2;
    }
    .gbm-subtitle {
      margin: 0;
      font-size: 0.72rem;
      color: #94a3b8;
      display: flex;
      align-items: center;
      gap: 0.35rem;
      margin-top: 2px;
    }
    .gbm-live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #10b981;
      box-shadow: 0 0 8px #10b981;
      display: inline-block;
    }
    .gbm-close-btn {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #94a3b8;
      font-size: 1.1rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .gbm-close-btn:hover {
      background: rgba(239, 68, 68, 0.2);
      border-color: #ef4444;
      color: #f87171;
    }
    .gbm-balances-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.65rem;
      margin-bottom: 1rem;
    }
    .gbm-bal-card {
      background: #04091a;
      border: 1.5px solid rgba(56, 189, 248, 0.2);
      border-radius: 14px;
      padding: 0.65rem 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
    }
    .gbm-bal-card.coins {
      border-color: rgba(251, 191, 36, 0.4);
      background: linear-gradient(135deg, #1c1503 0%, #04091a 100%);
    }
    .gbm-bal-card.stars {
      border-color: rgba(250, 204, 21, 0.4);
      background: linear-gradient(135deg, #1a1600 0%, #04091a 100%);
    }
    .gbm-bal-lbl {
      font-size: 0.65rem;
      font-weight: 800;
      color: #94a3b8;
      letter-spacing: 0.04em;
    }
    .gbm-bal-val {
      font-size: 1.15rem;
      font-weight: 900;
      display: flex;
      align-items: center;
      gap: 0.35rem;
      color: #ffffff;
      font-variant-numeric: tabular-nums;
    }
    .gbm-bal-card.coins .gbm-bal-val { color: #fbbf24; }
    .gbm-bal-card.stars .gbm-bal-val { color: #facc15; }
    .gbm-tabs {
      display: flex;
      gap: 0.35rem;
      background: rgba(4, 9, 26, 0.6);
      padding: 3px;
      border-radius: 12px;
      border: 1px solid rgba(56, 189, 248, 0.15);
      margin-bottom: 1rem;
    }
    .gbm-tab-btn {
      flex: 1;
      padding: 0.5rem 0.3rem;
      border: none;
      background: transparent;
      border-radius: 9px;
      color: #94a3b8;
      font-size: 0.76rem;
      font-weight: 800;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: center;
    }
    .gbm-tab-btn.active {
      background: #1e3a6a;
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
    }
    .gbm-tab-btn.btn-win-tab.active { background: linear-gradient(135deg, #059669 0%, #047857 100%); }
    .gbm-tab-btn.btn-use-tab.active { background: linear-gradient(135deg, #d97706 0%, #b45309 100%); }
    .gbm-tab-btn.btn-edit-tab.active { background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); }
    .gbm-tab-pane {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .gbm-form-group {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    .gbm-label {
      font-size: 0.75rem;
      font-weight: 700;
      color: #cbd5e1;
    }
    .gbm-curr-selector {
      display: flex;
      gap: 0.5rem;
    }
    .gbm-radio-lbl {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      padding: 0.45rem;
      border-radius: 10px;
      background: #04091a;
      border: 1.5px solid #1e293b;
      cursor: pointer;
      font-size: 0.825rem;
      font-weight: 800;
      color: #e2e8f0;
      transition: all 0.15s ease;
    }
    .gbm-radio-lbl:has(input:checked) {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.12);
      color: #ffffff;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.2);
    }
    .gbm-radio-lbl input { margin: 0; }
    .gbm-pills-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .gbm-quick-pill {
      flex: 1;
      min-width: 54px;
      padding: 0.35rem 0.5rem;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #cbd5e1;
      font-size: 0.76rem;
      font-weight: 800;
      cursor: pointer;
      text-align: center;
      transition: all 0.15s ease;
    }
    .gbm-quick-pill:hover {
      background: rgba(56, 189, 248, 0.15);
      border-color: #38bdf8;
      color: #ffffff;
    }
    .gbm-input {
      width: 100%;
      background: #04091a;
      border: 1.5px solid #1e3a6a;
      border-radius: 10px;
      padding: 0.6rem 0.8rem;
      color: #ffffff;
      font-size: 0.95rem;
      font-family: inherit;
      box-sizing: border-box;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .gbm-input:focus {
      border-color: #38bdf8;
      box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.15);
    }
    .gbm-action-btn {
      width: 100%;
      padding: 0.75rem;
      border-radius: 12px;
      border: none;
      font-size: 0.88rem;
      font-weight: 800;
      cursor: pointer;
      color: #ffffff;
      margin-top: 0.3rem;
      transition: all 0.15s ease;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
    }
    .gbm-action-btn:hover {
      transform: translateY(-1px);
      filter: brightness(1.1);
    }
    .gbm-action-btn:active {
      transform: scale(0.98);
    }
    .gbm-action-btn.btn-win {
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      box-shadow: 0 4px 15px rgba(16, 185, 129, 0.35);
    }
    .gbm-action-btn.btn-use {
      background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
      box-shadow: 0 4px 15px rgba(245, 158, 11, 0.35);
    }
    .gbm-action-btn.btn-edit {
      background: linear-gradient(135deg, #0284c7 0%, #2563eb 100%);
      box-shadow: 0 4px 15px rgba(56, 189, 248, 0.35);
    }
    .gbm-toast {
      margin-top: 0.75rem;
      padding: 0.55rem 0.8rem;
      border-radius: 10px;
      font-size: 0.78rem;
      font-weight: 700;
      text-align: center;
      animation: gbmFadeIn 0.2s ease-out;
    }
    .gbm-toast.success {
      background: rgba(16, 185, 129, 0.18);
      border: 1px solid #10b981;
      color: #34d399;
    }
    .gbm-toast.error {
      background: rgba(239, 68, 68, 0.18);
      border: 1px solid #ef4444;
      color: #f87171;
    }
  `;
  document.head.appendChild(styleEl);

  const modalEl = document.createElement('div');
  modalEl.id = 'globalBalanceManagerModal';
  modalEl.className = 'gbm-overlay';
  modalEl.style.display = 'none';
  modalEl.onclick = function(e) {
    if (e.target === modalEl) closeBalanceManageModal();
  };

  modalEl.innerHTML = `
    <div class="gbm-card" onclick="event.stopPropagation()">
      <div class="gbm-header">
        <div class="gbm-title-wrap">
          <div class="gbm-title-icon">⚡</div>
          <div>
            <h3 class="gbm-title">Balance Manager</h3>
            <p class="gbm-subtitle"><span class="gbm-live-dot"></span> Firebase Cloud Connected • Real-Time</p>
          </div>
        </div>
        <button type="button" class="gbm-close-btn" onclick="closeBalanceManageModal()" title="Close">✕</button>
      </div>

      <!-- Live Current Balances Card (Coins, Stars, Tickets, Diamonds) -->
      <div class="gbm-balances-row" style="display:grid;grid-template-columns:1fr 1fr;gap:0.55rem;">
        <div class="gbm-bal-card coins" title="Total Coin Balance">
          <div class="gbm-bal-lbl">TOTAL COINS</div>
          <div class="gbm-bal-val"><span>🪙</span><span id="manageModalCoinsVal">0</span></div>
        </div>
        <div class="gbm-bal-card stars" title="Total Star Balance">
          <div class="gbm-bal-lbl">TOTAL STARS</div>
          <div class="gbm-bal-val"><span>⭐</span><span id="manageModalStarsVal">0</span></div>
        </div>
        <div class="gbm-bal-card tickets" title="Total Ticket Balance">
          <div class="gbm-bal-lbl">TOTAL TICKETS</div>
          <div class="gbm-bal-val"><span>🎟️</span><span id="manageModalTicketsDisplay">0</span></div>
        </div>
        <div class="gbm-bal-card diamonds" title="Total Diamond Balance">
          <div class="gbm-bal-lbl">TOTAL DIAMONDS</div>
          <div class="gbm-bal-val"><span>💎</span><span id="manageModalDiamondsDisplay">0</span></div>
        </div>
      </div>

      <!-- Tabs (Win, Use, Edit) -->
      <div class="gbm-tabs">
        <button type="button" class="gbm-tab-btn btn-win-tab active" id="gbmTabBtnWin" onclick="switchGbmTab('win')">🏆 Win / Earn (+)</button>
        <button type="button" class="gbm-tab-btn btn-use-tab" id="gbmTabBtnUse" onclick="switchGbmTab('use')">🛍️ Use / Spend (-)</button>
        <button type="button" class="gbm-tab-btn btn-edit-tab" id="gbmTabBtnEdit" onclick="switchGbmTab('edit')">✏️ Edit Balance</button>
      </div>

      <!-- Tab 1: WIN / EARN (+) -->
      <div class="gbm-tab-pane" id="gbmPaneWin">
        <div class="gbm-form-group">
          <label class="gbm-label">Choose Currency to Win / Add:</label>
          <div class="gbm-curr-selector">
            <label class="gbm-radio-lbl">
              <input type="radio" name="gbmWinCurr" value="coins" checked onchange="updateGbmQuickPills('win')">
              <span>🪙 Coins</span>
            </label>
            <label class="gbm-radio-lbl">
              <input type="radio" name="gbmWinCurr" value="stars" onchange="updateGbmQuickPills('win')">
              <span>⭐ Stars</span>
            </label>
          </div>
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label">Quick Amount:</label>
          <div class="gbm-pills-row" id="gbmWinQuickPills"></div>
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmWinAmount">Amount:</label>
          <input type="number" id="gbmWinAmount" class="gbm-input" min="1" placeholder="Enter amount to win" value="50">
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmWinReason">Reason / Tag:</label>
          <input type="text" id="gbmWinReason" class="gbm-input" placeholder="e.g. Game Win, Task Completed, Community Reward" value="Game Win">
        </div>
        <button type="button" class="gbm-action-btn btn-win" onclick="submitBalanceWin()">Claim Win &amp; Save to Firebase 🚀</button>
      </div>

      <!-- Tab 2: USE / SPEND (-) -->
      <div class="gbm-tab-pane" id="gbmPaneUse" style="display:none;">
        <div class="gbm-form-group">
          <label class="gbm-label">Choose Currency to Use / Spend:</label>
          <div class="gbm-curr-selector">
            <label class="gbm-radio-lbl">
              <input type="radio" name="gbmUseCurr" value="coins" checked onchange="updateGbmQuickPills('use')">
              <span>🪙 Coins</span>
            </label>
            <label class="gbm-radio-lbl">
              <input type="radio" name="gbmUseCurr" value="stars" onchange="updateGbmQuickPills('use')">
              <span>⭐ Stars</span>
            </label>
          </div>
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label">Quick Amount:</label>
          <div class="gbm-pills-row" id="gbmUseQuickPills"></div>
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmUseAmount">Amount:</label>
          <input type="number" id="gbmUseAmount" class="gbm-input" min="1" placeholder="Enter amount to use" value="25">
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmUseReason">Reason / Tag:</label>
          <input type="text" id="gbmUseReason" class="gbm-input" placeholder="e.g. Game Stake, Item Shop, Entry Fee" value="Game Stake">
        </div>
        <button type="button" class="gbm-action-btn btn-use" onclick="submitBalanceUse()">Confirm Use &amp; Deduct 💳</button>
      </div>

      <!-- Tab 3: EDIT BALANCE (DIRECT SET) -->
      <div class="gbm-tab-pane" id="gbmPaneEdit" style="display:none;">
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmEditCoins">Total Coins Balance (🪙):</label>
          <input type="number" id="gbmEditCoins" class="gbm-input" min="0" placeholder="0">
        </div>
        <div class="gbm-form-group">
          <label class="gbm-label" for="gbmEditStars">Total Stars Balance (⭐):</label>
          <input type="number" id="gbmEditStars" class="gbm-input" min="0" placeholder="0">
        </div>
        <button type="button" class="gbm-action-btn btn-edit" onclick="submitBalanceSet()">Save Fixed Balances to Firebase 💾</button>
      </div>

      <div id="gbmToastMsg" class="gbm-toast" style="display:none;"></div>
    </div>
  `;
  document.body.appendChild(modalEl);
  updateGbmQuickPills('win');
  updateGbmQuickPills('use');
}

function updateGbmQuickPills(mode = 'win') {
  const containerId = mode === 'win' ? 'gbmWinQuickPills' : 'gbmUseQuickPills';
  const container = document.getElementById(containerId);
  if (!container) return;

  const radName = mode === 'win' ? 'gbmWinCurr' : 'gbmUseCurr';
  const selected = document.querySelector(`input[name="${radName}"]:checked`);
  const isCoin = !selected || selected.value === 'coins';

  const amounts = isCoin ? [10, 50, 100, 500, 1000] : [1, 5, 10, 50, 100];
  const unit = isCoin ? '🪙' : '⭐';

  container.innerHTML = amounts.map(amt => `
    <button type="button" class="gbm-quick-pill" onclick="selectGbmQuickAmount('${mode}', ${amt})">
      ${mode === 'win' ? '+' : '-'}${amt.toLocaleString()} ${unit}
    </button>
  `).join('');
}

function selectGbmQuickAmount(mode, amount) {
  const inputId = mode === 'win' ? 'gbmWinAmount' : 'gbmUseAmount';
  const input = document.getElementById(inputId);
  if (input) input.value = amount;
}

function switchGbmTab(tabName) {
  const tabs = ['win', 'use', 'edit'];
  tabs.forEach(t => {
    const btn = document.getElementById(`gbmTabBtn${t.charAt(0).toUpperCase() + t.slice(1)}`);
    const pane = document.getElementById(`gbmPane${t.charAt(0).toUpperCase() + t.slice(1)}`);
    if (btn) btn.classList.toggle('active', t === tabName);
    if (pane) pane.style.display = (t === tabName) ? 'flex' : 'none';
  });

  if (tabName === 'edit') {
    const cInput = document.getElementById('gbmEditCoins');
    const sInput = document.getElementById('gbmEditStars');
    if (cInput) cInput.value = firebaseSync.getCoins();
    if (sInput) sInput.value = firebaseSync.getStars();
  }
}

function isAuthorizedAdminSession() {
  try {
    return sessionStorage.getItem('admin_authenticated') === 'true' || sessionStorage.getItem('task_admin_authenticated') === 'true';
  } catch (e) {
    return false;
  }
}

function openBalanceManageModal(preferredType = 'coins', defaultTab = 'win') {
  injectBalanceManagerUI();
  const modal = document.getElementById('globalBalanceManagerModal');
  if (!modal) return;

  updateAllDomBalances();

  // Security guard: Only authorized Admin sessions may open manual mint/deduct controls.
  // Players tapping header balance pills see a read-only balance breakdown instead.
  if (!isAuthorizedAdminSession()) {
    const tabsBar = modal.querySelector('.gbm-tabs');
    const winTab = document.getElementById('gbmPaneWin');
    const useTab = document.getElementById('gbmPaneUse');
    const setTab = document.getElementById('gbmPaneEdit');
    const winBtn = document.getElementById('gbmTabBtnWin');
    const useBtn = document.getElementById('gbmTabBtnUse');
    const setBtn = document.getElementById('gbmTabBtnEdit');
    if (tabsBar) tabsBar.style.display = 'none';
    if (winBtn) winBtn.style.display = 'none';
    if (useBtn) useBtn.style.display = 'none';
    if (setBtn) setBtn.style.display = 'none';
    if (winTab) winTab.style.display = 'none';
    if (useTab) useTab.style.display = 'none';
    if (setTab) setTab.style.display = 'none';

    let readonlyBox = document.getElementById('gbmReadonlySummaryBox');
    if (!readonlyBox) {
      readonlyBox = document.createElement('div');
      readonlyBox.id = 'gbmReadonlySummaryBox';
      readonlyBox.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(15,23,42,0.75); border: 1px solid rgba(56,189,248,0.3); color: #e2e8f0; font-size: 0.82rem; line-height: 1.55; margin-top: 8px;';
      const card = modal.querySelector('.gbm-card') || modal.firstElementChild;
      if (card) card.appendChild(readonlyBox);
    }
    const c = parseInt(localStorage.getItem('task_game_coins') || '0', 10) || 0;
    const s = parseInt(localStorage.getItem('task_game_stars') || '0', 10) || 0;
    const t = parseInt(localStorage.getItem('task_user_tickets') || '0', 10) || 0;
    const d = parseInt(localStorage.getItem('task_user_diamonds') || '0', 10) || 0;
    let txHtml = '';
    try {
      const logs = JSON.parse(localStorage.getItem('tap_empire_tx_log') || '[]').slice(0, 5);
      if (logs.length > 0) {
        txHtml = '<div style="margin-top:10px;border-top:1px solid rgba(255,255,255,0.1);padding-top:8px;"><div style="font-weight:800;color:#38bdf8;margin-bottom:4px;">Recent Activity</div>' +
          logs.map(l => `<div style="display:flex;justify-content:space-between;font-size:0.74rem;padding:2px 0;"><span>${String(l.reason || 'Transaction').replace(/</g,'&lt;')}</span><span style="color:#fbbf24;font-weight:800;">${String(l.summary || '')}</span></div>`).join('') +
          '</div>';
      }
    } catch (e) {}
    readonlyBox.innerHTML = `<div style="font-weight:900;color:#38bdf8;margin-bottom:6px;">🔐 Verified Account Balances</div>
      <div>🪙 Coins: <b>${c.toLocaleString()}</b> &nbsp;|&nbsp; ⭐ Stars: <b>${s.toLocaleString()}</b></div>
      <div>🎟️ Tickets: <b>${t.toLocaleString()}</b> &nbsp;|&nbsp; 💎 Diamonds: <b>${d.toLocaleString()}</b></div>
      <div style="font-size:0.72rem;color:#94a3b8;margin-top:6px;">Complete verified tasks, Shop exchanges, or Daily Streak rewards to earn currency.</div>${txHtml}`;
    readonlyBox.style.display = 'block';
    modal.style.display = 'flex';
    return;
  }

  const ro = document.getElementById('gbmReadonlySummaryBox');
  if (ro) ro.style.display = 'none';
  const tabsBarAdmin = modal.querySelector('.gbm-tabs');
  if (tabsBarAdmin) tabsBarAdmin.style.display = '';
  ['gbmTabBtnWin', 'gbmTabBtnUse', 'gbmTabBtnEdit'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = '';
  });

  // Pre-select currency radio
  if (preferredType === 'stars') {
    const winRadio = document.querySelector('input[name="gbmWinCurr"][value="stars"]');
    const useRadio = document.querySelector('input[name="gbmUseCurr"][value="stars"]');
    if (winRadio) winRadio.checked = true;
    if (useRadio) useRadio.checked = true;
  } else {
    const winRadio = document.querySelector('input[name="gbmWinCurr"][value="coins"]');
    const useRadio = document.querySelector('input[name="gbmUseCurr"][value="coins"]');
    if (winRadio) winRadio.checked = true;
    if (useRadio) useRadio.checked = true;
  }

  updateGbmQuickPills('win');
  updateGbmQuickPills('use');
  switchGbmTab(defaultTab);

  modal.style.display = 'flex';
}

function closeBalanceManageModal() {
  const modal = document.getElementById('globalBalanceManagerModal');
  if (modal) modal.style.display = 'none';
  const toast = document.getElementById('gbmToastMsg');
  if (toast) toast.style.display = 'none';
}

function showGbmToast(msg, type = 'success') {
  const toast = document.getElementById('gbmToastMsg');
  if (!toast) return;
  toast.className = `gbm-toast ${type}`;
  toast.textContent = msg;
  toast.style.display = 'block';
  setTimeout(() => {
    if (toast) toast.style.display = 'none';
  }, 3200);
}

function submitBalanceWin() {
  if (!isAuthorizedAdminSession()) {
    showGbmToast('Admin authentication required for manual balance adjustment.', 'error');
    return;
  }
  const selected = document.querySelector('input[name="gbmWinCurr"]:checked');
  const isCoin = !selected || selected.value === 'coins';
  const amtInput = document.getElementById('gbmWinAmount');
  const reasonInput = document.getElementById('gbmWinReason');

  const amt = parseInt(amtInput ? amtInput.value : '0', 10);
  if (isNaN(amt) || amt <= 0) {
    showGbmToast('Please enter a valid positive amount.', 'error');
    return;
  }
  const reason = (reasonInput && reasonInput.value.trim()) ? reasonInput.value.trim() : 'Admin Grant';

  if (isCoin) {
    const next = firebaseSync.addCoins(amt, reason);
    showGbmToast(`✓ Added +${amt.toLocaleString()} 🪙 Coins! Total: ${next.toLocaleString()} 🪙`, 'success');
  } else {
    const next = firebaseSync.addStars(amt, reason);
    showGbmToast(`✓ Added +${amt.toLocaleString()} ⭐ Stars! Total: ${next.toLocaleString()} ⭐`, 'success');
  }
}

function submitBalanceUse() {
  if (!isAuthorizedAdminSession()) {
    showGbmToast('Admin authentication required.', 'error');
    return;
  }
  const selected = document.querySelector('input[name="gbmUseCurr"]:checked');
  const isCoin = !selected || selected.value === 'coins';
  const amtInput = document.getElementById('gbmUseAmount');
  const reasonInput = document.getElementById('gbmUseReason');

  const amt = parseInt(amtInput ? amtInput.value : '0', 10);
  if (isNaN(amt) || amt <= 0) {
    showGbmToast('Please enter a valid positive amount.', 'error');
    return;
  }
  const reason = (reasonInput && reasonInput.value.trim()) ? reasonInput.value.trim() : 'Admin Deduction';

  if (isCoin) {
    const res = firebaseSync.subtractCoins(amt, reason);
    if (res === false) {
      showGbmToast(`Insufficient coins! Available: ${firebaseSync.getCoins().toLocaleString()} 🪙.`, 'error');
      return;
    }
    showGbmToast(`✓ Deducted -${amt.toLocaleString()} 🪙 Coins! Remaining: ${res.toLocaleString()} 🪙`, 'success');
  } else {
    const res = firebaseSync.subtractStars(amt, reason);
    if (res === false) {
      showGbmToast(`Insufficient stars! Available: ${firebaseSync.getStars().toLocaleString()} ⭐.`, 'error');
      return;
    }
    showGbmToast(`✓ Deducted -${amt.toLocaleString()} ⭐ Stars! Remaining: ${res.toLocaleString()} ⭐`, 'success');
  }
}

function submitBalanceSet() {
  if (!isAuthorizedAdminSession()) {
    showGbmToast('Admin authentication required.', 'error');
    return;
  }
  const cInput = document.getElementById('gbmEditCoins');
  const sInput = document.getElementById('gbmEditStars');

  const c = parseInt(cInput ? cInput.value : '0', 10);
  const s = parseInt(sInput ? sInput.value : '0', 10);

  if (isNaN(c) || c < 0 || isNaN(s) || s < 0) {
    showGbmToast('Please enter valid non-negative values.', 'error');
    return;
  }

  firebaseSync.setCoins(c);
  firebaseSync.setStars(s);
  showGbmToast(`✓ Saved balances to Firebase: ${c.toLocaleString()} 🪙, ${s.toLocaleString()} ⭐!`, 'success');
}

window.openBalanceManageModal = openBalanceManageModal;
window.closeBalanceManageModal = closeBalanceManageModal;
window.switchGbmTab = switchGbmTab;
window.updateGbmQuickPills = updateGbmQuickPills;
window.selectGbmQuickAmount = selectGbmQuickAmount;
window.submitBalanceWin = submitBalanceWin;
window.submitBalanceUse = submitBalanceUse;
window.submitBalanceSet = submitBalanceSet;

// Automatically bind click handlers on any pill with .coin-pill, .star-pill on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  const isAdminRoute = isAdminRoutePath();
  if (!isAdminRoute) {
    injectBalanceManagerUI();
    if (typeof window.injectUnifiedHeaderBarStyles === 'function') {
      window.injectUnifiedHeaderBarStyles();
    }
    if (typeof window.syncAllHeaderPlayerAvatars === 'function') {
      window.syncAllHeaderPlayerAvatars();
    }
    if (typeof window.syncUnifiedPlayerHeaderMeta === 'function') {
      window.syncUnifiedPlayerHeaderMeta();
    }
    updateAllDomBalances();
  }

  // Attach click listener to any unhandled player header pill (skip Admin top bar)
  document.querySelectorAll('.coin-pill, .header-coin-pill').forEach(el => {
    if (el.closest && el.closest('#adminTopHeaderBar')) return;
    if (!el.getAttribute('onclick')) {
      el.addEventListener('click', () => openBalanceManageModal('coins'));
      el.style.cursor = 'pointer';
    }
  });
  document.querySelectorAll('.star-pill, .header-star-pill').forEach(el => {
    if (el.closest && el.closest('#adminTopHeaderBar')) return;
    if (!el.getAttribute('onclick')) {
      el.addEventListener('click', () => openBalanceManageModal('stars'));
      el.style.cursor = 'pointer';
    }
  });

  // Speculative page prefetch on pointerdown/touchstart/mouseover + Service Worker warm caching
  if (!window.__tapPrefetchBound) {
    window.__tapPrefetchBound = true;
    const prefetched = new Set();
    const prefetchDoc = (href) => {
      try {
        if (!href || prefetched.size > 12) return;
        const abs = new URL(href, window.location.href).href;
        if (!abs.startsWith(window.location.origin) || abs === window.location.href || prefetched.has(abs)) return;
        prefetched.add(abs);
        const lnk = document.createElement('link');
        lnk.rel = 'prefetch';
        lnk.as = 'document';
        lnk.href = abs;
        document.head.appendChild(lnk);
      } catch (e) {}
    };
    const onIntent = (ev) => {
      const t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      const a = t.closest('a[href]');
      if (a) { prefetchDoc(a.getAttribute('href')); return; }
      const hub = t.closest('.task-hub-card');
      if (hub) prefetchDoc('../tasks/index.html');
    };
    document.addEventListener('pointerdown', onIntent, { passive: true });
    document.addEventListener('mouseover', onIntent, { passive: true });
  }
  if (typeof navigator !== 'undefined' && navigator.serviceWorker && /^https?:$/i.test(window.location.protocol) && !window.__DISABLE_SW__) {
    const regSw = () => {
      try {
        const swUrl = new URL('../sw.js', import.meta.url).href;
        navigator.serviceWorker.register(swUrl).catch(() => {});
      } catch (e) {}
    };
    if (document.readyState === 'complete') regSw();
    else window.addEventListener('load', regSw, { once: true });
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e || !e.key || ['player_username', 'player_avatar', 'user_coins', 'user_stars', 'user_tickets', 'user_diamonds', 'task_daily_streak_count'].includes(e.key)) {
      if (typeof updateAllDomBalances === 'function') updateAllDomBalances();
    }
  });
}



/**
 * Format Firebase Auth error codes into helpful user messages
 */
function formatAuthErrorMessage(error) {
  if (!error) return 'An unknown error occurred.';
  const code = error.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'This email is already registered. Please sign in instead.';
    case 'auth/invalid-email':
      return 'The email address format is invalid.';
    case 'auth/operation-not-allowed':
      return 'Email/password accounts are not enabled. Please enable in Firebase Console.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/user-disabled':
      return 'This account has been disabled by an administrator.';
    case 'auth/user-not-found':
      return 'No account found with this email. Please sign up.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many unsuccessful attempts. Please try again later.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    default:
      return error.message || 'Authentication error. Please check your credentials.';
  }
}

/**
 * Dispatch auth notification across open tabs and app windows
 */
function notifyAuthChanged(user, profile) {
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({
      type: 'AUTH_CHANGED',
      user: user ? { uid: user.uid, email: user.email, displayName: user.displayName } : null,
      timestamp: Date.now()
    });
  } catch (e) {}

  window.dispatchEvent(new CustomEvent('firebase:auth-changed', {
    detail: { user, profile }
  }));
}

// Automatically subscribe to auth state changes on start
try {
  subscribeToAuth((user, profile) => {
    // Notify any active profile UI
    if (typeof window.updatePlayerSessionUI === 'function') {
      window.updatePlayerSessionUI();
    }
  });
} catch (e) {}

// =============================================================================
// FIRESTORE TASKS, REFERRALS & LEADERBOARD CLOUD METHODS
// =============================================================================

let _lastLocalTaskSaveAt = parseInt(localStorage.getItem('task_game_tasks_updated_at') || '0', 10) || 0;
let _lastSyncedTasksHash = '';
const ADMIN_LOCK_CHANNEL_NAME = 'admin_lock_channel';
const ADMIN_LOCAL_LOCK_KEY = 'tap_empire_admin_active_lock';
const ADMIN_LOCK_TTL_MS = 120000;

function extractTasksArrayFromCloudPayload(data) {
  if (!data) return null;
  if (Array.isArray(data)) return data.filter(t => t && typeof t === 'object' && !t.isDemo && !/^(comm_mission|coin_mission|star_mission|pro_mission|ultra_mission|quiz_task)_/.test(String(t.id || '')));
  let list = null;
  // Prefer live structured `data.tasks` (array or RTDB sparse map after manual console edits/deletes) FIRST
  if (data.tasks !== undefined && data.tasks !== null) {
    if (Array.isArray(data.tasks)) {
      list = data.tasks;
    } else if (typeof data.tasks === 'object') {
      const keys = Object.keys(data.tasks).sort((a, b) => {
        const na = Number(a), nb = Number(b);
        return (!isNaN(na) && !isNaN(nb)) ? na - nb : a.localeCompare(b);
      });
      list = keys.map(k => data.tasks[k]);
    }
  }
  // Fallback to legacy `tasksJson` string only if structured `tasks` field is absent
  if (!list && typeof data.tasksJson === 'string' && data.tasksJson.trim()) {
    try {
      const parsed = JSON.parse(data.tasksJson);
      if (Array.isArray(parsed)) list = parsed;
      else if (parsed && typeof parsed === 'object') list = Object.values(parsed);
    } catch (e) {}
  }
  if (!list && typeof data === 'object' && !('updatedAt' in data) && !('code' in data) && !('tasksJson' in data) && !('tasks' in data)) {
    const vals = Object.values(data).filter(v => v && typeof v === 'object' && (v.id || v.title || v.category));
    if (vals.length > 0) list = vals;
  }
  if (!Array.isArray(list)) return null;
  const legacyDemoRe = /^(comm_mission|coin_mission|star_mission|pro_mission|ultra_mission|quiz_task)_/;
  return list.filter(t => t && typeof t === 'object' && !t.isDemo && !legacyDemoRe.test(String(t.id || '')));
}

function projectCompactAdminUser(uid, raw) {
  const u = (raw && typeof raw === 'object') ? raw : {};
  return {
    id: u.id || u.uid || uid,
    uid: u.uid || u.id || uid,
    displayName: u.displayName || u.name || 'Player',
    name: u.displayName || u.name || 'Player',
    email: u.email || '',
    username: u.username || '',
    avatar: u.avatar || 'avatar-1.png',
    role: u.role === 'vip' ? 'vip' : 'player',
    level: u.level || 'LVL 1 • NOVICE',
    coins: typeof u.coins === 'number' ? u.coins : (parseInt(u.coins || '0', 10) || 0),
    stars: typeof u.stars === 'number' ? u.stars : (parseInt(u.stars || '0', 10) || 0),
    tickets: typeof u.tickets === 'number' ? u.tickets : (parseInt(u.tickets || '0', 10) || 0),
    diamonds: typeof u.diamonds === 'number' ? u.diamonds : (parseInt(u.diamonds || '0', 10) || 0),
    passLevel: typeof u.passLevel === 'number' ? u.passLevel : (parseInt(u.passLevel || '0', 10) || 0),
    eventTasks: parseInt(u.eventTasks || '0', 10) || 0,
    tasksCompleted: parseInt(u.tasksCompleted ?? u.totalTasks ?? '0', 10) || 0,
    totalTasks: parseInt(u.tasksCompleted ?? u.totalTasks ?? '0', 10) || 0,
    adsWatched: parseInt(u.adsWatched || '0', 10) || 0,
    status: u.status || 'active',
    createdAt: u.createdAt || 0,
    updatedAt: u.updatedAt || u.lastActive || 0,
    lastActive: u.lastActive || u.updatedAt || 0
  };
}

function cacheCompactUsersSummary(usersList) {
  try {
    const compact = (Array.isArray(usersList) ? usersList : []).slice(0, 150).map(u => projectCompactAdminUser(u.id, u));
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(compact));
  } catch (e) {
    try { localStorage.removeItem(USERS_STORAGE_KEY); } catch (_) {}
  }
}

/**
 * Save tasks to Firestore cloud & RTDB cleanly (Real-Time Sync to Home, Tasks & Admin)
 */
async function saveTasksToCloud(tasks) {
  const now = Date.now();
  const cleanTasks = Array.isArray(tasks) ? tasks : [];
  const tasksJson = JSON.stringify(cleanTasks);
  _lastLocalTaskSaveAt = now;
  _lastSyncedTasksHash = tasksJson;
  let saved = false;

  // Persist locally & broadcast immediately so Home/Tasks reflect edits with 0ms latency
  localStorage.setItem(TASKS_STORAGE_KEY, tasksJson);
  localStorage.setItem('admin_tasks', tasksJson);
  localStorage.setItem('task_game_tasks_updated_at', String(now));
  localStorage.setItem(SYNC_FLAG_KEY, String(now));
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({ type: 'TASKS_UPDATED', tasks: cleanTasks, timestamp: now });
    ch.close();
  } catch (e) {}
  try {
    window.dispatchEvent(new CustomEvent('tasks:changed', { detail: cleanTasks }));
  } catch (e) {}

  if (isBrowserOffline()) return false;
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);

  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    const globalTasksRef = doc(db, 'referral_codes', 'GLOBAL_TASKS');
    const uid = (auth && auth.currentUser) ? auth.currentUser.uid : 'admin_mission_control';
    jobs.push(withFirestoreWriteTimeout(setDoc(globalTasksRef, {
      code: 'GLOBAL_TASKS',
      userId: uid,
      rewardCoins: 0,
      tasks: cleanTasks,
      tasksJson,
      updatedAt: now
    }), 2500));

    const tasksRef = doc(db, 'system', 'tasks_config');
    jobs.push(withFirestoreWriteTimeout(setDoc(tasksRef, {
      tasks: cleanTasks,
      tasksJson,
      updatedAt: now
    }), 2500));
  }

  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'system/tasks_config'), {
      tasks: cleanTasks,
      tasksJson,
      updatedAt: now
    }), 2500));
  }

  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

/**
 * Real-time listener for tasks in Firestore & RTDB (syncs edits/deletes live to Home, Tasks & Admin Editor)
 */
function listenToCloudTasks(onUpdateCallback) {
  let unsubGlobal = null;
  let unsubSys = null;
  let unsubRtdb = null;

  const handleIncomingTasks = (data) => {
    const list = extractTasksArrayFromCloudPayload(data);
    if (!Array.isArray(list)) return;

    const incomingTs = Number((data && data.updatedAt) || 0) || 0;
    if (incomingTs > 0 && _lastLocalTaskSaveAt > incomingTs + 1000) {
      return; // Ignore older cached echo from slower Firebase channel
    }

    const hash = JSON.stringify(list);
    const localExisting = localStorage.getItem(TASKS_STORAGE_KEY) || '';
    if (hash === _lastSyncedTasksHash && hash === localExisting) {
      return;
    }

    _lastSyncedTasksHash = hash;
    const tsNow = Math.max(Date.now(), incomingTs);
    localStorage.setItem(TASKS_STORAGE_KEY, hash);
    localStorage.setItem('admin_tasks', hash);
    localStorage.setItem('task_game_tasks_updated_at', String(tsNow));
    localStorage.setItem(SYNC_FLAG_KEY, String(tsNow));
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: 'TASKS_SYNCED', timestamp: tsNow });
      ch.close();
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent('tasks:changed', { detail: list }));
    } catch (e) {}

    if (typeof onUpdateCallback === 'function') {
      try { onUpdateCallback(list); } catch (e) {}
    }
    if (typeof window.onCloudTasksUpdated === 'function') {
      try { window.onCloudTasksUpdated(list); } catch (e) {}
    }
    if (typeof window.renderTasks === 'function') {
      try { window.renderTasks(); } catch (e) {}
    }
    if (window.TapEngine && typeof window.TapEngine.refreshAllTaskViews === 'function') {
      try { window.TapEngine.refreshAllTaskViews(); } catch (e) {}
    }
    if (typeof window.renderAllHomeTasks === 'function') {
      try { window.renderAllHomeTasks(); } catch (e) {}
    }
    if (typeof window.renderAdminTasks === 'function') {
      try { window.renderAdminTasks(); } catch (e) {}
    }
    if (typeof window.renderTasksTable === 'function') {
      try { window.renderTasksTable(); } catch (e) {}
    }
  };

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      const globalRef = doc(db, 'referral_codes', 'GLOBAL_TASKS');
      unsubGlobal = onSnapshot(globalRef, (snapshot) => {
        if (snapshot.exists()) {
          handleIncomingTasks(snapshot.data());
        }
      }, (err) => {
        markFirestoreQuotaBlocked(err);
      });
    } catch (e) {}

    try {
      const sysRef = doc(db, 'system', 'tasks_config');
      unsubSys = onSnapshot(sysRef, (snapshot) => {
        if (snapshot.exists()) {
          handleIncomingTasks(snapshot.data());
        }
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
  }

  if (rtdb) {
    try {
      unsubRtdb = onValue(ref(rtdb, 'system/tasks_config'), (snap) => {
        if (snap.exists()) {
          handleIncomingTasks(snap.val());
        }
      }, () => {});
    } catch (e) {}
  }

  return () => {
    if (typeof unsubGlobal === 'function') unsubGlobal();
    if (typeof unsubSys === 'function') unsubSys();
    if (typeof unsubRtdb === 'function') unsubRtdb();
  };
}

/**
 * Scalable Real-Time + Cursor-Paginated Users Loader (Handles 10,000+ players cleanly)
 */
function listenToCloudUsers(onUpdateCallback) {
  let unsubFs = null;
  let cancelled = false;
  const usersMap = new Map();
  let flushTimer = null;

  const scheduleEmit = () => {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      if (cancelled) return;
      const merged = Array.from(usersMap.values());
      cacheCompactUsersSummary(merged);
      if (typeof onUpdateCallback === 'function') {
        try { onUpdateCallback(merged); } catch (e) {}
      }
    }, 80);
  };

  const ingestSnapshot = (snapshot) => {
    if (!snapshot) return;
    if (typeof snapshot.docChanges === 'function') {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'removed' && change.doc) {
          usersMap.delete(String(change.doc.id));
        }
      });
    }
    if (Array.isArray(snapshot.docs)) {
      snapshot.docs.forEach((docSnap) => {
        const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
        const uid = docSnap.id || (data && (data.uid || data.id));
        if (uid) usersMap.set(String(uid), projectCompactAdminUser(String(uid), data));
      });
    }
  };

  const bootUsersListeners = async () => {
    if (isAuthorizedAdminSession()) {
      await ensureAdminLockActive(2500);
    } else {
      await ensureFirebaseAuthReady(2500);
    }
    if (cancelled) return;

    if (db && !isFirestoreQuotaBlocked()) {
      // 1. Live stream of most recently active 500 players (fast real-time updates)
      try {
        const recentQ = query(collection(db, 'users'), orderBy('updatedAt', 'desc'), limit(500));
        unsubFs = onSnapshot(recentQ, (snapshot) => {
          ingestSnapshot(snapshot);
          scheduleEmit();
        }, (err) => {
          // Fallback if some records lack updatedAt or index is warming
          if (!isFirestoreQuotaBlocked()) {
            try {
              unsubFs = onSnapshot(query(collection(db, 'users'), limit(500)), (snap) => {
                ingestSnapshot(snap);
                scheduleEmit();
              }, (e2) => markFirestoreQuotaBlocked(e2));
            } catch (e3) {}
          }
        });
      } catch (e) {}

      // 2. Non-blocking cursor pagination to load 10,000+ players in chunks of 2,000
      (async () => {
        try {
          let lastDoc = null;
          let fetchedPages = 0;
          while (!cancelled && !isFirestoreQuotaBlocked() && fetchedPages < 25) {
            const pageQ = lastDoc
              ? query(collection(db, 'users'), startAfter(lastDoc), limit(2000))
              : query(collection(db, 'users'), limit(2000));
            const snap = await withCloudTimeout(getDocs(pageQ), null, 3000);
            if (cancelled || !snap || snap.empty) break;
            ingestSnapshot(snap);
            scheduleEmit();
            lastDoc = snap.docs[snap.docs.length - 1];
            fetchedPages++;
            if (snap.docs.length < 2000) break;
            await new Promise(r => setTimeout(r, 30));
          }
        } catch (err) {
          markFirestoreQuotaBlocked(err);
        }
      })();
    }

    // Fallback / initial RTDB snapshot load once without attaching 10k-node real-time flood
    if (rtdb) {
      get(ref(rtdb, 'users')).then((snap) => {
        if (!cancelled && snap.exists()) {
          const obj = snap.val() || {};
          Object.entries(obj).forEach(([k, v]) => {
            if (!usersMap.has(String(k))) {
              usersMap.set(String(k), projectCompactAdminUser(String(k), v));
            }
          });
          scheduleEmit();
        }
      }).catch(() => {});
    }
  };
  bootUsersListeners();

  return () => {
    cancelled = true;
    clearTimeout(flushTimer);
    if (typeof unsubFs === 'function') unsubFs();
  };
}

/**
 * Single-Person Admin Exclusive Access Lock (Firestore + RTDB + Local)
 * Stores `holderAuthUid` so Firestore & RTDB security rules enforce 1-person Admin access server-side.
 */
async function acquireSingleAdminLock(deviceId, sessionToken) {
  const now = Date.now();
  const dev = String(deviceId || '').trim();
  const tok = String(sessionToken || '').trim();
  if (!dev || !tok) return { ok: false, error: 'Missing admin session identifiers.' };

  await ensureFirebaseAuthReady(2500);
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';

  const validateLock = (existing) => {
    if (!existing || !existing.active) return true;
    const age = now - Number(existing.updatedAt || 0);
    if (age > ADMIN_LOCK_TTL_MS) return true;
    return String(existing.holderDeviceId || '') === dev
      || String(existing.sessionToken || '') === tok
      || (authUid && String(existing.holderAuthUid || '') === authUid);
  };

  // Local lock check first
  try {
    const rawLocal = localStorage.getItem(ADMIN_LOCAL_LOCK_KEY);
    if (rawLocal) {
      const localLock = JSON.parse(rawLocal);
      if (!validateLock(localLock)) {
        return { ok: false, blockedByOther: true, error: '🚫 Admin Access Restricted to 1 Person! Another device holds the active Admin lock.' };
      }
    }
  } catch (e) {}

  const lockPayload = {
    active: true,
    adminUser: '400@kp',
    holderDeviceId: dev,
    holderAuthUid: authUid,
    sessionToken: tok,
    updatedAt: now
  };

  // Cloud Firestore lock check & acquire
  if (db && !isFirestoreQuotaBlocked() && !isBrowserOffline()) {
    try {
      const lockRef = doc(db, 'system', 'admin_lock');
      const snap = await withCloudTimeout(getDoc(lockRef), null, 2500);
      if (snap && snap.exists && snap.exists() && !validateLock(snap.data())) {
        return { ok: false, blockedByOther: true, error: '🚫 Admin Access Restricted to 1 Person! Another administrator session is currently active.' };
      }
      await withFirestoreWriteTimeout(setDoc(lockRef, lockPayload), 2500);
    } catch (err) {
      markFirestoreQuotaBlocked(err);
    }
  }

  if (rtdb && !isBrowserOffline()) {
    try {
      const rtSnap = await withCloudTimeout(get(ref(rtdb, 'system/admin_lock')), null, 2500);
      if (rtSnap && rtSnap.exists && rtSnap.exists() && !validateLock(rtSnap.val())) {
        return { ok: false, blockedByOther: true, error: '🚫 Admin Access Restricted to 1 Person! Another administrator session is currently active.' };
      }
      await withRtdbWriteTimeout(set(ref(rtdb, 'system/admin_lock'), lockPayload), 2500);
    } catch (e) {}
  }

  try { localStorage.setItem(ADMIN_LOCAL_LOCK_KEY, JSON.stringify(lockPayload)); } catch (e) {}
  try {
    const ch = new BroadcastChannel(ADMIN_LOCK_CHANNEL_NAME);
    ch.postMessage({ type: 'ADMIN_LOCK_UPDATED', lock: lockPayload });
    ch.close();
  } catch (e) {}
  return { ok: true, lock: lockPayload };
}

async function heartbeatSingleAdminLock(deviceId, sessionToken) {
  const now = Date.now();
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
  const payload = {
    active: true,
    adminUser: '400@kp',
    holderDeviceId: String(deviceId || ''),
    holderAuthUid: authUid,
    sessionToken: String(sessionToken || ''),
    updatedAt: now
  };
  try { localStorage.setItem(ADMIN_LOCAL_LOCK_KEY, JSON.stringify(payload)); } catch (e) {}
  if (db && !isFirestoreQuotaBlocked()) {
    setDoc(doc(db, 'system', 'admin_lock'), payload, { merge: true }).catch(() => {});
  }
  if (rtdb) {
    set(ref(rtdb, 'system/admin_lock'), payload).catch(() => {});
  }
}

async function ensureAdminLockActive(timeoutMs = 2500) {
  if (!isAuthorizedAdminSession() || isBrowserOffline()) return false;
  const authUser = (auth && auth.currentUser && auth.currentUser.uid)
    ? auth.currentUser
    : await ensureFirebaseAuthReady(timeoutMs);
  const authUid = (authUser && authUser.uid) || (auth && auth.currentUser && auth.currentUser.uid) || '';
  if (!authUid) return false;
  let localLock = {};
  try { localLock = JSON.parse(localStorage.getItem(ADMIN_LOCAL_LOCK_KEY) || '{}') || {}; } catch (e) {}
  const dev = String(localLock.holderDeviceId || '').trim();
  const tok = String(localLock.sessionToken || '').trim();
  const now = Date.now();
  const stale = !localLock.active
    || localLock.adminUser !== '400@kp'
    || String(localLock.holderAuthUid || '') !== authUid
    || (now - Number(localLock.updatedAt || 0)) > 90000;
  if (!stale) return true;
  if (dev && tok) {
    const res = await acquireSingleAdminLock(dev, tok);
    if (res && res.ok) return true;
  }
  const fallbackPayload = {
    active: true,
    adminUser: '400@kp',
    holderDeviceId: dev || 'admin_session',
    holderAuthUid: authUid,
    sessionToken: tok || ('adm_' + now),
    updatedAt: now
  };
  try { localStorage.setItem(ADMIN_LOCAL_LOCK_KEY, JSON.stringify(fallbackPayload)); } catch (e) {}
  if (db && !isFirestoreQuotaBlocked()) {
    try { await withFirestoreWriteTimeout(setDoc(doc(db, 'system', 'admin_lock'), fallbackPayload, { merge: true }), timeoutMs); } catch (e) {}
  }
  if (rtdb) {
    try { await withRtdbWriteTimeout(set(ref(rtdb, 'system/admin_lock'), fallbackPayload), timeoutMs); } catch (e) {}
  }
  return true;
}

async function releaseSingleAdminLock(sessionToken) {
  const tok = String(sessionToken || '');
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
  const cleared = { active: false, adminUser: '400@kp', holderDeviceId: '', holderAuthUid: '', sessionToken: '', releasedAt: Date.now(), updatedAt: Date.now() };
  try {
    const cur = JSON.parse(localStorage.getItem(ADMIN_LOCAL_LOCK_KEY) || '{}');
    if (!tok || !cur.sessionToken || cur.sessionToken === tok) {
      localStorage.setItem(ADMIN_LOCAL_LOCK_KEY, JSON.stringify(cleared));
    }
  } catch (e) {}
  if (db && !isFirestoreQuotaBlocked() && !isBrowserOffline()) {
    try {
      const snap = await withCloudTimeout(getDoc(doc(db, 'system', 'admin_lock')), null, 2500);
      const d = (snap && snap.exists && snap.exists()) ? snap.data() : {};
      if (!tok || !d.sessionToken || d.sessionToken === tok || (authUid && d.holderAuthUid === authUid)) {
        await withFirestoreWriteTimeout(setDoc(doc(db, 'system', 'admin_lock'), cleared), 2500);
      }
    } catch (e) {}
  }
  if (rtdb && !isBrowserOffline()) {
    try {
      const snap = await withCloudTimeout(get(ref(rtdb, 'system/admin_lock')), null, 2500);
      const d = (snap && snap.exists && snap.exists()) ? snap.val() : {};
      if (!tok || !d.sessionToken || d.sessionToken === tok || (authUid && d.holderAuthUid === authUid)) {
        await withRtdbWriteTimeout(set(ref(rtdb, 'system/admin_lock'), cleared), 2500);
      }
    } catch (e) {}
  }
}

function listenToAdminLock(callback) {
  let unsubFs = null;
  let unsubRt = null;
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubFs = onSnapshot(doc(db, 'system', 'admin_lock'), (snap) => {
        if (snap.exists() && typeof callback === 'function') callback(snap.data());
      }, () => {});
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRt = onValue(ref(rtdb, 'system/admin_lock'), (snap) => {
        if (snap.exists() && typeof callback === 'function') callback(snap.val());
      }, () => {});
    } catch (e) {}
  }
  return () => {
    if (typeof unsubFs === 'function') unsubFs();
    if (typeof unsubRt === 'function') unsubRt();
  };
}

/**
 * Save user balances to Firestore & RTDB (compatibility wrapper)
 */
async function saveUserToCloud(user) {
  if (!user || !user.id) return false;
  if (isBrowserOffline()) return false;
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const resolvedName = String(user.displayName || user.name || '').trim();
  const nowTs = Date.now();
  const payload = { ...user, balanceUpdatedAt: nowTs, updatedAt: nowTs };
  if (resolvedName) {
    payload.displayName = resolvedName;
    payload.name = resolvedName;
    payload.displayNameLower = resolvedName.toLowerCase();
  }
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'users', String(user.id)), payload, { merge: true }), 2500));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(update(ref(rtdb, 'users/' + String(user.id)), payload), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

/**
 * Reset all local storage keys, session data, balances, levels, and progress to clean initial defaults.
 * Called when an admin resets or deletes the current active player session, or upon receiving a reset broadcast.
 */
function resetLocalPlayerSessionKeys() {
  console.log("%c[Firebase Cloud] Resetting local player session to clean zero/default state...", "color: #f59e0b; font-weight: bold;");
  isInternalSync = true;
  try {
    // 1. Balances to 0
    rawSetItem('task_game_coins', '0');
    rawSetItem('task_game_coins_alt', '0');
    rawSetItem('user_coins', '0');
    rawSetItem('task_game_stars', '0');
    rawSetItem('user_stars', '0');
    rawSetItem('task_user_tickets', '0');
    rawSetItem('user_tickets', '0');
    rawSetItem('task_game_tickets', '0');
    rawSetItem('task_user_diamonds', '0');
    rawSetItem('user_diamonds', '0');

    // 2. Levels, XP & Energy to initial defaults
    rawSetItem('player_level', 'LVL 1 • NOVICE');
    rawSetItem('player_xp', '0');
    rawSetItem('player_energy', '100');
    rawSetItem('task_pass_level', '0');
    rawSetItem('task_pass_current_tasks', '0');
    rawSetItem('task_pass_total_completed', '0');
    rawSetItem('task_level_2_unlocked', 'false');
    rawSetItem('task_selected_level_tab', '1');

    // 3. Tasks, Completion Records & Counters
    rawSetItem('completed_tasks_count', '0');
    rawSetItem('task_game_total_tasks_completed', '0');
    rawSetItem('task_game_total_tasks', '0');
    rawSetItem('task_game_completed_tasks', '{}');
    rawSetItem('task_completed_tasks', '{}');
    rawSetItem('task_unlocked_tasks', '{}');
    rawSetItem('tap_empire_common_completed_ids', '{}');
    rawSetItem('tap_empire_google_completed_ids', '[]');
    rawSetItem('tap_empire_star_unlocked_costs', '{}');
    rawSetItem('tap_empire_pro_group_state', '{}');
    rawSetItem('tap_empire_opened_tasks', '{}');
    rawSetItem('task_last_diamond_completed_count', '0');

    // 4. Events, Passes, Milestones & Offers
    rawSetItem('task_game_event_tasks', '0');
    rawSetItem('task_game_event_tasks_count', '0');
    rawSetItem('event_pack_completed_count', '0');
    rawSetItem('task_vip_pass_active', 'false');
    rawSetItem('season_6_pass_activated', 'false');
    rawSetItem('season_battle_pass_claimed', '{}');
    rawSetItem('task_pass_claim_all_used', 'false');
    rawSetItem('task_pass_claim_all_season_id', '0');
    rawSetItem('task_pass_claim_all_at', '0');
    rawSetItem('task_pass_claim_all_summary', '{}');
    rawSetItem('tap_empire_pass_history', '{}');
    rawSetItem('task_event_gift_credits', '0');
    rawSetItem('task_pass_credited_level', '0');
    rawSetItem('task_pass_credits_season_id', '1');
    rawSetItem('season_event_gifts_claimed', '{}');
    rawSetItem('season_mega_gift_claimed', '{}');
    rawSetItem('wallet_one_time_offer_claimed', 'false');
    rawSetItem('wallet_claimed_offers', '{}');
    rawSetItem('wallet_ultra_task_credits', '0');
    rawSetItem('wallet_ultra_total_completed', '0');
    localStorage.removeItem('tap_empire_vip_plan');
    localStorage.removeItem('wallet_time_offer_end');
    localStorage.removeItem('wallet_time_offer_hrs');
    localStorage.removeItem('wallet_ultra_claimed_milestones');
    localStorage.removeItem('premium_vip_activated_at');
    localStorage.removeItem('season_pass_start_date');

    // 5. Streaks, Claims, Daily Rewards & Ad Limits
    rawSetItem('task_daily_streak_count', '0');
    rawSetItem('task_daily_streak_last_date', '');
    rawSetItem('task_daily_streak_penalty_date', '');
    rawSetItem('task_game_login_streak', '0');
    rawSetItem('task_game_streak_days', '0');
    rawSetItem('task_win_streak', '0');
    rawSetItem('user_streak_days', '0');
    rawSetItem('task_game_claims', '{}');
    rawSetItem('task_coins_won_today', '0');
    rawSetItem('ads_watched_count', '0');
    rawSetItem('task_game_ads_watched_count', '0');
    rawSetItem('task_game_shop_bonus_limit', '0');
    localStorage.removeItem('shop_last_free_coins_at');
    localStorage.removeItem('shop_last_free_tickets_at');
    localStorage.removeItem('player_contact_info');
    localStorage.removeItem('player_whatsapp');

    // 6. Mini games & Spins/Chests activities
    rawSetItem('pandemic_rolls', '33');
    rawSetItem('pandemic_dna', '0');
    rawSetItem('pandemic_barriers', '0');
    rawSetItem('pandemic_turkey_pct', '0');
    rawSetItem('pandemic_gov_tier', '1');
    rawSetItem('task_games_played', '0');
    rawSetItem('task_games_played_today', '0');
    localStorage.removeItem('sunflower_game_state');
    localStorage.removeItem('honeybee_game_state');
    localStorage.removeItem('pandemic_state');

    // 7. Transactions, Cashout history, Shop unlocks, Feedback/Tickets & Referrals
    rawSetItem('task_game_withdrawals', '[]');
    rawSetItem('task_game_stars_transactions', '[]');
    rawSetItem('task_game_shop_unlocks', '{}');
    rawSetItem('tap_empire_pending_prizes', '{}');
    rawSetItem('task_game_daily_streak_v2', '{}');
    rawSetItem('task_game_streak_days', '0');
    rawSetItem('referral_star_milestones_claimed', '{}');
    rawSetItem('user_support_tickets', '[]');
    rawSetItem('task_game_referrals_list', '[]');
    rawSetItem('task_referral_count', '0');
    localStorage.removeItem('task_game_stars_rating');
    localStorage.removeItem('user_referral_code');
    localStorage.removeItem('task_game_user_referral_code');

    // 8. Achievements, Goals & Missions
    rawSetItem('achievements_progress', '{}');
    rawSetItem('missions_progress', '{}');

    // 9. Purge dynamic per-task, pass-season, wallet-timer and VIP verification storage keys
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (
        k.startsWith('task_opened_') ||
        k.startsWith('task_claimed_') ||
        k.startsWith('task_unlocked_') ||
        k.startsWith('extra_vip_tasks_') ||
        k.startsWith('vip_task_verified_') ||
        k.startsWith('wallet_time_offer_') ||
        (k.startsWith('season_') && k.endsWith('_pass_activated'))
      )) {
        localStorage.removeItem(k);
      }
    }

    rawSetItem('task_game_last_reset_at', Date.now().toString());
  } finally {
    isInternalSync = false;
  }

  updateAllDomBalances(0, 0, 0, 0);

  window.dispatchEvent(new CustomEvent('balance:synced', {
    detail: { coins: 0, stars: 0, tickets: 0, diamonds: 0 }
  }));
  window.dispatchEvent(new CustomEvent('balance:changed', {
    detail: { coins: 0, stars: 0, tickets: 0, diamonds: 0 }
  }));
  window.dispatchEvent(new CustomEvent('task_game_users:updated', { detail: [] }));
}

const RESERVED_SYSTEM_REF_IDS = new Set(['GLOBAL_TASKS', 'GLOBAL_APP_SETTINGS', 'LEADERBOARD_SESSIONS']);

/**
 * Reset an entire user account in Firebase Firestore to zero / initial default state.
 * Purges user data across 'users', 'players_data', 'referral_redemptions', and 'withdrawals'.
 */
async function resetUserAccountInCloud(userId, userObj = null, options = {}) {
  if (!userId) return false;
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const skipLocalBroadcast = !!(options && options.skipLocalBroadcast);
  console.log(`%c[Firebase Cloud] Resetting ALL data to initial zero/default for user "${userId}"...`, "color: #f59e0b; font-weight: bold;");

  const altUid = (userObj && userObj.uid && userObj.uid !== userId) ? userObj.uid : null;
  const now = Date.now();
  const userName = (userObj && (userObj.name || userObj.displayName)) || 'Player';
  const userEmail = (userObj && userObj.email) !== undefined ? userObj.email : `${userId}@novatasks.io`;
  const userAvatar = (userObj && userObj.avatar) || 'avatar-1.png';
  const userRole = (userObj && userObj.role === 'vip') ? 'vip' : 'player';

  const cleanInitialData = {
    uid: String(userId),
    id: String(userId),
    displayName: userName,
    name: userName,
    displayNameLower: String(userName).trim().toLowerCase(),
    email: userEmail,
    avatar: userAvatar,
    role: userRole,
    coins: 0,
    stars: 0,
    tickets: 0,
    diamonds: 0,
    bronzeCoins: 0,
    silverCoins: 0,
    silverBundlesAwarded: 0,
    ultraCredits: 0,
    ultraTotalCompleted: 0,
    claimedWalletOffers: {},
    oneTimeOfferClaimed: false,
    xp: 0,
    energy: 100,
    level: 'LVL 1 • NOVICE',
    passLevel: 0,
    passTotalCompleted: 0,
    claimAllUsed: false,
    claimAllSeasonId: 0,
    claimAllAt: 0,
    claimAllSummary: {},
    passHistory: {},
    tasksCompleted: 0,
    totalTasks: 0,
    eventTasks: 0,
    adsWatched: 0,
    streakCount: 0,
    lastStreakDate: '',
    vipActive: false,
    vipPlan: null,
    passActivated: false,
    lastAdCoinsAt: 0,
    lastAdTicketsAt: 0,
    referralCode: '',
    referralCount: 0,
    referrals: [],
    completedTasks: {},
    unlockedTasks: {},
    commonCompletedIds: {},
    storyCompletedIds: [],
    videoCompletedIds: [],
    starUnlockedCosts: {},
    proGroupState: {},
    claims: {},
    claimedMilestones: {},
    gameStats: {
      gamesPlayed: 0,
      coinsWonToday: 0,
      winStreak: 0
    },
    status: (userObj && userObj.status) || 'active',
    resetAt: now,
    updatedAt: now
  };

  if (rtdb) {
    await withCloudTimeout(set(ref(rtdb, 'users/' + String(userId)), cleanInitialData), null, 2000);
    if (altUid) {
      await withCloudTimeout(set(ref(rtdb, 'users/' + String(altUid)), { ...cleanInitialData, uid: String(altUid), id: String(altUid) }), null, 2000);
    }
    await withCloudTimeout(set(ref(rtdb, 'players_data/' + String(userId)), null), null, 2000);
  }

  // 1. Reset 'users' document to clean initial state (indexed queries — safe at 10,000+ players)
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      await withCloudTimeout(setDoc(doc(db, 'users', String(userId)), cleanInitialData), null, 2500);
    } catch (e) {
      markFirestoreQuotaBlocked(e);
    }

    if (altUid && !isFirestoreQuotaBlocked()) {
      await withCloudTimeout(setDoc(doc(db, 'users', String(altUid)), { ...cleanInitialData, uid: String(altUid), id: String(altUid) }), null, 2000);
    }

    // 2. Purge user records from 'players_data' via indexed userId query
    try {
      const pSnap = await withCloudTimeout(getDocs(query(collection(db, 'players_data'), where('userId', '==', String(userId)), limit(100))), null, 2500);
      if (pSnap && pSnap.docs) {
        await Promise.all(pSnap.docs.map(d => withCloudTimeout(deleteDoc(doc(db, 'players_data', d.id)), null, 1800)));
      }
    } catch (e) {}

    // 3. Purge user redemptions from 'referral_redemptions' via indexed query
    try {
      const redSnap = await withCloudTimeout(getDocs(query(collection(db, 'referral_redemptions'), where('redeemedByUserId', '==', String(userId)), limit(50))), null, 2500);
      if (redSnap && redSnap.docs) {
        await Promise.all(redSnap.docs.map(d => withCloudTimeout(deleteDoc(doc(db, 'referral_redemptions', d.id)), null, 1800)));
      }
    } catch (e) {}

    // 4. Purge user withdrawals from 'withdrawals' via indexed query
    try {
      const wdSnap = await withCloudTimeout(getDocs(query(collection(db, 'withdrawals'), where('userId', '==', String(userId)), limit(100))), null, 2500);
      if (wdSnap && wdSnap.docs) {
        await Promise.all(wdSnap.docs.map(async (d) => {
          await withCloudTimeout(deleteDoc(doc(db, 'withdrawals', d.id)), null, 1800);
          if (rtdb) await withCloudTimeout(set(ref(rtdb, 'withdrawals/' + d.id), null), null, 1800);
        }));
      }
    } catch (e) {}
  }

  if (!skipLocalBroadcast) {
    // 5. If this is current local player session, reset local player storage
    const currentUid = (typeof getEffectivePlayerUid === 'function') ? getEffectivePlayerUid() : localStorage.getItem('player_uid');
    const currentName = localStorage.getItem('player_username');
    if (userId === currentUid || (altUid && altUid === currentUid) || (userObj && userObj.name && currentName === userObj.name)) {
      resetLocalPlayerSessionKeys();
    }

    // 6. Broadcast reset across all open tabs
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({
        type: 'USER_DATA_RESET',
        userId: userId,
        altUid: altUid,
        userName: userName,
        timestamp: now
      });
      ch.postMessage({
        type: 'BALANCES_UPDATED',
        coins: 0,
        stars: 0,
        tickets: 0,
        diamonds: 0,
        timestamp: now
      });
      ch.close();
    } catch (e) {}
  }

  console.log(`%c[Firebase Cloud] User "${userId}" all data successfully reset to zero/default.`, "color: #10b981; font-weight: bold;");
  return true;
}

async function _deleteCloudRecordsForUser(userId, altUid = null) {
  if (!userId) return;
  if (rtdb) {
    await withCloudTimeout(set(ref(rtdb, 'users/' + String(userId)), null), null, 2000);
    if (altUid) await withCloudTimeout(set(ref(rtdb, 'users/' + String(altUid)), null), null, 2000);
    await withCloudTimeout(set(ref(rtdb, 'players_data/' + String(userId)), null), null, 2000);
  }

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      await withCloudTimeout(deleteDoc(doc(db, 'users', String(userId))), null, 2200);
    } catch (e) { markFirestoreQuotaBlocked(e); }
    if (altUid && !isFirestoreQuotaBlocked()) {
      await withCloudTimeout(deleteDoc(doc(db, 'users', String(altUid))), null, 2000);
    }

    try {
      const pSnap = await withCloudTimeout(getDocs(query(collection(db, 'players_data'), where('userId', '==', String(userId)), limit(100))), null, 2200);
      if (pSnap && pSnap.docs) {
        await Promise.all(pSnap.docs.map(d => withCloudTimeout(deleteDoc(doc(db, 'players_data', d.id)), null, 1800)));
      }
    } catch (e) {}

    try {
      const codesSnap = await withCloudTimeout(getDocs(query(collection(db, 'referral_codes'), where('userId', '==', String(userId)), limit(25))), null, 2200);
      if (codesSnap && codesSnap.docs) {
        await Promise.all(codesSnap.docs.map(async (d) => {
          if (!RESERVED_SYSTEM_REF_IDS.has(d.id)) {
            await withCloudTimeout(deleteDoc(doc(db, 'referral_codes', d.id)), null, 1800);
            if (rtdb) await withCloudTimeout(set(ref(rtdb, 'referral_codes/' + d.id), null), null, 1800);
          }
        }));
      }
    } catch (e) {}

    try {
      const redSnap = await withCloudTimeout(getDocs(query(collection(db, 'referral_redemptions'), where('redeemedByUserId', '==', String(userId)), limit(50))), null, 2200);
      if (redSnap && redSnap.docs) {
        await Promise.all(redSnap.docs.map(async (d) => {
          await withCloudTimeout(deleteDoc(doc(db, 'referral_redemptions', d.id)), null, 1800);
          if (rtdb) await withCloudTimeout(set(ref(rtdb, 'referral_redemptions/' + d.id), null), null, 1800);
        }));
      }
    } catch (e) {}

    try {
      const wdSnap = await withCloudTimeout(getDocs(query(collection(db, 'withdrawals'), where('userId', '==', String(userId)), limit(100))), null, 2200);
      if (wdSnap && wdSnap.docs) {
        await Promise.all(wdSnap.docs.map(async (d) => {
          await withCloudTimeout(deleteDoc(doc(db, 'withdrawals', d.id)), null, 1800);
          if (rtdb) await withCloudTimeout(set(ref(rtdb, 'withdrawals/' + d.id), null), null, 1800);
        }));
      }
    } catch (e) {}
  }
}

/**
 * Completely remove all data for a deleted user from Firebase Firestore & RTDB
 * Uses indexed queries — safe at 10,000+ players.
 */
async function deleteUserFromCloud(userId, userObj = null) {
  if (!userId) return false;
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  console.log(`%c[Firebase Cloud] Deleting all data for user "${userId}"...`, "color: #ef4444; font-weight: bold;");

  const altUid = (userObj && userObj.uid && userObj.uid !== userId) ? userObj.uid : null;
  await _deleteCloudRecordsForUser(userId, altUid);

  // 6. Clean local referral codes cache
  try {
    const rawLocal = localStorage.getItem('task_game_cloud_referral_codes');
    if (rawLocal) {
      const codes = JSON.parse(rawLocal);
      let changed = false;
      for (const k of Object.keys(codes)) {
        if (codes[k].userId === userId || (userObj && codes[k].userName === userObj.name)) {
          delete codes[k];
          changed = true;
        }
      }
      if (changed) localStorage.setItem('task_game_cloud_referral_codes', JSON.stringify(codes));
    }
  } catch (e) {}

  // 6.5 If this deleted user is current local player session, reset credentials and all local player data
  const currentUid = (typeof getEffectivePlayerUid === 'function') ? getEffectivePlayerUid() : localStorage.getItem('player_uid');
  const currentName = localStorage.getItem('player_username');
  if (userId === currentUid || (altUid && altUid === currentUid) || (userObj && userObj.name && currentName === userObj.name)) {
    localStorage.removeItem('player_uid');
    localStorage.removeItem('player_email');
    localStorage.removeItem('player_username');
    localStorage.removeItem('player_username_confirmed');
    localStorage.removeItem('player_avatar');
    localStorage.setItem('player_logged_in', 'false');
    resetLocalPlayerSessionKeys();
  }

  // 7. Broadcast deletion across all tabs
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({
      type: 'USER_DELETED_FROM_CLOUD',
      userId: userId,
      altUid: altUid,
      userName: userObj ? userObj.name : null,
      timestamp: Date.now()
    });
    ch.close();
  } catch (e) {}

  console.log(`%c[Firebase Cloud] User "${userId}" all data successfully deleted from Firebase.`, "color: #10b981; font-weight: bold;");
  return true;
}

/**
 * Bulk-delete users (or perform a full all-users wipe) across Firestore, RTDB, and local state.
 * Respects RTDB per-child rules and preserves reserved GLOBAL_* documents.
 */
async function deleteAllUsersFromCloud(targetUsers = [], options = {}) {
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const list = Array.isArray(targetUsers) ? targetUsers : [];
  const fullWipe = !!(options && options.fullWipe);
  const deletedIds = new Set();
  const CHUNK = 12;

  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    await Promise.all(slice.map(async (u) => {
      const uid = String((u && (u.id || u.uid)) || '').trim();
      if (!uid) return;
      deletedIds.add(uid);
      const altUid = (u && u.uid && String(u.uid) !== uid) ? String(u.uid) : null;
      if (altUid) deletedIds.add(altUid);
      await _deleteCloudRecordsForUser(uid, altUid);
    }));
  }

  if (fullWipe) {
    if (db && !isFirestoreQuotaBlocked()) {
      for (const colName of ['users', 'players_data', 'referral_redemptions', 'withdrawals', 'referral_codes']) {
        try {
          for (let page = 0; page < 15 && !isFirestoreQuotaBlocked(); page++) {
            const snap = await withCloudTimeout(getDocs(query(collection(db, colName), limit(200))), null, 2500);
            if (!snap || snap.empty) break;
            const docsToDel = colName === 'referral_codes'
              ? snap.docs.filter(d => !RESERVED_SYSTEM_REF_IDS.has(d.id))
              : snap.docs;
            if (!docsToDel.length) break;
            for (let j = 0; j < docsToDel.length; j += 25) {
              await Promise.all(docsToDel.slice(j, j + 25).map(d => {
                if (colName === 'users') deletedIds.add(String(d.id));
                return withCloudTimeout(deleteDoc(d.ref), null, 1800);
              }));
            }
            if (docsToDel.length < 200) break;
          }
        } catch (e) {}
      }
    }

    if (rtdb) {
      for (const rtdbNode of ['users', 'players_data', 'withdrawals', 'referral_redemptions', 'referral_codes']) {
        try {
          const snap = await withCloudTimeout(get(ref(rtdb, rtdbNode)), null, 2200);
          if (snap && snap.exists()) {
            const keys = Object.keys(snap.val() || {}).filter(k => rtdbNode !== 'referral_codes' || !RESERVED_SYSTEM_REF_IDS.has(k));
            for (let j = 0; j < keys.length; j += 25) {
              await Promise.all(keys.slice(j, j + 25).map(k => {
                if (rtdbNode === 'users') deletedIds.add(String(k));
                return withCloudTimeout(set(ref(rtdb, `${rtdbNode}/${k}`), null), null, 1800);
              }));
            }
          }
        } catch (e) {}
      }
    }
  }

  try {
    const rawLocal = localStorage.getItem('task_game_cloud_referral_codes');
    if (rawLocal) {
      if (fullWipe) {
        localStorage.removeItem('task_game_cloud_referral_codes');
      } else {
        const codes = JSON.parse(rawLocal);
        let changed = false;
        for (const k of Object.keys(codes)) {
          if (deletedIds.has(String(codes[k].userId || ''))) {
            delete codes[k];
            changed = true;
          }
        }
        if (changed) localStorage.setItem('task_game_cloud_referral_codes', JSON.stringify(codes));
      }
    }
  } catch (e) {}

  const currentUid = (typeof getEffectivePlayerUid === 'function') ? getEffectivePlayerUid() : localStorage.getItem('player_uid');
  if (fullWipe || (currentUid && deletedIds.has(String(currentUid)))) {
    localStorage.removeItem('player_uid');
    localStorage.removeItem('player_email');
    localStorage.removeItem('player_username');
    localStorage.removeItem('player_username_confirmed');
    localStorage.removeItem('player_avatar');
    localStorage.setItem('player_logged_in', 'false');
    resetLocalPlayerSessionKeys();
  }

  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({
      type: 'USERS_DELETED_ALL',
      fullWipe,
      deletedIds: Array.from(deletedIds),
      timestamp: Date.now()
    });
    ch.close();
  } catch (e) {}

  return { ok: true, deletedCount: deletedIds.size };
}

/**
 * Bulk-reset/remove game data (balances, missions, claims, streaks, pass progress) for multiple users.
 */
async function resetAllUsersInCloud(targetUsers = []) {
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const list = Array.isArray(targetUsers) ? targetUsers : [];
  const resetIds = [];
  const CHUNK = 10;

  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    await Promise.all(slice.map(async (u) => {
      const uid = String((u && (u.id || u.uid)) || '').trim();
      if (!uid) return;
      resetIds.push(uid);
      if (u && u.uid && String(u.uid) !== uid) resetIds.push(String(u.uid));
      await resetUserAccountInCloud(uid, u, { skipLocalBroadcast: true });
    }));
  }

  const currentUid = (typeof getEffectivePlayerUid === 'function') ? getEffectivePlayerUid() : localStorage.getItem('player_uid');
  const currentName = (localStorage.getItem('player_username') || '').trim().toLowerCase();
  const includesSelf = list.some(u => {
    const uid = String((u && (u.id || u.uid)) || '').trim();
    const uName = String((u && (u.name || u.displayName)) || '').trim().toLowerCase();
    return (currentUid && (uid === currentUid || (u && u.uid && String(u.uid) === currentUid))) || (currentName && uName && uName === currentName);
  });
  if (includesSelf) {
    resetLocalPlayerSessionKeys();
  }

  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({
      type: 'USERS_DATA_RESET_ALL',
      resetIds,
      timestamp: Date.now()
    });
    ch.postMessage({
      type: 'BALANCES_UPDATED',
      coins: 0,
      stars: 0,
      tickets: 0,
      diamonds: 0,
      timestamp: Date.now()
    });
    ch.close();
  } catch (e) {}

  return { ok: true, resetCount: resetIds.length };
}

// Register user's unique referral code in Firebase Firestore & RTDB
async function registerReferralCodeInCloud(code, userId, userName) {
  if (!code) return false;
  const cleanCode = String(code).trim().toUpperCase();
  if (!cleanCode || RESERVED_SYSTEM_REF_IDS.has(cleanCode)) return false;
  await ensureFirebaseAuthReady(2000);
  const currentUid = auth && auth.currentUser ? auth.currentUser.uid : (userId || getEffectivePlayerUid());
  const referralData = {
    code: cleanCode,
    userId: String(currentUid),
    userName: userName || 'Player',
    rewardCoins: 100,
    updatedAt: Date.now()
  };

  try {
    const rawLocal = localStorage.getItem('task_game_cloud_referral_codes');
    const localCodes = rawLocal ? JSON.parse(rawLocal) : {};
    localCodes[cleanCode] = referralData;
    localStorage.setItem('task_game_cloud_referral_codes', JSON.stringify(localCodes));
  } catch (e) {}

  try {
    const rawAll = localStorage.getItem('task_game_all_registered_codes');
    const allCodes = rawAll ? JSON.parse(rawAll) : {};
    allCodes[cleanCode] = referralData;
    localStorage.setItem('task_game_all_registered_codes', JSON.stringify(allCodes));
  } catch (e) {}

  if (!isBrowserOffline()) {
    const jobs = [];
    if (db && !isFirestoreQuotaBlocked()) {
      jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'referral_codes', cleanCode), referralData, { merge: true }), 2500));
    }
    if (rtdb) {
      jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'referral_codes/' + cleanCode), referralData), 2500));
    }
    if (jobs.length) await Promise.all(jobs);
  }
  return true;
}

/**
 * Verify a referral code with Firebase Firestore & RTDB fallback
 */
async function verifyReferralCodeInCloud(code, currentUserId) {
  if (!code) {
    return { valid: false, error: 'Please enter a referral code to verify.' };
  }
  const cleanCode = String(code).trim().toUpperCase();
  if (RESERVED_SYSTEM_REF_IDS.has(cleanCode)) {
    return { valid: false, error: 'Invalid referral code.' };
  }

  // Self-referral check: Compare against current user's active referral code
  const myActiveCode = (localStorage.getItem('task_game_user_referral_code') || localStorage.getItem('user_referral_code') || '').toUpperCase();
  if (myActiveCode && cleanCode === myActiveCode) {
    return {
      valid: false,
      error: 'You cannot redeem your own profile referral code!'
    };
  }

  if (!isBrowserOffline()) {
    await ensureFirebaseAuthReady(2500);
  }
  let cloudData = null;

  if (db && !isFirestoreQuotaBlocked() && !isBrowserOffline()) {
    try {
      const snap = await withCloudTimeout(getDoc(doc(db, 'referral_codes', cleanCode)), null, 2500);
      if (snap && snap.exists && snap.exists()) cloudData = snap.data();
    } catch (err) {
      markFirestoreQuotaBlocked(err);
    }
  }

  if (!cloudData && rtdb && !isBrowserOffline()) {
    try {
      const rSnap = await withCloudTimeout(get(ref(rtdb, 'referral_codes/' + cleanCode)), null, 2500);
      if (rSnap && rSnap.exists && rSnap.exists()) cloudData = rSnap.val();
    } catch (e) {}
  }

  if (!cloudData) {
    try {
      const rawLocal = localStorage.getItem('task_game_cloud_referral_codes');
      if (rawLocal) {
        const localCodes = JSON.parse(rawLocal);
        if (localCodes[cleanCode]) {
          cloudData = localCodes[cleanCode];
        }
      }
    } catch (e) {}
  }

  if (!cloudData) {
    try {
      const rawAll = localStorage.getItem('task_game_all_registered_codes');
      if (rawAll) {
        const allCodes = JSON.parse(rawAll);
        if (allCodes[cleanCode]) {
          cloudData = allCodes[cleanCode];
        }
      }
    } catch (e) {}
  }

  if (!cloudData) {
    try {
      const rawUsers = localStorage.getItem('task_game_users');
      if (rawUsers) {
        const users = JSON.parse(rawUsers);
        const uMatch = users.find(u => (u.referralCode && u.referralCode.toUpperCase() === cleanCode) || (u.inviteCode && u.inviteCode.toUpperCase() === cleanCode));
        if (uMatch) {
          cloudData = {
            code: cleanCode,
            userId: uMatch.id,
            userName: uMatch.name || 'Friend',
            rewardCoins: 100
          };
        }
      }
    } catch (e) {}
  }

  if (!cloudData) {
    return {
      valid: false,
      error: `Code "${cleanCode}" not found. Enter a valid registered friend code.`
    };
  }

  if (auth && auth.currentUser && cloudData.userId && String(cloudData.userId) === String(auth.currentUser.uid)) {
    return {
      valid: false,
      error: 'You cannot redeem your own profile referral code!'
    };
  }

  const currentUserName = (localStorage.getItem('player_username') || '').trim().toLowerCase();
  const ownerName = (cloudData.userName || '').trim().toLowerCase();
  if (ownerName && currentUserName && ownerName === currentUserName && myActiveCode && myActiveCode === cleanCode) {
    return {
      valid: false,
      error: 'You cannot redeem your own profile referral code!'
    };
  }

  return {
    valid: true,
    code: cleanCode,
    ownerName: cloudData.userName || 'Friend',
    ownerUserId: cloudData.userId,
    rewardCoins: 100,
    source: 'Cloud Server'
  };
}

/**
 * Record referral redemption in Firebase Firestore & RTDB
 */
async function redeemReferralCodeInCloud(code, currentUserId, currentUserName) {
  const cleanCode = String(code).trim().toUpperCase();
  if (!cleanCode || RESERVED_SYSTEM_REF_IDS.has(cleanCode)) return false;
  await ensureFirebaseAuthReady(2000);
  const effectiveUserId = (auth && auth.currentUser) ? auth.currentUser.uid : (currentUserId || getEffectivePlayerUid());
  const redKey = `${cleanCode}_${effectiveUserId}`;
  const record = {
    code: cleanCode,
    redeemedByUserId: String(effectiveUserId),
    redeemedByUserName: currentUserName || 'Player',
    rewardCoins: 100,
    redeemedAt: Date.now()
  };

  if (!isBrowserOffline()) {
    const jobs = [];
    if (db && !isFirestoreQuotaBlocked()) {
      jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'referral_redemptions', redKey), record, { merge: true }), 2500));
    }
    if (rtdb) {
      jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'referral_redemptions/' + redKey), record), 2500));
    }
    if (jobs.length) await Promise.all(jobs);
  }
  return true;
}

/**
 * Save Global Leaderboard Event to Firestore & RTDB (system/leaderboard_event)
 */
async function saveGlobalLeaderboardEventToCloud(eventData) {
  if (!eventData) return false;
  const payload = {
    ...eventData,
    updatedAt: Date.now()
  };
  try {
    localStorage.setItem('task_game_leaderboard_event', JSON.stringify(payload));
  } catch (e) {}
  if (isBrowserOffline()) return false;
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'system', 'leaderboard_event'), payload, { merge: true }), 2500));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'system/leaderboard_event'), payload), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

/**
 * Dual Real-time listener for Global Leaderboard Event (Firestore + RTDB)
 */
function listenToCloudLeaderboardEvent(callback) {
  let unsubFs = null;
  let unsubRt = null;
  let lastEventTs = 0;

  const applyEventData = (data) => {
    if (!data || !data.endTime) return;
    const ts = Number(data.updatedAt || 0) || 0;
    if (lastEventTs > 0 && ts > 0 && ts + 500 < lastEventTs) return;
    if (ts > lastEventTs) lastEventTs = ts;
    try {
      localStorage.setItem('task_game_leaderboard_event', JSON.stringify(data));
      const ch = new BroadcastChannel('nova_task_sync');
      ch.postMessage({ type: 'EVENT_SYNCED', event: data, timestamp: Date.now() });
      ch.close();
    } catch (e) {}
    if (typeof callback === 'function') {
      try { callback(data); } catch (e) {}
    }
  };

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubFs = onSnapshot(doc(db, 'system', 'leaderboard_event'), (snapshot) => {
        if (snapshot.exists()) applyEventData(snapshot.data());
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRt = onValue(ref(rtdb, 'system/leaderboard_event'), (snap) => {
        if (snap.exists()) applyEventData(snap.val());
      }, () => {});
    } catch (e) {}
  }
  return () => {
    if (typeof unsubFs === 'function') unsubFs();
    if (typeof unsubRt === 'function') unsubRt();
  };
}

/**
 * Save withdrawal to Firestore & RTDB (withdrawals/{id})
 */
async function saveWithdrawalToCloud(withdrawalData) {
  if (!withdrawalData) return false;
  try {
    await ensureFirebaseAuthReady(2000);
    const id = withdrawalData.id || ('wd_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
    const contactValue = String(withdrawalData.contactInfo || withdrawalData.whatsapp || withdrawalData.email || '').trim();
    const inferredType = withdrawalData.contactType || (contactValue.includes('@') ? 'email' : 'mobile');
    const effUid = withdrawalData.userId || getEffectivePlayerUid();
    const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : effUid;
    const payload = {
      ...withdrawalData,
      id: String(id),
      userId: String(effUid),
      ownerAuthUid: String(withdrawalData.ownerAuthUid || authUid),
      playerName: withdrawalData.playerName || withdrawalData.userName || localStorage.getItem('player_username') || 'Player',
      contactInfo: contactValue,
      contactType: inferredType,
      whatsapp: contactValue,
      email: inferredType === 'email' ? contactValue : (withdrawalData.email || ''),
      deliveryStatus: withdrawalData.deliveryStatus || 'Pending Review',
      expectedDeliveryDays: Number(withdrawalData.expectedDeliveryDays || 10),
      createdAt: withdrawalData.createdAt || Date.now(),
      status: withdrawalData.status || 'pending',
      updatedAt: Date.now()
    };
    if (isBrowserOffline()) return false;
    const jobs = [];
    if (db && !isFirestoreQuotaBlocked()) {
      jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'withdrawals', String(id)), payload, { merge: true }), 2500));
    }
    if (rtdb) {
      jobs.push(withRtdbWriteTimeout(update(ref(rtdb, 'withdrawals/' + String(id)), payload), 2500));
    }
    if (!jobs.length) return false;
    const results = await Promise.all(jobs);
    return results.some(Boolean);
  } catch (err) {
    console.warn('[Firebase] Could not save withdrawal to cloud:', err.message);
    return false;
  }
}

function maskWithdrawalContactForNonAdmin(row) {
  if (!row || typeof row !== 'object') return row;
  if (isAuthorizedAdminSession()) return row;
  const uid = getEffectivePlayerUid();
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
  if ((uid && String(row.userId || '') === String(uid)) || (authUid && String(row.ownerAuthUid || '') === String(authUid))) return row;
  return {
    ...row,
    whatsapp: '***',
    email: '***',
    contactInfo: '***',
    contact: '***'
  };
}

/**
 * Real-time listener for withdrawals in Firestore & RTDB
 * Admin streams full withdrawals queue; players query strictly own records matching security rules.
 */
function listenToCloudWithdrawals(callback) {
  const merged = new Map();
  let unsubFs = null;
  let unsubRtdb = null;
  let cancelled = false;

  const stripUndef = (obj) => {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach((k) => {
      if (obj[k] !== undefined && obj[k] !== '') out[k] = obj[k];
    });
    return out;
  };

  const mergeEntry = (id, incoming, preferIncoming = true) => {
    const key = String(id);
    const existing = merged.get(key) || {};
    const inc = stripUndef(incoming);
    const combined = preferIncoming ? { ...existing, ...inc } : { ...inc, ...existing };
    if (existing.contactInfo && existing.contactInfo !== '***' && inc.contactInfo === '***') {
      combined.contactInfo = existing.contactInfo;
    }
    combined.id = key;
    merged.set(key, combined);
  };

  const emit = () => {
    if (cancelled || typeof callback !== 'function') return;
    try {
      const localRaw = JSON.parse(localStorage.getItem('task_game_withdrawals') || '[]');
      if (Array.isArray(localRaw)) {
        localRaw.forEach((lw) => {
          if (lw && lw.id) {
            const key = String(lw.id);
            const existing = merged.get(key);
            if (!existing) {
              merged.set(key, lw);
            } else {
              const pickLocal = Number(lw.updatedAt || lw.deliveryUpdatedAt || 0) > Number(existing.updatedAt || existing.deliveryUpdatedAt || 0);
              mergeEntry(key, lw, pickLocal);
            }
          }
        });
      }
    } catch (e) {}
    const sorted = Array.from(merged.values())
      .map(maskWithdrawalContactForNonAdmin)
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    callback(sorted);
  };

  const startListeners = async () => {
    const isAdmin = isAuthorizedAdminSession();
    if (isAdmin) {
      await ensureAdminLockActive(2500);
      if (cancelled) return;
    }
    let authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
    if (!isAdmin && !authUid) {
      const u = await ensureFirebaseAuthReady(2500);
      if (cancelled) return;
      authUid = (u && u.uid) ? u.uid : '';
    }
    if (!isAdmin && !authUid) return;

    if (db && !isFirestoreQuotaBlocked()) {
      try {
        const wdSource = isAdmin
          ? collection(db, 'withdrawals')
          : query(collection(db, 'withdrawals'), where('ownerAuthUid', '==', String(authUid)), limit(100));
        unsubFs = onSnapshot(wdSource, (snapshot) => {
          snapshot.forEach((d) => mergeEntry(d.id, d.data()));
          emit();
        }, (err) => { markFirestoreQuotaBlocked(err); });
      } catch (e) {}
    }

    if (rtdb) {
      try {
        const wdRtdbRef = isAdmin
          ? ref(rtdb, 'withdrawals')
          : rtdbQuery(ref(rtdb, 'withdrawals'), orderByChild('ownerAuthUid'), equalTo(String(authUid)));
        unsubRtdb = onValue(wdRtdbRef, (snap) => {
          if (snap.exists()) {
            const obj = snap.val() || {};
            Object.entries(obj).forEach(([k, v]) => {
              if (v && typeof v === 'object') {
                const existing = merged.get(String(k));
                if (!existing || Number(v.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
                  mergeEntry(k, v);
                }
              }
            });
            emit();
          }
        }, () => {});
      } catch (e) {}
    }
  };

  startListeners();

  return () => {
    cancelled = true;
    if (typeof unsubFs === 'function') unsubFs();
    if (typeof unsubRtdb === 'function') unsubRtdb();
  };
}

/**
 * Save Admin Ad configuration to Firestore & RTDB (system/ad_config)
 */
async function saveAdConfigToCloud(config) {
  if (!config) return false;
  const resolvedZone = String(config.zoneId || config.monetagZoneId || config.adZoneId || '').trim();
  const resolvedUrl = String(config.rewardedUrl || config.adLink || config.directLink || config.link || '').trim();
  const payload = {
    ...config,
    ...(resolvedZone ? { zoneId: resolvedZone } : {}),
    ...(resolvedUrl ? { rewardedUrl: resolvedUrl, adLink: resolvedUrl } : {}),
    updatedAt: Date.now()
  };
  try { localStorage.setItem('task_game_ad_config', JSON.stringify(payload)); } catch (e) {}
  try { localStorage.setItem('tap_empire_ad_config', JSON.stringify(payload)); } catch (e) {}
  try {
    const rawSettings = localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
    if (rawSettings) {
      const parsedSettings = JSON.parse(rawSettings);
      if (parsedSettings && typeof parsedSettings === 'object') {
        parsedSettings.adConfig = { ...(parsedSettings.adConfig || {}), ...payload };
        localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(parsedSettings));
      }
    }
  } catch (e) {}
  try { window.dispatchEvent(new CustomEvent('adconfig:changed', { detail: payload })); } catch (e) {}
  if (isBrowserOffline()) return false;
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'system', 'ad_config'), payload, { merge: true }), 2500));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'system/ad_config'), payload), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

/**
 * Dual Real-time listener for Ad config in Firestore & RTDB
 */
function listenToCloudAdConfig(callback) {
  let unsubFs = null;
  let unsubRt = null;
  const applyAdConfig = (data) => {
    if (!data || typeof data !== 'object') return;
    let existing = {};
    try { existing = JSON.parse(localStorage.getItem('tap_empire_ad_config') || '{}') || {}; } catch (e) {}
    const incomingTs = Number(data.updatedAt || 0);
    const localTs = Number(existing.updatedAt || 0);
    if (incomingTs > 0 && localTs > 0 && incomingTs < localTs) return;

    const resolvedZone = String(data.zoneId || data.monetagZoneId || data.adZoneId || '').trim();
    const resolvedUrl = String(data.rewardedUrl || data.adLink || data.directLink || data.link || '').trim();
    const normalized = {
      ...data,
      ...(resolvedZone ? { zoneId: resolvedZone } : {}),
      ...(resolvedUrl ? { rewardedUrl: resolvedUrl, adLink: resolvedUrl } : {})
    };
    try {
      const json = JSON.stringify(normalized);
      localStorage.setItem('task_game_ad_config', json);
      localStorage.setItem('tap_empire_ad_config', json);
    } catch (e) {}
    try {
      const rawSettings = localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
      if (rawSettings) {
        const parsedSettings = JSON.parse(rawSettings);
        if (parsedSettings && typeof parsedSettings === 'object') {
          const curAdTs = Number((parsedSettings.adConfig && parsedSettings.adConfig.updatedAt) || 0);
          if (!parsedSettings.adConfig || incomingTs >= curAdTs) {
            parsedSettings.adConfig = { ...(parsedSettings.adConfig || {}), ...normalized };
            localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(parsedSettings));
          }
        }
      }
    } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('adconfig:changed', { detail: normalized })); } catch (e) {}
    if (typeof callback === 'function') callback(normalized);
  };
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubFs = onSnapshot(doc(db, 'system', 'ad_config'), (snapshot) => {
        if (snapshot.exists()) applyAdConfig(snapshot.data());
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRt = onValue(ref(rtdb, 'system/ad_config'), (snap) => {
        if (snap.exists()) applyAdConfig(snap.val());
      }, () => {});
    } catch (e) {}
  }
  return () => {
    if (typeof unsubFs === 'function') unsubFs();
    if (typeof unsubRt === 'function') unsubRt();
  };
}

/**
 * Bounded Real-time listener for Leaderboard Top 100 Contenders (Firestore + RTDB fallback)
 * Safe at 10,000+ players (uses indexed limit(100) query & compact caching).
 */
function listenToLeaderboardFromCloud(callback) {
  let unsubFs = null;
  let cancelled = false;

  const normalizeLbRows = (rawRows) => {
    const users = rawRows
      .filter(u => u && typeof u === 'object')
      .map(u => projectCompactAdminUser(u.id || u.uid, u))
      .filter(u => u.status !== 'suspended');
    users.sort((a, b) => (b.eventTasks - a.eventTasks) || (b.stars - a.stars) || (b.totalTasks - a.totalTasks) || (b.coins - a.coins));
    cacheCompactUsersSummary(users);
    if (typeof callback === 'function') {
      try { callback(users); } catch (e) {}
    }
  };

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      const topQ = query(collection(db, 'users'), orderBy('stars', 'desc'), limit(100));
      unsubFs = onSnapshot(topQ, (snapshot) => {
        const rows = [];
        snapshot.forEach((d) => rows.push({ id: d.id, ...(d.data() || {}) }));
        normalizeLbRows(rows);
      }, (err) => {
        if (!isFirestoreQuotaBlocked()) {
          try {
            unsubFs = onSnapshot(query(collection(db, 'users'), limit(100)), (snap) => {
              const rows = [];
              snap.forEach((d) => rows.push({ id: d.id, ...(d.data() || {}) }));
              normalizeLbRows(rows);
            }, (e2) => markFirestoreQuotaBlocked(e2));
          } catch (e3) {}
        }
      });
    } catch (e) {}
  } else if (rtdb) {
    try {
      const topRtdbQ = rtdbQuery(ref(rtdb, 'users'), orderByChild('stars'), limitToLast(100));
      get(topRtdbQ).then((snap) => {
        if (!cancelled && snap.exists()) {
          const rows = Object.entries(snap.val() || {}).map(([k, v]) => ({ id: k, ...(v || {}) }));
          normalizeLbRows(rows);
        }
      }).catch(() => {});
    } catch (e) {}
  }

  return () => {
    cancelled = true;
    if (typeof unsubFs === 'function') unsubFs();
  };
}

/**
 * Save Leaderboard Sessions history to Firestore & RTDB
 */
async function saveLeaderboardSessionsToCloud(sessions) {
  if (!Array.isArray(sessions)) return false;
  const payload = {
    sessions: sessions,
    count: sessions.length,
    updatedAt: Date.now()
  };
  try { localStorage.setItem('task_game_leaderboard_sessions', JSON.stringify(sessions)); } catch (e) {}
  if (isBrowserOffline()) return false;

  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'system', 'leaderboard_sessions'), payload, { merge: true }), 2500));
    jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'referral_codes', 'LEADERBOARD_SESSIONS'), payload, { merge: true }), 2500));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'system/leaderboard_sessions'), payload), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

/**
 * Dual Real-time listener for Leaderboard Sessions (Firestore + RTDB)
 */
function listenToCloudLeaderboardSessions(callback) {
  let unsubSys = null;
  let unsubLegacy = null;
  let unsubRt = null;

  const applySessions = (data) => {
    if (data && Array.isArray(data.sessions)) {
      try { localStorage.setItem('task_game_leaderboard_sessions', JSON.stringify(data.sessions)); } catch (e) {}
      if (typeof callback === 'function') callback(data.sessions);
    }
  };

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubSys = onSnapshot(doc(db, 'system', 'leaderboard_sessions'), (snap) => {
        if (snap.exists()) applySessions(snap.data());
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
    try {
      unsubLegacy = onSnapshot(doc(db, 'referral_codes', 'LEADERBOARD_SESSIONS'), (snap) => {
        if (snap.exists()) applySessions(snap.data());
      }, () => {});
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRt = onValue(ref(rtdb, 'system/leaderboard_sessions'), (snap) => {
        if (snap.exists()) applySessions(snap.val());
      }, () => {});
    } catch (e) {}
  }

  return () => {
    if (typeof unsubSys === 'function') unsubSys();
    if (typeof unsubLegacy === 'function') unsubLegacy();
    if (typeof unsubRt === 'function') unsubRt();
  };
}

const APP_SETTINGS_STORAGE_KEY = 'tap_empire_app_settings';
const PROCESSED_TXS_KEY = 'tap_empire_processed_txs';
const TX_LOG_STORAGE_KEY = 'tap_empire_tx_log';
const _pendingTxLocks = new Set();

const DEFAULT_APP_SETTINGS = {
  categoryLimits: {
    common: 10,
    simple: 10,
    star: 10,
    pro: 3,
    ultra: 1,
    quiz: 30,
    diamond: 10,
    story: 10,
    video: 10
  },
  telegramBotLink: 'https://t.me/',
  defaultTaskCode: 'TASK100',
  shopConfig: {
    freeCoinsAdReward: 10,
    freeTicketsAdReward: 1
  },
  starUnlock: {
    diamondCostPerTask: 1
  },
  storyVideoSilverRule: {
    storyCountRequired: 5,
    videoCountRequired: 5,
    silverCoinsReward: 1
  },
  quizDiamondExchange: {
    diamondsCost: 1,
    bronzeCoinsGain: 1,
    enabled: true
  },
  vipPlan: {
    costStars: 1000,
    dailyTasksLimit: 10,
    durationDays: 30,
    enabled: true,
    restrictions: '1,000 Stars for 10 Star Tasks/day. Resets daily at midnight local time.'
  },
  vipPlans: [
    {
      id: 'vip_500',
      title: 'VIP Silver Pass',
      badge: '⭐ STARTER PASS',
      costStars: 500,
      dailyTasksLimit: 5,
      durationDays: 7,
      enabled: true,
      restrictions: '500 Stars for 5 Star Tasks/day (7 Days). Resets daily at midnight.'
    },
    {
      id: 'vip_1000',
      title: 'VIP Gold Pass',
      badge: '👑 POPULAR PASS',
      costStars: 1000,
      dailyTasksLimit: 10,
      durationDays: 30,
      enabled: true,
      restrictions: '1,000 Stars for 10 Star Tasks/day (30 Days). Resets daily at midnight.'
    },
    {
      id: 'vip_5000',
      title: 'VIP Diamond Pass',
      badge: '💎 MAX PASS',
      costStars: 5000,
      dailyTasksLimit: 30,
      durationDays: 90,
      enabled: true,
      restrictions: '5,000 Stars for 30 Star Tasks/day (90 Days). Resets daily at midnight.'
    }
  ],
  proGroup: {
    costAmount: 5000,
    costCurrency: 'coins',
    timerMinutes: 1440,
    dailyLimit: 3,
    active: true
  },
  dailyProgression: {
    freeTasksPerDay: 10,
    dailyIncrement: 10,
    allowAdExtraTasks: true,
    adExtraTaskCount: 20
  },
  walletOffers: {
    walletSchemaVersion: 4,
    oneTimeOffer: {
      enabled: false,
      title: '₹1,000 Amazon Shopping Voucher',
      giftAmountInr: 1000,
      starCost: 10000,
      requiredUltraTasks: 50,
      deductUltraTasks: 50,
      timerHours: 48,
      countdownEndMs: 0
    },
    ultraMilestones: [
      { id: 'ultra_ms_50', title: '₹1,000 Amazon Shopping Voucher', requiredUltraTasks: 50, deductUltraTasks: 50, giftAmountInr: 1000, starCost: 10000, enabled: true },
      { id: 'ultra_ms_100', title: '₹5,000 Amazon Shopping Voucher', requiredUltraTasks: 100, deductUltraTasks: 100, giftAmountInr: 5000, starCost: 50000, enabled: true },
      { id: 'ultra_ms_250', title: '₹10,000 Amazon Shopping Voucher', requiredUltraTasks: 250, deductUltraTasks: 250, giftAmountInr: 10000, starCost: 100000, enabled: true }
    ]
  },
  eventLevels: [
    { level: 1, title: 'Level 1', requirementTasks: 1, rewardCoins: 50, rewardStars: 10, unlockCost: 0, unlockCurrency: 'coins', active: true },
    { level: 2, title: 'Level 2', requirementTasks: 5, rewardCoins: 100, rewardStars: 20, unlockCost: 0, unlockCurrency: 'coins', active: true },
    { level: 3, title: 'Level 3', requirementTasks: 15, rewardCoins: 200, rewardStars: 40, unlockCost: 0, unlockCurrency: 'coins', active: true },
    { level: 4, title: 'Level 4', requirementTasks: 30, rewardCoins: 350, rewardStars: 75, unlockCost: 0, unlockCurrency: 'coins', active: true },
    { level: 5, title: 'Level 5', requirementTasks: 50, rewardCoins: 500, rewardStars: 120, unlockCost: 0, unlockCurrency: 'coins', active: true }
  ],
  seasonPass: {
    seasonNumber: 1,
    vipPassPriceStars: 5000,
    cycleDurationMs: 21 * 86400000,
    startTime: 0,
    endTime: 0
  },
  passMegaEvents: {
    megaTitle: '₹1,000 Gift Card',
    megaAmountInr: 1000,
    megaTargetLevel: 500,
    megaSubtitle: 'Complete Pass Levels 1 to 500 to win ₹1,000 Gift Card (VIP Only)!',
    megaVipOnly: true,
    megaCreditCost: 0,
    megaDurationMinutes: 60,
    megaTaskLink: 'https://t.me/TaskEarnChannel',
    megaVerifyCode: 'GIFT1000',
    creditsPerPassLevel: 1,
    coinsPerCredit: 100,
    events: []
  },
  updatedAt: 0
};

function mergeVipPlans(basePlans, incomingPlans) {
  const def = DEFAULT_APP_SETTINGS.vipPlans;
  const fallback = Array.isArray(basePlans) && basePlans.length > 0 ? basePlans : def;
  const srcList = Array.isArray(incomingPlans) && incomingPlans.length > 0 ? incomingPlans : fallback;
  return def.map((defPlan, idx) => {
    const match = srcList.find((p) => p && (p.id === defPlan.id || Number(p.costStars) === Number(defPlan.costStars))) || srcList[idx] || {};
    return {
      id: match.id || defPlan.id,
      title: String(match.title || defPlan.title),
      badge: String(match.badge || defPlan.badge),
      costStars: Math.max(1, parseInt(match.costStars !== undefined ? match.costStars : defPlan.costStars, 10) || defPlan.costStars),
      dailyTasksLimit: Math.max(1, parseInt(match.dailyTasksLimit !== undefined ? match.dailyTasksLimit : defPlan.dailyTasksLimit, 10) || defPlan.dailyTasksLimit),
      durationDays: Math.max(1, parseInt(match.durationDays !== undefined ? match.durationDays : defPlan.durationDays, 10) || defPlan.durationDays),
      enabled: match.enabled !== false,
      restrictions: String(match.restrictions || defPlan.restrictions)
    };
  });
}

function mergeWalletOffers(baseOffers, incomingOffers) {
  const def = DEFAULT_APP_SETTINGS.walletOffers;
  const inc = incomingOffers && typeof incomingOffers === 'object' ? incomingOffers : {};
  const base = baseOffers && typeof baseOffers === 'object' ? baseOffers : def;
  const mergedOto = { ...def.oneTimeOffer, enabled: false };
  const milestones = (Array.isArray(inc.ultraMilestones) && inc.ultraMilestones.length > 0)
    ? inc.ultraMilestones
        .filter(m => m && Number(m.giftAmountInr || 0) !== 50)
        .map((m, idx) => {
          const defMs = def.ultraMilestones[idx] || def.ultraMilestones[0];
          const inrVal = Math.max(1000, parseInt(m.giftAmountInr || defMs.giftAmountInr, 10) || defMs.giftAmountInr);
          const defReq = inrVal >= 10000 ? 250 : (inrVal >= 5000 ? 100 : 50);
          const reqVal = defReq;
          const dedVal = defReq;
          const defaultStars = inrVal * 10;
          const rawStar = m.starCost !== undefined ? parseInt(m.starCost, 10) : defaultStars;
          const finalStars = (Number.isFinite(rawStar) && rawStar > 0) ? Math.max(defaultStars, rawStar) : defaultStars;
          return {
            id: m.id || defMs.id || `ultra_ms_${idx + 1}`,
            title: m.title || `₹${Number(inrVal).toLocaleString()} Amazon Shopping Voucher`,
            requiredUltraTasks: reqVal,
            deductUltraTasks: dedVal,
            giftAmountInr: inrVal,
            starCost: finalStars,
            enabled: m.enabled !== false
          };
        })
    : (Array.isArray(base.ultraMilestones) ? base.ultraMilestones : def.ultraMilestones).map(m => ({ ...m }));
  return {
    walletSchemaVersion: 4,
    oneTimeOffer: mergedOto,
    ultraMilestones: milestones
  };
}

function mergePassMegaEvents(baseCfg, incomingCfg) {
  const def = DEFAULT_APP_SETTINGS.passMegaEvents;
  const base = baseCfg && typeof baseCfg === 'object' ? baseCfg : def;
  const inc = incomingCfg && typeof incomingCfg === 'object' ? incomingCfg : {};
  const events = [];
  return {
    megaTitle: String(inc.megaTitle !== undefined ? inc.megaTitle : (base.megaTitle || def.megaTitle)).trim() || def.megaTitle,
    megaAmountInr: Math.max(1, parseInt(inc.megaAmountInr !== undefined ? inc.megaAmountInr : (base.megaAmountInr ?? def.megaAmountInr), 10) || def.megaAmountInr),
    megaTargetLevel: Math.max(1, Math.min(500, parseInt(inc.megaTargetLevel !== undefined ? inc.megaTargetLevel : (base.megaTargetLevel ?? def.megaTargetLevel), 10) || def.megaTargetLevel)),
    megaSubtitle: String(inc.megaSubtitle !== undefined ? inc.megaSubtitle : (base.megaSubtitle || def.megaSubtitle)).trim() || def.megaSubtitle,
    megaVipOnly: inc.megaVipOnly !== undefined ? inc.megaVipOnly !== false : (base.megaVipOnly !== undefined ? base.megaVipOnly !== false : true),
    megaCreditCost: Math.max(0, parseInt(inc.megaCreditCost !== undefined ? inc.megaCreditCost : (base.megaCreditCost ?? def.megaCreditCost), 10) || 0),
    megaDurationMinutes: Math.max(1, parseInt(inc.megaDurationMinutes !== undefined ? inc.megaDurationMinutes : (base.megaDurationMinutes ?? def.megaDurationMinutes), 10) || def.megaDurationMinutes || 60),
    megaTaskLink: String(inc.megaTaskLink !== undefined ? inc.megaTaskLink : (base.megaTaskLink ?? def.megaTaskLink ?? '')).trim(),
    megaVerifyCode: String(inc.megaVerifyCode !== undefined ? inc.megaVerifyCode : (base.megaVerifyCode ?? def.megaVerifyCode ?? '')).trim(),
    creditsPerPassLevel: Math.max(1, parseInt(inc.creditsPerPassLevel !== undefined ? inc.creditsPerPassLevel : (base.creditsPerPassLevel ?? def.creditsPerPassLevel), 10) || def.creditsPerPassLevel),
    coinsPerCredit: Math.max(1, parseInt(inc.coinsPerCredit !== undefined ? inc.coinsPerCredit : (base.coinsPerCredit ?? def.coinsPerCredit), 10) || def.coinsPerCredit),
    events
  };
}

function mergeAppSettings(incoming) {
  const src = incoming && typeof incoming === 'object' ? incoming : {};
  const mergedVipPlans = mergeVipPlans(DEFAULT_APP_SETTINGS.vipPlans, src.vipPlans);
  const primaryVip = mergedVipPlans.find((p) => p.id === 'vip_1000') || mergedVipPlans[1] || mergedVipPlans[0];
  return {
    categoryLimits: { ...DEFAULT_APP_SETTINGS.categoryLimits, ...(src.categoryLimits || {}) },
    shopConfig: {
      ...DEFAULT_APP_SETTINGS.shopConfig,
      ...(src.shopConfig || {})
    },
    starUnlock: {
      diamondCostPerTask: 1,
      ...(DEFAULT_APP_SETTINGS.starUnlock || {}),
      ...(src.starUnlock || {})
    },
    storyVideoSilverRule: {
      ...DEFAULT_APP_SETTINGS.storyVideoSilverRule,
      ...(src.storyVideoSilverRule || {})
    },
    quizDiamondExchange: {
      ...DEFAULT_APP_SETTINGS.quizDiamondExchange,
      ...(src.quizDiamondExchange || {})
    },
    vipPlan: { ...DEFAULT_APP_SETTINGS.vipPlan, ...(primaryVip ? { costStars: primaryVip.costStars, dailyTasksLimit: primaryVip.dailyTasksLimit, durationDays: primaryVip.durationDays, enabled: primaryVip.enabled, restrictions: primaryVip.restrictions } : {}), ...(src.vipPlan || {}) },
    vipPlans: mergedVipPlans,
    proGroup: { ...DEFAULT_APP_SETTINGS.proGroup, ...(src.proGroup || {}) },
    dailyProgression: (() => {
      const mergedProg = { ...DEFAULT_APP_SETTINGS.dailyProgression, ...(src.dailyProgression || {}) };
      if (!mergedProg.customAdExtra && Number(mergedProg.adExtraTaskCount) === 5) {
        mergedProg.adExtraTaskCount = 20;
      }
      return mergedProg;
    })(),
    walletOffers: mergeWalletOffers(DEFAULT_APP_SETTINGS.walletOffers, src.walletOffers),
    eventLevels: Array.isArray(src.eventLevels) && src.eventLevels.length > 0 ? src.eventLevels : DEFAULT_APP_SETTINGS.eventLevels.map(l => ({ ...l })),
    seasonPass: {
      seasonNumber: Math.max(1, parseInt((src.seasonPass && src.seasonPass.seasonNumber) ?? DEFAULT_APP_SETTINGS.seasonPass.seasonNumber ?? 1, 10) || 1),
      vipPassPriceStars: Math.max(1, parseInt((src.seasonPass && src.seasonPass.vipPassPriceStars) ?? src.vipPassPriceStars ?? DEFAULT_APP_SETTINGS.seasonPass.vipPassPriceStars ?? 5000, 10) || 5000),
      cycleDurationMs: Math.max(60000, parseInt((src.seasonPass && src.seasonPass.cycleDurationMs) ?? DEFAULT_APP_SETTINGS.seasonPass.cycleDurationMs ?? (21 * 86400000), 10) || (21 * 86400000)),
      startTime: Math.max(0, Number((src.seasonPass && src.seasonPass.startTime) ?? DEFAULT_APP_SETTINGS.seasonPass.startTime ?? 0) || 0),
      endTime: Math.max(0, Number((src.seasonPass && src.seasonPass.endTime) ?? DEFAULT_APP_SETTINGS.seasonPass.endTime ?? 0) || 0)
    },
    passMegaEvents: mergePassMegaEvents(DEFAULT_APP_SETTINGS.passMegaEvents, src.passMegaEvents),
    ...(Array.isArray(src.quiz) ? { quiz: src.quiz } : {}),
    ...(Array.isArray(src.unlimitedQuiz) ? { unlimitedQuiz: src.unlimitedQuiz } : {}),
    ...(Array.isArray(src.quizBank) ? { quizBank: src.quizBank } : (Array.isArray(DEFAULT_APP_SETTINGS.quizBank) ? { quizBank: DEFAULT_APP_SETTINGS.quizBank } : {})),
    ...(Array.isArray(src.quizQuestions) ? { quizQuestions: src.quizQuestions } : {}),
    ...(Array.isArray(src.quizzes) ? { quizzes: src.quizzes } : {}),
    ...(src.quizConfig && typeof src.quizConfig === 'object' ? { quizConfig: { ...src.quizConfig } } : {}),
    ...(src.quizSettings && typeof src.quizSettings === 'object' ? { quizSettings: { ...src.quizSettings } } : {}),
    ...(src.adConfig && typeof src.adConfig === 'object' ? { adConfig: { ...src.adConfig } } : {}),
    ...(src.walletWithdrawalRules && typeof src.walletWithdrawalRules === 'object'
      ? { walletWithdrawalRules: { ...src.walletWithdrawalRules } }
      : (DEFAULT_APP_SETTINGS.walletWithdrawalRules && typeof DEFAULT_APP_SETTINGS.walletWithdrawalRules === 'object' ? { walletWithdrawalRules: { ...DEFAULT_APP_SETTINGS.walletWithdrawalRules } } : {})),
    ...(src.minWithdrawStars !== undefined ? { minWithdrawStars: Number(src.minWithdrawStars) || 0 } : (src.walletWithdrawalRules && src.walletWithdrawalRules.minWithdrawStars !== undefined ? { minWithdrawStars: Number(src.walletWithdrawalRules.minWithdrawStars) || 0 } : {})),
    ...(src.dailyWithdrawLimit !== undefined ? { dailyWithdrawLimit: Number(src.dailyWithdrawLimit) || 0 } : (src.walletWithdrawalRules && src.walletWithdrawalRules.dailyWithdrawLimit !== undefined ? { dailyWithdrawLimit: Number(src.walletWithdrawalRules.dailyWithdrawLimit) || 0 } : {})),
    ...(src.withdrawProcessingNote !== undefined ? { withdrawProcessingNote: String(src.withdrawProcessingNote) } : (src.walletWithdrawalRules && src.walletWithdrawalRules.withdrawProcessingNote !== undefined ? { withdrawProcessingNote: String(src.walletWithdrawalRules.withdrawProcessingNote) } : {})),
    ...(src.withdrawalsEnabled !== undefined ? { withdrawalsEnabled: src.withdrawalsEnabled !== false } : (src.walletWithdrawalRules && src.walletWithdrawalRules.withdrawalsEnabled !== undefined ? { withdrawalsEnabled: src.walletWithdrawalRules.withdrawalsEnabled !== false } : {})),
    ...(src.telegramBotLink !== undefined ? { telegramBotLink: String(src.telegramBotLink) } : (DEFAULT_APP_SETTINGS.telegramBotLink !== undefined ? { telegramBotLink: String(DEFAULT_APP_SETTINGS.telegramBotLink) } : {})),
    ...(src.defaultTaskCode !== undefined ? { defaultTaskCode: String(src.defaultTaskCode) } : (DEFAULT_APP_SETTINGS.defaultTaskCode !== undefined ? { defaultTaskCode: String(DEFAULT_APP_SETTINGS.defaultTaskCode) } : {})),
    ...(src.passLevels && typeof src.passLevels === 'object' ? { passLevels: { ...src.passLevels } } : {}),
    updatedAt: Number(src.updatedAt || 0)
  };
}

const PASS_EVENT_STORAGE_KEY = 'tap_empire_pass_event';
const PASS_HISTORY_STORAGE_KEY = 'tap_empire_pass_history';
const DEFAULT_PASS_CYCLE_MS = 21 * 86400000;

function safeParseLocalJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function syncSeasonPassTimersToStorage(seasonPass) {
  if (!seasonPass || typeof seasonPass !== 'object') return;
  try {
    if (typeof seasonPass.startTime === 'number') {
      rawSetItem('season_pass_start_timestamp', String(seasonPass.startTime > 0 ? seasonPass.startTime : 0));
    }
    if (typeof seasonPass.endTime === 'number' && seasonPass.endTime > 0) {
      rawSetItem('season_pass_end_timestamp', String(seasonPass.endTime));
    }
    const existing = safeParseLocalJson(PASS_EVENT_STORAGE_KEY) || {};
    const mergedEvt = {
      ...existing,
      seasonNumber: Math.max(1, parseInt(seasonPass.seasonNumber || existing.seasonNumber || '1', 10) || 1),
      cycleDurationMs: Math.max(60000, parseInt(seasonPass.cycleDurationMs || existing.cycleDurationMs || DEFAULT_PASS_CYCLE_MS, 10) || DEFAULT_PASS_CYCLE_MS),
      startTime: Number(seasonPass.startTime !== undefined ? seasonPass.startTime : (existing.startTime || 0)) || 0,
      endTime: Number(seasonPass.endTime !== undefined ? seasonPass.endTime : (existing.endTime || 0)) || 0,
      updatedAt: Date.now()
    };
    rawSetItem(PASS_EVENT_STORAGE_KEY, JSON.stringify(mergedEvt));
    if (seasonPass.forceSeasonSync || seasonPass.seasonNumber !== undefined) {
      rawSetItem('task_pass_active_season_id', String(mergedEvt.seasonNumber));
    }
  } catch (e) {}
}

function getAppSettings() {
  try {
    const raw = localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
    if (raw) return mergeAppSettings(JSON.parse(raw));
  } catch (e) {}
  return mergeAppSettings({});
}

async function saveAppSettingsToCloud(partialSettings) {
  const current = getAppSettings();
  const merged = mergeAppSettings({
    ...current,
    ...(partialSettings || {}),
    categoryLimits: { ...current.categoryLimits, ...((partialSettings && partialSettings.categoryLimits) || {}) },
    shopConfig: { ...(current.shopConfig || DEFAULT_APP_SETTINGS.shopConfig), ...((partialSettings && partialSettings.shopConfig) || {}) },
    starUnlock: { ...(current.starUnlock || DEFAULT_APP_SETTINGS.starUnlock), ...((partialSettings && partialSettings.starUnlock) || {}) },
    storyVideoSilverRule: { ...(current.storyVideoSilverRule || DEFAULT_APP_SETTINGS.storyVideoSilverRule), ...((partialSettings && partialSettings.storyVideoSilverRule) || {}) },
    quizDiamondExchange: { ...(current.quizDiamondExchange || DEFAULT_APP_SETTINGS.quizDiamondExchange), ...((partialSettings && partialSettings.quizDiamondExchange) || {}) },
    vipPlan: { ...current.vipPlan, ...((partialSettings && partialSettings.vipPlan) || {}) },
    vipPlans: mergeVipPlans(current.vipPlans, partialSettings && partialSettings.vipPlans),
    proGroup: { ...current.proGroup, ...((partialSettings && partialSettings.proGroup) || {}) },
    dailyProgression: { ...current.dailyProgression, ...((partialSettings && partialSettings.dailyProgression) || {}) },
    walletOffers: mergeWalletOffers(current.walletOffers, partialSettings && partialSettings.walletOffers),
    eventLevels: (partialSettings && Array.isArray(partialSettings.eventLevels)) ? partialSettings.eventLevels : current.eventLevels,
    seasonPass: {
      ...(current.seasonPass || DEFAULT_APP_SETTINGS.seasonPass),
      ...((partialSettings && partialSettings.seasonPass) || {})
    },
    passMegaEvents: mergePassMegaEvents(current.passMegaEvents, partialSettings && partialSettings.passMegaEvents),
    updatedAt: Date.now()
  });

  localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
  syncSeasonPassTimersToStorage(merged.seasonPass);
  window.dispatchEvent(new CustomEvent('settings:changed', { detail: merged }));
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({ type: 'SETTINGS_UPDATED', settings: merged, timestamp: Date.now() });
    if (partialSettings && partialSettings.seasonPass) {
      ch.postMessage({
        type: 'SEASON_TIMER_UPDATED',
        seasonNumber: merged.seasonPass.seasonNumber,
        startTime: merged.seasonPass.startTime,
        endTime: merged.seasonPass.endTime,
        timestamp: Date.now()
      });
    }
    ch.close();
  } catch (e) {}

  if (isBrowserOffline()) {
    return false;
  }
  if (isAuthorizedAdminSession()) await ensureAdminLockActive(2500);
  else await ensureFirebaseAuthReady(2500);
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    const settingsJson = JSON.stringify(merged);
    jobs.push(withFirestoreWriteTimeout(
      setDoc(doc(db, 'referral_codes', 'GLOBAL_APP_SETTINGS'), {
        code: 'GLOBAL_APP_SETTINGS',
        settingsJson,
        updatedAt: merged.updatedAt
      }, { merge: true }),
      2500
    ));
    jobs.push(withFirestoreWriteTimeout(
      setDoc(doc(db, 'system', 'app_settings'), {
        ...merged,
        settingsJson
      }, { merge: true }),
      2500
    ));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(set(ref(rtdb, 'system/app_settings'), merged), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

function listenToAppSettings(callback) {
  let lastSettingsTs = 0;
  const applySettings = (rawObj) => {
    if (!rawObj || typeof rawObj !== 'object') return;
    let parsedFromJson = {};
    if (typeof rawObj.settingsJson === 'string' && rawObj.settingsJson.trim()) {
      try { parsedFromJson = JSON.parse(rawObj.settingsJson) || {}; } catch (e) {}
    }
    const structuredKeys = ['categoryLimits', 'shopConfig', 'starUnlock', 'storyVideoSilverRule', 'quizDiamondExchange', 'vipPlan', 'vipPlans', 'proGroup', 'dailyProgression', 'walletOffers', 'walletWithdrawalRules', 'minWithdrawStars', 'dailyWithdrawLimit', 'withdrawProcessingNote', 'withdrawalsEnabled', 'eventLevels', 'seasonPass', 'passMegaEvents', 'passLevels', 'telegramBotLink', 'defaultTaskCode', 'adConfig', 'quiz', 'unlimitedQuiz', 'quizBank', 'quizQuestions', 'quizzes', 'quizConfig', 'quizSettings'];
    const structuredOverrides = {};
    structuredKeys.forEach((k) => {
      if (rawObj[k] !== undefined) structuredOverrides[k] = rawObj[k];
    });
    const combinedRaw = {
      ...parsedFromJson,
      ...structuredOverrides,
      updatedAt: Number(rawObj.updatedAt || parsedFromJson.updatedAt || Date.now())
    };
    const merged = mergeAppSettings(combinedRaw);
    if (lastSettingsTs > 0 && merged.updatedAt > 0 && merged.updatedAt + 500 < lastSettingsTs) {
      return;
    }
    lastSettingsTs = Math.max(lastSettingsTs, merged.updatedAt || Date.now());
    const localCur = getAppSettings();
    if (!localCur.updatedAt || merged.updatedAt >= localCur.updatedAt) {
      localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      syncSeasonPassTimersToStorage(merged.seasonPass);
      if (merged.adConfig && typeof merged.adConfig === 'object') {
        try {
          const existingAd = JSON.parse(localStorage.getItem('tap_empire_ad_config') || '{}') || {};
          const mergedAdTs = Number(merged.adConfig.updatedAt || 0);
          const localAdTs = Number(existingAd.updatedAt || 0);
          const hasDedicatedLocal = !!(existingAd.zoneId || existingAd.monetagZoneId || existingAd.rewardedUrl || existingAd.adLink);
          if ((!hasDedicatedLocal && !localAdTs) || (mergedAdTs > 0 && mergedAdTs >= localAdTs)) {
            const adPayload = { ...existingAd, ...merged.adConfig, updatedAt: mergedAdTs || merged.updatedAt || Date.now() };
            const adJson = JSON.stringify(adPayload);
            localStorage.setItem('task_game_ad_config', adJson);
            localStorage.setItem('tap_empire_ad_config', adJson);
            window.dispatchEvent(new CustomEvent('adconfig:changed', { detail: adPayload }));
          }
        } catch (e) {}
      }
      window.dispatchEvent(new CustomEvent('settings:changed', { detail: merged }));
      if (typeof callback === 'function') callback(merged);
    }
  };

  let unsubGlobal = null;
  let unsubSys = null;
  let unsubRtdb = null;
  let unsubRtdbGlobal = null;

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubGlobal = onSnapshot(doc(db, 'referral_codes', 'GLOBAL_APP_SETTINGS'), (snap) => {
        if (snap.exists()) applySettings(snap.data(), 'firestore_global_settings');
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
    try {
      unsubSys = onSnapshot(doc(db, 'system', 'app_settings'), (snap) => {
        if (snap.exists()) applySettings(snap.data(), 'firestore_system_settings');
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRtdb = onValue(ref(rtdb, 'system/app_settings'), (snap) => {
        if (snap.exists()) applySettings(snap.val(), 'rtdb_app_settings');
      }, () => {});
    } catch (e) {}
    try {
      unsubRtdbGlobal = onValue(ref(rtdb, 'referral_codes/GLOBAL_APP_SETTINGS'), (snap) => {
        if (snap.exists()) applySettings(snap.val(), 'rtdb_global_settings');
      }, () => {});
    } catch (e) {}
  }

  return () => {
    if (typeof unsubGlobal === 'function') unsubGlobal();
    if (typeof unsubSys === 'function') unsubSys();
    if (typeof unsubRtdb === 'function') unsubRtdb();
    if (typeof unsubRtdbGlobal === 'function') unsubRtdbGlobal();
  };
}

// =============================================================================
// PASS PAGE FIREBASE DATA STORE & TIMER-ONLY EVENT ROLLOVER (WITHOUT ADMIN PERMISSION)
// =============================================================================
let _passRolloverInFlight = null;

function resolveDeterministicPassTimerState(rawCfg = null, now = Date.now()) {
  const storedEvt = safeParseLocalJson(PASS_EVENT_STORAGE_KEY) || {};
  const appCfg = getAppSettings();
  const appPass = (appCfg && appCfg.seasonPass && typeof appCfg.seasonPass === 'object') ? appCfg.seasonPass : {};
  const src = (rawCfg && typeof rawCfg === 'object') ? rawCfg : {
    seasonNumber: storedEvt.seasonNumber || appPass.seasonNumber || 1,
    cycleDurationMs: storedEvt.cycleDurationMs || appPass.cycleDurationMs || DEFAULT_PASS_CYCLE_MS,
    startTime: parseInt(localStorage.getItem('season_pass_start_timestamp') || '0', 10) || storedEvt.startTime || appPass.startTime || 0,
    endTime: parseInt(localStorage.getItem('season_pass_end_timestamp') || '0', 10) || storedEvt.endTime || appPass.endTime || 0
  };

  const baseSeason = Math.max(1, parseInt(src.seasonNumber || '1', 10) || 1);
  const startTime = Math.max(0, Number(src.startTime || 0) || 0);
  let endTime = Math.max(0, Number(src.endTime || 0) || 0);
  const cycleDurationMs = Math.max(
    60000,
    Number(src.cycleDurationMs || 0) ||
      ((endTime > startTime && startTime > 0) ? (endTime - startTime) : DEFAULT_PASS_CYCLE_MS)
  );

  if (!endTime || isNaN(endTime)) {
    const initEnd = (startTime > now ? startTime : now) + cycleDurationMs;
    return {
      seasonNumber: baseSeason,
      startTime,
      endTime: initEnd,
      cycleDurationMs,
      status: startTime > now ? 'upcoming' : 'active',
      restartedByTimer: false,
      initializedDefault: true,
      updatedAt: now
    };
  }

  if (startTime > now) {
    return {
      seasonNumber: baseSeason,
      startTime,
      endTime: Math.max(startTime + cycleDurationMs, endTime),
      cycleDurationMs,
      status: 'upcoming',
      restartedByTimer: false,
      updatedAt: now
    };
  }

  if (now >= endTime) {
    const cyclesPassed = Math.floor((now - endTime) / cycleDurationMs) + 1;
    const nextSeasonNumber = baseSeason + cyclesPassed;
    const nextStartTime = endTime + (cyclesPassed - 1) * cycleDurationMs;
    const nextEndTime = endTime + cyclesPassed * cycleDurationMs;
    return {
      seasonNumber: nextSeasonNumber,
      previousSeasonNumber: baseSeason,
      startTime: nextStartTime,
      endTime: nextEndTime,
      cycleDurationMs,
      lastRestartedAt: now,
      lastRestartReason: 'timer',
      status: 'active',
      restartedByTimer: true,
      updatedAt: now
    };
  }

  return {
    seasonNumber: baseSeason,
    startTime,
    endTime,
    cycleDurationMs,
    status: 'active',
    restartedByTimer: false,
    updatedAt: Number(src.updatedAt || now)
  };
}

function getPassEventState(now = Date.now()) {
  return resolveDeterministicPassTimerState(null, now);
}

function syncPassEventToStorage(evt) {
  if (!evt || typeof evt !== 'object') return null;
  const clean = {
    seasonNumber: Math.max(1, parseInt(evt.seasonNumber || '1', 10) || 1),
    ...(evt.vipPassPriceStars !== undefined ? { vipPassPriceStars: Math.max(1, parseInt(evt.vipPassPriceStars, 10) || 5000) } : {}),
    startTime: Math.max(0, Number(evt.startTime || 0) || 0),
    endTime: Math.max(0, Number(evt.endTime || 0) || 0),
    cycleDurationMs: Math.max(60000, Number(evt.cycleDurationMs || DEFAULT_PASS_CYCLE_MS) || DEFAULT_PASS_CYCLE_MS),
    lastRestartedAt: Number(evt.lastRestartedAt || 0) || 0,
    lastRestartReason: String(evt.lastRestartReason || 'timer'),
    updatedAt: Number(evt.updatedAt || Date.now()) || Date.now()
  };
  try {
    rawSetItem(PASS_EVENT_STORAGE_KEY, JSON.stringify(clean));
    rawSetItem('season_pass_start_timestamp', String(clean.startTime));
    if (clean.endTime > 0) rawSetItem('season_pass_end_timestamp', String(clean.endTime));
    if (!localStorage.getItem('task_pass_active_season_id') || clean.lastRestartReason === 'admin_season_edit' || evt.forceSeasonSync) {
      rawSetItem('task_pass_active_season_id', String(clean.seasonNumber));
    }
    const appCur = getAppSettings();
    if (appCur && typeof appCur === 'object') {
      appCur.seasonPass = {
        ...(appCur.seasonPass || {}),
        seasonNumber: clean.seasonNumber,
        ...(clean.vipPassPriceStars ? { vipPassPriceStars: clean.vipPassPriceStars } : {}),
        cycleDurationMs: clean.cycleDurationMs,
        startTime: clean.startTime,
        endTime: clean.endTime
      };
      rawSetItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(appCur));
    }
  } catch (e) {}
  return clean;
}

async function savePassEventToCloud(evt, { isTimerRollover = false } = {}) {
  const clean = syncPassEventToStorage(evt);
  if (!clean) return { ok: false };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, offline: true, event: clean };
  }
  if ((db || rtdb) && auth && !auth.currentUser) {
    await ensureFirebaseAuthReady(2000);
  }
  let ok = false;
  let blockedByCloudTimer = false;
  let authoritativeEvent = clean;

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      const evRef = doc(db, 'pass_events', 'current');
      if (isTimerRollover) {
        await runTransactionWithTimeout(db, async (tx) => {
          const snap = await tx.get(evRef);
          if (!snap.exists()) {
            tx.set(evRef, clean);
            return;
          }
          const cur = snap.data() || {};
          if (typeof cur.endTime === 'number' && Date.now() >= cur.endTime && clean.seasonNumber > Number(cur.seasonNumber || 0)) {
            tx.set(evRef, clean, { merge: true });
          } else {
            blockedByCloudTimer = true;
            authoritativeEvent = cur;
          }
        }, 2500);
        ok = !blockedByCloudTimer;
      } else {
        if (await withFirestoreWriteTimeout(setDoc(evRef, clean, { merge: true }), 2500)) {
          ok = true;
        }
      }
      if (blockedByCloudTimer && authoritativeEvent) {
        syncPassEventToStorage(authoritativeEvent);
        return { ok: false, blockedByCloudTimer: true, event: authoritativeEvent };
      }
    } catch (err) {
      markFirestoreQuotaBlocked(err);
    }
  }
  if (rtdb && !blockedByCloudTimer && !isBrowserOffline()) {
    if (await withRtdbWriteTimeout(set(ref(rtdb, 'pass_events/current'), clean), 2000)) {
      ok = true;
    }
  }
  return { ok, blockedByCloudTimer: false, event: clean };
}

function getLocalPlayerPassSnapshot() {
  const activeEvent = getPassEventState();
  const seasonId = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || String(activeEvent.seasonNumber || 1), 10) || 1);
  return {
    passSeasonId: seasonId,
    seasonId,
    passLevel: Math.max(0, Math.min(500, parseInt(localStorage.getItem('task_pass_level') || '0', 10) || 0)),
    passTotalCompleted: Math.max(0, parseInt(localStorage.getItem('task_pass_total_completed') || '0', 10) || 0),
    passActivated: localStorage.getItem('season_6_pass_activated') === 'true',
    passClaimed: safeParseLocalJson('season_battle_pass_claimed') || {},
    passClaimAllUsed: localStorage.getItem('task_pass_claim_all_used') === 'true',
    passClaimAllSeasonId: Math.max(0, parseInt(localStorage.getItem('task_pass_claim_all_season_id') || '0', 10) || 0),
    passClaimAllAt: Math.max(0, parseInt(localStorage.getItem('task_pass_claim_all_at') || '0', 10) || 0),
    passClaimAllSummary: safeParseLocalJson('task_pass_claim_all_summary') || null,
    eventGiftCredits: Math.max(0, parseInt(localStorage.getItem('task_event_gift_credits') || '0', 10) || 0),
    passCreditedLevel: Math.max(0, parseInt(localStorage.getItem('task_pass_credited_level') || '0', 10) || 0),
    eventGiftsClaimed: safeParseLocalJson('season_event_gifts_claimed') || {},
    megaGiftClaimed: safeParseLocalJson('season_mega_gift_claimed') || {},
    pastSeasons: safeParseLocalJson(PASS_HISTORY_STORAGE_KEY) || {},
    updatedAt: Date.now()
  };
}

async function savePlayerPassDataToFirebase(overridePass = null) {
  const base = getLocalPlayerPassSnapshot();
  const merged = (overridePass && typeof overridePass === 'object') ? { ...base, ...overridePass, updatedAt: Date.now() } : base;
  const uid = getEffectivePlayerUid();
  if (!uid) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if ((db || rtdb) && auth && !auth.currentUser) {
    await ensureFirebaseAuthReady(2000);
  }
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : uid;
  const payload = {
    ...merged,
    uid: String(uid),
    ownerAuthUid: authUid
  };
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(Promise.all([
      setDoc(doc(db, 'players_data', `${uid}_pass`), payload, { merge: true }),
      setDoc(doc(db, 'users', String(uid)), {
        passSeasonId: payload.passSeasonId,
        passLevel: payload.passLevel,
        passTotalCompleted: payload.passTotalCompleted,
        passActivated: payload.passActivated,
        passClaimed: payload.passClaimed,
        passClaimAllUsed: payload.passClaimAllUsed,
        passClaimAllSeasonId: payload.passClaimAllSeasonId,
        passClaimAllAt: payload.passClaimAllAt,
        passClaimAllSummary: payload.passClaimAllSummary,
        passHistory: payload.pastSeasons,
        ownerAuthUid: authUid,
        passUpdatedAt: payload.updatedAt
      }, { merge: true })
    ]), 2500));
  }
  if (rtdb && !isBrowserOffline()) {
    jobs.push(withRtdbWriteTimeout(Promise.all([
      update(ref(rtdb, `players_data/${uid}/pass`), payload),
      update(ref(rtdb, `users/${uid}`), {
        passSeasonId: payload.passSeasonId,
        passLevel: payload.passLevel,
        passTotalCompleted: payload.passTotalCompleted,
        passActivated: payload.passActivated,
        passClaimed: payload.passClaimed,
        passClaimAllUsed: payload.passClaimAllUsed,
        passClaimAllSeasonId: payload.passClaimAllSeasonId,
        passClaimAllAt: payload.passClaimAllAt,
        passClaimAllSummary: payload.passClaimAllSummary,
        ownerAuthUid: authUid,
        passUpdatedAt: payload.updatedAt
      })
    ]), 2000));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

async function loadPlayerPassDataFromFirebase() {
  const uid = getEffectivePlayerUid();
  if (!uid) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return getLocalPlayerPassSnapshot();
  if ((db || rtdb) && auth && !auth.currentUser) {
    await ensureFirebaseAuthReady(2000);
  }
  let cloudPass = null;
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      const snap = await Promise.race([
        getDoc(doc(db, 'players_data', `${uid}_pass`)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('TX_TIMEOUT')), 2200))
      ]);
      if (snap && snap.exists()) cloudPass = snap.data();
    } catch (err) {
      markFirestoreQuotaBlocked(err);
    }
  }
  if (!cloudPass && rtdb && !(typeof navigator !== 'undefined' && navigator.onLine === false)) {
    try {
      const snap = await Promise.race([
        get(ref(rtdb, `players_data/${uid}/pass`)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('TX_TIMEOUT')), 2000))
      ]);
      if (snap && snap.exists()) cloudPass = snap.val();
    } catch (e) {}
  }
  if (cloudPass && typeof cloudPass === 'object') {
    const localMutAt = parseInt(localStorage.getItem('tap_empire_local_mutation_at') || '0', 10) || 0;
    const cloudSeason = Math.max(1, parseInt(cloudPass.passSeasonId || cloudPass.seasonId || '1', 10) || 1);
    const localSeason = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
    if (cloudSeason > localSeason || (cloudSeason === localSeason && Number(cloudPass.updatedAt || 0) >= localMutAt)) {
      isInternalSync = true;
      try {
        rawSetItem('task_pass_active_season_id', String(cloudSeason));
        if (typeof cloudPass.passLevel === 'number') rawSetItem('task_pass_level', String(Math.max(0, Math.min(500, cloudPass.passLevel))));
        if (typeof cloudPass.passTotalCompleted === 'number') rawSetItem('task_pass_total_completed', String(Math.max(0, cloudPass.passTotalCompleted)));
        if (typeof cloudPass.passActivated === 'boolean') rawSetItem('season_6_pass_activated', cloudPass.passActivated ? 'true' : 'false');
        if (cloudPass.passClaimed && typeof cloudPass.passClaimed === 'object') rawSetItem('season_battle_pass_claimed', JSON.stringify(cloudPass.passClaimed));
        if (typeof cloudPass.passClaimAllUsed === 'boolean') rawSetItem('task_pass_claim_all_used', cloudPass.passClaimAllUsed ? 'true' : 'false');
        if (typeof cloudPass.passClaimAllSeasonId === 'number') rawSetItem('task_pass_claim_all_season_id', String(cloudPass.passClaimAllSeasonId));
        if (typeof cloudPass.passClaimAllAt === 'number') rawSetItem('task_pass_claim_all_at', String(cloudPass.passClaimAllAt));
        if (cloudPass.passClaimAllSummary) rawSetItem('task_pass_claim_all_summary', JSON.stringify(cloudPass.passClaimAllSummary));
        if (typeof cloudPass.eventGiftCredits === 'number') rawSetItem('task_event_gift_credits', String(Math.max(0, cloudPass.eventGiftCredits)));
        if (typeof cloudPass.passCreditedLevel === 'number') rawSetItem('task_pass_credited_level', String(Math.max(0, cloudPass.passCreditedLevel)));
        if (cloudPass.eventGiftsClaimed && typeof cloudPass.eventGiftsClaimed === 'object') rawSetItem('season_event_gifts_claimed', JSON.stringify(cloudPass.eventGiftsClaimed));
        if (cloudPass.megaGiftClaimed && typeof cloudPass.megaGiftClaimed === 'object') rawSetItem('season_mega_gift_claimed', JSON.stringify(cloudPass.megaGiftClaimed));
        if (cloudPass.pastSeasons && typeof cloudPass.pastSeasons === 'object') rawSetItem(PASS_HISTORY_STORAGE_KEY, JSON.stringify(cloudPass.pastSeasons));
      } finally {
        isInternalSync = false;
      }
      window.dispatchEvent(new CustomEvent('profile:cloudSynced', { detail: cloudPass }));
    }
  }
  return cloudPass || getLocalPlayerPassSnapshot();
}

let _passPlayerResetInFlight = null;

async function resetPlayerPassForNewSeason(newSeasonId) {
  if (_passPlayerResetInFlight) return _passPlayerResetInFlight;
  _passPlayerResetInFlight = (async () => {
    const nextId = Math.max(1, parseInt(newSeasonId, 10) || 1);
    const curId = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
    if (nextId <= curId) return false;

    const snap = getLocalPlayerPassSnapshot();
    const history = { ...(snap.pastSeasons || {}) };
    history[String(curId)] = {
      seasonId: curId,
      passLevel: snap.passLevel,
      passTotalCompleted: snap.passTotalCompleted,
      passActivated: snap.passActivated,
      claimedCount: Object.keys(snap.passClaimed || {}).length,
      passClaimAllUsed: snap.passClaimAllUsed,
      endedAt: Date.now()
    };

    isInternalSync = true;
    try {
      rawSetItem(PASS_HISTORY_STORAGE_KEY, JSON.stringify(history));
      rawSetItem('task_pass_active_season_id', String(nextId));
      rawSetItem('task_pass_level', '0');
      rawSetItem('task_pass_total_completed', '0');
      rawSetItem('task_pass_current_tasks', '0');
      rawSetItem('season_6_pass_activated', 'false');
      rawSetItem('season_battle_pass_claimed', '{}');
      rawSetItem('task_pass_claim_all_used', 'false');
      rawSetItem('task_pass_claim_all_season_id', String(nextId));
      rawSetItem('task_pass_claim_all_at', '0');
      rawSetItem('task_pass_claim_all_summary', '{}');
      rawSetItem('task_pass_credited_level', '0');
      rawSetItem('task_pass_credits_season_id', String(nextId));
      rawSetItem('tap_empire_local_mutation_at', String(Date.now()));
    } finally {
      isInternalSync = false;
    }

    await savePlayerPassDataToFirebase({
      passSeasonId: nextId,
      seasonId: nextId,
      passLevel: 0,
      passTotalCompleted: 0,
      passActivated: false,
      passClaimed: {},
      passClaimAllUsed: false,
      passClaimAllSeasonId: nextId,
      passClaimAllAt: 0,
      passClaimAllSummary: null,
      pastSeasons: history
    });

    try {
      const bc = new BroadcastChannel(SYNC_CHANNEL_NAME);
      bc.postMessage({ type: 'PASS_EVENT_RESTARTED', seasonNumber: nextId, timestamp: Date.now() });
      bc.close();
    } catch (e) {}
    window.dispatchEvent(new CustomEvent('pass:restarted', { detail: { seasonNumber: nextId, previousSeasonNumber: curId } }));
    window.dispatchEvent(new CustomEvent('balance:synced'));
    return true;
  })().finally(() => {
    _passPlayerResetInFlight = null;
  });
  return _passPlayerResetInFlight;
}

async function checkAndRolloverPassEventByTimer(rawNow = Date.now()) {
  if (_passRolloverInFlight) return _passRolloverInFlight;
  _passRolloverInFlight = (async () => {
    const playerBeforeSeason = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
    let resolved = resolveDeterministicPassTimerState(null, rawNow);
    syncPassEventToStorage(resolved);
    if (resolved.restartedByTimer || resolved.initializedDefault) {
      const cloudRes = await savePassEventToCloud(resolved, { isTimerRollover: true });
      if (cloudRes && cloudRes.blockedByCloudTimer && cloudRes.event) {
        resolved = resolveDeterministicPassTimerState(cloudRes.event, rawNow);
        syncPassEventToStorage(resolved);
      }
    }

    const playerCurrentSeason = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
    const didResetHere = resolved.seasonNumber > playerCurrentSeason
      ? await resetPlayerPassForNewSeason(resolved.seasonNumber)
      : false;
    const playerAfterSeason = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
    return {
      ...resolved,
      playerRestarted: !!(didResetHere || playerAfterSeason > playerBeforeSeason)
    };
  })().finally(() => {
    _passRolloverInFlight = null;
  });
  return _passRolloverInFlight;
}

function listenToPassEvent(callback) {
  let unsubFs = null;
  let unsubRt = null;
  const handleIncoming = (data) => {
    if (!data || typeof data !== 'object') return;
    const resolved = resolveDeterministicPassTimerState(data, Date.now());
    syncPassEventToStorage({ ...resolved, lastRestartReason: data.lastRestartReason || resolved.lastRestartReason });
    if (resolved.restartedByTimer) {
      checkAndRolloverPassEventByTimer().catch(() => {});
    } else if (data.lastRestartReason === 'admin_season_edit') {
      rawSetItem('task_pass_active_season_id', String(resolved.seasonNumber));
    } else {
      const playerActiveSeason = Math.max(1, parseInt(localStorage.getItem('task_pass_active_season_id') || '1', 10) || 1);
      if (resolved.seasonNumber > playerActiveSeason) {
        resetPlayerPassForNewSeason(resolved.seasonNumber).catch(() => {});
      }
    }
    if (typeof callback === 'function') callback(resolved);
    window.dispatchEvent(new CustomEvent('settings:changed', { detail: { seasonPass: resolved } }));
  };

  if (db && !isFirestoreQuotaBlocked()) {
    try {
      unsubFs = onSnapshot(doc(db, 'pass_events', 'current'), (snap) => {
        if (snap.exists()) handleIncoming(snap.data());
      }, (err) => { markFirestoreQuotaBlocked(err); });
    } catch (e) {}
  }
  if (rtdb) {
    try {
      unsubRt = onValue(ref(rtdb, 'pass_events/current'), (snap) => {
        if (snap.exists()) handleIncoming(snap.val());
      }, () => {});
    } catch (e) {}
  }

  return () => {
    if (typeof unsubFs === 'function') unsubFs();
    if (typeof unsubRt === 'function') unsubRt();
  };
}

function getCurrencyMeta(currency = 'coins') {
  const c = String(currency || 'coins').toLowerCase();
  if (c === 'tickets' || c === 'ticket') return { key: 'tickets', icon: '🎟️', label: 'Tickets' };
  if (c === 'stars' || c === 'star') return { key: 'stars', icon: '⭐', label: 'Stars' };
  if (c === 'diamonds' || c === 'diamond') return { key: 'diamonds', icon: '💎', label: 'Diamonds' };
  return { key: 'coins', icon: '🪙', label: 'Coins' };
}

function getTodayLocalDateKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function atomicBalanceMutation({ deltaCoins = 0, deltaStars = 0, deltaTickets = 0, deltaDiamonds = 0, deltaBronzeCoins = 0, deltaSilverCoins = 0, deltaUltraCredits = 0, deltaUltraTotal = 0, claimOfferKey = null, extraFields = null, reason = 'Transaction', txId = null, meta = {} } = {}) {
  const id = txId || (`tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  if (_pendingTxLocks.has(id)) {
    return { ok: false, duplicate: true, error: 'Transaction already in progress' };
  }

  let processed = {};
  try { processed = JSON.parse(localStorage.getItem(PROCESSED_TXS_KEY) || '{}'); } catch (e) { processed = {}; }
  if (processed[id]) {
    return { ok: false, duplicate: true, error: 'Duplicate transaction blocked' };
  }

  let claimedOffers = {};
  try { claimedOffers = JSON.parse(localStorage.getItem('wallet_claimed_offers') || '{}') || {}; } catch (e) { claimedOffers = {}; }
  if (claimOfferKey && claimedOffers[claimOfferKey]) {
    return { ok: false, duplicate: true, error: 'This offer or milestone has already been claimed!' };
  }

  // Cancel any pending debounced profile write so it cannot contend with this transaction
  if (cloudBalanceTimer) {
    clearTimeout(cloudBalanceTimer);
    cloudBalanceTimer = null;
  }

  const curC = firebaseSync.getCoins();
  const curS = firebaseSync.getStars();
  const curT = firebaseSync.getTickets();
  const curD = firebaseSync.getDiamonds();
  const curB = firebaseSync.getBronzeCoins();
  const curSv = firebaseSync.getSilverCoins();
  const curU = firebaseSync.getUltraCredits();
  const curUT = firebaseSync.getUltraTotalCompleted();

  const dC = parseInt(deltaCoins, 10) || 0;
  const dS = parseInt(deltaStars, 10) || 0;
  const dT = parseInt(deltaTickets, 10) || 0;
  const dD = parseInt(deltaDiamonds, 10) || 0;
  const dB = Math.round((Number(deltaBronzeCoins) || 0) * 100) / 100;
  const dSv = parseInt(deltaSilverCoins, 10) || 0;
  const dU = parseInt(deltaUltraCredits, 10) || 0;
  const dUT = parseInt(deltaUltraTotal, 10) || 0;

  const nextC = curC + dC;
  const nextS = curS + dS;
  const nextT = curT + dT;
  const nextD = curD + dD;
  const nextB = Math.round((curB + dB) * 100) / 100;
  const nextSv = curSv + dSv;
  const nextU = curU + dU;
  const nextUT = Math.max(0, curUT + dUT);

  if (nextC < 0 || nextS < 0 || nextT < 0 || nextD < 0 || nextB < 0 || nextSv < 0 || nextU < 0) {
    return { ok: false, error: nextU < 0 ? 'Insufficient Ultra Pro Credits' : (nextB < 0 ? 'Insufficient Bronze Coins' : (nextSv < 0 ? 'Insufficient Silver Coins' : 'Insufficient balance')) };
  }

  const sanitizedExtra = (extraFields && typeof extraFields === 'object') ? { ...extraFields } : {};
  delete sanitizedExtra.coins;
  delete sanitizedExtra.stars;
  delete sanitizedExtra.tickets;
  delete sanitizedExtra.diamonds;
  delete sanitizedExtra.bronzeCoins;
  delete sanitizedExtra.silverCoins;
  delete sanitizedExtra.ultraCredits;
  delete sanitizedExtra.ultraTotalCompleted;
  delete sanitizedExtra.processedTxIds;

  _pendingTxLocks.add(id);
  try {
    processed[id] = Date.now();
    const keys = Object.keys(processed);
    if (keys.length > 500) {
      keys.sort((a, b) => processed[a] - processed[b]).slice(0, keys.length - 400).forEach(k => delete processed[k]);
    }
    rawSetItem(PROCESSED_TXS_KEY, JSON.stringify(processed));
    const prevLocalMutAt = parseInt(localStorage.getItem('tap_empire_local_mutation_at') || '0', 10) || 0;
    const mutTs = Date.now();
    rawSetItem('tap_empire_local_mutation_at', String(mutTs));
    let resolvedC = nextC;
    let resolvedS = nextS;
    let resolvedT = nextT;
    let resolvedD = nextD;
    let resolvedB = nextB;
    let resolvedSv = nextSv;
    let resolvedU = nextU;
    let resolvedUT = nextUT;

    const prevOffersSnapshot = { ...claimedOffers };
    const nextOffers = claimOfferKey ? { ...claimedOffers, [claimOfferKey]: mutTs } : claimedOffers;

    isInternalSync = true;
    try {
      rawSetItem('task_game_coins', String(nextC));
      rawSetItem('user_coins', String(nextC));
      rawSetItem('task_game_coins_alt', String(nextC));
      rawSetItem('task_game_stars', String(nextS));
      rawSetItem('user_stars', String(nextS));
      rawSetItem('task_user_tickets', String(nextT));
      rawSetItem('user_tickets', String(nextT));
      rawSetItem('task_game_tickets', String(nextT));
      rawSetItem('task_user_diamonds', String(nextD));
      rawSetItem('user_diamonds', String(nextD));
      rawSetItem('task_user_bronze_coins', String(nextB));
      rawSetItem('user_bronze_coins', String(nextB));
      rawSetItem('task_user_silver_coins', String(nextSv));
      rawSetItem('user_silver_coins', String(nextSv));
      rawSetItem('wallet_ultra_task_credits', String(nextU));
      rawSetItem('wallet_ultra_total_completed', String(nextUT));
      if (claimOfferKey) {
        rawSetItem('wallet_claimed_offers', JSON.stringify(nextOffers));
        if (claimOfferKey === 'one_time_offer') rawSetItem('wallet_one_time_offer_claimed', 'true');
      }
    } finally {
      isInternalSync = false;
    }

    const parts = [];
    if (dC) parts.push(`${dC > 0 ? '+' : ''}${dC} 🪙`);
    if (dS) parts.push(`${dS > 0 ? '+' : ''}${dS} ⭐`);
    if (dT) parts.push(`${dT > 0 ? '+' : ''}${dT} 🎟️`);
    if (dD) parts.push(`${dD > 0 ? '+' : ''}${dD} 💎`);
    if (dB) parts.push(`${dB > 0 ? '+' : ''}${dB} 🥉`);
    if (dSv) parts.push(`${dSv > 0 ? '+' : ''}${dSv} 🥈`);
    if (dU) parts.push(`${dU > 0 ? '+' : ''}${dU} ⚡UltraPro`);
    const summary = parts.join(' ') || '0';
    try {
      const logArr = JSON.parse(localStorage.getItem(TX_LOG_STORAGE_KEY) || '[]');
      logArr.unshift({ txId: id, reason, summary, createdAt: mutTs, ...meta });
      rawSetItem(TX_LOG_STORAGE_KEY, JSON.stringify(logArr.slice(0, 100)));
    } catch (e) {}

    updateAllDomBalances(nextC, nextS, nextT, nextD, nextB, nextSv);
    window.dispatchEvent(new CustomEvent('balance:changed', { detail: { coins: nextC, stars: nextS, tickets: nextT, diamonds: nextD, bronzeCoins: nextB, silverCoins: nextSv, ultraCredits: nextU } }));
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: 'BALANCES_UPDATED', coins: nextC, stars: nextS, tickets: nextT, diamonds: nextD, bronzeCoins: nextB, silverCoins: nextSv, timestamp: mutTs });
      ch.close();
    } catch (e) {}
    try {
      const bCh = new BroadcastChannel('balance_sync_channel');
      bCh.postMessage({ type: 'BALANCE_UPDATED', coins: nextC, stars: nextS, tickets: nextT, diamonds: nextD, bronzeCoins: nextB, silverCoins: nextSv, timestamp: mutTs });
      bCh.close();
    } catch (e) {}

    if ((db || rtdb) && auth && !auth.currentUser) {
      await ensureFirebaseAuthReady(2500);
    }

    if (db && !isFirestoreQuotaBlocked()) {
      try {
        const uid = getEffectivePlayerUid();
        const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : '';
        const userRef = doc(db, 'users', String(uid));
        await runTransactionWithTimeout(db, async (tx) => {
          const snap = await tx.get(userRef);
          const base = snap.exists() ? snap.data() : {};
          const prevTxMap = (base.processedTxIds && typeof base.processedTxIds === 'object') ? base.processedTxIds : {};
          const cloudOffers = (base.claimedWalletOffers && typeof base.claimedWalletOffers === 'object') ? base.claimedWalletOffers : {};
          if (prevTxMap[id] || (claimOfferKey && cloudOffers[claimOfferKey])) {
            throw new Error('DUPLICATE_TX');
          }
          const baseUpdatedAt = Number(base.updatedAt || 0) || 0;
          const preferLocalPrior = !snap.exists() || (prevLocalMutAt > baseUpdatedAt);
          const pickBase = (serverVal, localBefore) => {
            if (typeof serverVal !== 'number') return localBefore;
            return preferLocalPrior ? Math.max(serverVal, localBefore) : serverVal;
          };
          const c0 = pickBase(base.coins, curC);
          const s0 = pickBase(base.stars, curS);
          const t0 = pickBase(base.tickets, curT);
          const d0 = pickBase(base.diamonds, curD);
          const b0 = pickBase(base.bronzeCoins, curB);
          const sv0 = pickBase(base.silverCoins, curSv);
          const u0 = pickBase(base.ultraCredits, curU);
          const ut0 = pickBase(base.ultraTotalCompleted, curUT);
          const c1 = c0 + dC;
          const s1 = s0 + dS;
          const t1 = t0 + dT;
          const d1 = d0 + dD;
          const b1 = Math.round((b0 + dB) * 100) / 100;
          const sv1 = sv0 + dSv;
          const u1 = u0 + dU;
          const ut1 = Math.max(0, ut0 + dUT);
          if (c1 < 0 || s1 < 0 || t1 < 0 || d1 < 0 || b1 < 0 || sv1 < 0 || u1 < 0) {
            throw new Error('INSUFFICIENT_CLOUD_BALANCE');
          }
          resolvedC = c1;
          resolvedS = s1;
          resolvedT = t1;
          resolvedD = d1;
          resolvedB = b1;
          resolvedSv = sv1;
          resolvedU = u1;
          resolvedUT = ut1;
          const mergedOffers = claimOfferKey ? { ...cloudOffers, [claimOfferKey]: mutTs } : cloudOffers;
          const fsPatch = {
            ...sanitizedExtra,
            uid: String(uid),
            id: String(uid),
            coins: c1,
            stars: s1,
            tickets: t1,
            diamonds: d1,
            bronzeCoins: b1,
            silverCoins: sv1,
            ultraCredits: u1,
            ultraTotalCompleted: ut1,
            claimedWalletOffers: mergedOffers,
            processedTxIds: { ...prevTxMap, [id]: mutTs },
            balanceUpdatedAt: mutTs,
            updatedAt: mutTs
          };
          if (authUid && (!snap.exists() || !base.ownerAuthUid)) {
            fsPatch.ownerAuthUid = authUid;
          }
          tx.set(userRef, fsPatch, { merge: true });
        }, 4500);
        if (resolvedC !== nextC || resolvedS !== nextS || resolvedT !== nextT || resolvedD !== nextD || resolvedB !== nextB || resolvedSv !== nextSv || resolvedU !== nextU || resolvedUT !== nextUT) {
          isInternalSync = true;
          try {
            rawSetItem('task_game_coins', String(resolvedC));
            rawSetItem('user_coins', String(resolvedC));
            rawSetItem('task_game_coins_alt', String(resolvedC));
            rawSetItem('task_game_stars', String(resolvedS));
            rawSetItem('user_stars', String(resolvedS));
            rawSetItem('task_user_tickets', String(resolvedT));
            rawSetItem('user_tickets', String(resolvedT));
            rawSetItem('task_game_tickets', String(resolvedT));
            rawSetItem('task_user_diamonds', String(resolvedD));
            rawSetItem('user_diamonds', String(resolvedD));
            rawSetItem('task_user_bronze_coins', String(resolvedB));
            rawSetItem('user_bronze_coins', String(resolvedB));
            rawSetItem('task_user_silver_coins', String(resolvedSv));
            rawSetItem('user_silver_coins', String(resolvedSv));
            rawSetItem('wallet_ultra_task_credits', String(resolvedU));
            rawSetItem('wallet_ultra_total_completed', String(resolvedUT));
          } finally {
            isInternalSync = false;
          }
          updateAllDomBalances(resolvedC, resolvedS, resolvedT, resolvedD, resolvedB, resolvedSv);
        }
      } catch (cloudErr) {
        markFirestoreQuotaBlocked(cloudErr);
        if (cloudErr && (cloudErr.message === 'INSUFFICIENT_CLOUD_BALANCE' || cloudErr.message === 'DUPLICATE_TX')) {
          isInternalSync = true;
          try {
            rawSetItem('task_game_coins', String(curC));
            rawSetItem('user_coins', String(curC));
            rawSetItem('task_game_coins_alt', String(curC));
            rawSetItem('task_game_stars', String(curS));
            rawSetItem('user_stars', String(curS));
            rawSetItem('task_user_tickets', String(curT));
            rawSetItem('user_tickets', String(curT));
            rawSetItem('task_game_tickets', String(curT));
            rawSetItem('task_user_diamonds', String(curD));
            rawSetItem('user_diamonds', String(curD));
            rawSetItem('task_user_bronze_coins', String(curB));
            rawSetItem('user_bronze_coins', String(curB));
            rawSetItem('task_user_silver_coins', String(curSv));
            rawSetItem('user_silver_coins', String(curSv));
            rawSetItem('wallet_ultra_task_credits', String(curU));
            rawSetItem('wallet_ultra_total_completed', String(curUT));
            rawSetItem('wallet_claimed_offers', JSON.stringify(prevOffersSnapshot));
            if (claimOfferKey === 'one_time_offer' && !prevOffersSnapshot.one_time_offer) {
              localStorage.removeItem('wallet_one_time_offer_claimed');
            }
          } finally {
            isInternalSync = false;
          }
          updateAllDomBalances(curC, curS, curT, curD, curB, curSv);
          return { ok: false, duplicate: cloudErr.message === 'DUPLICATE_TX', error: cloudErr.message === 'DUPLICATE_TX' ? 'Duplicate transaction or already claimed' : 'Insufficient balance verified on server' };
        }
        await Promise.race([saveCurrentProfileToFirestore(), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
      }
    }

    if (rtdb && !isBrowserOffline()) {
      try {
        const uid = getEffectivePlayerUid();
        const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? auth.currentUser.uid : uid;
        const rtPatch = {
          ...sanitizedExtra,
          uid: String(uid),
          id: String(uid),
          coins: resolvedC,
          stars: resolvedS,
          tickets: resolvedT,
          diamonds: resolvedD,
          bronzeCoins: resolvedB,
          silverCoins: resolvedSv,
          ultraCredits: resolvedU,
          ultraTotalCompleted: resolvedUT,
          claimedWalletOffers: nextOffers,
          ownerAuthUid: authUid,
          balanceUpdatedAt: mutTs,
          updatedAt: mutTs
        };
        await withRtdbWriteTimeout(update(ref(rtdb, 'users/' + String(uid)), rtPatch), 2500);
      } catch (e) {}
    }

    isInternalSync = true;
    try {
      rawSetItem('tap_empire_local_mutation_at', String(Math.max(mutTs, Date.now())));
      rawSetItem('task_game_coins', String(resolvedC));
      rawSetItem('user_coins', String(resolvedC));
      rawSetItem('task_game_coins_alt', String(resolvedC));
      rawSetItem('task_game_stars', String(resolvedS));
      rawSetItem('user_stars', String(resolvedS));
      rawSetItem('task_user_tickets', String(resolvedT));
      rawSetItem('user_tickets', String(resolvedT));
      rawSetItem('task_game_tickets', String(resolvedT));
      rawSetItem('task_user_diamonds', String(resolvedD));
      rawSetItem('user_diamonds', String(resolvedD));
      rawSetItem('task_user_bronze_coins', String(resolvedB));
      rawSetItem('user_bronze_coins', String(resolvedB));
      rawSetItem('task_user_silver_coins', String(resolvedSv));
      rawSetItem('user_silver_coins', String(resolvedSv));
      rawSetItem('wallet_ultra_task_credits', String(resolvedU));
      rawSetItem('wallet_ultra_total_completed', String(resolvedUT));
    } finally {
      isInternalSync = false;
    }
    updateAllDomBalances(resolvedC, resolvedS, resolvedT, resolvedD, resolvedB, resolvedSv);

    return { ok: true, txId: id, coins: resolvedC, stars: resolvedS, tickets: resolvedT, diamonds: resolvedD, bronzeCoins: resolvedB, silverCoins: resolvedSv, ultraCredits: resolvedU, ultraTotalCompleted: resolvedUT };
  } finally {
    _pendingTxLocks.delete(id);
  }
}

function runTransactionWithTimeout(database, updateFn, timeoutMs = 4500) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new Error('TX_OFFLINE'));
  }
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error('TX_TIMEOUT')), timeoutMs);
  });
  return Promise.race([
    runTransaction(database, updateFn).finally(() => {
      if (timerId !== null) clearTimeout(timerId);
    }),
    timeoutPromise
  ]);
}

async function processWithdrawalDecisionInCloud({ wdId, decision, deliveryLink = '', deliveryStatus = '', adminUser = 'admin' } = {}) {
  if (!isAuthorizedAdminSession()) {
    return { ok: false, error: 'Unauthorized: Admin session required' };
  }
  await ensureAdminLockActive(2500);
  if (!wdId || (decision !== 'approved' && decision !== 'rejected')) {
    return { ok: false, error: 'Invalid request decision' };
  }
  const computedDeliveryStatus = deliveryStatus
    || (decision === 'approved'
      ? (deliveryLink ? 'Dispatched' : 'Processing (Up to 10 Days)')
      : 'Rejected');
  if (!db) return { ok: true, localOnly: true };

  try {
    const wdRef = doc(db, 'withdrawals', String(wdId));
    const result = await runTransactionWithTimeout(db, async (tx) => {
      const snap = await tx.get(wdRef);
      if (!snap.exists()) {
        throw new Error('NOT_FOUND');
      }
      const data = snap.data() || {};
      if (data.status && data.status !== 'pending') {
        throw new Error('ALREADY_PROCESSED:' + data.status);
      }
      const nextPayload = {
        ...data,
        status: decision,
        deliveryStatus: computedDeliveryStatus,
        deliveryLink: decision === 'approved' ? String(deliveryLink || '') : '',
        processedAt: Date.now(),
        processedBy: adminUser,
        updatedAt: Date.now()
      };
      tx.set(wdRef, nextPayload, { merge: true });

      // Refund stars & ultra credits atomically if rejected and not previously refunded
      if (decision === 'rejected' && !data.refunded && data.userId) {
        const refundStars = Number(data.starCost || data.stars || 0);
        const refundUltra = Number(data.deductUltraTasks || 0);
        if (refundStars > 0 || refundUltra > 0) {
          const userRef = doc(db, 'users', String(data.userId));
          const userSnap = await tx.get(userRef);
          if (userSnap.exists()) {
            const uData = userSnap.data() || {};
            tx.set(userRef, {
              stars: Number(uData.stars || 0) + refundStars,
              ultraCredits: Number(uData.ultraCredits || 0) + refundUltra,
              updatedAt: Date.now()
            }, { merge: true });
            tx.set(wdRef, { refunded: true, refundedStars: refundStars, refundedUltraCredits: refundUltra }, { merge: true });
          }
        }
      }
      return nextPayload;
    });

    if (rtdb) {
      try {
        await update(ref(rtdb, 'withdrawals/' + String(wdId)), {
          status: decision,
          deliveryStatus: computedDeliveryStatus,
          deliveryLink: result.deliveryLink || '',
          processedAt: result.processedAt,
          updatedAt: result.updatedAt
        });
      } catch (e) {}
    }

    return { ok: true, data: result };
  } catch (err) {
    const msg = String(err && err.message || '');
    if (msg.startsWith('ALREADY_PROCESSED:')) {
      return { ok: false, duplicate: true, error: `Request was already ${msg.split(':')[1]}` };
    }
    const code = String(err && err.code || '').toLowerCase();
    markFirestoreQuotaBlocked(err);
    const isTransientOrMissing =
      msg === 'TX_TIMEOUT' ||
      msg === 'TX_OFFLINE' ||
      msg.includes('NOT_FOUND') ||
      code === 'unavailable' ||
      code === 'not-found' ||
      code === 'deadline-exceeded' ||
      code === 'resource-exhausted' ||
      /offline|network|timeout|unavailable|quota/i.test(msg);
    if (isTransientOrMissing) {
      let existingLocal = {};
      try {
        const localList = JSON.parse(localStorage.getItem('task_game_withdrawals') || '[]');
        if (Array.isArray(localList)) {
          existingLocal = localList.find(item => item && String(item.id) === String(wdId)) || {};
        }
      } catch (e) {}
      const localPatch = {
        ...existingLocal,
        id: String(wdId),
        status: decision,
        deliveryStatus: computedDeliveryStatus,
        processedBy: String(adminUser || 'admin'),
        updatedAt: Date.now()
      };
      if (decision === 'approved') {
        localPatch.approvedAt = Date.now();
        if (deliveryLink) {
          localPatch.deliveryLink = deliveryLink;
          localPatch.link = deliveryLink;
        }
      } else {
        localPatch.rejectedAt = Date.now();
      }
      saveWithdrawalToCloud(localPatch).catch(() => {});
      return { ok: true, localFallback: true, data: localPatch };
    }
    return { ok: false, error: msg || 'Failed to update withdrawal in Firebase' };
  }
}

async function updateWithdrawalDeliveryInCloud({ wdId, deliveryStatus = 'Processing (Up to 10 Days)', deliveryLink = '', adminUser = 'admin' } = {}) {
  if (!isAuthorizedAdminSession()) {
    return { ok: false, error: 'Unauthorized: Admin session required' };
  }
  if (!wdId) return { ok: false, error: 'Missing withdrawal ID' };
  const patch = {
    deliveryStatus: String(deliveryStatus || 'Processing (Up to 10 Days)'),
    deliveryUpdatedAt: Date.now(),
    deliveryUpdatedBy: String(adminUser || 'admin'),
    updatedAt: Date.now()
  };
  if (deliveryLink) {
    patch.deliveryLink = String(deliveryLink);
    patch.link = String(deliveryLink);
  }
  const raceWrite = (p) => Promise.race([
    p.then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 900))
  ]);
  let ok = false;
  if (db) {
    if (await raceWrite(setDoc(doc(db, 'withdrawals', String(wdId)), patch, { merge: true }))) {
      ok = true;
    }
  }
  if (rtdb) {
    if (await raceWrite(update(ref(rtdb, 'withdrawals/' + String(wdId)), patch))) {
      ok = true;
    }
  }
  return { ok: true, cloudSynced: ok, data: patch };
}

// ============================================================================
// PLAYER FEEDBACK & SUPPORT TICKETS (Firestore feedbacks + RTDB feedbacks)
// ============================================================================
function normalizeFeedbackPayload(feedbackData = {}) {
  const effUid = String(feedbackData.userId || getEffectivePlayerUid() || 'anon');
  const authUid = (auth && auth.currentUser && auth.currentUser.uid) ? String(auth.currentUser.uid) : effUid;
  const createdAt = Number(feedbackData.createdAt || feedbackData.timestamp || Date.now()) || Date.now();
  const id = String(feedbackData.id || ('fb_' + createdAt + '_' + Math.random().toString(36).slice(2, 7)));
  const authorName = String(feedbackData.name || feedbackData.userName || localStorage.getItem('player_username') || 'Player').slice(0, 80);
  const message = String(feedbackData.message || '').trim().slice(0, 4000);
  return {
    id,
    userId: effUid,
    ownerAuthUid: String(feedbackData.ownerAuthUid || authUid),
    name: authorName,
    userName: authorName,
    avatar: String(feedbackData.avatar || localStorage.getItem('player_avatar') || 'avatar-7.png'),
    rating: Math.max(1, Math.min(5, parseInt(feedbackData.rating || '5', 10) || 5)),
    category: String(feedbackData.category || 'General').slice(0, 80),
    message,
    date: String(feedbackData.date || new Date(createdAt).toISOString()),
    dateStr: String(feedbackData.dateStr || ''),
    createdAt,
    timestamp: createdAt,
    status: String(feedbackData.status || 'new')
  };
}

async function saveFeedbackToCloud(feedbackData) {
  if (!feedbackData) return false;
  try {
    if (isBrowserOffline()) return false;
    await ensureFirebaseAuthReady(2500);
    const payload = normalizeFeedbackPayload(feedbackData);
    if (!payload.message) return false;

    const jobs = [];
    if (db && !isFirestoreQuotaBlocked()) {
      jobs.push(withFirestoreWriteTimeout(setDoc(doc(db, 'feedbacks', payload.id), payload, { merge: true }), 2500));
    }
    if (rtdb) {
      jobs.push(withRtdbWriteTimeout(update(ref(rtdb, 'feedbacks/' + payload.id), payload), 2500));
    }
    if (!jobs.length) return false;
    const results = await Promise.all(jobs);
    return results.some(Boolean);
  } catch (err) {
    console.warn('[Firebase] Could not save feedback to cloud:', err.message);
    return false;
  }
}

function listenToCloudFeedbacks(callback) {
  if (!isAuthorizedAdminSession()) {
    return () => {};
  }
  const fsMap = new Map();
  const rtdbMap = new Map();
  let unsubFs = null;
  let unsubRtdb = null;
  let cancelled = false;

  const emit = () => {
    if (cancelled) return;
    const combined = new Map();
    rtdbMap.forEach((v, k) => combined.set(k, v));
    fsMap.forEach((v, k) => combined.set(k, { ...(combined.get(k) || {}), ...v }));
    const sorted = Array.from(combined.values())
      .map(normalizeFeedbackPayload)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    isInternalSync = true;
    try {
      const json = JSON.stringify(sorted);
      rawSetItem('task_feedbacks', json);
      rawSetItem('task_game_feedbacks', json);
    } catch (e) {}
    isInternalSync = false;

    try {
      window.dispatchEvent(new CustomEvent('feedbacks:updated', { detail: sorted }));
    } catch (e) {}
    if (typeof callback === 'function') {
      try { callback(sorted); } catch (e) {}
    }
  };

  const bootFeedbackListeners = async () => {
    await ensureAdminLockActive(2500);
    if (cancelled) return;

    if (db && !isFirestoreQuotaBlocked()) {
      try {
        const q = query(collection(db, 'feedbacks'), orderBy('createdAt', 'desc'), limit(200));
        unsubFs = onSnapshot(q, (snapshot) => {
          fsMap.clear();
          snapshot.forEach((docSnap) => {
            fsMap.set(String(docSnap.id), { ...docSnap.data(), id: String(docSnap.id) });
          });
          emit();
        }, (err) => {
          markFirestoreQuotaBlocked(err);
        });
      } catch (e) {}
    }

    if (rtdb) {
      try {
        const fbRef = rtdbQuery(ref(rtdb, 'feedbacks'), limitToLast(200));
        unsubRtdb = onValue(fbRef, (snap) => {
          rtdbMap.clear();
          if (snap.exists()) {
            const val = snap.val() || {};
            Object.keys(val).forEach((k) => {
              if (val[k] && typeof val[k] === 'object') {
                rtdbMap.set(String(k), { ...val[k], id: String(k) });
              }
            });
          }
          emit();
        }, () => {});
      } catch (e) {}
    }
  };
  bootFeedbackListeners();

  return () => {
    cancelled = true;
    if (typeof unsubFs === 'function') { try { unsubFs(); } catch (e) {} }
    if (typeof unsubRtdb === 'function') { try { unsubRtdb(); } catch (e) {} }
  };
}

async function deleteFeedbackFromCloud(fbId) {
  if (!fbId || !isAuthorizedAdminSession()) return false;
  if (isBrowserOffline()) return false;
  await ensureAdminLockActive(2500);
  const id = String(fbId);
  const jobs = [];
  if (db && !isFirestoreQuotaBlocked()) {
    jobs.push(withFirestoreWriteTimeout(deleteDoc(doc(db, 'feedbacks', id)), 2500));
  }
  if (rtdb) {
    jobs.push(withRtdbWriteTimeout(remove(ref(rtdb, 'feedbacks/' + id)), 2500));
  }
  if (!jobs.length) return false;
  const results = await Promise.all(jobs);
  return results.some(Boolean);
}

async function clearAllFeedbacksInCloud() {
  if (!isAuthorizedAdminSession()) return false;
  if (isBrowserOffline()) return false;
  let ok = false;
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      const snap = await withCloudTimeout(getDocs(query(collection(db, 'feedbacks'), limit(500))), null, 2500);
      if (snap && typeof snap.forEach === 'function') {
        const jobs = [];
        snap.forEach((docSnap) => jobs.push(withFirestoreWriteTimeout(deleteDoc(docSnap.ref), 2500)));
        if (jobs.length) {
          const res = await Promise.all(jobs);
          if (res.some(Boolean)) ok = true;
        } else {
          ok = true;
        }
      }
    } catch (err) {
      markFirestoreQuotaBlocked(err);
    }
  }
  if (rtdb) {
    if (await withRtdbWriteTimeout(remove(ref(rtdb, 'feedbacks')), 2500)) {
      ok = true;
    }
  }
  return ok;
}

window.TapEmpireUtils = {
  DEFAULT_APP_SETTINGS,
  getAppSettings,
  saveAppSettingsToCloud,
  listenToAppSettings,
  getPassEventState,
  resolveDeterministicPassTimerState,
  savePassEventToCloud,
  savePlayerPassDataToFirebase,
  loadPlayerPassDataFromFirebase,
  checkAndRolloverPassEventByTimer,
  listenToPassEvent,
  getCurrencyMeta,
  getTodayLocalDateKey,
  atomicBalanceMutation,
  processWithdrawalDecisionInCloud,
  updateWithdrawalDeliveryInCloud
};

window.FirebaseAuth = {
  get auth() { return auth; },
  signUp: signUpWithEmail,
  signIn: signInWithEmail,
  signOut: signOutUser,
  resetPassword: sendPasswordReset,
  onAuthStateChanged: subscribeToAuth,
  syncProfile: saveCurrentProfileToFirestore,
  getCurrentUser: () => (auth ? auth.currentUser : null)
};

window.firebaseApp = app;
window.firebaseDb = db;
window.firebaseAuth = auth;
window.firebaseAnalytics = analytics;

// Automatically initialize real-time cloud sync across the current page/tab
try {
  // 1. Fetch latest balances & Pass store from Firestore immediately on page open
  initCloudBalances();
  loadPlayerPassDataFromFirebase().catch(() => {});

  // 2. Start user document real-time listener
  startRealtimeUserSync();

  // 3. Start cloud tasks real-time listener
  listenToCloudTasks((tasks) => {
    if (typeof window.renderTasks === 'function') {
      window.renderTasks();
    }
  });

  // 4. Start global app settings & Pass event real-time listeners
  listenToAppSettings(() => {
    if (typeof window.renderTasks === 'function') {
      window.renderTasks();
    }
    if (typeof window.renderAdminEventSection === 'function') {
      window.renderAdminEventSection();
    }
  });
  listenToPassEvent();
  listenToCloudAdConfig();
  checkAndRolloverPassEventByTimer().catch(() => {});

    // 5. Update DOM with initial balances
  updateAllDomBalances();

  // 6. Cross-tab and real-time balance cloud sync listener
  try {
    const syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    syncChannel.onmessage = (event) => {
      const msg = event.data;
      if (msg && msg.type === 'USER_DATA_RESET') {
        const myUid = getEffectivePlayerUid();
        const myName = localStorage.getItem('player_username');
        if (msg.userId === myUid || (msg.altUid && msg.altUid === myUid) || (msg.userName && msg.userName === myName)) {
          resetLocalPlayerSessionKeys();
          return;
        }
      }
      if (msg && msg.type === 'USER_DELETED_FROM_CLOUD') {
        const myUid = getEffectivePlayerUid();
        const myName = localStorage.getItem('player_username');
        if (msg.userId === myUid || (msg.altUid && msg.altUid === myUid) || (msg.userName && msg.userName === myName)) {
          localStorage.removeItem('player_uid');
          localStorage.removeItem('player_email');
          localStorage.removeItem('player_username');
          localStorage.removeItem('player_username_confirmed');
          localStorage.removeItem('player_avatar');
          localStorage.setItem('player_logged_in', 'false');
          resetLocalPlayerSessionKeys();
          return;
        }
      }
      if (msg && msg.type === 'USERS_DELETED_ALL') {
        const myUid = getEffectivePlayerUid();
        if (msg.fullWipe || (Array.isArray(msg.deletedIds) && myUid && msg.deletedIds.includes(String(myUid)))) {
          localStorage.removeItem('player_uid');
          localStorage.removeItem('player_email');
          localStorage.removeItem('player_username');
          localStorage.removeItem('player_username_confirmed');
          localStorage.removeItem('player_avatar');
          localStorage.setItem('player_logged_in', 'false');
          resetLocalPlayerSessionKeys();
          return;
        }
      }
      if (msg && msg.type === 'USERS_DATA_RESET_ALL') {
        const myUid = getEffectivePlayerUid();
        if (Array.isArray(msg.resetIds) && myUid && msg.resetIds.includes(String(myUid))) {
          resetLocalPlayerSessionKeys();
          return;
        }
      }
      updateAllDomBalances();
    };
  } catch (e) {}

  // 7. Flush balances immediately when page closes or is navigated away from
  const handlePageCloseOrHide = () => {
    try {
      saveCurrentProfileToFirestore();
    } catch (e) {}
  };
  window.addEventListener('beforeunload', handlePageCloseOrHide);
  window.addEventListener('pagehide', handlePageCloseOrHide);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      handlePageCloseOrHide();
    } else {
      initCloudBalances();
    }
  });

  // 8. Ensure anonymous Firebase session is ready using shared deduplicated promise
  if (auth && !auth.currentUser) {
    ensureFirebaseAuthReady(3000).catch(() => {});
  }
} catch (e) {
  console.warn('[Firebase] Auto-sync notice:', e.message);
}

window.syncBalancesWithCloud = saveCurrentProfileToFirestore;
window.saveCurrentProfileToFirestore = saveCurrentProfileToFirestore;
window.initCloudBalances = initCloudBalances;
window.saveTasksToCloud = saveTasksToCloud;
window.listenToCloudTasks = listenToCloudTasks;
window.listenToCloudUsers = listenToCloudUsers;
window.saveUserToCloud = saveUserToCloud;
window.deleteUserFromCloud = deleteUserFromCloud;
window.deleteAllUsersFromCloud = deleteAllUsersFromCloud;
window.resetUserAccountInCloud = resetUserAccountInCloud;
window.resetAllUsersInCloud = resetAllUsersInCloud;
window.resetLocalPlayerSessionKeys = resetLocalPlayerSessionKeys;
window.listenToCloudWithdrawals = listenToCloudWithdrawals;
window.saveWithdrawalToCloud = saveWithdrawalToCloud;
window.saveFeedbackToCloud = saveFeedbackToCloud;
window.listenToCloudFeedbacks = listenToCloudFeedbacks;
window.deleteFeedbackFromCloud = deleteFeedbackFromCloud;
window.clearAllFeedbacksInCloud = clearAllFeedbacksInCloud;

window.saveLeaderboardSessionsToCloud = saveLeaderboardSessionsToCloud;
window.listenToCloudLeaderboardSessions = listenToCloudLeaderboardSessions;

window.Firebase = {
  app,
  get analytics() { return analytics; },
  db,
  rtdb,
  auth,
  config: firebaseConfig,
  firebaseConfig,
  firebaseSync,
  initCloudBalances,
  getEffectivePlayerUid,
  updateAllDomBalances,
  startRealtimeUserSync,
  saveCurrentProfileToFirestore,
  signUpWithEmail,
  signInWithEmail,
  signOutUser,
  sendPasswordReset,
  subscribeToAuth,
  saveTasksToCloud,
  listenToCloudTasks,
  listenToCloudUsers,
  listenToLeaderboardFromCloud,
  saveUserToCloud,
  deleteUserFromCloud,
  deleteAllUsersFromCloud,
  resetUserAccountInCloud,
  resetAllUsersInCloud,
  resetLocalPlayerSessionKeys,
  saveWithdrawalToCloud,
  listenToCloudWithdrawals,
  saveFeedbackToCloud,
  listenToCloudFeedbacks,
  deleteFeedbackFromCloud,
  clearAllFeedbacksInCloud,
  saveAdConfigToCloud,
  listenToCloudAdConfig,
  registerReferralCodeInCloud,
  verifyReferralCodeInCloud,
  redeemReferralCodeInCloud,
  saveGlobalLeaderboardEventToCloud,
  listenToCloudLeaderboardEvent,
  saveLeaderboardSessionsToCloud,
  listenToCloudLeaderboardSessions,
  saveAppSettingsToCloud,
  listenToAppSettings,
  getAppSettings,
  getPassEventState,
  resolveDeterministicPassTimerState,
  savePassEventToCloud,
  savePlayerPassDataToFirebase,
  loadPlayerPassDataFromFirebase,
  checkAndRolloverPassEventByTimer,
  listenToPassEvent,
  atomicBalanceMutation,
  processWithdrawalDecisionInCloud,
  updateWithdrawalDeliveryInCloud,
  acquireSingleAdminLock,
  heartbeatSingleAdminLock,
  releaseSingleAdminLock,
  listenToAdminLock,
  cacheCompactUsersSummary,
  openBalanceManageModal,
  closeBalanceManageModal,
  TICKET_TO_STAR_PACKAGES,
  getStarCostForTickets,
  getTicketsForStars,
  isPlayerNameTaken,
  openFirstTimeUsernamePopup
};

async function isPlayerNameTaken(candidateName, excludeUid = '') {
  const clean = String(candidateName || '').trim().toLowerCase();
  if (!clean || clean === 'player' || clean === 'task earner') return true;
  const ex = String(excludeUid || localStorage.getItem('player_uid') || '').trim();
  try {
    const rawUsers = localStorage.getItem('task_game_users');
    const localList = rawUsers ? JSON.parse(rawUsers) : [];
    if (Array.isArray(localList)) {
      const hit = localList.some(u => u && String(u.id || u.uid || '') !== ex && String(u.name || u.displayName || '').trim().toLowerCase() === clean);
      if (hit) return true;
    }
  } catch (e) {}
  if (db && !isFirestoreQuotaBlocked()) {
    try {
      // Indexed 1-2 doc lookup scales cleanly past 10,000+ users without full collection download
      const q = query(collection(db, 'users'), where('displayNameLower', '==', clean), limit(3));
      const snap = await withCloudTimeout(getDocs(q), null, 2000);
      let taken = false;
      if (snap && typeof snap.forEach === 'function') {
        snap.forEach((docSnap) => {
          const d = docSnap.data() || {};
          const docUid = String(docSnap.id || d.uid || d.id || '');
          if (docUid !== ex) taken = true;
        });
      }
      if (taken) return true;
    } catch (e) {
      markFirestoreQuotaBlocked(e);
    }
  }
  return false;
}

function openFirstTimeUsernamePopup() {
  if (document.getElementById('firstTimePlayerNameModal')) return;
  const overlay = document.createElement('div');
  overlay.id = 'firstTimePlayerNameModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(3,8,22,0.88);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:1rem;';
  const curName = localStorage.getItem('player_username') || '';
  const prefill = (curName && curName.toLowerCase() !== 'player' && curName.toLowerCase() !== 'task earner') ? curName : '';
  overlay.innerHTML = `
    <div style="width:100%;max-width:380px;background:linear-gradient(175deg,#0e1e47 0%,#060e24 100%);border:1.5px solid rgba(56,189,248,0.5);border-radius:18px;padding:1.25rem;box-shadow:0 16px 40px rgba(0,0,0,0.8);color:#fff;font-family:inherit;">
      <div style="font-size:1.05rem;font-weight:900;color:#38bdf8;margin-bottom:0.35rem;">👋 Welcome! Set Your Player Name</div>
      <div style="font-size:0.76rem;color:#94a3b8;margin-bottom:0.85rem;">Enter a unique player name. Duplicate names already used in the game are not allowed.</div>
      <form id="firstTimePlayerNameForm">
        <input type="text" id="firstTimePlayerNameInput" value="${prefill.replace(/"/g, '&quot;')}" placeholder="Enter unique player name..." maxlength="24" required style="width:100%;box-sizing:border-box;padding:0.65rem 0.85rem;border-radius:10px;border:1.5px solid rgba(56,189,248,0.4);background:#040b1d;color:#fff;font-weight:800;font-size:0.9rem;outline:none;margin-bottom:0.5rem;" />
        <div id="firstTimePlayerNameErr" style="display:none;font-size:0.74rem;color:#f87171;font-weight:700;margin-bottom:0.5rem;"></div>
        <button type="submit" id="btnFirstTimePlayerNameSave" style="width:100%;padding:0.7rem;border-radius:10px;border:none;background:linear-gradient(135deg,#0ea5e9,#0284c7);color:#fff;font-weight:900;font-size:0.88rem;cursor:pointer;">Verify &amp; Start Playing ✓</button>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);
  const form = document.getElementById('firstTimePlayerNameForm');
  const input = document.getElementById('firstTimePlayerNameInput');
  const errEl = document.getElementById('firstTimePlayerNameErr');
  const btn = document.getElementById('btnFirstTimePlayerNameSave');
  if (input) setTimeout(() => input.focus(), 50);
  if (form) {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const val = (input?.value || '').trim();
      if (!val || val.length < 2 || val.toLowerCase() === 'player' || val.toLowerCase() === 'task earner') {
        if (errEl) { errEl.style.display = 'block'; errEl.textContent = '❌ Please enter a valid unique name (at least 2 characters).'; }
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = 'Verifying...'; }
      const uid = getEffectivePlayerUid();
      const taken = await isPlayerNameTaken(val, uid);
      if (taken) {
        if (errEl) { errEl.style.display = 'block'; errEl.textContent = `❌ "${val}" is already used by another player. Choose a different name.`; }
        if (btn) { btn.disabled = false; btn.textContent = 'Verify & Start Playing ✓'; }
        return;
      }
      localStorage.setItem('player_username', val);
      localStorage.setItem('player_username_confirmed', 'true');
      if (!localStorage.getItem('player_avatar') || localStorage.getItem('player_avatar') === '⚡') localStorage.setItem('player_avatar', 'avatar-1.png');
      try {
        const rawU = localStorage.getItem('task_game_users');
        const list = rawU ? JSON.parse(rawU) : [];
        if (Array.isArray(list)) {
          const idx = list.findIndex(u => u && String(u.id) === String(uid));
          if (idx !== -1) list[idx].name = val;
          else list.push({ id: uid, name: val, avatar: localStorage.getItem('player_avatar') || 'avatar-1.png', username: '@' + val.toLowerCase().replace(/\s+/g, ''), coins: 0, stars: 0, tickets: 0, diamonds: 0, passLevel: 0, eventTasks: 0, totalTasks: 0, status: 'active' });
          localStorage.setItem('task_game_users', JSON.stringify(list));
        }
      } catch (e) {}
      saveCurrentProfileToFirestore();
      updateAllDomBalances();
      overlay.remove();
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  // Never show player-name popup on standalone Admin portal
  if (typeof window !== 'undefined' && /\/admin(\/|$)/i.test(window.location.pathname)) return;
  const confirmed = localStorage.getItem('player_username_confirmed') === 'true';
  const curName = (localStorage.getItem('player_username') || '').trim();
  if (confirmed) return;
  if (curName && curName.toLowerCase() !== 'player' && curName.toLowerCase() !== 'task earner') {
    localStorage.setItem('player_username_confirmed', 'true');
    return;
  }
  openFirstTimeUsernamePopup();
});

// Dispatch global ready event
window.dispatchEvent(new CustomEvent('firebase:ready', {
  detail: { app, analytics, db, auth, firebaseSync }
}));

export { 
  app, 
  analytics, 
  db, 
  rtdb,
  auth,
  firebaseConfig, 
  firebaseSync,
  ensureFirebaseAuthReady,
  initCloudBalances,
  getEffectivePlayerUid,
  updateAllDomBalances,
  startRealtimeUserSync,
  saveCurrentProfileToFirestore,
  signUpWithEmail,
  signInWithEmail,
  signOutUser,
  sendPasswordReset,
  subscribeToAuth,
  saveTasksToCloud, 
  listenToCloudTasks,
  listenToCloudUsers,
  listenToLeaderboardFromCloud,
  saveUserToCloud,
  deleteUserFromCloud,
  deleteAllUsersFromCloud,
  resetUserAccountInCloud,
  resetAllUsersInCloud,
  resetLocalPlayerSessionKeys,
  saveWithdrawalToCloud,
  listenToCloudWithdrawals,
  saveFeedbackToCloud,
  listenToCloudFeedbacks,
  deleteFeedbackFromCloud,
  clearAllFeedbacksInCloud,
  saveAdConfigToCloud,
  listenToCloudAdConfig,
  registerReferralCodeInCloud,
  verifyReferralCodeInCloud,
  redeemReferralCodeInCloud,
  saveGlobalLeaderboardEventToCloud,
  listenToCloudLeaderboardEvent,
  saveLeaderboardSessionsToCloud,
  listenToCloudLeaderboardSessions,
  saveAppSettingsToCloud,
  listenToAppSettings,
  getAppSettings,
  getPassEventState,
  resolveDeterministicPassTimerState,
  savePassEventToCloud,
  savePlayerPassDataToFirebase,
  loadPlayerPassDataFromFirebase,
  checkAndRolloverPassEventByTimer,
  listenToPassEvent,
  atomicBalanceMutation,
  processWithdrawalDecisionInCloud,
  updateWithdrawalDeliveryInCloud,
  acquireSingleAdminLock,
  heartbeatSingleAdminLock,
  releaseSingleAdminLock,
  listenToAdminLock,
  cacheCompactUsersSummary,
  openBalanceManageModal,
  closeBalanceManageModal,
  TICKET_TO_STAR_PACKAGES,
  getStarCostForTickets,
  getTicketsForStars,
  isPlayerNameTaken,
  openFirstTimeUsernamePopup
};


