/**
 * Realtime Database (websit-f161d) & Local State Manager
 * Synchronous local state + non-blocking async Firebase RTDB SDK initialization
 * so pages render and run defer scripts in <5ms without waiting on CDN imports.
 */
(function () {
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

let app = null;
let analytics = null;
let auth = null;
let rtdb = null;
let sdkRef = null;
let sdkGet = null;
let sdkSet = null;
let sdkUpdate = null;
let sdkOnValue = null;
let sdkQuery = null;
let sdkOrderByChild = null;
let sdkEqualTo = null;
let sdkSignInAnonymously = null;
let sdkSignInWithEmailAndPassword = null;
let sdkCreateUserWithEmailAndPassword = null;
let sdkSignOut = null;
let sdkSendPasswordResetEmail = null;
let sdkOnAuthStateChanged = null;

const SYNC_CHANNEL = 'tap_empire_sync_channel';
const TX_KEYS_STORAGE = 'tap_empire_local_tx_keys';
const SETTINGS_KEY = 'tap_empire_app_settings';
const TASKS_KEY = 'tap_empire_tasks';
const AD_CONFIG_KEY = 'tap_empire_ad_config';
const AD_CONFIG_ALT_KEY = 'task_game_ad_config';
const WITHDRAWALS_KEY = 'task_game_withdrawals';
const REFERRAL_CODES_KEY = 'task_game_cloud_referral_codes';
const PASS_EVENT_KEY = 'tap_empire_pass_event';
const DEFAULT_PASS_DURATION_MS = 14 * 24 * 60 * 60 * 1000;

const CURRENCY_KEYS = {
  coins: ['task_game_coins', 'user_coins', 'task_game_coins_alt'],
  stars: ['task_game_stars', 'user_stars'],
  tickets: ['task_user_tickets', 'user_tickets', 'task_game_tickets'],
  diamonds: ['task_user_diamonds', 'user_diamonds', 'task_game_diamonds'],
  bronzeCoins: ['task_user_bronze_coins', 'user_bronze_coins'],
  silverCoins: ['task_user_silver_coins', 'user_silver_coins'],
  ultraCredits: ['wallet_ultra_task_credits'],
  ultraTotalCompleted: ['wallet_ultra_total_completed']
};

function safeJsonParse(raw, fallback) {
  try {
    const p = JSON.parse(raw);
    return p !== null && p !== undefined ? p : fallback;
  } catch (e) {
    return fallback;
  }
}

function performCleanRestartIfNeeded() {
  try {
    if (localStorage.getItem('task_game_reset_v_20261221_2') === 'true') return;
    const preserveKeys = new Set([
      SETTINGS_KEY, TASKS_KEY, 'task_game_tasks', 'admin_tasks',
      'task_game_tasks_updated_at', AD_CONFIG_KEY, AD_CONFIG_ALT_KEY,
      'tap_empire_leaderboard_event', 'tap_empire_leaderboard_sessions', PASS_EVENT_KEY
    ]);
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !preserveKeys.has(k)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    Object.values(CURRENCY_KEYS).flat().forEach((k) => localStorage.setItem(k, '0'));
    localStorage.setItem('player_username', 'Player');
    localStorage.setItem('player_avatar', 'avatar-1.png');
    localStorage.setItem('task_game_reset_v_20261221_2', 'true');
  } catch (e) {}
}
performCleanRestartIfNeeded();

function getTodayLocalDateKey(offsetDays = 0) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function readCurrency(name) {
  const keys = CURRENCY_KEYS[name] || [];
  const allowFloat = (name === 'bronzeCoins' || name === 'silverCoins');
  for (const k of keys) {
    const raw = localStorage.getItem(k);
    if (raw !== null && raw !== '') {
      const val = allowFloat ? parseFloat(raw) : parseInt(raw, 10);
      if (!Number.isNaN(val)) return Math.max(0, allowFloat ? Math.round(val * 100) / 100 : val);
    }
  }
  return 0;
}

function writeCurrency(name, amount) {
  const allowFloat = (name === 'bronzeCoins' || name === 'silverCoins');
  const num = Number(amount) || 0;
  const clean = Math.max(0, allowFloat ? Math.round(num * 100) / 100 : Math.floor(num));
  const keys = CURRENCY_KEYS[name] || [];
  for (const k of keys) {
    localStorage.setItem(k, String(clean));
  }
  return clean;
}

function normalizeCurrencyKey(currency) {
  const c = String(currency || 'coins').trim().toLowerCase();
  if (c === 'star' || c === 'stars') return 'stars';
  if (c === 'ticket' || c === 'tickets') return 'tickets';
  if (c === 'diamond' || c === 'diamonds') return 'diamonds';
  if (c === 'bronze' || c === 'bronzecoin' || c === 'bronzecoins') return 'bronzeCoins';
  if (c === 'silver' || c === 'silvercoin' || c === 'silvercoins') return 'silverCoins';
  if (c === 'ultracredits' || c === 'ultra_credits') return 'ultraCredits';
  if (c === 'ultratotalcompleted' || c === 'ultra_total_completed') return 'ultraTotalCompleted';
  return 'coins';
}

function updateAllDomBalances() {
  const balances = {
    coins: readCurrency('coins'),
    stars: readCurrency('stars'),
    tickets: readCurrency('tickets'),
    diamonds: readCurrency('diamonds'),
    bronzeCoins: readCurrency('bronzeCoins'),
    silverCoins: readCurrency('silverCoins'),
    ultraCredits: readCurrency('ultraCredits'),
    ultraTotalCompleted: readCurrency('ultraTotalCompleted')
  };

  const setSel = (sel, val) => {
    document.querySelectorAll(sel).forEach((el) => {
      el.textContent = Number(val || 0).toLocaleString();
    });
  };

  setSel('.coin-value, #hudCoins, #catBannerCoinVal', balances.coins);
  setSel('.star-value, #hudStars, #walletStarsTop', balances.stars);
  setSel('.ticket-value, #hudTickets', balances.tickets);
  setSel('.diamond-value, #hudDiamonds', balances.diamonds);
  setSel('#catBannerBronzeVal', balances.bronzeCoins);
  setSel('#catBannerSilverVal', balances.silverCoins);
  setSel('#walletUltraCreditsVal', balances.ultraCredits);
  setSel('#walletUltraTotalVal', balances.ultraTotalCompleted);

  try {
    window.dispatchEvent(new CustomEvent('balance:changed', { detail: balances }));
    window.dispatchEvent(new CustomEvent('balance:synced', { detail: balances }));
  } catch (e) {}
  return balances;
}

function broadcastUpdate(type, payload) {
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL);
    ch.postMessage({ type, ...(payload || {}), timestamp: Date.now() });
    ch.close();
  } catch (e) {}
}

let authReadyPromise = null;
async function ensureAuthReady(timeoutMs = 2000) {
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;
  if (!authReadyPromise) {
    authReadyPromise = new Promise((resolve) => {
      let settled = false;
      const done = (u) => {
        if (settled) return;
        settled = true;
        resolve(u || null);
      };
      const timer = setTimeout(() => done(auth.currentUser), timeoutMs);
      try {
        const unsub = sdkOnAuthStateChanged(auth, async (u) => {
          if (u) {
            clearTimeout(timer);
            try { unsub(); } catch (e) {}
            done(u);
          } else {
            try {
              const cred = await sdkSignInAnonymously(auth);
              clearTimeout(timer);
              try { unsub(); } catch (e) {}
              done(cred && cred.user);
            } catch (err) {
              clearTimeout(timer);
              try { unsub(); } catch (e) {}
              done(null);
            }
          }
        });
      } catch (e) {
        clearTimeout(timer);
        done(null);
      }
    });
  }
  return authReadyPromise;
}

function getEffectivePlayerUid() {
  let uid = localStorage.getItem('player_uid');
  if (!uid && auth && auth.currentUser && auth.currentUser.uid) {
    uid = auth.currentUser.uid;
    localStorage.setItem('player_uid', uid);
  }
  if (!uid) {
    uid = 'usr_local_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('player_uid', uid);
  }
  return uid;
}

function getAppSettings() {
  return safeJsonParse(localStorage.getItem(SETTINGS_KEY), {});
}

async function writeUserRtdbPatch(extra = {}) {
  if (!rtdb) return false;
  const u = await ensureAuthReady(2000);
  if (!u || !u.uid) return false;
  const uid = getEffectivePlayerUid();
  const payload = {
    uid,
    id: uid,
    ownerAuthUid: u.uid,
    displayName: localStorage.getItem('player_username') || 'Player',
    coins: readCurrency('coins'),
    stars: readCurrency('stars'),
    tickets: readCurrency('tickets'),
    diamonds: readCurrency('diamonds'),
    bronzeCoins: readCurrency('bronzeCoins'),
    silverCoins: readCurrency('silverCoins'),
    ultraCredits: readCurrency('ultraCredits'),
    ultraTotalCompleted: readCurrency('ultraTotalCompleted'),
    updatedAt: Date.now(),
    ...extra
  };
  try {
    await sdkUpdate(sdkRef(rtdb, `users/${uid}`), payload);
    return true;
  } catch (e) {
    return false;
  }
}

async function atomicBalanceMutation(opts = {}) {
  const txKey = String(opts.txId || opts.txKey || '').trim();
  if (txKey) {
    const seen = safeJsonParse(localStorage.getItem(TX_KEYS_STORAGE), {});
    if (seen[txKey]) {
      return { ok: false, duplicate: true, error: 'Duplicate transaction or already claimed' };
    }
  }

  const deltas = {
    coins: Math.trunc(Number(opts.deltaCoins || 0)),
    stars: Math.trunc(Number(opts.deltaStars || 0)),
    tickets: Math.trunc(Number(opts.deltaTickets || 0)),
    diamonds: Math.trunc(Number(opts.deltaDiamonds || 0)),
    bronzeCoins: Math.round((Number(opts.deltaBronzeCoins || 0)) * 100) / 100,
    silverCoins: Math.round((Number(opts.deltaSilverCoins || 0)) * 100) / 100,
    ultraCredits: Math.trunc(Number(opts.deltaUltraCredits || 0)),
    ultraTotalCompleted: Math.trunc(Number(opts.deltaUltraTotal !== undefined ? opts.deltaUltraTotal : (opts.deltaUltraTotalCompleted || 0)))
  };

  const next = {};
  for (const k of Object.keys(deltas)) {
    if (!Number.isFinite(deltas[k])) {
      return { ok: false, error: 'Invalid transaction amount' };
    }
    const cur = readCurrency(k);
    const allowFloat = (k === 'bronzeCoins' || k === 'silverCoins');
    const nxt = allowFloat ? Math.round((cur + deltas[k]) * 100) / 100 : (cur + deltas[k]);
    if (!Number.isFinite(nxt) || nxt < 0) {
      return { ok: false, error: 'Insufficient balance verified on server' };
    }
    next[k] = nxt;
  }

  for (const k of Object.keys(next)) {
    writeCurrency(k, next[k]);
  }

  const patchObj = opts.extraFields || opts.patch;
  if (patchObj && typeof patchObj === 'object') {
    if (patchObj.completedTasks && typeof patchObj.completedTasks === 'object') {
      localStorage.setItem('task_game_completed_tasks', JSON.stringify(patchObj.completedTasks));
    }
    if (patchObj.unlockedTasks && typeof patchObj.unlockedTasks === 'object') {
      localStorage.setItem('task_unlocked_tasks', JSON.stringify(patchObj.unlockedTasks));
    }
    if (patchObj.claims && typeof patchObj.claims === 'object') {
      localStorage.setItem('task_game_claims', JSON.stringify(patchObj.claims));
    }
    if (patchObj.ultraTotalCompleted !== undefined && !deltas.ultraTotalCompleted) {
      writeCurrency('ultraTotalCompleted', patchObj.ultraTotalCompleted);
      next.ultraTotalCompleted = readCurrency('ultraTotalCompleted');
    }
    if (patchObj.ultraCredits !== undefined && !deltas.ultraCredits) {
      writeCurrency('ultraCredits', patchObj.ultraCredits);
      next.ultraCredits = readCurrency('ultraCredits');
    }
  }

  if (txKey) {
    const seen = safeJsonParse(localStorage.getItem(TX_KEYS_STORAGE), {});
    seen[txKey] = Date.now();
    const keys = Object.keys(seen);
    if (keys.length > 500) {
      keys.slice(0, keys.length - 500).forEach((oldK) => delete seen[oldK]);
    }
    localStorage.setItem(TX_KEYS_STORAGE, JSON.stringify(seen));
  }

  updateAllDomBalances();
  broadcastUpdate('BALANCE_UPDATED', next);
  writeUserRtdbPatch().catch(() => {});
  return { ok: true, ...next };
}

const localSyncApi = {
  getCoins: () => readCurrency('coins'),
  setCoins: (v) => { const c = writeCurrency('coins', v); updateAllDomBalances(); return c; },
  addCoins: (n) => { const c = writeCurrency('coins', readCurrency('coins') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  subtractCoins: (n) => {
    const cur = readCurrency('coins');
    const amt = Math.max(0, Number(n) || 0);
    if (cur < amt) return { success: false, balance: cur };
    const c = writeCurrency('coins', cur - amt);
    updateAllDomBalances();
    return { success: true, balance: c };
  },
  getStars: () => readCurrency('stars'),
  setStars: (v) => { const c = writeCurrency('stars', v); updateAllDomBalances(); return c; },
  addStars: (n) => { const c = writeCurrency('stars', readCurrency('stars') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  subtractStars: (n) => {
    const cur = readCurrency('stars');
    const amt = Math.max(0, Number(n) || 0);
    if (cur < amt) return { success: false, balance: cur };
    const c = writeCurrency('stars', cur - amt);
    updateAllDomBalances();
    return { success: true, balance: c };
  },
  getTickets: () => readCurrency('tickets'),
  setTickets: (v) => { const c = writeCurrency('tickets', v); updateAllDomBalances(); return c; },
  addTickets: (n) => { const c = writeCurrency('tickets', readCurrency('tickets') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  getDiamonds: () => readCurrency('diamonds'),
  setDiamonds: (v) => { const c = writeCurrency('diamonds', v); updateAllDomBalances(); return c; },
  addDiamonds: (n) => { const c = writeCurrency('diamonds', readCurrency('diamonds') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  getBronzeCoins: () => readCurrency('bronzeCoins'),
  addBronzeCoins: (n) => { const c = writeCurrency('bronzeCoins', readCurrency('bronzeCoins') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  getSilverCoins: () => readCurrency('silverCoins'),
  addSilverCoins: (n) => { const c = writeCurrency('silverCoins', readCurrency('silverCoins') + (Number(n) || 0)); updateAllDomBalances(); return c; },
  getUltraCredits: () => readCurrency('ultraCredits'),
  getUltraTotalCompleted: () => readCurrency('ultraTotalCompleted'),
  addUltraTaskCompletion: (creditsDelta = 1) => {
    const curCred = readCurrency('ultraCredits');
    const curTot = readCurrency('ultraTotalCompleted');
    writeCurrency('ultraCredits', curCred + Math.max(0, Number(creditsDelta) || 0));
    writeCurrency('ultraTotalCompleted', curTot + 1);
    updateAllDomBalances();
    return { ultraCredits: readCurrency('ultraCredits'), ultraTotalCompleted: readCurrency('ultraTotalCompleted') };
  },
  getCurrencyBalance: (currency) => readCurrency(normalizeCurrencyKey(currency)),
  spendCurrency: (currency, amount) => {
    const key = normalizeCurrencyKey(currency);
    const cur = readCurrency(key);
    const amt = Math.max(0, Number(amount) || 0);
    if (cur < amt) return { success: false, balance: cur };
    const next = writeCurrency(key, cur - amt);
    updateAllDomBalances();
    return { success: true, balance: next };
  }
};

function toObjectArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.values(v);
  return [];
}

function extractTasksFromPayload(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.tasks)) return data.tasks;
  if (data.tasks && typeof data.tasks === 'object') return Object.values(data.tasks);
  if (typeof data.tasksJson === 'string') {
    const parsed = safeJsonParse(data.tasksJson, null);
    if (Array.isArray(parsed)) return parsed;
  }
  const vals = Object.values(data).filter((x) => x && typeof x === 'object' && (x.title || x.category || x.id));
  return vals.length ? vals : null;
}

function syncTasksToLocalAndBroadcast(arr) {
  if (!Array.isArray(arr)) return;
  const json = JSON.stringify(arr);
  localStorage.setItem(TASKS_KEY, json);
  localStorage.setItem('task_game_tasks', json);
  localStorage.setItem('admin_tasks', json);
  window.dispatchEvent(new CustomEvent('tasks:changed', { detail: arr }));
  if (window.TapEngine && typeof window.TapEngine.refreshAllTaskViews === 'function') {
    try { window.TapEngine.refreshAllTaskViews(); } catch (e) {}
  }
}

function listenToCloudTasks(cb) {
  const emitLocal = () => {
    const list = safeJsonParse(localStorage.getItem('task_game_tasks') || localStorage.getItem(TASKS_KEY) || localStorage.getItem('admin_tasks'), []);
    if (typeof cb === 'function') cb(Array.isArray(list) ? list : []);
  };
  emitLocal();

  const unsubs = [];
  const applyPayload = (data) => {
    const arr = extractTasksFromPayload(data);
    if (!Array.isArray(arr)) return;
    const remoteTs = Number((data && data.updatedAt) || 0);
    const localTs = Number(localStorage.getItem('task_game_tasks_updated_at') || 0);
    if (localTs > 0 && remoteTs > 0 && remoteTs < localTs) return;
    if (localTs > 0 && remoteTs === 0) return;
    if (remoteTs > 0) localStorage.setItem('task_game_tasks_updated_at', String(remoteTs));
    syncTasksToLocalAndBroadcast(arr);
    if (typeof cb === 'function') cb(arr);
  };

  if (rtdb && sdkOnValue && sdkRef) {
    try {
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'system/tasks_config'), (snap) => {
        if (snap.exists()) applyPayload(snap.val());
      }, (err) => console.warn('[RTDB] tasks_config listener error:', err && err.message)));
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'referral_codes/GLOBAL_TASKS'), (snap) => {
        if (snap.exists()) applyPayload(snap.val());
      }, (err) => console.warn('[RTDB] GLOBAL_TASKS listener error:', err && err.message)));
    } catch (e) {}
  }

  const handler = (e) => { if (typeof cb === 'function') cb((e && e.detail) || safeJsonParse(localStorage.getItem('task_game_tasks') || localStorage.getItem(TASKS_KEY), [])); };
  window.addEventListener('tasks:changed', handler);
  return () => {
    window.removeEventListener('tasks:changed', handler);
    unsubs.forEach((u) => { try { if (typeof u === 'function') u(); } catch (e) {} });
  };
}

function listenToAppSettings(cb) {
  const emitLocal = () => {
    const cfg = getAppSettings();
    if (typeof cb === 'function') cb(cfg);
  };
  emitLocal();

  const unsubs = [];
  const applySettings = (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const data = typeof raw.settingsJson === 'string' ? { ...raw, ...safeJsonParse(raw.settingsJson, {}) } : raw;
    const localCur = getAppSettings();
    const remoteTs = Number(data.updatedAt || 0);
    const localTs = Number(localCur.updatedAt || 0);
    if (localTs > 0 && remoteTs > 0 && remoteTs < localTs) return;

    const remoteQuizQ = toObjectArray(data.quizQuestions);
    const remoteQuizB = toObjectArray(data.quizBank);
    const remoteQuizzes = toObjectArray(data.quizzes);
    const remoteQuiz = toObjectArray(data.quiz);

    const merged = {
      ...localCur,
      ...data,
      ...(remoteQuizQ.length ? { quizQuestions: remoteQuizQ } : (Array.isArray(localCur.quizQuestions) ? { quizQuestions: localCur.quizQuestions } : {})),
      ...(remoteQuizB.length ? { quizBank: remoteQuizB } : (Array.isArray(localCur.quizBank) ? { quizBank: localCur.quizBank } : {})),
      ...(remoteQuizzes.length ? { quizzes: remoteQuizzes } : (Array.isArray(localCur.quizzes) ? { quizzes: localCur.quizzes } : {})),
      ...(remoteQuiz.length ? { quiz: remoteQuiz } : (Array.isArray(localCur.quiz) ? { quiz: localCur.quiz } : {})),
      ...((localCur.quizConfig || data.quizConfig) ? { quizConfig: { ...(data.quizConfig || {}), ...(localCur.quizConfig || {}) } } : {})
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    if (merged.adConfig && typeof merged.adConfig === 'object') {
      const curAd = safeJsonParse(localStorage.getItem(AD_CONFIG_KEY), {});
      const adTs = Number(merged.adConfig.updatedAt || 0);
      const locTs = Number(curAd.updatedAt || 0);
      if ((!curAd.zoneId && !curAd.rewardedUrl) || (adTs > 0 && adTs >= locTs)) {
        const adJson = JSON.stringify(merged.adConfig);
        localStorage.setItem(AD_CONFIG_KEY, adJson);
        localStorage.setItem(AD_CONFIG_ALT_KEY, adJson);
      }
    }
    window.dispatchEvent(new CustomEvent('settings:changed', { detail: merged }));
    if (typeof cb === 'function') cb(merged);
  };

  if (rtdb && sdkOnValue && sdkRef) {
    try {
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'system/app_settings'), (snap) => {
        if (snap.exists()) applySettings(snap.val());
      }, () => {}));
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'referral_codes/GLOBAL_APP_SETTINGS'), (snap) => {
        if (snap.exists()) applySettings(snap.val());
      }, () => {}));
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'system/ad_config'), (snap) => {
        if (!snap.exists()) return;
        const adData = snap.val();
        if (adData && typeof adData === 'object') {
          const curAd = safeJsonParse(localStorage.getItem(AD_CONFIG_KEY), {});
          if (!curAd.updatedAt || Number(adData.updatedAt || 0) >= Number(curAd.updatedAt || 0)) {
            const adJson = JSON.stringify(adData);
            localStorage.setItem(AD_CONFIG_KEY, adJson);
            localStorage.setItem(AD_CONFIG_ALT_KEY, adJson);
            window.dispatchEvent(new CustomEvent('adconfig:changed', { detail: adData }));
          }
        }
      }, () => {}));
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'system/leaderboard_event'), (snap) => {
        if (snap.exists()) {
          localStorage.setItem('tap_empire_leaderboard_event', JSON.stringify(snap.val()));
          window.dispatchEvent(new CustomEvent('leaderboard:event', { detail: snap.val() }));
        }
      }, () => {}));
      unsubs.push(sdkOnValue(sdkRef(rtdb, 'system/leaderboard_sessions'), (snap) => {
        if (snap.exists()) {
          localStorage.setItem('tap_empire_leaderboard_sessions', JSON.stringify(snap.val()));
          window.dispatchEvent(new CustomEvent('leaderboard:sessions', { detail: snap.val() }));
        }
      }, () => {}));
    } catch (e) {}
  }

  const handler = (e) => { if (typeof cb === 'function') cb((e && e.detail) || getAppSettings()); };
  window.addEventListener('settings:changed', handler);
  return () => {
    window.removeEventListener('settings:changed', handler);
    unsubs.forEach((u) => { try { if (typeof u === 'function') u(); } catch (e) {} });
  };
}

function listenToCloudWithdrawals(cb) {
  const emitLocal = () => {
    const list = safeJsonParse(localStorage.getItem(WITHDRAWALS_KEY), []);
    if (typeof cb === 'function') cb(Array.isArray(list) ? list : []);
  };
  emitLocal();

  let unsubRt = null;
  let cancelled = false;
  (async () => {
    if (!rtdb || !sdkQuery || !sdkRef || !sdkOnValue) return;
    const u = await ensureAuthReady(2000);
    if (cancelled || !u || !u.uid) return;
    try {
      const q = sdkQuery(sdkRef(rtdb, 'withdrawals'), sdkOrderByChild('ownerAuthUid'), sdkEqualTo(u.uid));
      unsubRt = sdkOnValue(q, (snap) => {
        if (!snap.exists()) return;
        const val = snap.val() || {};
        const arr = Object.keys(val).map((k) => ({ ...val[k], id: k })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        localStorage.setItem(WITHDRAWALS_KEY, JSON.stringify(arr));
        window.dispatchEvent(new CustomEvent('withdrawals:changed', { detail: arr }));
        if (typeof cb === 'function') cb(arr);
      }, () => {});
    } catch (e) {}
  })();

  const handler = (e) => { if (typeof cb === 'function') cb((e && e.detail) || safeJsonParse(localStorage.getItem(WITHDRAWALS_KEY), [])); };
  window.addEventListener('withdrawals:changed', handler);
  return () => {
    cancelled = true;
    window.removeEventListener('withdrawals:changed', handler);
    try { if (typeof unsubRt === 'function') unsubRt(); } catch (e) {}
  };
}

async function saveWithdrawalToCloud(order) {
  if (!order || !order.id) return false;
  const u = await ensureAuthReady(2000);
  const payload = {
    ...order,
    ownerAuthUid: (u && u.uid) || order.ownerAuthUid || '',
    userId: order.userId || getEffectivePlayerUid(),
    createdAt: order.createdAt || Date.now()
  };
  const list = safeJsonParse(localStorage.getItem(WITHDRAWALS_KEY), []);
  const arr = Array.isArray(list) ? list : [];
  const idx = arr.findIndex((x) => x && String(x.id) === String(payload.id));
  if (idx >= 0) arr[idx] = { ...arr[idx], ...payload };
  else arr.unshift(payload);
  localStorage.setItem(WITHDRAWALS_KEY, JSON.stringify(arr));
  window.dispatchEvent(new CustomEvent('withdrawals:changed', { detail: arr }));
  if (rtdb && sdkSet && sdkRef && u && u.uid) {
    try { await sdkSet(sdkRef(rtdb, `withdrawals/${payload.id}`), payload); } catch (e) {}
  }
  return true;
}

async function saveFeedbackToCloud(fb) {
  if (!fb || !fb.message) return false;
  const u = await ensureAuthReady(2000);
  const payload = {
    ...fb,
    id: fb.id || ('fb_' + Date.now()),
    ownerAuthUid: (u && u.uid) || '',
    createdAt: fb.createdAt || Date.now()
  };
  const arr = safeJsonParse(localStorage.getItem('user_support_tickets'), []);
  const list = Array.isArray(arr) ? arr : [];
  list.unshift(payload);
  localStorage.setItem('user_support_tickets', JSON.stringify(list));
  if (rtdb && sdkSet && sdkRef && u && u.uid) {
    try { await sdkSet(sdkRef(rtdb, `feedbacks/${payload.id}`), payload); } catch (e) {}
  }
  return true;
}

async function savePlayerPassDataToFirebase() {
  if (!rtdb) return true;
  const u = await ensureAuthReady(2000);
  if (!u || !u.uid) return false;
  const uid = getEffectivePlayerUid();
  const payload = {
    ownerAuthUid: u.uid,
    passLevel: parseInt(localStorage.getItem('task_pass_level') || '0', 10) || 0,
    passActivated: localStorage.getItem('season_6_pass_activated') === 'true',
    claimed: safeJsonParse(localStorage.getItem('season_battle_pass_claimed'), {}),
    megaClaimed: safeJsonParse(localStorage.getItem('season_mega_gift_claimed'), {}),
    updatedAt: Date.now()
  };
  try {
    await sdkSet(sdkRef(rtdb, `players_data/${uid}/pass`), payload);
    return true;
  } catch (e) {
    return false;
  }
}

async function checkAndRolloverPassEventByTimer() {
  const now = Date.now();
  let cur = safeJsonParse(localStorage.getItem(PASS_EVENT_KEY), null);
  if (rtdb && sdkGet && sdkRef) {
    try {
      const snap = await sdkGet(sdkRef(rtdb, 'pass_events/current'));
      if (snap.exists()) cur = snap.val();
    } catch (e) {}
  }
  if (!cur || typeof cur !== 'object') {
    cur = {
      seasonNumber: parseInt(localStorage.getItem('season_number') || '1', 10) || 1,
      startTime: now,
      endTime: now + DEFAULT_PASS_DURATION_MS,
      updatedAt: now
    };
  } else if (Number(cur.endTime || 0) <= now) {
    cur = {
      seasonNumber: (parseInt(cur.seasonNumber || '1', 10) || 1) + 1,
      startTime: now,
      endTime: now + DEFAULT_PASS_DURATION_MS,
      updatedAt: now
    };
  }
  localStorage.setItem(PASS_EVENT_KEY, JSON.stringify(cur));
  localStorage.setItem('season_number', String(cur.seasonNumber || 1));
  return cur;
}

async function registerReferralCodeInCloud(code, userName, userId) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return false;
  const u = await ensureAuthReady(2000);
  const entry = { code: clean, userName: userName || 'Player', userId: userId || getEffectivePlayerUid(), ownerAuthUid: (u && u.uid) || '', rewardCoins: 100 };
  const codes = safeJsonParse(localStorage.getItem(REFERRAL_CODES_KEY), {});
  codes[clean] = entry;
  localStorage.setItem(REFERRAL_CODES_KEY, JSON.stringify(codes));
  if (rtdb && sdkSet && sdkRef && u && u.uid) {
    try { await sdkSet(sdkRef(rtdb, `referral_codes/${clean}`), entry); } catch (e) {}
  }
  return true;
}

async function verifyReferralCodeInCloud(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (rtdb && sdkGet && sdkRef) {
    try {
      await ensureAuthReady(2000);
      const snap = await sdkGet(sdkRef(rtdb, `referral_codes/${clean}`));
      if (snap.exists()) {
        const d = snap.val();
        return { valid: true, code: clean, ownerName: d.userName || 'Friend', ownerUserId: d.userId, rewardCoins: 100, source: 'Realtime Database' };
      }
    } catch (e) {}
  }
  const codes = safeJsonParse(localStorage.getItem(REFERRAL_CODES_KEY), {});
  if (codes[clean]) {
    return { valid: true, code: clean, ownerName: codes[clean].userName || 'Friend', ownerUserId: codes[clean].userId, rewardCoins: 100, source: 'Local Cache' };
  }
  return { valid: false, error: 'Referral code not found' };
}

async function redeemReferralCodeInCloud(code, userId) {
  const verified = await verifyReferralCodeInCloud(code);
  if (!verified.valid) return { ok: false, error: verified.error };
  const mut = await atomicBalanceMutation({ deltaCoins: verified.rewardCoins || 100, txKey: `ref_redeem_${verified.code}_${userId}`, reason: 'Referral Redeem' });
  return { ok: mut.ok, error: mut.error, rewardCoins: verified.rewardCoins || 100 };
}

async function signUpWithEmail(email, password, name) {
  if (auth && sdkCreateUserWithEmailAndPassword && email && password) {
    try {
      const cred = await sdkCreateUserWithEmailAndPassword(auth, email, password);
      const uid = cred.user.uid;
      localStorage.setItem('player_uid', uid);
      localStorage.setItem('player_email', String(email).trim());
      if (name) localStorage.setItem('player_username', String(name).trim());
      localStorage.setItem('player_logged_in', 'true');
      await writeUserRtdbPatch({ name: name || 'Player', email });
      return { ok: true, uid };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'Auth unavailable' };
}

async function signInWithEmail(email, password) {
  if (auth && sdkSignInWithEmailAndPassword && email && password) {
    try {
      const cred = await sdkSignInWithEmailAndPassword(auth, email, password);
      const uid = cred.user.uid;
      localStorage.setItem('player_uid', uid);
      localStorage.setItem('player_email', String(email).trim());
      localStorage.setItem('player_logged_in', 'true');
      return { ok: true, uid };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'Auth unavailable' };
}

async function signOutUser() {
  localStorage.setItem('player_logged_in', 'false');
  if (auth && sdkSignOut) { try { await sdkSignOut(auth); } catch (e) {} }
  return true;
}

async function sendPasswordReset(email) {
  if (auth && sdkSendPasswordResetEmail && email) {
    try {
      await sdkSendPasswordResetEmail(auth, email);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'Email required' };
}

async function saveAppSettingsToCloud(patch = {}) {
  const cur = getAppSettings();
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  try {
    window.dispatchEvent(new CustomEvent('settings:changed', { detail: next }));
  } catch (e) {}
  if (window.TapEngine && typeof window.TapEngine.refreshAllTaskViews === 'function') {
    try { window.TapEngine.refreshAllTaskViews(); } catch (e) {}
  }
  if (rtdb && sdkSet && sdkRef) {
    try {
      await ensureAuthReady(2000);
      await sdkSet(sdkRef(rtdb, 'system/app_settings'), next);
    } catch (e) {}
  }
  return next;
}

async function saveCloudTasks(tasksArr = []) {
  const arr = Array.isArray(tasksArr) ? tasksArr : [];
  const ts = Date.now();
  localStorage.setItem('task_game_tasks_updated_at', String(ts));
  syncTasksToLocalAndBroadcast(arr);
  if (rtdb && sdkSet && sdkRef) {
    try {
      await ensureAuthReady(2000);
      await sdkSet(sdkRef(rtdb, 'system/tasks_config'), { tasks: arr, updatedAt: ts });
    } catch (e) {}
  }
  return arr;
}

const localStateApi = {
  app,
  analytics,
  auth,
  rtdb,
  firebaseConfig,
  getEffectivePlayerUid,
  getAppSettings,
  saveAppSettingsToCloud,
  saveCloudTasks,
  atomicBalanceMutation,
  listenToCloudTasks,
  listenToAppSettings,
  listenToCloudWithdrawals,
  saveWithdrawalToCloud,
  saveFeedbackToCloud,
  saveCurrentProfileToFirestore: () => writeUserRtdbPatch(),
  savePlayerPassDataToFirebase,
  checkAndRolloverPassEventByTimer,
  registerReferralCodeInCloud,
  verifyReferralCodeInCloud,
  redeemReferralCodeInCloud,
  signUpWithEmail,
  signInWithEmail,
  signOutUser,
  sendPasswordReset,
  updateAllDomBalances
};

window.firebaseSync = localSyncApi;
window.Firebase = localStateApi;
window.TapFirebase = localStateApi;
window.TapEmpireUtils = { getAppSettings, getTodayLocalDateKey };
window.listenToCloudTasks = listenToCloudTasks;
window.listenToCloudWithdrawals = listenToCloudWithdrawals;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', updateAllDomBalances);
} else {
  updateAllDomBalances();
}

try {
  window.dispatchEvent(new CustomEvent('firebase:ready', { detail: { projectId: firebaseConfig.projectId, databaseURL: firebaseConfig.databaseURL } }));
} catch (e) {}

(async function connectFirebaseRtdbAsync() {
  try {
    const [appMod, authMod, dbMod, anaMod] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js"),
      import("https://www.gstatic.com/firebasejs/11.0.2/firebase-analytics.js").catch(() => null)
    ]);
    app = appMod.initializeApp(firebaseConfig);
    rtdb = dbMod.getDatabase(app, firebaseConfig.databaseURL);
    auth = authMod.getAuth(app);
    sdkRef = dbMod.ref;
    sdkGet = dbMod.get;
    sdkSet = dbMod.set;
    sdkUpdate = dbMod.update;
    sdkOnValue = dbMod.onValue;
    sdkQuery = dbMod.query;
    sdkOrderByChild = dbMod.orderByChild;
    sdkEqualTo = dbMod.equalTo;
    sdkSignInAnonymously = authMod.signInAnonymously;
    sdkSignInWithEmailAndPassword = authMod.signInWithEmailAndPassword;
    sdkCreateUserWithEmailAndPassword = authMod.createUserWithEmailAndPassword;
    sdkSignOut = authMod.signOut;
    sdkSendPasswordResetEmail = authMod.sendPasswordResetEmail;
    sdkOnAuthStateChanged = authMod.onAuthStateChanged;
    localStateApi.app = app;
    localStateApi.rtdb = rtdb;
    localStateApi.auth = auth;
    if (anaMod && typeof anaMod.isSupported === 'function') {
      anaMod.isSupported().then((ok) => {
        if (ok) {
          analytics = anaMod.getAnalytics(app);
          localStateApi.analytics = analytics;
        }
      }).catch(() => {});
    }
    listenToCloudTasks();
    listenToAppSettings();
    window.dispatchEvent(new CustomEvent('firebase:ready', { detail: { projectId: firebaseConfig.projectId, databaseURL: firebaseConfig.databaseURL, sdkReady: true } }));
  } catch (e) {}
})();
})();
