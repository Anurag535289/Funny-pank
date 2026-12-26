/* ============================================================
 * PrankSite v4 — Unified Cloud (Supabase) & Local Storage Layer
 * Keeps 100% compatibility with v1 `vaults`/`settings` & `vault-media`.
 * Adds full v4 WhatsApp tables:
 *   • chat_profiles   (Unique ID, Secret Key, Email, Mobile hashes)
 *   • chat_rooms      (DMs, Groups, Announcement Channels, Invite Codes)
 *   • chat_messages   (E2EE ciphertext, polls, pins, disappearing expiry)
 *   • chat_statuses   (24-hour Stories/Status)
 *   • chat_broadcasts (WhatsApp Broadcast Lists)
 *   • chat_calls      (WebRTC Call History)
 *   • prank_config    (Admin CMS for public site)
 * Plus Realtime WebRTC call signaling & Watch Together sync!
 * ============================================================ */
(function (window) {
  'use strict';

  const CLOUD_CONFIG = {
    supabaseUrl: 'https://yskkteesczczmztwsyjk.supabase.co',
    supabasePublishableKey: 'sb_publishable_SZqa16w6_W3lu_-ZGjRvbg_H2gMqD5M',
    bucketName: 'vault-media',
  };

  const DEFAULT_ADMIN_PIN = 'ADMIN123';
  const DB_NAME = 'PrankSiteV4DB';
  const DB_VERSION = 3;

  const DEFAULT_PRANK_CONFIG = {
    badge: '100% Harmless Internet Fun',
    title: 'PRANK WEBSITE',
    subtitle: 'Pick a hilarious gag below to surprise your friends with cracked screens, stuck updates, comedy sound effects, and fake breaking news!',
    announcement: '',
    pranks: [
      { id: 'cracked-screen', emoji: '📱', title: 'Fake Cracked Screen', desc: 'Tap anywhere to shatter the display into realistic spiderweb cracks with crunch audio!', color: 'amber', btnText: 'Shatter Screen', enabled: true },
      { id: 'endless-update', emoji: '⏳', title: 'Endless 99% Update', desc: 'Locks the screen on "Installing updates... 99%" forever with sneaky fake status texts.', color: 'sky', btnText: 'Start Fake Update', enabled: true },
      { id: 'airhorn-blast', emoji: '🔊', title: 'Airhorn & Soundboard', desc: 'Classic comedy airhorn, Vine boom, sad trombone, police siren, crickets & more!', color: 'rose', btnText: 'Open Soundboard', enabled: true },
      { id: 'battery-freeze', emoji: '🔋', title: '1% Battery Freeze', desc: 'Flashes a dramatic low-battery alert whose "OK" button runs away from your finger.', color: 'emerald', btnText: 'Trigger 1% Alert', enabled: true },
      { id: 'runaway-button', emoji: '🖱️', title: 'Runaway Prize Button', desc: 'Challenge friends to claim ₹10,000 by clicking a button that dodges every tap!', color: 'purple', btnText: 'Try to Click It', enabled: true },
      { id: 'breaking-news', emoji: '🤡', title: 'April Fools News Maker', desc: 'Create hilarious TV breaking-news cards with your friend’s name and download as PNG.', color: 'orange', btnText: 'Make Fake News', enabled: true },
      { id: 'virus-scan', emoji: '🦠', title: 'Fake Virus Alert', desc: 'Harmless dramatic scan that detects "Too Much Cringe" and ends in a laugh.', color: 'lime', btnText: 'Run Joke Scan', enabled: true },
      { id: 'bsod', emoji: '💻', title: 'Blue Screen Crash', desc: 'Instant classic fake system crash screen — press ESC or triple-tap to escape.', color: 'indigo', btnText: 'Fake Crash', enabled: true },
      { id: 'confetti', emoji: '🎊', title: 'Party Confetti Cannon', desc: 'Blast rainbow confetti across the screen with a celebratory fanfare horn.', color: 'pink', btnText: 'Fire Confetti', enabled: true },
    ],
  };

  /* ---------------- Local IndexedDB Engine ---------------- */
  const LocalDB = {
    db: null,
    open() {
      return new Promise((resolve, reject) => {
        if (this.db) return resolve(this.db);
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          const stores = [
            ['vaults', 'code'],
            ['settings', 'key'],
            ['chat_rooms', 'room_id'],
            ['prank_config', 'key'],
            ['e2ee_media', 'path'],
            ['chat_statuses', 'id'],
            ['chat_broadcasts', 'id'],
            ['chat_calls', 'id'],
          ];
          stores.forEach(([name, kp]) => {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: kp });
          });
          if (!db.objectStoreNames.contains('chat_profiles')) {
            const s = db.createObjectStore('chat_profiles', { keyPath: 'user_id' });
            s.createIndex('auth_hash', 'auth_hash', { unique: false });
            s.createIndex('email_hash', 'email_hash', { unique: false });
            s.createIndex('phone_hash', 'phone_hash', { unique: false });
          }
          if (!db.objectStoreNames.contains('chat_messages')) {
            const s = db.createObjectStore('chat_messages', { keyPath: 'id' });
            s.createIndex('room_id', 'room_id', { unique: false });
          }
        };
        req.onsuccess = (e) => { this.db = e.target.result; resolve(this.db); };
        req.onerror = (e) => reject(e.target.error || new Error('IndexedDB failed.'));
      });
    },
    async get(store, key) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).get(key);
        r.onsuccess = () => res(r.result || null);
        r.onerror = () => rej(r.error);
      });
    },
    async getAll(store) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).getAll();
        r.onsuccess = () => res(r.result || []);
        r.onerror = () => rej(r.error);
      });
    },
    async put(store, val) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(val);
        tx.oncomplete = () => res(val);
        tx.onerror = () => rej(tx.error);
      });
    },
    async del(store, key) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },
    async getByIndex(store, idx, val) {
      if (!val) return null;
      const db = await this.open();
      return new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).index(idx).get(val);
        r.onsuccess = () => res(r.result || null);
        r.onerror = () => rej(r.error);
      });
    },
    async getAllByIndex(store, idx, val) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).index(idx).getAll(val);
        r.onsuccess = () => res(r.result || []);
        r.onerror = () => rej(r.error);
      });
    },
  };

  function normalizeCode(str) {
    return String(str || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  /* ---------------- Storage Service ---------------- */
  const StorageService = {
    _client: null,
    _v3TablesReady: null,
    _v4ExtrasReady: null,
    _channels: {},
    DEFAULT_ADMIN_PIN,
    DEFAULT_PRANK_CONFIG,

    isCloudEnabled() {
      return Boolean(
        CLOUD_CONFIG.supabaseUrl &&
        CLOUD_CONFIG.supabasePublishableKey &&
        window.supabase &&
        typeof window.supabase.createClient === 'function'
      );
    },

    getClient() {
      if (!this.isCloudEnabled()) return null;
      if (!this._client) {
        this._client = window.supabase.createClient(
          CLOUD_CONFIG.supabaseUrl.trim().replace(/\/+$/, ''),
          CLOUD_CONFIG.supabasePublishableKey.trim(),
          { realtime: { params: { eventsPerSecond: 15 } } }
        );
      }
      return this._client;
    },

    async checkV3Tables(force = false) {
      if (!this.isCloudEnabled()) {
        this._v3TablesReady = false;
        this._v4ExtrasReady = false;
        return false;
      }
      if (this._v3TablesReady !== null && !force) return this._v3TablesReady;
      try {
        const c = this.getClient();
        const [p, r, m, cfg] = await Promise.all([
          c.from('chat_profiles').select('user_id').limit(1),
          c.from('chat_rooms').select('room_id').limit(1),
          c.from('chat_messages').select('id').limit(1),
          c.from('prank_config').select('key').limit(1),
        ]);
        this._v3TablesReady = !p.error && !r.error && !m.error && !cfg.error;
        if (this._v3TablesReady) {
          const [st, br, ca] = await Promise.all([
            c.from('chat_statuses').select('id').limit(1),
            c.from('chat_broadcasts').select('id').limit(1),
            c.from('chat_calls').select('id').limit(1),
          ]);
          this._v4ExtrasReady = !st.error && !br.error && !ca.error;
        } else {
          this._v4ExtrasReady = false;
        }
      } catch {
        this._v3TablesReady = false;
        this._v4ExtrasReady = false;
      }
      return this._v3TablesReady;
    },

    isChatCloudReady() { return this._v3TablesReady === true; },
    isV4CloudReady() { return this._v4ExtrasReady === true; },

    /* ---------- Optional Supabase Auth Email Integration ---------- */
    async authSignUpEmail(email, password) {
      if (!this.isCloudEnabled()) return null;
      try {
        const { data, error } = await this.getClient().auth.signUp({ email, password });
        if (error) return { ok: false, error: error.message };
        return { ok: true, user: data?.user || null, needsConfirm: !data?.session };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },

    async authSignInEmail(email, password) {
      if (!this.isCloudEnabled()) return null;
      try {
        const { data, error } = await this.getClient().auth.signInWithPassword({ email, password });
        if (error) return { ok: false, error: error.message };
        return { ok: true, user: data?.user || null };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },

    async authSignOut() {
      if (!this.isCloudEnabled()) return;
      try { await this.getClient().auth.signOut(); } catch { /* ignore */ }
    },

    /* ---------- ADMIN PIN ---------- */
    async getAdminPin() {
      if (!this.isCloudEnabled()) {
        const row = await LocalDB.get('settings', 'adminPin');
        return row ? row.value : DEFAULT_ADMIN_PIN;
      }
      try {
        const { data, error } = await this.getClient().from('settings').select('value').eq('key', 'adminPin').maybeSingle();
        if (error) throw error;
        return data?.value ? data.value : DEFAULT_ADMIN_PIN;
      } catch {
        const row = await LocalDB.get('settings', 'adminPin');
        return row ? row.value : DEFAULT_ADMIN_PIN;
      }
    },

    async setAdminPin(newPin) {
      const normalized = normalizeCode(newPin);
      await LocalDB.put('settings', { key: 'adminPin', value: normalized });
      if (!this.isCloudEnabled()) return;
      const { error } = await this.getClient().from('settings').upsert({ key: 'adminPin', value: normalized }, { onConflict: 'key' });
      if (error) throw new Error(`Cloud error: ${error.message}`);
    },

    /* ---------- PRANK SITE CONFIG ---------- */
    async getPrankConfig() {
      const ready = await this.checkV3Tables();
      if (ready) {
        try {
          const { data, error } = await this.getClient().from('prank_config').select('value').eq('key', 'site').maybeSingle();
          if (!error && data?.value) return { ...DEFAULT_PRANK_CONFIG, ...data.value };
        } catch { /* fallback */ }
      }
      const local = await LocalDB.get('prank_config', 'site');
      return local?.value ? { ...DEFAULT_PRANK_CONFIG, ...local.value } : JSON.parse(JSON.stringify(DEFAULT_PRANK_CONFIG));
    },

    async savePrankConfig(config) {
      const payload = { key: 'site', value: config, updated_at: Date.now() };
      await LocalDB.put('prank_config', payload);
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient().from('prank_config').upsert(payload, { onConflict: 'key' });
        if (error) throw new Error(error.message);
      }
      return ready;
    },

    /* ---------- LEGACY v1 MEDIA VAULTS ---------- */
    _mapCloudVault(row) {
      if (!row) return null;
      return {
        code: row.code,
        title: row.title || '',
        items: Array.isArray(row.items) ? row.items : [],
        createdAt: Number(row.created_at) || Date.now(),
        updatedAt: Number(row.updated_at) || Date.now(),
      };
    },
    async _uploadVaultFile(item, vaultCode) {
      const c = this.getClient();
      const bucket = CLOUD_CONFIG.bucketName;
      const cleanExt = item.name?.includes('.') ? item.name.split('.').pop().replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) : (item.mediaType === 'video' ? 'mp4' : 'jpg');
      const safeCode = normalizeCode(vaultCode).replace(/[^A-Z0-9_-]/g, '') || 'VAULT';
      const storagePath = `${safeCode}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${cleanExt}`;
      const { error } = await c.storage.from(bucket).upload(storagePath, item.blob, { contentType: item.mimeType || 'application/octet-stream', upsert: true });
      if (error) throw new Error(`Upload failed (${item.name}): ${error.message}`);
      const { data: pubData } = c.storage.from(bucket).getPublicUrl(storagePath);
      return { id: item.id, name: item.name, mediaType: item.mediaType, mimeType: item.mimeType, size: item.size, storagePath, publicUrl: pubData.publicUrl };
    },
    async _deleteCloudFiles(paths) {
      const valid = (paths || []).filter(Boolean);
      if (!valid.length || !this.isCloudEnabled()) return;
      try { await this.getClient().storage.from(CLOUD_CONFIG.bucketName).remove(valid); } catch { /* ignore */ }
    },
    async getVault(code) {
      const norm = normalizeCode(code);
      if (!this.isCloudEnabled()) return LocalDB.get('vaults', norm);
      const { data, error } = await this.getClient().from('vaults').select('*').eq('code', norm).maybeSingle();
      if (error) throw new Error(error.message);
      return this._mapCloudVault(data);
    },
    async getAllVaults() {
      if (!this.isCloudEnabled()) return (await LocalDB.getAll('vaults')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const { data, error } = await this.getClient().from('vaults').select('*').order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []).map((r) => this._mapCloudVault(r));
    },
    async saveVault(vault, previousItems = []) {
      if (!this.isCloudEnabled()) return LocalDB.put('vaults', vault);
      const finalItems = [];
      for (const item of vault.items || []) {
        finalItems.push(item.blob ? await this._uploadVaultFile(item, vault.code) : { id: item.id, name: item.name, mediaType: item.mediaType, mimeType: item.mimeType, size: item.size, storagePath: item.storagePath, publicUrl: item.publicUrl });
      }
      const { error } = await this.getClient().from('vaults').upsert({ code: normalizeCode(vault.code), title: vault.title, items: finalItems, created_at: vault.createdAt, updated_at: vault.updatedAt }, { onConflict: 'code' });
      if (error) throw new Error(error.message);
      const kept = new Set(finalItems.map((i) => i.storagePath).filter(Boolean));
      const removed = (previousItems || []).map((i) => i.storagePath).filter((p) => p && !kept.has(p));
      if (removed.length) await this._deleteCloudFiles(removed);
    },
    async deleteVault(code, itemsToDelete = [], keepCloudFiles = false) {
      const norm = normalizeCode(code);
      if (!this.isCloudEnabled()) return LocalDB.del('vaults', norm);
      const { error } = await this.getClient().from('vaults').delete().eq('code', norm);
      if (error) throw new Error(error.message);
      if (!keepCloudFiles && itemsToDelete.length) await this._deleteCloudFiles(itemsToDelete.map((i) => i.storagePath).filter(Boolean));
    },

    /* ---------- E2EE PROFILES (Secret Code / Email / Mobile) ---------- */
    async createProfile(profile) {
      const ready = await this.checkV3Tables();
      await LocalDB.put('chat_profiles', profile);
      if (ready) {
        const clean = { ...profile };
        const { error } = await this.getClient().from('chat_profiles').insert(clean);
        if (error) {
          // Graceful fallback if user hasn't added v4 columns yet
          const v3Safe = {
            user_id: clean.user_id,
            auth_hash: clean.auth_hash,
            display_name: clean.display_name,
            avatar_emoji: clean.avatar_emoji,
            avatar_color: clean.avatar_color,
            bio: clean.bio,
            public_key_jwk: clean.public_key_jwk,
            encrypted_bundle: clean.encrypted_bundle,
            is_suspended: clean.is_suspended,
            created_at: clean.created_at,
            last_seen: clean.last_seen,
          };
          const retry = await this.getClient().from('chat_profiles').insert(v3Safe);
          if (retry.error) throw new Error(retry.error.message);
        }
      }
      return profile;
    },

    async updateProfile(userId, patch) {
      const existing = await LocalDB.get('chat_profiles', userId);
      if (existing) await LocalDB.put('chat_profiles', { ...existing, ...patch });
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient().from('chat_profiles').update(patch).eq('user_id', userId);
        if (error) console.warn('Profile cloud update warning:', error.message);
      }
    },

    async getProfileByAuthHash(authHash) {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient().from('chat_profiles').select('*').eq('auth_hash', authHash).maybeSingle();
        if (error) throw new Error(error.message);
        if (data) { await LocalDB.put('chat_profiles', data); return data; }
        return null;
      }
      return LocalDB.getByIndex('chat_profiles', 'auth_hash', authHash);
    },

    /** Finds a pre-SQL local-only profile so we can auto-migrate it to Supabase cloud on login! */
    async getLocalProfileByAuthHash(authHash) {
      try { return await LocalDB.getByIndex('chat_profiles', 'auth_hash', authHash); }
      catch { return null; }
    },

    async clearLocalAuthCache() {
      try {
        const all = await LocalDB.getAll('chat_profiles');
        for (const p of all) await LocalDB.del('chat_profiles', p.user_id);
      } catch { /* ignore */ }
    },

    async getProfileByEmailHash(emailHash) {
      if (!emailHash) return null;
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient().from('chat_profiles').select('*').eq('email_hash', emailHash).maybeSingle();
        if (error) return null;
        if (data) { await LocalDB.put('chat_profiles', data); return data; }
        return null;
      }
      return LocalDB.getByIndex('chat_profiles', 'email_hash', emailHash);
    },

    async getProfileByPhoneHash(phoneHash) {
      if (!phoneHash) return null;
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient().from('chat_profiles').select('*').eq('phone_hash', phoneHash).maybeSingle();
        if (error) return null;
        if (data) { await LocalDB.put('chat_profiles', data); return data; }
        return null;
      }
      return LocalDB.getByIndex('chat_profiles', 'phone_hash', phoneHash);
    },

    /** Finds a friend by Unique ID (HP-...), Email, OR Mobile Number! */
    async findFriendByQuery(rawQuery) {
      const q = String(rawQuery || '').trim();
      if (!q) return null;
      // 1. Direct Unique ID
      const byId = await this.getProfileById(q.toUpperCase());
      if (byId) return byId;
      // 2. Email
      if (window.E2EE.isValidEmail(q)) {
        const eh = await window.E2EE.hashIdentifier('email', window.E2EE.normalizeEmail(q));
        const p = await this.getProfileByEmailHash(eh);
        if (p) { const { auth_hash, encrypted_bundle, ...pub } = p; return pub; }
      }
      // 3. Phone number
      const digits = q.replace(/[^\d]/g, '');
      if (digits.length >= 7) {
        const tries = [q.startsWith('+') ? `+${digits}` : `+91${digits.replace(/^0+/, '')}`, `+${digits}`];
        for (const norm of new Set(tries)) {
          const ph = await window.E2EE.hashIdentifier('phone', norm);
          const p = await this.getProfileByPhoneHash(ph);
          if (p) { const { auth_hash, encrypted_bundle, ...pub } = p; return pub; }
        }
      }
      return null;
    },

    async getProfileById(userId) {
      const uid = String(userId || '').trim().toUpperCase();
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_profiles')
          .select('user_id, display_name, avatar_emoji, avatar_color, avatar_url, bio, email_display, phone_display, privacy_settings, public_key_jwk, is_suspended, created_at, last_seen')
          .eq('user_id', uid)
          .maybeSingle();
        if (!error) return data || null;
        // fallback if v4 columns aren't added yet
        const r2 = await this.getClient()
          .from('chat_profiles')
          .select('user_id, display_name, avatar_emoji, avatar_color, bio, public_key_jwk, is_suspended, created_at, last_seen')
          .eq('user_id', uid)
          .maybeSingle();
        if (r2.error) return null;
        return r2.data || null;
      }
      const p = await LocalDB.get('chat_profiles', uid);
      if (!p) return null;
      const { auth_hash, encrypted_bundle, ...pub } = p;
      return pub;
    },

    async getAllProfilesMetadata() {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_profiles')
          .select('user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen')
          .order('last_seen', { ascending: false })
          .limit(200);
        if (error) throw new Error(error.message);
        return data || [];
      }
      return (await LocalDB.getAll('chat_profiles'))
        .map(({ user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen }) => ({ user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen }))
        .sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0));
    },

    async setProfileSuspended(userId, suspended) { return this.updateProfile(userId, { is_suspended: Boolean(suspended) }); },
    async deleteProfile(userId) {
      await LocalDB.del('chat_profiles', userId);
      if (await this.checkV3Tables()) await this.getClient().from('chat_profiles').delete().eq('user_id', userId);
    },

    /* ---------- ROOMS (DMs, Groups, Channels) ---------- */
    async getRoomsForUser(userId) {
      const uid = String(userId || '').trim().toUpperCase();
      if (await this.checkV3Tables()) {
        const { data, error } = await this.getClient().from('chat_rooms').select('*').contains('members', [uid]).order('updated_at', { ascending: false });
        if (error) throw new Error(error.message);
        return data || [];
      }
      return (await LocalDB.getAll('chat_rooms'))
        .filter((r) => Array.isArray(r.members) && r.members.includes(uid))
        .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    },

    async getRoom(roomId) {
      if (await this.checkV3Tables()) {
        const { data, error } = await this.getClient().from('chat_rooms').select('*').eq('room_id', roomId).maybeSingle();
        if (error) throw new Error(error.message);
        return data || null;
      }
      return LocalDB.get('chat_rooms', roomId);
    },

    async getRoomByInviteCode(code) {
      const norm = normalizeCode(code);
      if (await this.checkV3Tables()) {
        const { data, error } = await this.getClient().from('chat_rooms').select('*').eq('invite_code', norm).maybeSingle();
        if (!error && data) return data;
      }
      const all = await LocalDB.getAll('chat_rooms');
      return all.find((r) => normalizeCode(r.invite_code) === norm) || null;
    },

    async upsertRoom(room) {
      await LocalDB.put('chat_rooms', room);
      if (await this.checkV3Tables()) {
        const { error } = await this.getClient().from('chat_rooms').upsert(room, { onConflict: 'room_id' });
        if (error) {
          // Strip v4 columns if DB is still on v3
          const v3 = { room_id: room.room_id, room_type: room.room_type === 'channel' ? 'group' : room.room_type, members: room.members, encrypted_meta: room.encrypted_meta, wrapped_keys: room.wrapped_keys, created_by: room.created_by, created_at: room.created_at, updated_at: room.updated_at };
          const r2 = await this.getClient().from('chat_rooms').upsert(v3, { onConflict: 'room_id' });
          if (r2.error) throw new Error(r2.error.message);
        }
      }
      return room;
    },

    async updateRoom(roomId, patch) {
      const ex = await LocalDB.get('chat_rooms', roomId);
      if (ex) await LocalDB.put('chat_rooms', { ...ex, ...patch });
      if (await this.checkV3Tables()) {
        const { error } = await this.getClient().from('chat_rooms').update(patch).eq('room_id', roomId);
        if (error) console.warn('Room update warning:', error.message);
      }
    },

    /* ---------- MESSAGES ---------- */
    async getMessages(roomId, limit = 250) {
      const now = Date.now();
      let list = [];
      if (await this.checkV3Tables()) {
        const { data, error } = await this.getClient().from('chat_messages').select('*').eq('room_id', roomId).order('created_at', { ascending: true }).limit(limit);
        if (error) throw new Error(error.message);
        list = data || [];
      } else {
        list = (await LocalDB.getAllByIndex('chat_messages', 'room_id', roomId)).sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
      }
      return list.filter((m) => !m.expires_at || m.expires_at > now);
    },

    async insertMessage(msg) {
      await LocalDB.put('chat_messages', msg);
      if (await this.checkV3Tables()) {
        const { error } = await this.getClient().from('chat_messages').insert(msg);
        if (error) {
          // Strip v4 columns if still v3 schema
          const v3 = { id: msg.id, room_id: msg.room_id, sender_id: msg.sender_id, msg_type: msg.msg_type, ciphertext: msg.ciphertext, iv: msg.iv, media_path: msg.media_path || null, media_mime: msg.media_mime || null, media_iv: msg.media_iv || null, reply_to: msg.reply_to || null, reactions: msg.reactions || {}, read_by: msg.read_by || [], deleted_for_all: false, created_at: msg.created_at };
          const r2 = await this.getClient().from('chat_messages').insert(v3);
          if (r2.error) throw new Error(r2.error.message);
        }
        await this.getClient().from('chat_rooms').update({ updated_at: msg.created_at }).eq('room_id', msg.room_id);
      } else {
        const rm = await LocalDB.get('chat_rooms', msg.room_id);
        if (rm) await LocalDB.put('chat_rooms', { ...rm, updated_at: msg.created_at });
      }
      return msg;
    },

    async updateMessage(msgId, patch) {
      const ex = await LocalDB.get('chat_messages', msgId);
      if (ex) await LocalDB.put('chat_messages', { ...ex, ...patch });
      if (await this.checkV3Tables()) {
        await this.getClient().from('chat_messages').update(patch).eq('id', msgId);
      }
    },

    async clearRoomMessages(roomId) {
      const msgs = await LocalDB.getAllByIndex('chat_messages', 'room_id', roomId);
      for (const m of msgs) await LocalDB.del('chat_messages', m.id);
      if (await this.checkV3Tables()) {
        await this.getClient().from('chat_messages').delete().eq('room_id', roomId);
      }
    },

    /* ---------- 24H STATUS / STORIES ---------- */
    async getStatuses() {
      const now = Date.now();
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        const { data, error } = await this.getClient().from('chat_statuses').select('*').gt('expires_at', now).order('created_at', { ascending: false }).limit(100);
        if (!error) return data || [];
      }
      return (await LocalDB.getAll('chat_statuses'))
        .filter((s) => s.expires_at > now)
        .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    },

    async createStatus(status) {
      await LocalDB.put('chat_statuses', status);
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        const { error } = await this.getClient().from('chat_statuses').insert(status);
        if (error) console.warn('Status cloud error:', error.message);
      }
      return status;
    },

    async updateStatus(id, patch) {
      const ex = await LocalDB.get('chat_statuses', id);
      if (ex) await LocalDB.put('chat_statuses', { ...ex, ...patch });
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        await this.getClient().from('chat_statuses').update(patch).eq('id', id);
      }
    },

    async deleteStatus(id) {
      await LocalDB.del('chat_statuses', id);
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        await this.getClient().from('chat_statuses').delete().eq('id', id);
      }
    },

    /* ---------- BROADCAST LISTS ---------- */
    async getBroadcasts(ownerId) {
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        const { data, error } = await this.getClient().from('chat_broadcasts').select('*').eq('owner_id', ownerId).order('updated_at', { ascending: false });
        if (!error) return data || [];
      }
      return (await LocalDB.getAll('chat_broadcasts'))
        .filter((b) => b.owner_id === ownerId)
        .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    },

    async upsertBroadcast(b) {
      await LocalDB.put('chat_broadcasts', b);
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        await this.getClient().from('chat_broadcasts').upsert(b, { onConflict: 'id' });
      }
      return b;
    },

    async deleteBroadcast(id) {
      await LocalDB.del('chat_broadcasts', id);
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        await this.getClient().from('chat_broadcasts').delete().eq('id', id);
      }
    },

    /* ---------- CALL HISTORY ---------- */
    async getCallsForUser(userId) {
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        const { data, error } = await this.getClient()
          .from('chat_calls')
          .select('*')
          .or(`caller_id.eq.${userId},callee_id.eq.${userId}`)
          .order('created_at', { ascending: false })
          .limit(50);
        if (!error) return data || [];
      }
      return (await LocalDB.getAll('chat_calls'))
        .filter((c) => c.caller_id === userId || c.callee_id === userId)
        .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    },

    async logCall(call) {
      await LocalDB.put('chat_calls', call);
      if (await this.checkV3Tables() && this._v4ExtrasReady) {
        await this.getClient().from('chat_calls').insert(call);
      }
    },

    /* ---------- STATS ---------- */
    async getChatStats() {
      const ready = await this.checkV3Tables();
      if (ready) {
        const c = this.getClient();
        const [p, r, m] = await Promise.all([
          c.from('chat_profiles').select('user_id', { count: 'exact', head: true }),
          c.from('chat_rooms').select('room_id', { count: 'exact', head: true }),
          c.from('chat_messages').select('id', { count: 'exact', head: true }),
        ]);
        return { users: p.count || 0, rooms: r.count || 0, messages: m.count || 0, cloudReady: true, v4Ready: Boolean(this._v4ExtrasReady) };
      }
      const [p, r, m] = await Promise.all([LocalDB.getAll('chat_profiles'), LocalDB.getAll('chat_rooms'), LocalDB.getAll('chat_messages')]);
      return { users: p.length, rooms: r.length, messages: m.length, cloudReady: false, v4Ready: false };
    },

    /* ---------- MEDIA (encrypted or public avatar/status) ---------- */
    async uploadEncryptedMedia(encryptedBlob, folder, ext = 'enc') {
      const safe = String(folder).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const path = `e2ee/${safe}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      if ((await this.checkV3Tables()) && this.isCloudEnabled()) {
        const { error } = await this.getClient().storage.from(CLOUD_CONFIG.bucketName).upload(path, encryptedBlob, { contentType: 'application/octet-stream', upsert: false });
        if (error) throw new Error(error.message);
        return path;
      }
      await LocalDB.put('e2ee_media', { path, buffer: await encryptedBlob.arrayBuffer() });
      return `local:${path}`;
    },

    async uploadPublicAsset(blob, folder, ext = 'jpg') {
      const safe = String(folder).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      const path = `public/${safe}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
      if (this.isCloudEnabled()) {
        const { error } = await this.getClient().storage.from(CLOUD_CONFIG.bucketName).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true });
        if (!error) {
          const { data } = this.getClient().storage.from(CLOUD_CONFIG.bucketName).getPublicUrl(path);
          return data.publicUrl;
        }
      }
      return new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(blob);
      });
    },

    async downloadEncryptedMedia(mediaPath) {
      if (!mediaPath) return null;
      if (mediaPath.startsWith('local:')) {
        const e = await LocalDB.get('e2ee_media', mediaPath.slice(6));
        return e ? e.buffer : null;
      }
      if (!this.isCloudEnabled()) return null;
      const { data, error } = await this.getClient().storage.from(CLOUD_CONFIG.bucketName).download(mediaPath);
      if (error) return null;
      return data.arrayBuffer();
    },

    /* ---------- REALTIME (Rooms, Messages, Typing, Presence, WebRTC Calls, Watch Together) ---------- */
    subscribeRoom(roomId, { onMessage, onMessageUpdate, onTyping }) {
      const key = `room_${roomId}`;
      this.unsubscribe(key);
      if (!this.isCloudEnabled()) return null;
      const ch = this.getClient().channel(`prank_e2ee_${roomId}`, { config: { broadcast: { self: false } } });
      if (this._v3TablesReady) {
        ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` }, (p) => onMessage?.(p.new));
        ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` }, (p) => onMessageUpdate?.(p.new));
      }
      ch.on('broadcast', { event: 'typing' }, ({ payload }) => onTyping?.(payload));
      ch.subscribe();
      this._channels[key] = ch;
      return ch;
    },

    sendTyping(roomId, userId, displayName, isTyping) {
      this._channels[`room_${roomId}`]?.send({ type: 'broadcast', event: 'typing', payload: { userId, displayName, isTyping } });
    },

    /** Global user mailbox channel for incoming WebRTC calls & Watch Together invites */
    subscribeUserSignals(myUserId, { onCallSignal, onWatchEvent }) {
      const key = 'user_signals';
      this.unsubscribe(key);
      if (!this.isCloudEnabled()) return null;
      const ch = this.getClient().channel(`prank_sig_${myUserId}`, { config: { broadcast: { self: false } } });
      ch.on('broadcast', { event: 'call_signal' }, ({ payload }) => onCallSignal?.(payload));
      ch.on('broadcast', { event: 'watch_event' }, ({ payload }) => onWatchEvent?.(payload));
      ch.subscribe();
      this._channels[key] = ch;
      return ch;
    },

    async sendUserSignal(targetUserId, eventName, payload) {
      if (!this.isCloudEnabled()) return;
      const ch = this.getClient().channel(`prank_sig_${targetUserId}`);
      await new Promise((resolve) => {
        ch.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            ch.send({ type: 'broadcast', event: eventName, payload }).finally(() => {
              setTimeout(() => { this.getClient().removeChannel(ch); resolve(); }, 400);
            });
          }
        });
        setTimeout(resolve, 2500);
      });
    },

    subscribePresence(myUserId, onSync) {
      const key = 'global_presence';
      this.unsubscribe(key);
      if (!this.isCloudEnabled()) return null;
      const ch = this.getClient().channel('prank_v4_presence', { config: { presence: { key: myUserId } } });
      ch.on('presence', { event: 'sync' }, () => onSync?.(new Set(Object.keys(ch.presenceState()))));
      ch.subscribe(async (s) => { if (s === 'SUBSCRIBED') { try { await ch.track({ online_at: Date.now() }); } catch { /* ignore */ } } });
      this._channels[key] = ch;
      return ch;
    },

    subscribeRoomsUpdates(onAnyChange) {
      const key = 'global_rooms';
      this.unsubscribe(key);
      if (!this.isCloudEnabled() || !this._v3TablesReady) return null;
      const ch = this.getClient().channel('prank_v4_rooms')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_rooms' }, (p) => onAnyChange?.(p))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => onAnyChange?.(p))
        .subscribe();
      this._channels[key] = ch;
      return ch;
    },

    unsubscribe(key) {
      if (this._channels[key]) {
        try { this.getClient()?.removeChannel(this._channels[key]); } catch { /* ignore */ }
        delete this._channels[key];
      }
    },
    unsubscribeAll() { Object.keys(this._channels).forEach((k) => this.unsubscribe(k)); },

    async runDiagnostics() {
      if (!this.isCloudEnabled()) {
        return { cloudEnabled: false, tables: {}, bucketOk: false, v3Ready: false, message: 'Running in Local Browser Mode.' };
      }
      const c = this.getClient();
      const names = ['vaults', 'settings', 'chat_profiles', 'chat_rooms', 'chat_messages', 'chat_statuses', 'chat_broadcasts', 'chat_calls', 'prank_config'];
      const tables = {};
      await Promise.all(names.map(async (t) => {
        const r = await c.from(t).select('*', { count: 'exact', head: true });
        tables[t] = { ok: !r.error, count: r.count || 0, error: r.error ? r.error.message : null };
      }));
      const b = await c.storage.from(CLOUD_CONFIG.bucketName).list('', { limit: 1 });
      const v3Ready = tables.chat_profiles.ok && tables.chat_rooms.ok && tables.chat_messages.ok && tables.prank_config.ok;
      const v4Ready = v3Ready && tables.chat_statuses.ok && tables.chat_broadcasts.ok && tables.chat_calls.ok;
      this._v3TablesReady = v3Ready;
      this._v4ExtrasReady = v4Ready;
      return {
        cloudEnabled: true,
        tables,
        bucketOk: !b.error,
        v3Ready,
        v4Ready,
        message: v4Ready
          ? 'All v4 WhatsApp tables, storage bucket, and Realtime are live!'
          : 'Run supabase-v4-setup.sql once in Supabase SQL Editor to activate full cloud sync (Status, Broadcasts, Calls, Chats).',
      };
    },
  };

  window.StorageService = StorageService;
  window.LocalDB = LocalDB;
})(window);
