/* ============================================================
 * PrankSite v3 — Unified Cloud (Supabase) & Local Storage Layer
 * Keeps 100% compatibility with existing v1 `vaults` + `settings`
 * tables and `vault-media` storage bucket, while adding v3:
 *   • `chat_profiles`  (public IDs, public ECDH keys, encrypted bundles)
 *   • `chat_rooms`     (DMs & groups with per-member wrapped keys)
 *   • `chat_messages`  (AES-GCM-256 ciphertext + encrypted media refs)
 *   • `prank_config`   (dynamic prank CMS managed from Admin Panel)
 * Graceful IndexedDB fallback if v3 SQL setup hasn't been run yet.
 * ============================================================ */
(function (window) {
  'use strict';

  const CLOUD_CONFIG = {
    supabaseUrl: 'https://yskkteesczczmztwsyjk.supabase.co',
    supabasePublishableKey: 'sb_publishable_SZqa16w6_W3lu_-ZGjRvbg_H2gMqD5M',
    bucketName: 'vault-media',
  };

  const DEFAULT_ADMIN_PIN = 'ADMIN123';
  const DB_NAME = 'PrankSiteV3DB';
  const DB_VERSION = 2;

  const DEFAULT_PRANK_CONFIG = {
    badge: '100% Harmless Internet Fun',
    title: 'PRANK WEBSITE',
    subtitle:
      'Pick a hilarious gag below to surprise your friends with cracked screens, stuck updates, comedy sound effects, and fake breaking news!',
    announcement: '',
    pranks: [
      {
        id: 'cracked-screen',
        emoji: '📱',
        title: 'Fake Cracked Screen',
        desc: 'Tap anywhere to shatter the display into realistic spiderweb cracks with crunch audio!',
        color: 'amber',
        btnText: 'Shatter Screen',
        enabled: true,
      },
      {
        id: 'endless-update',
        emoji: '⏳',
        title: 'Endless 99% Update',
        desc: 'Locks the screen on "Installing updates... 99%" forever with sneaky fake status texts.',
        color: 'sky',
        btnText: 'Start Fake Update',
        enabled: true,
      },
      {
        id: 'airhorn-blast',
        emoji: '🔊',
        title: 'Airhorn & Soundboard',
        desc: 'Classic comedy airhorn, Vine boom, sad trombone, police siren, crickets & more!',
        color: 'rose',
        btnText: 'Open Soundboard',
        enabled: true,
      },
      {
        id: 'battery-freeze',
        emoji: '🔋',
        title: '1% Battery Freeze',
        desc: 'Flashes a dramatic low-battery alert whose "OK" button runs away from your finger.',
        color: 'emerald',
        btnText: 'Trigger 1% Alert',
        enabled: true,
      },
      {
        id: 'runaway-button',
        emoji: '🖱️',
        title: 'Runaway Prize Button',
        desc: 'Challenge friends to claim ₹10,000 by clicking a button that dodges every tap!',
        color: 'purple',
        btnText: 'Try to Click It',
        enabled: true,
      },
      {
        id: 'breaking-news',
        emoji: '🤡',
        title: 'April Fools News Maker',
        desc: 'Create hilarious TV breaking-news cards with your friend’s name and download as PNG.',
        color: 'orange',
        btnText: 'Make Fake News',
        enabled: true,
      },
      {
        id: 'virus-scan',
        emoji: '🦠',
        title: 'Fake Virus Alert',
        desc: 'Harmless dramatic scan that detects "Too Much Cringe" and ends in a laugh.',
        color: 'lime',
        btnText: 'Run Joke Scan',
        enabled: true,
      },
      {
        id: 'bsod',
        emoji: '💻',
        title: 'Blue Screen Crash',
        desc: 'Instant classic fake system crash screen — press ESC or triple-tap to escape.',
        color: 'indigo',
        btnText: 'Fake Crash',
        enabled: true,
      },
      {
        id: 'confetti',
        emoji: '🎊',
        title: 'Party Confetti Cannon',
        desc: 'Blast rainbow confetti across the screen with a celebratory fanfare horn.',
        color: 'pink',
        btnText: 'Fire Confetti',
        enabled: true,
      },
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
          if (!db.objectStoreNames.contains('vaults')) {
            db.createObjectStore('vaults', { keyPath: 'code' });
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('chat_profiles')) {
            const s = db.createObjectStore('chat_profiles', { keyPath: 'user_id' });
            s.createIndex('auth_hash', 'auth_hash', { unique: true });
          }
          if (!db.objectStoreNames.contains('chat_rooms')) {
            db.createObjectStore('chat_rooms', { keyPath: 'room_id' });
          }
          if (!db.objectStoreNames.contains('chat_messages')) {
            const s = db.createObjectStore('chat_messages', { keyPath: 'id' });
            s.createIndex('room_id', 'room_id', { unique: false });
          }
          if (!db.objectStoreNames.contains('prank_config')) {
            db.createObjectStore('prank_config', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('e2ee_media')) {
            db.createObjectStore('e2ee_media', { keyPath: 'path' });
          }
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(this.db);
        };
        req.onerror = (e) => reject(e.target.error || new Error('IndexedDB failed to open.'));
      });
    },
    async get(store, key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const r = tx.objectStore(store).get(key);
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => reject(r.error);
      });
    },
    async getAll(store) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const r = tx.objectStore(store).getAll();
        r.onsuccess = () => resolve(r.result || []);
        r.onerror = () => reject(r.error);
      });
    },
    async put(store, value) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
      });
    },
    async del(store, key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async getByIndex(store, idxName, val) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const r = tx.objectStore(store).index(idxName).get(val);
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => reject(r.error);
      });
    },
    async getAllByIndex(store, idxName, val) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const r = tx.objectStore(store).index(idxName).getAll(val);
        r.onsuccess = () => resolve(r.result || []);
        r.onerror = () => reject(r.error);
      });
    },
  };

  function normalizeCode(str) {
    return String(str || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  /* ---------------- Unified Storage Service ---------------- */
  const StorageService = {
    _client: null,
    _v3TablesReady: null, // null = unchecked, true = live cloud v3, false = local fallback for chat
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
          {
            realtime: {
              params: { eventsPerSecond: 10 },
            },
          }
        );
      }
      return this._client;
    },

    /** Checks whether v3 chat tables have been created in Supabase yet */
    async checkV3Tables(force = false) {
      if (!this.isCloudEnabled()) {
        this._v3TablesReady = false;
        return false;
      }
      if (this._v3TablesReady !== null && !force) return this._v3TablesReady;
      try {
        const client = this.getClient();
        const [p, r, m, c] = await Promise.all([
          client.from('chat_profiles').select('user_id').limit(1),
          client.from('chat_rooms').select('room_id').limit(1),
          client.from('chat_messages').select('id').limit(1),
          client.from('prank_config').select('key').limit(1),
        ]);
        this._v3TablesReady = !p.error && !r.error && !m.error && !c.error;
      } catch {
        this._v3TablesReady = false;
      }
      return this._v3TablesReady;
    },

    isChatCloudReady() {
      return this._v3TablesReady === true;
    },

    /* ---------- ADMIN PIN (v1 compatible `settings` table) ---------- */
    async getAdminPin() {
      if (!this.isCloudEnabled()) {
        const row = await LocalDB.get('settings', 'adminPin');
        return row ? row.value : DEFAULT_ADMIN_PIN;
      }
      try {
        const { data, error } = await this.getClient()
          .from('settings')
          .select('value')
          .eq('key', 'adminPin')
          .maybeSingle();
        if (error) throw error;
        return data && data.value ? data.value : DEFAULT_ADMIN_PIN;
      } catch (err) {
        console.warn('Admin PIN cloud read fallback:', err);
        const row = await LocalDB.get('settings', 'adminPin');
        return row ? row.value : DEFAULT_ADMIN_PIN;
      }
    },

    async setAdminPin(newPin) {
      const normalized = normalizeCode(newPin);
      await LocalDB.put('settings', { key: 'adminPin', value: normalized });
      if (!this.isCloudEnabled()) return;
      const { error } = await this.getClient()
        .from('settings')
        .upsert({ key: 'adminPin', value: normalized }, { onConflict: 'key' });
      if (error) throw new Error(`Cloud error: ${error.message}`);
    },

    /* ---------- PUBLIC PRANK SITE CONFIG ---------- */
    async getPrankConfig() {
      const ready = await this.checkV3Tables();
      if (ready) {
        try {
          const { data, error } = await this.getClient()
            .from('prank_config')
            .select('value')
            .eq('key', 'site')
            .maybeSingle();
          if (!error && data && data.value) {
            return { ...DEFAULT_PRANK_CONFIG, ...data.value };
          }
        } catch (err) {
          console.warn('prank_config fallback:', err);
        }
      }
      const local = await LocalDB.get('prank_config', 'site');
      return local && local.value ? { ...DEFAULT_PRANK_CONFIG, ...local.value } : JSON.parse(JSON.stringify(DEFAULT_PRANK_CONFIG));
    },

    async savePrankConfig(config) {
      const payload = { key: 'site', value: config, updated_at: Date.now() };
      await LocalDB.put('prank_config', payload);
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient()
          .from('prank_config')
          .upsert(payload, { onConflict: 'key' });
        if (error) throw new Error(`Could not save prank config: ${error.message}`);
      }
      return ready;
    },

    /* ---------- LEGACY v1 MEDIA VAULTS (100% preserved) ---------- */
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
      const client = this.getClient();
      const bucket = CLOUD_CONFIG.bucketName || 'vault-media';
      const file = item.blob;
      const cleanExt = item.name && item.name.includes('.')
        ? item.name.split('.').pop().replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)
        : (item.mediaType === 'video' ? 'mp4' : 'jpg');
      const safeCode = normalizeCode(vaultCode).replace(/[^A-Z0-9_-]/g, '') || 'VAULT';
      const storagePath = `${safeCode}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${cleanExt}`;
      const { error } = await client.storage.from(bucket).upload(storagePath, file, {
        contentType: item.mimeType || file.type || 'application/octet-stream',
        upsert: true,
      });
      if (error) throw new Error(`Upload failed (${item.name}): ${error.message}`);
      const { data: pubData } = client.storage.from(bucket).getPublicUrl(storagePath);
      return {
        id: item.id,
        name: item.name,
        mediaType: item.mediaType,
        mimeType: item.mimeType,
        size: item.size,
        storagePath,
        publicUrl: pubData.publicUrl,
      };
    },

    async _deleteCloudFiles(paths) {
      const validPaths = (paths || []).filter(Boolean);
      if (!validPaths.length || !this.isCloudEnabled()) return;
      try {
        await this.getClient().storage.from(CLOUD_CONFIG.bucketName).remove(validPaths);
      } catch (err) {
        console.warn('Cloud file cleanup warning:', err);
      }
    },

    async getVault(code) {
      const normalized = normalizeCode(code);
      if (!this.isCloudEnabled()) return LocalDB.get('vaults', normalized);
      const { data, error } = await this.getClient()
        .from('vaults')
        .select('*')
        .eq('code', normalized)
        .maybeSingle();
      if (error) throw new Error(`Cloud error: ${error.message}`);
      return this._mapCloudVault(data);
    },

    async getAllVaults() {
      if (!this.isCloudEnabled()) {
        const list = await LocalDB.getAll('vaults');
        return list.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      }
      const { data, error } = await this.getClient()
        .from('vaults')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw new Error(`Cloud error: ${error.message}`);
      return (data || []).map((row) => this._mapCloudVault(row));
    },

    async saveVault(vault, previousItems = []) {
      if (!this.isCloudEnabled()) return LocalDB.put('vaults', vault);
      const client = this.getClient();
      const finalItems = [];
      for (const item of vault.items || []) {
        if (item.blob) {
          finalItems.push(await this._uploadVaultFile(item, vault.code));
        } else {
          finalItems.push({
            id: item.id,
            name: item.name,
            mediaType: item.mediaType,
            mimeType: item.mimeType,
            size: item.size,
            storagePath: item.storagePath,
            publicUrl: item.publicUrl,
          });
        }
      }
      const { error } = await client.from('vaults').upsert(
        {
          code: normalizeCode(vault.code),
          title: vault.title,
          items: finalItems,
          created_at: vault.createdAt,
          updated_at: vault.updatedAt,
        },
        { onConflict: 'code' }
      );
      if (error) throw new Error(`Could not save vault: ${error.message}`);
      const keptPaths = new Set(finalItems.map((i) => i.storagePath).filter(Boolean));
      const removedPaths = (previousItems || [])
        .map((i) => i.storagePath)
        .filter((p) => p && !keptPaths.has(p));
      if (removedPaths.length) await this._deleteCloudFiles(removedPaths);
    },

    async deleteVault(code, itemsToDelete = [], keepCloudFiles = false) {
      const normalized = normalizeCode(code);
      if (!this.isCloudEnabled()) return LocalDB.del('vaults', normalized);
      const { error } = await this.getClient().from('vaults').delete().eq('code', normalized);
      if (error) throw new Error(`Could not delete vault: ${error.message}`);
      if (!keepCloudFiles && itemsToDelete.length) {
        await this._deleteCloudFiles(itemsToDelete.map((i) => i.storagePath).filter(Boolean));
      }
    },

    /* ---------- E2EE CHAT PROFILES ---------- */
    async createProfile(profile) {
      const ready = await this.checkV3Tables();
      await LocalDB.put('chat_profiles', profile);
      if (ready) {
        const { error } = await this.getClient().from('chat_profiles').insert(profile);
        if (error) throw new Error(`Could not create profile: ${error.message}`);
      }
      return profile;
    },

    async updateProfile(userId, patch) {
      const ready = await this.checkV3Tables();
      const existing = await LocalDB.get('chat_profiles', userId);
      if (existing) await LocalDB.put('chat_profiles', { ...existing, ...patch });
      if (ready) {
        const { error } = await this.getClient()
          .from('chat_profiles')
          .update(patch)
          .eq('user_id', userId);
        if (error) throw new Error(`Could not update profile: ${error.message}`);
      }
    },

    async getProfileByAuthHash(authHash) {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_profiles')
          .select('*')
          .eq('auth_hash', authHash)
          .maybeSingle();
        if (error) throw new Error(`Profile lookup error: ${error.message}`);
        if (data) {
          await LocalDB.put('chat_profiles', data);
          return data;
        }
        return null;
      }
      return LocalDB.getByIndex('chat_profiles', 'auth_hash', authHash);
    },

    async getProfileById(userId) {
      const uid = String(userId || '').trim().toUpperCase();
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_profiles')
          .select('user_id, display_name, avatar_emoji, avatar_color, bio, public_key_jwk, is_suspended, created_at, last_seen')
          .eq('user_id', uid)
          .maybeSingle();
        if (error) throw new Error(`User lookup error: ${error.message}`);
        return data || null;
      }
      const p = await LocalDB.get('chat_profiles', uid);
      if (!p) return null;
      const { auth_hash, encrypted_bundle, ...pub } = p;
      return pub;
    },

    /** Admin metadata view — NEVER selects auth_hash or encrypted_bundle! */
    async getAllProfilesMetadata() {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_profiles')
          .select('user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen')
          .order('last_seen', { ascending: false })
          .limit(200);
        if (error) throw new Error(`Profiles fetch failed: ${error.message}`);
        return data || [];
      }
      const all = await LocalDB.getAll('chat_profiles');
      return all
        .map(({ user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen }) => ({
          user_id, display_name, avatar_emoji, avatar_color, is_suspended, created_at, last_seen,
        }))
        .sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0));
    },

    async setProfileSuspended(userId, suspended) {
      return this.updateProfile(userId, { is_suspended: Boolean(suspended) });
    },

    async deleteProfile(userId) {
      await LocalDB.del('chat_profiles', userId);
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient().from('chat_profiles').delete().eq('user_id', userId);
        if (error) throw new Error(`Could not delete profile: ${error.message}`);
      }
    },

    /* ---------- E2EE CHAT ROOMS ---------- */
    async getRoomsForUser(userId) {
      const uid = String(userId || '').trim().toUpperCase();
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_rooms')
          .select('*')
          .contains('members', [uid])
          .order('updated_at', { ascending: false });
        if (error) throw new Error(`Rooms fetch failed: ${error.message}`);
        return data || [];
      }
      const all = await LocalDB.getAll('chat_rooms');
      return all
        .filter((r) => Array.isArray(r.members) && r.members.includes(uid))
        .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    },

    async getRoom(roomId) {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_rooms')
          .select('*')
          .eq('room_id', roomId)
          .maybeSingle();
        if (error) throw new Error(`Room fetch failed: ${error.message}`);
        return data || null;
      }
      return LocalDB.get('chat_rooms', roomId);
    },

    async upsertRoom(room) {
      await LocalDB.put('chat_rooms', room);
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient()
          .from('chat_rooms')
          .upsert(room, { onConflict: 'room_id' });
        if (error) throw new Error(`Could not save room: ${error.message}`);
      }
      return room;
    },

    async getChatStats() {
      const ready = await this.checkV3Tables();
      if (ready) {
        const c = this.getClient();
        const [p, r, m] = await Promise.all([
          c.from('chat_profiles').select('user_id', { count: 'exact', head: true }),
          c.from('chat_rooms').select('room_id', { count: 'exact', head: true }),
          c.from('chat_messages').select('id', { count: 'exact', head: true }),
        ]);
        return {
          users: p.count || 0,
          rooms: r.count || 0,
          messages: m.count || 0,
          cloudReady: true,
        };
      }
      const [p, r, m] = await Promise.all([
        LocalDB.getAll('chat_profiles'),
        LocalDB.getAll('chat_rooms'),
        LocalDB.getAll('chat_messages'),
      ]);
      return {
        users: p.length,
        rooms: r.length,
        messages: m.length,
        cloudReady: false,
      };
    },

    /* ---------- E2EE MESSAGES ---------- */
    async getMessages(roomId, limit = 200) {
      const ready = await this.checkV3Tables();
      if (ready) {
        const { data, error } = await this.getClient()
          .from('chat_messages')
          .select('*')
          .eq('room_id', roomId)
          .order('created_at', { ascending: true })
          .limit(limit);
        if (error) throw new Error(`Messages fetch failed: ${error.message}`);
        return data || [];
      }
      const list = await LocalDB.getAllByIndex('chat_messages', 'room_id', roomId);
      return list.sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
    },

    async insertMessage(msg) {
      await LocalDB.put('chat_messages', msg);
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient().from('chat_messages').insert(msg);
        if (error) throw new Error(`Send failed: ${error.message}`);
        await this.getClient()
          .from('chat_rooms')
          .update({ updated_at: msg.created_at })
          .eq('room_id', msg.room_id);
      } else {
        const room = await LocalDB.get('chat_rooms', msg.room_id);
        if (room) await LocalDB.put('chat_rooms', { ...room, updated_at: msg.created_at });
      }
      return msg;
    },

    async updateMessage(msgId, patch) {
      const existing = await LocalDB.get('chat_messages', msgId);
      if (existing) await LocalDB.put('chat_messages', { ...existing, ...patch });
      const ready = await this.checkV3Tables();
      if (ready) {
        const { error } = await this.getClient()
          .from('chat_messages')
          .update(patch)
          .eq('id', msgId);
        if (error) throw new Error(`Update failed: ${error.message}`);
      }
    },

    /* ---------- ENCRYPTED MEDIA UPLOAD / DOWNLOAD (vault-media/e2ee/...) ---------- */
    async uploadEncryptedMedia(encryptedBlob, roomId, ext = 'enc') {
      const safeRoom = String(roomId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const path = `e2ee/${safeRoom}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const ready = await this.checkV3Tables();
      if (ready && this.isCloudEnabled()) {
        const { error } = await this.getClient().storage
          .from(CLOUD_CONFIG.bucketName)
          .upload(path, encryptedBlob, {
            contentType: 'application/octet-stream',
            upsert: false,
          });
        if (error) throw new Error(`Encrypted upload failed: ${error.message}`);
        return path;
      }
      // Local fallback inside IndexedDB
      const buf = await encryptedBlob.arrayBuffer();
      await LocalDB.put('e2ee_media', { path, buffer: buf });
      return `local:${path}`;
    },

    async downloadEncryptedMedia(mediaPath) {
      if (!mediaPath) return null;
      if (mediaPath.startsWith('local:')) {
        const entry = await LocalDB.get('e2ee_media', mediaPath.slice(6));
        return entry ? entry.buffer : null;
      }
      if (!this.isCloudEnabled()) return null;
      const { data, error } = await this.getClient().storage
        .from(CLOUD_CONFIG.bucketName)
        .download(mediaPath);
      if (error) {
        console.warn('Media download failed:', error);
        return null;
      }
      return data.arrayBuffer();
    },

    /* ---------- SUPABASE REALTIME (Postgres Changes + Broadcast + Presence) ---------- */
    subscribeRoom(roomId, { onMessage, onMessageUpdate, onTyping, onSignal }) {
      const key = `room_${roomId}`;
      this.unsubscribe(key);
      if (!this.isCloudEnabled()) return null;
      const client = this.getClient();
      const ch = client.channel(`prank_e2ee_${roomId}`, {
        config: { broadcast: { self: false } },
      });

      if (this._v3TablesReady) {
        ch.on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` },
          (payload) => onMessage && onMessage(payload.new)
        );
        ch.on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` },
          (payload) => onMessageUpdate && onMessageUpdate(payload.new)
        );
      }
      ch.on('broadcast', { event: 'typing' }, ({ payload }) => onTyping && onTyping(payload));
      ch.on('broadcast', { event: 'signal' }, ({ payload }) => onSignal && onSignal(payload));

      ch.subscribe();
      this._channels[key] = ch;
      return ch;
    },

    sendTyping(roomId, userId, displayName, isTyping) {
      const ch = this._channels[`room_${roomId}`];
      if (!ch) return;
      ch.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId, displayName, isTyping, ts: Date.now() },
      });
    },

    subscribePresence(myUserId, onSync) {
      const key = 'global_presence';
      this.unsubscribe(key);
      if (!this.isCloudEnabled()) return null;
      const client = this.getClient();
      const ch = client.channel('prank_v3_presence', {
        config: { presence: { key: myUserId } },
      });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        const onlineIds = new Set(Object.keys(state));
        onSync && onSync(onlineIds);
      });
      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try {
            await ch.track({ online_at: Date.now() });
          } catch { /* ignore */ }
        }
      });
      this._channels[key] = ch;
      return ch;
    },

    subscribeRoomsUpdates(onAnyChange) {
      const key = 'global_rooms';
      this.unsubscribe(key);
      if (!this.isCloudEnabled() || !this._v3TablesReady) return null;
      const ch = this.getClient()
        .channel('prank_v3_rooms')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_rooms' }, (p) => {
          onAnyChange && onAnyChange(p);
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => {
          onAnyChange && onAnyChange(p);
        })
        .subscribe();
      this._channels[key] = ch;
      return ch;
    },

    unsubscribe(key) {
      if (this._channels[key]) {
        try {
          this.getClient()?.removeChannel(this._channels[key]);
        } catch { /* ignore */ }
        delete this._channels[key];
      }
    },

    unsubscribeAll() {
      Object.keys(this._channels).forEach((k) => this.unsubscribe(k));
    },

    /* ---------- CLOUD DIAGNOSTICS ---------- */
    async runDiagnostics() {
      if (!this.isCloudEnabled()) {
        return {
          cloudEnabled: false,
          tables: {},
          bucketOk: false,
          v3Ready: false,
          message: 'Running in Local Browser Mode (no Supabase client loaded).',
        };
      }
      const client = this.getClient();
      const tableNames = ['vaults', 'settings', 'chat_profiles', 'chat_rooms', 'chat_messages', 'prank_config'];
      const tables = {};
      await Promise.all(
        tableNames.map(async (t) => {
          const r = await client.from(t).select('*', { count: 'exact', head: true });
          tables[t] = { ok: !r.error, count: r.count || 0, error: r.error ? r.error.message : null };
        })
      );
      const b = await client.storage.from(CLOUD_CONFIG.bucketName).list('', { limit: 1 });
      const bucketOk = !b.error;
      const v3Ready = tables.chat_profiles.ok && tables.chat_rooms.ok && tables.chat_messages.ok && tables.prank_config.ok;
      this._v3TablesReady = v3Ready;
      return {
        cloudEnabled: true,
        tables,
        bucketOk,
        bucketError: b.error ? b.error.message : null,
        v3Ready,
        message: v3Ready
          ? 'All v1 + v3 Supabase tables, storage bucket, and Realtime are live!'
          : 'Core v1 tables are connected. Run supabase-v3-setup.sql once in Supabase SQL Editor to activate cross-device E2EE cloud chat!',
      };
    },
  };

  window.StorageService = StorageService;
  window.LocalDB = LocalDB;
})(window);
