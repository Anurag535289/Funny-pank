# PrankSite / haa-fun v3

Zero-budget ($0/month) upgrade built for **Vercel + Supabase Free Tier**.

## What's New in v3
1. **Fully Working Public Prank Website** — Every button, nav link, and footer link works:
   - Fake Cracked Screen (tap to add cracks + synthesized crunch audio)
   - Endless 99% Update Screen
   - 8-Pad Web Audio Comedy Soundboard (Airhorn, Vine Boom, Sad Trombone, Ba-Dum-Tss, Boing, Siren, Crickets, Glass Crack)
   - 1% Battery Freeze with dodging OK button
   - Runaway ₹10,000 Prize Button
   - April Fools Breaking News Generator (with PNG download)
   - Fake Virus Scan & BSOD Gag
   - Confetti Cannon & Meme Maker (with PNG download)
   - Real FAQ, Privacy Policy & Terms modals
2. **Secret E2EE WhatsApp-Style Chat** (via footer **About Us**):
   - Zero-account **Secret Login Key** (`KEY-...`) + **Unique User ID** (`HP-XXXX-XXXX`)
   - Real client-side Web Crypto encryption (`PBKDF2-SHA256`, `ECDH P-256`, `HKDF`, `AES-GCM-256`)
   - 1-on-1 DMs and Group Chats
   - Encrypted Image, Video, and Voice Note sharing
   - Reply, Emoji Reactions, Edit, Delete for everyone, Star/Pin, Search, Typing & Online presence, Read ticks, Safety Number verification, Auto-lock, and Panic Exit
3. **Inline Instagram Reels & YouTube Shorts Player**:
   - Paste any `youtube.com/shorts/...`, `youtube.com/watch?v=...`, `youtu.be/...`, `instagram.com/reel/...`, or `instagram.com/p/...` link
   - Plays directly inside the chat bubble in a 9:16 vertical player — plus a full **Reels Theater** drawer (`🎬 Reels`) to flip through all shared reels in that chat!
   - *Note:* Public Reels/Shorts embed inline. Private/login-restricted Instagram Reels may be blocked by Instagram itself, so a graceful fallback link is included.
4. **Privacy-First Admin Panel** (via footer **Contact Us** or 5 quick taps on the Portal lock icon):
   - **Prank Site CMS** (edit hero, announcement banner, and prank cards live)
   - **Users & Stats** (public Unique IDs & counts ONLY — zero access to secret keys, private keys, or decrypted chat messages)
   - **Legacy Media Vaults** (100% backward-compatible with all existing v1 `vaults`!)
   - **Settings & SQL Diagnostics** (change admin passcode, copy SQL setup, test all Supabase tables)

## One-Time Free Setup (15 seconds)
To turn on cross-device cloud sync for the new E2EE chat (while keeping all existing v1 vaults untouched):
1. Open your **Supabase Dashboard** → **SQL Editor** → **New query**
2. Paste the contents of [`supabase-v3-setup.sql`](./supabase-v3-setup.sql) and click **Run**
3. Open **Contact Us** → unlock Admin → **Settings & SQL** → click **Re-check** to confirm every table is green!

*(Default fallback admin passcode if `settings.adminPin` is not yet set: `ADMIN123` — please change it immediately inside Admin → Settings!)*

## Free Hosting on Vercel
Push to `main` on `Anurag535289/Funny-pank` and Vercel automatically updates `https://haa-fun.vercel.app/` with zero build step and $0 cost.
