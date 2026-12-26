/* ============================================================
 * PrankSite v3 — Privacy-First Admin Console
 *   • Tab 1: Prank Site Manager (edit hero, announcement, prank cards live)
 *   • Tab 2: Users & Stats (non-content metadata ONLY — cannot read E2EE chats!)
 *   • Tab 3: Legacy Media Vaults (100% preserved v1 upload/edit/delete UI)
 *   • Tab 4: Settings, Cloud Diagnostics & One-Click SQL Setup
 * ============================================================ */
(function (window) {
  'use strict';

  const adminState = {
    unlocked: false,
    prankConfig: null,
    stagedItems: [],
    editingVaultOriginalCode: null,
    editingOriginalItems: [],
    editingItems: [],
    replacingItemId: null,
    urlBuckets: { staged: [], manage: [], edit: [] },
  };

  function esc(s) { return window.AppUtils.escapeHtml(s); }
  function normalizeCode(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }

  function revokeBucket(bucket) {
    (adminState.urlBuckets[bucket] || []).forEach((u) => URL.revokeObjectURL(u));
    adminState.urlBuckets[bucket] = [];
  }

  function mediaUrl(bucket, item) {
    if (item.blob) {
      const u = URL.createObjectURL(item.blob);
      adminState.urlBuckets[bucket].push(u);
      return u;
    }
    return item.publicUrl || '';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
  }

  function formatDate(ts) {
    if (!ts) return '—';
    try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch { return '—'; }
  }

  async function open(initialTab = 'pranks') {
    adminState.unlocked = true;
    window.AppUtils.switchView('admin');
    switchTab(initialTab);
    await Promise.all([loadPrankEditor(), loadUsersStats(), refreshVaults(), loadSettings()]);
  }

  function switchTab(tab) {
    ['pranks', 'users', 'vaults', 'settings'].forEach((t) => {
      document.getElementById(`admin-tab-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.admin-tab-btn').forEach((b) => {
      const active = b.dataset.adminTab === tab;
      b.className = active
        ? 'admin-tab-btn px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition bg-indigo-600 text-white'
        : 'admin-tab-btn px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition bg-slate-900 text-slate-400 hover:text-white';
    });
  }

  /* ---------------- TAB 1: Prank Site Manager ---------------- */
  async function loadPrankEditor() {
    const cfg = await window.StorageService.getPrankConfig();
    adminState.prankConfig = JSON.parse(JSON.stringify(cfg));
    document.getElementById('adm-hero-badge').value = cfg.badge || '';
    document.getElementById('adm-hero-title').value = cfg.title || '';
    document.getElementById('adm-hero-subtitle').value = cfg.subtitle || '';
    document.getElementById('adm-announcement').value = cfg.announcement || '';
    renderPrankEditorList();
  }

  function renderPrankEditorList() {
    const listEl = document.getElementById('adm-pranks-list');
    if (!listEl || !adminState.prankConfig) return;
    listEl.innerHTML = '';
    (adminState.prankConfig.pranks || []).forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'p-4 rounded-2xl bg-slate-950 border border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center';
      row.innerHTML = `
        <div class="sm:col-span-1 flex items-center gap-2">
          <input type="checkbox" class="adm-prank-enabled w-4 h-4 accent-indigo-500" data-idx="${idx}" ${p.enabled !== false ? 'checked' : ''} title="Show on public site" />
          <input type="text" class="adm-prank-emoji w-11 px-1.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-center text-lg" data-idx="${idx}" value="${esc(p.emoji || '😄')}" />
        </div>
        <div class="sm:col-span-3">
          <input type="text" class="adm-prank-title w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white font-semibold" data-idx="${idx}" value="${esc(p.title)}" placeholder="Title" />
        </div>
        <div class="sm:col-span-5">
          <input type="text" class="adm-prank-desc w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-300" data-idx="${idx}" value="${esc(p.desc)}" placeholder="Description" />
        </div>
        <div class="sm:col-span-3 flex items-center gap-2">
          <input type="text" class="adm-prank-btn w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200" data-idx="${idx}" value="${esc(p.btnText || 'Activate Prank')}" placeholder="Button text" />
        </div>
      `;
      listEl.appendChild(row);
    });
  }

  async function savePrankConfigFromUI() {
    if (!adminState.prankConfig) return;
    const cfg = {
      ...adminState.prankConfig,
      badge: document.getElementById('adm-hero-badge').value.trim(),
      title: document.getElementById('adm-hero-title').value.trim() || 'PRANK WEBSITE',
      subtitle: document.getElementById('adm-hero-subtitle').value.trim(),
      announcement: document.getElementById('adm-announcement').value.trim(),
      pranks: adminState.prankConfig.pranks.map((p, idx) => ({
        ...p,
        enabled: document.querySelector(`.adm-prank-enabled[data-idx="${idx}"]`)?.checked ?? true,
        emoji: document.querySelector(`.adm-prank-emoji[data-idx="${idx}"]`)?.value.trim() || p.emoji,
        title: document.querySelector(`.adm-prank-title[data-idx="${idx}"]`)?.value.trim() || p.title,
        desc: document.querySelector(`.adm-prank-desc[data-idx="${idx}"]`)?.value.trim() || p.desc,
        btnText: document.querySelector(`.adm-prank-btn[data-idx="${idx}"]`)?.value.trim() || p.btnText,
      })),
    };
    const btn = document.getElementById('adm-save-pranks-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      const synced = await window.StorageService.savePrankConfig(cfg);
      window.PrankEngine.renderPrankSite(cfg, esc);
      window.AppUtils.showToast(
        synced ? 'Live prank site updated for all visitors!' : 'Saved locally (run SQL setup for live multi-device sync).',
        'success'
      );
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Could not save config.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save & Publish Prank Site';
    }
  }

  /* ---------------- TAB 2: Chat Users & Stats (Metadata Only) ---------------- */
  async function loadUsersStats() {
    try {
      const stats = await window.StorageService.getChatStats();
      document.getElementById('stat-users').textContent = String(stats.users);
      document.getElementById('stat-rooms').textContent = String(stats.rooms);
      document.getElementById('stat-messages').textContent = String(stats.messages);
      const notice = document.getElementById('adm-v3-missing-notice');
      notice.classList.toggle('hidden', stats.cloudReady);

      const profiles = await window.StorageService.getAllProfilesMetadata();
      const tbody = document.getElementById('adm-users-tbody');
      tbody.innerHTML = '';
      if (!profiles.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-slate-400 text-sm">No encrypted chat profiles registered yet.</td></tr>`;
        return;
      }
      profiles.forEach((u) => {
        const tr = document.createElement('tr');
        tr.className = 'border-t border-slate-800/80 hover:bg-slate-800/30';
        tr.innerHTML = `
          <td class="py-3 px-3">
            <div class="flex items-center gap-2.5">
              <span class="w-8 h-8 rounded-full flex items-center justify-center text-sm" style="background:${esc(u.avatar_color || '#00a884')}">${esc(u.avatar_emoji || '😎')}</span>
              <span class="font-semibold text-white text-sm">${esc(u.display_name)}</span>
            </div>
          </td>
          <td class="py-3 px-3 font-mono text-xs text-emerald-300">${esc(u.user_id)}</td>
          <td class="py-3 px-3 text-xs text-slate-400">${formatDate(u.created_at)}</td>
          <td class="py-3 px-3 text-xs text-slate-400">${formatDate(u.last_seen)}</td>
          <td class="py-3 px-3 text-right">
            <div class="inline-flex items-center gap-2">
              <button type="button" class="toggle-suspend-btn px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                u.is_suspended
                  ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-600 hover:text-white'
                  : 'bg-amber-500/20 text-amber-300 hover:bg-amber-600 hover:text-white'
              }">${u.is_suspended ? 'Restore' : 'Suspend'}</button>
              <button type="button" class="del-user-btn px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-600 hover:text-white text-[11px] font-bold transition">Remove</button>
            </div>
          </td>
        `;
        tr.querySelector('.toggle-suspend-btn').onclick = async () => {
          await window.StorageService.setProfileSuspended(u.user_id, !u.is_suspended);
          window.AppUtils.showToast(`${u.user_id} ${!u.is_suspended ? 'suspended' : 'restored'}.`, 'info');
          await loadUsersStats();
        };
        tr.querySelector('.del-user-btn').onclick = async () => {
          const ok = await window.AppUtils.showConfirm({
            title: `Remove ${u.user_id}?`,
            message: 'Removes this user profile metadata from the directory. Encrypted messages remain unreadable.',
            confirmLabel: 'Remove',
          });
          if (!ok) return;
          await window.StorageService.deleteProfile(u.user_id);
          window.AppUtils.showToast(`Removed ${u.user_id}`, 'success');
          await loadUsersStats();
        };
        tbody.appendChild(tr);
      });
    } catch (err) {
      console.warn('Users stats warning:', err);
    }
  }

  /* ---------------- TAB 3: Legacy v1 Media Vaults ---------------- */
  async function refreshVaults() {
    try {
      revokeBucket('manage');
      const vaults = await window.StorageService.getAllVaults();
      document.getElementById('admin-vault-count').textContent = String(vaults.length);
      const listEl = document.getElementById('vaults-list');
      const emptyEl = document.getElementById('vaults-empty-state');
      emptyEl.classList.toggle('hidden', vaults.length > 0);
      listEl.innerHTML = '';

      vaults.forEach((vault) => {
        const items = vault.items || [];
        const imgs = items.filter((i) => i.mediaType === 'image').length;
        const vids = items.filter((i) => i.mediaType === 'video').length;
        const total = items.reduce((a, i) => a + (i.size || 0), 0);

        let thumb = `<div class="w-16 h-16 rounded-2xl bg-slate-800 flex items-center justify-center text-slate-400 text-xl shrink-0">🗂️</div>`;
        if (items.length) {
          const f = items[0];
          const url = mediaUrl('manage', f);
          thumb = f.mediaType === 'image'
            ? `<img src="${url}" alt="" class="w-16 h-16 rounded-2xl object-cover bg-slate-950 border border-slate-800 shrink-0" />`
            : `<div class="relative w-16 h-16 rounded-2xl overflow-hidden bg-black border border-slate-800 shrink-0"><video src="${url}" muted playsinline preload="metadata" class="w-full h-full object-cover opacity-80"></video></div>`;
        }

        const card = document.createElement('div');
        card.className = 'bg-slate-900/80 border border-slate-800 rounded-3xl p-4 flex flex-col justify-between gap-3';
        card.innerHTML = `
          <div class="flex items-start gap-3">
            ${thumb}
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-mono text-xs font-bold">${esc(vault.code)}</span>
                <span class="text-[11px] text-slate-500">${formatDate(vault.updatedAt || vault.createdAt)}</span>
              </div>
              <h3 class="text-sm font-bold text-white truncate mt-1">${esc(vault.title)}</h3>
              <p class="text-[11px] text-slate-400 mt-0.5">${imgs} Image(s) • ${vids} Video(s) • ${formatBytes(total)}</p>
            </div>
          </div>
          <div class="grid grid-cols-4 gap-1.5 pt-2.5 border-t border-slate-800/80">
            <button type="button" class="copy-v py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold">Copy</button>
            <button type="button" class="prev-v py-2 rounded-xl bg-slate-800 hover:bg-indigo-600 text-slate-200 text-xs font-semibold">View</button>
            <button type="button" class="edit-v py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white text-xs font-semibold">Edit</button>
            <button type="button" class="del-v py-2 rounded-xl bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white text-xs font-semibold">Del</button>
          </div>
        `;
        card.querySelector('.copy-v').onclick = () => window.AppUtils.copyText(vault.code, `Copied code: ${vault.code}`);
        card.querySelector('.prev-v').onclick = () => window.AppUtils.openLegacyViewer(vault, true);
        card.querySelector('.edit-v').onclick = () => openEditVault(vault);
        card.querySelector('.del-v').onclick = async () => {
          const ok = await window.AppUtils.showConfirm({
            title: 'Delete Legacy Vault?',
            message: `Delete "${vault.code}" and its ${items.length} file(s)?`,
            confirmLabel: 'Delete',
          });
          if (!ok) return;
          await window.StorageService.deleteVault(vault.code, items, false);
          window.AppUtils.showToast(`Deleted ${vault.code}`, 'success');
          await refreshVaults();
        };
        listEl.appendChild(card);
      });
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Could not load vaults.', 'error');
    }
  }

  function filesToItems(fileList) {
    const out = [];
    Array.from(fileList || []).forEach((file) => {
      const isImg = file.type.startsWith('image/');
      const isVid = file.type.startsWith('video/');
      if (!isImg && !isVid) return;
      out.push({
        id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
        name: file.name || (isVid ? 'video.mp4' : 'image.jpg'),
        mediaType: isVid ? 'video' : 'image',
        mimeType: file.type,
        size: file.size || 0,
        blob: file.slice(0, file.size, file.type),
      });
    });
    return out;
  }

  function renderStaged() {
    revokeBucket('staged');
    const wrap = document.getElementById('staged-files-wrapper');
    const grid = document.getElementById('staged-files-grid');
    document.getElementById('staged-count').textContent = String(adminState.stagedItems.length);
    wrap.classList.toggle('hidden', !adminState.stagedItems.length);
    grid.innerHTML = '';
    adminState.stagedItems.forEach((item) => {
      const u = mediaUrl('staged', item);
      const d = document.createElement('div');
      d.className = 'relative bg-slate-950 border border-slate-800 rounded-xl overflow-hidden';
      d.innerHTML = `
        ${item.mediaType === 'image' ? `<img src="${u}" class="w-full h-24 object-cover" />` : `<video src="${u}" muted class="w-full h-24 object-cover"></video>`}
        <button type="button" class="rm-s absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/80 text-white text-xs">✕</button>
      `;
      d.querySelector('.rm-s').onclick = () => {
        adminState.stagedItems = adminState.stagedItems.filter((x) => x.id !== item.id);
        renderStaged();
      };
      grid.appendChild(d);
    });
  }

  function openEditVault(vault) {
    adminState.editingVaultOriginalCode = vault.code;
    adminState.editingOriginalItems = (vault.items || []).map((i) => ({ ...i }));
    adminState.editingItems = (vault.items || []).map((i) => ({ ...i }));
    document.getElementById('edit-code-input').value = vault.code;
    document.getElementById('edit-title-input').value = vault.title || '';
    renderEditGrid();
    document.getElementById('edit-vault-modal').classList.remove('hidden');
  }

  function renderEditGrid() {
    revokeBucket('edit');
    const grid = document.getElementById('edit-media-grid');
    document.getElementById('edit-media-count').textContent = String(adminState.editingItems.length);
    grid.innerHTML = '';
    adminState.editingItems.forEach((item) => {
      const u = mediaUrl('edit', item);
      const d = document.createElement('div');
      d.className = 'bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden flex flex-col';
      d.innerHTML = `
        ${item.mediaType === 'image' ? `<img src="${u}" class="w-full h-28 object-cover" />` : `<video src="${u}" muted class="w-full h-28 object-cover bg-black"></video>`}
        <div class="p-2.5 flex items-center justify-between gap-2">
          <span class="text-[11px] text-slate-300 truncate">${esc(item.name)}</span>
          <button type="button" class="rm-e text-xs text-rose-400 hover:text-rose-300 font-bold">Del</button>
        </div>
      `;
      d.querySelector('.rm-e').onclick = () => {
        adminState.editingItems = adminState.editingItems.filter((x) => x.id !== item.id);
        renderEditGrid();
      };
      grid.appendChild(d);
    });
  }

  /* ---------------- TAB 4: Settings & Diagnostics ---------------- */
  async function loadSettings() {
    try {
      const pin = await window.StorageService.getAdminPin();
      document.getElementById('current-admin-pin-display').value = pin;
      const diag = await window.StorageService.runDiagnostics();
      const badge = document.getElementById('storage-mode-badge');
      badge.textContent = diag.v3Ready ? 'v3 Cloud Live' : diag.cloudEnabled ? 'SQL Upgrade Pending' : 'Local Mode';
      badge.className = diag.v3Ready
        ? 'px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold'
        : 'px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold';
      renderDiag(diag);
    } catch (err) {
      console.warn(err);
    }
  }

  function renderDiag(diag) {
    const box = document.getElementById('diag-results-box');
    if (!box) return;
    const rows = Object.entries(diag.tables || {})
      .map(([name, info]) => `
        <div class="flex items-center justify-between py-1.5 border-b border-slate-800/70 text-xs">
          <span class="font-mono text-slate-300">${esc(name)}</span>
          <span class="${info.ok ? 'text-emerald-400' : 'text-amber-400'} font-semibold">${info.ok ? `✓ Live (${info.count})` : '⚠ Not created yet'}</span>
        </div>
      `)
      .join('');
    box.innerHTML = `
      <p class="text-xs mb-2 ${diag.v3Ready ? 'text-emerald-300' : 'text-amber-300'} font-semibold">${esc(diag.message)}</p>
      ${rows}
      <div class="flex items-center justify-between pt-1.5 text-xs">
        <span class="font-mono text-slate-300">storage: vault-media</span>
        <span class="${diag.bucketOk ? 'text-emerald-400' : 'text-rose-400'} font-semibold">${diag.bucketOk ? '✓ Ready' : '✗ Error'}</span>
      </div>
    `;
  }

  async function copySqlSetup() {
    try {
      const resp = await fetch('./supabase-v3-setup.sql');
      if (!resp.ok) throw new Error('Could not load SQL file.');
      const sql = await resp.text();
      window.AppUtils.copyText(sql, 'Copied supabase-v3-setup.sql! Paste it into Supabase SQL Editor → Run.');
    } catch {
      window.AppUtils.showToast('Open supabase-v3-setup.sql from your repo and paste into Supabase SQL Editor.', 'info');
    }
  }

  function bindEvents() {
    document.querySelectorAll('.admin-tab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        switchTab(b.dataset.adminTab);
        if (b.dataset.adminTab === 'users') loadUsersStats();
        if (b.dataset.adminTab === 'vaults') refreshVaults();
        if (b.dataset.adminTab === 'settings') loadSettings();
      });
    });

    document.getElementById('admin-goto-portal-btn')?.addEventListener('click', () => window.AppUtils.switchView('portal'));
    document.getElementById('admin-stealth-exit-btn')?.addEventListener('click', () => window.AppUtils.switchView('prank'));
    document.getElementById('adm-save-pranks-btn')?.addEventListener('click', savePrankConfigFromUI);
    document.getElementById('adm-refresh-users-btn')?.addEventListener('click', loadUsersStats);
    document.getElementById('adm-copy-sql-btn')?.addEventListener('click', copySqlSetup);
    document.getElementById('adm-copy-sql-banner-btn')?.addEventListener('click', copySqlSetup);
    document.getElementById('test-cloud-btn')?.addEventListener('click', async () => {
      const diag = await window.StorageService.runDiagnostics();
      renderDiag(diag);
      window.AppUtils.showToast(diag.v3Ready ? 'All Supabase v3 systems live!' : 'Run supabase-v3-setup.sql to enable v3 tables.', diag.v3Ready ? 'success' : 'info');
    });

    document.getElementById('admin-pin-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = document.getElementById('new-admin-pin-input');
      const np = normalizeCode(inp.value);
      if (np.length < 4) return window.AppUtils.showToast('Passcode must be at least 4 characters.', 'error');
      await window.StorageService.setAdminPin(np);
      inp.value = '';
      document.getElementById('current-admin-pin-display').value = np;
      window.AppUtils.showToast('Admin passcode updated!', 'success');
    });

    // Legacy vault creation
    document.getElementById('generate-code-btn')?.addEventListener('click', () => {
      document.getElementById('create-code-input').value = 'SEC-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    });
    document.getElementById('create-file-input')?.addEventListener('change', (e) => {
      adminState.stagedItems.push(...filesToItems(e.target.files));
      renderStaged();
      e.target.value = '';
    });
    document.getElementById('clear-staged-btn')?.addEventListener('click', () => {
      adminState.stagedItems = [];
      renderStaged();
    });
    document.getElementById('save-vault-btn')?.addEventListener('click', async () => {
      const code = normalizeCode(document.getElementById('create-code-input').value) || 'SEC-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const title = document.getElementById('create-title-input').value.trim() || `Vault (${code})`;
      if (!adminState.stagedItems.length) return window.AppUtils.showToast('Add at least one image or video.', 'error');
      const btn = document.getElementById('save-vault-btn');
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      try {
        await window.StorageService.saveVault({
          code,
          title,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          items: [...adminState.stagedItems],
        });
        adminState.stagedItems = [];
        document.getElementById('create-code-input').value = '';
        document.getElementById('create-title-input').value = '';
        renderStaged();
        window.AppUtils.showToast(`Created vault ${code}`, 'success');
        await refreshVaults();
      } catch (err) {
        window.AppUtils.showToast(err.message || 'Upload failed.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Legacy Vault';
      }
    });

    // Edit modal
    document.getElementById('edit-add-media-input')?.addEventListener('change', (e) => {
      adminState.editingItems.push(...filesToItems(e.target.files));
      renderEditGrid();
      e.target.value = '';
    });
    document.getElementById('edit-modal-save-btn')?.addEventListener('click', async () => {
      const newCode = normalizeCode(document.getElementById('edit-code-input').value);
      const newTitle = document.getElementById('edit-title-input').value.trim();
      const oldCode = adminState.editingVaultOriginalCode;
      if (!newCode || !adminState.editingItems.length) return window.AppUtils.showToast('Code and at least 1 media item required.', 'error');
      try {
        await window.StorageService.saveVault(
          { code: newCode, title: newTitle, createdAt: Date.now(), updatedAt: Date.now(), items: [...adminState.editingItems] },
          adminState.editingOriginalItems
        );
        if (newCode !== oldCode) await window.StorageService.deleteVault(oldCode, [], true);
        document.getElementById('edit-vault-modal').classList.add('hidden');
        window.AppUtils.showToast(`Updated ${newCode}`, 'success');
        await refreshVaults();
      } catch (err) {
        window.AppUtils.showToast(err.message || 'Save failed.', 'error');
      }
    });
  }

  window.AdminApp = { open, bindEvents };
})(window);
