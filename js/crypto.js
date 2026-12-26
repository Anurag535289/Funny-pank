/* ============================================================
 * PrankSite v3 — Client-Side Web Crypto E2EE Engine
 * All encryption/decryption happens 100% locally in the browser.
 * Server / Supabase / Admin NEVER see secret codes, private keys,
 * plaintext messages, or decrypted images.
 * ============================================================ */
(function (window) {
  'use strict';

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const PBKDF2_ITERS = 150000;
  const AUTH_SALT = 'PRANKSITE_V3_AUTH_SALT_2026_E2EE';
  const WRAP_SALT = 'PRANKSITE_V3_WRAP_SALT_2026_E2EE';

  function bufToB64(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function b64ToBuf(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function bufToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function normalizeSecret(secret) {
    return String(secret || '').trim().replace(/\s+/g, '');
  }

  function randomChars(alphabet, len) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    let out = '';
    for (let i = 0; i < len; i++) out += alphabet[arr[i] % alphabet.length];
    return out;
  }

  const E2EE = {
    isSupported() {
      return Boolean(window.crypto && window.crypto.subtle);
    },

    /** Generates a shareable Unique User ID like HP-7K2M-9X4Q */
    generateUserId() {
      const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      return `HP-${randomChars(alpha, 4)}-${randomChars(alpha, 4)}`;
    },

    /** Generates a strong, easy-to-paste Secret Access Code (~96 bits entropy) */
    generateSecretCode() {
      const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
      return `KEY-${randomChars(alpha, 5)}-${randomChars(alpha, 5)}-${randomChars(alpha, 5)}-${randomChars(alpha, 5)}`;
    },

    /** Generates a deterministic DM room ID for any two users */
    getDmRoomId(idA, idB) {
      const sorted = [String(idA).trim().toUpperCase(), String(idB).trim().toUpperCase()].sort();
      return `dm_${sorted[0]}_${sorted[1]}`;
    },

    generateRoomId(prefix = 'grp') {
      return `${prefix}_${Date.now().toString(36)}_${randomChars('abcdefghijklmnopqrstuvwxyz0123456789', 8)}`;
    },

    generateMsgId() {
      return `msg_${Date.now().toString(36)}_${randomChars('abcdefghijklmnopqrstuvwxyz0123456789', 8)}`;
    },

    generateInviteCode() {
      const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      return `GRP-${randomChars(alpha, 4)}-${randomChars(alpha, 4)}`;
    },

    normalizeEmail(email) {
      return String(email || '').trim().toLowerCase();
    },

    isValidEmail(email) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(this.normalizeEmail(email));
    },

    normalizePhone(countryCode, rawPhone) {
      const cc = String(countryCode || '+91').replace(/[^\d]/g, '') || '91';
      let num = String(rawPhone || '').replace(/[^\d]/g, '');
      if (rawPhone && String(rawPhone).trim().startsWith('+')) {
        return '+' + num;
      }
      num = num.replace(/^0+/, '');
      return num.length >= 6 ? `+${cc}${num}` : '';
    },

    async hashIdentifier(kind, normalizedValue) {
      if (!normalizedValue) return null;
      return this.sha256Hex(`PRANKSITE_ID_${kind.toUpperCase()}_${normalizedValue}`);
    },

    /** Derives both a lookup authHash (sent to DB) and an AES-GCM wrapKey (stays local!) */
    async deriveFromSecret(secretCode) {
      const clean = normalizeSecret(secretCode);
      if (clean.length < 6) {
        throw new Error('Password / secret code must be at least 6 characters long.');
      }
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(clean),
        'PBKDF2',
        false,
        ['deriveBits', 'deriveKey']
      );

      const authBits = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: enc.encode(AUTH_SALT),
          iterations: PBKDF2_ITERS,
          hash: 'SHA-256',
        },
        keyMaterial,
        256
      );

      const wrapKey = await crypto.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: enc.encode(WRAP_SALT),
          iterations: PBKDF2_ITERS,
          hash: 'SHA-256',
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      return {
        authHash: bufToHex(authBits),
        wrapKey,
      };
    },

    /** Generates an ECDH P-256 key pair for peer-to-peer key exchange */
    async generateIdentityKeyPair() {
      const pair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits']
      );
      const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const privateKeyJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
      return {
        publicKey: pair.publicKey,
        privateKey: pair.privateKey,
        publicKeyJwk,
        privateKeyJwk,
      };
    },

    async importPrivateKey(jwk) {
      return crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits']
      );
    },

    async importPublicKey(jwk) {
      return crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        []
      );
    },

    /** Derives a shared AES-GCM-256 key from myPrivateKey + friendPublicKey via ECDH + HKDF */
    async deriveSharedKey(myPrivateKey, theirPublicKeyJwk, contextSalt = 'PRANKSITE_DM_V3') {
      const theirPub = await this.importPublicKey(theirPublicKeyJwk);
      const sharedBits = await crypto.subtle.deriveBits(
        { name: 'ECDH', public: theirPub },
        myPrivateKey,
        256
      );
      const hkdfBase = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: enc.encode(contextSalt),
          info: enc.encode('aes-gcm-256'),
        },
        hkdfBase,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
    },

    /** Generates a random AES-GCM-256 key (used for group chats) */
    async generateSymmetricKey() {
      return crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
    },

    async exportSymmetricKey(key) {
      const raw = await crypto.subtle.exportKey('raw', key);
      return bufToB64(raw);
    },

    async importSymmetricKey(b64) {
      return crypto.subtle.importKey(
        'raw',
        b64ToBuf(b64),
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
    },

    /** Encrypts any JSON-serializable object into { ciphertext, iv } (Base64) */
    async encryptJson(aesKey, obj) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plaintext = enc.encode(JSON.stringify(obj));
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
      return {
        ciphertext: bufToB64(cipher),
        iv: bufToB64(iv),
      };
    },

    /** Decrypts { ciphertext, iv } back into JS object */
    async decryptJson(aesKey, ciphertext, iv) {
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBuf(iv) },
        aesKey,
        b64ToBuf(ciphertext)
      );
      return JSON.parse(dec.decode(plain));
    },

    /** Encrypts binary bytes (image / audio / video) returning { encryptedBlob, iv } */
    async encryptBlob(aesKey, blob) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const raw = await blob.arrayBuffer();
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, raw);
      return {
        encryptedBlob: new Blob([cipher], { type: 'application/octet-stream' }),
        iv: bufToB64(iv),
      };
    },

    /** Decrypts ArrayBuffer/Blob back into playable Blob with original MIME type */
    async decryptToBlob(aesKey, encryptedBuffer, iv, mimeType = 'application/octet-stream') {
      const raw = encryptedBuffer instanceof ArrayBuffer
        ? encryptedBuffer
        : await encryptedBuffer.arrayBuffer();
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBuf(iv) },
        aesKey,
        raw
      );
      return new Blob([plain], { type: mimeType });
    },

    /** Generates a human-friendly 6-group Safety Number fingerprint for two public keys */
    async computeSafetyNumber(jwkA, jwkB) {
      const pair = [JSON.stringify(jwkA || {}), JSON.stringify(jwkB || {})].sort().join('|');
      const digest = await crypto.subtle.digest('SHA-256', enc.encode(pair));
      const hex = bufToHex(digest).slice(0, 24).toUpperCase();
      return hex.match(/.{1,4}/g).join(' ');
    },

    /** Lightweight password/code hash for non-secret checks (e.g. comparing admin PIN) */
    async sha256Hex(str) {
      const d = await crypto.subtle.digest('SHA-256', enc.encode(String(str || '')));
      return bufToHex(d);
    },

    /** Compresses an image file via Canvas so free Supabase storage lasts way longer */
    async compressImage(file, maxDim = 1280, quality = 0.8) {
      if (!file.type || !file.type.startsWith('image/') || file.type === 'image/gif') {
        return { blob: file, mimeType: file.type || 'image/jpeg' };
      }
      return new Promise((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          let { width, height } = img;
          if (width <= maxDim && height <= maxDim && file.size < 350 * 1024) {
            return resolve({ blob: file, mimeType: file.type });
          }
          const scale = Math.min(1, maxDim / Math.max(width, height));
          width = Math.round(width * scale);
          height = Math.round(height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (b) => {
              if (b && b.size < file.size) {
                resolve({ blob: b, mimeType: 'image/jpeg' });
              } else {
                resolve({ blob: file, mimeType: file.type });
              }
            },
            'image/jpeg',
            quality
          );
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve({ blob: file, mimeType: file.type || 'image/jpeg' });
        };
        img.src = url;
      });
    },

    bufToB64,
    b64ToBuf,
  };

  window.E2EE = E2EE;
})(window);
