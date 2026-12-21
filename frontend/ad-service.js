/**
 * ==========================================================================
 * UNIVERSAL REWARDED INTERSTITIAL & DIRECT SPONSOR AD SERVICE (ZONE: 11677609)
 * Monetag Rewarded Interstitial SDK integration & Direct Ads Links
 * ==========================================================================
 */

(function () {
  'use strict';

  const PASS_SPONSOR_LINKS_20 = [
  "https://uplcm.com/4/12169313",
  "https://uplcm.com/4/12169338",
  "https://uplcm.com/4/12169321",
  "https://uplcm.com/4/12169324",
  "https://uplcm.com/4/12169336",
  "https://uplcm.com/4/11834220",
  "https://uplcm.com/4/12169323",
  "https://uplcm.com/4/11616083",
  "https://uplcm.com/4/12169326",
  "https://uplcm.com/4/12169318",
  "https://uplcm.com/4/12169312",
  "https://uplcm.com/4/12169337",
  "https://uplcm.com/4/12169328",
  "https://uplcm.com/4/12169335",
  "https://uplcm.com/4/12169339",
  "https://uplcm.com/4/12169319",
  "https://uplcm.com/4/10684653",
  "https://uplcm.com/4/12169325",
  "https://uplcm.com/4/12169330",
  "https://uplcm.com/4/11834221"
];

function openSponsorAdLink(seed) {
  const i = Math.abs(parseInt(seed || Date.now(), 10)) % PASS_SPONSOR_LINKS_20.length;
  const link = PASS_SPONSOR_LINKS_20[i];
  try {
    const adTab = window.open(link, '_blank', 'noopener,noreferrer');
    if (adTab) {
      try { adTab.blur(); window.focus(); } catch (e) {}
    }
  } catch(err) {
    console.warn('[AdService] Sponsor link open note:', err);
  }
  return link;
}

function openTenSponsorAdLinks(seed) {
  const list = PASS_SPONSOR_LINKS_20;
  const total = Math.min(10, list.length);
  const start = Math.abs(parseInt(seed || Date.now(), 10)) % list.length;
  const openedUrls = [];
  for (let offset = 0; offset < total; offset++) {
    const link = list[(start + offset) % list.length];
    openedUrls.push(link);
    try {
      const adTab = window.open(link, '_blank', 'noopener,noreferrer');
      if (adTab) {
        try { adTab.blur(); } catch (e) {}
      }
    } catch (err) {
      console.warn('[AdService] 10-link ad open note:', err);
    }
  }
  try { window.focus(); } catch (e) {}
  return openedUrls;
}

// Backward-compat fallback if old zone function is called
if (typeof window.show_10691428 !== 'function' && typeof window.show_11677609 === 'function') {
  window.show_10691428 = window.show_11677609;
}

function getAdminAdConfig() {
  const normalizeAdEntry = (src) => {
    const obj = src && typeof src === 'object' ? src : {};
    const z = String(obj.zoneId || obj.monetagZoneId || obj.adZoneId || '').trim();
    const u = String(obj.rewardedUrl || obj.adLink || obj.directLink || obj.link || '').trim();
    return {
      ...obj,
      ...(z ? { zoneId: z } : {}),
      ...(u ? { rewardedUrl: u, adLink: u } : {})
    };
  };

  const dedicated = [];
  let rank = 10;
  for (const k of ['task_game_ad_config', 'tap_empire_ad_config']) {
    try {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          dedicated.push({ data: normalizeAdEntry(parsed), ts: Number(parsed.updatedAt || 0), rank });
        }
      }
    } catch (e) {}
    rank += 10;
  }

  let appAdEntry = null;
  try {
    const appRaw = localStorage.getItem('tap_empire_app_settings');
    if (appRaw) {
      const appCfg = JSON.parse(appRaw);
      if (appCfg && appCfg.adConfig && typeof appCfg.adConfig === 'object') {
        appAdEntry = { data: normalizeAdEntry(appCfg.adConfig), ts: Number(appCfg.adConfig.updatedAt || 0), rank: 0 };
      }
    }
  } catch (e) {}

  const entries = [...(appAdEntry ? [appAdEntry] : []), ...dedicated];
  if (!entries.length) return {};

  // Only compare timestamps when candidates actually carry explicit adConfig.updatedAt (> 0),
  // otherwise keep priority order: appSettings.adConfig < task_game_ad_config < tap_empire_ad_config.
  const allTimestamped = entries.every(e => e.ts > 0);
  entries.sort((a, b) => {
    if (allTimestamped && a.ts !== b.ts) return a.ts - b.ts;
    return a.rank - b.rank;
  });

  return normalizeAdEntry(Object.assign({}, ...entries.map(e => e.data)));
}

function ensureMonetagZoneSdk(zoneId, scriptUrl) {
  const cleanZone = String(zoneId || '').replace(/[^0-9a-zA-Z_]/g, '');
  const fnName = cleanZone ? `show_${cleanZone}` : '';
  if (!fnName) return Promise.resolve(null);
  if (typeof window[fnName] === 'function') return Promise.resolve(window[fnName]);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(typeof window[fnName] === 'function' ? window[fnName] : null);
    };
    const timer = setTimeout(finish, 1800);
    try {
      const existing = document.querySelector(`script[data-sdk="${fnName}"]`);
      if (!existing) {
        const s = document.createElement('script');
        s.async = true;
        s.src = (scriptUrl && /^https?:\/\//i.test(scriptUrl)) ? scriptUrl : 'https://libtl.com/sdk.js';
        s.setAttribute('data-zone', cleanZone);
        s.setAttribute('data-sdk', fnName);
        s.onload = () => { clearTimeout(timer); setTimeout(finish, 50); };
        s.onerror = () => { clearTimeout(timer); finish(); };
        (document.head || document.documentElement).appendChild(s);
      } else {
        setTimeout(() => { clearTimeout(timer); finish(); }, 350);
      }
    } catch (e) {
      clearTimeout(timer);
      finish();
    }
  });
}

function runRewardedAd() {
  return new Promise(async (resolve) => {
    const adCfg = getAdminAdConfig();
    let resolved = false;
    const onCompleted = () => {
      if (resolved) return;
      resolved = true;
      resolve({ success: true, adConfig: adCfg });
    };

    if (adCfg && adCfg.enabled === false) {
      onCompleted();
      return;
    }

    const adminDirectUrl = String(adCfg.rewardedUrl || adCfg.adLink || adCfg.directLink || adCfg.taskAdUrl || adCfg.quizAdUrl || '').trim();
    const rawZone = String(adCfg.zoneId || adCfg.monetagZoneId || adCfg.rewardedZoneId || adCfg.interstitialZoneId || adCfg.adZoneId || adCfg.rewardedBlockId || (/^\d+$/.test(String(adCfg.adCode || '').trim()) ? adCfg.adCode : '') || '').trim();
    const customZoneClean = rawZone.replace(/[^0-9a-zA-Z_]/g, '');
    const customZoneFnName = customZoneClean ? `show_${customZoneClean}` : '';
    let customZoneFn = customZoneFnName && typeof window[customZoneFnName] === 'function' ? window[customZoneFnName] : null;

    if (!customZoneFn && customZoneClean) {
      customZoneFn = await ensureMonetagZoneSdk(customZoneClean, adCfg.sdkUrl || adCfg.scriptUrl);
    }

    if (customZoneFn) {
      Promise.resolve(customZoneFn()).then(onCompleted).catch(onCompleted);
      return;
    }

    // Rewarded interstitial (Admin configured or default Monetag zone)
    if (typeof window.show_11677609 === 'function') {
      window.show_11677609().then(() => {
        onCompleted();
      }).catch((err) => {
        console.warn('[AdService] Monetag ad notice:', err);
        onCompleted();
      });
    } else if (typeof show_11677609 === 'function') {
      show_11677609().then(() => {
        onCompleted();
      }).catch((err) => {
        console.warn('[AdService] Monetag ad notice:', err);
        onCompleted();
      });
    } else if (typeof window.show_10691428 === 'function') {
      window.show_10691428().then(() => {
        onCompleted();
      }).catch(() => {
        onCompleted();
      });
    } else if (adminDirectUrl && /^https?:\/\//i.test(adminDirectUrl)) {
      try {
        const w = window.open(adminDirectUrl, '_blank', 'noopener,noreferrer');
        if (w) try { w.blur(); window.focus(); } catch (e) {}
      } catch (e) {}
      onCompleted();
    } else {
      onCompleted();
    }
  });
}

window.PASS_SPONSOR_LINKS_20 = PASS_SPONSOR_LINKS_20;
window.openSponsorAdLink = openSponsorAdLink;
window.openTenSponsorAdLinks = openTenSponsorAdLinks;
window.runRewardedAd = runRewardedAd;
window.AdService = {
    sponsorLinks: PASS_SPONSOR_LINKS_20,
    getAdminAdConfig: getAdminAdConfig,
    openSponsorAdLink: openSponsorAdLink,
    openTenSponsorAdLinks: openTenSponsorAdLinks,
    showWatchAd: runRewardedAd,
    runRewardedAd: runRewardedAd
  };
})();
