/* Nuit Douce — sons apaisants, respiration guidée, minuteur et rituel du soir.
   Tout fonctionne dans le navigateur, sans serveur ni compte. */
(function () {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

  // ---------- Stockage local ----------
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('nuitdouce.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('nuitdouce.' + key, JSON.stringify(value)); } catch (e) { /* stockage plein ou bloqué */ }
    }
  };

  // ---------- Moteur audio ----------
  const SOUNDS = [
    { id: 'pluie', name: 'Pluie', sub: 'Averse douce', vol: 60 },
    { id: 'vagues', name: 'Vagues', sub: 'Ressac lent', vol: 60 },
    { id: 'brun', name: 'Bruit brun', sub: 'Grave, enveloppant', vol: 50 },
    { id: 'rose', name: 'Bruit rose', sub: 'Équilibré', vol: 40 },
    { id: 'blanc', name: 'Bruit blanc', sub: 'Masque les bruits', vol: 30 },
    { id: 'vent', name: 'Vent', sub: 'Souffle léger', vol: 50 }
  ];

  let ctx = null;
  let volNode = null;   // volume général
  let fadeNode = null;  // arrêt progressif
  let unlockAudioEl = null;
  const buffers = {};
  const channels = {};  // id -> { gain, source, on, vol }
  let playing = false;

  const savedMix = store.get('mix', {});
  SOUNDS.forEach(s => {
    const m = savedMix[s.id] || {};
    channels[s.id] = { on: !!m.on, vol: typeof m.vol === 'number' ? m.vol : s.vol, gain: null, source: null };
  });
  if (!SOUNDS.some(s => channels[s.id].on)) channels.pluie.on = true;

  function saveMix() {
    const m = {};
    SOUNDS.forEach(s => { m[s.id] = { on: channels[s.id].on, vol: channels[s.id].vol }; });
    store.set('mix', m);
  }

  // Un petit fichier WAV silencieux joué en boucle par un élément <audio> :
  // sur iPhone, cela fait passer le son en mode « lecture » (il ignore alors le bouton silencieux).
  function silentWavUrl() {
    const sr = 8000, n = sr; // 1 seconde
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }

  // Doit être appelé pendant un toucher de l'utilisateur (règle de Safari iOS).
  function ensureAudio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { alert("Votre navigateur ne permet pas de jouer les sons."); return false; }
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* non pris en charge */ }
      ctx = new AC();
      volNode = ctx.createGain();
      fadeNode = ctx.createGain();
      volNode.gain.value = masterLevel();
      volNode.connect(fadeNode);
      fadeNode.connect(ctx.destination);
      // Petit son vide pour déverrouiller l'audio sur les anciens iOS.
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    }
    if (!unlockAudioEl) {
      unlockAudioEl = document.createElement('audio');
      unlockAudioEl.src = silentWavUrl();
      unlockAudioEl.loop = true;
      unlockAudioEl.setAttribute('playsinline', '');
      unlockAudioEl.setAttribute('x-webkit-playsinline', '');
    }
    const p = unlockAudioEl.play();
    if (p && p.catch) p.catch(() => {});
    if (ctx.state !== 'running') ctx.resume();
    return true;
  }

  // Générateur pseudo-aléatoire rapide et reproductible.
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

  // Fond enchaîné : on génère un peu plus long et on fond la fin dans le début pour une boucle sans clic.
  function loopable(seconds, fill) {
    const sr = ctx.sampleRate;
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

  const generators = {
    blanc(d) {
      const r = rng(1);
      for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    },
    rose(d) {
      const r = rng(2);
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
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
        d[i] = last;
      }
      // retire la dérive lente
      let m = 0; const k = 0.0005;
      for (let i = 0; i < d.length; i++) { m += k * (d[i] - m); d[i] -= m; }
    },
    pluie(d, sr) {
      const r = rng(4);
      // fond : bruit rose filtré
      generators.rose(d);
      let lp = 0, hp = 0, prev = 0;
      const aLp = 1 - Math.exp(-2 * Math.PI * 5000 / sr);
      const aHp = Math.exp(-2 * Math.PI * 350 / sr);
      for (let i = 0; i < d.length; i++) {
        lp += aLp * (d[i] - lp);
        hp = aHp * (hp + lp - prev); prev = lp;
        d[i] = hp * 0.5;
      }
      // gouttes : petites rafales de bruit qui s'éteignent vite
      const drops = Math.floor(d.length / sr * 55);
      for (let k = 0; k < drops; k++) {
        const start = Math.floor(r() * d.length);
        const len = Math.floor(sr * (0.002 + r() * 0.010));
        const amp = 0.08 + Math.pow(r(), 3) * 0.6;
        let p = 0;
        for (let j = 0; j < len && start + j < d.length; j++) {
          const env = Math.exp(-6 * j / len);
          const w = r() * 2 - 1;
          const s = w - p; p = w; // dérivée simple = son plus clair
          d[start + j] += s * amp * env * 0.5;
        }
      }
      // grondement lointain très léger
      let br = 0;
      for (let i = 0; i < d.length; i++) {
        br = (br + 0.02 * (r() * 2 - 1)) / 1.02;
        d[i] += br * 1.2;
      }
    },
    vagues(d, sr) {
      const r = rng(5);
      const period = 8 * sr; // une vague toutes les 8 s
      let last = 0, y = 0, a = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
        const w = r() * 2 - 1;
        const ph = (i % period) / period;
        // montée lente puis retombée plus rapide
        const env = ph < 0.6 ? Math.pow(Math.sin(ph / 0.6 * Math.PI / 2), 2) : Math.pow(Math.cos((ph - 0.6) / 0.4 * Math.PI / 2), 1.5);
        if ((i & 31) === 0) a = 1 - Math.exp(-2 * Math.PI * (250 + 1600 * env) / sr);
        y += a * ((last * 6 + w * 0.25) - y);
        d[i] = y * (0.12 + 0.88 * env);
      }
    },
    vent(d, sr) {
      generators.rose(d);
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
    }
  };

  const LOOP_SECONDS = { blanc: 6, rose: 8, brun: 10, pluie: 12, vagues: 16, vent: 22 };

  function getBuffer(id) {
    if (buffers[id]) return buffers[id];
    let data;
    if (id === 'vagues') {
      // la vague est déjà périodique : pas de fondu nécessaire
      data = new Float32Array(Math.floor(LOOP_SECONDS.vagues * ctx.sampleRate));
      generators.vagues(data, ctx.sampleRate);
      const x = Math.floor(0.2 * ctx.sampleRate);
      for (let i = 0; i < x; i++) { data[i] *= i / x; data[data.length - 1 - i] *= i / x; }
    } else {
      data = loopable(LOOP_SECONDS[id], (d, sr) => generators[id](d, sr));
    }
    normalize(data, 0.8);
    const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.getChannelData(0).set(data);
    buffers[id] = b;
    return b;
  }

  function chanLevel(v) { return Math.pow(v / 100, 2); }
  function masterLevel() { return Math.pow(Number($('#masterVol').value) / 100, 1.5); }

  function startChannel(id) {
    const ch = channels[id];
    if (ch.source) return;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(volNode);
    const src = ctx.createBufferSource();
    src.buffer = getBuffer(id);
    src.loop = true;
    src.connect(g);
    // départ décalé au hasard pour éviter que deux boucles se répètent ensemble
    src.start(0, Math.random() * src.buffer.duration);
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(chanLevel(ch.vol), now + 1.5);
    ch.gain = g; ch.source = src;
  }

  function stopChannel(id, fade = 0.8) {
    const ch = channels[id];
    if (!ch.source) return;
    const g = ch.gain, src = ch.source;
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(0, now + fade);
    try { src.stop(now + fade + 0.05); } catch (e) { /* déjà arrêté */ }
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* */ } }, (fade + 0.2) * 1000);
    ch.gain = null; ch.source = null;
  }

  function play() {
    if (!ensureAudio()) return;
    const any = SOUNDS.some(s => channels[s.id].on);
    if (!any) { channels.pluie.on = true; renderMixer(); }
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
    if (unlockAudioEl && !breath.running) unlockAudioEl.pause();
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
    const fade = Math.min(10 * 60, total / 3); // fondu sur les 10 dernières minutes au plus
    const now = ctx.currentTime;
    fadeNode.gain.setValueAtTime(1, now);
    fadeNode.gain.setValueAtTime(1, now + total - fade);
    fadeNode.gain.linearRampToValueAtTime(0.0001, now + total);
    timerEnd = Date.now() + total * 1000;
    timerStop = setTimeout(() => stop(0.1), total * 1000 + 200);
    const tick = () => {
      const left = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
      const m = Math.floor(left / 60), s = left % 60;
      $('#timerLeft').textContent = 'Arrêt dans ' + m + ':' + String(s).padStart(2, '0');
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

  // ---------- Respiration guidée ----------
  const PATTERNS = {
    coherence: {
      desc: '6 respirations par minute : 5 secondes pour inspirer, 5 pour expirer.',
      phases: [['Inspirez', 5, 'in'], ['Expirez', 5, 'out']]
    },
    '478': {
      desc: 'Inspirez par le nez 4 s, retenez 7 s, expirez lentement par la bouche 8 s.',
      phases: [['Inspirez', 4, 'in'], ['Retenez', 7, 'hold'], ['Expirez', 8, 'out']]
    },
    carre: {
      desc: 'Quatre temps égaux : inspirer, retenir, expirer, retenir.',
      phases: [['Inspirez', 4, 'in'], ['Retenez', 4, 'hold'], ['Expirez', 4, 'out'], ['Retenez', 4, 'holdOut']]
    }
  };

  const breath = { pattern: store.get('pattern', 'coherence'), minutes: store.get('breathMin', 5), running: false, timers: [], end: 0, tick: null };
  if (!PATTERNS[breath.pattern]) breath.pattern = 'coherence';

  function renderBreathChoices() {
    $$('#breathPatterns .chip').forEach(c => c.classList.toggle('active', c.dataset.p === breath.pattern));
    $$('#breathDur .chip').forEach(c => c.classList.toggle('active', Number(c.dataset.min) === breath.minutes));
    $('#patternDesc').textContent = PATTERNS[breath.pattern].desc;
  }
  $$('#breathPatterns .chip').forEach(c => c.addEventListener('click', () => {
    breath.pattern = c.dataset.p; store.set('pattern', breath.pattern);
    if (breath.running) stopBreath();
    renderBreathChoices();
  }));
  $$('#breathDur .chip').forEach(c => c.addEventListener('click', () => {
    breath.minutes = Number(c.dataset.min); store.set('breathMin', breath.minutes);
    renderBreathChoices();
  }));
  const breathSound = $('#breathSound');
  breathSound.checked = store.get('breathSound', true);
  breathSound.addEventListener('change', () => store.set('breathSound', breathSound.checked));

  function chime(kind) {
    if (!breathSound.checked || !ctx) return;
    const freq = kind === 'in' ? 396 : kind === 'out' ? 264 : 330;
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
    if (breathSound.checked) ensureAudio();
    breath.running = true;
    $('#breathBtn').textContent = 'Arrêter';
    $('#breathBtn').setAttribute('aria-pressed', 'true');
    const phases = PATTERNS[breath.pattern].phases;
    breath.end = breath.minutes ? Date.now() + breath.minutes * 60000 : 0;
    let idx = 0, cycles = 0;

    const runPhase = () => {
      if (!breath.running) return;
      if (idx === 0 && breath.end && Date.now() >= breath.end) { finishBreath(cycles); return; }
      const [label, secs, kind] = phases[idx];
      $('#breathPhase').textContent = label;
      if (kind === 'in') setCircle(1, secs);
      else if (kind === 'out') setCircle(0.4, secs);
      chime(kind);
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

    // petite préparation de 3 secondes
    $('#breathPhase').textContent = 'Installez-vous';
    setCircle(0.4, 0.6);
    let prep = 3;
    $('#breathCount').textContent = prep;
    const p = setInterval(() => {
      prep -= 1;
      if (prep > 0) { $('#breathCount').textContent = prep; return; }
      clearInterval(p);
      if (breath.end) breath.end = Date.now() + breath.minutes * 60000;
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
    $('#breathLeft').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }

  function clearBreathTimers() {
    breath.timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    breath.timers = [];
    clearInterval(breath.tick);
  }

  function finishBreath(cycles) {
    clearBreathTimers();
    breath.running = false;
    setCircle(0.4, 1.5);
    $('#breathPhase').textContent = 'Terminé';
    $('#breathCount').textContent = cycles ? cycles + ' cycles' : '';
    $('#breathBtn').textContent = 'Recommencer';
    $('#breathBtn').setAttribute('aria-pressed', 'false');
    $('#breathLeft').textContent = '';
  }

  function stopBreath() {
    clearBreathTimers();
    breath.running = false;
    setCircle(0.4, 0.8);
    $('#breathPhase').textContent = 'Prêt';
    $('#breathCount').textContent = '';
    $('#breathBtn').textContent = 'Commencer';
    $('#breathBtn').setAttribute('aria-pressed', 'false');
    $('#breathLeft').textContent = '';
  }

  $('#breathBtn').addEventListener('click', () => { breath.running ? stopBreath() : startBreath(); });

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

  // On décoche tout automatiquement chaque nouvelle soirée (bascule à 14 h).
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

  // ---------- Réglages ----------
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

  // Garder l'écran allumé
  let wakeSentinel = null;
  const wakeLock = $('#wakeLock');
  wakeLock.checked = store.get('wake', true);
  async function requestWake() {
    if (!wakeLock.checked || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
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
    $('#wakeHint').textContent += " (Votre navigateur ne permet pas de garder l'écran allumé : réglez le verrouillage automatique dans les Réglages de l'iPhone.)";
  }
  // la demande doit suivre un toucher : on la refait au premier toucher et au retour sur l'app
  document.addEventListener('click', () => { if (!wakeSentinel) requestWake(); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      requestWake();
      if (ctx && playing && ctx.state !== 'running') ctx.resume();
    }
  });

  // ---------- Écran noir ----------
  const blackout = $('#blackout');
  let clockTimer = null;
  function updateClock() {
    const d = new Date();
    $('#blackoutClock').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  $('#blackoutBtn').addEventListener('click', () => {
    blackout.hidden = false;
    updateClock();
    clockTimer = setInterval(updateClock, 15000);
  });
  let lastTap = 0;
  function exitBlackout() { blackout.hidden = true; clearInterval(clockTimer); }
  blackout.addEventListener('click', () => {
    const now = Date.now();
    if (now - lastTap < 450) exitBlackout();
    lastTap = now;
  });
  blackout.addEventListener('dblclick', exitBlackout);

  // ---------- Onglets ----------
  function showTab(name) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    store.set('tab', name);
    window.scrollTo(0, 0);
  }
  $$('.tab-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- Démarrage ----------
  renderMixer();
  renderTimerChips();
  renderBreathChoices();
  renderRitual();
  showTab(store.get('tab', 'sons'));

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* hors ligne indisponible ici */ });
    });
  }
})();
