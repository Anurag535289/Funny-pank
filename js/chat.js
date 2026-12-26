/* ============================================================
 * PrankSite v4 — Full WhatsApp Web/Mobile E2EE Chat Engine
 * Features:
 *   • Login via Secret Key, Email+Password, or Mobile+Passcode
 *   • Find friends by Unique ID (HP-...), Email, or Mobile Number
 *   • Multi-tab Rail: Chats, Status, Broadcasts, Calls, Reels, Settings
 *   • Filter Pills: All, Unread, Favorites, Groups, Channels, Archived
 *   • Rich messages: Markdown, Images, Videos, Docs, Voice (1x/1.5x/2x),
 *     Polls, Location, Contact Card, In-Chat Prank Cards, Inline Reels
 *   • Reply, Forward, Edit, Delete (Me/All), Pin, Star, React, Search
 *   • Chat Info Drawer: Group admins, invite codes, media/links/reels,
 *     disappearing timer, archive, mute, favorite, block, export
 *   • Watch Together synced Reels + WebRTC Voice/Video Calls
 *   • 4–6 digit App Lock PIN & Instant Panic Exit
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
    session: null,
    rooms: [],
    roomMeta: {},
    profilesCache: {},
    activeTab: 'chats',
    activeFilter: 'all',
    activeRoomId: null,
    activeMessages: [],
    onlineIds: new Set(),
    replyToMsg: null,
    editingMsgId: null,
    forwardingMsg: null,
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
    theaterReelList: [],
    theaterIndex: 0,
    lastActivity: Date.now(),
    autoLockTimer: null,
    infoTab: 'media',
  };

  function esc(s) { return window.AppUtils.escapeHtml(s); }
  function formatTime(ts) {
    if (!ts) return '';
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
  }
  function formatShortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toDateString() === new Date().toDateString()
      ? formatTime(ts)
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  /** Safe URL linkifier + WhatsApp markdown (*bold*, _italic_, ~strike~, `code`) */
  function formatMsgText(text) {
    const raw = String(text || '');
    const re = /(https?:\/\/[^\s<>"']+)/gi;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
      out += applyMarkdown(esc(raw.slice(last, m.index)));
      const cleanUrl = m[0].replace(/[.,!?;:)\]]+$/, '');
      const trail = m[0].slice(cleanUrl.length);
      const safeHref = esc(cleanUrl);
      out += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="wa-link">${safeHref}</a>${esc(trail)}`;
      last = m.index + m[0].length;
    }
    out += applyMarkdown(esc(raw.slice(last)));
    return out;
  }

  function applyMarkdown(escapedStr) {
    return escapedStr
      .replace(/`([^`]+)`/g, '<span class="wa-code">$1</span>')
      .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
      .replace(/_([^_\n]+)_/g, '<em>$1</em>')
      .replace(/~([^~\n]+)~/g, '<del>$1</del>');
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

  function clearSession() {
    window.StorageService.unsubscribeAll();
    window.WAExtras?.endCall?.(false);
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

  function resetAutoLock() { chatState.lastActivity = Date.now(); }
  function startAutoLockWatcher() {
    clearInterval(chatState.autoLockTimer);
    chatState.autoLockTimer = setInterval(() => {
      if (!chatState.session) return;
      const mins = Number(document.getElementById('chat-autolock-select')?.value || 0);
      if (mins > 0 && Date.now() - chatState.lastActivity > mins * 60 * 1000) {
        clearSession();
        window.AppUtils.switchView('prank');
        window.AppUtils.showToast('Chat auto-locked for privacy.', 'info');
      }
    }, 30000);
  }

  /* ---------------- MULTI-METHOD SIGNUP & LOGIN (3 INDEPENDENT SLOTS!) ----------------
   * Every account gets:
   *   • auth_hash derived from a standalone unique KEY-... (ALWAYS works in Key/Vault tab!)
   *   • encrypted_bundle.slots.key   -> wraps masterKey using KEY-...
   *   • encrypted_bundle.slots.email -> wraps masterKey using EMAIL:<email>::<password> (if email provided)
   *   • encrypted_bundle.slots.phone -> wraps masterKey using PHONE:<phone>::<password> (if phone provided)
   * Also 100% backward-compatible with older single-ciphertext profiles and auto-upgrades them!
   * ----------------------------------------------------------------------------------- */
  async function encryptFullBundle(masterKey, rawSlots, plainBundleObj) {
    const dataEnc = await window.E2EE.encryptJson(masterKey, plainBundleObj);
    return {
      v: 2,
      ciphertext: dataEnc.ciphertext,
      iv: dataEnc.iv,
      slots: rawSlots,
    };
  }

  async function buildWrappedSlot(deriveInput, rawMasterB64) {
    const { authHash, wrapKey } = await window.E2EE.deriveFromSecret(deriveInput);
    const wrapped = await window.E2EE.encryptJson(wrapKey, { rawMasterB64 });
    return { authHash, wrapped };
  }

  async function unwrapSlot(deriveInput, slotObj) {
    if (!slotObj?.ciphertext || !slotObj?.iv) return null;
    const { wrapKey } = await window.E2EE.deriveFromSecret(deriveInput);
    const decoded = await window.E2EE.decryptJson(wrapKey, slotObj.ciphertext, slotObj.iv);
    return window.E2EE.importSymmetricKey(decoded.rawMasterB64);
  }

  async function createNewProfile({ displayName, avatarEmoji, avatarColor, secretCode, email, phone, countryCode }) {
    if (!window.E2EE.isSupported()) throw new Error('Web Crypto is not supported in this browser.');
    const cleanName = String(displayName || '').trim().slice(0, 32);
    if (!cleanName) throw new Error('Please enter a display name.');

    const cleanEmail = email ? window.E2EE.normalizeEmail(email) : '';
    if (cleanEmail && !window.E2EE.isValidEmail(cleanEmail)) throw new Error('Please enter a valid Email ID.');
    const cleanPhone = phone ? window.E2EE.normalizePhone(countryCode || '+91', phone) : '';
    if (phone && !cleanPhone) throw new Error('Please enter a valid mobile number.');

    const userInputSecret = secretCode && secretCode.trim() ? secretCode.trim() : window.E2EE.generateSecretCode();
    const standaloneKey = userInputSecret; // Always usable directly in the Key/Vault tab!

    const emailHash = cleanEmail ? await window.E2EE.hashIdentifier('email', cleanEmail) : null;
    const phoneHash = cleanPhone ? await window.E2EE.hashIdentifier('phone', cleanPhone) : null;
    if (emailHash && (await window.StorageService.getProfileByEmailHash(emailHash))) {
      throw new Error('That Email ID is already registered. Please sign in.');
    }
    if (phoneHash && (await window.StorageService.getProfileByPhoneHash(phoneHash))) {
      throw new Error('That Mobile Number is already registered. Please sign in.');
    }

    // Generate a random 256-bit master key so Key, Email, and Mobile can ALL unwrap the exact same profile!
    const masterKey = await window.E2EE.generateSymmetricKey();
    const rawMasterB64 = await window.E2EE.exportSymmetricKey(masterKey);

    // Ensure auth_hash derived from standaloneKey is unique (if someone types a common password like "123456", give them a guaranteed-unique KEY-...)
    let effectiveKey = standaloneKey;
    let keySlot = await buildWrappedSlot(effectiveKey, rawMasterB64);
    const dupKey = await window.StorageService.getProfileByAuthHash(keySlot.authHash);
    if (dupKey) {
      if (!cleanEmail && !cleanPhone) {
        throw new Error('That secret key is already in use. Click "New Key" to generate a unique one.');
      }
      effectiveKey = window.E2EE.generateSecretCode();
      keySlot = await buildWrappedSlot(effectiveKey, rawMasterB64);
    }

    const slots = { key: keySlot.wrapped };
    if (cleanEmail) {
      slots.email = (await buildWrappedSlot(`EMAIL:${cleanEmail}::${userInputSecret}`, rawMasterB64)).wrapped;
    }
    if (cleanPhone) {
      slots.phone = (await buildWrappedSlot(`PHONE:${cleanPhone}::${userInputSecret}`, rawMasterB64)).wrapped;
    }

    const userId = window.E2EE.generateUserId();
    const keyPair = await window.E2EE.generateIdentityKeyPair();
    const now = Date.now();
    const privateBundle = {
      privateKeyJwk: keyPair.privateKeyJwk,
      contacts: [],
      starredIds: [],
      pinnedRooms: [],
      archivedRooms: [],
      mutedRooms: [],
      favoriteRooms: [],
      blockedIds: [],
      deletedForMe: [],
      settings: { bio: 'Hey there! I am using PrankChat.' },
    };
    const encryptedBundle = await encryptFullBundle(masterKey, slots, privateBundle);
    const curPrefs = window.WAExtras.getPrefs();

    const row = {
      user_id: userId,
      auth_hash: keySlot.authHash,
      display_name: cleanName,
      avatar_emoji: avatarEmoji || '😎',
      avatar_color: avatarColor || '#008069',
      avatar_url: '',
      bio: 'Hey there! I am using PrankChat.',
      email_hash: emailHash,
      phone_hash: phoneHash,
      email_display: cleanEmail,
      phone_display: cleanPhone,
      auth_uid: null,
      public_key_jwk: keyPair.publicKeyJwk,
      encrypted_bundle: encryptedBundle,
      privacy_settings: { lastSeen: 'everyone', readReceipts: true, showEmail: false, showPhone: false },
      theme_prefs: curPrefs,
      is_suspended: false,
      created_at: now,
      last_seen: now,
    };
    await window.StorageService.createProfile(row);
    hydrateSession(row, privateBundle, masterKey, keyPair.privateKey, effectiveKey, slots);
    return { userId, secretCode: effectiveKey, email: cleanEmail, phone: cleanPhone };
  }

  function hydrateSession(row, bundle, wrapKey, privateKey, secretCode, slots = null) {
    chatState.session = {
      userId: row.user_id,
      displayName: row.display_name,
      avatarEmoji: row.avatar_emoji || '😎',
      avatarColor: row.avatar_color || '#008069',
      avatarUrl: row.avatar_url || '',
      bio: bundle.settings?.bio || row.bio || 'Hey there! I am using PrankChat.',
      email: row.email_display || '',
      phone: row.phone_display || '',
      privacy: row.privacy_settings || { lastSeen: 'everyone', readReceipts: true, showEmail: false, showPhone: false },
      authHash: row.auth_hash,
      wrapKey,
      bundleSlots: slots || row.encrypted_bundle?.slots || null,
      privateKey,
      privateKeyJwk: bundle.privateKeyJwk,
      publicKeyJwk: row.public_key_jwk,
      secretCode,
      contacts: Array.isArray(bundle.contacts) ? bundle.contacts : [],
      starredIds: new Set(bundle.starredIds || []),
      pinnedRooms: new Set(bundle.pinnedRooms || []),
      archivedRooms: new Set(bundle.archivedRooms || []),
      mutedRooms: new Set(bundle.mutedRooms || []),
      favoriteRooms: new Set(bundle.favoriteRooms || []),
      blockedIds: new Set(bundle.blockedIds || []),
      deletedForMe: new Set(bundle.deletedForMe || []),
    };
    chatState.profilesCache[row.user_id] = row;
    if (row.theme_prefs && row.theme_prefs.prefsVersion >= 2) {
      window.WAExtras.applyPrefs(row.theme_prefs);
    }
  }

  /** Helper: unwraps either a v2 multi-slot profile or legacy v1/v4.1 single-key profile, and auto-upgrades legacy rows! */
  async function finalizeProfileUnlock(row, slotName, deriveInput, rawSecret, knownEmail = '', knownPhone = '') {
    if (!row) return false;
    if (row.is_suspended) throw new Error('This account has been suspended by the site admin.');

    const eb = row.encrypted_bundle || {};
    if (eb.v === 2 && eb.slots) {
      const slot = eb.slots[slotName];
      if (!slot) return false;
      let masterKey;
      try { masterKey = await unwrapSlot(deriveInput, slot); }
      catch { return false; }
      const bundle = await window.E2EE.decryptJson(masterKey, eb.ciphertext, eb.iv);
      const privateKey = await window.E2EE.importPrivateKey(bundle.privateKeyJwk);
      hydrateSession(row, bundle, masterKey, privateKey, rawSecret, eb.slots);
      window.StorageService.updateProfile(row.user_id, { last_seen: Date.now() }).catch(() => {});
      return true;
    }

    // Legacy single-wrap profile fallback -> decrypt & auto-upgrade to v2 3-slot format!
    const { wrapKey: oldWrap } = await window.E2EE.deriveFromSecret(deriveInput);
    let bundle;
    try { bundle = await window.E2EE.decryptJson(oldWrap, eb.ciphertext, eb.iv); }
    catch { return false; }
    const privateKey = await window.E2EE.importPrivateKey(bundle.privateKeyJwk);

    try {
      const masterKey = await window.E2EE.generateSymmetricKey();
      const rawMasterB64 = await window.E2EE.exportSymmetricKey(masterKey);
      let effectiveKey = rawSecret;
      let keySlot = await buildWrappedSlot(effectiveKey, rawMasterB64);
      const conflict = await window.StorageService.getProfileByAuthHash(keySlot.authHash);
      if (conflict && conflict.user_id !== row.user_id) {
        effectiveKey = window.E2EE.generateSecretCode();
        keySlot = await buildWrappedSlot(effectiveKey, rawMasterB64);
      }
      const slots = { key: keySlot.wrapped };
      const em = knownEmail || row.email_display || '';
      const ph = knownPhone || row.phone_display || '';
      if (em) slots.email = (await buildWrappedSlot(`EMAIL:${em}::${rawSecret}`, rawMasterB64)).wrapped;
      if (ph) slots.phone = (await buildWrappedSlot(`PHONE:${ph}::${rawSecret}`, rawMasterB64)).wrapped;

      const upgradedBundle = await encryptFullBundle(masterKey, slots, bundle);
      await window.StorageService.updateProfile(row.user_id, {
        auth_hash: keySlot.authHash,
        encrypted_bundle: upgradedBundle,
        last_seen: Date.now(),
      });
      row.auth_hash = keySlot.authHash;
      row.encrypted_bundle = upgradedBundle;
      hydrateSession(row, bundle, masterKey, privateKey, effectiveKey, slots);
      window.AppUtils.showToast('Account upgraded! Key, Email & Mobile logins now all work.', 'success');
      return true;
    } catch {
      hydrateSession(row, bundle, oldWrap, privateKey, rawSecret, null);
      window.StorageService.updateProfile(row.user_id, { last_seen: Date.now() }).catch(() => {});
      return true;
    }
  }

  async function findOrMigrateByAuthHash(deriveInput) {
    const { authHash } = await window.E2EE.deriveFromSecret(deriveInput);
    let row = await window.StorageService.getProfileByAuthHash(authHash);
    if (!row && window.StorageService.isChatCloudReady()) {
      const localRow = await window.StorageService.getLocalProfileByAuthHash(authHash);
      if (localRow) {
        try {
          await window.StorageService.createProfile(localRow);
          row = localRow;
          window.AppUtils.showToast('Synced your previous account to the cloud!', 'success');
        } catch { row = localRow; }
      }
    }
    return row;
  }

  async function loginWithSecretCode(secretCode) {
    const clean = String(secretCode || '').trim().replace(/\s+/g, '');
    if (clean.length < 6) return false;
    // 1. Primary lookup: bare standalone Key (new v2 accounts & key-only accounts)
    let row = await findOrMigrateByAuthHash(clean);
    if (row) return finalizeProfileUnlock(row, 'key', clean, clean);
    return false;
  }

  async function loginWithEmail(email, password) {
    const em = window.E2EE.normalizeEmail(email);
    if (!window.E2EE.isValidEmail(em)) throw new Error('Enter a valid Email ID.');
    if (!password || password.length < 6) throw new Error('Enter your password (min 6 characters).');
    // 1. v2 multi-slot lookup by email_hash
    const eh = await window.E2EE.hashIdentifier('email', em);
    let row = await window.StorageService.getProfileByEmailHash(eh);
    if (row && (await finalizeProfileUnlock(row, 'email', `EMAIL:${em}::${password}`, password, em, ''))) {
      return true;
    }
    // 2. Fallback: legacy single-salt auth_hash lookup
    row = await findOrMigrateByAuthHash(`EMAIL:${em}::${password}`);
    if (row && (await finalizeProfileUnlock(row, 'email', `EMAIL:${em}::${password}`, password, em, ''))) {
      return true;
    }
    throw new Error('No account matched that Email ID and password. Double-check spelling or create a new account.');
  }

  async function loginWithPhone(countryCode, phone, password) {
    const ph = window.E2EE.normalizePhone(countryCode, phone);
    if (!ph) throw new Error('Enter a valid mobile number.');
    if (!password || password.length < 6) throw new Error('Enter your passcode (min 6 characters).');
    // 1. v2 multi-slot lookup by phone_hash
    const pHash = await window.E2EE.hashIdentifier('phone', ph);
    let row = await window.StorageService.getProfileByPhoneHash(pHash);
    if (row && (await finalizeProfileUnlock(row, 'phone', `PHONE:${ph}::${password}`, password, '', ph))) {
      return true;
    }
    // 2. Fallback: legacy single-salt auth_hash lookup
    row = await findOrMigrateByAuthHash(`PHONE:${ph}::${password}`);
    if (row && (await finalizeProfileUnlock(row, 'phone', `PHONE:${ph}::${password}`, password, '', ph))) {
      return true;
    }
    throw new Error('No account matched that Mobile Number and passcode. Double-check country code (+91) or passcode.');
  }

  async function saveEncryptedBundle() {
    const s = chatState.session;
    if (!s) return;
    const bundle = {
      privateKeyJwk: s.privateKeyJwk,
      contacts: s.contacts,
      starredIds: Array.from(s.starredIds),
      pinnedRooms: Array.from(s.pinnedRooms),
      archivedRooms: Array.from(s.archivedRooms),
      mutedRooms: Array.from(s.mutedRooms),
      favoriteRooms: Array.from(s.favoriteRooms),
      blockedIds: Array.from(s.blockedIds),
      deletedForMe: Array.from(s.deletedForMe),
      settings: { bio: s.bio },
    };
    const encryptedBundle = s.bundleSlots
      ? await encryptFullBundle(s.wrapKey, s.bundleSlots, bundle)
      : await window.E2EE.encryptJson(s.wrapKey, bundle);
    await window.StorageService.updateProfile(s.userId, {
      display_name: s.displayName,
      avatar_emoji: s.avatarEmoji,
      avatar_color: s.avatarColor,
      avatar_url: s.avatarUrl,
      bio: s.bio,
      privacy_settings: s.privacy,
      encrypted_bundle: encryptedBundle,
      last_seen: Date.now(),
    });
  }

  async function saveThemePrefs(p) {
    if (!chatState.session) return;
    await window.StorageService.updateProfile(chatState.session.userId, { theme_prefs: p }).catch(() => {});
  }

  /* ---------------- ENTER CHAT SHELL & TABS ---------------- */
  async function enterChatView() {
    if (!chatState.session) return;
    const s = chatState.session;

    // Optional App Lock PIN gate
    const lockPin = window.WAExtras.getPrefs().lockPin;
    if (lockPin) {
      const ok = await promptLockPin(lockPin);
      if (!ok) { clearSession(); window.AppUtils.switchView('prank'); return; }
    }

    window.AppUtils.switchView('chat');
    window.WAExtras.applyPrefs();
    renderMyProfileUI();

    const badge = document.getElementById('chat-sync-badge');
    const v3Ready = window.StorageService.isChatCloudReady();
    if (badge) {
      badge.textContent = v3Ready ? '🔒 Live' : '🔒 Local';
      badge.className = v3Ready
        ? 'text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
        : 'text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 bg-amber-500/20 text-amber-300 border border-amber-500/30';
    }
    document.getElementById('chat-local-banner')?.classList.toggle('hidden', v3Ready);

    switchMainTab('chats');
    setMobilePane('sidebar');

    window.StorageService.subscribePresence(s.userId, (ids) => {
      chatState.onlineIds = ids;
      renderRoomsList();
      updateActiveHeaderStatus();
    });
    window.StorageService.subscribeRoomsUpdates(async (payload) => {
      if (payload?.table === 'chat_rooms') await refreshRooms();
      else if (payload?.table === 'chat_messages' && payload.new?.room_id !== chatState.activeRoomId) {
        const rid = payload.new.room_id;
        const sender = payload.new.sender_id;
        if (sender !== s.userId && chatState.roomMeta[rid] && !s.mutedRooms.has(rid)) {
          chatState.roomMeta[rid].unread = (chatState.roomMeta[rid].unread || 0) + 1;
          window.WAExtras?.notifyMessage?.({
            senderName: chatState.roomMeta[rid].name || 'New Message',
            preview: 'Sent an encrypted message',
            roomId: rid,
          });
        }
        await refreshRooms();
      }
    });
    window.StorageService.subscribeUserSignals(s.userId, {
      onCallSignal: (p) => window.WAExtras.handleIncomingCallSignal(p),
      onWatchEvent: (p) => window.WAExtras.handleIncomingWatchEvent(p),
    });

    await refreshRooms();
    startAutoLockWatcher();

    if (chatState.pendingSecretToSave) {
      showRecoveryModal(chatState.pendingSecretToSave);
      chatState.pendingSecretToSave = null;
    }
  }

  function promptLockPin(expected) {
    return new Promise((resolve) => {
      const modal = document.getElementById('app-lock-modal');
      const inp = document.getElementById('app-lock-input');
      const err = document.getElementById('app-lock-error');
      inp.value = ''; err.classList.add('hidden'); modal.classList.remove('hidden');
      setTimeout(() => inp.focus(), 60);
      document.getElementById('app-lock-form').onsubmit = (e) => {
        e.preventDefault();
        if (inp.value.trim() === expected) { modal.classList.add('hidden'); resolve(true); }
        else { err.textContent = 'Wrong PIN.'; err.classList.remove('hidden'); inp.value = ''; }
      };
      document.getElementById('app-lock-cancel').onclick = () => { modal.classList.add('hidden'); resolve(false); };
    });
  }

  function renderMyProfileUI() {
    const s = chatState.session;
    if (!s) return;
    const av = document.getElementById('chat-my-avatar');
    if (s.avatarUrl) {
      av.innerHTML = `<img src="${esc(s.avatarUrl)}" class="w-full h-full rounded-full object-cover" />`;
    } else {
      av.textContent = s.avatarEmoji;
      av.style.background = s.avatarColor;
    }
    document.getElementById('chat-my-name').textContent = s.displayName;
    document.getElementById('chat-my-id').textContent = s.userId;

    // Fill settings profile fields
    const sn = document.getElementById('set-profile-name');
    const sb = document.getElementById('set-profile-bio');
    const se = document.getElementById('set-profile-emoji');
    const ls = document.getElementById('set-privacy-lastseen');
    const rr = document.getElementById('set-privacy-read');
    if (sn) sn.value = s.displayName;
    if (sb) sb.value = s.bio;
    if (se) se.value = s.avatarEmoji;
    if (ls) ls.value = s.privacy.lastSeen || 'everyone';
    if (rr) rr.checked = s.privacy.readReceipts !== false;
  }

  function switchMainTab(tab) {
    chatState.activeTab = tab;
    const isFullStage = tab === 'reels';
    document.getElementById('chat-sidebar')?.classList.toggle('hidden', isFullStage && window.innerWidth >= 768);
    document.getElementById('chat-main')?.classList.toggle('hidden', isFullStage || (window.innerWidth < 768 && tab !== 'chats'));
    document.getElementById('chat-reels-stage-view')?.classList.toggle('hidden', !isFullStage);

    ['chats', 'status', 'broadcasts', 'calls', 'settings'].forEach((t) => {
      document.getElementById(`sb-tab-${t}`)?.classList.toggle('hidden', t !== tab);
    });

    document.querySelectorAll('.rail-btn, .mob-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.waTab === tab);
    });

    if (tab !== 'reels') {
      if (window.innerWidth < 768) {
        document.getElementById('chat-sidebar').classList.remove('hidden');
        document.getElementById('chat-main').classList.add('hidden');
      }
    }

    const uid = chatState.session?.userId;
    if (tab === 'status' && uid) window.WAExtras.loadStatuses(uid);
    if (tab === 'broadcasts' && uid) window.WAExtras.loadBroadcasts(uid);
    if (tab === 'calls' && uid) window.WAExtras.loadCalls(uid);
    if (tab === 'reels') window.WAExtras.loadAllReelsFeed();
  }

  function setMobilePane(pane) {
    if (window.innerWidth >= 768) return;
    if (chatState.activeTab === 'reels') return;
    document.getElementById('chat-sidebar').classList.toggle('hidden', pane !== 'sidebar');
    document.getElementById('chat-main').classList.toggle('hidden', pane === 'sidebar');
    document.getElementById('wa-mobile-nav').classList.toggle('hidden', pane === 'chat');
  }

  /* ---------------- ROOM KEY RESOLUTION & LIST ---------------- */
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
        ...prev, name: peer?.display_name || peerId, emoji: peer?.avatar_emoji || '🙂',
        avatarUrl: peer?.avatar_url || '', color: peer?.avatar_color || '#008069',
        peerId, peerProfile: peer, aesKey, roomType: 'dm',
        pinned: s.pinnedRooms.has(room.room_id), archived: s.archivedRooms.has(room.room_id),
        muted: s.mutedRooms.has(room.room_id), favorite: s.favoriteRooms.has(room.room_id),
      };
    } else {
      let aesKey = prev.aesKey || null;
      let groupName = prev.name || (room.room_type === 'channel' ? 'Channel' : 'Group Chat');
      let groupEmoji = prev.emoji || (room.room_type === 'channel' ? '📣' : '👥');
      let desc = prev.desc || '';
      try {
        const myWrap = room.wrapped_keys?.[s.userId];
        if (!aesKey && myWrap?.wrappedBy && myWrap?.ciphertext) {
          const sp = await fetchProfileCached(myWrap.wrappedBy);
          if (sp?.public_key_jwk) {
            const pk = await window.E2EE.deriveSharedKey(s.privateKey, sp.public_key_jwk, `GRP_WRAP:${room.room_id}`);
            const unwrapped = await window.E2EE.decryptJson(pk, myWrap.ciphertext, myWrap.iv);
            aesKey = await window.E2EE.importSymmetricKey(unwrapped.rawKeyB64);
          }
        }
        if (aesKey && room.encrypted_meta?.ciphertext) {
          const meta = await window.E2EE.decryptJson(aesKey, room.encrypted_meta.ciphertext, room.encrypted_meta.iv);
          groupName = meta.name || groupName;
          groupEmoji = meta.emoji || groupEmoji;
          desc = meta.desc || '';
        }
      } catch { /* ignore */ }
      chatState.roomMeta[room.room_id] = {
        ...prev, name: groupName, emoji: groupEmoji, desc, color: room.room_type === 'channel' ? '#7c3aed' : '#4f46e5',
        aesKey, roomType: room.room_type, isAnnouncement: Boolean(room.is_announcement || room.room_type === 'channel'),
        pinned: s.pinnedRooms.has(room.room_id), archived: s.archivedRooms.has(room.room_id),
        muted: s.mutedRooms.has(room.room_id), favorite: s.favoriteRooms.has(room.room_id),
      };
    }
    return chatState.roomMeta[room.room_id];
  }

  async function refreshRooms() {
    if (!chatState.session) return;
    const rooms = await window.StorageService.getRoomsForUser(chatState.session.userId);
    chatState.rooms = rooms;
    await Promise.all(rooms.map((r) => resolveRoomMeta(r)));

    await Promise.all(rooms.map(async (r) => {
      const meta = chatState.roomMeta[r.room_id];
      if (!meta?.aesKey) return;
      try {
        const msgs = await window.StorageService.getMessages(r.room_id, 60);
        if (msgs.length) {
          const last = msgs[msgs.length - 1];
          meta.lastTs = last.created_at;
          if (last.deleted_for_all) meta.lastPreview = '🚫 Message deleted';
          else {
            const p = await window.E2EE.decryptJson(meta.aesKey, last.ciphertext, last.iv);
            meta.lastPreview = previewFromPayload(last.msg_type, p);
          }
        } else {
          meta.lastPreview = '🔒 End-to-end encrypted';
          meta.lastTs = r.updated_at || r.created_at;
        }
      } catch { meta.lastPreview = '🔒 Encrypted message'; }
    }));
    renderRoomsList();
  }

  function previewFromPayload(type, p) {
    if (type === 'image') return '📷 Photo';
    if (type === 'video') return '🎥 Video';
    if (type === 'audio') return '🎤 Voice note';
    if (type === 'doc') return `📄 ${p.fileName || 'Document'}`;
    if (type === 'poll') return `📊 Poll: ${p.question || ''}`;
    if (type === 'location') return '📍 Location pin';
    if (type === 'contact') return `👤 Contact: ${p.name || ''}`;
    if (type === 'prank') return `🎉 Prank card: ${p.title || ''}`;
    if (p.text && window.ReelParser.findFirstInText(p.text)) return '🎬 Reel / Short';
    return p.text || 'Message';
  }

  function renderRoomsList() {
    const listEl = document.getElementById('chat-rooms-list');
    if (!listEl || !chatState.session) return;
    const totalUnread = chatState.rooms.reduce((sum, r) => sum + (chatState.roomMeta[r.room_id]?.unread || 0), 0);
    window.WAExtras?.updateUnreadBadges?.(totalUnread);
    const q = chatState.sidebarSearch.trim().toLowerCase();
    const filter = chatState.activeFilter;

    let items = chatState.rooms.filter((r) => {
      const m = chatState.roomMeta[r.room_id] || {};
      if (filter === 'archived') return Boolean(m.archived);
      if (m.archived) return false;
      if (filter === 'unread') return (m.unread || 0) > 0;
      if (filter === 'favorites') return Boolean(m.favorite);
      if (filter === 'groups') return m.roomType === 'group';
      if (filter === 'channels') return m.roomType === 'channel';
      return true;
    }).filter((r) => {
      if (!q) return true;
      const m = chatState.roomMeta[r.room_id] || {};
      return (m.name || '').toLowerCase().includes(q) || (m.lastPreview || '').toLowerCase().includes(q);
    });

    items.sort((a, b) => {
      const ma = chatState.roomMeta[a.room_id] || {};
      const mb = chatState.roomMeta[b.room_id] || {};
      if (Boolean(ma.pinned) !== Boolean(mb.pinned)) return ma.pinned ? -1 : 1;
      return (mb.lastTs || b.updated_at || 0) - (ma.lastTs || a.updated_at || 0);
    });

    if (!items.length) {
      listEl.innerHTML = `<div class="p-8 text-center text-xs wa-muted"><div class="text-3xl mb-2">💬</div><p class="font-semibold">No chats in this filter</p><p class="mt-1">Tap <strong>+ New</strong> to message someone by Unique ID, Email, or Mobile Number!</p></div>`;
      return;
    }

    listEl.innerHTML = '';
    items.forEach((r) => {
      const m = chatState.roomMeta[r.room_id] || {};
      const isActive = r.room_id === chatState.activeRoomId;
      const isOnline = m.roomType === 'dm' && m.peerId && chatState.onlineIds.has(m.peerId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `w-full px-3.5 py-3 flex items-center gap-3 text-left transition border-b wa-border ${isActive ? 'wa-active-row' : 'wa-hover'}`;
      const avatarInner = m.avatarUrl ? `<img src="${esc(m.avatarUrl)}" class="w-full h-full rounded-full object-cover" />` : esc(m.emoji || '🙂');
      btn.innerHTML = `
        <div class="relative w-12 h-12 rounded-full flex items-center justify-center text-xl shrink-0" style="background:${esc(m.color)}">
          ${avatarInner}
          ${isOnline ? '<span class="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#111b21]"></span>' : ''}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-sm truncate">${m.pinned ? '📌 ' : ''}${m.favorite ? '⭐ ' : ''}${esc(m.name)}</span>
            <span class="text-[11px] wa-muted shrink-0">${esc(formatShortDate(m.lastTs || r.updated_at))}</span>
          </div>
          <div class="flex items-center justify-between gap-2 mt-0.5">
            <span class="text-xs wa-muted truncate">${m.muted ? '🔇 ' : ''}${esc(m.lastPreview || '🔒 Encrypted')}</span>
            ${m.unread ? `<span class="min-w-[20px] h-[20px] px-1.5 rounded-full wa-accent-bg text-[10px] font-black flex items-center justify-center">${m.unread}</span>` : ''}
          </div>
        </div>
      `;
      btn.onclick = () => openRoom(r.room_id);
      listEl.appendChild(btn);
    });
  }

  /* ---------------- START DM / GROUP / CHANNEL / BROADCAST ---------------- */
  async function startDmByQuery(query) {
    const s = chatState.session;
    const peer = await window.StorageService.findFriendByQuery(query);
    if (!peer) throw new Error(`No user found for "${query}". Ask them to share their HP-ID, Email, or Mobile.`);
    if (peer.user_id === s.userId) throw new Error('That is your own account!');
    if (s.blockedIds.has(peer.user_id)) throw new Error('You blocked this user. Unblock from Chat Info first.');

    const roomId = window.E2EE.getDmRoomId(s.userId, peer.user_id);
    let room = await window.StorageService.getRoom(roomId);
    if (!room) {
      const now = Date.now();
      room = { room_id: roomId, room_type: 'dm', members: [s.userId, peer.user_id].sort(), admins: [], disappearing_secs: 0, encrypted_meta: {}, wrapped_keys: {}, created_by: s.userId, created_at: now, updated_at: now };
      await window.StorageService.upsertRoom(room);
    }
    if (!s.contacts.some((c) => c.userId === peer.user_id)) {
      s.contacts.push({ userId: peer.user_id, name: peer.display_name, addedAt: Date.now() });
      saveEncryptedBundle().catch(() => {});
    }
    chatState.profilesCache[peer.user_id] = peer;
    await refreshRooms();
    await openRoom(roomId);
  }

  async function createGroupOrChannel({ name, emoji, desc, membersRaw, isChannel }) {
    const s = chatState.session;
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!cleanName) throw new Error('Please enter a name.');
    const tokens = String(membersRaw || '').split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
    const roomId = window.E2EE.generateRoomId(isChannel ? 'chn' : 'grp');
    const groupKey = await window.E2EE.generateSymmetricKey();
    const rawKeyB64 = await window.E2EE.exportSymmetricKey(groupKey);
    const members = [s.userId];
    const wrappedKeys = {};

    const selfWrap = await window.E2EE.deriveSharedKey(s.privateKey, s.publicKeyJwk, `GRP_WRAP:${roomId}`);
    wrappedKeys[s.userId] = { wrappedBy: s.userId, ...(await window.E2EE.encryptJson(selfWrap, { rawKeyB64 })) };

    for (const t of tokens) {
      const p = await window.StorageService.findFriendByQuery(t);
      if (!p?.public_key_jwk || p.user_id === s.userId || members.includes(p.user_id)) continue;
      const pk = await window.E2EE.deriveSharedKey(s.privateKey, p.public_key_jwk, `GRP_WRAP:${roomId}`);
      wrappedKeys[p.user_id] = { wrappedBy: s.userId, ...(await window.E2EE.encryptJson(pk, { rawKeyB64 })) };
      members.push(p.user_id);
      chatState.profilesCache[p.user_id] = p;
    }

    const encryptedMeta = await window.E2EE.encryptJson(groupKey, { name: cleanName, emoji: emoji || (isChannel ? '📣' : '👥'), desc: desc || '' });
    const now = Date.now();
    await window.StorageService.upsertRoom({
      room_id: roomId, room_type: isChannel ? 'channel' : 'group', members, admins: [s.userId],
      invite_code: window.E2EE.generateInviteCode(), is_announcement: Boolean(isChannel), disappearing_secs: 0,
      encrypted_meta: encryptedMeta, wrapped_keys: wrappedKeys, created_by: s.userId, created_at: now, updated_at: now,
    });
    await refreshRooms();
    await openRoom(roomId);
  }

  async function sendBroadcastMessage(recipientIds, text) {
    const s = chatState.session;
    let count = 0;
    for (const uid of recipientIds) {
      try {
        const peer = await fetchProfileCached(uid);
        if (!peer?.public_key_jwk) continue;
        const roomId = window.E2EE.getDmRoomId(s.userId, uid);
        let room = await window.StorageService.getRoom(roomId);
        if (!room) {
          const now = Date.now();
          room = { room_id: roomId, room_type: 'dm', members: [s.userId, uid].sort(), admins: [], disappearing_secs: 0, encrypted_meta: {}, wrapped_keys: {}, created_by: s.userId, created_at: now, updated_at: now };
          await window.StorageService.upsertRoom(room);
        }
        const aesKey = await window.E2EE.deriveSharedKey(s.privateKey, peer.public_key_jwk, `DM:${roomId}`);
        const encPayload = await window.E2EE.encryptJson(aesKey, { text });
        await window.StorageService.insertMessage({
          id: window.E2EE.generateMsgId(), room_id: roomId, sender_id: s.userId, msg_type: 'text',
          ciphertext: encPayload.ciphertext, iv: encPayload.iv, reactions: {}, read_by: [s.userId], deleted_for_all: false, created_at: Date.now(),
        });
        count++;
      } catch { /* continue */ }
    }
    await refreshRooms();
    return count;
  }

  /* ---------------- OPEN ACTIVE ROOM ---------------- */
  async function openRoom(roomId) {
    resetAutoLock();
    const room = chatState.rooms.find((r) => r.room_id === roomId) || await window.StorageService.getRoom(roomId);
    if (!room) return;
    if (!chatState.rooms.some((r) => r.room_id === roomId)) chatState.rooms.unshift(room);

    switchMainTab('chats');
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
    const av = document.getElementById('chat-active-avatar');
    if (meta.avatarUrl) av.innerHTML = `<img src="${esc(meta.avatarUrl)}" class="w-full h-full rounded-full object-cover" />`;
    else { av.textContent = meta.emoji || '🙂'; av.style.background = meta.color; }
    document.getElementById('chat-active-name').textContent = meta.name || roomId;

    const isDm = meta.roomType === 'dm';
    document.getElementById('chat-voice-call-btn').classList.toggle('hidden', !isDm);
    document.getElementById('chat-video-call-btn').classList.toggle('hidden', !isDm);
    document.getElementById('chat-verify-btn').classList.toggle('hidden', !isDm);

    // Channel read-only enforcement for non-admins
    const isAdmin = (room.admins || [room.created_by]).includes(chatState.session.userId);
    const readOnlyChannel = meta.isAnnouncement && !isAdmin;
    document.getElementById('chat-compose-wrap').classList.toggle('hidden', readOnlyChannel);
    document.getElementById('chat-channel-readonly-bar').classList.toggle('hidden', !readOnlyChannel);

    updateActiveHeaderStatus();
    renderRoomsList();
    setMobilePane('chat');
    await loadAndDecryptMessages(roomId);

    window.StorageService.subscribeRoom(roomId, {
      onMessage: async (row) => {
        if (row.room_id !== chatState.activeRoomId) return;
        if (chatState.activeMessages.some((m) => m.id === row.id)) return;
        const dec = await decryptMessageRow(row, meta.aesKey);
        if (dec) {
          chatState.activeMessages.push(dec);
          renderMessages(true);
          if (dec.sender_id !== chatState.session.userId && chatState.session.privacy.readReceipts !== false) {
            markMessageRead(row);
          }
        }
      },
      onMessageUpdate: async (row) => {
        const idx = chatState.activeMessages.findIndex((m) => m.id === row.id);
        if (idx === -1) return;
        const dec = await decryptMessageRow(row, meta.aesKey);
        if (dec) { chatState.activeMessages[idx] = dec; renderMessages(false); }
      },
      onTyping: (p) => {
        if (!p || p.userId === chatState.session.userId) return;
        const el = document.getElementById('chat-typing-indicator');
        if (p.isTyping) {
          el.textContent = `${p.displayName || 'Friend'} is typing...`;
          el.classList.remove('hidden');
          clearTimeout(chatState.peerTypingTimers[p.userId]);
          chatState.peerTypingTimers[p.userId] = setTimeout(() => el.classList.add('hidden'), 3200);
        } else el.classList.add('hidden');
      },
    });
  }

  function updateActiveHeaderStatus() {
    const el = document.getElementById('chat-active-status');
    const room = chatState.rooms.find((r) => r.room_id === chatState.activeRoomId);
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!el || !room || !meta) return;
    if (meta.roomType === 'dm') {
      const online = meta.peerId && chatState.onlineIds.has(meta.peerId);
      const disp = room.disappearing_secs ? ` • ⏱ ${room.disappearing_secs / 86400}d` : '';
      el.textContent = (online ? '● Online' : `ID: ${meta.peerId}`) + disp;
      el.className = online ? 'text-[11px] text-emerald-400 font-semibold truncate' : 'text-[11px] wa-muted truncate';
    } else {
      el.textContent = `${(room.members || []).length} members • ${meta.isAnnouncement ? 'Channel' : 'E2EE Group'}`;
      el.className = 'text-[11px] wa-muted truncate';
    }
  }

  async function decryptMessageRow(row, aesKey) {
    if (!aesKey) return null;
    try {
      let payload = { text: '' };
      if (!row.deleted_for_all && row.ciphertext) {
        payload = await window.E2EE.decryptJson(aesKey, row.ciphertext, row.iv);
      }
      let mediaUrl = null;
      if (row.media_path && row.media_iv && !row.deleted_for_all) {
        const buf = await window.StorageService.downloadEncryptedMedia(row.media_path);
        if (buf) mediaUrl = trackMediaUrl(await window.E2EE.decryptToBlob(aesKey, buf, row.media_iv, row.media_mime));
      }
      return {
        ...row, ...payload, text: payload.text || '', mediaUrl,
        reel: row.deleted_for_all ? null : window.ReelParser.findFirstInText(payload.text || ''),
      };
    } catch { return { ...row, text: '🔒 Unable to decrypt', failed: true }; }
  }

  async function loadAndDecryptMessages(roomId) {
    const meta = chatState.roomMeta[roomId];
    const box = document.getElementById('chat-messages-scroll');
    box.innerHTML = `<div class="text-center text-xs wa-muted py-8">Decrypting messages locally...</div>`;
    const rows = await window.StorageService.getMessages(roomId, 250);
    chatState.activeMessages = (await Promise.all(rows.map((r) => decryptMessageRow(r, meta?.aesKey)))).filter(Boolean);
    renderMessages(true);
    rows.forEach((r) => {
      if (r.sender_id !== chatState.session.userId && chatState.session.privacy.readReceipts !== false && !(r.read_by || []).includes(chatState.session.userId)) {
        markMessageRead(r);
      }
    });
  }

  function markMessageRead(row) {
    const readBy = Array.from(new Set([...(row.read_by || []), chatState.session.userId]));
    window.StorageService.updateMessage(row.id, { read_by: readBy }).catch(() => {});
  }

  /* ---------------- RENDER MESSAGES (ALL RICH TYPES) ---------------- */
  function renderMessages(scrollBottom = true) {
    const container = document.getElementById('chat-messages-scroll');
    if (!container || !chatState.session) return;
    const myId = chatState.session.userId;
    const meta = chatState.roomMeta[chatState.activeRoomId] || {};
    const q = chatState.searchQuery.trim().toLowerCase();

    // Pinned message banner
    const pinned = chatState.activeMessages.filter((m) => m.pinned_at && !m.deleted_for_all).sort((a, b) => b.pinned_at - a.pinned_at)[0];
    const pinBar = document.getElementById('chat-pinned-banner');
    if (pinBar) {
      if (pinned) {
        pinBar.classList.remove('hidden');
        document.getElementById('chat-pinned-text').textContent = previewFromPayload(pinned.msg_type, pinned);
        pinBar.onclick = () => document.getElementById(`msg-el-${pinned.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else pinBar.classList.add('hidden');
    }

    const reelCount = chatState.activeMessages.filter((m) => m.reel).length;
    const rb = document.getElementById('chat-reels-count');
    if (rb) { rb.textContent = String(reelCount); rb.classList.toggle('hidden', reelCount === 0); }

    const list = chatState.activeMessages
      .filter((m) => !chatState.session.deletedForMe.has(m.id))
      .filter((m) => !q || (m.text || m.question || m.fileName || '').toLowerCase().includes(q));

    container.innerHTML = `<div class="mx-auto max-w-md my-2 px-3 py-1.5 rounded-xl wa-pill-bg text-[11px] wa-muted text-center">🔒 End-to-end encrypted. No one outside this chat can read or listen to your messages.</div>`;
    if (!list.length) {
      container.innerHTML += `<div class="text-center text-xs wa-muted py-10">${q ? 'No matching messages.' : 'Say hello, send a Poll, or paste an Instagram Reel / YouTube Short link!'}</div>`;
      return;
    }

    let lastDate = '';
    list.forEach((m) => {
      const ds = new Date(m.created_at).toDateString();
      if (ds !== lastDate) {
        lastDate = ds;
        const pill = document.createElement('div');
        pill.className = 'flex justify-center my-3';
        pill.innerHTML = `<span class="px-3 py-1 rounded-lg wa-pill-bg text-[11px] font-medium wa-muted">${esc(new Date(m.created_at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`;
        container.appendChild(pill);
      }

      const isMine = m.sender_id === myId;
      const isStarred = chatState.session.starredIds.has(m.id);
      const replyObj = m.reply_to ? chatState.activeMessages.find((x) => x.id === m.reply_to) : null;
      const rowEl = document.createElement('div');
      rowEl.id = `msg-el-${m.id}`;
      rowEl.className = `msg-row flex ${isMine ? 'justify-end' : 'justify-start'} mb-2 px-2 sm:px-4`;

      const otherRead = (m.read_by || []).some((id) => id !== myId);
      const tickHtml = isMine && !m.deleted_for_all
        ? `<span class="${otherRead ? 'text-sky-400 font-bold' : 'opacity-65'} text-[11px]">✓✓</span>`
        : '';

      const senderHtml = !isMine && meta.roomType !== 'dm'
        ? `<div class="text-[11px] font-bold wa-accent-text mb-0.5">${esc(chatState.profilesCache[m.sender_id]?.display_name || m.sender_id)}</div>`
        : '';
      const fwdHtml = m.forwarded_from ? `<div class="text-[10px] italic opacity-70 mb-0.5">↪ Forwarded</div>` : '';
      const replyHtml = replyObj ? `<button type="button" data-jump-id="${esc(replyObj.id)}" class="jump-reply-btn w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/20 border-l-4 border-emerald-400 text-[11px] truncate block"><span class="font-bold text-emerald-400">${replyObj.sender_id === myId ? 'You' : esc(chatState.profilesCache[replyObj.sender_id]?.display_name || replyObj.sender_id)}</span><br/><span class="opacity-80">${esc(previewFromPayload(replyObj.msg_type, replyObj).slice(0, 65))}</span></button>` : '';

      let bodyHtml = '';
      if (m.deleted_for_all) {
        bodyHtml = `<p class="italic opacity-60 text-sm">🚫 This message was deleted</p>`;
      } else if (m.msg_type === 'poll') {
        const opts = m.options || [];
        const votes = m.poll_votes || {};
        const totalVotes = Object.values(votes).reduce((a, arr) => a + (arr?.length || 0), 0);
        bodyHtml = `<div class="min-w-[230px]"><p class="font-bold text-sm mb-2">📊 ${esc(m.question)}</p>${opts.map((o, i) => {
          const vArr = votes[String(i)] || [];
          const pct = totalVotes ? Math.round((vArr.length / totalVotes) * 100) : 0;
          const voted = vArr.includes(myId);
          return `<button type="button" class="poll-vote-btn w-full text-left mb-1.5 p-2 rounded-lg bg-black/15 hover:bg-black/25 transition" data-msg-id="${esc(m.id)}" data-opt="${i}">
            <div class="flex justify-between text-xs font-semibold"><span>${voted ? '✅ ' : ''}${esc(o)}</span><span>${vArr.length}</span></div>
            <div class="w-full h-1.5 rounded-full bg-black/20 mt-1 overflow-hidden"><div class="h-full wa-accent-bg" style="width:${pct}%"></div></div>
          </button>`;
        }).join('')}<p class="text-[10px] opacity-65">${totalVotes} vote(s)</p></div>`;
      } else if (m.msg_type === 'location') {
        bodyHtml = `<a href="https://maps.google.com/?q=${encodeURIComponent(`${m.lat},${m.lng}`)}" target="_blank" rel="noopener" class="block p-3 rounded-xl bg-black/20 min-w-[210px] hover:bg-black/30 transition"><p class="font-bold text-sm">📍 ${esc(m.label || 'Shared Location')}</p><p class="text-[11px] opacity-75 mt-0.5 font-mono">${Number(m.lat).toFixed(4)}, ${Number(m.lng).toFixed(4)} ↗</p></a>`;
      } else if (m.msg_type === 'contact') {
        bodyHtml = `<div class="p-3 rounded-xl bg-black/20 min-w-[210px] flex items-center justify-between gap-3"><div><p class="font-bold text-sm">👤 ${esc(m.name)}</p><p class="text-[11px] font-mono opacity-80">${esc(m.userId)}</p></div><button type="button" class="contact-card-dm px-3 py-1 rounded-lg wa-accent-bg text-[11px] font-bold" data-uid="${esc(m.userId)}">Chat</button></div>`;
      } else if (m.msg_type === 'prank') {
        bodyHtml = `<button type="button" class="chat-prank-trigger block p-3.5 rounded-xl bg-gradient-to-br from-orange-500/80 to-pink-600/80 text-white text-left min-w-[210px] hover:scale-[1.02] transition" data-prank="${esc(m.prankId)}"><p class="text-[10px] font-black uppercase tracking-wider opacity-90">🎉 Interactive Gag</p><p class="font-black text-sm mt-0.5">${esc(m.title || 'Tap to Open!')}</p><p class="text-[11px] opacity-90 mt-1">Tap to launch →</p></button>`;
      } else {
        if (m.msg_type === 'image' && m.mediaUrl) {
          bodyHtml += `<button type="button" class="chat-media-open block mb-1.5 rounded-xl overflow-hidden bg-black/30" data-url="${esc(m.mediaUrl)}" data-name="${esc(m.fileName || 'photo.jpg')}"><img src="${m.mediaUrl}" class="max-h-72 max-w-[270px] sm:max-w-[320px] rounded-xl object-cover" /></button>`;
        } else if (m.msg_type === 'video' && m.mediaUrl) {
          bodyHtml += `<video src="${m.mediaUrl}" controls playsinline class="max-h-72 max-w-[270px] rounded-xl bg-black mb-1.5"></video>`;
        } else if (m.msg_type === 'audio' && m.mediaUrl) {
          bodyHtml += `<div class="flex items-center gap-2 py-1 min-w-[225px]"><audio src="${m.mediaUrl}" controls class="h-9 max-w-[190px]"></audio><button type="button" class="audio-spd-btn px-2 py-1 rounded-lg bg-black/25 text-[10px] font-bold">1x</button></div>`;
        } else if (m.msg_type === 'doc' && m.mediaUrl) {
          bodyHtml += `<a href="${m.mediaUrl}" download="${esc(m.fileName || 'file')}" class="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/20 mb-1.5 hover:bg-black/30"><span class="text-2xl">📄</span><div class="min-w-0"><p class="text-xs font-bold truncate">${esc(m.fileName || 'Document')}</p><p class="text-[10px] opacity-70">Tap to download (decrypted)</p></div></a>`;
        }
        if (m.text) bodyHtml += `<p class="leading-snug whitespace-pre-wrap break-words">${formatMsgText(m.text)}</p>`;
        if (m.reel) {
          bodyHtml += window.ReelParser.renderInlineHtml(m.reel, esc, m.id);
          bodyHtml += `<button type="button" class="watch-reel-chat-btn mt-1.5 w-full py-1.5 rounded-lg bg-pink-600/25 hover:bg-pink-600/40 text-pink-200 text-[11px] font-bold transition" data-url="${esc(m.reel.originalUrl)}">🍿 Watch Together</button>`;
        }
      }

      const reactEntries = Object.entries(m.reactions || {}).filter(([, arr]) => Array.isArray(arr) && arr.length > 0);
      const reactHtml = reactEntries.length ? `<div class="flex flex-wrap gap-1 mt-1 -mb-1">${reactEntries.map(([em, u]) => `<button type="button" class="toggle-react-btn px-1.5 py-0.5 rounded-full text-[11px] border ${u.includes(myId) ? 'bg-emerald-500/25 border-emerald-400/50' : 'bg-black/20 border-white/10'}" data-msg-id="${esc(m.id)}" data-emoji="${esc(em)}">${esc(em)} ${u.length}</button>`).join('')}</div>` : '';

      const actionsHtml = !m.deleted_for_all ? `<div class="msg-hover-actions flex items-center gap-0.5 wa-card border wa-border rounded-full px-1.5 py-0.5 shadow-lg shrink-0 self-center">
        <button type="button" class="act-react-btn p-1 hover:opacity-75 text-xs" title="React">😊</button>
        <button type="button" class="act-reply-btn p-1 hover:opacity-75 text-xs" title="Reply">↩️</button>
        <button type="button" class="act-fwd-btn p-1 hover:opacity-75 text-xs" title="Forward">↪</button>
        <button type="button" class="act-pin-btn p-1 hover:opacity-75 text-xs" title="Pin">${m.pinned_at ? '📍' : '📌'}</button>
        <button type="button" class="act-star-btn p-1 hover:opacity-75 text-xs" title="Star">${isStarred ? '⭐' : '☆'}</button>
        ${isMine && m.msg_type === 'text' ? `<button type="button" class="act-edit-btn p-1 hover:opacity-75 text-xs" title="Edit">✏️</button>` : ''}
        <button type="button" class="act-del-btn p-1 hover:text-rose-400 text-xs" title="Delete">🗑️</button>
      </div>` : '';

      rowEl.innerHTML = `<div class="flex items-end gap-1.5 max-w-[88%] sm:max-w-[72%] ${isMine ? 'flex-row-reverse' : 'flex-row'}">
        <div class="relative px-3 py-2 ${isMine ? 'chat-bubble-out' : 'chat-bubble-in'}">
          ${senderHtml}${fwdHtml}${replyHtml}${bodyHtml}
          <div class="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-65">
            ${m.pinned_at ? '<span>📌</span>' : ''}${isStarred ? '<span>⭐</span>' : ''}${m.edited_at ? '<span>edited</span>' : ''}
            <span>${esc(formatTime(m.created_at))}</span>${tickHtml}
          </div>
          ${reactHtml}
        </div>
        ${actionsHtml}
      </div>`;

      // Bind inline handlers
      rowEl.querySelector('.jump-reply-btn')?.addEventListener('click', (e) => document.getElementById(`msg-el-${e.currentTarget.dataset.jumpId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      rowEl.querySelector('.act-react-btn')?.addEventListener('click', (e) => showQuickReactBar(e.currentTarget, m.id));
      rowEl.querySelector('.act-reply-btn')?.addEventListener('click', () => startReply(m));
      rowEl.querySelector('.act-fwd-btn')?.addEventListener('click', () => openForwardModal(m));
      rowEl.querySelector('.act-pin-btn')?.addEventListener('click', () => togglePinMsg(m));
      rowEl.querySelector('.act-star-btn')?.addEventListener('click', () => toggleStar(m.id));
      rowEl.querySelector('.act-edit-btn')?.addEventListener('click', () => startEdit(m));
      rowEl.querySelector('.act-del-btn')?.addEventListener('click', () => deleteMessagePrompt(m));
      rowEl.querySelectorAll('.toggle-react-btn').forEach((b) => b.addEventListener('click', () => toggleReaction(b.dataset.msgId, b.dataset.emoji)));
      rowEl.querySelectorAll('.poll-vote-btn').forEach((b) => b.addEventListener('click', () => votePoll(b.dataset.msgId, b.dataset.opt)));
      rowEl.querySelector('.contact-card-dm')?.addEventListener('click', (e) => startDmByQuery(e.currentTarget.dataset.uid).catch((er) => window.AppUtils.showToast(er.message, 'error')));
      rowEl.querySelector('.chat-prank-trigger')?.addEventListener('click', (e) => window.PrankEngine.launch(e.currentTarget.dataset.prank));
      rowEl.querySelector('.audio-spd-btn')?.addEventListener('click', (e) => {
        const audio = e.currentTarget.previousElementSibling;
        const speeds = [1, 1.5, 2];
        const next = speeds[(speeds.indexOf(audio.playbackRate) + 1) % speeds.length];
        audio.playbackRate = next;
        e.currentTarget.textContent = `${next}x`;
      });
      rowEl.querySelector('.reel-theater-btn')?.addEventListener('click', (e) => openReelTheaterByUrl(e.currentTarget.dataset.reelUrl));
      rowEl.querySelector('.watch-reel-chat-btn')?.addEventListener('click', (e) => {
        const reel = window.ReelParser.parse(e.currentTarget.dataset.url);
        if (reel) window.WAExtras.openWatchTogether(reel, meta.peerId || null);
      });
      rowEl.querySelector('.chat-media-open')?.addEventListener('click', (e) => openChatLightbox(e.currentTarget.dataset.url, e.currentTarget.dataset.name));

      container.appendChild(rowEl);
    });
    if (scrollBottom) container.scrollTop = container.scrollHeight;
  }

  /* ---------------- SENDING MESSAGES ---------------- */
  async function sendPayload(msgType, payloadObj, extra = {}) {
    resetAutoLock();
    if (!chatState.activeRoomId) return;
    const room = chatState.rooms.find((r) => r.room_id === chatState.activeRoomId);
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta?.aesKey) return window.AppUtils.showToast('Encryption key not ready.', 'error');
    const now = Date.now();
    const exp = room?.disappearing_secs ? now + room.disappearing_secs * 1000 : null;
    const encPayload = await window.E2EE.encryptJson(meta.aesKey, payloadObj);
    const row = {
      id: window.E2EE.generateMsgId(), room_id: chatState.activeRoomId, sender_id: chatState.session.userId,
      msg_type: msgType, ciphertext: encPayload.ciphertext, iv: encPayload.iv,
      reply_to: chatState.replyToMsg?.id || null, reactions: {}, poll_votes: {}, read_by: [chatState.session.userId],
      expires_at: exp, deleted_for_all: false, created_at: now, ...extra,
    };
    const localObj = { ...row, ...payloadObj, mediaUrl: extra._previewUrl || null, reel: payloadObj.text ? window.ReelParser.findFirstInText(payloadObj.text) : null };
    delete localObj._previewUrl;
    chatState.activeMessages.push(localObj);
    meta.lastPreview = previewFromPayload(msgType, payloadObj);
    meta.lastTs = now;
    renderMessages(true);
    renderRoomsList();
    await window.StorageService.insertMessage({ ...row, _previewUrl: undefined });
  }

  async function sendTextMessage() {
    const input = document.getElementById('chat-compose-input');
    const text = input.value.trim();
    if (!text) return;
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (chatState.editingMsgId) {
      const id = chatState.editingMsgId;
      const enc = await window.E2EE.encryptJson(meta.aesKey, { text });
      const now = Date.now();
      await window.StorageService.updateMessage(id, { ciphertext: enc.ciphertext, iv: enc.iv, edited_at: now });
      const m = chatState.activeMessages.find((x) => x.id === id);
      if (m) { m.text = text; m.edited_at = now; m.reel = window.ReelParser.findFirstInText(text); }
      input.value = ''; clearComposeBanner(); renderMessages(false); return;
    }
    input.value = ''; autoResizeCompose();
    const replyBackup = chatState.replyToMsg;
    clearComposeBanner();
    chatState.replyToMsg = replyBackup;
    await sendPayload('text', { text });
    chatState.replyToMsg = null;
    window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, false);
  }

  async function sendAttachment(file) {
    if (!file || !chatState.activeRoomId) return;
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!meta?.aesKey) return;
    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');
    const type = isImg ? 'image' : isVid ? 'video' : 'doc';
    if (file.size > 20 * 1024 * 1024) return window.AppUtils.showToast('Max file size is 20 MB on free tier.', 'error');
    window.AppUtils.showToast(`Encrypting ${file.name}...`, 'info');
    try {
      let blob = file, mime = file.type || 'application/octet-stream';
      if (isImg) { const c = await window.E2EE.compressImage(file, 1280, 0.8); blob = c.blob; mime = c.mimeType; }
      const { encryptedBlob, iv } = await window.E2EE.encryptBlob(meta.aesKey, blob);
      const path = await window.StorageService.uploadEncryptedMedia(encryptedBlob, chatState.activeRoomId, 'enc');
      const cap = document.getElementById('chat-compose-input').value.trim();
      document.getElementById('chat-compose-input').value = '';
      await sendPayload(type, { text: cap, fileName: file.name }, { media_path: path, media_mime: mime, media_iv: iv, _previewUrl: trackMediaUrl(blob) });
      window.AppUtils.showToast('Encrypted file sent!', 'success');
    } catch (err) { window.AppUtils.showToast(err.message || 'Upload failed.', 'error'); }
  }

  /* ---------------- VOICE NOTES ---------------- */
  async function toggleRecording() {
    if (chatState.mediaRecorder?.state === 'recording') return stopRecording(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chatState.audioChunks = []; chatState.recordingSecs = 0;
      mr.ondataavailable = (e) => e.data.size > 0 && chatState.audioChunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (mr._cancelled || !chatState.audioChunks.length) return;
        const mime = mr.mimeType || 'audio/webm';
        const blob = new Blob(chatState.audioChunks, { type: mime });
        const meta = chatState.roomMeta[chatState.activeRoomId];
        const { encryptedBlob, iv } = await window.E2EE.encryptBlob(meta.aesKey, blob);
        const path = await window.StorageService.uploadEncryptedMedia(encryptedBlob, chatState.activeRoomId, 'enc');
        await sendPayload('audio', { text: '', fileName: 'voice-note.webm' }, { media_path: path, media_mime: mime, media_iv: iv, _previewUrl: trackMediaUrl(blob) });
      };
      mr.start(); chatState.mediaRecorder = mr;
      document.getElementById('chat-recording-bar').classList.remove('hidden');
      chatState.recordingTimer = setInterval(() => {
        chatState.recordingSecs++;
        document.getElementById('chat-record-time').textContent = `${Math.floor(chatState.recordingSecs / 60)}:${String(chatState.recordingSecs % 60).padStart(2, '0')}`;
      }, 1000);
    } catch { window.AppUtils.showToast('Microphone permission denied.', 'error'); }
  }
  function stopRecording(cancel = false) {
    clearInterval(chatState.recordingTimer);
    document.getElementById('chat-recording-bar')?.classList.add('hidden');
    if (chatState.mediaRecorder?.state === 'recording') { chatState.mediaRecorder._cancelled = cancel; chatState.mediaRecorder.stop(); }
    chatState.mediaRecorder = null;
  }

  /* ---------------- ACTIONS ---------------- */
  async function votePoll(msgId, optIdx) {
    const m = chatState.activeMessages.find((x) => x.id === msgId);
    if (!m) return;
    const myId = chatState.session.userId;
    const votes = JSON.parse(JSON.stringify(m.poll_votes || {}));
    const key = String(optIdx);
    const arr = Array.isArray(votes[key]) ? votes[key] : [];
    votes[key] = arr.includes(myId) ? arr.filter((x) => x !== myId) : [...arr, myId];
    m.poll_votes = votes;
    renderMessages(false);
    await window.StorageService.updateMessage(msgId, { poll_votes: votes }).catch(() => {});
  }

  async function togglePinMsg(m) {
    const next = m.pinned_at ? null : Date.now();
    m.pinned_at = next;
    renderMessages(false);
    await window.StorageService.updateMessage(m.id, { pinned_at: next }).catch(() => {});
  }

  function openForwardModal(msg) {
    chatState.forwardingMsg = msg;
    const list = document.getElementById('forward-rooms-list');
    list.innerHTML = '';
    chatState.rooms.forEach((r) => {
      const m = chatState.roomMeta[r.room_id] || {};
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'w-full px-3 py-2.5 rounded-xl wa-hover flex items-center gap-2.5 text-left text-sm font-semibold';
      b.innerHTML = `<span>${esc(m.emoji || '🙂')}</span><span class="truncate">${esc(m.name)}</span>`;
      b.onclick = async () => {
        const prevRoom = chatState.activeRoomId;
        chatState.activeRoomId = r.room_id;
        await sendPayload('text', { text: msg.text || previewFromPayload(msg.msg_type, msg) }, { forwarded_from: msg.sender_id });
        chatState.activeRoomId = prevRoom;
        document.getElementById('forward-modal').classList.add('hidden');
        window.AppUtils.showToast(`Forwarded to ${m.name}`, 'success');
      };
      list.appendChild(b);
    });
    document.getElementById('forward-modal').classList.remove('hidden');
  }

  async function deleteMessagePrompt(m) {
    const isMine = m.sender_id === chatState.session.userId;
    const ok = await window.AppUtils.showConfirm({
      title: isMine ? 'Delete for everyone?' : 'Delete for me?',
      message: isMine ? 'Removes this encrypted message for everyone in the chat.' : 'Hides this message on your account.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    if (isMine) {
      m.deleted_for_all = true; m.text = ''; m.reel = null; m.mediaUrl = null;
      await window.StorageService.updateMessage(m.id, { deleted_for_all: true, ciphertext: '', iv: '' });
    } else {
      chatState.session.deletedForMe.add(m.id);
      await saveEncryptedBundle();
    }
    renderMessages(false);
  }

  function startReply(msg) {
    chatState.replyToMsg = msg; chatState.editingMsgId = null;
    const bar = document.getElementById('chat-compose-banner');
    bar.innerHTML = `<div class="min-w-0 flex-1 border-l-4 border-emerald-400 pl-2.5"><div class="text-[11px] font-bold text-emerald-400">Replying</div><div class="text-xs wa-muted truncate">${esc(previewFromPayload(msg.msg_type, msg))}</div></div><button type="button" id="chat-banner-cancel" class="p-1.5 wa-muted hover:text-white">✕</button>`;
    bar.classList.remove('hidden');
    document.getElementById('chat-banner-cancel').onclick = clearComposeBanner;
    document.getElementById('chat-compose-input').focus();
  }
  function startEdit(msg) {
    chatState.editingMsgId = msg.id; chatState.replyToMsg = null;
    const inp = document.getElementById('chat-compose-input');
    inp.value = msg.text;
    const bar = document.getElementById('chat-compose-banner');
    bar.innerHTML = `<div class="min-w-0 flex-1 border-l-4 border-sky-400 pl-2.5"><div class="text-[11px] font-bold text-sky-400">Editing message</div></div><button type="button" id="chat-banner-cancel" class="p-1.5 wa-muted">✕</button>`;
    bar.classList.remove('hidden');
    document.getElementById('chat-banner-cancel').onclick = () => { inp.value = ''; clearComposeBanner(); };
  }
  function clearComposeBanner() {
    chatState.replyToMsg = null; chatState.editingMsgId = null;
    const b = document.getElementById('chat-compose-banner');
    if (b) { b.classList.add('hidden'); b.innerHTML = ''; }
  }
  function showQuickReactBar(btn, msgId) {
    document.getElementById('quick-react-popup')?.remove();
    const pop = document.createElement('div');
    pop.id = 'quick-react-popup';
    pop.className = 'fixed z-[150] flex items-center gap-1 px-2 py-1.5 rounded-full wa-card border wa-border shadow-2xl';
    const r = btn.getBoundingClientRect();
    pop.style.top = `${Math.max(12, r.top - 48)}px`;
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 230, r.left - 80))}px`;
    QUICK_REACTIONS.forEach((em) => {
      const x = document.createElement('button'); x.type = 'button'; x.className = 'text-xl hover:scale-125 transition px-1'; x.textContent = em;
      x.onclick = () => { pop.remove(); toggleReaction(msgId, em); };
      pop.appendChild(x);
    });
    document.body.appendChild(pop);
    setTimeout(() => { const cl = (ev) => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', cl); } }; document.addEventListener('click', cl); }, 20);
  }
  async function toggleReaction(msgId, em) {
    const m = chatState.activeMessages.find((x) => x.id === msgId); if (!m) return;
    const id = chatState.session.userId;
    const r = JSON.parse(JSON.stringify(m.reactions || {}));
    const arr = Array.isArray(r[em]) ? r[em] : [];
    if (arr.includes(id)) { r[em] = arr.filter((x) => x !== id); if (!r[em].length) delete r[em]; }
    else r[em] = [...arr, id];
    m.reactions = r; renderMessages(false);
    await window.StorageService.updateMessage(msgId, { reactions: r }).catch(() => {});
  }
  async function toggleStar(id) {
    const s = chatState.session;
    if (s.starredIds.has(id)) s.starredIds.delete(id); else s.starredIds.add(id);
    renderMessages(false); await saveEncryptedBundle().catch(() => {});
  }

  /* ---------------- CHAT INFO DRAWER ---------------- */
  function openChatInfoDrawer() {
    const room = chatState.rooms.find((r) => r.room_id === chatState.activeRoomId);
    const meta = chatState.roomMeta[chatState.activeRoomId];
    if (!room || !meta) return;
    document.getElementById('info-drawer-name').textContent = meta.name;
    document.getElementById('info-drawer-sub').textContent = meta.roomType === 'dm' ? `ID: ${meta.peerId}` : `${room.members.length} members • ${meta.isAnnouncement ? 'Channel' : 'Group'}`;
    document.getElementById('info-drawer-avatar').textContent = meta.emoji || '🙂';
    document.getElementById('info-drawer-avatar').style.background = meta.color;
    document.getElementById('info-invite-row').classList.toggle('hidden', !room.invite_code);
    if (room.invite_code) document.getElementById('info-invite-code').textContent = room.invite_code;
    document.getElementById('info-disappear-select').value = String(room.disappearing_secs || 0);
    document.getElementById('info-fav-btn').textContent = chatState.session.favoriteRooms.has(room.room_id) ? '★ Unfavorite' : '☆ Favorite';
    document.getElementById('info-archive-btn').textContent = chatState.session.archivedRooms.has(room.room_id) ? '📤 Unarchive' : '📥 Archive';
    document.getElementById('info-mute-btn').textContent = chatState.session.mutedRooms.has(room.room_id) ? '🔔 Unmute' : '🔇 Mute';
    document.getElementById('info-block-btn').classList.toggle('hidden', meta.roomType !== 'dm');

    // Render shared Media / Reels / Docs
    const shared = document.getElementById('info-shared-grid');
    shared.innerHTML = '';
    const imgs = chatState.activeMessages.filter((m) => m.msg_type === 'image' && m.mediaUrl);
    const reels = chatState.activeMessages.filter((m) => m.reel);
    const docs = chatState.activeMessages.filter((m) => m.msg_type === 'doc');
    if (chatState.infoTab === 'media') {
      shared.innerHTML = imgs.length ? imgs.map((i) => `<img src="${i.mediaUrl}" class="aspect-square rounded-lg object-cover bg-black" />`).join('') : `<p class="col-span-3 text-xs wa-muted py-4 text-center">No shared photos yet</p>`;
    } else if (chatState.infoTab === 'reels') {
      shared.innerHTML = reels.length ? reels.map((r) => `<button type="button" class="col-span-3 text-left p-2 rounded-xl wa-card border wa-border text-xs truncate hover:opacity-80" data-open-reel="${esc(r.reel.originalUrl)}">🎬 ${esc(r.reel.label)} — ${esc(r.reel.originalUrl)}</button>`).join('') : `<p class="col-span-3 text-xs wa-muted py-4 text-center">No shared Reels yet</p>`;
      shared.querySelectorAll('[data-open-reel]').forEach((b) => b.onclick = () => openReelTheaterByUrl(b.dataset.openReel));
    } else {
      shared.innerHTML = docs.length ? docs.map((d) => `<div class="col-span-3 p-2 rounded-xl wa-card text-xs truncate">📄 ${esc(d.fileName || 'Document')}</div>`).join('') : `<p class="col-span-3 text-xs wa-muted py-4 text-center">No shared documents yet</p>`;
    }

    document.getElementById('chat-info-drawer').classList.remove('hidden');
  }

  /* ---------------- REELS HELPERS ---------------- */
  async function collectAllReelsAcrossRooms() {
    const out = [];
    for (const r of chatState.rooms) {
      const m = chatState.roomMeta[r.room_id];
      if (!m?.aesKey) continue;
      const rows = await window.StorageService.getMessages(r.room_id, 100);
      for (const row of rows) {
        if (row.deleted_for_all || row.msg_type !== 'text') continue;
        try {
          const p = await window.E2EE.decryptJson(m.aesKey, row.ciphertext, row.iv);
          const reel = window.ReelParser.findFirstInText(p.text || '');
          if (reel) out.push({ reel, roomId: r.room_id, roomName: m.name, peerId: m.peerId, senderName: row.sender_id === chatState.session.userId ? 'You' : (chatState.profilesCache[row.sender_id]?.display_name || row.sender_id), createdAt: row.created_at });
        } catch { /* skip */ }
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  function openReelTheaterByUrl(url) {
    const reels = chatState.activeMessages.filter((m) => m.reel).map((m) => m.reel);
    if (!reels.length) return;
    chatState.theaterReelList = reels;
    chatState.theaterIndex = Math.max(0, reels.findIndex((r) => r.originalUrl === url));
    renderReelTheater();
    document.getElementById('reel-theater-modal').classList.remove('hidden');
  }
  function renderReelTheater() {
    const r = chatState.theaterReelList[chatState.theaterIndex]; if (!r) return;
    document.getElementById('reel-theater-label').textContent = `${r.label} (${chatState.theaterIndex + 1}/${chatState.theaterReelList.length})`;
    document.getElementById('reel-theater-stage').innerHTML = `<iframe src="${esc(r.autoplayUrl || r.embedUrl)}" class="w-full h-full border-0 rounded-2xl bg-black" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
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
    document.getElementById('chat-lightbox-name').textContent = name || 'Photo';
    const dl = document.getElementById('chat-lightbox-dl'); dl.href = url; dl.download = name || 'photo.jpg';
    document.getElementById('chat-lightbox-modal').classList.remove('hidden');
  }

  function showRecoveryModal(secretCode) {
    const s = chatState.session; if (!s) return;
    document.getElementById('recovery-uid-display').textContent = s.userId;
    document.getElementById('recovery-code-display').textContent = secretCode || s.secretCode;
    document.getElementById('recovery-email-display').textContent = s.email || 'Not linked';
    document.getElementById('recovery-phone-display').textContent = s.phone || 'Not linked';
    document.getElementById('recovery-code-modal').classList.remove('hidden');
  }

  function autoResizeCompose() {
    const el = document.getElementById('chat-compose-input');
    if (el) { el.style.height = 'auto'; el.style.height = Math.min(120, el.scrollHeight) + 'px'; }
  }

  /* ---------------- BIND EVENTS ---------------- */
  function bindEvents() {
    // Emoji picker
    const ep = document.getElementById('chat-emoji-grid');
    if (ep) EMOJI_PICKER.forEach((em) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'text-xl hover:bg-white/10 rounded-lg p-1.5'; b.textContent = em;
      b.onclick = () => { const i = document.getElementById('chat-compose-input'); i.value += em; i.focus(); autoResizeCompose(); };
      ep.appendChild(b);
    });
    document.getElementById('chat-emoji-btn')?.addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('chat-emoji-popover').classList.toggle('hidden'); });
    document.addEventListener('click', (e) => {
      const pop = document.getElementById('chat-emoji-popover');
      if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && e.target.id !== 'chat-emoji-btn') pop.classList.add('hidden');
    });

    // Rail & mobile tabs (exclude theme toggle & profile icon buttons)
    document.querySelectorAll('.rail-btn[data-wa-tab], .mob-tab-btn[data-wa-tab]').forEach((b) => {
      b.addEventListener('click', () => switchMainTab(b.dataset.waTab));
    });

    // Filter pills
    document.querySelectorAll('.chat-filter-pill').forEach((p) => {
      p.addEventListener('click', () => {
        chatState.activeFilter = p.dataset.filter;
        document.querySelectorAll('.chat-filter-pill').forEach((x) => {
          const act = x.dataset.filter === chatState.activeFilter;
          x.className = `chat-filter-pill px-2 py-1 rounded-full text-[10.5px] font-bold whitespace-nowrap transition ${act ? 'wa-accent-bg' : 'wa-card wa-muted'}`;
        });
        renderRoomsList();
      });
    });

    // Compose bar
    const ci = document.getElementById('chat-compose-input');
    ci?.addEventListener('input', () => {
      resetAutoLock(); autoResizeCompose();
      if (chatState.activeRoomId && chatState.session) {
        window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, true);
        clearTimeout(chatState.typingTimeout);
        chatState.typingTimeout = setTimeout(() => window.StorageService.sendTyping(chatState.activeRoomId, chatState.session.userId, chatState.session.displayName, false), 2000);
      }
    });
    ci?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && window.WAExtras.getPrefs().enterToSend !== false) {
        e.preventDefault(); sendTextMessage();
      }
    });
    document.getElementById('chat-send-btn')?.addEventListener('click', sendTextMessage);
    document.getElementById('chat-attach-input')?.addEventListener('change', (e) => { if (e.target.files?.[0]) sendAttachment(e.target.files[0]); e.target.value = ''; });
    document.getElementById('chat-mic-btn')?.addEventListener('click', toggleRecording);
    document.getElementById('chat-rec-cancel-btn')?.addEventListener('click', () => stopRecording(true));
    document.getElementById('chat-rec-send-btn')?.addEventListener('click', () => stopRecording(false));

    // Rich composer menu (Poll / Location / Contact / Prank Card)
    document.getElementById('chat-rich-btn')?.addEventListener('click', () => document.getElementById('rich-attach-modal').classList.remove('hidden'));
    document.getElementById('create-poll-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = document.getElementById('poll-question-input').value.trim();
      const opts = document.getElementById('poll-options-input').value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 6);
      if (!q || opts.length < 2) return window.AppUtils.showToast('Enter a question and at least 2 options.', 'error');
      await sendPayload('poll', { question: q, options: opts });
      e.target.reset();
      document.getElementById('rich-attach-modal').classList.add('hidden');
    });
    document.getElementById('send-location-btn')?.addEventListener('click', () => {
      if (!navigator.geolocation) return window.AppUtils.showToast('Geolocation unavailable.', 'error');
      navigator.geolocation.getCurrentPosition(async (pos) => {
        await sendPayload('location', { label: 'My Live Pin', lat: pos.coords.latitude, lng: pos.coords.longitude });
        document.getElementById('rich-attach-modal').classList.add('hidden');
      }, () => window.AppUtils.showToast('Location permission denied.', 'error'));
    });
    document.getElementById('send-my-contact-btn')?.addEventListener('click', async () => {
      const s = chatState.session;
      await sendPayload('contact', { name: s.displayName, userId: s.userId });
      document.getElementById('rich-attach-modal').classList.add('hidden');
    });
    document.querySelectorAll('.send-prank-card-btn').forEach((b) => {
      b.addEventListener('click', async () => {
        await sendPayload('prank', { prankId: b.dataset.prankId, title: b.dataset.prankTitle });
        document.getElementById('rich-attach-modal').classList.add('hidden');
      });
    });

    // Header actions
    document.getElementById('chat-back-list-btn')?.addEventListener('click', () => setMobilePane('sidebar'));
    document.getElementById('chat-sidebar-search')?.addEventListener('input', (e) => { chatState.sidebarSearch = e.target.value; renderRoomsList(); });
    document.getElementById('chat-search-toggle-btn')?.addEventListener('click', () => {
      const bar = document.getElementById('chat-search-bar'); bar.classList.toggle('hidden');
      if (!bar.classList.contains('hidden')) document.getElementById('chat-search-input').focus();
      else { chatState.searchQuery = ''; renderMessages(false); }
    });
    document.getElementById('chat-search-input')?.addEventListener('input', (e) => { chatState.searchQuery = e.target.value; renderMessages(false); });
    document.getElementById('chat-info-open-btn')?.addEventListener('click', openChatInfoDrawer);
    document.getElementById('chat-voice-call-btn')?.addEventListener('click', () => {
      const m = chatState.roomMeta[chatState.activeRoomId];
      if (m?.peerId) window.WAExtras.startCall(m.peerId, m.name, 'voice');
    });
    document.getElementById('chat-video-call-btn')?.addEventListener('click', () => {
      const m = chatState.roomMeta[chatState.activeRoomId];
      if (m?.peerId) window.WAExtras.startCall(m.peerId, m.name, 'video');
    });
    document.getElementById('chat-reels-feed-btn')?.addEventListener('click', () => {
      const reels = chatState.activeMessages.filter((m) => m.reel);
      if (!reels.length) return window.AppUtils.showToast('No Reels shared in this chat yet!', 'info');
      openReelTheaterByUrl(reels[reels.length - 1].reel.originalUrl);
    });
    document.getElementById('reel-theater-close')?.addEventListener('click', closeReelTheater);
    document.getElementById('reel-theater-prev')?.addEventListener('click', () => { if (chatState.theaterIndex > 0) { chatState.theaterIndex--; renderReelTheater(); } });
    document.getElementById('reel-theater-next')?.addEventListener('click', () => { if (chatState.theaterIndex < chatState.theaterReelList.length - 1) { chatState.theaterIndex++; renderReelTheater(); } });
    document.getElementById('chat-verify-btn')?.addEventListener('click', async () => {
      const m = chatState.roomMeta[chatState.activeRoomId]; if (!m?.peerProfile?.public_key_jwk) return;
      document.getElementById('safety-peer-name').textContent = m.name;
      document.getElementById('safety-number-display').textContent = await window.E2EE.computeSafetyNumber(chatState.session.publicKeyJwk, m.peerProfile.public_key_jwk);
      document.getElementById('safety-number-modal').classList.remove('hidden');
    });

    // Chat Info drawer actions
    document.querySelectorAll('.info-shared-tab').forEach((b) => {
      b.addEventListener('click', () => { chatState.infoTab = b.dataset.tab; openChatInfoDrawer(); });
    });
    const toggleRoomFlag = async (setKey, label) => {
      const rid = chatState.activeRoomId; if (!rid) return;
      const set = chatState.session[setKey];
      if (set.has(rid)) set.delete(rid); else set.add(rid);
      await resolveRoomMeta(chatState.rooms.find((r) => r.room_id === rid));
      renderRoomsList(); openChatInfoDrawer(); await saveEncryptedBundle().catch(() => {});
      window.AppUtils.showToast(`${label} updated.`, 'info');
    };
    document.getElementById('info-fav-btn')?.addEventListener('click', () => toggleRoomFlag('favoriteRooms', 'Favorite'));
    document.getElementById('info-archive-btn')?.addEventListener('click', () => toggleRoomFlag('archivedRooms', 'Archive'));
    document.getElementById('info-mute-btn')?.addEventListener('click', () => toggleRoomFlag('mutedRooms', 'Mute'));
    document.getElementById('info-pin-btn')?.addEventListener('click', () => toggleRoomFlag('pinnedRooms', 'Pin'));
    document.getElementById('info-disappear-select')?.addEventListener('change', async (e) => {
      const secs = Number(e.target.value) || 0;
      const r = chatState.rooms.find((x) => x.room_id === chatState.activeRoomId);
      if (r) { r.disappearing_secs = secs; await window.StorageService.updateRoom(r.room_id, { disappearing_secs: secs }); updateActiveHeaderStatus(); window.AppUtils.showToast('Disappearing timer updated!', 'success'); }
    });
    document.getElementById('info-clear-chat-btn')?.addEventListener('click', async () => {
      const ok = await window.AppUtils.showConfirm({ title: 'Clear all messages?', message: 'Deletes every message in this chat for everyone.', confirmLabel: 'Clear' });
      if (!ok) return;
      await window.StorageService.clearRoomMessages(chatState.activeRoomId);
      chatState.activeMessages = []; renderMessages(false);
      document.getElementById('chat-info-drawer').classList.add('hidden');
      window.AppUtils.showToast('Chat cleared.', 'info');
    });
    document.getElementById('info-block-btn')?.addEventListener('click', async () => {
      const m = chatState.roomMeta[chatState.activeRoomId]; if (!m?.peerId) return;
      chatState.session.blockedIds.add(m.peerId);
      await saveEncryptedBundle().catch(() => {});
      window.AppUtils.showToast(`Blocked ${m.name}.`, 'info');
    });
    document.getElementById('info-export-btn')?.addEventListener('click', () => {
      const m = chatState.roomMeta[chatState.activeRoomId];
      const data = JSON.stringify(chatState.activeMessages.map(({ id, sender_id, msg_type, text, question, created_at }) => ({ id, sender_id, msg_type, text: text || question, created_at })), null, 2);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = `chat-${(m?.name || 'backup').replace(/[^a-z0-9]/gi, '_')}.json`;
      a.click();
    });

    // Profile Save inside Settings tab
    document.getElementById('set-profile-save-btn')?.addEventListener('click', async () => {
      const s = chatState.session; if (!s) return;
      s.displayName = document.getElementById('set-profile-name').value.trim() || s.displayName;
      s.bio = document.getElementById('set-profile-bio').value.trim();
      s.avatarEmoji = document.getElementById('set-profile-emoji').value.trim() || s.avatarEmoji;
      s.privacy.lastSeen = document.getElementById('set-privacy-lastseen').value;
      s.privacy.readReceipts = document.getElementById('set-privacy-read').checked;
      await saveEncryptedBundle();
      renderMyProfileUI();
      window.AppUtils.showToast('Profile & privacy settings saved!', 'success');
    });
    document.getElementById('set-avatar-upload')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f || !chatState.session) return;
      const comp = await window.E2EE.compressImage(f, 320, 0.85);
      chatState.session.avatarUrl = await window.StorageService.uploadPublicAsset(comp.blob, 'avatars', 'jpg');
      await saveEncryptedBundle();
      renderMyProfileUI();
      window.AppUtils.showToast('Profile photo updated!', 'success');
    });

    // Panic exit / logout
    document.getElementById('chat-panic-exit-btn')?.addEventListener('click', () => { clearSession(); window.AppUtils.switchView('prank'); });
    document.getElementById('chat-copy-my-id-btn')?.addEventListener('click', () => chatState.session && window.AppUtils.copyText(chatState.session.userId, 'Copied your Unique ID!'));
    document.getElementById('chat-profile-btn')?.addEventListener('click', () => showRecoveryModal());
    document.getElementById('recovery-copy-code-btn')?.addEventListener('click', () => window.AppUtils.copyText(document.getElementById('recovery-code-display').textContent, 'Secret key copied!'));
    document.getElementById('recovery-copy-id-btn')?.addEventListener('click', () => window.AppUtils.copyText(document.getElementById('recovery-uid-display').textContent, 'Unique ID copied!'));

    // New chat / group / channel modal
    document.getElementById('chat-new-btn')?.addEventListener('click', () => document.getElementById('new-chat-modal').classList.remove('hidden'));
    document.getElementById('new-dm-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('new-dm-error'); err.classList.add('hidden');
      try { await startDmByQuery(document.getElementById('new-dm-id-input').value); e.target.reset(); document.getElementById('new-chat-modal').classList.add('hidden'); }
      catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    });
    document.getElementById('new-group-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('new-group-error'); err.classList.add('hidden');
      try {
        await createGroupOrChannel({
          name: document.getElementById('new-group-name-input').value,
          emoji: document.getElementById('new-group-emoji-input').value,
          desc: document.getElementById('new-group-desc-input').value,
          membersRaw: document.getElementById('new-group-members-input').value,
          isChannel: document.getElementById('new-group-is-channel').checked,
        });
        e.target.reset(); document.getElementById('new-chat-modal').classList.add('hidden');
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    });
    document.getElementById('join-invite-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = document.getElementById('join-invite-input').value.trim();
      const r = await window.StorageService.getRoomByInviteCode(code);
      if (!r) return window.AppUtils.showToast('Invite code not found.', 'error');
      window.AppUtils.showToast('Found group! Ask a group admin to add your HP-ID to share its E2EE key.', 'info');
    });

    // Signup modal (supports Secret Key / Email / Mobile!)
    document.getElementById('open-create-profile-btn')?.addEventListener('click', () => {
      document.getElementById('new-profile-secret').value = window.E2EE.generateSecretCode();
      document.getElementById('create-profile-modal').classList.remove('hidden');
    });
    document.getElementById('gen-custom-secret-btn')?.addEventListener('click', () => {
      document.getElementById('new-profile-secret').value = window.E2EE.generateSecretCode();
    });
    document.getElementById('create-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('create-profile-submit');
      const err = document.getElementById('create-profile-error');
      err.classList.add('hidden'); btn.disabled = true; btn.textContent = 'Generating E2EE Account...';
      try {
        const res = await createNewProfile({
          displayName: document.getElementById('new-profile-name').value,
          avatarEmoji: document.getElementById('new-profile-emoji').value,
          avatarColor: document.getElementById('new-profile-color').value,
          email: document.getElementById('new-profile-email').value,
          countryCode: document.getElementById('new-profile-cc').value,
          phone: document.getElementById('new-profile-phone').value,
          secretCode: document.getElementById('new-profile-secret').value,
        });
        chatState.pendingSecretToSave = res.secretCode;
        document.getElementById('create-profile-modal').classList.add('hidden');
        e.target.reset();
        await enterChatView();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
      finally { btn.disabled = false; btn.textContent = 'Create Encrypted Account'; }
    });

    document.getElementById('chat-lightbox-close')?.addEventListener('click', () => {
      document.getElementById('chat-lightbox-modal').classList.add('hidden');
      document.getElementById('chat-lightbox-img').src = '';
    });
    document.querySelectorAll('[data-close-modal]').forEach((b) => {
      b.addEventListener('click', () => document.getElementById(b.dataset.closeModal)?.classList.add('hidden'));
    });
  }

  window.ChatApp = {
    bindEvents, loginWithSecretCode, loginWithEmail, loginWithPhone,
    enterChatView, clearSession, closeReelTheater, openRoom,
    sendBroadcastMessage, collectAllReelsAcrossRooms, saveThemePrefs,
    getSession: () => chatState.session,
    isLoggedIn: () => Boolean(chatState.session),
  };
})(window);
