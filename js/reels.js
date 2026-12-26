/* ============================================================
 * PrankSite v3 — Inline Reels / Shorts / Video Embed Parser
 * Supports:
 *   • YouTube Shorts (youtube.com/shorts/ID)
 *   • YouTube Videos (youtube.com/watch?v=ID, youtu.be/ID, live/ID)
 *   • Instagram Reels (instagram.com/reel/CODE, /reels/CODE)
 *   • Instagram Posts (instagram.com/p/CODE, /tv/CODE)
 * ============================================================ */
(function (window) {
  'use strict';

  const URL_REGEX = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/gi;

  const ReelParser = {
    extractUrls(text) {
      if (!text) return [];
      const matches = String(text).match(URL_REGEX);
      return matches ? Array.from(new Set(matches.map((u) => u.replace(/[.,!?;:)\]]+$/, '')))) : [];
    },

    parse(urlStr) {
      if (!urlStr) return null;
      let u;
      try {
        u = new URL(urlStr.trim());
      } catch {
        return null;
      }
      const host = u.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
      const path = u.pathname;

      // YouTube Shorts
      if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        const shortsMatch = path.match(/^\/shorts\/([a-zA-Z0-9_-]{6,20})/);
        if (shortsMatch) {
          const id = shortsMatch[1];
          return {
            platform: 'youtube',
            kind: 'short',
            id,
            vertical: true,
            label: 'YouTube Short',
            originalUrl: urlStr,
            embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1&playsinline=1`,
            autoplayUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          };
        }
        const liveMatch = path.match(/^\/(?:live|embed)\/([a-zA-Z0-9_-]{6,20})/);
        if (liveMatch) {
          const id = liveMatch[1];
          return {
            platform: 'youtube',
            kind: 'video',
            id,
            vertical: false,
            label: 'YouTube Video',
            originalUrl: urlStr,
            embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1&playsinline=1`,
            autoplayUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          };
        }
        const vParam = u.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
          return {
            platform: 'youtube',
            kind: 'video',
            id: vParam,
            vertical: false,
            label: 'YouTube Video',
            originalUrl: urlStr,
            embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vParam)}?rel=0&modestbranding=1&playsinline=1`,
            autoplayUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vParam)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          };
        }
      }

      // youtu.be short links
      if (host === 'youtu.be') {
        const id = path.replace(/^\/+/, '').split('/')[0];
        if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
          return {
            platform: 'youtube',
            kind: 'video',
            id,
            vertical: false,
            label: 'YouTube Video',
            originalUrl: urlStr,
            embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1&playsinline=1`,
            autoplayUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          };
        }
      }

      // Instagram Reels / Posts / TV
      if (host === 'instagram.com' || host === 'instagr.am') {
        const igMatch = path.match(/^\/(?:[a-zA-Z0-9._-]+\/)?(reel|reels|p|tv)\/([a-zA-Z0-9_-]{5,32})/i);
        if (igMatch) {
          const rawKind = igMatch[1].toLowerCase();
          const code = igMatch[2];
          const isReel = rawKind === 'reel' || rawKind === 'reels' || rawKind === 'tv';
          const segment = isReel ? 'reel' : 'p';
          return {
            platform: 'instagram',
            kind: isReel ? 'reel' : 'post',
            id: code,
            vertical: isReel,
            label: isReel ? 'Instagram Reel' : 'Instagram Post',
            originalUrl: urlStr,
            embedUrl: `https://www.instagram.com/${segment}/${encodeURIComponent(code)}/embed/captioned/`,
            autoplayUrl: `https://www.instagram.com/${segment}/${encodeURIComponent(code)}/embed/`,
          };
        }
      }

      return null;
    },

    /** Finds the first supported reel/video embed in any message text */
    findFirstInText(text) {
      const urls = this.extractUrls(text);
      for (const u of urls) {
        const parsed = this.parse(u);
        if (parsed) return parsed;
      }
      return null;
    },

    /** Finds all reels/videos in a message text */
    findAllInText(text) {
      return this.extractUrls(text)
        .map((u) => this.parse(u))
        .filter(Boolean);
    },

    /** Renders a compact inline player card HTML */
    renderInlineHtml(reel, escapeHtmlFn, msgId = '') {
      if (!reel) return '';
      const esc = escapeHtmlFn;
      const isIg = reel.platform === 'instagram';
      const badgeColor = isIg
        ? 'bg-gradient-to-r from-fuchsia-600 via-rose-500 to-amber-500'
        : 'bg-rose-600';
      const badgeIcon = isIg ? '📸' : '▶️';
      const frameClass = reel.vertical ? 'reel-embed-frame' : 'reel-embed-frame-wide';

      return `
        <div class="mt-2 rounded-2xl overflow-hidden border border-white/10 bg-black/45 shadow-lg max-w-[300px]" data-reel-card="${esc(msgId)}">
          <div class="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-black/50 border-b border-white/10">
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${badgeColor}">
              <span>${badgeIcon}</span> ${esc(reel.label)}
            </span>
            <button type="button"
              class="reel-theater-btn text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 transition px-1.5 py-0.5 rounded-md hover:bg-white/10"
              data-reel-url="${esc(reel.originalUrl)}"
              title="Watch in full Reel theater inside the app">
              ⛶ Expand
            </button>
          </div>
          <div class="${frameClass}">
            <iframe
              src="${esc(reel.embedUrl)}"
              loading="lazy"
              allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
              allowfullscreen
              scrolling="no"
              referrerpolicy="strict-origin-when-cross-origin"
              title="${esc(reel.label)} player"
            ></iframe>
          </div>
          <div class="px-2.5 py-1.5 bg-black/55 flex items-center justify-between gap-2 text-[10px] text-slate-400">
            <span class="truncate">Plays right here in chat</span>
            <button type="button" class="reel-fallback-toggle text-slate-300 hover:text-white underline shrink-0" data-reel-open="${esc(reel.originalUrl)}">
              Can't load?
            </button>
          </div>
        </div>
      `;
    },
  };

  window.ReelParser = ReelParser;
})(window);
