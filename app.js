/* Nuit Douce — sons apaisants, respiration guidée, relaxations, réveil doux et journal du sommeil.
   Tout fonctionne dans le navigateur, sans serveur ni compte. Les données restent sur l'appareil. */
(function () {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const pad = n => String(n).padStart(2, '0');
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const durTxt = min => {
    min = Math.round(min);
    const h = Math.floor(min / 60), m = min % 60;
    return h ? h + ' h' + (m ? ' ' + pad(m) : '') : m + ' min';
  };

  // ---------- Stockage local ----------
  const PREFIX = 'nuitdouce.';
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(PREFIX + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* stockage plein ou bloqué */ }
    }
  };

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  // =====================================================================
  //  MOTEUR AUDIO
  // =====================================================================
  const SOUNDS = [
    { id: 'pluie', name: 'Pluie', sub: 'Averse douce', vol: 60, loop: 12 },
    { id: 'orage', name: 'Orage', sub: 'Pluie et tonnerre lointain', vol: 55, loop: 30 },
    { id: 'vagues', name: 'Vagues', sub: 'Ressac lent', vol: 60, loop: 16 },
    { id: 'ruisseau', name: 'Ruisseau', sub: "L'eau qui coule", vol: 50, loop: 14 },
    { id: 'vent', name: 'Vent', sub: 'Souffle léger', vol: 50, loop: 22 },
    { id: 'feu', name: 'Feu de bois', sub: 'Crépitements', vol: 60, loop: 15 },
    { id: 'grillons', name: "Nuit d'été", sub: 'Grillons et brise', vol: 45, loop: 16 },
    { id: 'ventilo', name: 'Ventilateur', sub: 'Souffle régulier', vol: 50, loop: 10 },
    { id: 'brun', name: 'Bruit brun', sub: 'Grave, enveloppant', vol: 50, loop: 10 },
    { id: 'rose', name: 'Bruit rose', sub: 'Équilibré', vol: 40, loop: 8 },
    { id: 'blanc', name: 'Bruit blanc', sub: 'Masque les bruits', vol: 30, loop: 6 },
    { id: 'bol', name: 'Bol chantant', sub: 'Résonance lente', vol: 40, loop: 20 },
    { id: 'musique', name: 'Musique douce', sub: 'Notes qui flottent', vol: 50, live: true },
    { id: 'binaural', name: 'Ondes lentes', sub: 'Battements binauraux, au casque', vol: 35, live: true }
  ];
  const SOUND_BY_ID = {};
  SOUNDS.forEach(s => { SOUND_BY_ID[s.id] = s; });

  let ctx = null;
  let volNode = null;   // volume général
  let fadeNode = null;  // arrêt progressif
  let unlockAudioEl = null;
  const buffers = {};
  const channels = {};  // id -> { on, vol, gain, source, stopLive }
  let playing = false;

  const savedMix = store.get('mix', {});
  SOUNDS.forEach(s => {
    const m = savedMix[s.id] || {};
    channels[s.id] = { on: !!m.on, vol: typeof m.vol === 'number' ? m.vol : s.vol, gain: null, source: null, stopLive: null };
  });
  if (!SOUNDS.some(s => channels[s.id].on)) channels.pluie.on = true;

  function saveMix() {
    const m = {};
    SOUNDS.forEach(s => { m[s.id] = { on: channels[s.id].on, vol: channels[s.id].vol }; });
    store.set('mix', m);
  }

  // Petit WAV silencieux joué en boucle : sur iPhone, le son passe alors en mode « lecture »
  // et n'est plus coupé par le bouton silencieux.
  function silentWavUrl() {
    const sr = 8000, n = sr;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }

  // À appeler pendant un toucher de l'utilisateur (règle de Safari iOS).
  function ensureAudio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { toast('Votre navigateur ne permet pas de jouer les sons.'); return false; }
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* non pris en charge */ }
      ctx = new AC();
      volNode = ctx.createGain();
      fadeNode = ctx.createGain();
      volNode.gain.value = masterLevel();
      volNode.connect(fadeNode);
      fadeNode.connect(ctx.destination);
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    }
    if (!unlockAudioEl) {
      unlockAudioEl = document.createElement('audio');
      unlockAudioEl.src = silentWavUrl();
      unlockAudioEl.loop = true;
      unlockAudioEl.setAttribute('playsinline', '');
    }
    const p = unlockAudioEl.play();
    if (p && p.catch) p.catch(() => {});
    if (ctx.state !== 'running') ctx.resume();
    return true;
  }

  function anyAudioActive() { return playing || breath.running || relax.running || alarm.ringing || alarm.testing; }
  function maybePauseUnlock() { if (unlockAudioEl && !anyAudioActive()) unlockAudioEl.pause(); }

  // ---------- Génération des sons ----------
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalize(d, peak) {
    let max = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > max) max = a; }
    if (max > 0) { const k = peak / max; for (let i = 0; i < d.length; i++) d[i] *= k; }
  }

  // On génère un peu plus long et on fond la fin dans le début : la boucle ne s'entend pas.
  function loopable(seconds, sr, fill) {
    const n = Math.floor(seconds * sr);
    const x = Math.floor(0.5 * sr);
    const raw = new Float32Array(n + x);
    fill(raw, sr);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = raw[i];
    for (let i = 0; i < x; i++) {
      const t = i / x;
      out[i] = raw[i] * Math.sin(t * Math.PI / 2) + raw[n + i] * Math.cos(t * Math.PI / 2);
    }
    return out;
  }

  function onePoleLP(d, fc, sr) {
    const a = 1 - Math.exp(-2 * Math.PI * fc / sr);
    let y = 0;
    for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] = y; }
  }

  function brownInto(d, r, k) {
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
      d[i] += last * k;
    }
  }

  const generators = {
    blanc(d) {
      const r = rng(1);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    },
    rose(d, sr, seed) {
      const r = rng(seed || 2);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = r() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    },
    brun(d) {
      const r = rng(3);
      for (let i = 0; i < d.length; i++) d[i] = 0;
      brownInto(d, r, 1);
      let m = 0; const k = 0.0005;
      for (let i = 0; i < d.length; i++) { m += k * (d[i] - m); d[i] -= m; }
    },
    pluie(d, sr, seed) {
      const r = rng(seed || 4);
      generators.rose(d, sr, (seed || 4) + 100);
      let lp = 0, hp = 0, prev = 0;
      const aLp = 1 - Math.exp(-2 * Math.PI * 5000 / sr);
      const aHp = Math.exp(-2 * Math.PI * 350 / sr);
      for (let i = 0; i < d.length; i++) {
        lp += aLp * (d[i] - lp);
        hp = aHp * (hp + lp - prev); prev = lp;
        d[i] = hp * 0.5;
      }
      const drops = Math.floor(d.length / sr * 55);
      for (let k = 0; k < drops; k++) {
        const start = Math.floor(r() * d.length);
        const len = Math.floor(sr * (0.002 + r() * 0.010));
        const amp = 0.08 + Math.pow(r(), 3) * 0.6;
        let p = 0;
        for (let j = 0; j < len && start + j < d.length; j++) {
          const env = Math.exp(-6 * j / len);
          const w = r() * 2 - 1;
          d[start + j] += (w - p) * amp * env * 0.5;
          p = w;
        }
      }
      brownInto(d, r, 1.2);
    },
    orage(d, sr) {
      const r = rng(11);
      generators.pluie(d, sr, 12);
      normalize(d, 0.35);
      // coups de tonnerre lointains
      const dur = d.length / sr;
      const times = [3 + r() * 3, 12 + r() * 3, 21 + r() * 3].filter(t => t < dur - 2);
      times.forEach((t0, idx) => {
        const len = Math.floor((5 + r() * 4) * sr);
        const start = Math.floor(t0 * sr);
        const th = new Float32Array(len);
        brownInto(th, r, 1);
        onePoleLP(th, 140, sr); onePoleLP(th, 140, sr);
        let flutter = 1, ft = 1;
        const attack = (0.15 + r() * 0.5) * sr;
        for (let j = 0; j < len; j++) {
          if ((j & 1023) === 0) ft = 0.45 + r() * 0.55;
          flutter += 0.002 * (ft - flutter);
          const env = Math.min(1, j / attack) * Math.exp(-3.2 * j / len);
          th[j] *= env * flutter;
        }
        normalize(th, idx === 1 ? 0.9 : 0.65);
        for (let j = 0; j < len && start + j < d.length; j++) d[start + j] += th[j];
      });
    },
    vagues(d, sr) {
      const r = rng(5);
      const period = 8 * sr;
      let last = 0, y = 0, a = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
        const w = r() * 2 - 1;
        const ph = (i % period) / period;
        const env = ph < 0.6 ? Math.pow(Math.sin(ph / 0.6 * Math.PI / 2), 2) : Math.pow(Math.cos((ph - 0.6) / 0.4 * Math.PI / 2), 1.5);
        if ((i & 31) === 0) a = 1 - Math.exp(-2 * Math.PI * (250 + 1600 * env) / sr);
        y += a * ((last * 6 + w * 0.25) - y);
        d[i] = y * (0.12 + 0.88 * env);
      }
    },
    ruisseau(d, sr) {
      const r = rng(7);
      const F = 4;
      const st = [];
      for (let k = 0; k < F; k++) st.push({ fc: 600 + k * 400, tg: 800, x1: 0, x2: 0, y1: 0, y2: 0, b0: 0, a1: 0, a2: 0 });
      const Q = 7;
      let base = 0;
      const aBase = 1 - Math.exp(-2 * Math.PI * 1800 / sr);
      for (let i = 0; i < d.length; i++) {
        if ((i & 127) === 0) {
          for (let k = 0; k < F; k++) {
            const f = st[k];
            if (r() < 0.12) f.tg = 350 + Math.pow(r(), 1.6) * 2600;
            f.fc += 0.25 * (f.tg - f.fc);
            const w0 = 2 * Math.PI * f.fc / sr, alpha = Math.sin(w0) / (2 * Q), a0 = 1 + alpha;
            f.b0 = alpha / a0; f.a1 = -2 * Math.cos(w0) / a0; f.a2 = (1 - alpha) / a0;
          }
        }
        const x = r() * 2 - 1;
        let y = 0;
        for (let k = 0; k < F; k++) {
          const f = st[k];
          const o = f.b0 * x - f.b0 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
          f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = o;
          y += o;
        }
        base += aBase * (x - base);
        d[i] = y * 0.9 + base * 0.35;
      }
    },
    vent(d, sr) {
      generators.rose(d, sr, 6);
      let y1 = 0, y2 = 0, a = 0, gust = 0;
      for (let i = 0; i < d.length; i++) {
        if ((i & 31) === 0) {
          const t = i / sr;
          gust = 0.55 + 0.25 * Math.sin(t * 2 * Math.PI / 11) + 0.2 * Math.sin(t * 2 * Math.PI / 4.3 + 1);
          a = 1 - Math.exp(-2 * Math.PI * (300 + 700 * gust) / sr);
        }
        y1 += a * (d[i] - y1);
        y2 += a * (y1 - y2);
        d[i] = y2 * gust;
      }
    },
    feu(d, sr) {
      const r = rng(8);
      for (let i = 0; i < d.length; i++) d[i] = 0;
      brownInto(d, r, 3);
      onePoleLP(d, 400, sr);
      let h = 0;
      for (let i = 0; i < d.length; i++) { h += 0.05 * ((r() * 2 - 1) - h); d[i] += h * 0.04; }
      const dur = d.length / sr;
      const crackles = Math.floor(dur * 14);
      for (let k = 0; k < crackles; k++) {
        const start = Math.floor(r() * d.length);
        const big = r() < 0.06;
        const len = Math.floor(sr * (big ? 0.006 + r() * 0.01 : 0.0006 + r() * 0.0025));
        const amp = big ? 0.5 + r() * 0.5 : 0.1 + Math.pow(r(), 2) * 0.5;
        let p = 0;
        for (let j = 0; j < len && start + j < d.length; j++) {
          const w = r() * 2 - 1;
          d[start + j] += (big ? w : w - p) * amp * Math.exp(-5 * j / len);
          p = w;
        }
      }
    },
    grillons(d, sr) {
      const r = rng(9);
      generators.rose(d, sr, 19);
      onePoleLP(d, 700, sr);
      for (let i = 0; i < d.length; i++) d[i] *= 0.12;
      const dur = d.length / sr;
      [[4300, 0.22, 1.0], [4750, 0.14, 1.3], [3900, 0.09, 0.8]].forEach(([f, amp, per]) => {
        let t = r() * per;
        while (t < dur) {
          for (let p = 0; p < 3; p++) {
            const start = Math.floor((t + p * 0.05) * sr);
            const len = Math.floor(0.018 * sr);
            for (let j = 0; j < len && start + j < d.length; j++) {
              const idx = start + j;
              d[idx] += amp * Math.sin(Math.PI * j / len) * Math.sin(2 * Math.PI * f * idx / sr);
            }
          }
          t += per * (0.85 + r() * 0.3);
        }
      });
    },
    ventilo(d, sr) {
      const r = rng(10);
      generators.rose(d, sr, 20);
      for (let i = 0; i < d.length; i++) d[i] *= 0.4;
      brownInto(d, r, 2.5);
      onePoleLP(d, 900, sr);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] += 0.015 * Math.sin(2 * Math.PI * 100 * t) + 0.008 * Math.sin(2 * Math.PI * 200 * t);
      }
    },
    bol(d, sr) {
      // fréquences arrondies pour que la boucle tombe juste ; sinus calculés par rotation (rapide)
      const L = d.length / sr;
      const q = f => Math.round(f * L) / L;
      const f0 = 174;
      const parts = [[1, 1, 7], [2.72, 0.45, 4], [5.2, 0.22, 2.6], [8.3, 0.1, 1.6]];
      const att = Math.floor(0.02 * sr);
      for (let i = 0; i < d.length; i++) d[i] = 0;
      parts.forEach(([ratio, amp, tau], k) => {
        [[q(f0 * ratio), 1, 0], [q(f0 * ratio + 0.4 + 0.3 * k), 0.8, k]].forEach(([f, a, ph]) => {
          const w = 2 * Math.PI * f / sr, c = Math.cos(w), sn = Math.sin(w);
          let x = Math.cos(ph), y = Math.sin(ph), e = 1;
          const dec = Math.exp(-1 / (tau * sr));
          for (let i = 0; i < d.length; i++) {
            const env = 0.22 + 0.78 * (i < att ? i / att : 1) * e;
            d[i] += amp * a * env * y;
            const nx = x * c - y * sn; y = x * sn + y * c; x = nx;
            e *= dec;
          }
        });
      });
    },
    oiseaux(d, sr) {
      const r = rng(13);
      generators.rose(d, sr, 23);
      onePoleLP(d, 1200, sr);
      for (let i = 0; i < d.length; i++) d[i] *= 0.05;
      const dur = d.length / sr;
      let t = 0.3;
      while (t < dur - 1) {
        const notes = 2 + Math.floor(r() * 5);
        const base = 2600 + r() * 2200;
        const sweep = (r() - 0.4) * 1800;
        const amp = 0.15 + r() * 0.25;
        for (let n = 0; n < notes; n++) {
          const nl = 0.05 + r() * 0.12;
          const start = Math.floor((t + n * (nl + 0.03)) * sr);
          const len = Math.floor(nl * sr);
          let ph = 0;
          for (let j = 0; j < len && start + j < d.length; j++) {
            const x = j / len;
            const f = base + sweep * x + 300 * Math.sin(x * Math.PI * 6);
            ph += 2 * Math.PI * f / sr;
            d[start + j] += amp * Math.sin(Math.PI * x) * Math.sin(ph);
          }
        }
        t += 0.6 + r() * 2.2;
      }
    }
  };

  const EXTRA_LOOPS = { oiseaux: 18 };

  function getBuffer(id) {
    if (buffers[id]) return buffers[id];
    const sr = ctx.sampleRate;
    let data;
    if (id === 'vagues' || id === 'bol') {
      // déjà périodiques : pas de fondu nécessaire
      data = new Float32Array(Math.floor((id === 'vagues' ? 16 : 20) * sr));
      generators[id](data, sr);
      if (id === 'vagues') {
        const x = Math.floor(0.2 * sr);
        for (let i = 0; i < x; i++) { data[i] *= i / x; data[data.length - 1 - i] *= i / x; }
      }
    } else {
      const secs = (SOUND_BY_ID[id] && SOUND_BY_ID[id].loop) || EXTRA_LOOPS[id] || 20;
      data = loopable(secs, sr, (d, s) => generators[id](d, s));
    }
    normalize(data, 0.8);
    const b = ctx.createBuffer(1, data.length, sr);
    b.getChannelData(0).set(data);
    buffers[id] = b;
    return b;
  }

  // ---------- Sources en direct ----------
  let reverbBuf = null;
  function reverb() {
    if (reverbBuf) return reverbBuf;
    const sr = ctx.sampleRate, len = Math.floor(4.5 * sr);
    reverbBuf = ctx.createBuffer(2, len, sr);
    const r = rng(42);
    for (let c = 0; c < 2; c++) {
      const d = reverbBuf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return reverbBuf;
  }

  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  // Musique générative : notes d'une gamme pentatonique, longues et douces, dans une grande réverbération.
  function startMusic(out, opts) {
    opts = opts || {};
    const bus = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = reverb();
    const wet = ctx.createGain(); wet.gain.value = 0.8;
    const dry = ctx.createGain(); dry.gain.value = 0.45;
    bus.connect(dry); dry.connect(out);
    bus.connect(conv); conv.connect(wet); wet.connect(out);
    const scale = [0, 2, 4, 7, 9];
    const base = opts.bright ? 62 : 50;
    let timer = null, alive = true;

    const padG = ctx.createGain(); padG.gain.value = 0;
    padG.gain.setTargetAtTime(opts.bright ? 0.02 : 0.035, ctx.currentTime, 3);
    padG.connect(bus);
    const drones = [base - 12, base - 5].map(m => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m);
      o.connect(padG); o.start(); return o;
    });

    function note() {
      if (!alive) return;
      const now = ctx.currentTime;
      const m = base + scale[Math.floor(Math.random() * scale.length)] + 12 * Math.floor(Math.random() * 2);
      const f = mtof(m);
      const g = ctx.createGain();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = opts.bright ? 2400 : 1400;
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 1.003;
      const att = 1.5 + Math.random() * 1.5, hold = 1 + Math.random() * 2, rel = 6 + Math.random() * 3;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.07, now + att);
      g.gain.setValueAtTime(0.07, now + att + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, now + att + hold + rel);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(bus);
      const end = now + att + hold + rel + 0.1;
      o1.start(now); o2.start(now); o1.stop(end); o2.stop(end);
      timer = setTimeout(note, (opts.bright ? 1800 : 2500) + Math.random() * 4000);
    }
    note();

    return function stopMusic() {
      alive = false;
      clearTimeout(timer);
      const now = ctx.currentTime;
      drones.forEach(o => { try { o.stop(now + 3); } catch (e) { /* */ } });
      setTimeout(() => { try { bus.disconnect(); padG.disconnect(); wet.disconnect(); dry.disconnect(); } catch (e) { /* */ } }, 12000);
    };
  }

  // Battements binauraux : une note légèrement différente dans chaque oreille (écart de 2,5 Hz).
  function startBinaural(out) {
    const merger = ctx.createChannelMerger(2);
    const oL = ctx.createOscillator(), oR = ctx.createOscillator();
    oL.frequency.value = 180; oR.frequency.value = 182.5;
    const gL = ctx.createGain(), gR = ctx.createGain();
    gL.gain.value = 0.35; gR.gain.value = 0.35;
    oL.connect(gL); oR.connect(gR);
    gL.connect(merger, 0, 0); gR.connect(merger, 0, 1);
    merger.connect(out);
    oL.start(); oR.start();
    return function () {
      const now = ctx.currentTime;
      try { oL.stop(now + 1.5); oR.stop(now + 1.5); } catch (e) { /* */ }
      setTimeout(() => { try { merger.disconnect(); } catch (e) { /* */ } }, 2000);
    };
  }

  // Carillons doux pour le réveil.
  function startChimes(out) {
    let alive = true, timer = null;
    const scale = [72, 74, 76, 79, 81, 84];
    function bell() {
      if (!alive) return;
      const now = ctx.currentTime;
      const f = mtof(scale[Math.floor(Math.random() * scale.length)]);
      [[1, 0.12], [2.76, 0.04], [5.4, 0.015]].forEach(([k, a]) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * k;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(a, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 3.5 / k + 0.5);
        o.connect(g); g.connect(out);
        o.start(now); o.stop(now + 4.2);
      });
      timer = setTimeout(bell, 900 + Math.random() * 2600);
    }
    bell();
    return function () { alive = false; clearTimeout(timer); };
  }

  function chanLevel(v) { return Math.pow(v / 100, 2); }
  function masterLevel() { return Math.pow(Number($('#masterVol').value) / 100, 1.5); }

  function startChannel(id) {
    const ch = channels[id];
    if (ch.gain || ch.pending) return;
    const s0 = SOUND_BY_ID[id];
    if (!s0.live && !buffers[id]) {
      // la première fois, le son est fabriqué sur place : on laisse l'écran se mettre à jour avant
      ch.pending = true;
      toast('Préparation de « ' + s0.name + ' »…');
      setTimeout(() => {
        ch.pending = false;
        getBuffer(id);
        if (playing && ch.on) startChannel(id);
      }, 60);
      return;
    }
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(volNode);
    const s = SOUND_BY_ID[id];
    if (s.live) {
      ch.stopLive = id === 'musique' ? startMusic(g) : startBinaural(g);
    } else {
      const src = ctx.createBufferSource();
      src.buffer = getBuffer(id);
      src.loop = true;
      src.connect(g);
      src.start(0, Math.random() * src.buffer.duration);
      ch.source = src;
    }
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(chanLevel(ch.vol), now + 1.5);
    ch.gain = g;
  }

  function stopChannel(id, fade) {
    fade = fade === undefined ? 0.8 : fade;
    const ch = channels[id];
    if (!ch.gain) return;
    const g = ch.gain, src = ch.source, stopLive = ch.stopLive;
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(0, now + fade);
    if (src) { try { src.stop(now + fade + 0.05); } catch (e) { /* déjà arrêté */ } }
    if (stopLive) setTimeout(stopLive, fade * 1000);
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* */ } }, (fade + (stopLive ? 12 : 0.2)) * 1000);
    ch.gain = null; ch.source = null; ch.stopLive = null;
  }

  function play() {
    if (!ensureAudio()) return;
    if (!SOUNDS.some(s => channels[s.id].on)) { channels.pluie.on = true; renderMixer(); }
    fadeNode.gain.cancelScheduledValues(ctx.currentTime);
    fadeNode.gain.setValueAtTime(1, ctx.currentTime);
    SOUNDS.forEach(s => { if (channels[s.id].on) startChannel(s.id); });
    playing = true;
    updatePlayBtn();
    setMediaSession(true);
    if (timerMinutes > 0) startTimer(timerMinutes);
  }

  function stop(fade) {
    if (ctx) SOUNDS.forEach(s => stopChannel(s.id, fade));
    playing = false;
    clearTimer();
    updatePlayBtn();
    setMediaSession(false);
    maybePauseUnlock();
  }

  function updatePlayBtn() {
    const b = $('#playBtn');
    b.setAttribute('aria-pressed', playing ? 'true' : 'false');
    $('#playLabel').textContent = playing ? 'Arrêter les sons' : 'Lancer les sons';
  }

  function setMediaSession(on) {
    if (!('mediaSession' in navigator)) return;
    try {
      if (on) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: 'Sons apaisants', artist: 'Nuit Douce' });
        navigator.mediaSession.setActionHandler('pause', () => stop());
        navigator.mediaSession.setActionHandler('stop', () => stop());
        navigator.mediaSession.setActionHandler('play', () => play());
      }
      navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
    } catch (e) { /* non pris en charge */ }
  }

  // ---------- Variation naturelle ----------
  const variation = $('#variation');
  variation.checked = store.get('variation', true);
  variation.addEventListener('change', () => {
    store.set('variation', variation.checked);
    if (!variation.checked && ctx) SOUNDS.forEach(s => {
      const ch = channels[s.id];
      if (ch.gain) ch.gain.gain.setTargetAtTime(chanLevel(ch.vol), ctx.currentTime, 1);
    });
  });
  setInterval(() => {
    if (!playing || !variation.checked || !ctx) return;
    SOUNDS.forEach(s => {
      const ch = channels[s.id];
      if (!ch.gain) return;
      ch.gain.gain.setTargetAtTime(chanLevel(ch.vol) * (0.65 + Math.random() * 0.45), ctx.currentTime, 3);
    });
  }, 7000);

  // ---------- Table de mixage ----------
  function renderMixer() {
    const m = $('#mixer');
    m.innerHTML = '';
    SOUNDS.forEach(s => {
      const ch = channels[s.id];
      const el = document.createElement('div');
      el.className = 'sound' + (ch.on ? ' on' : '');
      el.innerHTML =
        '<button class="sound-toggle" aria-pressed="' + ch.on + '">' +
        '<span class="dot"></span><span><span class="sound-name"></span><br><span class="sound-sub"></span></span></button>' +
        '<input type="range" min="0" max="100">';
      $('.sound-name', el).textContent = s.name;
      $('.sound-sub', el).textContent = s.sub;
      const range = $('input', el);
      range.value = ch.vol;
      range.setAttribute('aria-label', 'Volume ' + s.name);
      $('.sound-toggle', el).addEventListener('click', () => {
        ch.on = !ch.on;
        el.classList.toggle('on', ch.on);
        $('.sound-toggle', el).setAttribute('aria-pressed', ch.on);
        if (playing) {
          if (ch.on) startChannel(s.id); else stopChannel(s.id);
          if (!SOUNDS.some(x => channels[x.id].on)) stop();
        }
        saveMix();
      });
      range.addEventListener('input', () => {
        ch.vol = Number(range.value);
        if (ch.gain && ctx) ch.gain.gain.setTargetAtTime(chanLevel(ch.vol), ctx.currentTime, 0.05);
        if (!ch.on && ch.vol > 0) {
          ch.on = true;
          el.classList.add('on');
          if (playing) startChannel(s.id);
        }
        saveMix();
      });
      m.appendChild(el);
    });
  }

  // ---------- Ambiances toutes prêtes et mélanges enregistrés ----------
  const PRESETS = [
    { name: 'Nuit pluvieuse', mix: { pluie: 65, brun: 25 } },
    { name: 'Orage au loin', mix: { orage: 65, vent: 20 } },
    { name: 'Bord de mer', mix: { vagues: 70, vent: 20 } },
    { name: 'Chalet en hiver', mix: { feu: 65, vent: 35 } },
    { name: 'Forêt endormie', mix: { grillons: 45, ruisseau: 35 } },
    { name: 'Rêverie', mix: { musique: 60, pluie: 25 } },
    { name: 'Méditation', mix: { bol: 50, musique: 30 } },
    { name: 'Comme à la maison', mix: { ventilo: 60 } },
    { name: 'Cocon', mix: { brun: 55, rose: 15 } }
  ];
  let userMixes = store.get('userMixes', []);
  if (!Array.isArray(userMixes)) userMixes = [];

  function applyMix(mix) {
    if (!ensureAudio()) return;
    SOUNDS.forEach(s => {
      const ch = channels[s.id];
      const want = mix[s.id];
      if (typeof want === 'number' && want > 0) {
        ch.vol = want;
        ch.on = true;
        if (playing && ch.gain) ch.gain.gain.setTargetAtTime(chanLevel(ch.vol), ctx.currentTime, 0.5);
      } else if (ch.on) {
        ch.on = false;
        if (playing) stopChannel(s.id, 1.5);
      }
    });
    saveMix();
    renderMixer();
    if (playing) SOUNDS.forEach(s => { if (channels[s.id].on) startChannel(s.id); });
    else play();
  }

  function renderPresets() {
    const row = $('#presets');
    row.innerHTML = '';
    const surprise = document.createElement('button');
    surprise.className = 'chip';
    surprise.textContent = 'Surprise';
    surprise.addEventListener('click', () => {
      const pool = SOUNDS.filter(s => s.id !== 'binaural' && s.id !== 'blanc');
      const pick = {};
      const n = 2 + Math.floor(Math.random() * 2);
      while (Object.keys(pick).length < n) {
        const s = pool[Math.floor(Math.random() * pool.length)];
        pick[s.id] = 25 + Math.floor(Math.random() * 45);
      }
      applyMix(pick);
      toast(Object.keys(pick).map(id => SOUND_BY_ID[id].name).join(' + '));
    });
    row.appendChild(surprise);
    userMixes.forEach((u, i) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.innerHTML = '<span></span><span class="x" aria-label="Supprimer">×</span>';
      b.firstChild.textContent = u.name;
      b.addEventListener('click', e => {
        if (e.target.classList.contains('x')) {
          userMixes.splice(i, 1);
          store.set('userMixes', userMixes);
          renderPresets();
          return;
        }
        applyMix(u.mix);
      });
      row.appendChild(b);
    });
    PRESETS.forEach(p => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = p.name;
      b.addEventListener('click', () => applyMix(p.mix));
      row.appendChild(b);
    });
  }

  $('#saveMixForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#mixName').value.trim();
    const mix = {};
    SOUNDS.forEach(s => { if (channels[s.id].on && channels[s.id].vol > 0) mix[s.id] = channels[s.id].vol; });
    if (!Object.keys(mix).length) { toast("Choisissez d'abord au moins un son."); return; }
    userMixes.unshift({ name: name || 'Mon mélange ' + (userMixes.length + 1), mix });
    userMixes = userMixes.slice(0, 12);
    store.set('userMixes', userMixes);
    $('#mixName').value = '';
    renderPresets();
    toast('Mélange enregistré.');
  });

  $('#playBtn').addEventListener('click', () => { playing ? stop() : play(); });

  const masterVol = $('#masterVol');
  masterVol.value = store.get('master', 70);
  masterVol.addEventListener('input', () => {
    store.set('master', Number(masterVol.value));
    if (volNode) volNode.gain.setTargetAtTime(masterLevel(), ctx.currentTime, 0.05);
  });

  // ---------- Minuteur d'arrêt progressif ----------
  let timerMinutes = store.get('timer', 0);
  let timerEnd = 0, timerTick = null, timerStop = null;

  function clearTimer() {
    clearInterval(timerTick); clearTimeout(timerStop);
    timerTick = timerStop = null; timerEnd = 0;
    $('#timerLeft').textContent = '';
    if (ctx && fadeNode) {
      fadeNode.gain.cancelScheduledValues(ctx.currentTime);
      fadeNode.gain.setValueAtTime(1, ctx.currentTime);
    }
  }

  function startTimer(min) {
    clearTimer();
    if (!min || !ctx) return;
    const total = min * 60;
    const fade = Math.min(10 * 60, total / 3);
    const now = ctx.currentTime;
    fadeNode.gain.setValueAtTime(1, now);
    fadeNode.gain.setValueAtTime(1, now + total - fade);
    fadeNode.gain.linearRampToValueAtTime(0.0001, now + total);
    timerEnd = Date.now() + total * 1000;
    timerStop = setTimeout(() => stop(0.1), total * 1000 + 200);
    const tick = () => {
      const left = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
      $('#timerLeft').textContent = 'Arrêt dans ' + Math.floor(left / 60) + ':' + pad(left % 60);
      if (left <= 0) stop(0.1);
    };
    tick();
    timerTick = setInterval(tick, 1000);
  }

  function renderTimerChips() {
    $$('#timerChips .chip').forEach(c => c.classList.toggle('active', Number(c.dataset.min) === timerMinutes));
  }
  $$('#timerChips .chip').forEach(c => c.addEventListener('click', () => {
    timerMinutes = Number(c.dataset.min);
    store.set('timer', timerMinutes);
    renderTimerChips();
    if (playing) { if (timerMinutes) startTimer(timerMinutes); else clearTimer(); }
  }));

  // =====================================================================
  //  VOIX (synthèse vocale du téléphone)
  // =====================================================================
  const synth = window.speechSynthesis || null;
  let voices = [];
  const voiceSelect = $('#voiceSelect');
  const voiceRate = $('#voiceRate');
  voiceRate.value = store.get('voiceRate', 85);
  voiceRate.addEventListener('input', () => store.set('voiceRate', Number(voiceRate.value)));

  function loadVoices() {
    if (!synth) return;
    const all = synth.getVoices();
    const fr = all.filter(v => /^fr/i.test(v.lang));
    voices = fr.length ? fr : all;
    const saved = store.get('voice', '');
    voiceSelect.innerHTML = '';
    voices.forEach(v => {
      const o = document.createElement('option');
      o.value = v.voiceURI;
      o.textContent = v.name + ' (' + v.lang + ')';
      if (v.voiceURI === saved) o.selected = true;
      voiceSelect.appendChild(o);
    });
    if (!saved && voices.length) {
      // on préfère une voix française de meilleure qualité si elle existe
      const better = voices.find(v => /^fr/i.test(v.lang) && /(premium|enhanced|amélior)/i.test(v.name));
      if (better) voiceSelect.value = better.voiceURI;
    }
    $('#voiceHint').textContent = fr.length || !all.length ? '' : 'Aucune voix française trouvée sur cet appareil : la voix par défaut sera utilisée.';
  }
  if (synth) {
    loadVoices();
    if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices);
    else synth.onvoiceschanged = loadVoices;
  } else {
    $('#voiceHint').textContent = 'Ce navigateur ne sait pas lire de texte à voix haute.';
  }
  voiceSelect.addEventListener('change', () => store.set('voice', voiceSelect.value));

  // Lit une phrase et appelle done() une seule fois, même si le navigateur oublie de prévenir.
  function speak(text, done) {
    let finished = false;
    const rate = Number(voiceRate.value) / 100;
    const finish = () => { if (finished) return; finished = true; clearTimeout(guard); if (done) done(); };
    const guard = setTimeout(finish, (text.length / 13 / rate) * 1000 * 1.6 + 2500);
    if (!synth) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    const v = voices.find(x => x.voiceURI === voiceSelect.value);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = rate;
    u.pitch = 0.95;
    u.volume = 1;
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
  }
  function hush() { if (synth) synth.cancel(); }

  // =====================================================================
  //  RESPIRATION GUIDÉE
  // =====================================================================
  const PATTERNS = {
    coherence: {
      name: 'Cohérence 5-5',
      desc: '6 respirations par minute : 5 secondes pour inspirer, 5 pour expirer.',
      phases: [['Inspirez', 5, 'in'], ['Expirez', 5, 'out']]
    },
    p478: {
      name: '4-7-8',
      desc: 'Inspirez par le nez 4 s, retenez 7 s, expirez lentement par la bouche 8 s.',
      phases: [['Inspirez', 4, 'in'], ['Retenez', 7, 'hold'], ['Expirez', 8, 'out']]
    },
    relax46: {
      name: 'Détente 4-6',
      desc: "Une expiration plus longue que l'inspiration aide à ralentir : 4 s pour inspirer, 6 s pour expirer.",
      phases: [['Inspirez', 4, 'in'], ['Expirez', 6, 'out']]
    },
    soupir: {
      name: 'Double inspiration',
      desc: 'Une inspiration, une petite inspiration en plus pour bien remplir, puis une longue expiration par la bouche.',
      phases: [['Inspirez', 3, 'in'], ['Encore un peu', 1, 'in2'], ['Expirez longuement', 7, 'out']]
    },
    carre: {
      name: 'Carrée 4-4-4-4',
      desc: 'Quatre temps égaux : inspirer, retenir, expirer, retenir.',
      phases: [['Inspirez', 4, 'in'], ['Retenez', 4, 'hold'], ['Expirez', 4, 'out'], ['Retenez', 4, 'holdOut']]
    }
  };

  const breath = { pattern: String(store.get('pattern', 'coherence')).replace(/^478$/, 'p478'), minutes: store.get('breathMin', 5), running: false, timers: [], end: 0, tick: null };
  if (!PATTERNS[breath.pattern]) breath.pattern = 'coherence';

  (function renderPatternChips() {
    const row = $('#breathPatterns');
    Object.keys(PATTERNS).forEach(k => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.p = k;
      b.textContent = PATTERNS[k].name;
      b.addEventListener('click', () => {
        breath.pattern = k; store.set('pattern', k);
        if (breath.running) stopBreath();
        renderBreathChoices();
      });
      row.appendChild(b);
    });
  })();

  function renderBreathChoices() {
    $$('#breathPatterns .chip').forEach(c => c.classList.toggle('active', c.dataset.p === breath.pattern));
    $$('#breathDur .chip').forEach(c => c.classList.toggle('active', Number(c.dataset.min) === breath.minutes));
    $('#patternDesc').textContent = PATTERNS[breath.pattern].desc;
  }
  $$('#breathDur .chip').forEach(c => c.addEventListener('click', () => {
    breath.minutes = Number(c.dataset.min); store.set('breathMin', breath.minutes);
    renderBreathChoices();
  }));
  const breathSound = $('#breathSound');
  breathSound.checked = store.get('breathSound', true);
  breathSound.addEventListener('change', () => store.set('breathSound', breathSound.checked));
  const breathVoice = $('#breathVoice');
  breathVoice.checked = store.get('breathVoice', false);
  breathVoice.addEventListener('change', () => store.set('breathVoice', breathVoice.checked));

  function chime(kind) {
    if (!breathSound.checked || !ctx) return;
    const freq = kind === 'in' ? 396 : kind === 'in2' ? 444 : kind === 'out' ? 264 : 330;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.06, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 2.3);
  }

  const circle = $('#breathCircle');
  function setCircle(scale, seconds) {
    circle.style.transitionDuration = seconds + 's';
    circle.style.transform = 'scale(' + scale + ')';
  }

  function startBreath() {
    if (breathSound.checked || breathVoice.checked) ensureAudio();
    if (relax.running) stopRelax();
    hush();
    breath.running = true;
    $('#breathBtn').textContent = 'Arrêter';
    $('#breathBtn').setAttribute('aria-pressed', 'true');
    const phases = PATTERNS[breath.pattern].phases;
    breath.end = 0;
    let idx = 0, cycles = 0;

    const runPhase = () => {
      if (!breath.running) return;
      if (idx === 0 && breath.end && Date.now() >= breath.end) { finishBreath(cycles); return; }
      const [label, secs, kind] = phases[idx];
      $('#breathPhase').textContent = label;
      if (kind === 'in') setCircle(0.9, secs);
      else if (kind === 'in2') setCircle(1, secs);
      else if (kind === 'out') setCircle(0.4, secs);
      chime(kind);
      if (breathVoice.checked && synth) { hush(); speak(label); }
      let left = secs;
      $('#breathCount').textContent = left;
      const t = setInterval(() => {
        left -= 1;
        if (left > 0) $('#breathCount').textContent = left;
      }, 1000);
      breath.timers.push(t);
      breath.timers.push(setTimeout(() => {
        clearInterval(t);
        idx = (idx + 1) % phases.length;
        if (idx === 0) cycles += 1;
        runPhase();
      }, secs * 1000));
    };

    $('#breathPhase').textContent = 'Installez-vous';
    setCircle(0.4, 0.6);
    if (breathVoice.checked && synth) speak('Installez-vous');
    let prep = 3;
    $('#breathCount').textContent = prep;
    const p = setInterval(() => {
      prep -= 1;
      if (prep > 0) { $('#breathCount').textContent = prep; return; }
      clearInterval(p);
      if (breath.minutes) breath.end = Date.now() + breath.minutes * 60000;
      runPhase();
    }, 1000);
    breath.timers.push(p);

    clearInterval(breath.tick);
    breath.tick = setInterval(updateBreathLeft, 1000);
    updateBreathLeft();
  }

  function updateBreathLeft() {
    if (!breath.running || !breath.end) { $('#breathLeft').textContent = ''; return; }
    const left = Math.max(0, Math.round((breath.end - Date.now()) / 1000));
    $('#breathLeft').textContent = Math.floor(left / 60) + ':' + pad(left % 60);
  }

  function clearBreathTimers() {
    breath.timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    breath.timers = [];
    clearInterval(breath.tick);
  }

  function resetBreathUi(phase, count) {
    setCircle(0.4, 1);
    $('#breathPhase').textContent = phase;
    $('#breathCount').textContent = count;
    $('#breathBtn').setAttribute('aria-pressed', 'false');
    $('#breathLeft').textContent = '';
  }

  function finishBreath(cycles) {
    clearBreathTimers();
    breath.running = false;
    resetBreathUi('Terminé', cycles ? cycles + ' cycles' : '');
    $('#breathBtn').textContent = 'Recommencer';
    if (breathVoice.checked && synth) speak('Très bien. Laissez maintenant votre respiration revenir toute seule.');
    maybePauseUnlock();
  }

  function stopBreath() {
    clearBreathTimers();
    breath.running = false;
    if (breathVoice.checked) hush();
    resetBreathUi('Prêt', '');
    $('#breathBtn').textContent = 'Commencer';
    maybePauseUnlock();
  }

  $('#breathBtn').addEventListener('click', () => { breath.running ? stopBreath() : startBreath(); });

  // =====================================================================
  //  RELAXATIONS GUIDÉES (textes originaux, lus par la voix du téléphone)
  // =====================================================================
  function countdownScript() {
    const s = [
      ['Nous allons compter lentement à rebours, de trente à un.', 3],
      ["Si vous perdez le fil, ce n'est pas grave. Reprenez simplement là où vous pensez être, ou laissez tomber le compte.", 4],
      ['À chaque nombre, laissez votre corps devenir un peu plus lourd.', 5]
    ];
    for (let n = 30; n >= 1; n--) {
      s.push([String(n), 5]);
      if (n % 10 === 1 && n > 1) s.push(['Relâchez encore un peu les épaules et la mâchoire.', 5]);
    }
    s.push(["Vous pouvez maintenant laisser vos pensées s'éloigner. Bonne nuit.", 0]);
    return s;
  }

  const RELAXATIONS = [
    {
      id: 'scan', title: 'Scan du corps', sub: 'Détendre le corps, des pieds à la tête.', dur: '6 min',
      script: [
        ['Installez-vous confortablement, allongé sur le dos ou sur le côté.', 3],
        ['Laissez vos yeux se fermer doucement.', 4],
        ["Prenez une inspiration un peu plus profonde… et relâchez l'air lentement.", 6],
        ['Encore une fois. Inspirez… et laissez partir.', 8],
        ['Portez maintenant votre attention sur vos pieds.', 3],
        ['Sentez leur poids, leur contact avec le lit. Laissez-les devenir lourds et détendus.', 10],
        ['Remontez vers vos mollets et vos genoux. Rien à faire, simplement remarquer… et relâcher.', 10],
        ["Vos cuisses s'enfoncent un peu plus dans le matelas.", 10],
        ['Le bassin et le bas du dos se déposent. Laissez le lit vous porter entièrement.', 10],
        ['Votre ventre monte et descend tout seul, au rythme de la respiration.', 12],
        ["La poitrine s'ouvre et se relâche. Chaque expiration emporte un peu de tension.", 12],
        ['Vos épaules descendent, loin des oreilles.', 8],
        ["Vos bras deviennent lourds, du haut des épaules jusqu'au bout des doigts.", 10],
        ["Les mains s'ouvrent, les doigts se détendent.", 8],
        ["Votre nuque s'allonge. Votre mâchoire se desserre, la langue repose dans la bouche.", 10],
        ['Les joues, les paupières, le front deviennent lisses et tranquilles.', 10],
        ['Tout votre corps est maintenant lourd, chaud et détendu.', 12],
        ['Si une pensée arrive, laissez-la passer comme un nuage, et revenez simplement à votre respiration.', 15],
        ["Il n'y a plus rien à faire ce soir. Laissez le sommeil venir quand il veut.", 15],
        ['Bonne nuit.', 0]
      ]
    },
    {
      id: 'plage', title: 'La plage au crépuscule', sub: 'Une promenade imaginaire au bord de la mer.', dur: '5 min',
      script: [
        ['Fermez les yeux et respirez tranquillement.', 5],
        ["Imaginez que vous marchez pieds nus sur une plage, à la fin d'une journée douce.", 6],
        ['Le sable est encore tiède sous vos pieds. Il cède un peu à chaque pas.', 8],
        ['Devant vous, la mer est calme. Les vagues arrivent lentement, puis repartent.', 8],
        ['Calez votre respiration sur elles. Quand la vague monte, vous inspirez… quand elle se retire, vous expirez.', 14],
        ["Le ciel passe de l'orange au rose, puis à un bleu profond.", 8],
        ['Une brise légère, à peine fraîche, passe sur votre visage.', 8],
        ['Vous trouvez un endroit pour vous allonger. Le sable épouse la forme de votre corps.', 10],
        ['Au-dessus de vous, les premières étoiles apparaissent, une à une.', 10],
        ["Vous n'avez nulle part où aller. Rien ne vous attend avant demain.", 10],
        ['À chaque vague, vous vous enfoncez un peu plus dans le calme.', 14],
        ['Les étoiles sont de plus en plus nombreuses. Le bruit de la mer devient lointain…', 15],
        ['Laissez-vous porter.', 0]
      ]
    },
    {
      id: 'phare', title: 'Le gardien du phare', sub: 'Une histoire lente pour glisser dans le sommeil.', dur: '5 min',
      script: [
        ['Il était une fois, sur une petite île au large, un vieux phare blanc et son gardien, Elias.', 4],
        ["Chaque soir, quand le soleil touchait l'horizon, Elias montait lentement les cent vingt marches de l'escalier en colimaçon.", 5],
        ['Il les comptait toujours, sans se presser. Une marche, puis une autre. Le bois craquait doucement sous ses pas.', 6],
        ['En haut, il allumait la grande lampe. Son faisceau se mettait à tourner, lent et régulier, au-dessus de la mer.', 6],
        ["Puis Elias se préparait une tasse de tisane au miel et s'installait dans son vieux fauteuil, près de la fenêtre ronde.", 6],
        ['Dehors, la mer respirait. Les vagues montaient… et redescendaient. Montaient… et redescendaient.', 8],
        ["Parfois, au loin, la lumière d'un bateau répondait à celle du phare, comme pour dire merci.", 6],
        ['Ce soir-là, un léger crachin tombait. Les gouttes glissaient sur la vitre, dessinant des chemins qui se rejoignaient.', 7],
        ['Elias posa sur ses épaules une couverture de laine, celle que sa sœur avait tricotée, bien des hivers plus tôt.', 6],
        ["Le chat de l'île, un gros chat gris qui ne venait que les soirs de pluie, sauta sur ses genoux et se mit à ronronner.", 7],
        ['La lampe tournait toujours, inlassable. Sa lumière passait, revenait, passait encore, comme un balancier.', 8],
        ["Elias sentit ses paupières devenir lourdes. Il savait que le phare veillait, et qu'il pouvait, lui, se reposer.", 8],
        ["La pluie s'adoucit. La mer chuchotait. Le chat ronronnait plus lentement.", 10],
        ["Et dans le petit phare blanc, au milieu de la nuit tranquille, tout le monde s'endormit.", 10],
        ['Bonne nuit.', 0]
      ]
    },
    {
      id: 'journee', title: 'Déposer la journée', sub: 'Mettre de côté ce qui préoccupe, garder ce qui fait du bien.', dur: '4 min',
      script: [
        ['Prenez un moment pour vous poser. Les yeux fermés, respirez sans forcer.', 6],
        ['Repensez à votre journée, sans la juger, comme si vous regardiez un film en accéléré.', 10],
        ['Remarquez un moment agréable, même tout petit : un café, un sourire, une lumière.', 10],
        ['Restez quelques instants avec ce souvenir. Laissez-le vous réchauffer.', 12],
        ["S'il reste des choses à faire, imaginez que vous les déposez dans une boîte, pour demain.", 10],
        ["Fermez le couvercle. Elles seront là demain matin, vous n'avez pas besoin de les garder cette nuit.", 12],
        ['Pensez à une personne que vous aimez et souhaitez-lui, intérieurement, une bonne nuit.', 12],
        ["Puis souhaitez-vous la même chose. Vous avez fait de votre mieux aujourd'hui.", 12],
        ["Votre respiration ralentit. Votre corps sait comment s'endormir.", 15],
        ['Bonne nuit.', 0]
      ]
    },
    {
      id: 'decompte', title: 'Décompte lent', sub: 'Compter de trente à un, en se relâchant à chaque nombre.', dur: '5 min',
      script: countdownScript()
    }
  ];

  const relax = { running: false, id: null, i: 0, timer: null };

  function renderRelaxList() {
    const list = $('#relaxList');
    list.innerHTML = '';
    RELAXATIONS.forEach(r => {
      const b = document.createElement('button');
      b.className = 'relax-item';
      b.innerHTML = '<div class="ri-text"><div class="ri-title"></div><div class="ri-sub"></div></div><div class="ri-dur"></div>';
      $('.ri-title', b).textContent = r.title;
      $('.ri-sub', b).textContent = r.sub;
      $('.ri-dur', b).textContent = r.dur;
      b.addEventListener('click', () => startRelax(r.id));
      list.appendChild(b);
    });
  }

  function startRelax(id) {
    const r = RELAXATIONS.find(x => x.id === id);
    if (!r) return;
    if (!synth) { toast('Ce navigateur ne sait pas lire de texte à voix haute.'); return; }
    if (breath.running) stopBreath();
    stopRelax(true);
    ensureAudio();
    if (relaxBg.checked && !playing) play();
    relax.running = true; relax.id = id; relax.i = 0;
    $('#relaxNow').hidden = false;
    $('#relaxTitle').textContent = r.title;
    try { window.scrollTo(0, 0); } catch (e) { /* */ }
    // iOS : la première phrase doit partir pendant le toucher
    next();
    function next() {
      if (!relax.running || relax.id !== id) return;
      if (relax.i >= r.script.length) { endRelax(); return; }
      const [text, pause] = r.script[relax.i];
      $('#relaxLine').textContent = text;
      $('#relaxProgress').textContent = (relax.i + 1) + ' / ' + r.script.length;
      $('#relaxBar').style.width = Math.round((relax.i + 1) / r.script.length * 100) + '%';
      relax.i += 1;
      speak(text, () => {
        if (!relax.running || relax.id !== id) return;
        relax.timer = setTimeout(next, pause * 1000);
      });
    }
  }

  function endRelax() {
    relax.running = false; relax.id = null;
    setTimeout(() => { if (!relax.running) $('#relaxNow').hidden = true; }, 4000);
    maybePauseUnlock();
  }

  function stopRelax(silent) {
    clearTimeout(relax.timer);
    relax.running = false; relax.id = null;
    hush();
    if (!silent) { $('#relaxNow').hidden = true; maybePauseUnlock(); }
  }
  $('#relaxStop').addEventListener('click', () => stopRelax());
  const relaxBg = $('#relaxBg');
  relaxBg.checked = store.get('relaxBg', true);
  relaxBg.addEventListener('change', () => store.set('relaxBg', relaxBg.checked));

  // =====================================================================
  //  NUIT : coucher, réveil, journal
  // =====================================================================
  let journal = store.get('journal', []);
  if (!Array.isArray(journal)) journal = [];
  let session = store.get('session', null);
  let pendingWake = null; // { bed, wake } en attente de note
  let rating = 0;

  const sleepSounds = $('#sleepSounds'), sleepDark = $('#sleepDark');
  sleepSounds.checked = store.get('sleepSounds', true);
  sleepDark.checked = store.get('sleepDark', true);
  sleepSounds.addEventListener('change', () => store.set('sleepSounds', sleepSounds.checked));
  sleepDark.addEventListener('change', () => store.set('sleepDark', sleepDark.checked));

  function renderSession() {
    $('#sessionIdle').hidden = !!(session || pendingWake);
    $('#sessionActive').hidden = !session || !!pendingWake;
    $('#sessionRate').hidden = !pendingWake;
    if (session) $('#sessionSince').textContent = 'Couché à ' + hm(new Date(session.bed));
    if (pendingWake) {
      const min = (new Date(pendingWake.wake) - new Date(pendingWake.bed)) / 60000;
      $('#rateDuration').textContent = 'Nuit de ' + durTxt(min);
    }
  }

  $('#sleepBtn').addEventListener('click', () => {
    session = { bed: new Date().toISOString() };
    store.set('session', session);
    renderSession();
    if (sleepSounds.checked && !playing) play();
    else ensureAudio();
    if (sleepDark.checked) enterBlackout();
    toast('Bonne nuit.');
  });

  $('#wakeBtn').addEventListener('click', () => {
    if (!session) return;
    pendingWake = { bed: session.bed, wake: new Date().toISOString() };
    session = null;
    store.set('session', null);
    rating = 0;
    renderMoons();
    renderSession();
    if (playing) stop(2);
    if (alarm.ringing) stopAlarm();
  });

  $('#cancelSession').addEventListener('click', () => {
    session = null; store.set('session', null); renderSession();
  });

  function renderMoons() {
    const box = $('#rateMoons');
    box.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
      const b = document.createElement('button');
      b.textContent = String(i);
      b.setAttribute('aria-label', 'Note ' + i + ' sur 5');
      if (i <= rating) b.classList.add('on');
      b.addEventListener('click', () => { rating = i; renderMoons(); });
      box.appendChild(b);
    }
  }

  $('#rateSave').addEventListener('click', () => {
    if (!pendingWake) return;
    addEntry({ bed: pendingWake.bed, wake: pendingWake.wake, q: rating || null, note: $('#rateNote').value.trim() });
    pendingWake = null;
    $('#rateNote').value = '';
    renderSession();
    toast('Nuit ajoutée au journal.');
  });

  function addEntry(e) {
    e.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    journal.push(e);
    journal.sort((a, b) => new Date(a.bed) - new Date(b.bed));
    if (journal.length > 400) journal = journal.slice(-400);
    store.set('journal', journal);
    renderJournal();
  }

  // ---------- Journal ----------
  const DAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const entryMin = e => (new Date(e.wake) - new Date(e.bed)) / 60000;
  // minutes depuis midi, pour faire des moyennes d'heures de coucher qui passent minuit
  const bedFromNoon = e => { const d = new Date(e.bed); return ((d.getHours() + 12) % 24) * 60 + d.getMinutes(); };

  function renderJournal() {
    const recent = journal.slice(-7);
    const stats = $('#stats');
    if (!journal.length) {
      stats.innerHTML = '<div class="stat"><b>—</b><span>Durée moyenne</span></div><div class="stat"><b>—</b><span>Coucher moyen</span></div><div class="stat"><b>—</b><span>Régularité</span></div><div class="stat"><b>—</b><span>Qualité</span></div>';
    } else {
      const avg = recent.reduce((s, e) => s + entryMin(e), 0) / recent.length;
      const beds = recent.map(bedFromNoon);
      const mBed = beds.reduce((a, b) => a + b, 0) / beds.length;
      const sd = Math.sqrt(beds.reduce((s, b) => s + (b - mBed) * (b - mBed), 0) / beds.length);
      const bedMin = (Math.round(mBed) + 12 * 60) % (24 * 60);
      const qs = recent.filter(e => e.q).map(e => e.q);
      const q = qs.length ? (qs.reduce((a, b) => a + b, 0) / qs.length).toFixed(1).replace('.', ',') + ' / 5' : '—';
      stats.innerHTML =
        '<div class="stat"><b>' + durTxt(avg) + '</b><span>Durée moyenne (7 nuits)</span></div>' +
        '<div class="stat"><b>' + pad(Math.floor(bedMin / 60)) + ':' + pad(bedMin % 60) + '</b><span>Coucher moyen</span></div>' +
        '<div class="stat"><b>± ' + Math.round(sd) + ' min</b><span>Régularité du coucher</span></div>' +
        '<div class="stat"><b>' + q + '</b><span>Qualité ressentie</span></div>';
    }

    const chart = $('#chart');
    const last = journal.slice(-14);
    if (!last.length) {
      chart.innerHTML = '<div class="empty">Vos nuits apparaîtront ici.</div>';
    } else {
      chart.innerHTML = last.map(e => {
        const h = Math.min(100, entryMin(e) / 60 / 11 * 100);
        const d = new Date(e.bed);
        return '<div class="col" title="' + durTxt(entryMin(e)) + '"><div class="bar q' + (Number(e.q) || 0) + '" style="height:' + h.toFixed(1) + '%"></div><div class="lab">' + DAYS[d.getDay()].charAt(0).toUpperCase() + '</div></div>';
      }).join('');
    }

    const ul = $('#entries');
    ul.innerHTML = '';
    if (!journal.length) {
      ul.innerHTML = '<li class="muted">Aucune nuit pour l\'instant. Touchez « Je vais dormir » dans l\'onglet Nuit.</li>';
      return;
    }
    journal.slice().reverse().slice(0, 60).forEach(e => {
      const d = new Date(e.bed), w = new Date(e.wake);
      const li = document.createElement('li');
      li.innerHTML = '<div class="e-main"><div class="e-date"></div><div class="e-sub"></div></div><div class="e-dur"></div><button class="del" aria-label="Supprimer">×</button>';
      $('.e-date', li).textContent = DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
      $('.e-sub', li).textContent = hm(d) + ' → ' + hm(w) + (e.q ? ' · ' + e.q + '/5' : '') + (e.note ? ' · ' + e.note : '');
      $('.e-dur', li).textContent = durTxt(entryMin(e));
      $('.del', li).addEventListener('click', () => {
        journal = journal.filter(x => x.id !== e.id);
        store.set('journal', journal);
        renderJournal();
      });
      ul.appendChild(li);
    });
  }

  (function initManual() {
    const y = new Date(Date.now() - 86400000);
    $('#mDate').value = y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate());
    $('#manualForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const [Y, M, D] = $('#mDate').value.split('-').map(Number);
      const [bh, bm] = $('#mBed').value.split(':').map(Number);
      const [wh, wm] = $('#mWake').value.split(':').map(Number);
      if (!Y || isNaN(bh) || isNaN(wh)) return;
      // un coucher après minuit compte pour la nuit commencée la veille au soir
      const bed = new Date(Y, M - 1, D + (bh < 12 ? 1 : 0), bh, bm);
      let wake = new Date(Y, M - 1, D + (bh < 12 ? 1 : 0), wh, wm);
      if (wake <= bed) wake = new Date(wake.getTime() + 86400000);
      const q = Number($('#mQ').value) || null;
      addEntry({ bed: bed.toISOString(), wake: wake.toISOString(), q, note: '' });
      toast('Nuit ajoutée.');
    });
  })();

  // ---------- Réveil doux ----------
  const alarm = Object.assign({ on: false, time: '07:00', win: 15, snd: 'carillon' }, store.get('alarm', {}));
  alarm.ringing = false; alarm.testing = false;
  let alarmGain = null, alarmStopFns = [], alarmFiredKey = store.get('alarmFired', '');

  function saveAlarm() { store.set('alarm', { on: alarm.on, time: alarm.time, win: alarm.win, snd: alarm.snd }); }

  function nextAlarmDate() {
    const [h, m] = alarm.time.split(':').map(Number);
    const now = new Date();
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    if (t.getTime() + 30 * 60000 < now.getTime()) t.setDate(t.getDate() + 1);
    return t;
  }

  function renderAlarm() {
    $('#alarmOn').checked = alarm.on;
    $('#alarmTime').value = alarm.time;
    $('#alarmSound').value = alarm.snd;
    $$('#alarmWin .chip').forEach(c => c.classList.toggle('active', Number(c.dataset.min) === alarm.win));
    if (alarm.on) {
      const t = nextAlarmDate();
      const start = new Date(t.getTime() - alarm.win * 60000);
      $('#alarmStatus').textContent = 'Le son monte doucement à partir de ' + hm(start) + ' et atteint son plein volume à ' + hm(t) + ". Laissez l'app ouverte, l'écran allumé et le téléphone branché.";
      $('#blackoutAlarm').textContent = 'Réveil ' + alarm.time;
    } else {
      $('#alarmStatus').textContent = 'Un réveil qui commence tout bas et monte lentement.';
      $('#blackoutAlarm').textContent = '';
    }
  }

  function startAlarmSound(level, rampSeconds) {
    if (!ctx) return;
    alarmGain = ctx.createGain();
    const now = ctx.currentTime;
    alarmGain.gain.setValueAtTime(0.0001, now);
    alarmGain.gain.linearRampToValueAtTime(level, now + rampSeconds);
    alarmGain.connect(ctx.destination);
    if (alarm.snd === 'carillon') {
      alarmStopFns.push(startChimes(alarmGain));
      alarmStopFns.push(startMusic(alarmGain, { bright: true }));
    } else if (alarm.snd === 'musique') {
      alarmStopFns.push(startMusic(alarmGain, { bright: true }));
    } else {
      const src = ctx.createBufferSource();
      src.buffer = getBuffer(alarm.snd === 'oiseaux' ? 'oiseaux' : 'vagues');
      src.loop = true;
      src.connect(alarmGain);
      src.start();
      alarmStopFns.push(() => { try { src.stop(); } catch (e) { /* */ } });
    }
  }

  function stopAlarmSound() {
    if (alarmGain && ctx) {
      const g = alarmGain;
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 1.5);
      const fns = alarmStopFns;
      setTimeout(() => { fns.forEach(f => f()); }, 1600);
      setTimeout(() => { try { g.disconnect(); } catch (e) { /* */ } }, 14000);
    }
    alarmGain = null; alarmStopFns = [];
  }

  function ringAlarm(target) {
    if (!ctx) return;
    if (ctx.state !== 'running') ctx.resume();
    alarm.ringing = true;
    alarmFiredKey = target.toDateString();
    store.set('alarmFired', alarmFiredKey);
    if (playing) stop(8);
    const ramp = Math.max(10, (target.getTime() - Date.now()) / 1000);
    startAlarmSound(0.9, ramp);
    $('#alarmStop').hidden = false;
    if (blackout.hidden) enterBlackout();
  }

  function stopAlarm() {
    alarm.ringing = false;
    stopAlarmSound();
    $('#alarmStop').hidden = true;
    maybePauseUnlock();
  }

  setInterval(() => {
    if (!alarm.on || alarm.ringing) return;
    const t = nextAlarmDate();
    const now = Date.now();
    if (now >= t.getTime() - alarm.win * 60000 && now < t.getTime() + 30 * 60000 && alarmFiredKey !== t.toDateString()) ringAlarm(t);
  }, 5000);
  setInterval(() => {
    // arrêt automatique 40 minutes après l'heure prévue
    if (!alarm.ringing) return;
    const [h, m] = alarm.time.split(':').map(Number);
    const n = new Date();
    const t = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m);
    if (n - t > 40 * 60000 && n - t < 12 * 3600000) stopAlarm();
  }, 30000);

  $('#alarmOn').addEventListener('change', e => {
    alarm.on = e.target.checked;
    if (alarm.on) {
      ensureAudio();
      // réglé alors que l'heure est déjà dans sa fenêtre : il sonnera le lendemain, pas tout de suite
      const t = nextAlarmDate();
      if (Date.now() > t.getTime() - alarm.win * 60000) { alarmFiredKey = t.toDateString(); store.set('alarmFired', alarmFiredKey); }
      if (!wakeLock.checked) { wakeLock.checked = true; store.set('wake', true); requestWake(); }
    }
    saveAlarm(); renderAlarm();
  });
  $('#alarmTime').addEventListener('change', e => {
    alarm.time = e.target.value || '07:00';
    alarmFiredKey = ''; store.set('alarmFired', '');
    saveAlarm(); renderAlarm();
  });
  $('#alarmSound').addEventListener('change', e => { alarm.snd = e.target.value; saveAlarm(); });
  $$('#alarmWin .chip').forEach(c => c.addEventListener('click', () => { alarm.win = Number(c.dataset.min); saveAlarm(); renderAlarm(); }));
  $('#alarmTest').addEventListener('click', () => {
    if (!ensureAudio() || alarm.testing || alarm.ringing) return;
    alarm.testing = true;
    startAlarmSound(0.7, 2);
    setTimeout(() => { alarm.testing = false; stopAlarmSound(); maybePauseUnlock(); }, 10000);
  });
  $('#alarmStop').addEventListener('click', e => {
    e.stopPropagation();
    stopAlarm();
    exitBlackout();
    if (session) { showTab('nuit'); $('#wakeBtn').click(); }
  });

  // ---------- Calculateur de cycles ----------
  function slot(d, n) {
    return '<div class="slot"><b>' + hm(d) + '</b><span>' + n + ' cycles · ' + durTxt(n * 90) + '</span></div>';
  }
  function renderCalc() {
    const v = $('#calcWake').value || '07:00';
    const [h, m] = v.split(':').map(Number);
    const now = new Date();
    let wake = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    if (wake <= now) wake = new Date(wake.getTime() + 86400000);
    $('#calcBed').innerHTML = [6, 5, 4].map(n => slot(new Date(wake.getTime() - (n * 90 + 15) * 60000), n)).join('');
    $('#calcNow').innerHTML = [4, 5, 6].map(n => slot(new Date(now.getTime() + (n * 90 + 15) * 60000), n)).join('');
  }
  $('#calcWake').value = store.get('calcWake', '07:00');
  $('#calcWake').addEventListener('change', () => { store.set('calcWake', $('#calcWake').value); renderCalc(); });

  // ---------- Rappel du coucher (fichier calendrier) ----------
  $('#remindTime').value = store.get('remindTime', '22:30');
  $('#remindTime').addEventListener('change', () => store.set('remindTime', $('#remindTime').value));
  $('#remindBtn').addEventListener('click', () => {
    const [h, m] = ($('#remindTime').value || '22:30').split(':').map(Number);
    const n = new Date();
    const stamp = n.getUTCFullYear() + pad(n.getUTCMonth() + 1) + pad(n.getUTCDate()) + 'T' + pad(n.getUTCHours()) + pad(n.getUTCMinutes()) + pad(n.getUTCSeconds()) + 'Z';
    const start = n.getFullYear() + pad(n.getMonth() + 1) + pad(n.getDate()) + 'T' + pad(h) + pad(m) + '00';
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nuit Douce//Rappel//FR', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      'UID:nuit-douce-rappel-' + Date.now() + '@nuit-douce',
      'DTSTAMP:' + stamp,
      'DTSTART:' + start,
      'DURATION:PT15M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:Préparer le coucher',
      'DESCRIPTION:Baisser les lumières et ouvrir Nuit Douce.',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Préparer le coucher', 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', ''
    ].join('\r\n');
    download('rappel-coucher.ics', ics, 'text/calendar');
  });

  function download(name, text, type) {
    try {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      toast("Le téléchargement n'est pas possible ici.");
    }
  }

  // ---------- Rituel du soir ----------
  const DEFAULT_RITUAL = [
    'Baisser les lumières',
    'Téléphone en mode Ne pas déranger',
    'Aérer la chambre',
    "Préparer un verre d'eau",
    'Noter ce qui me trotte dans la tête',
    'Quelques minutes de respiration'
  ];
  let ritual = store.get('ritual', null);
  if (!Array.isArray(ritual)) ritual = DEFAULT_RITUAL.map(t => ({ t, done: false }));

  (function resetIfNewEvening() {
    const d = new Date(Date.now() - 14 * 3600 * 1000);
    const key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    if (store.get('ritualDay', '') !== key) {
      ritual.forEach(r => { r.done = false; });
      store.set('ritualDay', key);
      store.set('ritual', ritual);
    }
  })();

  function renderRitual() {
    const ul = $('#ritualList');
    ul.innerHTML = '';
    ritual.forEach((item, i) => {
      const li = document.createElement('li');
      if (item.done) li.className = 'done';
      li.innerHTML = '<label><input type="checkbox"><span></span></label><button class="del" aria-label="Supprimer">×</button>';
      const cb = $('input', li);
      cb.checked = item.done;
      $('span', li).textContent = item.t;
      cb.addEventListener('change', () => { item.done = cb.checked; store.set('ritual', ritual); renderRitual(); });
      $('.del', li).addEventListener('click', () => { ritual.splice(i, 1); store.set('ritual', ritual); renderRitual(); });
      ul.appendChild(li);
    });
    const done = ritual.filter(r => r.done).length;
    $('#ritualProgress').textContent = ritual.length ? done + ' / ' + ritual.length : '';
  }

  $('#ritualForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#ritualInput').value.trim();
    if (!v) return;
    ritual.push({ t: v, done: false });
    store.set('ritual', ritual);
    $('#ritualInput').value = '';
    renderRitual();
  });
  $('#ritualReset').addEventListener('click', () => {
    ritual.forEach(r => { r.done = false; });
    store.set('ritual', ritual);
    renderRitual();
  });

  const notes = $('#notes');
  notes.value = store.get('notes', '');
  notes.addEventListener('input', () => store.set('notes', notes.value));

  // =====================================================================
  //  RÉGLAGES
  // =====================================================================
  const dimmer = $('#dimmer');
  dimmer.value = store.get('dim', 70);
  const applyDim = () => document.documentElement.style.setProperty('--dim', String(Number(dimmer.value) / 100));
  dimmer.addEventListener('input', () => { applyDim(); store.set('dim', Number(dimmer.value)); });
  applyDim();

  const redMode = $('#redMode');
  redMode.checked = store.get('red', false);
  const applyRed = () => document.body.classList.toggle('red', redMode.checked);
  redMode.addEventListener('change', () => { applyRed(); store.set('red', redMode.checked); });
  applyRed();

  let wakeSentinel = null;
  const wakeLock = $('#wakeLock');
  wakeLock.checked = store.get('wake', true);
  async function requestWake() {
    if (!wakeLock.checked || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || wakeSentinel) return;
    try {
      wakeSentinel = await navigator.wakeLock.request('screen');
      wakeSentinel.addEventListener('release', () => { wakeSentinel = null; });
    } catch (e) { /* refusé : batterie faible, etc. */ }
  }
  function releaseWake() { if (wakeSentinel) { wakeSentinel.release(); wakeSentinel = null; } }
  wakeLock.addEventListener('change', () => {
    store.set('wake', wakeLock.checked);
    if (wakeLock.checked) requestWake(); else releaseWake();
  });
  if (!('wakeLock' in navigator)) {
    $('#wakeHint').textContent += " Ce navigateur ne permet pas de garder l'écran allumé : réglez le verrouillage automatique sur « Jamais » dans les Réglages de l'iPhone.";
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      requestWake();
      if (ctx && anyAudioActive() && ctx.state !== 'running') ctx.resume();
      renderCalc();
      renderAlarm();
    }
  });

  const autoDark = $('#autoDark');
  autoDark.checked = store.get('autoDark', true);
  autoDark.addEventListener('change', () => store.set('autoDark', autoDark.checked));

  // Export / import / effacement
  $('#exportBtn').addEventListener('click', () => {
    const data = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(PREFIX) === 0) data[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k));
      }
    } catch (e) { /* */ }
    const d = new Date();
    download('nuit-douce-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json', JSON.stringify({ app: 'nuit-douce', version: 2, data }, null, 2), 'application/json');
    $('#dataMsg').textContent = 'Copie créée.';
  });
  $('#importFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const obj = JSON.parse(rd.result);
        if (!obj || obj.app !== 'nuit-douce' || !obj.data || typeof obj.data !== 'object') throw new Error('format');
        Object.keys(obj.data).forEach(k => store.set(k, obj.data[k]));
        $('#dataMsg').textContent = 'Données importées. Rechargement…';
        setTimeout(() => location.reload(), 800);
      } catch (err) {
        $('#dataMsg').textContent = "Ce fichier n'est pas une sauvegarde de Nuit Douce.";
      }
    };
    rd.readAsText(f);
    e.target.value = '';
  });
  let resetArmed = 0;
  $('#resetBtn').addEventListener('click', () => {
    if (Date.now() - resetArmed > 4000) {
      resetArmed = Date.now();
      $('#dataMsg').textContent = 'Touchez encore « Tout effacer » pour confirmer : journal, mélanges et réglages seront supprimés.';
      return;
    }
    try {
      Object.keys(localStorage).filter(k => k.indexOf(PREFIX) === 0).forEach(k => localStorage.removeItem(k));
    } catch (e) { /* */ }
    location.reload();
  });

  // =====================================================================
  //  ÉCRAN NOIR
  // =====================================================================
  const blackout = $('#blackout');
  let clockTimer = null;
  let lastActivity = Date.now();
  function updateClock() { $('#blackoutClock').textContent = hm(new Date()); }
  function enterBlackout() {
    blackout.hidden = false;
    updateClock();
    clearInterval(clockTimer);
    clockTimer = setInterval(updateClock, 15000);
    requestWake();
  }
  function exitBlackout() { blackout.hidden = true; clearInterval(clockTimer); lastActivity = Date.now(); }
  $('#blackoutBtn').addEventListener('click', enterBlackout);
  let lastTap = 0;
  blackout.addEventListener('click', () => {
    const now = Date.now();
    if (now - lastTap < 450) exitBlackout();
    lastTap = now;
  });
  blackout.addEventListener('dblclick', exitBlackout);

  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
  setInterval(() => {
    if (!autoDark.checked || !blackout.hidden) return;
    if (!(playing || relax.running || session)) return;
    const a = document.activeElement;
    if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'range') return;
    if (Date.now() - lastActivity > 60000) enterBlackout();
  }, 5000);

  // =====================================================================
  //  ONGLETS ET DÉMARRAGE
  // =====================================================================
  const TABS = ['sons', 'respirer', 'relaxer', 'nuit', 'journal', 'reglages'];
  function showTab(name) {
    if (TABS.indexOf(name) < 0) name = 'sons';
    $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    store.set('tab', name);
    if (name === 'nuit') { renderCalc(); renderAlarm(); }
    try { window.scrollTo(0, 0); } catch (e) { /* */ }
  }
  $$('.tab-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#settingsBtn').addEventListener('click', () => showTab('reglages'));
  // la demande « écran allumé » doit suivre un toucher
  document.addEventListener('click', () => { requestWake(); }, { passive: true });

  renderMixer();
  renderPresets();
  renderTimerChips();
  renderBreathChoices();
  renderRelaxList();
  renderSession();
  renderMoons();
  renderAlarm();
  renderCalc();
  renderRitual();
  renderJournal();
  showTab(session ? 'nuit' : store.get('tab', 'sons'));

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* hors ligne indisponible ici */ });
    });
  }
})();
