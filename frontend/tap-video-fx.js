/* ==========================================================================
   SHARED TAP-TO-VIDEO ENGINE (1.5s Silent Transparent VP9 WebM Animation)
   - At rest, every tab/card/banner displays its crisp borderless 3D PNG artwork.
   - On click/tap, swaps ONLY the subject/image slot to its matching 1.5s silent
     transparent VP9 WebM animation (`alpha_mode=1`, zero opaque background box).
   - Preserves CSS card gradients cleanly without ghosting static layers and
     automatically restores the static image on ended / 1.75s fallback.
   - Zero delay on navigation or modals.
   ========================================================================== */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const BASE_URL = (function () {
    try {
      const s = document.currentScript || document.querySelector('script[src*="tap-video-fx.js"]');
      if (s && s.src) return new URL('.', s.src).href;
    } catch (e) {}
    return '';
  })();

  function assetUrl(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    if (!clean) return '';
    return BASE_URL ? (BASE_URL + clean) : ('../../' + clean);
  }

  const MAX_VIDEO_MS = 1600;
  const activeTimers = new WeakMap();

  const CATEGORY_VIDEO_MAP = {
    common: 'assets/hub/bg-common.webm',
    simple: 'assets/hub/bg-coin.webm',
    coin: 'assets/hub/bg-coin.webm',
    star: 'assets/hub/bg-star.webm',
    pro: 'assets/hub/bg-pro.webm',
    ultra: 'assets/hub/bg-ultra.webm',
    quiz: 'assets/hub/bg-quiz.webm',
    diamond: 'assets/hub/bg-diamond.webm'
  };

  function ensureStyles() {
    if (document.getElementById('tapVideoFxStyles')) return;
    const style = document.createElement('style');
    style.id = 'tapVideoFxStyles';
    style.textContent = `
      .tap-video-host {
        position: relative !important;
        overflow: hidden !important;
      }
      .tap-bg-video-layer {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        object-fit: cover !important;
        background: transparent !important;
        pointer-events: none !important;
        z-index: 1 !important;
        border-radius: inherit !important;
        display: block !important;
      }
      .tap-bg-scrim-layer {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        pointer-events: none !important;
        z-index: 1 !important;
        border-radius: inherit !important;
      }
      .tap-img-video-wrap {
        position: relative !important;
        overflow: hidden !important;
      }
      .tap-img-video-layer {
        position: absolute !important;
        background: transparent !important;
        pointer-events: none !important;
        z-index: 2 !important;
        border-radius: inherit !important;
        display: block !important;
        max-width: none !important;
        max-height: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function resolveVideoFromImageSrc(imgSrc) {
    if (!imgSrc) return '';
    const clean = String(imgSrc).split('?')[0].split('#')[0];
    if (/\/assets\/(hub|shop|profile|wallet|streak)\//i.test(clean)) {
      return clean.replace(/\.(png|jpe?g|webp)$/i, '.webm');
    }
    if (/\/assets\/stickers\/sticker-(edit|gift|help|feedback|community|ticket|diamond|crown|coin|star|bolt|brain|google)\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.webm');
    }
    if (/\/assets\/menu\/nav-(home|shop|pass|wallet|profile)\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.webm');
    }
    if (/\/assets\/avatars\/avatar-[1-8]\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.webm');
    }
    if (/\/assets\/(chest-|bag-|hero-berserker-sticker)[^/]*\.png$/i.test(clean) ||
        /^assets\/(chest-|bag-|hero-berserker-sticker)[^/]*\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.webm');
    }
    if (/(?:^|\/)assets\/amazon_(50|1000|5000|10000)\.jpg$/i.test(clean)) {
      return clean.replace(/\.jpg$/i, '.webm');
    }
    return '';
  }

  function splitCssBackgroundLayers(bgStr) {
    const out = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < bgStr.length; i++) {
      const ch = bgStr[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function clearExistingOverlay(hostEl) {
    if (!hostEl) return;
    const prevTimer = activeTimers.get(hostEl);
    if (prevTimer) {
      if (typeof prevTimer === 'function') {
        prevTimer();
      } else {
        clearTimeout(prevTimer);
      }
      activeTimers.delete(hostEl);
    }
    hostEl.querySelectorAll(':scope > .tap-bg-video-layer, :scope > .tap-bg-scrim-layer, :scope > .tap-img-video-layer').forEach((n) => {
      try { n.pause && n.pause(); } catch (e) {}
      try { n.remove(); } catch (e) {}
    });
    if (hostEl.hasAttribute('data-tap-bg-modified')) {
      const orig = hostEl.getAttribute('data-tap-bg-orig') || '';
      hostEl.style.backgroundImage = orig;
      hostEl.removeAttribute('data-tap-bg-orig');
      hostEl.removeAttribute('data-tap-bg-modified');
    }
    hostEl.querySelectorAll('img[data-tap-video-hidden="1"]').forEach((img) => {
      img.style.opacity = '';
      img.removeAttribute('data-tap-video-hidden');
    });
    hostEl.querySelectorAll('[data-tap-rel-added="1"]').forEach((el) => {
      el.style.position = '';
      el.removeAttribute('data-tap-rel-added');
    });
    hostEl.querySelectorAll('[data-tap-z-added="1"]').forEach((el) => {
      el.style.zIndex = '';
      el.removeAttribute('data-tap-z-added');
    });
  }

  function playSilentVideoEl(videoEl, hostEl, onDone) {
    let finished = false;
    let playTid = null;
    let safetyTid = null;
    const cancelAll = () => {
      if (playTid) { clearTimeout(playTid); playTid = null; }
      if (safetyTid) { clearTimeout(safetyTid); safetyTid = null; }
    };
    const cleanup = () => {
      if (finished) return;
      finished = true;
      cancelAll();
      clearExistingOverlay(hostEl);
      if (typeof onDone === 'function') onDone();
    };
    const armPlayTimer = () => {
      if (finished) return;
      if (playTid) clearTimeout(playTid);
      playTid = setTimeout(cleanup, MAX_VIDEO_MS);
    };
    videoEl.addEventListener('loadeddata', armPlayTimer, { once: true });
    videoEl.addEventListener('playing', armPlayTimer, { once: true });
    videoEl.addEventListener('ended', cleanup, { once: true });
    videoEl.addEventListener('error', cleanup, { once: true });
    safetyTid = setTimeout(cleanup, 2600);
    activeTimers.set(hostEl, cancelAll);
    try {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) {}
  }

  function playInBackgroundHost(hostEl, videoSrc, options = {}) {
    if (!hostEl || !videoSrc) return false;
    ensureStyles();
    clearExistingOverlay(hostEl);
    hostEl.classList.add('tap-video-host');

    let scrimLayers = [];
    try {
      const csBg = window.getComputedStyle ? window.getComputedStyle(hostEl).backgroundImage : '';
      if (csBg && csBg !== 'none') {
        scrimLayers = splitCssBackgroundLayers(csBg).filter((l) => !/\burl\(/i.test(l));
      }
    } catch (e) {}

    const video = document.createElement('video');
    video.className = 'tap-bg-video-layer';
    video.src = videoSrc;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.loop = false;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.style.objectPosition = options.objectPosition || 'center center';
    video.style.setProperty('background', 'transparent', 'important');
    video.style.setProperty('background-color', 'transparent', 'important');
    video.style.opacity = '0';
    video.style.transition = 'opacity 0.08s ease-out';
    if (options.objectFit) video.style.objectFit = options.objectFit;
    const revealVideo = () => {
      video.style.opacity = '1';
    };
    video.addEventListener('loadeddata', revealVideo, { once: true });
    video.addEventListener('playing', revealVideo, { once: true });

    let scrimEl = null;
    if (scrimLayers.length) {
      scrimEl = document.createElement('div');
      scrimEl.className = 'tap-bg-scrim-layer';
      scrimEl.setAttribute('aria-hidden', 'true');
      scrimEl.style.backgroundImage = scrimLayers.join(', ');
      hostEl.insertBefore(scrimEl, hostEl.firstChild);
    }
    hostEl.insertBefore(video, hostEl.firstChild);

    Array.from(hostEl.children).forEach((child) => {
      if (child.classList && (child.classList.contains('tap-bg-video-layer') || child.classList.contains('tap-bg-scrim-layer') || child.classList.contains('tap-img-video-layer'))) return;
      const cs = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(child) : null;
      if (cs && cs.position === 'static') {
        child.setAttribute('data-tap-rel-added', '1');
        child.style.position = 'relative';
      }
      if (!cs || !cs.zIndex || cs.zIndex === 'auto') {
        child.setAttribute('data-tap-z-added', '1');
        child.style.zIndex = '2';
      }
    });

    playSilentVideoEl(video, hostEl);
    return true;
  }

  function playInImageSlot(imgEl, videoSrc, options = {}) {
    if (!imgEl || !videoSrc) return false;
    ensureStyles();
    const wrap = imgEl.parentElement;
    if (!wrap) return false;
    clearExistingOverlay(wrap);

    const imgRect = imgEl.getBoundingClientRect ? imgEl.getBoundingClientRect() : null;
    const wrapRect = wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
    const wrapStyle = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(wrap) : null;
    if (!wrapStyle || wrapStyle.position === 'static') {
      wrap.classList.add('tap-img-video-wrap');
    }

    const video = document.createElement('video');
    video.className = 'tap-img-video-layer';
    video.src = videoSrc;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.loop = false;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');

    const imgStyle = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(imgEl) : null;
    const radius = options.borderRadius || (imgStyle && imgStyle.borderRadius && imgStyle.borderRadius !== '0px' ? imgStyle.borderRadius : '');
    if (radius) {
      video.style.borderRadius = radius;
    }
    if (options.objectFit || (imgStyle && imgStyle.objectFit)) {
      video.style.objectFit = options.objectFit || imgStyle.objectFit;
    }
    if (imgRect && wrapRect && imgRect.width > 0 && imgRect.height > 0 && wrapRect.width > 0) {
      const top = Math.max(0, Math.round(imgRect.top - wrapRect.top - (wrap.clientTop || 0)));
      const left = Math.max(0, Math.round(imgRect.left - wrapRect.left - (wrap.clientLeft || 0)));
      video.style.setProperty('inset', 'auto', 'important');
      video.style.setProperty('top', top + 'px', 'important');
      video.style.setProperty('left', left + 'px', 'important');
      video.style.setProperty('right', 'auto', 'important');
      video.style.setProperty('bottom', 'auto', 'important');
      video.style.setProperty('width', Math.round(imgRect.width) + 'px', 'important');
      video.style.setProperty('height', Math.round(imgRect.height) + 'px', 'important');
    } else {
      video.style.setProperty('inset', '0', 'important');
      video.style.setProperty('width', '100%', 'important');
      video.style.setProperty('height', '100%', 'important');
    }

    video.style.setProperty('background', 'transparent', 'important');
    video.style.setProperty('background-color', 'transparent', 'important');
    const hideStaticImg = () => {
      imgEl.setAttribute('data-tap-video-hidden', '1');
      imgEl.style.opacity = '0';
    };
    video.addEventListener('loadeddata', hideStaticImg, { once: true });
    video.addEventListener('playing', hideStaticImg, { once: true });
    wrap.appendChild(video);

    playSilentVideoEl(video, wrap);
    return true;
  }

  function resolveHubCategoryFromEl(el) {
    if (!el || !el.classList) return '';
    const map = [
      ['hub-card-common', 'common'],
      ['hub-card-coin', 'coin'],
      ['hub-card-star', 'star'],
      ['hub-card-pro', 'pro'],
      ['hub-card-ultra', 'ultra'],
      ['hub-card-quiz', 'quiz'],
      ['hub-card-diamond', 'diamond'],
      ['hub-card-story', 'story'],
      ['hub-card-video', 'video'],
      ['hub-card-ultrapro', 'ultra_pro'],
      ['banner-common', 'common'],
      ['banner-coin', 'coin'],
      ['banner-star', 'star'],
      ['banner-pro', 'pro'],
      ['banner-ultra', 'ultra'],
      ['banner-quiz', 'quiz'],
      ['banner-diamond', 'diamond'],
      ['banner-story', 'story'],
      ['banner-video', 'video'],
      ['banner-ultra_pro', 'ultra_pro'],
    ];
    for (let i = 0; i < map.length; i++) {
      if (el.classList.contains(map[i][0])) return map[i][1];
    }
    return '';
  }

  const LIQUID_CONTROL_SELECTOR = [
    '.below-menu-item',
    '.admin-menu-item',
    'button',
    '[role="tab"]',
    '.switcher-tab',
    '.wallet-switcher-tab',
    '.admin-event-tab-btn',
    '.task-category-tab',
    '.shop-cat-tab',
    '.tg-ptab-btn',
    '.tg-tab-btn',
    '.tg-auth-tab-btn',
    '.top-tab-btn',
    '.event-page-tab',
    '.admin-mode-tab-btn',
    '.admin-cat-tab-btn',
    '.games-feature-tab',
    '.filter-pill',
    '.hub-open-pill',
    '.sq-price-btn',
    '.pass-col-header',
    '.streak-pill',
    '.coin-pill',
    '.star-pill',
    '.ticket-pill',
    '.diamond-pill',
    '.shop-balance-pill',
    '.cat-balance-pill',
    '.admin-header-pill',
    '.vip-balance-pill',
    '.invite-menu-pill',
    '.btn-game',
    '[class*="btn-"]'
  ].join(', ');

  function triggerLiquidGlassAnimation(ctrl, e) {
    if (!ctrl || typeof ctrl.closest !== 'function') return;
    const isMenuNav = ctrl.matches('.below-menu-item, .admin-menu-item');
    const targetBox = isMenuNav
      ? (ctrl.querySelector('.center-home-icon-wrap, .menu-icon-wrap') || ctrl)
      : ctrl;
    if (!targetBox) return;
    targetBox.classList.remove('lg-anim-press');
    requestAnimationFrame(() => {
      targetBox.classList.add('lg-anim-press');
    });
    setTimeout(() => targetBox.classList.remove('lg-anim-press'), 380);

    // Skip synchronous layout ripple on direct page-switching menu links so navigation stays instant
    if (isMenuNav && ctrl.tagName === 'A') return;

    const hostStyle = window.getComputedStyle(targetBox);
    if (hostStyle.position === 'static') return;
    const rect = targetBox.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const old = targetBox.querySelector('.lg-ripple-wave');
    if (old) old.remove();
    const wave = document.createElement('span');
    wave.className = 'lg-ripple-wave';
    const size = Math.max(rect.width, rect.height) * 1.45;
    const relX = (e && typeof e.clientX === 'number' && e.clientX > 0) ? (e.clientX - rect.left) : (rect.width / 2);
    const relY = (e && typeof e.clientY === 'number' && e.clientY > 0) ? (e.clientY - rect.top) : (rect.height / 2);
    wave.style.width = `${size}px`;
    wave.style.height = `${size}px`;
    wave.style.left = `${relX - size / 2}px`;
    wave.style.top = `${relY - size / 2}px`;
    targetBox.appendChild(wave);
    setTimeout(() => wave.remove(), 500);
  }

  function handleInteractiveTap(target, e) {
    if (!target || typeof target.closest !== 'function') return;

    // 0. Menu bar, Menu logos, Buttons, Header Pills & Tabs use pure Liquid-Glass CSS animations (NEVER video)
    const menuNav = target.closest('.below-menu-bar, .admin-menu-bar, .below-menu-item, .admin-menu-item');
    if (menuNav) {
      const mItem = target.closest('.below-menu-item, .admin-menu-item');
      if (mItem) triggerLiquidGlassAnimation(mItem, e);
      return;
    }
    const uiControl = target.closest(LIQUID_CONTROL_SELECTOR);
    if (uiControl) {
      triggerLiquidGlassAnimation(uiControl, e);
      return;
    }

    // 1. Tasks Category Banner (skip background video allocation when clicking Home hub cards that navigate away)
    const hubBanner = target.closest('.cat-visual-banner');
    if (hubBanner) {
      const cat = resolveHubCategoryFromEl(hubBanner);
      const rel = CATEGORY_VIDEO_MAP[cat];
      if (rel) {
        playInBackgroundHost(hubBanner, assetUrl(rel), {
          objectPosition: 'right center'
        });
        return;
      }
    }
    if (target.closest('.task-hub-card[onclick]')) {
      return;
    }

    // 2. Shop Free Cards
    const adCoins = target.closest('#adCoinsCard');
    if (adCoins) {
      playInBackgroundHost(adCoins, assetUrl('assets/shop/free-coins-bg.webm'), {
        objectPosition: 'right center'
      });
      return;
    }
    const adTickets = target.closest('#adTicketsCard');
    if (adTickets) {
      playInBackgroundHost(adTickets, assetUrl('assets/shop/free-tickets-bg.webm'), {
        objectPosition: 'right center'
      });
      return;
    }

    // 3. Shop 6 Square Pack Tabs (Star Store + Ticket Store)
    const sqCard = target.closest('.shop-square-card');
    if (sqCard) {
      const sqMap = [
        ['sq-star-1', 'assets/shop/star-pack-1.webm'],
        ['sq-star-2', 'assets/shop/star-pack-2.webm'],
        ['sq-star-3', 'assets/shop/star-pack-3.webm'],
        ['sq-ticket-1', 'assets/shop/ticket-pack-1.webm'],
        ['sq-ticket-2', 'assets/shop/ticket-pack-2.webm'],
        ['sq-ticket-3', 'assets/shop/ticket-pack-3.webm'],
      ];
      for (let i = 0; i < sqMap.length; i++) {
        if (sqCard.classList.contains(sqMap[i][0])) {
          playInBackgroundHost(sqCard, assetUrl(sqMap[i][1]), {
            objectPosition: 'center center'
          });
          return;
        }
      }
    }

    // 4. Wallet Voucher Cards & Wallet Vault Hero Banner / Tabs
    const giftCard = target.closest('.giftcard-card');
    if (giftCard) {
      const gImg = giftCard.querySelector('.giftcard-img');
      if (gImg) {
        const vid = resolveVideoFromImageSrc(gImg.src || gImg.getAttribute('src'));
        if (vid) playInImageSlot(gImg, vid, { objectFit: 'contain' });
      }
      return;
    }
    const walletSwitch = target.closest('.wallet-vault-hero');
    if (walletSwitch) {
      const hero = document.querySelector('.wallet-vault-hero');
      if (hero) {
        playInBackgroundHost(hero, assetUrl('assets/wallet/wallet-hero-bg.webm'), {
          objectPosition: 'right center'
        });
      }
      return;
    }

    // 5. Pass Tier Chests / Bags & Hero Pass Emblem
    const rewardCard = target.closest('.reward-card');
    if (rewardCard) {
      const rImg = rewardCard.querySelector('img[src*="chest-"], img[src*="bag-"]') || rewardCard.querySelector('img[src*="assets/"]');
      if (rImg) {
        const vid = resolveVideoFromImageSrc(rImg.src || rImg.getAttribute('src'));
        if (vid) playInImageSlot(rImg, vid, { objectFit: 'contain', borderRadius: '10px' });
      }
      return;
    }
    const passHero = target.closest('.hero-volcanic-bg, .pass-hero-card');
    if (passHero) {
      const hImg = passHero.querySelector('img[src*="hero-berserker-sticker"]');
      if (hImg) {
        const vid = resolveVideoFromImageSrc(hImg.src || hImg.getAttribute('src'));
        if (vid) playInImageSlot(hImg, vid, { objectFit: 'contain', borderRadius: '16px' });
      }
      return;
    }

    // 6. Profile Menu Tabs & Illustrated Profile Hero Card
    const profMenu = target.closest('.profile-link-item');
    if (profMenu) {
      const sImg = profMenu.querySelector('.profile-menu-icon-wrap img');
      if (sImg) {
        const vid = resolveVideoFromImageSrc(sImg.src || sImg.getAttribute('src'));
        if (vid) playInImageSlot(sImg, vid, { objectFit: 'contain', borderRadius: '10px' });
      }
      return;
    }
    const profHero = target.closest('.profile-hero-illustrated');
    if (profHero) {
      playInBackgroundHost(profHero, assetUrl('assets/profile/profile-hero-bg.webm'), {
        objectPosition: 'center top'
      });
      return;
    }

    // 7. Daily Streak Day Cards & Streak Popup Hero
    const dayCard = target.closest('.streak-day-card');
    if (dayCard) {
      const dImg = dayCard.querySelector('.streak-day-reward-ico img') ||
        dayCard.querySelector('img[src*="sticker-crown"], img[src*="sticker-ticket"], img[src*="sticker-diamond"]') ||
        dayCard.querySelector('img');
      if (dImg) {
        const vid = resolveVideoFromImageSrc(dImg.src || dImg.getAttribute('src'));
        if (vid) playInImageSlot(dImg, vid, { objectFit: 'contain', borderRadius: '8px' });
      }
      return;
    }
    const streakCard = target.closest('.streak-modal-card');
    if (streakCard) {
      playInBackgroundHost(streakCard, assetUrl('assets/streak/streak-popup-bg.webm'), {
        objectPosition: 'center top'
      });
      return;
    }

    // 8. Bottom Navigation & UI Controls use pure Liquid-Glass animations (No Video)
    // 9. Fallback direct large image tap (strictly excluding UI controls, menu bar, and small pills)
    const directImg = target.closest('img');
    if (
      directImg &&
      directImg.getAttribute('src') &&
      !directImg.classList.contains('ui-3d-sticker-xs') &&
      !directImg.classList.contains('ui-3d-sticker-sm') &&
      !directImg.closest('.below-menu-bar, .admin-menu-bar, .header-pills, .pass-sticky-header, button, [role="tab"], [class*="btn-"]')
    ) {
      const vid = resolveVideoFromImageSrc(directImg.src || directImg.getAttribute('src'));
      if (vid) {
        playInImageSlot(directImg, vid, { objectFit: 'contain' });
      }
    }
  }

  let _lastTouchTs = 0;
  document.addEventListener('pointerdown', (e) => {
    _lastTouchTs = Date.now();
    handleInteractiveTap(e.target, e);
  }, { passive: true, capture: true });

  document.addEventListener('click', (e) => {
    if (Date.now() - _lastTouchTs < 250) return;
    handleInteractiveTap(e.target, e);
  }, { passive: true, capture: true });

  // Register Service Worker & prefetch/prerender sibling pages immediately for near-instant switching & reloads
  (function scheduleSiblingRoutePrefetch() {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function') {
      try {
        const swUrl = BASE_URL ? new URL('../sw.js', BASE_URL).href : '../../../sw.js';
        if (window.location && /^https?:/.test(window.location.protocol)) {
          navigator.serviceWorker.register(swUrl).catch(() => {});
        }
      } catch (e) {}
    }

    let _prefetched = false;
    const runPrefetch = () => {
      if (_prefetched) return;
      _prefetched = true;
      try {
        if (navigator.connection && navigator.connection.saveData) return;
        const head = document.head || document.documentElement;
        if (!head) return;
        const urls = [];
        document.querySelectorAll('.below-menu-bar a[href]').forEach((a) => {
          const href = a.getAttribute('href');
          if (!href || href.startsWith('#') || href.startsWith('http')) return;
          try {
            const resolved = new URL(href, window.location.href).href;
            if (resolved && resolved !== window.location.href && !urls.includes(resolved)) urls.push(resolved);
          } catch (e) {}
        });
        urls.forEach((resolved) => {
          const link = document.createElement('link');
          link.rel = 'prefetch';
          link.as = 'document';
          link.href = resolved;
          head.appendChild(link);
        });
        if (urls.length && 'HTMLScriptElement' in window && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
          const spec = document.createElement('script');
          spec.type = 'speculationrules';
          spec.textContent = JSON.stringify({
            prefetch: [{ source: 'list', urls, eagerness: 'eager' }],
            prerender: [{ where: { selector_matches: '.below-menu-bar a[href]' }, eagerness: 'moderate' }]
          });
          head.appendChild(spec);
        }
      } catch (e) {}
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runPrefetch, { once: true });
    } else {
      runPrefetch();
    }
  })();

  window.TapVideoFx = {
    playInBackgroundHost,
    playInImageSlot,
    resolveMp4FromImageSrc: resolveVideoFromImageSrc,
    resolveVideoFromImageSrc,
    handleInteractiveTap,
    clearExistingOverlay,
  };
})();
