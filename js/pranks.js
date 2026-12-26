/* ============================================================
 * PrankSite v3 — Real Working Pranks, Soundboard & Generators
 * Zero external audio files — 100% Web Audio API synthesis.
 * Press ESC or triple-tap any corner button to exit fullscreens.
 * ============================================================ */
(function (window) {
  'use strict';

  let audioCtx = null;
  let masterVol = 0.6;
  let crackCount = 0;
  let updateTimer = null;
  let virusTimer = null;
  let activeOverlayId = null;

  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  /* ---------------- Web Audio Synthesized Comedy Sounds ---------------- */
  const SOUNDS = {
    airhorn() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const freqs = [370, 466.16, 554.37, 740];
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, t);
      master.gain.exponentialRampToValueAtTime(0.42 * masterVol, t + 0.02);
      master.gain.setValueAtTime(0.38 * masterVol, t + 0.45);
      master.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
      master.connect(ctx.destination);
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i % 2 === 0 ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.linearRampToValueAtTime(f * 0.99, t + 0.7);
        g.gain.value = 0.25;
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.75);
      });
    },
    vineBoom() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.45);
      g.gain.setValueAtTime(0.95 * masterVol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.9);
    },
    sadTrombone() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [
        [293.66, 0, 0.34],
        [277.18, 0.36, 0.34],
        [261.63, 0.72, 0.34],
        [246.94, 1.08, 0.95],
      ];
      notes.forEach(([f, offset, dur], idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        osc.frequency.setValueAtTime(f, t + offset);
        if (idx === 3) {
          osc.frequency.linearRampToValueAtTime(f - 18, t + offset + dur);
        }
        g.gain.setValueAtTime(0.001, t + offset);
        g.gain.linearRampToValueAtTime(0.28 * masterVol, t + offset + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t + offset + dur);
        osc.connect(filter);
        filter.connect(g);
        g.connect(ctx.destination);
        osc.start(t + offset);
        osc.stop(t + offset + dur + 0.05);
      });
    },
    badumtss() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      // Kick 1 & 2
      [0, 0.16].forEach((off, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.setValueAtTime(i === 0 ? 180 : 140, t + off);
        osc.frequency.exponentialRampToValueAtTime(55, t + off + 0.14);
        g.gain.setValueAtTime(0.6 * masterVol, t + off);
        g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.16);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t + off);
        osc.stop(t + off + 0.18);
      });
      // Cymbal crash (white noise)
      const bufSize = Math.floor(ctx.sampleRate * 0.6);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5000;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.32 * masterVol, t + 0.34);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.94);
      noise.connect(hp);
      hp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(t + 0.34);
    },
    boing() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(620, t + 0.12);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.35);
      osc.frequency.exponentialRampToValueAtTime(480, t + 0.48);
      g.gain.setValueAtTime(0.45 * masterVol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.68);
    },
    siren() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(650, t);
      osc.frequency.linearRampToValueAtTime(1150, t + 0.45);
      osc.frequency.linearRampToValueAtTime(650, t + 0.9);
      osc.frequency.linearRampToValueAtTime(1150, t + 1.35);
      g.gain.setValueAtTime(0.28 * masterVol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.55);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.6);
    },
    crickets() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      for (let burst = 0; burst < 3; burst++) {
        for (let pulse = 0; pulse < 4; pulse++) {
          const st = t + burst * 0.55 + pulse * 0.06;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = 4200 + Math.random() * 200;
          g.gain.setValueAtTime(0.001, st);
          g.gain.linearRampToValueAtTime(0.18 * masterVol, st + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, st + 0.045);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(st);
          osc.stop(st + 0.05);
        }
      }
    },
    crack() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      const bufSize = Math.floor(ctx.sampleRate * 0.12);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.18));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2800;
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55 * masterVol, t);
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(t);
    },
    fanfare() {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const st = t + idx * 0.09;
        osc.frequency.setValueAtTime(f, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(0.32 * masterVol, st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.45);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(st);
        osc.stop(st + 0.48);
      });
    },
  };

  const SOUND_LIST = [
    { id: 'airhorn', emoji: '📢', label: 'Airhorn', color: 'from-rose-500 to-orange-500' },
    { id: 'vineBoom', emoji: '💥', label: 'Vine Boom', color: 'from-slate-700 to-slate-900' },
    { id: 'sadTrombone', emoji: '🎺', label: 'Sad Trombone', color: 'from-amber-500 to-yellow-500' },
    { id: 'badumtss', emoji: '🥁', label: 'Ba-Dum-Tss', color: 'from-indigo-500 to-violet-600' },
    { id: 'boing', emoji: '🪀', label: 'Cartoon Boing', color: 'from-emerald-500 to-teal-500' },
    { id: 'siren', emoji: '🚨', label: 'Mini Siren', color: 'from-red-600 to-blue-600' },
    { id: 'crickets', emoji: '🦗', label: 'Awkward Crickets', color: 'from-lime-600 to-green-700' },
    { id: 'crack', emoji: '🪟', label: 'Glass Crack', color: 'from-cyan-500 to-sky-600' },
  ];

  const SILLY_HEADLINES = [
    '{NAME} accidentally became Mayor of {CITY} after replying "OK" to a WhatsApp forward',
    'Scientists confirm {NAME} has officially finished scrolling to the bottom of Instagram',
    'Breaking: {CITY} declares national holiday because {NAME} woke up before 11 AM',
    '{NAME} arrested in {CITY} for sending 47 voice notes that could have been "yes"',
    'Experts shocked: {NAME} actually returned a borrowed charger in {CITY}',
    'UNESCO recognizes {NAME}\'s phone battery at 2% as a World Heritage Miracle',
    '{NAME} spotted in {CITY} claiming "I\'ll be ready in 5 minutes" for the 9th straight year',
    'Local Wi-Fi router in {CITY} files resignation letter citing overuse by {NAME}',
  ];

  const UPDATE_MESSAGES = [
    'Installing updates... 99%',
    'Please do not turn off your device...',
    'Downloading extra RAM... 99%',
    'Optimizing meme storage... 99%',
    'Wait just a little longer... 99%',
    'Finishing up (maybe tomorrow)... 99%',
  ];

  const JOKES_LIST = [
    { cat: 'Tech', q: 'Why do programmers prefer dark mode?', a: 'Because light attracts bugs.' },
    { cat: 'Friends', q: 'Friend: "Bro I\'m outside, come fast."', a: 'Reality: Still looking for matching socks.' },
    { cat: 'School', q: 'Me: "I\'ll study from 5:00 PM sharp."', a: 'Clock: 5:01 PM. Me: "Guess I\'ll start at 6:00."' },
    { cat: 'Phone', q: 'Phone at 100%: drops 1% per hour.', a: 'Phone at 15%: enters speedrun mode.' },
    { cat: 'Classic', q: 'Why did the scarecrow win an award?', a: 'Because he was outstanding in his field!' },
    { cat: 'Wi-Fi', q: 'What\'s scarier than a horror movie?', a: '"Connected, No Internet" during a clutch match.' },
  ];

  const COLOR_MAP = {
    amber: ['bg-amber-100', 'bg-amber-100 text-amber-900 hover:bg-amber-200'],
    sky: ['bg-sky-100', 'bg-sky-100 text-sky-900 hover:bg-sky-200'],
    rose: ['bg-rose-100', 'bg-rose-100 text-rose-900 hover:bg-rose-200'],
    emerald: ['bg-emerald-100', 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'],
    purple: ['bg-purple-100', 'bg-purple-100 text-purple-900 hover:bg-purple-200'],
    orange: ['bg-orange-100', 'bg-orange-100 text-orange-900 hover:bg-orange-200'],
    lime: ['bg-lime-100', 'bg-lime-100 text-lime-900 hover:bg-lime-200'],
    indigo: ['bg-indigo-100', 'bg-indigo-100 text-indigo-900 hover:bg-indigo-200'],
    pink: ['bg-pink-100', 'bg-pink-100 text-pink-900 hover:bg-pink-200'],
  };

  /* ---------------- Realistic Canvas Glass Crack Drawer ---------------- */
  function drawCrackAt(canvas, cx, cy) {
    const ctx = canvas.getContext('2d');
    const spokes = 8 + Math.floor(Math.random() * 6);
    const maxR = Math.max(canvas.width, canvas.height) * (0.28 + Math.random() * 0.25);

    ctx.save();
    // Subtle dark + bright dual-stroke for glass refraction
    for (let i = 0; i < spokes; i++) {
      const baseAngle = (Math.PI * 2 * i) / spokes + (Math.random() - 0.5) * 0.35;
      let x = cx;
      let y = cy;
      let angle = baseAngle;
      const steps = 8 + Math.floor(Math.random() * 8);
      const pts = [{ x, y }];
      for (let s = 0; s < steps; s++) {
        const len = (maxR / steps) * (0.65 + Math.random() * 0.7);
        angle += (Math.random() - 0.5) * 0.42;
        x += Math.cos(angle) * len;
        y += Math.sin(angle) * len;
        pts.push({ x, y });
        // Occasional side fracture
        if (s > 1 && Math.random() < 0.35) {
          const bAng = angle + (Math.random() < 0.5 ? 0.8 : -0.8);
          const bx = x + Math.cos(bAng) * len * 1.1;
          const by = y + Math.sin(bAng) * len * 1.1;
          strokeCrackLine(ctx, [{ x, y }, { x: bx, y: by }], 1.2);
        }
      }
      strokeCrackLine(ctx, pts, 1.8 - i * 0.04);
    }
    // Concentric web rings
    [22, 48, 86, 130].forEach((r) => {
      if (Math.random() < 0.78) {
        ctx.beginPath();
        const segs = 12;
        for (let k = 0; k <= segs; k++) {
          const a = (Math.PI * 2 * k) / segs;
          const rr = r * (0.82 + Math.random() * 0.34);
          const px = cx + Math.cos(a) * rr;
          const py = cy + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.62)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    });
    // Impact center shard
    ctx.beginPath();
    ctx.arc(cx, cy, 4 + Math.random() * 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();
    ctx.restore();
  }

  function strokeCrackLine(ctx, pts, width) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = width + 1.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = Math.max(0.7, width * 0.65);
    ctx.stroke();
  }

  /* ---------------- Confetti Cannon ---------------- */
  function fireConfetti() {
    SOUNDS.fanfare();
    let canvas = document.getElementById('confetti-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'confetti-canvas';
      canvas.className = 'fixed inset-0 pointer-events-none z-[120]';
      document.body.appendChild(canvas);
    }
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx = canvas.getContext('2d');
    const colors = ['#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899', '#ef4444'];
    const particles = Array.from({ length: 130 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 160,
      y: canvas.height * 0.55,
      vx: (Math.random() - 0.5) * 18,
      vy: -8 - Math.random() * 14,
      size: 6 + Math.random() * 8,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.25,
    }));

    let frames = 0;
    function tick() {
      frames++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.36;
        p.vx *= 0.99;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        ctx.restore();
      });
      if (frames < 140) requestAnimationFrame(tick);
      else canvas.remove();
    }
    requestAnimationFrame(tick);
  }

  /* ---------------- Prank Engine API ---------------- */
  const PrankEngine = {
    activeConfig: null,

    playSound(id) {
      if (typeof SOUNDS[id] === 'function') SOUNDS[id]();
    },

    setVolume(v) {
      masterVol = Math.max(0.05, Math.min(1, Number(v) || 0.6));
    },

    renderPrankSite(config, esc) {
      this.activeConfig = config;
      const badgeEl = document.getElementById('prank-hero-badge');
      const titleEl = document.getElementById('prank-hero-title');
      const subEl = document.getElementById('prank-hero-subtitle');
      const annBar = document.getElementById('prank-announcement-bar');
      const grid = document.getElementById('prank-cards-grid');

      if (badgeEl) badgeEl.innerHTML = `<span>🎉</span> ${esc(config.badge || '100% Harmless Internet Fun')}`;
      if (titleEl) titleEl.textContent = config.title || 'PRANK WEBSITE';
      if (subEl) subEl.textContent = config.subtitle || '';
      if (annBar) {
        if (config.announcement && config.announcement.trim()) {
          annBar.textContent = `📣 ${config.announcement.trim()}`;
          annBar.classList.remove('hidden');
        } else {
          annBar.classList.add('hidden');
        }
      }

      if (grid) {
        grid.innerHTML = '';
        const list = (config.pranks || []).filter((p) => p.enabled !== false);
        list.forEach((p) => {
          const [iconBg, btnCls] = COLOR_MAP[p.color] || COLOR_MAP.amber;
          const card = document.createElement('div');
          card.className = 'bg-white rounded-3xl p-6 border border-amber-200/70 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition flex flex-col';
          card.innerHTML = `
            <div class="w-12 h-12 rounded-2xl ${iconBg} flex items-center justify-center text-2xl mb-4">${esc(p.emoji || '😄')}</div>
            <h2 class="text-lg font-extrabold text-slate-900">${esc(p.title)}</h2>
            <p class="text-sm text-slate-600 mt-2 flex-1">${esc(p.desc)}</p>
            <button type="button" data-prank-id="${esc(p.id)}" class="prank-launch-btn mt-5 w-full py-3 rounded-xl font-bold text-sm transition cursor-pointer ${btnCls}">
              ${esc(p.btnText || 'Activate Prank')}
            </button>
          `;
          card.querySelector('.prank-launch-btn').addEventListener('click', () => this.launch(p.id));
          grid.appendChild(card);
        });
      }
    },

    renderSoundboard(esc) {
      const grid = document.getElementById('soundboard-grid');
      if (!grid) return;
      grid.innerHTML = '';
      SOUND_LIST.forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sound-pad-btn rounded-2xl p-4 sm:p-5 bg-gradient-to-br ${s.color} text-white shadow-md hover:shadow-lg transition flex flex-col items-center justify-center gap-2 cursor-pointer`;
        btn.innerHTML = `<span class="text-3xl">${esc(s.emoji)}</span><span class="text-xs sm:text-sm font-extrabold tracking-wide">${esc(s.label)}</span>`;
        btn.addEventListener('click', () => {
          this.playSound(s.id);
          btn.classList.add('ring-4', 'ring-white/60');
          setTimeout(() => btn.classList.remove('ring-4', 'ring-white/60'), 180);
        });
        grid.appendChild(btn);
      });
    },

    renderJokes(esc) {
      const grid = document.getElementById('memes-jokes-grid');
      if (!grid) return;
      grid.innerHTML = '';
      JOKES_LIST.forEach((j) => {
        const card = document.createElement('div');
        card.className = 'bg-white border border-amber-200/80 rounded-2xl p-5 shadow-sm';
        card.innerHTML = `
          <span class="inline-block px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[11px] font-bold uppercase mb-2">${esc(j.cat)}</span>
          <p class="font-bold text-slate-900 text-sm">${esc(j.q)}</p>
          <p class="text-sm text-slate-600 mt-1.5">${esc(j.a)}</p>
        `;
        grid.appendChild(card);
      });
    },

    launchRandom() {
      const pool = ['cracked-screen', 'endless-update', 'battery-freeze', 'runaway-button', 'virus-scan', 'bsod', 'confetti', 'breaking-news'];
      const pick = pool[Math.floor(Math.random() * pool.length)];
      this.launch(pick);
    },

    closeAllOverlays() {
      clearInterval(updateTimer);
      clearInterval(virusTimer);
      updateTimer = null;
      virusTimer = null;
      activeOverlayId = null;
      ['prank-crack-overlay', 'prank-update-overlay', 'prank-battery-overlay',
       'prank-runaway-modal', 'prank-news-modal', 'prank-virus-overlay', 'prank-bsod-overlay',
       'prank-meme-modal'].forEach((id) => {
        document.getElementById(id)?.classList.add('hidden');
      });
    },

    isAnyOverlayOpen() {
      return Boolean(activeOverlayId);
    },

    launch(prankId) {
      if (prankId === 'airhorn-blast') {
        SOUNDS.airhorn();
        const el = document.getElementById('soundboard-section');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (prankId === 'confetti') {
        fireConfetti();
        return;
      }
      this.closeAllOverlays();
      activeOverlayId = prankId;

      if (prankId === 'cracked-screen') {
        const ov = document.getElementById('prank-crack-overlay');
        const canvas = document.getElementById('prank-crack-canvas');
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        crackCount = 1;
        drawCrackAt(canvas, canvas.width * 0.52, canvas.height * 0.42);
        SOUNDS.crack();
        ov.classList.remove('hidden');
        ov.classList.add('shake-hard');
        setTimeout(() => ov.classList.remove('shake-hard'), 350);
      } else if (prankId === 'endless-update') {
        const ov = document.getElementById('prank-update-overlay');
        const txt = document.getElementById('prank-update-text');
        let idx = 0;
        txt.textContent = UPDATE_MESSAGES[0];
        ov.classList.remove('hidden');
        updateTimer = setInterval(() => {
          idx = (idx + 1) % UPDATE_MESSAGES.length;
          txt.textContent = UPDATE_MESSAGES[idx];
        }, 3200);
      } else if (prankId === 'battery-freeze') {
        SOUNDS.vineBoom();
        const ov = document.getElementById('prank-battery-overlay');
        const btn = document.getElementById('prank-battery-ok-btn');
        btn.style.transform = 'translate(0px, 0px)';
        ov.classList.remove('hidden');
      } else if (prankId === 'runaway-button') {
        const modal = document.getElementById('prank-runaway-modal');
        const btn = document.getElementById('runaway-dodge-btn');
        const countEl = document.getElementById('runaway-attempts');
        const tauntEl = document.getElementById('runaway-taunt');
        btn.style.position = 'relative';
        btn.style.left = '0px';
        btn.style.top = '0px';
        btn.dataset.attempts = '0';
        countEl.textContent = '0';
        tauntEl.textContent = 'Go ahead, claim your prize! 😄';
        modal.classList.remove('hidden');
      } else if (prankId === 'breaking-news') {
        this.randomizeNews();
        document.getElementById('prank-news-modal').classList.remove('hidden');
      } else if (prankId === 'virus-scan') {
        const ov = document.getElementById('prank-virus-overlay');
        const bar = document.getElementById('prank-virus-bar');
        const status = document.getElementById('prank-virus-status');
        const pct = document.getElementById('prank-virus-pct');
        const done = document.getElementById('prank-virus-done');
        done.classList.add('hidden');
        let p = 0;
        bar.style.width = '0%';
        pct.textContent = '0%';
        status.textContent = 'Scanning memes folder...';
        ov.classList.remove('hidden');
        virusTimer = setInterval(() => {
          p += 4 + Math.floor(Math.random() * 9);
          if (p >= 100) {
            p = 100;
            clearInterval(virusTimer);
            status.textContent = 'THREAT DETECTED: 99% Pure Comedy & Too Much Cringe!';
            done.classList.remove('hidden');
            SOUNDS.badumtss();
          } else if (p > 65) {
            status.textContent = 'Analyzing group chat screenshots...';
          } else if (p > 35) {
            status.textContent = 'Checking browser history for dad jokes...';
          }
          bar.style.width = `${p}%`;
          pct.textContent = `${p}%`;
        }, 140);
      } else if (prankId === 'bsod') {
        SOUNDS.sadTrombone();
        document.getElementById('prank-bsod-overlay').classList.remove('hidden');
      } else if (prankId === 'meme-maker') {
        document.getElementById('prank-meme-modal').classList.remove('hidden');
        this.renderMemeCanvas();
      }
    },

    randomizeNews() {
      const name = (document.getElementById('news-name-input')?.value || 'Your Friend').trim();
      const city = (document.getElementById('news-city-input')?.value || 'Mumbai').trim();
      const tpl = SILLY_HEADLINES[Math.floor(Math.random() * SILLY_HEADLINES.length)];
      const hl = tpl.replaceAll('{NAME}', name).replaceAll('{CITY}', city);
      const hlInput = document.getElementById('news-headline-input');
      if (hlInput) hlInput.value = hl;
      this.updateNewsPreview();
    },

    updateNewsPreview() {
      const hl = document.getElementById('news-headline-input')?.value || 'Breaking prank news!';
      const ticker = document.getElementById('news-city-input')?.value || 'WORLD';
      const pHl = document.getElementById('news-preview-headline');
      const pTick = document.getElementById('news-preview-ticker');
      if (pHl) pHl.textContent = hl;
      if (pTick) {
        const seg = `LIVE FROM ${ticker.toUpperCase()}  •  ${hl.toUpperCase()}  •  100% FAKE NEWS JUST FOR LAUGHS  •  `;
        pTick.textContent = seg + seg;
      }
    },

    downloadNewsPng() {
      const hl = document.getElementById('news-headline-input')?.value || 'Breaking prank news!';
      const city = (document.getElementById('news-city-input')?.value || 'WORLD').toUpperCase();
      const c = document.createElement('canvas');
      c.width = 1080;
      c.height = 608;
      const ctx = c.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 1080, 608);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 608);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(48, 48, 220, 56);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.fillText('● LIVE', 72, 86);
      ctx.fillStyle = '#facc15';
      ctx.font = '900 44px Inter, Arial, sans-serif';
      ctx.fillText('BREAKING NEWS', 48, 175);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 38px Inter, Arial, sans-serif';
      wrapText(ctx, hl, 48, 250, 980, 52);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, 520, 1080, 88);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.fillText(`PRANKSITE TV  •  ${city}  •  100% HARMLESS JOKE`, 48, 574);
      const a = document.createElement('a');
      a.download = 'breaking-news-prank.png';
      a.href = c.toDataURL('image/png');
      a.click();
    },

    renderMemeCanvas() {
      const c = document.getElementById('meme-canvas');
      if (!c) return;
      const ctx = c.getContext('2d');
      const theme = document.getElementById('meme-theme-select')?.value || 'sunset';
      const top = (document.getElementById('meme-top-input')?.value || 'WHEN THE GROUP CHAT').toUpperCase();
      const bot = (document.getElementById('meme-bottom-input')?.value || 'IS FINALLY ACTIVE').toUpperCase();
      const themes = {
        sunset: ['#f97316', '#ec4899'],
        ocean: ['#0ea5e9', '#312e81'],
        fire: ['#ef4444', '#facc15'],
        night: ['#0f172a', '#4f46e5'],
        emoji: ['#10b981', '#06b6d4'],
      };
      const [c1, c2] = themes[theme] || themes.sunset;
      const g = ctx.createLinearGradient(0, 0, c.width, c.height);
      g.addColorStop(0, c1);
      g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.font = '140px serif';
      ctx.textAlign = 'center';
      ctx.fillText(theme === 'fire' ? '🔥' : theme === 'night' ? '😎' : theme === 'ocean' ? '🤣' : '😜', c.width / 2, c.height / 2 + 45);
      ctx.font = '900 40px Impact, Arial Black, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeText(top, c.width / 2, 68, c.width - 40);
      ctx.fillText(top, c.width / 2, 68, c.width - 40);
      ctx.strokeText(bot, c.width / 2, c.height - 32, c.width - 40);
      ctx.fillText(bot, c.width / 2, c.height - 32, c.width - 40);
    },

    downloadMemePng() {
      const c = document.getElementById('meme-canvas');
      if (!c) return;
      const a = document.createElement('a');
      a.download = 'pranksite-meme.png';
      a.href = c.toDataURL('image/png');
      a.click();
    },

    bindEvents() {
      // Cracked screen tap to add more cracks
      const crackCanvas = document.getElementById('prank-crack-canvas');
      if (crackCanvas) {
        crackCanvas.addEventListener('click', (e) => {
          drawCrackAt(crackCanvas, e.clientX, e.clientY);
          crackCount++;
          SOUNDS.crack();
          const ov = document.getElementById('prank-crack-overlay');
          ov.classList.remove('shake-hard');
          void ov.offsetWidth;
          ov.classList.add('shake-hard');
        });
      }

      // Dodging buttons
      const dodgeBtn = document.getElementById('runaway-dodge-btn');
      const dodge = () => {
        const attempts = Number(dodgeBtn.dataset.attempts || 0) + 1;
        dodgeBtn.dataset.attempts = String(attempts);
        document.getElementById('runaway-attempts').textContent = String(attempts);
        const taunts = ['Too slow! 😂', 'Almost got it!', 'Nice try, ninja!', 'My grandma clicks faster!', 'Okay okay try again 😜', 'Keep chasing!'];
        document.getElementById('runaway-taunt').textContent = taunts[attempts % taunts.length];
        const rx = (Math.random() - 0.5) * 200;
        const ry = (Math.random() - 0.5) * 120;
        dodgeBtn.style.position = 'relative';
        dodgeBtn.style.left = `${Math.round(rx)}px`;
        dodgeBtn.style.top = `${Math.round(ry)}px`;
        SOUNDS.boing();
      };
      if (dodgeBtn) {
        dodgeBtn.addEventListener('mouseenter', dodge);
        dodgeBtn.addEventListener('touchstart', (e) => { e.preventDefault(); dodge(); }, { passive: false });
        dodgeBtn.addEventListener('click', dodge);
      }

      const batOk = document.getElementById('prank-battery-ok-btn');
      const dodgeBat = () => {
        const rx = (Math.random() - 0.5) * 140;
        const ry = (Math.random() - 0.5) * 80;
        batOk.style.transform = `translate(${Math.round(rx)}px, ${Math.round(ry)}px)`;
        SOUNDS.boing();
      };
      if (batOk) {
        batOk.addEventListener('mouseenter', dodgeBat);
        batOk.addEventListener('click', dodgeBat);
      }

      // Close overlay buttons
      document.querySelectorAll('.close-prank-overlay').forEach((btn) => {
        btn.addEventListener('click', () => this.closeAllOverlays());
      });

      // News generator inputs
      ['news-name-input', 'news-city-input', 'news-headline-input'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => this.updateNewsPreview());
      });
      document.getElementById('news-random-btn')?.addEventListener('click', () => this.randomizeNews());
      document.getElementById('news-download-btn')?.addEventListener('click', () => this.downloadNewsPng());

      // Meme maker inputs
      ['meme-theme-select', 'meme-top-input', 'meme-bottom-input'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => this.renderMemeCanvas());
      });
      document.getElementById('meme-download-btn')?.addEventListener('click', () => this.downloadMemePng());
      document.getElementById('open-meme-maker-btn')?.addEventListener('click', () => this.launch('meme-maker'));

      // Volume slider
      document.getElementById('soundboard-volume')?.addEventListener('input', (e) => {
        this.setVolume(e.target.value);
      });
    },
  };

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = String(text).split(' ');
    let line = '';
    for (let n = 0; n < words.length; n++) {
      const test = line + words[n] + ' ';
      if (ctx.measureText(test).width > maxWidth && n > 0) {
        ctx.fillText(line.trim(), x, y);
        line = words[n] + ' ';
        y += lineHeight;
      } else {
        line = test;
      }
    }
    ctx.fillText(line.trim(), x, y);
  }

  window.PrankEngine = PrankEngine;
})(window);
