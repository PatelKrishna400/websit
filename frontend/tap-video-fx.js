/* ==========================================================================
   SHARED TAP-TO-VIDEO ENGINE (1.5s Silent In-Place Card & Image Animation)
   - At rest, every tab/card/banner displays its crisp 3D PNG/JPG artwork.
   - On click/tap, swaps ONLY that image slot cleanly to its matching 1.5s
     silent MP4 animation (no sound, stays strictly inside the image bounds).
   - Automatically restores the static image on video end / 1.75s fallback.
   - Zero delay on navigation or modals (per in-page instant UX behavior).
   ========================================================================== */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.TapVideoFx) return;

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

  const MAX_VIDEO_MS = 1750;
  const activeTimers = new WeakMap();

  const CATEGORY_VIDEO_MAP = {
    common: 'assets/hub/bg-common.mp4',
    simple: 'assets/hub/bg-coin.mp4',
    coin: 'assets/hub/bg-coin.mp4',
    star: 'assets/hub/bg-star.mp4',
    pro: 'assets/hub/bg-pro.mp4',
    ultra: 'assets/hub/bg-ultra.mp4',
    quiz: 'assets/hub/bg-quiz.mp4',
    diamond: 'assets/hub/bg-diamond.mp4',
    google: 'assets/hub/bg-google.mp4',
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
        pointer-events: none !important;
        z-index: 0 !important;
        border-radius: inherit !important;
        display: block !important;
      }
      .tap-bg-video-scrim {
        position: absolute !important;
        inset: 0 !important;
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

  function resolveMp4FromImageSrc(imgSrc) {
    if (!imgSrc) return '';
    // Keep leaderboard/wallet assets relative to page if needed, or resolve via full URL
    const clean = String(imgSrc).split('?')[0].split('#')[0];
    if (/\/assets\/(hub|shop|profile|wallet|streak)\//i.test(clean)) {
      return clean.replace(/\.(png|jpe?g|webp)$/i, '.mp4');
    }
    if (/\/assets\/stickers\/sticker-(edit|gift|help|feedback|community|ticket|diamond|crown)\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.mp4');
    }
    if (/\/assets\/(chest-|bag-|hero-berserker-sticker)[^/]*\.png$/i.test(clean) ||
        /^assets\/(chest-|bag-|hero-berserker-sticker)[^/]*\.png$/i.test(clean)) {
      return clean.replace(/\.png$/i, '.mp4');
    }
    if (/(?:^|\/)assets\/amazon_(50|1000|5000|10000)\.jpg$/i.test(clean)) {
      return clean.replace(/\.jpg$/i, '.mp4');
    }
    return '';
  }

  function clearExistingOverlay(hostEl) {
    if (!hostEl) return;
    const prevTimer = activeTimers.get(hostEl);
    if (prevTimer) {
      clearTimeout(prevTimer);
      activeTimers.delete(hostEl);
    }
    hostEl.querySelectorAll(':scope > .tap-bg-video-layer, :scope > .tap-bg-video-scrim, :scope > .tap-img-video-layer').forEach((n) => {
      try { n.pause && n.pause(); } catch (e) {}
      try { n.remove(); } catch (e) {}
    });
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
    const cleanup = () => {
      if (finished) return;
      finished = true;
      clearExistingOverlay(hostEl);
      if (typeof onDone === 'function') onDone();
    };
    videoEl.addEventListener('ended', cleanup, { once: true });
    videoEl.addEventListener('error', cleanup, { once: true });
    const tid = setTimeout(cleanup, MAX_VIDEO_MS);
    activeTimers.set(hostEl, tid);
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
    video.style.objectPosition = options.objectPosition || 'right center';
    if (options.objectFit) video.style.objectFit = options.objectFit;

    hostEl.insertBefore(video, hostEl.firstChild);

    if (options.scrimBackground) {
      const scrim = document.createElement('div');
      scrim.className = 'tap-bg-video-scrim';
      scrim.style.background = options.scrimBackground;
      hostEl.insertBefore(scrim, video.nextSibling);
    }

    Array.from(hostEl.children).forEach((child) => {
      if (child.classList && (child.classList.contains('tap-bg-video-layer') || child.classList.contains('tap-bg-video-scrim') || child.classList.contains('tap-img-video-layer'))) return;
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

    // Match the exact rendered box & corners of the replaced <img>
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

    imgEl.setAttribute('data-tap-video-hidden', '1');
    imgEl.style.opacity = '0';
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
      ['hub-card-google', 'google'],
      ['banner-common', 'common'],
      ['banner-coin', 'coin'],
      ['banner-star', 'star'],
      ['banner-pro', 'pro'],
      ['banner-ultra', 'ultra'],
      ['banner-quiz', 'quiz'],
      ['banner-diamond', 'diamond'],
      ['banner-google', 'google'],
    ];
    for (let i = 0; i < map.length; i++) {
      if (el.classList.contains(map[i][0])) return map[i][1];
    }
    return '';
  }

  function handleInteractiveTap(target) {
    if (!target || typeof target.closest !== 'function') return;

    // 1. Home / Admin Task Hub Cards & Tasks Category Banner
    const hubCard = target.closest('.task-hub-card, .cat-visual-banner');
    if (hubCard) {
      const cat = resolveHubCategoryFromEl(hubCard);
      const rel = CATEGORY_VIDEO_MAP[cat];
      if (rel) {
        playInBackgroundHost(hubCard, assetUrl(rel), {
          objectPosition: 'right center',
          scrimBackground: 'linear-gradient(90deg, rgba(6, 14, 36, 0.90) 0%, rgba(6, 14, 36, 0.56) 44%, rgba(6, 14, 36, 0.05) 100%)'
        });
        return;
      }
    }

    // 2. Shop Free Cards
    const adCoins = target.closest('#adCoinsCard');
    if (adCoins) {
      playInBackgroundHost(adCoins, assetUrl('assets/shop/free-coins-bg.mp4'), {
        objectPosition: 'right center',
        scrimBackground: 'linear-gradient(90deg, rgba(6, 18, 32, 0.90) 0%, rgba(6, 26, 28, 0.70) 50%, rgba(6, 14, 36, 0.12) 100%)'
      });
      return;
    }
    const adTickets = target.closest('#adTicketsCard');
    if (adTickets) {
      playInBackgroundHost(adTickets, assetUrl('assets/shop/free-tickets-bg.mp4'), {
        objectPosition: 'right center',
        scrimBackground: 'linear-gradient(90deg, rgba(16, 10, 36, 0.90) 0%, rgba(28, 12, 46, 0.70) 50%, rgba(16, 10, 36, 0.12) 100%)'
      });
      return;
    }

    // 3. Shop 6 Square Pack Tabs (Star Store + Ticket Store)
    const sqCard = target.closest('.shop-square-card');
    if (sqCard) {
      const sqMap = [
        ['sq-star-1', 'assets/shop/star-pack-1.mp4'],
        ['sq-star-2', 'assets/shop/star-pack-2.mp4'],
        ['sq-star-3', 'assets/shop/star-pack-3.mp4'],
        ['sq-ticket-1', 'assets/shop/ticket-pack-1.mp4'],
        ['sq-ticket-2', 'assets/shop/ticket-pack-2.mp4'],
        ['sq-ticket-3', 'assets/shop/ticket-pack-3.mp4'],
      ];
      for (let i = 0; i < sqMap.length; i++) {
        if (sqCard.classList.contains(sqMap[i][0])) {
          playInBackgroundHost(sqCard, assetUrl(sqMap[i][1]), {
            objectPosition: 'center center',
            scrimBackground: 'linear-gradient(180deg, rgba(16, 8, 36, 0.25) 0%, rgba(16, 8, 36, 0) 28%, rgba(12, 8, 28, 0) 72%, rgba(12, 8, 28, 0.45) 100%)'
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
        const mp4 = resolveMp4FromImageSrc(gImg.src || gImg.getAttribute('src'));
        if (mp4) playInImageSlot(gImg, mp4, { objectFit: 'cover' });
      }
      return;
    }
    const walletSwitch = target.closest('#tabWalletStandard, #tabWalletOneTime, .wallet-vault-hero');
    if (walletSwitch) {
      const hero = document.querySelector('.wallet-vault-hero');
      if (hero) {
        playInBackgroundHost(hero, assetUrl('assets/wallet/wallet-hero-bg.mp4'), {
          objectPosition: 'right center',
          scrimBackground: 'linear-gradient(90deg, rgba(6, 14, 36, 0.94) 0%, rgba(6, 14, 36, 0.75) 56%, rgba(6, 14, 36, 0.18) 100%)'
        });
      }
      return;
    }

    // 5. Pass Tier Chests / Bags & Hero Berserker
    const rewardCard = target.closest('.reward-card');
    if (rewardCard) {
      const rImg = rewardCard.querySelector('img[src*="assets/"]');
      if (rImg) {
        const mp4 = resolveMp4FromImageSrc(rImg.src || rImg.getAttribute('src'));
        if (mp4) playInImageSlot(rImg, mp4, { objectFit: 'cover', borderRadius: '10px' });
      }
      return;
    }
    const passHero = target.closest('.hero-volcanic-bg');
    if (passHero) {
      const hImg = passHero.querySelector('img[src*="hero-berserker-sticker"]');
      if (hImg) {
        const mp4 = resolveMp4FromImageSrc(hImg.src || hImg.getAttribute('src'));
        if (mp4) playInImageSlot(hImg, mp4, { objectFit: 'cover', borderRadius: '16px' });
      }
      return;
    }

    // 6. Profile Menu Tabs & Illustrated Profile Hero Card
    const profMenu = target.closest('.profile-link-item');
    if (profMenu) {
      const sImg = profMenu.querySelector('.profile-menu-icon-wrap img');
      if (sImg) {
        const mp4 = resolveMp4FromImageSrc(sImg.src || sImg.getAttribute('src'));
        if (mp4) playInImageSlot(sImg, mp4, { objectFit: 'cover', borderRadius: '10px' });
      }
      return;
    }
    const profHero = target.closest('.profile-hero-illustrated');
    if (profHero) {
      playInBackgroundHost(profHero, assetUrl('assets/profile/profile-hero-bg.mp4'), {
        objectPosition: 'center top',
        scrimBackground: 'linear-gradient(180deg, rgba(6, 14, 36, 0.12) 0%, rgba(6, 14, 36, 0.52) 56%, rgba(6, 14, 36, 0.90) 100%)'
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
        const mp4 = resolveMp4FromImageSrc(dImg.src || dImg.getAttribute('src'));
        if (mp4) playInImageSlot(dImg, mp4, { objectFit: 'cover', borderRadius: '8px' });
      }
      return;
    }
    const streakCard = target.closest('.streak-modal-card');
    if (streakCard) {
      playInBackgroundHost(streakCard, assetUrl('assets/streak/streak-popup-bg.mp4'), {
        objectPosition: 'center top',
        scrimBackground: 'linear-gradient(180deg, rgba(16, 10, 32, 0.15) 0%, rgba(8, 12, 30, 0.85) 45%, rgba(6, 10, 24, 0.96) 100%)'
      });
      return;
    }

    // 8. Fallback direct large image tap
    const directImg = target.closest('img');
    if (directImg && directImg.getAttribute('src') && !directImg.classList.contains('ui-3d-sticker-xs') && !directImg.classList.contains('ui-3d-sticker-sm')) {
      const mp4 = resolveMp4FromImageSrc(directImg.src || directImg.getAttribute('src'));
      if (mp4) {
        playInImageSlot(directImg, mp4, { objectFit: directImg.classList.contains('giftcard-img') ? 'contain' : 'cover' });
      }
    }
  }

  let _lastTouchTs = 0;
  document.addEventListener('pointerdown', (e) => {
    _lastTouchTs = Date.now();
    handleInteractiveTap(e.target);
  }, { passive: true, capture: true });

  document.addEventListener('click', (e) => {
    // Avoid double-triggering if pointerdown just started the animation
    if (Date.now() - _lastTouchTs < 250) return;
    handleInteractiveTap(e.target);
  }, { passive: true, capture: true });

  window.TapVideoFx = {
    playInBackgroundHost,
    playInImageSlot,
    resolveMp4FromImageSrc,
    handleInteractiveTap,
    clearExistingOverlay,
  };
})();
