/* ============================================================
 * PrankSite v4 — WhatsApp Extras Module
 *   • 24h Status / Stories (text gradients + photo statuses)
 *   • Broadcast Lists (1-to-many E2EE DM fan-out)
 *   • All-Chats Vertical Reels Feed (Instagram-style swipe/snap!)
 *   • Watch Together Mode (synced Reel + live floating emojis)
 *   • Free Peer-to-Peer WebRTC Voice / Video Calls + Call Logs
 *   • Full Customization & Privacy Studio (Dark/Light, Accents,
 *     Wallpapers, Custom Photo, Font Scale, Bubbles, App Lock PIN)
 * ============================================================ */
(function (window) {
  'use strict';

  const DEFAULT_PREFS = {
    prefsVersion: 2,
    theme: 'light', // Crisp WhatsApp Light default!
    accent: 'wa-green',
    wallpaper: 'doodle',
    customWallpaper: '',
    fontSize: 'md',
    bubbleStyle: 'tails',
    enterToSend: true,
    lockPin: '',
    notifSound: true,
    notifPreview: true,
  };

  const SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  const STATUS_GRADIENTS = [
    'linear-gradient(135deg,#00a884,#0284c7)',
    'linear-gradient(135deg,#ec4899,#f97316)',
    'linear-gradient(135deg,#7c3aed,#2563eb)',
    'linear-gradient(135deg,#0f172a,#334155)',
    'linear-gradient(135deg,#e11d48,#9333ea)',
    'linear-gradient(135deg,#10b981,#eab308)',
  ];

  let prefs = { ...DEFAULT_PREFS };
  let statusViewerTimer = null;
  let statusListCache = [];
  let activeStatusIdx = 0;

  // WebRTC call state
  let pc = null;
  let localStream = null;
  let activeCall = null;
  let callTimer = null;
  let ringInterval = null;
  let ringAudioCtx = null;

  function esc(s) { return window.AppUtils.escapeHtml(s); }

  /* ---------------- NOTIFICATIONS & SOUND CHIME ENGINE ---------------- */
  function playMessageChime() {
    if (!prefs.notifSound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ringAudioCtx) ringAudioCtx = new AC();
      if (ringAudioCtx.state === 'suspended') ringAudioCtx.resume().catch(() => {});
      const t = ringAudioCtx.currentTime;
      [[659.25, 0], [880, 0.08]].forEach(([freq, off]) => {
        const osc = ringAudioCtx.createOscillator();
        const g = ringAudioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + off);
        g.gain.setValueAtTime(0.001, t + off);
        g.gain.linearRampToValueAtTime(0.11, t + off + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.22);
        osc.connect(g);
        g.connect(ringAudioCtx.destination);
        osc.start(t + off);
        osc.stop(t + off + 0.24);
      });
    } catch { /* ignore */ }
  }

  function updateNotifStatusUI() {
    const btn = document.getElementById('set-notif-perm-btn');
    if (!btn) return;
    if (!('Notification' in window)) {
      btn.textContent = 'Unsupported';
      btn.disabled = true;
      return;
    }
    if (Notification.permission === 'granted') {
      btn.textContent = '✓ Enabled';
      btn.className = 'px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold';
    } else if (Notification.permission === 'denied') {
      btn.textContent = 'Blocked in browser';
      btn.className = 'px-3 py-1.5 rounded-lg bg-rose-100 text-rose-700 text-[11px] font-bold';
    } else {
      btn.textContent = 'Enable';
      btn.className = 'px-3 py-1.5 rounded-lg wa-accent-bg text-[11px] font-bold';
    }
  }

  async function requestNotifPermission() {
    if (!('Notification' in window)) {
      return window.AppUtils.showToast('Browser notifications are not supported here.', 'info');
    }
    try {
      const perm = await Notification.requestPermission();
      updateNotifStatusUI();
      if (perm === 'granted') {
        playMessageChime();
        new Notification('Notifications Enabled', { body: 'You will get alerts for new messages & calls.', icon: './favicon.svg' });
        window.AppUtils.showToast('Desktop notifications enabled!', 'success');
      } else {
        window.AppUtils.showToast('Notification permission was not granted.', 'info');
      }
    } catch {
      window.AppUtils.showToast('Could not request notification permission.', 'error');
    }
  }

  function notifyMessage({ senderName, preview, roomId }) {
    playMessageChime();
    const body = prefs.notifPreview ? (preview || 'New encrypted message') : 'New encrypted message';
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(senderName || 'New message', { body, icon: './favicon.svg', tag: roomId || 'chat' });
        n.onclick = () => {
          window.focus();
          if (roomId) window.ChatApp?.openRoom?.(roomId);
          n.close();
        };
      } catch { /* ignore */ }
    } else if (senderName) {
      window.AppUtils.showToast(`${senderName}: ${body.slice(0, 60)}`, 'info');
    }
  }

  function updateUnreadBadges(total) {
    const n = Math.max(0, Number(total) || 0);
    ['rail-unread-badge', 'mob-unread-badge'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = n > 99 ? '99+' : String(n);
      el.classList.toggle('hidden', n === 0);
      if (n > 0) {
        el.classList.remove('unread-badge-pop');
        void el.offsetWidth;
        el.classList.add('unread-badge-pop');
      }
    });
    if (document.getElementById('view-chat') && !document.getElementById('view-chat').classList.contains('hidden')) {
      document.title = n > 0 ? `(${n}) Private Notes` : 'Private Notes';
    }
  }

  /* ---------------- THEME & CUSTOMIZATION ENGINE ---------------- */
  function loadLocalPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem('ps_v4_prefs') || '{}');
      // Upgrade older dark default to Light mode once
      if (!saved.prefsVersion || saved.prefsVersion < 2) {
        prefs = { ...DEFAULT_PREFS, ...saved, theme: 'light', prefsVersion: 2 };
      } else {
        prefs = { ...DEFAULT_PREFS, ...saved };
      }
    } catch { prefs = { ...DEFAULT_PREFS }; }
    return prefs;
  }

  function applyPrefs(newPrefs) {
    if (newPrefs) prefs = { ...DEFAULT_PREFS, ...prefs, ...newPrefs, prefsVersion: 2 };
    try { localStorage.setItem('ps_v4_prefs', JSON.stringify(prefs)); } catch { /* ignore */ }
    const shell = document.getElementById('view-chat');
    if (!shell) return;

    let resolvedTheme = prefs.theme;
    if (resolvedTheme === 'auto') {
      resolvedTheme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    shell.setAttribute('data-theme', resolvedTheme);
    shell.setAttribute('data-accent', prefs.accent || 'wa-green');
    shell.setAttribute('data-font', prefs.fontSize || 'md');
    shell.setAttribute('data-bubble', prefs.bubbleStyle || 'tails');

    document.querySelectorAll('.wa-wallpaper').forEach((el) => {
      el.setAttribute('data-wallpaper', prefs.wallpaper || 'doodle');
      if (prefs.wallpaper === 'custom' && prefs.customWallpaper) {
        el.style.backgroundImage = `url("${prefs.customWallpaper}")`;
      } else {
        el.style.backgroundImage = '';
      }
    });

    const themeToggle = document.getElementById('wa-quick-theme-btn');
    if (themeToggle) {
      themeToggle.innerHTML = resolvedTheme === 'dark' ? SUN_SVG : MOON_SVG;
      themeToggle.title = resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    }
  }

  function getPrefs() { return prefs; }

  function toggleThemeQuick() {
    const next = prefs.theme === 'dark' ? 'light' : 'dark';
    applyPrefs({ theme: next });
    window.ChatApp?.saveThemePrefs?.(prefs);
    const sel = document.getElementById('set-theme-select');
    if (sel) sel.value = next;
  }

  /* ---------------- 24H STATUS / STORIES ---------------- */
  async function loadStatuses(myUserId) {
    const list = await window.StorageService.getStatuses();
    statusListCache = list;
    const container = document.getElementById('status-list-container');
    const myBox = document.getElementById('status-my-card');
    if (!container || !myBox) return;

    const myStatuses = list.filter((s) => s.user_id === myUserId);
    myBox.innerHTML = `
      <div class="relative w-12 h-12 rounded-full flex items-center justify-center text-xl ${myStatuses.length ? 'status-ring-unseen' : 'wa-accent-soft'}">
        <div class="w-full h-full rounded-full wa-panel flex items-center justify-center">${myStatuses.length ? '✨' : '➕'}</div>
      </div>
      <div class="flex-1 min-w-0">
        <p class="font-bold text-sm">My Status</p>
        <p class="text-xs wa-muted truncate">${myStatuses.length ? `${myStatuses.length} active update(s) • Tap to view` : 'Tap to add a text or photo status (24h)'}</p>
      </div>
      ${myStatuses.length ? `<button type="button" id="status-add-more-btn" class="px-2.5 py-1 rounded-lg wa-accent-bg text-[11px] font-bold">+ Add</button>` : ''}
    `;
    myBox.onclick = (e) => {
      if (e.target.id === 'status-add-more-btn' || !myStatuses.length) {
        document.getElementById('create-status-modal').classList.remove('hidden');
      } else {
        openStatusViewer(list.findIndex((s) => s.user_id === myUserId));
      }
    };

    const others = list.filter((s) => s.user_id !== myUserId);
    container.innerHTML = '';
    if (!others.length) {
      container.innerHTML = `<p class="text-xs wa-muted text-center py-6">No recent status updates from friends yet.</p>`;
      return;
    }

    for (const s of others) {
      const idx = list.findIndex((x) => x.id === s.id);
      const prof = await window.StorageService.getProfileById(s.user_id);
      const seen = (s.viewers || []).includes(myUserId);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'w-full px-3.5 py-2.5 flex items-center gap-3 text-left wa-hover rounded-xl transition';
      row.innerHTML = `
        <div class="w-12 h-12 rounded-full ${seen ? 'status-ring-seen' : 'status-ring-unseen'} shrink-0">
          <div class="w-full h-full rounded-full flex items-center justify-center text-lg" style="background:${esc(prof?.avatar_color || '#00a884')}">${esc(prof?.avatar_emoji || '🙂')}</div>
        </div>
        <div class="min-w-0 flex-1">
          <p class="font-semibold text-sm truncate">${esc(prof?.display_name || s.user_id)}</p>
          <p class="text-xs wa-muted">${new Date(s.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
        </div>
      `;
      row.onclick = () => openStatusViewer(idx);
      container.appendChild(row);
    }
  }

  async function openStatusViewer(idx) {
    if (idx < 0 || idx >= statusListCache.length) return;
    activeStatusIdx = idx;
    const s = statusListCache[idx];
    const myId = window.ChatApp?.getSession?.()?.userId;
    const prof = await window.StorageService.getProfileById(s.user_id);

    const modal = document.getElementById('status-viewer-modal');
    const stage = document.getElementById('status-viewer-stage');
    const prog = document.getElementById('status-progress-bar');
    document.getElementById('status-viewer-name').textContent = s.user_id === myId ? 'My Status' : (prof?.display_name || s.user_id);
    document.getElementById('status-viewer-time').textContent = new Date(s.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    document.getElementById('status-viewer-views').textContent = `👁 ${(s.viewers || []).length}`;
    document.getElementById('status-delete-btn').classList.toggle('hidden', s.user_id !== myId);

    if (s.status_type === 'image' && s.media_path) {
      stage.style.background = '#000';
      stage.innerHTML = `<img src="${esc(s.media_path)}" class="max-h-full max-w-full object-contain rounded-xl" />${s.text_content ? `<p class="absolute bottom-8 left-4 right-4 text-center text-white font-bold bg-black/60 px-4 py-2 rounded-xl">${esc(s.text_content)}</p>` : ''}`;
    } else {
      stage.style.background = s.bg_gradient || STATUS_GRADIENTS[0];
      stage.innerHTML = `<p class="text-white text-2xl sm:text-3xl font-black text-center px-6 leading-snug drop-shadow-lg">${esc(s.text_content)}</p>`;
    }

    prog.classList.remove('status-progress-fill');
    void prog.offsetWidth;
    prog.classList.add('status-progress-fill');
    modal.classList.remove('hidden');

    if (myId && s.user_id !== myId && !(s.viewers || []).includes(myId)) {
      const viewers = Array.from(new Set([...(s.viewers || []), myId]));
      s.viewers = viewers;
      window.StorageService.updateStatus(s.id, { viewers }).catch(() => {});
    }

    clearTimeout(statusViewerTimer);
    statusViewerTimer = setTimeout(() => {
      if (activeStatusIdx < statusListCache.length - 1) openStatusViewer(activeStatusIdx + 1);
      else closeStatusViewer();
    }, 6000);
  }

  function closeStatusViewer() {
    clearTimeout(statusViewerTimer);
    document.getElementById('status-viewer-modal')?.classList.add('hidden');
  }

  /* ---------------- BROADCAST LISTS ---------------- */
  async function loadBroadcasts(myUserId) {
    const list = await window.StorageService.getBroadcasts(myUserId);
    const el = document.getElementById('broadcast-list-container');
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="text-center py-8 px-4 text-xs wa-muted"><div class="text-3xl mb-2">📢</div><p class="font-semibold">No broadcast lists yet</p><p class="mt-1">Send one encrypted message to multiple friends at once — each receives it privately in their DM!</p></div>`;
      return;
    }
    el.innerHTML = '';
    list.forEach((b) => {
      const card = document.createElement('div');
      card.className = 'p-3.5 rounded-2xl wa-card border wa-border space-y-2';
      card.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-10 h-10 rounded-full wa-accent-soft flex items-center justify-center text-lg shrink-0">${esc(b.emoji || '📢')}</span>
            <div class="min-w-0">
              <p class="font-bold text-sm truncate">${esc(b.name)}</p>
              <p class="text-[11px] wa-muted">${(b.recipients || []).length} recipient(s)</p>
            </div>
          </div>
          <button type="button" class="bc-del-btn text-xs text-rose-400 hover:text-rose-300 font-bold">Del</button>
        </div>
        ${b.last_message_preview ? `<p class="text-xs wa-muted truncate">Last: ${esc(b.last_message_preview)}</p>` : ''}
        <div class="flex gap-2">
          <input type="text" class="bc-msg-input flex-1 px-3 py-2 rounded-xl wa-input border text-xs outline-none" placeholder="Write message or paste Reel link..." />
          <button type="button" class="bc-send-btn px-3.5 py-2 rounded-xl wa-accent-bg text-xs font-bold shrink-0">Send All</button>
        </div>
      `;
      card.querySelector('.bc-del-btn').onclick = async () => {
        await window.StorageService.deleteBroadcast(b.id);
        await loadBroadcasts(myUserId);
      };
      card.querySelector('.bc-send-btn').onclick = async () => {
        const inp = card.querySelector('.bc-msg-input');
        const txt = inp.value.trim();
        if (!txt) return;
        const btn = card.querySelector('.bc-send-btn');
        btn.disabled = true;
        btn.textContent = 'Sending...';
        try {
          const sent = await window.ChatApp.sendBroadcastMessage(b.recipients || [], txt);
          await window.StorageService.upsertBroadcast({ ...b, last_message_preview: txt.slice(0, 60), updated_at: Date.now() });
          inp.value = '';
          window.AppUtils.showToast(`Broadcast delivered E2E to ${sent} friend(s)!`, 'success');
          await loadBroadcasts(myUserId);
        } catch (err) {
          window.AppUtils.showToast(err.message || 'Broadcast failed.', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Send All';
        }
      };
      el.appendChild(card);
    });
  }

  /* ---------------- ALL-CHATS VERTICAL REELS FEED ---------------- */
  async function loadAllReelsFeed() {
    const container = document.getElementById('all-reels-feed-stage');
    if (!container) return;
    container.innerHTML = `<div class="h-full flex items-center justify-center text-sm wa-muted">Collecting shared Reels &amp; Shorts from all your chats...</div>`;
    const reels = await window.ChatApp.collectAllReelsAcrossRooms();
    if (!reels.length) {
      container.innerHTML = `
        <div class="h-full flex flex-col items-center justify-center p-8 text-center text-white">
          <div class="text-5xl mb-3">🎬</div>
          <h3 class="text-lg font-bold text-white">No Reels or Shorts Yet</h3>
          <p class="text-sm text-white/70 max-w-xs mt-1">Paste any Instagram Reel or YouTube Short link in a chat — it will automatically appear here in a vertical feed!</p>
        </div>
      `;
      return;
    }

    container.innerHTML = '';
    reels.forEach((item) => {
      const slide = document.createElement('div');
      slide.className = 'reels-snap-slide relative h-full w-full flex flex-col items-center justify-center bg-black p-3 sm:p-5';
      slide.innerHTML = `
        <div class="w-full max-w-[380px] h-[82%] sm:h-[85%] rounded-2xl overflow-hidden bg-black relative shadow-2xl border border-white/10">
          <iframe
            src="${esc(item.reel.embedUrl)}"
            loading="lazy"
            class="w-full h-full border-0"
            allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
            allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"
          ></iframe>
        </div>
        <div class="w-full max-w-[380px] mt-2.5 flex items-center justify-between gap-2 text-white text-xs">
          <div class="min-w-0">
            <p class="font-bold truncate">${esc(item.reel.label)} • ${esc(item.roomName)}</p>
            <p class="text-[11px] text-white/60 truncate">From ${esc(item.senderName)} • ${new Date(item.createdAt).toLocaleDateString()}</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" class="feed-watch-btn px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 font-bold" title="Watch Together">🍿 Sync</button>
            <button type="button" class="feed-jump-btn px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-bold">Chat</button>
          </div>
        </div>
      `;
      slide.querySelector('.feed-jump-btn').onclick = () => window.ChatApp.openRoom(item.roomId);
      slide.querySelector('.feed-watch-btn').onclick = () => openWatchTogether(item.reel, item.peerId || null);
      container.appendChild(slide);
    });
  }

  /* ---------------- WATCH TOGETHER MODE ---------------- */
  let watchPeerId = null;
  function openWatchTogether(reel, peerId = null) {
    watchPeerId = peerId;
    document.getElementById('watch-together-title').textContent = `🍿 Watch Together • ${reel.label}`;
    document.getElementById('watch-together-stage').innerHTML = `
      <iframe src="${esc(reel.autoplayUrl || reel.embedUrl)}" class="w-full h-full border-0 rounded-2xl bg-black" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
    `;
    document.getElementById('watch-together-modal').classList.remove('hidden');
    if (peerId) {
      const me = window.ChatApp.getSession();
      window.StorageService.sendUserSignal(peerId, 'watch_event', {
        type: 'invite',
        fromId: me.userId,
        fromName: me.displayName,
        reel,
      });
      window.AppUtils.showToast('Sent Watch Together invite!', 'success');
    }
  }

  function spawnFloatingEmoji(emoji) {
    const layer = document.getElementById('watch-emoji-layer');
    if (!layer) return;
    const span = document.createElement('span');
    span.className = 'watch-float-emoji';
    span.textContent = emoji;
    span.style.left = `${15 + Math.random() * 70}%`;
    layer.appendChild(span);
    setTimeout(() => span.remove(), 1850);
  }

  function sendWatchReaction(emoji) {
    spawnFloatingEmoji(emoji);
    if (watchPeerId) {
      window.StorageService.sendUserSignal(watchPeerId, 'watch_event', { type: 'react', emoji });
    }
  }

  function handleIncomingWatchEvent(payload) {
    if (!payload) return;
    if (payload.type === 'react') {
      spawnFloatingEmoji(payload.emoji || '🔥');
    } else if (payload.type === 'invite' && payload.reel) {
      window.AppUtils.showConfirm({
        title: `🍿 Watch Together Invite`,
        message: `${payload.fromName || 'Your friend'} wants to watch a ${payload.reel.label} together!`,
        confirmLabel: 'Join Now',
      }).then((ok) => {
        if (ok) openWatchTogether(payload.reel, payload.fromId);
      });
    }
  }

  /* ---------------- CALL HISTORY + PEER-TO-PEER WEBRTC CALLS ---------------- */
  async function loadCalls(myUserId) {
    const list = await window.StorageService.getCallsForUser(myUserId);
    const el = document.getElementById('calls-list-container');
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="text-center py-8 text-xs wa-muted"><div class="text-3xl mb-2">📞</div><p class="font-semibold">No recent calls</p><p class="mt-1">Open any 1-on-1 chat and tap 📞 or 📹 for free peer-to-peer WebRTC calls!</p></div>`;
      return;
    }
    el.innerHTML = '';
    for (const c of list) {
      const isOut = c.caller_id === myUserId;
      const peerId = isOut ? c.callee_id : c.caller_id;
      const prof = await window.StorageService.getProfileById(peerId);
      const row = document.createElement('div');
      row.className = 'px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl wa-hover';
      row.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0" style="background:${esc(prof?.avatar_color || '#00a884')}">${esc(prof?.avatar_emoji || '🙂')}</div>
          <div class="min-w-0">
            <p class="font-semibold text-sm truncate">${esc(prof?.display_name || peerId)}</p>
            <p class="text-[11px] ${c.status === 'missed' ? 'text-rose-400' : 'wa-muted'}">${isOut ? '↗ Outgoing' : '↙ Incoming'} ${c.call_type === 'video' ? 'video' : 'voice'} • ${new Date(c.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
          </div>
        </div>
        <button type="button" class="call-again-btn p-2 rounded-full wa-accent-soft text-sm">${c.call_type === 'video' ? '📹' : '📞'}</button>
      `;
      row.querySelector('.call-again-btn').onclick = () => startCall(peerId, prof?.display_name || peerId, c.call_type);
      el.appendChild(row);
    }
  }

  function startRingtone() {
    stopRingtone();
    ringInterval = setInterval(() => {
      try {
        if (!ringAudioCtx) ringAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const t = ringAudioCtx.currentTime;
        const o = ringAudioCtx.createOscillator();
        const g = ringAudioCtx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(440, t);
        o.frequency.setValueAtTime(520, t + 0.15);
        g.gain.setValueAtTime(0.08, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        o.connect(g); g.connect(ringAudioCtx.destination);
        o.start(t); o.stop(t + 0.5);
      } catch { /* ignore */ }
    }, 1500);
  }
  function stopRingtone() { clearInterval(ringInterval); ringInterval = null; }

  function createPeerConnection(peerId) {
    const conn = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    conn.onicecandidate = (e) => {
      if (e.candidate && activeCall) {
        const me = window.ChatApp.getSession();
        window.StorageService.sendUserSignal(peerId, 'call_signal', { type: 'ice', fromId: me.userId, candidate: e.candidate });
      }
    };
    conn.ontrack = (e) => {
      const rem = document.getElementById('call-remote-video');
      if (rem && e.streams[0]) rem.srcObject = e.streams[0];
    };
    return conn;
  }

  async function startCall(peerId, peerName, callType = 'voice') {
    const me = window.ChatApp.getSession();
    if (!me || !peerId) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      return window.AppUtils.showToast('Calling requires microphone/camera permission in a modern browser.', 'error');
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === 'video' });
      activeCall = { callId: `call_${Date.now()}`, peerId, peerName, callType, direction: 'out', startTs: Date.now() };
      showCallModal(peerName, 'Calling...', callType === 'video');
      const lv = document.getElementById('call-local-video');
      if (lv) lv.srcObject = localStream;

      pc = createPeerConnection(peerId);
      localStream.getTracks().forEach((tr) => pc.addTrack(tr, localStream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      startRingtone();
      await window.StorageService.sendUserSignal(peerId, 'call_signal', {
        type: 'offer', callId: activeCall.callId, fromId: me.userId, fromName: me.displayName, callType, sdp: offer,
      });
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Could not access microphone/camera.', 'error');
      endCall(true);
    }
  }

  async function handleIncomingCallSignal(payload) {
    if (!payload) return;
    if (payload.type === 'offer') {
      activeCall = { callId: payload.callId, peerId: payload.fromId, peerName: payload.fromName, callType: payload.callType, direction: 'in', offerSdp: payload.sdp, startTs: Date.now() };
      startRingtone();
      document.getElementById('incoming-call-name').textContent = payload.fromName || payload.fromId;
      document.getElementById('incoming-call-type').textContent = payload.callType === 'video' ? 'Incoming Video Call' : 'Incoming Voice Call';
      document.getElementById('incoming-call-modal').classList.remove('hidden');
    } else if (payload.type === 'answer' && pc) {
      stopRingtone();
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      startCallClock();
    } else if (payload.type === 'ice' && pc && payload.candidate) {
      try { await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch { /* ignore */ }
    } else if (payload.type === 'hangup') {
      endCall(false);
    }
  }

  async function acceptIncomingCall() {
    if (!activeCall?.offerSdp) return;
    stopRingtone();
    document.getElementById('incoming-call-modal').classList.add('hidden');
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: activeCall.callType === 'video' });
      showCallModal(activeCall.peerName, 'Connected', activeCall.callType === 'video');
      document.getElementById('call-local-video').srcObject = localStream;
      pc = createPeerConnection(activeCall.peerId);
      localStream.getTracks().forEach((tr) => pc.addTrack(tr, localStream));
      await pc.setRemoteDescription(new RTCSessionDescription(activeCall.offerSdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      const me = window.ChatApp.getSession();
      await window.StorageService.sendUserSignal(activeCall.peerId, 'call_signal', { type: 'answer', fromId: me.userId, sdp: answer });
      startCallClock();
    } catch {
      endCall(true);
    }
  }

  function showCallModal(name, status, isVideo) {
    document.getElementById('call-peer-name').textContent = name;
    document.getElementById('call-status-text').textContent = status;
    document.getElementById('call-local-video').classList.toggle('hidden', !isVideo);
    document.getElementById('call-remote-video').classList.toggle('hidden', !isVideo);
    document.getElementById('active-call-modal').classList.remove('hidden');
  }

  function startCallClock() {
    clearInterval(callTimer);
    let sec = 0;
    callTimer = setInterval(() => {
      sec++;
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      document.getElementById('call-status-text').textContent = `${m}:${s}`;
    }, 1000);
  }

  async function endCall(notifyPeer = true) {
    stopRingtone();
    clearInterval(callTimer);
    document.getElementById('incoming-call-modal')?.classList.add('hidden');
    document.getElementById('active-call-modal')?.classList.add('hidden');
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
    if (pc) { pc.close(); pc = null; }
    if (activeCall) {
      const me = window.ChatApp.getSession();
      if (notifyPeer && me) {
        window.StorageService.sendUserSignal(activeCall.peerId, 'call_signal', { type: 'hangup', fromId: me.userId });
      }
      if (me) {
        window.StorageService.logCall({
          id: activeCall.callId || `call_${Date.now()}`,
          caller_id: activeCall.direction === 'out' ? me.userId : activeCall.peerId,
          callee_id: activeCall.direction === 'out' ? activeCall.peerId : me.userId,
          call_type: activeCall.callType || 'voice',
          status: 'completed',
          duration_secs: Math.floor((Date.now() - (activeCall.startTs || Date.now())) / 1000),
          created_at: Date.now(),
        }).catch(() => {});
      }
      activeCall = null;
    }
  }

  /* ---------------- BIND EXTRAS EVENTS ---------------- */
  function bindEvents() {
    loadLocalPrefs();
    applyPrefs(prefs);

    document.getElementById('wa-quick-theme-btn')?.addEventListener('click', toggleThemeQuick);

    // Settings controls
    const bindPref = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = prefs[key] || DEFAULT_PREFS[key];
      el.addEventListener('change', () => {
        applyPrefs({ [key]: el.value });
        window.ChatApp?.saveThemePrefs?.(prefs);
      });
    };
    bindPref('set-theme-select', 'theme');
    bindPref('set-accent-select', 'accent');
    bindPref('set-wallpaper-select', 'wallpaper');
    bindPref('set-font-select', 'fontSize');
    bindPref('set-bubble-select', 'bubbleStyle');

    document.getElementById('set-custom-wp-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const comp = await window.E2EE.compressImage(file, 1400, 0.78);
      const fr = new FileReader();
      fr.onload = () => {
        applyPrefs({ wallpaper: 'custom', customWallpaper: fr.result });
        window.AppUtils.showToast('Custom chat wallpaper applied!', 'success');
      };
      fr.readAsDataURL(comp.blob);
      e.target.value = '';
    });

    document.getElementById('set-enter-send-toggle')?.addEventListener('change', (e) => {
      applyPrefs({ enterToSend: e.target.checked });
    });

    document.getElementById('set-lock-pin-save')?.addEventListener('click', () => {
      const val = document.getElementById('set-lock-pin-input').value.trim();
      if (val && !/^\d{4,6}$/.test(val)) return window.AppUtils.showToast('PIN must be 4 to 6 digits (or leave blank to turn off).', 'error');
      applyPrefs({ lockPin: val });
      window.AppUtils.showToast(val ? 'Chat Lock PIN enabled!' : 'Chat Lock PIN removed.', 'success');
    });

    // Status creation
    const gradPicker = document.getElementById('status-gradient-picker');
    let chosenGrad = STATUS_GRADIENTS[0];
    if (gradPicker) {
      STATUS_GRADIENTS.forEach((g) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'w-8 h-8 rounded-full border-2 border-white/40 cursor-pointer';
        b.style.background = g;
        b.onclick = () => { chosenGrad = g; document.getElementById('status-text-preview').style.background = g; };
        gradPicker.appendChild(b);
      });
    }
    document.getElementById('status-text-input')?.addEventListener('input', (e) => {
      const p = document.getElementById('status-text-preview');
      if (p) p.textContent = e.target.value.trim() || 'Preview your status';
    });
    document.getElementById('create-status-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const me = window.ChatApp?.getSession?.();
      if (!me) return;
      const txt = document.getElementById('status-text-input').value.trim();
      const file = document.getElementById('status-photo-input').files?.[0];
      if (!txt && !file) return window.AppUtils.showToast('Write a status or pick a photo.', 'error');
      let mediaUrl = null;
      if (file) {
        const comp = await window.E2EE.compressImage(file, 1080, 0.8);
        mediaUrl = await window.StorageService.uploadPublicAsset(comp.blob, 'statuses', 'jpg');
      }
      const now = Date.now();
      await window.StorageService.createStatus({
        id: `st_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        user_id: me.userId,
        status_type: mediaUrl ? 'image' : 'text',
        text_content: txt,
        bg_gradient: chosenGrad,
        media_path: mediaUrl,
        media_mime: mediaUrl ? 'image/jpeg' : null,
        viewers: [],
        reactions: {},
        created_at: now,
        expires_at: now + 24 * 60 * 60 * 1000,
      });
      document.getElementById('create-status-form').reset();
      document.getElementById('create-status-modal').classList.add('hidden');
      window.AppUtils.showToast('Status posted (expires in 24h)!', 'success');
      await loadStatuses(me.userId);
    });

    document.getElementById('status-close-btn')?.addEventListener('click', closeStatusViewer);
    document.getElementById('status-delete-btn')?.addEventListener('click', async () => {
      const s = statusListCache[activeStatusIdx];
      if (!s) return;
      await window.StorageService.deleteStatus(s.id);
      closeStatusViewer();
      await loadStatuses(window.ChatApp.getSession().userId);
      window.AppUtils.showToast('Status deleted.', 'info');
    });

    // Broadcast creation
    document.getElementById('create-broadcast-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const me = window.ChatApp.getSession();
      const name = document.getElementById('bc-name-input').value.trim();
      const raw = document.getElementById('bc-recipients-input').value;
      const tokens = raw.split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
      const recipients = [];
      for (const t of tokens) {
        const p = await window.StorageService.findFriendByQuery(t);
        if (p && p.user_id !== me.userId) recipients.push(p.user_id);
      }
      if (!name || !recipients.length) return window.AppUtils.showToast('Enter a name and at least 1 valid friend ID / email / phone.', 'error');
      const now = Date.now();
      await window.StorageService.upsertBroadcast({
        id: `bc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        owner_id: me.userId,
        name,
        emoji: '📢',
        recipients: Array.from(new Set(recipients)),
        last_message_preview: '',
        created_at: now,
        updated_at: now,
      });
      document.getElementById('create-broadcast-form').reset();
      document.getElementById('create-broadcast-modal').classList.add('hidden');
      window.AppUtils.showToast('Broadcast list created!', 'success');
      await loadBroadcasts(me.userId);
    });

    // Watch Together reactions
    document.querySelectorAll('.watch-react-btn').forEach((b) => {
      b.addEventListener('click', () => sendWatchReaction(b.dataset.emoji));
    });
    document.getElementById('watch-together-close')?.addEventListener('click', () => {
      document.getElementById('watch-together-modal').classList.add('hidden');
      document.getElementById('watch-together-stage').innerHTML = '';
    });

    // Call buttons
    document.getElementById('incoming-call-accept')?.addEventListener('click', acceptIncomingCall);
    document.getElementById('incoming-call-decline')?.addEventListener('click', () => endCall(true));
    document.getElementById('active-call-hangup')?.addEventListener('click', () => endCall(true));
    document.getElementById('active-call-mute')?.addEventListener('click', (e) => {
      if (!localStream) return;
      const track = localStream.getAudioTracks()[0];
      if (track) { track.enabled = !track.enabled; e.currentTarget.textContent = track.enabled ? '🎙️ Mute' : '🔇 Unmute'; }
    });
    document.getElementById('active-call-cam')?.addEventListener('click', (e) => {
      if (!localStream) return;
      const track = localStream.getVideoTracks()[0];
      if (track) { track.enabled = !track.enabled; e.currentTarget.textContent = track.enabled ? '📹 Cam' : '🚫 Cam Off'; }
    });
    // Notification controls
    updateNotifStatusUI();
    document.getElementById('set-notif-perm-btn')?.addEventListener('click', requestNotifPermission);
    const sndTog = document.getElementById('set-notif-sound-toggle');
    if (sndTog) { sndTog.checked = prefs.notifSound !== false; sndTog.addEventListener('change', () => applyPrefs({ notifSound: sndTog.checked })); }
    const prvTog = document.getElementById('set-notif-preview-toggle');
    if (prvTog) { prvTog.checked = prefs.notifPreview !== false; prvTog.addEventListener('change', () => applyPrefs({ notifPreview: prvTog.checked })); }
    document.getElementById('set-notif-test-btn')?.addEventListener('click', () => {
      notifyMessage({ senderName: 'PrankChat Test', preview: 'Notifications & chime are working perfectly!' });
    });
  }

  window.WAExtras = {
    bindEvents,
    applyPrefs,
    getPrefs,
    toggleThemeQuick,
    loadStatuses,
    loadBroadcasts,
    loadAllReelsFeed,
    loadCalls,
    openWatchTogether,
    handleIncomingWatchEvent,
    startCall,
    handleIncomingCallSignal,
    endCall,
    playMessageChime,
    notifyMessage,
    updateUnreadBadges,
    updateNotifStatusUI,
  };
})(window);
