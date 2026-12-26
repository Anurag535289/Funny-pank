-- ============================================================================
-- PRANKSITE / HAA-FUN V4 — FULL WHATSAPP E2EE SUPABASE UPGRADE SCRIPT
-- 100% Free-Tier Friendly | Preserves existing `vaults` & `settings` untouched
-- Safe to run even if you ran v3 earlier (uses IF NOT EXISTS / ALTER TABLE).
-- ============================================================================

-- 1. PROFILES (Unique ID + Secret Code / Email / Mobile Number lookup hashes)
CREATE TABLE IF NOT EXISTS public.chat_profiles (
  user_id TEXT PRIMARY KEY,
  auth_hash TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT DEFAULT '😎',
  avatar_color TEXT DEFAULT '#00a884',
  avatar_url TEXT DEFAULT '',
  bio TEXT DEFAULT 'Hey there! I am using PrankChat.',
  email_hash TEXT,
  phone_hash TEXT,
  email_display TEXT DEFAULT '',
  phone_display TEXT DEFAULT '',
  auth_uid TEXT,
  public_key_jwk JSONB NOT NULL,
  encrypted_bundle JSONB NOT NULL,
  privacy_settings JSONB DEFAULT '{"lastSeen":"everyone","readReceipts":true,"showEmail":false,"showPhone":false}'::jsonb,
  theme_prefs JSONB DEFAULT '{}'::jsonb,
  is_suspended BOOLEAN DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  last_seen BIGINT NOT NULL
);

-- Upgrade existing v3 table if already present
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '';
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS email_hash TEXT;
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS phone_hash TEXT;
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS email_display TEXT DEFAULT '';
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS phone_display TEXT DEFAULT '';
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS auth_uid TEXT;
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS privacy_settings JSONB DEFAULT '{"lastSeen":"everyone","readReceipts":true,"showEmail":false,"showPhone":false}'::jsonb;
ALTER TABLE public.chat_profiles ADD COLUMN IF NOT EXISTS theme_prefs JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_chat_profiles_auth_hash ON public.chat_profiles (auth_hash);
CREATE INDEX IF NOT EXISTS idx_chat_profiles_email_hash ON public.chat_profiles (email_hash);
CREATE INDEX IF NOT EXISTS idx_chat_profiles_phone_hash ON public.chat_profiles (phone_hash);
CREATE INDEX IF NOT EXISTS idx_chat_profiles_last_seen ON public.chat_profiles (last_seen DESC);

-- 2. ROOMS (DMs, Groups, Announcement Channels)
CREATE TABLE IF NOT EXISTS public.chat_rooms (
  room_id TEXT PRIMARY KEY,
  room_type TEXT NOT NULL CHECK (room_type IN ('dm', 'group', 'channel')),
  members TEXT[] NOT NULL DEFAULT '{}',
  admins TEXT[] DEFAULT '{}',
  invite_code TEXT,
  is_announcement BOOLEAN DEFAULT FALSE,
  disappearing_secs INT DEFAULT 0,
  encrypted_meta JSONB DEFAULT '{}'::jsonb,
  wrapped_keys JSONB DEFAULT '{}'::jsonb,
  created_by TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

ALTER TABLE public.chat_rooms ADD COLUMN IF NOT EXISTS admins TEXT[] DEFAULT '{}';
ALTER TABLE public.chat_rooms ADD COLUMN IF NOT EXISTS invite_code TEXT;
ALTER TABLE public.chat_rooms ADD COLUMN IF NOT EXISTS is_announcement BOOLEAN DEFAULT FALSE;
ALTER TABLE public.chat_rooms ADD COLUMN IF NOT EXISTS disappearing_secs INT DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_chat_rooms_members ON public.chat_rooms USING GIN (members);
CREATE INDEX IF NOT EXISTS idx_chat_rooms_invite_code ON public.chat_rooms (invite_code);
CREATE INDEX IF NOT EXISTS idx_chat_rooms_updated ON public.chat_rooms (updated_at DESC);

-- 3. MESSAGES (text, image, video, audio, doc, poll, location, contact, prank, call, reel_watch)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES public.chat_rooms(room_id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  msg_type TEXT NOT NULL DEFAULT 'text',
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  media_path TEXT,
  media_mime TEXT,
  media_iv TEXT,
  reply_to TEXT,
  forwarded_from TEXT,
  reactions JSONB DEFAULT '{}'::jsonb,
  poll_votes JSONB DEFAULT '{}'::jsonb,
  read_by TEXT[] DEFAULT '{}',
  pinned_at BIGINT,
  expires_at BIGINT,
  edited_at BIGINT,
  deleted_for_all BOOLEAN DEFAULT FALSE,
  created_at BIGINT NOT NULL
);

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS forwarded_from TEXT;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS poll_votes JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS pinned_at BIGINT;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS expires_at BIGINT;

CREATE INDEX IF NOT EXISTS idx_chat_messages_room_time ON public.chat_messages (room_id, created_at ASC);

-- 4. 24-HOUR STATUS / STORIES
CREATE TABLE IF NOT EXISTS public.chat_statuses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status_type TEXT NOT NULL DEFAULT 'text',
  text_content TEXT DEFAULT '',
  bg_gradient TEXT DEFAULT 'linear-gradient(135deg,#00a884,#0284c7)',
  media_path TEXT,
  media_mime TEXT,
  viewers TEXT[] DEFAULT '{}',
  reactions JSONB DEFAULT '{}'::jsonb,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_statuses_exp ON public.chat_statuses (expires_at DESC);

-- 5. BROADCAST LISTS (owner-private recipient list)
CREATE TABLE IF NOT EXISTS public.chat_broadcasts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT DEFAULT '📢',
  recipients TEXT[] NOT NULL DEFAULT '{}',
  last_message_preview TEXT DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_broadcasts_owner ON public.chat_broadcasts (owner_id, updated_at DESC);

-- 6. CALL HISTORY LOGS (peer-to-peer WebRTC)
CREATE TABLE IF NOT EXISTS public.chat_calls (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  caller_id TEXT NOT NULL,
  callee_id TEXT NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'voice',
  status TEXT NOT NULL DEFAULT 'completed',
  duration_secs INT DEFAULT 0,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_calls_users ON public.chat_calls (caller_id, callee_id, created_at DESC);

-- 7. PUBLIC PRANK SITE CONFIG (Admin CMS)
CREATE TABLE IF NOT EXISTS public.prank_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

-- 8. ROW LEVEL SECURITY (Client-side E2EE encrypts messages/media/private keys in browser)
ALTER TABLE public.chat_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prank_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "v3_profiles_all" ON public.chat_profiles;
CREATE POLICY "v3_profiles_all" ON public.chat_profiles FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_rooms_all" ON public.chat_rooms;
CREATE POLICY "v3_rooms_all" ON public.chat_rooms FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_messages_all" ON public.chat_messages;
CREATE POLICY "v3_messages_all" ON public.chat_messages FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v4_statuses_all" ON public.chat_statuses;
CREATE POLICY "v4_statuses_all" ON public.chat_statuses FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v4_broadcasts_all" ON public.chat_broadcasts;
CREATE POLICY "v4_broadcasts_all" ON public.chat_broadcasts FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v4_calls_all" ON public.chat_calls;
CREATE POLICY "v4_calls_all" ON public.chat_calls FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_prank_config_all" ON public.prank_config;
CREATE POLICY "v3_prank_config_all" ON public.prank_config FOR ALL USING (true) WITH CHECK (true);

-- 9. ENABLE REALTIME
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'chat_messages', 'chat_rooms', 'chat_profiles',
    'chat_statuses', 'chat_broadcasts', 'chat_calls', 'prank_config'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

-- 10. ENSURE `vault-media` STORAGE BUCKET EXISTS
INSERT INTO storage.buckets (id, name, public)
VALUES ('vault-media', 'vault-media', true)
ON CONFLICT (id) DO NOTHING;

SELECT 'chat_profiles' AS table_name, COUNT(*) AS rows FROM public.chat_profiles
UNION ALL SELECT 'chat_rooms', COUNT(*) FROM public.chat_rooms
UNION ALL SELECT 'chat_messages', COUNT(*) FROM public.chat_messages
UNION ALL SELECT 'chat_statuses', COUNT(*) FROM public.chat_statuses
UNION ALL SELECT 'chat_broadcasts', COUNT(*) FROM public.chat_broadcasts
UNION ALL SELECT 'chat_calls', COUNT(*) FROM public.chat_calls
UNION ALL SELECT 'prank_config', COUNT(*) FROM public.prank_config;
