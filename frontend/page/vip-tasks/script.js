/**
 * ============================================================================
 * VIP TASKS PAGE CONTROLLER
 * Displays Admin-configured VIP packages (e.g. 30 tasks -> Gift Card Direct)
 * or "Coming Soon" when none are configured, plus active VIP tasks.
 * ============================================================================
 */
(function () {
  'use strict';

  function escapeH(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function updateBalances() {
    if (typeof window.updateAllDomBalances === 'function') {
      window.updateAllDomBalances();
    } else {
      const c = parseInt(localStorage.getItem('task_game_coins') || '0', 10) || 0;
      const t = parseInt(localStorage.getItem('task_user_tickets') || localStorage.getItem('user_tickets') || '0', 10) || 0;
      const s = parseInt(localStorage.getItem('task_game_stars') || '0', 10) || 0;
      const elC = document.getElementById('vipCoinsDisplay');
      const elT = document.getElementById('vipTicketsDisplay');
      const elS = document.getElementById('vipStarsDisplay');
      if (elC) elC.textContent = c.toLocaleString();
      if (elT) elT.textContent = t.toLocaleString();
      if (elS) elS.textContent = s.toLocaleString();
    }
  }

  const VIP_PASS_COST_COINS = 5000;
  const VIP_PASS_DAYS = 30;
  const VIP_PLAN_STORAGE_KEY = 'tap_empire_vip_plan';

  function getVipPassStatus() {
    try {
      const raw = JSON.parse(localStorage.getItem(VIP_PLAN_STORAGE_KEY) || 'null');
      const now = Date.now();
      if (raw && raw.active && Number(raw.expiresAt || 0) > now) {
        const remMs = Number(raw.expiresAt) - now;
        const remDays = Math.max(1, Math.ceil(remMs / 86400000));
        return { active: true, expiresAt: Number(raw.expiresAt), remDays };
      }
    } catch (e) {}
    return { active: false, expiresAt: 0, remDays: 0 };
  }

  function renderVipPassTab() {
    const host = document.getElementById('vipTopPassTab');
    if (!host) return;
    const status = getVipPassStatus();
    const coins = parseInt(localStorage.getItem('task_game_coins') || '0', 10) || 0;
    const canAfford = coins >= VIP_PASS_COST_COINS;

    const btnHtml = status.active
      ? `<button type="button" disabled class="vip-glass-btn" style="border-color:rgba(52,211,153,0.75) !important;color:#34d399 !important;cursor:default !important;">👑 Active (${status.remDays}d)</button>`
      : `<button type="button" id="btnUnlockVipPass5000" class="vip-glass-btn" onclick="unlockVipPassWithCoins()"><span>5,000</span><img src="../../assets/stickers/sticker-coin.png" alt="Coins" class="ui-3d-sticker-sm" style="width:18px;height:18px;object-fit:contain;" decoding="async" /></button>`;

    host.innerHTML = `
      <div class="vip-pass-banner-card" style="border:1.5px solid ${status.active ? 'rgba(52,211,153,0.65)' : 'rgba(250,204,21,0.6)'};">
        <div style="display:flex;align-items:center;gap:0.75rem;">
          <img src="../../assets/stickers/vip-pass-badge.jpg?v=4" onerror="this.onerror=null;this.src='../../assets/menu/nav-pass.png';" alt="VIP Pass" style="width:48px;height:48px;object-fit:cover;border-radius:12px;border:1.5px solid rgba(250,204,21,0.55);flex-shrink:0;display:block;" decoding="async" />
          <div style="min-width:0;flex:1;">
            <div style="font-size:1rem;font-weight:900;color:#fde047;line-height:1.2;text-shadow:0 2px 6px rgba(0,0,0,0.8);">VIP Pass • 30 Days</div>
            <div style="font-size:0.74rem;font-weight:700;color:#e2e8f0;margin-top:3px;text-shadow:0 1px 4px rgba(0,0,0,0.8);">${status.active ? `Unlocked for ${status.remDays} more day(s)` : 'Unlock VIP Pass for 30 days using 5,000 Coins'}</div>
          </div>
        </div>
        ${btnHtml}
      </div>`;
  }

  async function unlockVipPassWithCoins() {
    const status = getVipPassStatus();
    if (status.active) return;

    const coins = parseInt(localStorage.getItem('task_game_coins') || '0', 10) || 0;
    if (coins < VIP_PASS_COST_COINS) {
      alert(`Need ${VIP_PASS_COST_COINS.toLocaleString()} Coins to unlock 30 Days VIP Pass! (You have ${coins.toLocaleString()} 🪙)`);
      return;
    }

    const expiresAt = Date.now() + VIP_PASS_DAYS * 24 * 60 * 60 * 1000;
    const planPayload = {
      active: true,
      activePlanId: 'vip_5000_coins_30d',
      title: 'VIP Pass (30 Days)',
      costCoins: VIP_PASS_COST_COINS,
      durationDays: VIP_PASS_DAYS,
      purchasedAt: Date.now(),
      expiresAt
    };

    if (window.Firebase && typeof window.Firebase.atomicBalanceMutation === 'function') {
      const res = await window.Firebase.atomicBalanceMutation({
        deltaCoins: -VIP_PASS_COST_COINS,
        extraFields: { vipPlan: planPayload },
        reason: 'Unlocked 30 Days VIP Pass',
        txId: `vip_pass_5000_${Date.now()}`
      });
      if (!res.ok) {
        alert(`❌ ${res.error || 'Could not unlock VIP Pass.'}`);
        return;
      }
    } else if (window.firebaseSync && typeof window.firebaseSync.subtractCoins === 'function') {
      const res = window.firebaseSync.subtractCoins(VIP_PASS_COST_COINS, 'VIP Pass 30 Days');
      if (!res || res.success === false) {
        alert('Insufficient Coins.');
        return;
      }
    } else {
      const nextCoins = Math.max(0, coins - VIP_PASS_COST_COINS);
      localStorage.setItem('task_game_coins', String(nextCoins));
      localStorage.setItem('user_coins', String(nextCoins));
    }

    localStorage.setItem(VIP_PLAN_STORAGE_KEY, JSON.stringify(planPayload));
    localStorage.setItem('task_vip_pass_active', 'true');
    localStorage.setItem('task_vip_pass_expiry', String(expiresAt));

    renderVipTasksPage();
    alert('👑 30 Days VIP Pass Unlocked!');
  }

  function renderPackages() {
    const container = document.getElementById('vipPackagesContainer');
    if (!container || !window.TapEngine) return;

    const packages = window.TapEngine.getVipTaskPackages();
    const claimedMap = window.TapEngine.getVipClaimedPackagesMap();

    if (!packages || packages.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:1.6rem 1rem;background:rgba(15,23,42,0.88);border:1.5px dashed rgba(250,204,21,0.42);border-radius:16px;">
          <img src="../../assets/stickers/sticker-crown.png" alt="Coming Soon" style="width:42px;height:42px;object-fit:contain;margin:0 auto 0.5rem;display:block;" />
          <div style="font-weight:900;color:#fde047;font-size:1rem;">Coming Soon</div>
          <div style="font-size:0.76rem;color:#94a3b8;margin-top:4px;">VIP Gift Card Packages will be available soon!</div>
        </div>`;
      return;
    }

    container.innerHTML = packages.map((pkg) => {
      const doneCount = window.TapEngine.getVipPackageCompletedCount(pkg.id);
      const target = Math.max(1, pkg.targetTasks || 30);
      const pct = Math.min(100, Math.round((doneCount / target) * 100));
      const isClaimed = !!claimedMap[pkg.id];
      const canClaim = doneCount >= target && !isClaimed;

      let btnHtml = '';
      if (isClaimed) {
        btnHtml = `<button type="button" class="btn-claim-gift-direct" disabled>✓ Gift Card Claimed</button>`;
      } else if (canClaim) {
        btnHtml = `<button type="button" class="btn-claim-gift-direct" onclick="openVipGiftClaimModal('${escapeH(pkg.id)}')">🎁 Claim Gift Card Direct</button>`;
      } else {
        btnHtml = `<button type="button" class="btn-claim-gift-direct" disabled>Complete ${target - doneCount} More Task(s) to Earn Gift Card</button>`;
      }

      return `
        <div class="vip-package-card" data-vip-package-id="${escapeH(pkg.id)}">
          <div class="vip-pkg-top" style="flex-wrap:wrap;">
            <div class="vip-pkg-title-wrap">
              <img src="../../assets/stickers/sticker-gift.png" alt="Gift Card" style="width:36px;height:36px;object-fit:contain;flex-shrink:0;" decoding="async" />
              <div>
                <div class="vip-pkg-title">${escapeH(pkg.title)}</div>
                <div class="vip-pkg-sub">${escapeH(pkg.description)}</div>
              </div>
            </div>
            <span class="vip-pkg-gift-badge">${escapeH(pkg.giftCardTitle)}</span>
          </div>
          <div class="vip-pkg-progress-row">
            <span>Tasks Completed</span>
            <span>${Math.min(doneCount, target)} / ${target} (${pct}%)</span>
          </div>
          <div class="vip-pkg-bar-track">
            <div class="vip-pkg-bar-fill" style="width:${pct}%;"></div>
          </div>
          ${btnHtml}
        </div>`;
    }).join('');
  }

  function renderVipTasksPage() {
    updateBalances();
    renderVipPassTab();
    renderPackages();
    const listEl = document.getElementById('vipTasksList');
    if (listEl && window.TapEngine && typeof window.TapEngine.renderAllTasksIntoContainer === 'function') {
      const all = window.TapEngine.getStoredTasks();
      const hasVipTagged = all.some((t) => {
        const c = String(t.category || '').toLowerCase();
        return c === 'vip' || c === 'vip_task' || c === 'star' || c === 'pro' || c === 'ultra' || !!t.vipPackageId || !!t.isVip;
      });
      if (!hasVipTagged) {
        listEl.innerHTML = `
          <div style="text-align:center;padding:1.4rem 1rem;background:rgba(15,23,42,0.85);border:1.5px dashed rgba(56,189,248,0.4);border-radius:16px;">
            <div style="font-weight:900;color:#fff;font-size:0.95rem;">Coming Soon</div>
            <div style="font-size:0.75rem;color:#94a3b8;margin-top:0.25rem;">VIP Tasks are coming soon!</div>
          </div>`;
        return;
      }
      window.TapEngine.renderAllTasksIntoContainer(listEl, {
        vipOnly: true,
        emptyTitle: 'Coming Soon',
        emptyHint: 'VIP Tasks are coming soon!'
      });
    }
  }

  function openVipGiftClaimModal(pkgId) {
    if (!window.TapEngine) return;
    const pkg = window.TapEngine.getVipTaskPackages().find((p) => p.id === pkgId);
    if (!pkg) return;
    const modal = document.getElementById('vipGiftClaimModal');
    const titleEl = document.getElementById('vipClaimModalTitle');
    const subEl = document.getElementById('vipClaimModalSub');
    const idInput = document.getElementById('vipClaimPackageId');
    const contactInput = document.getElementById('vipClaimContactInput');
    if (titleEl) titleEl.textContent = pkg.giftCardTitle;
    if (subEl) subEl.textContent = `You completed ${pkg.targetTasks} tasks! Enter your Email or Mobile Number to receive your Gift Card directly.`;
    if (idInput) idInput.value = pkg.id;
    if (contactInput) contactInput.value = '';
    if (modal) modal.style.display = 'flex';
  }

  function closeVipGiftClaimModal() {
    const modal = document.getElementById('vipGiftClaimModal');
    if (modal) modal.style.display = 'none';
  }

  async function submitVipGiftCardClaim(e) {
    if (e) e.preventDefault();
    if (!window.TapEngine) return;
    const pkgId = (document.getElementById('vipClaimPackageId') || {}).value || '';
    const contact = ((document.getElementById('vipClaimContactInput') || {}).value || '').trim();
    if (!contact) {
      alert('Please enter your Email or Mobile Number.');
      return;
    }

    const pkg = window.TapEngine.getVipTaskPackages().find((p) => p.id === pkgId);
    if (!pkg) return;

    const doneCount = window.TapEngine.getVipPackageCompletedCount(pkg.id);
    if (doneCount < pkg.targetTasks) {
      alert(`Complete ${pkg.targetTasks} tasks first (${doneCount}/${pkg.targetTasks}).`);
      return;
    }

    const claimedMap = window.TapEngine.getVipClaimedPackagesMap();
    if (claimedMap[pkg.id]) {
      alert('This Gift Card package has already been claimed.');
      closeVipGiftClaimModal();
      return;
    }

    const code = 'VIP-' + Math.random().toString(36).substring(2, 6).toUpperCase() + '-' + Date.now().toString().slice(-4);
    const reqObj = {
      id: `vip_gift_${pkg.id}_${Date.now()}`,
      type: 'vip_gift_card',
      packageId: pkg.id,
      title: pkg.giftCardTitle,
      amountInr: pkg.giftAmountInr,
      contact,
      code,
      status: 'pending',
      createdAt: Date.now()
    };

    try {
      const existing = JSON.parse(localStorage.getItem('task_game_withdrawals') || '[]');
      const list = Array.isArray(existing) ? existing : [];
      list.unshift(reqObj);
      localStorage.setItem('task_game_withdrawals', JSON.stringify(list));
    } catch (err) {}

    if (window.firebaseSync && typeof window.firebaseSync.submitWithdrawalRequest === 'function') {
      try { await window.firebaseSync.submitWithdrawalRequest(reqObj); } catch (err) {}
    }

    claimedMap[pkg.id] = { claimedAt: Date.now(), code, contact };
    localStorage.setItem('tap_empire_vip_claimed_packages', JSON.stringify(claimedMap));

    closeVipGiftClaimModal();
    renderVipTasksPage();
    alert(`🎉 Gift Card Claim Submitted!\nReference Code: ${code}`);
  }

  function setupCloudListeners() {
    const listenTasks = (window.Firebase && window.Firebase.listenToCloudTasks) || window.listenToCloudTasks;
    if (typeof listenTasks === 'function') {
      listenTasks(() => renderVipTasksPage());
    }
    const listenSettings = window.Firebase && window.Firebase.listenToAppSettings;
    if (typeof listenSettings === 'function') {
      listenSettings(() => renderVipTasksPage());
    }
  }

  window.renderVipTasksPage = renderVipTasksPage;
  window.unlockVipPassWithCoins = unlockVipPassWithCoins;
  window.openVipGiftClaimModal = openVipGiftClaimModal;
  window.closeVipGiftClaimModal = closeVipGiftClaimModal;
  window.submitVipGiftCardClaim = submitVipGiftCardClaim;

  window.addEventListener('firebase:ready', setupCloudListeners);
  if (window.Firebase) setupCloudListeners();
  window.addEventListener('balance:changed', updateBalances);
  window.addEventListener('tasks:changed', renderVipTasksPage);
  window.addEventListener('settings:changed', renderVipTasksPage);
  window.addEventListener('storage', renderVipTasksPage);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      renderVipTasksPage();
      setupCloudListeners();
    });
  } else {
    renderVipTasksPage();
    setupCloudListeners();
  }
})();
