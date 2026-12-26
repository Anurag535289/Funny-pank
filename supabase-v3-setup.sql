-- ============================================================================
-- PRANKSITE / HAA-FUN V3 — SUPABASE DATABASE UPGRADE SCRIPT
-- 100% Free-Tier Friendly | Zero changes to your existing `vaults` or `settings`
-- ============================================================================
-- How to run (takes ~15 seconds):
--   1. Open your Supabase Dashboard -> SQL Editor -> New query
--   2. Paste this entire file and click "Run"
--   3. Done! Refresh https://haa-fun.vercel.app/ and check Admin -> Diagnostics
-- ============================================================================

-- 1. E2EE CHAT PROFILES (public IDs & public ECDH keys only; private data is encrypted client-side!)
CREATE TABLE IF NOT EXISTS public.chat_profiles (
  user_id TEXT PRIMARY KEY,
  auth_hash TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT DEFAULT '😎',
  avatar_color TEXT DEFAULT '#6366f1',
  bio TEXT DEFAULT '',
  public_key_jwk JSONB NOT NULL,
  encrypted_bundle JSONB NOT NULL,
  is_suspended BOOLEAN DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  last_seen BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_profiles_auth_hash ON public.chat_profiles (auth_hash);
CREATE INDEX IF NOT EXISTS idx_chat_profiles_last_seen ON public.chat_profiles (last_seen DESC);

-- 2. E2EE CHAT ROOMS (1-on-1 DMs & Group Chats; group keys are wrapped per-member with ECDH)
CREATE TABLE IF NOT EXISTS public.chat_rooms (
  room_id TEXT PRIMARY KEY,
  room_type TEXT NOT NULL CHECK (room_type IN ('dm', 'group')),
  members TEXT[] NOT NULL DEFAULT '{}',
  encrypted_meta JSONB DEFAULT '{}'::jsonb,
  wrapped_keys JSONB DEFAULT '{}'::jsonb,
  created_by TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_rooms_members ON public.chat_rooms USING GIN (members);
CREATE INDEX IF NOT EXISTS idx_chat_rooms_updated ON public.chat_rooms (updated_at DESC);

-- 3. E2EE CHAT MESSAGES (ciphertext + IV only — server & admin cannot read contents!)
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
  reactions JSONB DEFAULT '{}'::jsonb,
  read_by TEXT[] DEFAULT '{}',
  edited_at BIGINT,
  deleted_for_all BOOLEAN DEFAULT FALSE,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_room_time ON public.chat_messages (room_id, created_at ASC);

-- 4. PUBLIC PRANK SITE CONFIGURATION (managed by Admin Panel without editing code)
CREATE TABLE IF NOT EXISTS public.prank_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

-- 5. ENABLE ROW LEVEL SECURITY (RLS)
-- NOTE: Because this app uses zero-account secret-code login with client-side
-- AES-GCM-256 + ECDH P-256 end-to-end encryption, all private messages, media,
-- and profile bundles are encrypted in the browser BEFORE reaching Supabase.
ALTER TABLE public.chat_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prank_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "v3_profiles_all" ON public.chat_profiles;
CREATE POLICY "v3_profiles_all" ON public.chat_profiles
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_rooms_all" ON public.chat_rooms;
CREATE POLICY "v3_rooms_all" ON public.chat_rooms
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_messages_all" ON public.chat_messages;
CREATE POLICY "v3_messages_all" ON public.chat_messages
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "v3_prank_config_all" ON public.prank_config;
CREATE POLICY "v3_prank_config_all" ON public.prank_config
  FOR ALL USING (true) WITH CHECK (true);

-- 6. ENABLE SUPABASE REALTIME FOR LIVE MESSAGING
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_profiles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'prank_config'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.prank_config;
  END IF;
END $$;

-- 7. OPTIONAL: ENSURE `vault-media` BUCKET EXISTS (keeps existing bucket intact)
INSERT INTO storage.buckets (id, name, public)
VALUES ('vault-media', 'vault-media', true)
ON CONFLICT (id) DO NOTHING;

-- Verify tables created
SELECT 'chat_profiles' AS table_name, COUNT(*) AS rows FROM public.chat_profiles
UNION ALL
SELECT 'chat_rooms', COUNT(*) FROM public.chat_rooms
UNION ALL
SELECT 'chat_messages', COUNT(*) FROM public.chat_messages
UNION ALL
SELECT 'prank_config', COUNT(*) FROM public.prank_config;
