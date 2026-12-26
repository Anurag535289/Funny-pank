/* ============================================================
 * PrankSite v3 — WhatsApp-Style End-to-End Encrypted Chat UI
 * Features:
 *   • Secret Code login -> loads full profile & encrypted history
 *   • Unique User ID (HP-XXXX-XXXX) to add friends safely
 *   • 1-on-1 ECDH P-256 + HKDF + AES-GCM-256 E2EE DMs
 *   • E2EE Group Chats (per-member wrapped AES-GCM group key)
 *   • Inline Instagram Reels & YouTube Shorts 9:16 player
 *   • Reels Feed Drawer + Theater Mode (watch inside the app!)
 *   • Encrypted Image / Video / Voice Note sharing
 *   • Reply, Emoji Reactions, Edit, Delete, Pin/Star, Search
 *   • Live typing indicators, online presence, read ticks
 *   • Safety Number verification, Auto-lock, Panic Exit
 * ============================================================ */
(function (window) {
  'use strict';

  const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
  const EMOJI_PICKER = [
    '😀','😁','😂','🤣','😃','😄','😅','😆','😉','😊','😍','🥰','😘','😎','🤩','🥳',
    '😏','😒','🙄','😬','😮','😱','😭','😢','😡','🤬','🤔','🤫','🤭','🫠','😴','🤧',
    '👍','👎','👏','🙌','🙏','🤝','💪','✌️','🤞','👌','🔥','💯','❤️','🧡','💛','💚',
    '💙','💜','🖤','💔','✨','🎉','🎊','🚀','🎬','📱','🎧','🍕','☕','🏆','⚡','👀',
  ];

  const chatState = {
    session: null, // { userId, displayName, avatarEmoji, avatarColor, bio, authHash, wrapKey, privateKey, publicKeyJwk, secretCode, starredIds, contacts }
    rooms: [],     // raw room rows
    roomMeta: {},  // roomId -> { name, emoji, color, peerId, peerProfile, aesKey, lastPreview, lastTs, unread, pinned }
    profilesCache: {}, // userId -> public profile
    activeRoomId: null,
    activeMessages: [], // decrypted message objects
    onlineIds: new Set(),
    replyToMsg: null,
    editingMsgId: null,
    searchQuery: '',
    sidebarSearch: '',
    mediaUrls: [],
    mediaRecorder: null,
    audioChunks: [],
    recordingTimer: null,
    recordingSecs: 0,
    typingTimeout: null,
    peerTypingTimers: {},
    pendingSecretToSave: null,
    reelsDrawerOpen: false,
    theaterReelList: [],
    theaterIndex: 0,
    lastActivity: Date.now(),
    autoLockTimer: null,
  };

  function esc(s) {
    return window.AppUtils.escapeHtml(s);
  }

  function formatTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return formatTime(ts);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function linkify(text) {
    const raw = String(text || '');
    const re = /(https?:\/\/[^\s<>"']+)/gi;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
      out += esc(raw.slice(last, m.index));
      const cleanUrl = m[0].replace(/[.,!?;:)\]]+$/, '');
      const trail = m[0].slice(cleanUrl.length);
      const safeHref = esc(cleanUrl);
      out += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="underline text-emerald-300 hover:text-emerald-200 break-all">${safeHref}</a>${esc(trail)}`;
      last = m.index + m[0].length;
    }
    out += esc(raw.slice(last));
    return out;
  }

  function revokeChatMedia() {
    chatState.mediaUrls.forEach((u) => URL.revokeObjectURL(u));
    chatState.mediaUrls = [];
  }

  function trackMediaUrl(blob) {
    const u = URL.createObjectURL(blob);
    chatState.mediaUrls.push(u);
    return u;
  }

  /* ---------------- Session Lifecycle & Security ---------------- */
  function clearSession() {
    window.StorageService.unsubscribeAll();
    revokeChatMedia();
    clearInterval(chatState.autoLockTimer);
    chatState.session = null;
    chatState.rooms = [];
    chatState.roomMeta = {};
    chatState.activeRoomId = null;
    chatState.activeMessages = [];
    chatState.replyToMsg = null;
    chatState.editingMsgId = null;
    chatState.pendingSecretToSave = null;
    stopRecording(true);
  }

  function resetAutoLock() {
    chatState.lastActivity = Date.now();
  }

  function startAutoLockWatcher() {
    clearInterval(chatState.autoLockTimer);
    chatState.autoLockTimer = setInterval(() => {
      if (!chatState.session) return;
      const mins = Number(document.getElementById('chat-autolock-select')?.value || 0);
      if (mins > 0 && Date.now() - chatState.lastActivity > mins * 60 * 1000) {
        clearSession();
        window.AppUtils.switchView('prank');
        window.AppUtils.showToast('Session auto-locked for privacy.', 'info');
      }
    }, 30000);
  }

  /* ---------------- Profile Creation & Login via Secret Code ---------------- */
  async function createNewProfile({ displayName, avatarEmoji, avatarColor, customSecret }) {
    if (!window.E2EE.isSupported()) {
      throw new Error('Your browser does not support Web Crypto encryption.');
    }
    const cleanName = String(displayName || '').trim().slice(0, 32);
    if (!cleanName) throw new Error('Please enter a display name.');

    const secretCode = customSecret && customSecret.trim()
      ? customSecret.trim()
      : window.E2EE.generateSecretCode();

    const { authHash, wrapKey } = await window.E2EE.deriveFromSecret(secretCode);

    // Ensure code isn't already taken
    const existing = await window.StorageService.getProfileByAuthHash(authHash);
    if (existing) {
      throw new Error('That secret code is already in use. Please generate a fresh one.');
    }

    const userId = window.E2EE.generateUserId();
    const keyPair = await window.E2EE.generateIdentityKeyPair();
    const now = Date.now();

    const privateBundle = {
      privateKeyJwk: keyPair.privateKeyJwk,
      contacts: [],
      starredIds: [],
      pinnedRooms: [],
      settings: { bio: 'Hey there! Using encrypted chat.' },
    };

    const encryptedBundle = await window.E2EE.encryptJson(wrapKey, privateBundle);

    const profileRow = {
      user_id: userId,
      auth_hash: authHash,
      display_name: cleanName,
      avatar_emoji: avatarEmoji || '😎',
      avatar_color: avatarColor || '#00a884',
      bio: 'Using encrypted chat',
      public_key_jwk: keyPair.publicKeyJwk,
      encrypted_bundle: encryptedBundle,
      is_suspended: false,
      created_at: now,
      last_seen: now,
    };

    await window.StorageService.createProfile(profileRow);

    chatState.session = {
      userId,
      displayName: cleanName,
      avatarEmoji: profileRow.avatar_emoji,
      avatarColor: profileRow.avatar_color,
      bio: profileRow.bio,
      authHash,
      wrapKey,
      privateKey: keyPair.privateKey,
      privateKeyJwk: keyPair.privateKeyJwk,
      publicKeyJwk: keyPair.publicKeyJwk,
      secretCode,
      contacts: [],
      starredIds: new Set(),
      pinnedRooms: new Set(),
    };
    chatState.profilesCache[userId] = profileRow;

    return { userId, secretCode };
  }

  /** Attempts to unlock an E2EE profile with pasted Secret Code. Returns true if matched. */
  async function loginWithSecretCode(secretCode) {
    const clean = String(secretCode || '').trim();
    if (clean.replace(/\s+/g, '').length < 8) return false;
    const { authHash, wrapKey } = await window.E2EE.deriveFromSecret(clean);
    const row = await window.StorageService.getProfileByAuthHash(authHash);
    if (!row) return false;
    if (row.is_suspended) {
      throw new Error('This Unique ID has been suspended by the site admin.');
    }

    const bundle = await window.E2EE.decryptJson(
      wrapKey,
      row.encrypted_bundle.ciphertext,
      row.encrypted_bundle.iv
    );
    const privateKey = await window.E2EE.importPrivateKey(bundle.privateKeyJwk);

    chatState.session = {
      userId: row.user_id,
      displayName: row.display_name,
      avatarEmoji: row.avatar_emoji || '😎',
      avatarColor: row.avatar_color || '#00a884',
      bio: bundle.settings?.bio || row.bio || '',
      authHash,
      wrapKey,
      privateKey,
      privateKeyJwk: bundle.privateKeyJwk,
      publicKeyJwk: row.public_key_jwk,
      secretCode: clean,
      contacts: Array.isArray(bundle.contacts) ? bundle.contacts : [],
      starredIds: new Set(Array.isArray(bundle.starredIds) ? bundle.starredIds : []),
      pinnedRooms: new Set(Array.isArray(bundle.pinnedRooms) ? bundle.pinnedRooms : []),
    };
    chatState.profilesCache[row.user_id] = row;

    window.StorageService.updateProfile(row.user_id, { last_seen: Date.now() }).catch(() => {});
    return true;
  }

  async function saveEncryptedBundle() {
    if (!chatState.session) return;
    const s = chatState.session;
    const bundle = {
      privateKeyJwk: s.privateKeyJwk,
      contacts: s.contacts,
      starredIds: Array.from(s.starredIds),
      pinnedRooms: Array.from(s.pinnedRooms),
      settings: { bio: s.bio },
    };
    const encryptedBundle = await window.E2EE.encryptJson(s.wrapKey, bundle);
    await window.StorageService.updateProfile(s.userId, {
      display_name: s.displayName,
      avatar_emoji: s.avatarEmoji,
      avatar_color: s.avatarColor,
      bio: s.bio,
      encrypted_bundle: encryptedBundle,
      last_seen: Date.now(),
    });
  }

  /* ---------------- Open Chat Shell & Sync ---------------- */
  async function enterChatView() {
    if (!chatState.session) return;
    const s = chatState.session;
    window.AppUtils.switchView('chat');

    // Update own avatar/header
    document.getElementById('chat-my-avatar').textContent = s.avatarEmoji;
    document.getElementById('chat-my-avatar').style.background = s.avatarColor;
    document.getElementById('chat-my-name').textContent = s.displayName;
    document.getElementById('chat-my-id').textContent = s.userId;

    // Show cloud vs local status badge
    const badge = document.getElementById('chat-sync-badge');
    const v3Ready = window.StorageService.isChatCloudReady();
    if (v3Ready) {
      badge.textContent = '🔒 Live';
      badge.className = 'text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
    } else {
      badge.textContent = '🔒 Local';
      badge.className = 'text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 bg-amber-500/20 text-amber-300 border border-amber-500/30';
      document.getElementById('chat-local-banner')?.classList.remove('hidden');
    }

    // Mobile: show sidebar first
    setMobilePane('sidebar');

    // Presence + Rooms realtime subscriptions
    window.StorageService.subscribePresence(s.userId, (ids) => {
      chatState.onlineIds = ids;
      renderRoomsList();
      updateActiveHeaderStatus();
    });

    window.StorageService.subscribeRoomsUpdates(async (payload) => {
      if (payload?.table === 'chat_rooms') {
        await refreshRooms();
      } else if (payload?.table === 'chat_messages' && payload.new?.room_id !== chatState.activeRoomId) {
        const rid = payload.new.room_id;
        if (chatState.roomMeta[rid]) {
          chatState.roomMeta[rid].unread = (chatState.roomMeta[rid].unread || 0) + 1;
          await refreshRooms();
        }
      }
    });

    await refreshRooms();
    startAutoLockWatcher();

    // If user just created account, remind them to copy Secret Code!
    if (chatState.pendingSecretToSave) {
      showRecoveryCodeModal(chatState.pendingSecretToSave);
      chatState.pendingSecretToSave = null;
    }
  }

  function setMobilePane(pane) {
    const sidebar = document.getElementById('chat-sidebar');
    const main = document.getElementById('chat-main');
    if (window.innerWidth >= 768) {
      sidebar.classList.remove('hidden');
      main.classList.remove('hidden');
      return;
    }
    if (pane === 'sidebar') {
      sidebar.classList.remove('hidden');
      main.classList.add('hidden');
    } else {
      sidebar.classList.add('hidden');
      main.classList.remove('hidden');
    }
  }

  /* ---------------- Key Derivation Per Room ---------------- */
  async function fetchProfileCached(uid) {
    const clean = String(uid || '').trim().toUpperCase();
    if (chatState.profilesCache[clean]) return chatState.profilesCache[clean];
    const p = await window.StorageService.getProfileById(clean);
    if (p) chatState.profilesCache[clean] = p;
    return p;
  }

  async function resolveRoomMeta(room) {
    const s = chatState.session;
    const prev = chatState.roomMeta[room.room_id] || {};
    if (room.room_type === 'dm') {
      const peerId = (room.members || []).find((m) => m !== s.userId) || s.userId;
      const peer = await fetchProfileCached(peerId);
      const aesKey = peer?.public_key_jwk
        ? await window.E2EE.deriveSharedKey(s.privateKey, peer.public_key_jwk, `DM:${room.room_id}`)
        : null;
      chatState.roomMeta[room.room_id] = {
        ...prev,
        name: peer?.display_name || peerId,
        emoji: peer?.avatar_emoji || '🙂',
        color: peer?.avatar_color || '#3b82f6',
        peerId,
        peerProfile: peer,
        aesKey,
        roomType: 'dm',
        pinned: s.pinnedRooms.has(room.room_id),
      };
    } else {
      // Group chat: unwrap group AES key using creator's or wrapper's ECDH key
      let aesKey = prev.aesKey || null;
      let groupName = prev.name || 'Group Chat';
      let groupEmoji = prev.emoji || '👥';
      try {
        const myWrap = room.wrapped_keys?.[s.userId];
        if (!aesKey && myWrap && myWrap.wrappedBy && myWrap.ciphertext) {
          const senderProf = await fetchProfileCached(myWrap.wrappedBy);
          if (senderProf?.public_key_jwk) {
            const pairKey = await window.E2EE.deriveSharedKey(
              s.privateKey,
              senderProf.public_key_jwk,
              `GRP_WRAP:${room.room_id}`
            );
            const unwrapped = await window.E2EE.decryptJson(pairKey, myWrap.ciphertext, myWrap.iv);
            aesKey = await window.E2EE.importSymmetricKey(unwrapped.rawKeyB64);
          }
        }
        if (aesKey && room.encrypted_meta?.ciphertext) {
          const meta = await window.E2EE.decryptJson(
            aesKey,
            room.encrypted_meta.ciphertext,
            room.encrypted_meta.iv
          );
          groupName = meta.name || groupName;
          groupEmoji = meta.emoji || groupEmoji;
        }
      } catch (err) {
        console.warn('Group unwrap issue:', err);
      }
      chatState.roomMeta[room.room_id] = {
        ...prev,
        name: groupName,
        emoji: groupEmoji,
        color: '#6366f1',
        aesKey,
        roomType: 'group',
        pinned: s.pinnedRooms.has(room.room_id),
      };
    }
    return chatState.roomMeta[room.room_id];
  }

  async function refreshRooms() {
    if (!chatState.session) return;
    try {
      const rooms = await window.StorageService.getRoomsForUser(chatState.session.userId);
      chatState.rooms = rooms;
      await Promise.all(rooms.map((r) => resolveRoomMeta(r)));

      // Fetch last message preview for each room
      await Promise.all(
        rooms.map(async (r) => {
          const meta = chatState.roomMeta[r.room_id];
          if (!meta?.aesKey) return;
          try {
            const msgs = await window.StorageService.getMessages(r.room_id, 50);
            if (msgs.length) {
              const last = msgs[msgs.length - 1];
              if (last.deleted_for_all) {
                meta.lastPreview = '🚫 Message deleted';
              } else {
                const payload = await window.E2EE.decryptJson(meta.aesKey, last.ciphertext, last.iv);
                if (last.msg_type === 'image') meta.lastPreview = '📷 Photo';
                else if (last.msg_type === 'video') meta.lastPreview = '🎥 Video';
                else if (last.msg_type === 'audio') meta.lastPreview = '🎤 Voice message';
                else if (payload.text && window.ReelParser.findFirstInText(payload.text)) meta.lastPreview = '🎬 Reel / Video link';
                else meta.lastPreview = payload.text || 'Encrypted message';
              }
              meta.lastTs = last.created_at;
            } else {
              meta.lastPreview = '🔒 End-to-end encrypted';
              meta.lastTs = r.updated_at || r.created_at;
            }
          } catch {
            meta.lastPreview = '🔒 Encrypted message';
          }
        })
      );

      renderRoomsList();
    } catch (err) {
      console.error(err);
      window.AppUtils.showToast(err.message || 'Could not load chats.', 'error');
    }
  }

  function renderRoomsList() {
    const listEl = document.getElementById('chat-rooms-list');
    if (!listEl || !chatState.session) return;
    const q = chatState.sidebarSearch.trim().toLowerCase();

    const sorted = [...chatState.rooms].sort((a, b) => {
      const ma = chatState.roomMeta[a.room_id] || {};
      const mb = chatState.roomMeta[b.room_id] || {};
      if (Boolean(ma.pinned) !== Boolean(mb.pinned)) return ma.pinned ? -1 : 1;
      return (mb.lastTs || b.updated_at || 0) - (ma.lastTs || a.updated_at || 0);
    });

    const filtered = sorted.filter((r) => {
      if (!q) return true;
      const m = chatState.roomMeta[r.room_id] || {};
      return (m.name || '').toLowerCase().includes(q) || (m.lastPreview || '').toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="p-6 text-center text-sm text-slate-400">
          <div class="text-3xl mb-2">💬</div>
          <p class="font-semibold text-slate-300">No chats yet</p>
          <p class="text-xs mt-1">Share your Unique ID <span class="font-mono text-emerald-400">${esc(chatState.session.userId)}</span> or tap <strong>+ New</strong> to message a friend by their ID!</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach((r) => {
      const m = chatState.roomMeta[r.room_id] || {};
      const isActive = r.room_id === chatState.activeRoomId;
      const isOnline = m.roomType === 'dm' && m.peerId && chatState.onlineIds.has(m.peerId);
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `w-full px-3.5 py-3 flex items-center gap-3 text-left transition border-b border-white/5 ${
        isActive ? 'bg-[#2a3942]' : 'hover:bg-[#202c33]'
      }`;
      item.innerHTML = `
        <div class="relative w-11 h-11 rounded-full flex items-center justify-center text-xl shrink-0" style="background:${esc(m.color || '#00a884')}">
          ${esc(m.emoji || '🙂')}
          ${isOnline ? '<span class="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#111b21]"></span>' : ''}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-[#e9edef] text-sm truncate">${m.pinned ? '📌 ' : ''}${esc(m.name || r.room_id)}</span>
            <span class="text-[11px] text-[#8696a0] shrink-0">${esc(formatShortDate(m.lastTs || r.updated_at))}</span>
          </div>
          <div class="flex items-center justify-between gap-2 mt-0.5">
            <span class="text-xs text-[#8696a0] truncate">${esc(m.lastPreview || '🔒 End-to-end encrypted')}</span>
            ${m.unread ? `<span class="min-w-[18px] h-[18px] px-1 rounded-full bg-[#00a884] text-[#0b141a] text-[10px] font-black flex items-center justify-center">${m.unread}</span>` : ''}
          </div>
        </div>
      `;
      item.addEventListener('click', () => openRoom(r.room_id));
      listEl.appendChild(item);
    });
  }

  /* ---------------- Starting New DM / Group ---------------- */
  async function startDmWithId(targetIdRaw) {
    const targetId = String(targetIdRaw || '').trim().toUpperCase();
    const s = chatState.session;
    if (!targetId) throw new Error('Enter a friend’s Unique ID.');
    if (targetId === s.userId) throw new Error('That’s your own ID! Enter a friend’s Unique ID.');

    const peer = await window.StorageService.getProfileById(targetId);
    if (!peer) throw new Error(`No user found with Unique ID "${targetId}".`);

    const roomId = window.E2EE.getDmRoomId(s.userId, targetId);
    let room = await window.StorageService.getRoom(roomId);
    if (!room) {
      const now = Date.now();
      room = {
        room_id: roomId,
        room_type: 'dm',
        members: [s.userId, targetId].sort(),
        encrypted_meta: {},
        wrapped_keys: {},
        created_by: s.userId,
        created_at: now,
        updated_at: now,
      };
      await window.StorageService.upsertRoom(room);
    }

    if (!s.contacts.some((c) => c.userId === targetId)) {
      s.contacts.push({ userId: targetId, name: peer.display_name, addedAt: Date.now() });
      saveEncryptedBundle().catch(() => {});
    }

    chatState.profilesCache[targetId] = peer;
    await refreshRooms();
    await openRoom(roomId);
  }

  async function createGroupChat(name, emoji, memberIdsRaw) {
    const s = chatState.session;
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!cleanName) throw new Error('Please enter a group name.');

    const ids = Array.from(
      new Set(
        memberIdsRaw
          .split(/[,\s]+/)
          .map((x) => x.trim().toUpperCase())
          .filter((x) => x && x !== s.userId)
      )
    );

    const members = [s.userId];
    const wrappedKeys = {};
    const roomId = window.E2EE.generateRoomId('grp');
    const groupKey = await window.E2EE.generateSymmetricKey();
    const rawKeyB64 = await window.E2EE.exportSymmetricKey(groupKey);

    // Wrap for self
    const selfWrapKey = await window.E2EE.deriveSharedKey(s.privateKey, s.publicKeyJwk, `GRP_WRAP:${roomId}`);
    const selfWrapped = await window.E2EE.encryptJson(selfWrapKey, { rawKeyB64 });
    wrappedKeys[s.userId] = { wrappedBy: s.userId, ...selfWrapped };

    for (const id of ids) {
      const p = await fetchProfileCached(id);
      if (!p?.public_key_jwk) {
        window.AppUtils.showToast(`Skipped unknown ID: ${id}`, 'error');
        continue;
      }
      const pairKey = await window.E2EE.deriveSharedKey(s.privateKey, p.public_key_jwk, `GRP_WRAP:${roomId}`);
      const w = await window.E2EE.encryptJson(pairKey, { rawKeyB64 });
      wrappedKeys[id] = { wrappedBy: s.userId, ...w };
      members.push(id);
    }

    const encryptedMeta = await window.E2EE.encryptJson(groupKey, { name: cleanName, emoji: emoji || '👥' });
    const now = Date.now();
    const room = {
      room_id: roomId,
      room_type: 'group',
      members,
      encrypted_meta: encryptedMeta,
      wrapped_keys: wrappedKeys,
      created_by: s.userId,
      created_at: now,
      updated_at: now,
    };

    await window.StorageService.upsertRoom(room);
    await refreshRooms();
    await openRoom(roomId);
  }

  /* ---------------- Open Active Conversation ---------------- */
  async function openRoom(roomId) {
    resetAutoLock();
    const room = chatState.rooms.find((r) => r.room_id === roomId);
    if (!room) return;
    chatState.activeRoomId = roomId;
    chatState.replyToMsg = null;
    chatState.editingMsgId = null;
    chatState.searchQuery = '';
    document.getElementById('chat-search-input').value = '';
    document.getElementById('chat-search-bar').classList.add('hidden');
    clearComposeBanner();
    revokeChatMedia();

    const meta = await resolveRoomMeta(room);
    meta.unread = 0;

    document.getElementById('chat-empty-state').classList.add('hidden');
    document.getElementById('chat-active-pane').classList.remove('hidden');
    document.getElementById('chat-active-avatar').textContent = meta.emoji || '🙂';
    document.getElementById('chat-active-avatar').style.background = meta.color || '#00a884';
    document.getElementById('chat-active-name').textContent = meta.name || roomId;
    document.getElementById('chat-verify-btn').classList.toggle('hidden', meta.roomType !== 'dm');

    updateActiveHeaderStatus();
    renderRoomsList();
    setMobilePane('chat');

    // Load & decrypt messages
    await loadAndDecryptMessages(roomId);

    // Subscribe realtime updates for this room
    window.StorageService.subscribeRoom(roomId, {
      onMessage: async (row) => {
        if (row.room_id !== chatState.activeRoomId) return;
        if (chatState.activeMessages.some((m) => m.id === row.id)) return;
        const dec = await decryptMessageRow(row, meta.aesKey);
        if (dec) {
          chatState.activeMessages.push(dec);
          renderMessages(true);
          meta.lastPreview = getPreviewText(dec);
          meta.lastTs = dec.created_at;
          renderRoomsList();
          // Mark read if from someone else
          if (dec.sender_id !== chatState.session.userId) {
            markMessageRead(row);
          }
        }
      },
      onMessageUpdate: async (row) => {
        const idx = chatState.activeMessages.findIndex((m) => m.id === row.id);
        if (idx === -1) return;
        const dec = await decryptMessageRow(row, meta.aesKey);
        if (dec) {
          chatState.activeMessages[idx] = dec;
          renderMessages(false);
        }
      },
      onTyping: (payload) => {
        if (!payload || payload.userId === chatState.session.userId) return;
        const el = document.getElementById('chat-typing-indicator');
        if (payload.isTyping) {
          el.textContent = `${payload.displayName || 'Friend'} is typing...`;
          el.classList.remove('hidden');
          clearTimeout(chatState.peerTypingTimers[payload.userId]);
          chatState.peerTypingTimers[payload.userId] = setTimeout(() => {
            el.classList.add('hidden');
          }, 3500);
        } else {
          el.classList.add('hidden');
        }
      },
    });
  }

  function updateActiveHeaderStatus() {
    const el = document.getElementById('chat-active-status');
    if (!el || !chatState.activeRoomId) return;
    const room = chatState.rooms.find((r) => r.room_id === chatState.activeRoomId);
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta || !room) return;
    if (meta.roomType === 'dm') {
      const online = meta.peerId && chatState.onlineIds.has(meta.peerId);
      el.textContent = online ? '● Online • E2E Encrypted' : `ID: ${meta.peerId} • E2E Encrypted`;
      el.className = online ? 'text-[11px] text-emerald-400 font-medium truncate' : 'text-[11px] text-[#8696a0] truncate';
    } else {
      el.textContent = `${(room.members || []).length} members • E2E Encrypted`;
      el.className = 'text-[11px] text-[#8696a0] truncate';
    }
  }

  async function decryptMessageRow(row, aesKey) {
    if (!aesKey) return null;
    try {
      let payload = { text: '' };
      if (!row.deleted_for_all) {
        payload = await window.E2EE.decryptJson(aesKey, row.ciphertext, row.iv);
      }
      let mediaUrl = null;
      if (row.media_path && row.media_iv && !row.deleted_for_all) {
        const encBuf = await window.StorageService.downloadEncryptedMedia(row.media_path);
        if (encBuf) {
          const blob = await window.E2EE.decryptToBlob(aesKey, encBuf, row.media_iv, row.media_mime);
          mediaUrl = trackMediaUrl(blob);
        }
      }
      return {
        ...row,
        text: payload.text || '',
        fileName: payload.fileName || '',
        mediaUrl,
        reel: row.deleted_for_all ? null : window.ReelParser.findFirstInText(payload.text || ''),
      };
    } catch (err) {
      console.warn('Could not decrypt message:', row.id, err);
      return { ...row, text: '🔒 Unable to decrypt message', failed: true };
    }
  }

  async function loadAndDecryptMessages(roomId) {
    const meta = chatState.roomMeta[roomId];
    const container = document.getElementById('chat-messages-scroll');
    container.innerHTML = `<div class="text-center text-xs text-[#8696a0] py-8">Decrypting messages locally...</div>`;
    const rows = await window.StorageService.getMessages(roomId, 200);
    const decrypted = await Promise.all(rows.map((r) => decryptMessageRow(r, meta?.aesKey)));
    chatState.activeMessages = decrypted.filter(Boolean);
    renderMessages(true);

    // Mark unread incoming messages as read
    rows.forEach((r) => {
      if (r.sender_id !== chatState.session.userId && !(r.read_by || []).includes(chatState.session.userId)) {
        markMessageRead(r);
      }
    });
  }

  function markMessageRead(row) {
    const readBy = Array.from(new Set([...(row.read_by || []), chatState.session.userId]));
    window.StorageService.updateMessage(row.id, { read_by: readBy }).catch(() => {});
  }

  function getPreviewText(msg) {
    if (msg.deleted_for_all) return '🚫 Message deleted';
    if (msg.msg_type === 'image') return '📷 Photo';
    if (msg.msg_type === 'video') return '🎥 Video';
    if (msg.msg_type === 'audio') return '🎤 Voice message';
    if (msg.reel) return `🎬 ${msg.reel.label}`;
    return msg.text || '';
  }

  /* ---------------- Render Messages ---------------- */
  function renderMessages(scrollBottom = true) {
    const container = document.getElementById('chat-messages-scroll');
    if (!container || !chatState.session) return;
    const myId = chatState.session.userId;
    const meta = chatState.roomMeta[chatState.activeRoomId] || {};
    const q = chatState.searchQuery.trim().toLowerCase();

    const list = q
      ? chatState.activeMessages.filter((m) => (m.text || '').toLowerCase().includes(q))
      : chatState.activeMessages;

    const reelCount = chatState.activeMessages.filter((m) => m.reel).length;
    const reelsBadge = document.getElementById('chat-reels-count');
    if (reelsBadge) {
      reelsBadge.textContent = String(reelCount);
      reelsBadge.classList.toggle('hidden', reelCount === 0);
    }

    container.innerHTML = `
      <div class="mx-auto max-w-md my-2 px-3 py-1.5 rounded-xl bg-[#182229]/90 border border-amber-500/20 text-[11px] text-amber-200/90 text-center">
        🔒 Messages, photos &amp; voice notes are end-to-end encrypted. No one outside this chat — not even the site owner — can read them.
      </div>
    `;

    if (list.length === 0) {
      container.innerHTML += `<div class="text-center text-xs text-[#8696a0] py-10">${q ? 'No matching messages.' : 'Say hello or paste an Instagram Reel / YouTube Short link to watch it together!'}</div>`;
      return;
    }

    let lastDate = '';
    list.forEach((m) => {
      const dateStr = new Date(m.created_at).toDateString();
      if (dateStr !== lastDate) {
        lastDate = dateStr;
        const pill = document.createElement('div');
        pill.className = 'flex justify-center my-3';
        pill.innerHTML = `<span class="px-3 py-1 rounded-lg bg-[#182229] text-[11px] font-medium text-[#8696a0] shadow">${esc(new Date(m.created_at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`;
        container.appendChild(pill);
      }

      const isMine = m.sender_id === myId;
      const isStarred = chatState.session.starredIds.has(m.id);
      const replyObj = m.reply_to ? chatState.activeMessages.find((x) => x.id === m.reply_to) : null;
      const rowEl = document.createElement('div');
      rowEl.id = `msg-el-${m.id}`;
      rowEl.className = `msg-row flex ${isMine ? 'justify-end' : 'justify-start'} mb-2 px-2 sm:px-4`;

      // Read receipt ticks
      let tickHtml = '';
      if (isMine && !m.deleted_for_all) {
        const otherRead = (m.read_by || []).some((id) => id !== myId);
        tickHtml = otherRead
          ? `<span class="text-sky-400 font-bold text-[11px]" title="Read">✓✓</span>`
          : `<span class="text-[#8696a0] text-[11px]" title="Sent & encrypted">✓✓</span>`;
      }

      // Sender label for groups
      let senderHtml = '';
      if (!isMine && meta.roomType === 'group') {
        const sp = chatState.profilesCache[m.sender_id];
        senderHtml = `<div class="text-[11px] font-bold text-emerald-300 mb-0.5">${esc(sp?.display_name || m.sender_id)}</div>`;
      }

      // Reply quote block
      let replyHtml = '';
      if (replyObj) {
        replyHtml = `
          <button type="button" data-jump-id="${esc(replyObj.id)}" class="jump-reply-btn w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/25 border-l-4 border-emerald-400 text-[11px] truncate block">
            <span class="font-bold text-emerald-300">${replyObj.sender_id === myId ? 'You' : esc(chatState.profilesCache[replyObj.sender_id]?.display_name || replyObj.sender_id)}</span><br/>
            <span class="text-slate-300">${esc(getPreviewText(replyObj).slice(0, 70))}</span>
          </button>
        `;
      }

      // Body content (deleted / image / video / audio / text + inline Reel!)
      let bodyHtml = '';
      if (m.deleted_for_all) {
        bodyHtml = `<p class="italic text-[#8696a0] text-sm">🚫 This message was deleted</p>`;
      } else {
        if (m.msg_type === 'image' && m.mediaUrl) {
          bodyHtml += `
            <button type="button" class="chat-media-open block mb-1.5 rounded-xl overflow-hidden bg-black/40" data-media-url="${esc(m.mediaUrl)}" data-media-type="image" data-media-name="${esc(m.fileName || 'photo.jpg')}">
              <img src="${m.mediaUrl}" alt="Encrypted photo" class="max-h-72 max-w-[270px] sm:max-w-[320px] rounded-xl object-cover" />
            </button>
          `;
        } else if (m.msg_type === 'video' && m.mediaUrl) {
          bodyHtml += `
            <video src="${m.mediaUrl}" controls playsinline class="max-h-72 max-w-[270px] sm:max-w-[320px] rounded-xl bg-black mb-1.5"></video>
          `;
        } else if (m.msg_type === 'audio' && m.mediaUrl) {
          bodyHtml += `
            <div class="flex items-center gap-2 py-1 pr-1 min-w-[210px]">
              <span class="text-lg">🎤</span>
              <audio src="${m.mediaUrl}" controls class="h-9 max-w-[210px]"></audio>
            </div>
          `;
        }
        if (m.text) {
          bodyHtml += `<p class="text-[14px] leading-snug whitespace-pre-wrap break-words">${linkify(m.text)}</p>`;
        }
        if (m.reel) {
          bodyHtml += window.ReelParser.renderInlineHtml(m.reel, esc, m.id);
        }
      }

      // Reactions summary
      const reactions = m.reactions || {};
      const reactEntries = Object.entries(reactions).filter(([, users]) => Array.isArray(users) && users.length > 0);
      const reactHtml = reactEntries.length
        ? `<div class="flex flex-wrap gap-1 mt-1 -mb-1">${reactEntries
            .map(([em, users]) => {
              const mine = users.includes(myId);
              return `<button type="button" class="toggle-react-btn px-1.5 py-0.5 rounded-full text-[11px] border transition ${
                mine ? 'bg-emerald-500/25 border-emerald-400/50 text-white' : 'bg-[#111b21] border-white/10 text-slate-200'
              }" data-msg-id="${esc(m.id)}" data-emoji="${esc(em)}">${esc(em)} ${users.length}</button>`;
            })
            .join('')}</div>`
        : '';

      // Quick actions hover bar
      const actionsHtml = !m.deleted_for_all
        ? `<div class="msg-hover-actions flex items-center gap-0.5 bg-[#111b21] border border-white/10 rounded-full px-1.5 py-0.5 shadow-lg shrink-0 self-center">
            <button type="button" class="act-react-btn p-1 hover:bg-white/10 rounded-full text-xs" data-msg-id="${esc(m.id)}" title="React">😊</button>
            <button type="button" class="act-reply-btn p-1 hover:bg-white/10 rounded-full text-xs" data-msg-id="${esc(m.id)}" title="Reply">↩️</button>
            <button type="button" class="act-star-btn p-1 hover:bg-white/10 rounded-full text-xs" data-msg-id="${esc(m.id)}" title="${isStarred ? 'Unstar' : 'Star'}">${isStarred ? '⭐' : '☆'}</button>
            ${isMine && m.msg_type === 'text' ? `<button type="button" class="act-edit-btn p-1 hover:bg-white/10 rounded-full text-xs" data-msg-id="${esc(m.id)}" title="Edit">✏️</button>` : ''}
            ${isMine ? `<button type="button" class="act-del-btn p-1 hover:bg-rose-500/20 rounded-full text-xs" data-msg-id="${esc(m.id)}" title="Delete for everyone">🗑️</button>` : ''}
          </div>`
        : '';

      rowEl.innerHTML = `
        <div class="flex items-end gap-1.5 max-w-[88%] sm:max-w-[72%] ${isMine ? 'flex-row-reverse' : 'flex-row'}">
          <div class="relative px-3 py-2 shadow-md ${isMine ? 'chat-bubble-out' : 'chat-bubble-in'}">
            ${senderHtml}
            ${replyHtml}
            ${bodyHtml}
            <div class="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-white/60">
              ${isStarred ? '<span>⭐</span>' : ''}
              ${m.edited_at ? '<span>edited</span>' : ''}
              <span>${esc(formatTime(m.created_at))}</span>
              ${tickHtml}
            </div>
            ${reactHtml}
          </div>
          ${actionsHtml}
        </div>
      `;

      // Bind inline event handlers
      rowEl.querySelector('.jump-reply-btn')?.addEventListener('click', (e) => {
        const jid = e.currentTarget.dataset.jumpId;
        const target = document.getElementById(`msg-el-${jid}`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('msg-highlight');
          setTimeout(() => target.classList.remove('msg-highlight'), 1500);
        }
      });

      rowEl.querySelector('.act-reply-btn')?.addEventListener('click', () => startReply(m));
      rowEl.querySelector('.act-edit-btn')?.addEventListener('click', () => startEdit(m));
      rowEl.querySelector('.act-del-btn')?.addEventListener('click', () => deleteMessageForAll(m.id));
      rowEl.querySelector('.act-star-btn')?.addEventListener('click', () => toggleStar(m.id));
      rowEl.querySelector('.act-react-btn')?.addEventListener('click', (e) => showQuickReactBar(e.currentTarget, m.id));
      rowEl.querySelectorAll('.toggle-react-btn').forEach((btn) => {
        btn.addEventListener('click', () => toggleReaction(btn.dataset.msgId, btn.dataset.emoji));
      });
      rowEl.querySelector('.reel-theater-btn')?.addEventListener('click', (e) => {
        openReelTheaterByUrl(e.currentTarget.dataset.reelUrl);
      });
      rowEl.querySelector('.reel-fallback-toggle')?.addEventListener('click', (e) => {
        const url = e.currentTarget.dataset.reelOpen;
        window.AppUtils.showConfirm({
          title: 'Private / Restricted Reel?',
          message: 'Public Reels play right inside this chat. If Instagram hides a private Reel from embedding, you can open it directly.',
          confirmLabel: 'Open Link',
        }).then((ok) => {
          if (ok) window.open(url, '_blank', 'noopener,noreferrer');
        });
      });
      rowEl.querySelector('.chat-media-open')?.addEventListener('click', (e) => {
        openChatLightbox(e.currentTarget.dataset.mediaUrl, e.currentTarget.dataset.mediaName);
      });

      container.appendChild(rowEl);
    });

    if (scrollBottom) {
      container.scrollTop = container.scrollHeight;
    }
  }

  /* ---------------- Sending Text, Media, Voice Notes ---------------- */
  async function sendTextMessage() {
    resetAutoLock();
    const input = document.getElementById('chat-compose-input');
    const text = input.value.trim();
    if (!text || !chatState.activeRoomId) return;

    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta?.aesKey) {
      window.AppUtils.showToast('Encryption key not ready for this chat.', 'error');
      return;
    }

    try {
      if (chatState.editingMsgId) {
        const msgId = chatState.editingMsgId;
        const encPayload = await window.E2EE.encryptJson(meta.aesKey, { text });
        const now = Date.now();
        await window.StorageService.updateMessage(msgId, {
          ciphertext: encPayload.ciphertext,
          iv: encPayload.iv,
          edited_at: now,
        });
        const idx = chatState.activeMessages.findIndex((m) => m.id === msgId);
        if (idx !== -1) {
          chatState.activeMessages[idx].text = text;
          chatState.activeMessages[idx].edited_at = now;
          chatState.activeMessages[idx].reel = window.ReelParser.findFirstInText(text);
        }
        clearComposeBanner();
        input.value = '';
        renderMessages(false);
        return;
      }

      const msgId = window.E2EE.generateMsgId();
      const encPayload = await window.E2EE.encryptJson(meta.aesKey, { text });
      const now = Date.now();
      const row = {
        id: msgId,
        room_id: chatState.activeRoomId,
        sender_id: chatState.session.userId,
        msg_type: 'text',
        ciphertext: encPayload.ciphertext,
        iv: encPayload.iv,
        reply_to: chatState.replyToMsg?.id || null,
        reactions: {},
        read_by: [chatState.session.userId],
        deleted_for_all: false,
        created_at: now,
      };

      input.value = '';
      autoResizeCompose();
      clearComposeBanner();
      window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, false);

      // Optimistic append
      const localObj = { ...row, text, reel: window.ReelParser.findFirstInText(text) };
      chatState.activeMessages.push(localObj);
      meta.lastPreview = getPreviewText(localObj);
      meta.lastTs = now;
      renderMessages(true);
      renderRoomsList();

      await window.StorageService.insertMessage(row);
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Failed to send encrypted message.', 'error');
    }
  }

  async function sendMediaFile(file) {
    if (!file || !chatState.activeRoomId) return;
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta?.aesKey) return;

    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');
    if (!isImg && !isVid) {
      window.AppUtils.showToast('Only images and videos are supported.', 'error');
      return;
    }

    if (isVid && file.size > 20 * 1024 * 1024) {
      window.AppUtils.showToast('Please keep videos under 20 MB on the free tier.', 'error');
      return;
    }

    window.AppUtils.showToast(`Encrypting & sending ${isImg ? 'photo' : 'video'}...`, 'info');
    try {
      let blobToEnc = file;
      let mime = file.type;
      if (isImg) {
        const comp = await window.E2EE.compressImage(file, 1280, 0.8);
        blobToEnc = comp.blob;
        mime = comp.mimeType;
      }
      const { encryptedBlob, iv: mediaIv } = await window.E2EE.encryptBlob(meta.aesKey, blobToEnc);
      const mediaPath = await window.StorageService.uploadEncryptedMedia(encryptedBlob, chatState.activeRoomId, 'enc');

      const caption = document.getElementById('chat-compose-input').value.trim();
      const encPayload = await window.E2EE.encryptJson(meta.aesKey, { text: caption, fileName: file.name });
      const now = Date.now();
      const msgId = window.E2EE.generateMsgId();
      const row = {
        id: msgId,
        room_id: chatState.activeRoomId,
        sender_id: chatState.session.userId,
        msg_type: isImg ? 'image' : 'video',
        ciphertext: encPayload.ciphertext,
        iv: encPayload.iv,
        media_path: mediaPath,
        media_mime: mime,
        media_iv: mediaIv,
        reply_to: chatState.replyToMsg?.id || null,
        reactions: {},
        read_by: [chatState.session.userId],
        deleted_for_all: false,
        created_at: now,
      };

      document.getElementById('chat-compose-input').value = '';
      clearComposeBanner();
      const localObj = { ...row, text: caption, fileName: file.name, mediaUrl: trackMediaUrl(blobToEnc) };
      chatState.activeMessages.push(localObj);
      meta.lastPreview = getPreviewText(localObj);
      meta.lastTs = now;
      renderMessages(true);
      renderRoomsList();

      await window.StorageService.insertMessage(row);
      window.AppUtils.showToast('Encrypted media sent!', 'success');
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Media send failed.', 'error');
    }
  }

  /* ---------------- Voice Note Recording ---------------- */
  async function toggleRecording() {
    if (chatState.mediaRecorder && chatState.mediaRecorder.state === 'recording') {
      stopRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      window.AppUtils.showToast('Voice recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chatState.audioChunks = [];
      chatState.recordingSecs = 0;
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chatState.audioChunks.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (mr._cancelled || !chatState.audioChunks.length) return;
        const mime = mr.mimeType || 'audio/webm';
        const blob = new Blob(chatState.audioChunks, { type: mime });
        await sendVoiceNote(blob, mime);
      };
      mr.start();
      chatState.mediaRecorder = mr;
      document.getElementById('chat-recording-bar').classList.remove('hidden');
      document.getElementById('chat-record-time').textContent = '0:00';
      chatState.recordingTimer = setInterval(() => {
        chatState.recordingSecs++;
        const m = Math.floor(chatState.recordingSecs / 60);
        const sec = String(chatState.recordingSecs % 60).padStart(2, '0');
        document.getElementById('chat-record-time').textContent = `${m}:${sec}`;
      }, 1000);
    } catch {
      window.AppUtils.showToast('Microphone permission denied.', 'error');
    }
  }

  function stopRecording(cancel = false) {
    clearInterval(chatState.recordingTimer);
    document.getElementById('chat-recording-bar')?.classList.add('hidden');
    if (chatState.mediaRecorder && chatState.mediaRecorder.state === 'recording') {
      chatState.mediaRecorder._cancelled = cancel;
      chatState.mediaRecorder.stop();
    }
    chatState.mediaRecorder = null;
  }

  async function sendVoiceNote(blob, mime) {
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta?.aesKey) return;
    try {
      const { encryptedBlob, iv: mediaIv } = await window.E2EE.encryptBlob(meta.aesKey, blob);
      const mediaPath = await window.StorageService.uploadEncryptedMedia(encryptedBlob, chatState.activeRoomId, 'enc');
      const encPayload = await window.E2EE.encryptJson(meta.aesKey, { text: '', fileName: 'voice-note.webm' });
      const now = Date.now();
      const row = {
        id: window.E2EE.generateMsgId(),
        room_id: chatState.activeRoomId,
        sender_id: chatState.session.userId,
        msg_type: 'audio',
        ciphertext: encPayload.ciphertext,
        iv: encPayload.iv,
        media_path: mediaPath,
        media_mime: mime,
        media_iv: mediaIv,
        reply_to: chatState.replyToMsg?.id || null,
        reactions: {},
        read_by: [chatState.session.userId],
        deleted_for_all: false,
        created_at: now,
      };
      clearComposeBanner();
      chatState.activeMessages.push({ ...row, text: '', mediaUrl: trackMediaUrl(blob) });
      meta.lastPreview = '🎤 Voice message';
      meta.lastTs = now;
      renderMessages(true);
      renderRoomsList();
      await window.StorageService.insertMessage(row);
    } catch (err) {
      window.AppUtils.showToast(err.message || 'Voice note send failed.', 'error');
    }
  }

  /* ---------------- Message Actions (Reply, React, Edit, Delete, Star) ---------------- */
  function startReply(msg) {
    chatState.replyToMsg = msg;
    chatState.editingMsgId = null;
    const bar = document.getElementById('chat-compose-banner');
    bar.innerHTML = `
      <div class="min-w-0 flex-1 border-l-4 border-emerald-400 pl-2.5">
        <div class="text-[11px] font-bold text-emerald-300">Replying to ${msg.sender_id === chatState.session.userId ? 'yourself' : esc(chatState.profilesCache[msg.sender_id]?.display_name || msg.sender_id)}</div>
        <div class="text-xs text-slate-300 truncate">${esc(getPreviewText(msg))}</div>
      </div>
      <button type="button" id="chat-banner-cancel" class="p-1.5 text-slate-400 hover:text-white">✕</button>
    `;
    bar.classList.remove('hidden');
    document.getElementById('chat-banner-cancel').onclick = clearComposeBanner;
    document.getElementById('chat-compose-input').focus();
  }

  function startEdit(msg) {
    chatState.editingMsgId = msg.id;
    chatState.replyToMsg = null;
    const input = document.getElementById('chat-compose-input');
    input.value = msg.text;
    const bar = document.getElementById('chat-compose-banner');
    bar.innerHTML = `
      <div class="min-w-0 flex-1 border-l-4 border-sky-400 pl-2.5">
        <div class="text-[11px] font-bold text-sky-300">Editing message</div>
        <div class="text-xs text-slate-300 truncate">${esc(msg.text)}</div>
      </div>
      <button type="button" id="chat-banner-cancel" class="p-1.5 text-slate-400 hover:text-white">✕</button>
    `;
    bar.classList.remove('hidden');
    document.getElementById('chat-banner-cancel').onclick = () => {
      input.value = '';
      clearComposeBanner();
    };
    input.focus();
  }

  function clearComposeBanner() {
    chatState.replyToMsg = null;
    chatState.editingMsgId = null;
    const bar = document.getElementById('chat-compose-banner');
    if (bar) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
    }
  }

  function showQuickReactBar(anchorBtn, msgId) {
    document.getElementById('quick-react-popup')?.remove();
    const pop = document.createElement('div');
    pop.id = 'quick-react-popup';
    pop.className = 'fixed z-[110] flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#202c33] border border-white/15 shadow-2xl';
    const rect = anchorBtn.getBoundingClientRect();
    pop.style.top = `${Math.max(12, rect.top - 48)}px`;
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 230, rect.left - 80))}px`;
    QUICK_REACTIONS.forEach((em) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-xl hover:scale-125 transition px-1';
      b.textContent = em;
      b.onclick = () => {
        pop.remove();
        toggleReaction(msgId, em);
      };
      pop.appendChild(b);
    });
    document.body.appendChild(pop);
    setTimeout(() => {
      const close = (ev) => {
        if (!pop.contains(ev.target)) {
          pop.remove();
          document.removeEventListener('click', close);
        }
      };
      document.addEventListener('click', close);
    }, 20);
  }

  async function toggleReaction(msgId, emoji) {
    const msg = chatState.activeMessages.find((m) => m.id === msgId);
    if (!msg) return;
    const myId = chatState.session.userId;
    const reactions = JSON.parse(JSON.stringify(msg.reactions || {}));
    const arr = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
    if (arr.includes(myId)) {
      reactions[emoji] = arr.filter((id) => id !== myId);
      if (!reactions[emoji].length) delete reactions[emoji];
    } else {
      reactions[emoji] = [...arr, myId];
    }
    msg.reactions = reactions;
    renderMessages(false);
    await window.StorageService.updateMessage(msgId, { reactions }).catch(() => {});
  }

  async function deleteMessageForAll(msgId) {
    const ok = await window.AppUtils.showConfirm({
      title: 'Delete for everyone?',
      message: 'This encrypted message will be removed for everyone in this chat.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    const msg = chatState.activeMessages.find((m) => m.id === msgId);
    if (msg) {
      msg.deleted_for_all = true;
      msg.text = '';
      msg.reel = null;
      msg.mediaUrl = null;
      renderMessages(false);
    }
    await window.StorageService.updateMessage(msgId, { deleted_for_all: true, ciphertext: '', iv: '' }).catch(() => {});
  }

  async function toggleStar(msgId) {
    const s = chatState.session;
    if (s.starredIds.has(msgId)) s.starredIds.delete(msgId);
    else s.starredIds.add(msgId);
    renderMessages(false);
    await saveEncryptedBundle().catch(() => {});
  }

  /* ---------------- Reels Theater & Reels Feed Drawer ---------------- */
  function openReelTheaterByUrl(url) {
    const reels = chatState.activeMessages.filter((m) => m.reel).map((m) => m.reel);
    if (!reels.length) return;
    let idx = reels.findIndex((r) => r.originalUrl === url);
    if (idx === -1) idx = 0;
    chatState.theaterReelList = reels;
    chatState.theaterIndex = idx;
    renderReelTheater();
    document.getElementById('reel-theater-modal').classList.remove('hidden');
  }

  function renderReelTheater() {
    const r = chatState.theaterReelList[chatState.theaterIndex];
    if (!r) return;
    document.getElementById('reel-theater-label').textContent = `${r.label} (${chatState.theaterIndex + 1}/${chatState.theaterReelList.length})`;
    const stage = document.getElementById('reel-theater-stage');
    stage.innerHTML = `
      <iframe
        src="${esc(r.autoplayUrl || r.embedUrl)}"
        class="w-full h-full border-0 rounded-2xl bg-black"
        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
      ></iframe>
    `;
    document.getElementById('reel-theater-open-ext').href = r.originalUrl;
    document.getElementById('reel-theater-prev').disabled = chatState.theaterIndex <= 0;
    document.getElementById('reel-theater-next').disabled = chatState.theaterIndex >= chatState.theaterReelList.length - 1;
  }

  function closeReelTheater() {
    document.getElementById('reel-theater-modal').classList.add('hidden');
    document.getElementById('reel-theater-stage').innerHTML = '';
  }

  function openChatLightbox(url, name) {
    document.getElementById('chat-lightbox-img').src = url;
    document.getElementById('chat-lightbox-name').textContent = name || 'Encrypted photo';
    const dl = document.getElementById('chat-lightbox-dl');
    dl.href = url;
    dl.download = name || 'photo.jpg';
    document.getElementById('chat-lightbox-modal').classList.remove('hidden');
  }

  function showRecoveryCodeModal(secretCode) {
    document.getElementById('recovery-uid-display').textContent = chatState.session?.userId || '';
    document.getElementById('recovery-code-display').textContent = secretCode || chatState.session?.secretCode || '';
    document.getElementById('recovery-code-modal').classList.remove('hidden');
  }

  function autoResizeCompose() {
    const el = document.getElementById('chat-compose-input');
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(120, el.scrollHeight) + 'px';
  }

  /* ---------------- Bind All Chat DOM Events ---------------- */
  function bindEvents() {
    // Emoji picker populate
    const epGrid = document.getElementById('chat-emoji-grid');
    if (epGrid) {
      EMOJI_PICKER.forEach((em) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'text-xl hover:bg-white/10 rounded-lg p-1.5 transition';
        b.textContent = em;
        b.onclick = () => {
          const inp = document.getElementById('chat-compose-input');
          inp.value += em;
          inp.focus();
          autoResizeCompose();
        };
        epGrid.appendChild(b);
      });
    }

    document.getElementById('chat-emoji-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('chat-emoji-popover').classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
      const pop = document.getElementById('chat-emoji-popover');
      if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && e.target.id !== 'chat-emoji-btn') {
        pop.classList.add('hidden');
      }
    });

    // Compose input & Enter to send
    const composeInput = document.getElementById('chat-compose-input');
    composeInput?.addEventListener('input', () => {
      resetAutoLock();
      autoResizeCompose();
      if (chatState.activeRoomId && chatState.session) {
        window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, true);
        clearTimeout(chatState.typingTimeout);
        chatState.typingTimeout = setTimeout(() => {
          window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, false);
        }, 2000);
      }
    });
    composeInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendTextMessage();
      }
    });

    document.getElementById('chat-send-btn')?.addEventListener('click', sendTextMessage);
    document.getElementById('chat-attach-input')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) sendMediaFile(f);
      e.target.value = '';
    });

    // Voice recording
    document.getElementById('chat-mic-btn')?.addEventListener('click', toggleRecording);
    document.getElementById('chat-rec-cancel-btn')?.addEventListener('click', () => stopRecording(true));
    document.getElementById('chat-rec-send-btn')?.addEventListener('click', () => stopRecording(false));

    // Sidebar / mobile nav
    document.getElementById('chat-back-list-btn')?.addEventListener('click', () => setMobilePane('sidebar'));
    document.getElementById('chat-sidebar-search')?.addEventListener('input', (e) => {
      chatState.sidebarSearch = e.target.value;
      renderRoomsList();
    });

    // In-chat search
    document.getElementById('chat-search-toggle-btn')?.addEventListener('click', () => {
      const bar = document.getElementById('chat-search-bar');
      bar.classList.toggle('hidden');
      if (!bar.classList.contains('hidden')) document.getElementById('chat-search-input').focus();
      else {
        chatState.searchQuery = '';
        renderMessages(false);
      }
    });
    document.getElementById('chat-search-input')?.addEventListener('input', (e) => {
      chatState.searchQuery = e.target.value;
      renderMessages(false);
    });

    // Reels Theater modal controls
    document.getElementById('chat-reels-feed-btn')?.addEventListener('click', () => {
      const reels = chatState.activeMessages.filter((m) => m.reel);
      if (!reels.length) {
        window.AppUtils.showToast('No Instagram Reels or YouTube Shorts shared in this chat yet!', 'info');
        return;
      }
      openReelTheaterByUrl(reels[reels.length - 1].reel.originalUrl);
    });
    document.getElementById('reel-theater-close')?.addEventListener('click', closeReelTheater);
    document.getElementById('reel-theater-prev')?.addEventListener('click', () => {
      if (chatState.theaterIndex > 0) { chatState.theaterIndex--; renderReelTheater(); }
    });
    document.getElementById('reel-theater-next')?.addEventListener('click', () => {
      if (chatState.theaterIndex < chatState.theaterReelList.length - 1) { chatState.theaterIndex++; renderReelTheater(); }
    });

    // Pin chat toggle
    document.getElementById('chat-pin-room-btn')?.addEventListener('click', async () => {
      if (!chatState.activeRoomId || !chatState.session) return;
      const rid = chatState.activeRoomId;
      if (chatState.session.pinnedRooms.has(rid)) chatState.session.pinnedRooms.delete(rid);
      else chatState.session.pinnedRooms.add(rid);
      if (chatState.roomMeta[rid]) chatState.roomMeta[rid].pinned = chatState.session.pinnedRooms.has(rid);
      renderRoomsList();
      await saveEncryptedBundle().catch(() => {});
    });

    // Verify Safety Number
    document.getElementById('chat-verify-btn')?.addEventListener('click', async () => {
      const meta = chatState.roomMeta[chatState.activeRoomId];
      if (!meta?.peerProfile?.public_key_jwk) return;
      const num = await window.E2EE.computeSafetyNumber(chatState.session.publicKeyJwk, meta.peerProfile.public_key_jwk);
      document.getElementById('safety-peer-name').textContent = meta.name;
      document.getElementById('safety-number-display').textContent = num;
      document.getElementById('safety-number-modal').classList.remove('hidden');
    });

    // Panic exit -> immediately wipe RAM keys & show harmless prank website
    document.getElementById('chat-panic-exit-btn')?.addEventListener('click', () => {
      clearSession();
      window.AppUtils.switchView('prank');
    });

    // Copy own Unique ID
    document.getElementById('chat-copy-my-id-btn')?.addEventListener('click', () => {
      if (chatState.session) window.AppUtils.copyText(chatState.session.userId, 'Copied your Unique ID!');
    });

    // Profile / Recovery Code button
    document.getElementById('chat-profile-btn')?.addEventListener('click', () => {
      if (chatState.session) showRecoveryCodeModal(chatState.session.secretCode);
    });
    document.getElementById('recovery-copy-code-btn')?.addEventListener('click', () => {
      window.AppUtils.copyText(document.getElementById('recovery-code-display').textContent, 'Secret Code copied! Keep it private.');
    });
    document.getElementById('recovery-copy-id-btn')?.addEventListener('click', () => {
      window.AppUtils.copyText(document.getElementById('recovery-uid-display').textContent, 'Unique ID copied!');
    });

    // New DM / New Group modal
    document.getElementById('chat-new-btn')?.addEventListener('click', () => {
      document.getElementById('new-chat-modal').classList.remove('hidden');
    });
    document.getElementById('new-dm-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = document.getElementById('new-dm-id-input');
      const err = document.getElementById('new-dm-error');
      err.classList.add('hidden');
      try {
        await startDmWithId(inp.value);
        inp.value = '';
        document.getElementById('new-chat-modal').classList.add('hidden');
      } catch (ex) {
        err.textContent = ex.message || 'Could not start chat.';
        err.classList.remove('hidden');
      }
    });
    document.getElementById('new-group-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('new-group-error');
      err.classList.add('hidden');
      try {
        await createGroupChat(
          document.getElementById('new-group-name-input').value,
          document.getElementById('new-group-emoji-input').value || '👥',
          document.getElementById('new-group-members-input').value
        );
        document.getElementById('new-group-name-input').value = '';
        document.getElementById('new-group-members-input').value = '';
        document.getElementById('new-chat-modal').classList.add('hidden');
      } catch (ex) {
        err.textContent = ex.message || 'Could not create group.';
        err.classList.remove('hidden');
      }
    });

    // Create Profile form in Portal
    document.getElementById('create-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('create-profile-submit');
      const err = document.getElementById('create-profile-error');
      err.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Generating E2EE Keys...';
      try {
        const res = await createNewProfile({
          displayName: document.getElementById('new-profile-name').value,
          avatarEmoji: document.getElementById('new-profile-emoji').value || '😎',
          avatarColor: document.getElementById('new-profile-color').value || '#00a884',
          customSecret: document.getElementById('new-profile-secret').value,
        });
        chatState.pendingSecretToSave = res.secretCode;
        document.getElementById('create-profile-modal').classList.add('hidden');
        document.getElementById('create-profile-form').reset();
        await enterChatView();
      } catch (ex) {
        err.textContent = ex.message || 'Failed to create profile.';
        err.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Secret Profile';
      }
    });

    document.getElementById('gen-custom-secret-btn')?.addEventListener('click', () => {
      document.getElementById('new-profile-secret').value = window.E2EE.generateSecretCode();
    });

    document.getElementById('open-create-profile-btn')?.addEventListener('click', () => {
      document.getElementById('new-profile-secret').value = window.E2EE.generateSecretCode();
      document.getElementById('create-profile-modal').classList.remove('hidden');
    });

    // Lightbox close
    document.getElementById('chat-lightbox-close')?.addEventListener('click', () => {
      document.getElementById('chat-lightbox-modal').classList.add('hidden');
      document.getElementById('chat-lightbox-img').src = '';
    });

    // Generic modal closers
    document.querySelectorAll('[data-close-modal]').forEach((b) => {
      b.addEventListener('click', () => {
        document.getElementById(b.dataset.closeModal)?.classList.add('hidden');
      });
    });
  }

  window.ChatApp = {
    bindEvents,
    loginWithSecretCode,
    enterChatView,
    clearSession,
    closeReelTheater,
    isLoggedIn: () => Boolean(chatState.session),
  };
})(window);
