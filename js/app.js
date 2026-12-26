/* ============================================================
 * PrankSite v3 — Main App Shell, Utilities & Stealth Routing
 * ============================================================ */
(function (window) {
  'use strict';

  const appState = {
    currentView: 'prank',
    activeViewerVault: null,
    openedViewerFromAdmin: false,
    lockTapCount: 0,
    lockTapTimer: null,
    viewerUrls: [],
  };

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const styles = {
      success: 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200',
      error: 'bg-rose-950/95 border-rose-500/40 text-rose-200',
      info: 'bg-slate-900/95 border-indigo-500/40 text-slate-100',
    };
    toast.className = `pointer-events-auto px-4 py-3 rounded-2xl border shadow-xl backdrop-blur-md text-sm font-medium transition-all duration-200 ${styles[type] || styles.info}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-6px)';
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  function showConfirm({ title, message, confirmLabel = 'Confirm' }) {
    return new Promise((resolve) => {
      const modal = document.getElementById('confirm-modal');
      document.getElementById('confirm-title').textContent = title;
      document.getElementById('confirm-message').textContent = message;
      const ok = document.getElementById('confirm-ok-btn');
      const cancel = document.getElementById('confirm-cancel-btn');
      ok.textContent = confirmLabel;
      modal.classList.remove('hidden');
      const done = (val) => {
        modal.classList.add('hidden');
        ok.onclick = null;
        cancel.onclick = null;
        resolve(val);
      };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
    });
  }

  function copyText(text, successMsg) {
    const done = () => showToast(successMsg || `Copied: ${text}`, 'success');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, cb) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      cb();
    } catch {
      showToast('Copy failed — please copy manually.', 'error');
    }
  }

  function switchView(viewName) {
    const views = ['prank', 'portal', 'chat', 'viewer', 'admin'];
    views.forEach((v) => {
      document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== viewName);
    });
    if (viewName === 'prank') {
      window.PrankEngine.closeAllOverlays();
      document.body.className = 'bg-amber-50 text-slate-900 min-h-screen overflow-x-hidden';
      document.title = 'PrankSite - Ultimate Fun Zone';
    } else if (viewName === 'chat') {
      document.body.className = 'bg-[#efeae2] text-[#111b21] min-h-screen overflow-hidden';
      document.title = 'Private Notes';
    } else if (viewName === 'portal') {
      document.body.className = 'bg-[#f0f2f5] text-[#111b21] min-h-screen overflow-x-hidden';
      document.title = 'Sign In';
    } else {
      document.body.className = 'bg-slate-950 text-slate-100 min-h-screen overflow-x-hidden';
      document.title = viewName === 'admin' ? 'Site Console' : 'Access Portal';
    }
    appState.currentView = viewName;
    if (viewName !== 'chat') window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* ---------------- Legacy v1 Media Vault Viewer ---------------- */
  function openLegacyViewer(vault, fromAdmin = false) {
    appState.activeViewerVault = vault;
    appState.openedViewerFromAdmin = fromAdmin;
    appState.viewerUrls.forEach((u) => URL.revokeObjectURL(u));
    appState.viewerUrls = [];

    const items = vault.items || [];
    document.getElementById('viewer-title').textContent = vault.title || 'Private Collection';
    document.getElementById('viewer-code-badge').textContent = vault.code;
    document.getElementById('viewer-stats').textContent = `${items.length} item(s)`;
    document.getElementById('viewer-admin-return-btn').classList.toggle('hidden', !fromAdmin);

    const grid = document.getElementById('viewer-grid');
    grid.innerHTML = '';
    items.forEach((item) => {
      let url = item.publicUrl || '';
      if (item.blob) {
        url = URL.createObjectURL(item.blob);
        appState.viewerUrls.push(url);
      }
      const card = document.createElement('div');
      card.className = 'bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden';
      card.innerHTML = item.mediaType === 'image'
        ? `<img src="${url}" alt="${escapeHtml(item.name)}" class="w-full aspect-[4/3] object-cover bg-black" loading="lazy" />
           <div class="p-3 flex items-center justify-between gap-2"><span class="text-xs text-slate-200 truncate">${escapeHtml(item.name)}</span><a href="${url}" download="${escapeHtml(item.name)}" target="_blank" class="text-xs font-bold text-indigo-400">Open</a></div>`
        : `<video src="${url}" controls playsinline class="w-full aspect-[4/3] bg-black object-contain"></video>
           <div class="p-3 flex items-center justify-between gap-2"><span class="text-xs text-slate-200 truncate">${escapeHtml(item.name)}</span><a href="${url}" download="${escapeHtml(item.name)}" target="_blank" class="text-xs font-bold text-indigo-400">Open</a></div>`;
      grid.appendChild(card);
    });
    switchView('viewer');
  }

  /* ---------------- Legal / Info Modals (so NO dead footer links) ---------------- */
  const INFO_PAGES = {
    faq: {
      title: 'Frequently Asked Questions',
      body: `<p><strong>Are these pranks safe?</strong><br/>Yes! Every gag on PrankSite runs harmlessly inside your browser — nothing is installed, changed, or damaged.</p>
             <p class="mt-3"><strong>How do I exit a fullscreen prank?</strong><br/>Press <kbd class="px-1.5 py-0.5 bg-amber-100 rounded font-mono text-xs">ESC</kbd> on a keyboard or tap the subtle "Exit" button in the top-right corner.</p>
             <p class="mt-3"><strong>Why does the airhorn use my speakers?</strong><br/>We synthesize all soundboard effects live in your browser so they load instantly with zero downloads!</p>`,
    },
    privacy: {
      title: 'Privacy Policy',
      body: `<p>PrankSite does not sell personal data, track browsing history, or run third-party ad networks on prank pages.</p>
             <p class="mt-3">All memes and breaking-news images you generate are rendered locally in your browser via Canvas and never leave your device unless you choose to share them.</p>`,
    },
    terms: {
      title: 'Terms of Use',
      body: `<p>PrankSite is created purely for harmless entertainment and comedy among friends and family.</p>
             <p class="mt-3">Please use pranks responsibly — don't harass others, disrupt emergencies, or impersonate real authorities or news organizations.</p>`,
    },
  };

  /* ---------------- Secret Portal Login Handler ---------------- */
  async function handlePortalSubmit(e) {
    e.preventDefault();
    const input = document.getElementById('portal-code-input');
    const errEl = document.getElementById('portal-error-msg');
    const btn = document.getElementById('portal-submit-btn');
    const raw = input.value.trim();
    const upper = raw.toUpperCase().replace(/\s+/g, '');
    if (!raw) return;

    btn.disabled = true;
    btn.textContent = 'Unlocking...';
    errEl.classList.add('hidden');

    try {
      // 1. Check Admin Passcode convenience
      const adminPin = await window.StorageService.getAdminPin();
      if (upper === String(adminPin).toUpperCase().replace(/\s+/g, '')) {
        input.value = '';
        await window.AdminApp.open('pranks');
        return;
      }

      // 2. Check E2EE Chat Profile (Secret Key -> standalone authHash lookup)
      if (raw.replace(/\s+/g, '').length >= 6) {
        const matched = await window.ChatApp.loginWithSecretCode(raw);
        if (matched) {
          input.value = '';
          await window.ChatApp.enterChatView();
          return;
        }
      }

      // 3. Fallback: Legacy v1 Media Vault code (backward compatible!)
      if (window.StorageService.isCloudEnabled()) {
        const vault = await window.StorageService.getVault(upper);
        if (vault) {
          input.value = '';
          openLegacyViewer(vault, false);
          return;
        }
      } else {
        const localVault = await window.LocalDB.get('vaults', upper);
        if (localVault) {
          input.value = '';
          openLegacyViewer(localVault, false);
          return;
        }
      }

      errEl.textContent = 'No account or vault matched that key. If you previously signed up with Email/Mobile, log in once via Email or Mobile to auto-enable Key login.';
      errEl.classList.remove('hidden');
    } catch (err) {
      errEl.textContent = err.message || 'Unable to unlock. Check your connection.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Unlock & Continue';
    }
  }

  /* ---------------- Bootstrap ---------------- */
  window.AppUtils = { escapeHtml, showToast, showConfirm, copyText, switchView, openLegacyViewer };

  window.addEventListener('DOMContentLoaded', async () => {
    // Wire public prank site + soundboard + jokes
    window.PrankEngine.renderPrankSite(window.StorageService.DEFAULT_PRANK_CONFIG, escapeHtml);
    window.PrankEngine.renderSoundboard(escapeHtml);
    window.PrankEngine.renderJokes(escapeHtml);
    window.PrankEngine.bindEvents();
    window.WAExtras.bindEvents();
    window.ChatApp.bindEvents();
    window.AdminApp.bindEvents();

    // Portal login tabs (Secret Code / Email / Mobile)
    document.querySelectorAll('.portal-auth-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        document.querySelectorAll('.portal-auth-tab').forEach((x) => {
          x.className = x.dataset.mode === mode
            ? 'portal-auth-tab flex-1 py-2 rounded-xl text-xs font-bold bg-[#008069] text-white shadow-sm transition'
            : 'portal-auth-tab flex-1 py-2 rounded-xl text-xs font-bold text-[#667781] hover:text-[#111b21] transition';
        });
        ['code', 'email', 'phone'].forEach((m) => {
          document.getElementById(`portal-pane-${m}`)?.classList.toggle('hidden', m !== mode);
        });
        document.getElementById('portal-error-msg')?.classList.add('hidden');
      });
    });

    document.getElementById('portal-email-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('portal-error-msg');
      err.classList.add('hidden');
      try {
        await window.ChatApp.loginWithEmail(
          document.getElementById('portal-email-input').value,
          document.getElementById('portal-email-pass').value
        );
        e.target.reset();
        await window.ChatApp.enterChatView();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    });

    document.getElementById('portal-phone-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('portal-error-msg');
      err.classList.add('hidden');
      try {
        await window.ChatApp.loginWithPhone(
          document.getElementById('portal-phone-cc').value,
          document.getElementById('portal-phone-input').value,
          document.getElementById('portal-phone-pass').value
        );
        e.target.reset();
        await window.ChatApp.enterChatView();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    });

    document.getElementById('portal-reset-cache-btn')?.addEventListener('click', async () => {
      await window.StorageService.clearLocalAuthCache();
      showToast('Local browser login cache cleared! You can sign in or create a fresh cloud account now.', 'success');
    });

    // Load live prank config from Supabase if available
    window.StorageService.getPrankConfig()
      .then((cfg) => window.PrankEngine.renderPrankSite(cfg, escapeHtml))
      .catch(() => {});

    // Public header nav smooth scrolling
    document.querySelectorAll('[data-scroll-to]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    document.getElementById('hero-random-prank-btn')?.addEventListener('click', () => window.PrankEngine.launchRandom());
    document.getElementById('nav-try-prank-btn')?.addEventListener('click', () => window.PrankEngine.launchRandom());

    // Footer info modals (FAQ, Privacy, Terms)
    document.querySelectorAll('[data-info-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const page = INFO_PAGES[btn.dataset.infoPage];
        if (!page) return;
        document.getElementById('info-modal-title').textContent = page.title;
        document.getElementById('info-modal-body').innerHTML = page.body;
        document.getElementById('info-modal').classList.remove('hidden');
      });
    });

    // Secret Footer Triggers ("About Us" = Code Portal, "Contact Us" = Admin Prompt)
    document.getElementById('secret-about-trigger')?.addEventListener('click', () => {
      document.getElementById('portal-code-input').value = '';
      document.getElementById('portal-error-msg').classList.add('hidden');
      switchView('portal');
      setTimeout(() => document.getElementById('portal-code-input').focus(), 80);
    });
    document.getElementById('secret-contact-admin-trigger')?.addEventListener('click', () => {
      document.getElementById('admin-prompt-input').value = '';
      document.getElementById('admin-prompt-error').classList.add('hidden');
      document.getElementById('admin-prompt-modal').classList.remove('hidden');
      setTimeout(() => document.getElementById('admin-prompt-input').focus(), 80);
    });

    // Backup admin trigger: 5 quick taps on lock icon
    document.getElementById('secret-lock-badge')?.addEventListener('click', () => {
      appState.lockTapCount++;
      clearTimeout(appState.lockTapTimer);
      if (appState.lockTapCount >= 5) {
        appState.lockTapCount = 0;
        document.getElementById('admin-prompt-modal').classList.remove('hidden');
        setTimeout(() => document.getElementById('admin-prompt-input').focus(), 80);
      } else {
        appState.lockTapTimer = setTimeout(() => { appState.lockTapCount = 0; }, 1500);
      }
    });

    // Portal events
    document.getElementById('portal-back-btn')?.addEventListener('click', () => switchView('prank'));
    document.getElementById('portal-code-form')?.addEventListener('submit', handlePortalSubmit);
    document.getElementById('portal-code-input')?.addEventListener('input', (e) => {
      document.getElementById('portal-clear-btn').classList.toggle('hidden', !e.target.value);
      document.getElementById('portal-error-msg').classList.add('hidden');
    });
    document.getElementById('portal-clear-btn')?.addEventListener('click', () => {
      const inp = document.getElementById('portal-code-input');
      inp.value = '';
      document.getElementById('portal-clear-btn').classList.add('hidden');
      inp.focus();
    });

    // Admin login modal
    document.getElementById('admin-prompt-cancel')?.addEventListener('click', () => {
      document.getElementById('admin-prompt-modal').classList.add('hidden');
    });
    document.getElementById('admin-prompt-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = document.getElementById('admin-prompt-input');
      const err = document.getElementById('admin-prompt-error');
      const pin = await window.StorageService.getAdminPin();
      if (inp.value.trim().toUpperCase().replace(/\s+/g, '') === String(pin).toUpperCase().replace(/\s+/g, '')) {
        document.getElementById('admin-prompt-modal').classList.add('hidden');
        await window.AdminApp.open('pranks');
      } else {
        err.textContent = 'Incorrect admin passcode.';
        err.classList.remove('hidden');
        inp.value = '';
      }
    });

    // Legacy viewer buttons
    document.getElementById('viewer-back-portal-btn')?.addEventListener('click', () => switchView('portal'));
    document.getElementById('viewer-admin-return-btn')?.addEventListener('click', () => window.AdminApp.open('vaults'));
    document.getElementById('viewer-panic-exit-btn')?.addEventListener('click', () => switchView('prank'));

    // Global ESC key: close prank overlay / reel theater / modal
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (window.PrankEngine.isAnyOverlayOpen()) {
        window.PrankEngine.closeAllOverlays();
        return;
      }
      if (!document.getElementById('reel-theater-modal').classList.contains('hidden')) {
        window.ChatApp.closeReelTheater();
        return;
      }
      ['admin-prompt-modal', 'info-modal', 'new-chat-modal', 'create-profile-modal',
       'recovery-code-modal', 'safety-number-modal', 'chat-lightbox-modal'].forEach((id) => {
        document.getElementById(id)?.classList.add('hidden');
      });
    });

    // Warm up IndexedDB silently
    window.LocalDB.open().catch(() => {});

    // Register Android PWA Service Worker + handle Install prompt
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    let deferredInstallPrompt = null;
    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      deferredInstallPrompt = ev;
      const btn = document.getElementById('pwa-install-btn');
      if (btn) btn.textContent = 'Install App Now';
    });
    document.getElementById('pwa-install-btn')?.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === 'accepted') showToast('Installing PrankSite app!', 'success');
        deferredInstallPrompt = null;
      } else {
        showToast('On Android Chrome, tap ⋮ menu → "Install app" or "Add to Home screen"!', 'info');
      }
    });
  });
})(window);
