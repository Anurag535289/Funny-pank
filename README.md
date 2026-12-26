# PrankSite / haa-fun v4 — Working Prank Site + Full WhatsApp E2EE + Inline Reels

100% free (**\$0/month**) on **Vercel + Supabase Free Tier**.

## What's Inside v4
1. **Working Public Prank Website**: Cracked screen (canvas + crunch audio), Endless 99% update, 8-pad Web Audio soundboard, 1% battery freeze, Runaway button, Breaking News PNG maker, Fake virus scan, BSOD gag, Confetti cannon, Meme Maker, and working FAQ/Privacy/Terms modals.
2. **Full WhatsApp Web/Mobile Experience** (`About Us` secret portal):
   - **3 Login/Signup Options**:
     - **Secret Code** (`KEY-...`) zero-account stealth login
     - **Email ID + Password** (Supabase Auth + E2EE key wrapping)
     - **Mobile Number (+91 / intl) + Passcode** *(note: real SMS OTP requires a paid SMS provider like Twilio, so mobile uses zero-cost hashed lookup + E2EE passkey to stay \$0/month)*
   - **Add friends by Unique ID (`HP-...`), Email ID, or Mobile Number**
   - **Dark / Light / Auto Mode + Full Customization Studio**: 6 accent colors, 5 wallpapers + custom uploaded image, font size scale, bubble styles, profile photo/bio, privacy settings (`Last Seen`, `Blue ticks`), disappearing messages, and 4–6 digit **App Lock PIN**.
   - **Complete WhatsApp Feature Set**:
     - Multi-tab rail (**Chats**, **Status/Stories 24h**, **Broadcasts**, **Calls**, **Reels Feed**, **Settings**) + mobile bottom bar
     - Filter pills (`All`, `Unread`, `Favorites`, `Groups`, `Channels`, `Archived`)
     - E2EE **Group Chats** (admins, invite codes) & **Announcement Channels**
     - **Broadcast Lists** (send one encrypted message to multiple friends privately)
     - **Rich Messages**: WhatsApp Markdown (`*bold*`, `_italic_`, `~strike~`, `` `code` ``), encrypted images/videos/documents, voice notes with **1x / 1.5x / 2x speed**, interactive **Polls**, **Location pins**, **Contact cards**, and **in-chat interactive Prank Cards**
     - **Reply, Forward, Edit, Delete (for me / everyone), Pin banner, Star, Multi-reactions, Search, Export `.json` backup, Archive/Mute/Block/Clear**
     - **Free Peer-to-Peer WebRTC Voice & Video Calls** + Call history log
3. **Inline Reels & Shorts + Watch Together**:
   - Paste any **Instagram Reel / Post** or **YouTube Short / Video** link — plays inline in a 9:16 vertical player right inside chat!
   - Dedicated **🎬 Reels** tab aggregates every Reel/Short shared across all chats into a swipeable vertical feed.
   - **🍿 Watch Together** opens synced viewing with live floating emoji reactions.
4. **Privacy-First Admin Console** (`Contact Us` or 5 taps on Portal lock icon):
   - Live Prank Site CMS, non-content User ID metadata & stats, preserved v1 Legacy Media Vaults, and Diagnostics.

## One-Time Free Setup (15 seconds)
1. Open **Supabase Dashboard → SQL Editor → New query**
2. Paste [`supabase-v4-setup.sql`](./supabase-v4-setup.sql) and click **Run** (keeps existing `vaults` and `settings` untouched!)
3. On `https://haa-fun.vercel.app/`, open **Contact Us** → unlock Admin (fallback `ADMIN123` if unset — change immediately!) → **Settings & SQL → Re-check** to verify every table is green.
