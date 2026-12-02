'use strict';
/* Deutsch — app d'apprentissage de l'allemand.
   Principes appliqués (voir METHODE.md) :
   - pratique de récupération (on teste plutôt qu'on relit), reconnaissance → rappel actif
   - répétition espacée avec l'algorithme FSRS (paramètres par défaut, rétention cible 90 %)
   - récupérations répétées et espacées dans la leçon, erreurs reposées en fin de leçon
   - entrelacement : anciens mots mêlés aux nouvelles leçons
   - input (dialogues), output (construire, écrire, parler), fluidité (sprint chronométré)
   - écoute avec plusieurs voix (entraînement phonétique à haute variabilité), paires minimales
*/

const app = document.getElementById('app');
const KEY = 'deutsch-v1';
const APP_VERSION = '1.4.2';

/* ---------- utilitaires ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sample = (a, n) => shuffle(a).slice(0, n);
const pick = a => a[Math.floor(Math.random() * a.length)];
const chunk = (a, n) => { const r = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); return r; };
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const today = () => ymd(new Date());
function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); }
function daysBetween(a, b) { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); }
const wkey = w => (w.art ? w.art + ' ' : '') + w.de;
// sens « nus » d'une traduction : « l'heure / la montre (CH) » → ['l'heure', 'la montre']
const frParts = w => String(w.fr).toLowerCase().replace(/\([^)]*\)/g, '').split(/\s*[\/=]\s*/).map(x => x.replace(/[!?.]/g, '').trim()).filter(Boolean);
const sameMeaning = (a, b) => { const pa = frParts(a); return frParts(b).some(x => pa.includes(x)); };

function norm(s) {
  return String(s).toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/[’']/g, '').replace(/[.,!?;:«»"„“()–—…]/g, ' ').replace(/\s+/g, ' ').trim();
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({length: n + 1}, (_, i) => i);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
const tokensOf = s => String(s).replace(/[.,!?;:«»"„“…]/g, ' ').split(/\s+/).filter(Boolean);

/* ---------- état ---------- */
const DEFAULTS = {
  xp: 0, xpDay: {}, streak: {n: 0, last: null}, done: {}, cards: {},
  settings: {goal: 30, rate: 0.95, voice: '', vary: true, sounds: true, speak: true, engine: 'neural', gender: 'mix'},
  sprintBest: 0, speakPause: 0, started: null,
  stats: {days: {}, gram: {}, bestStreak: 0}
};
let S = load();
function load() {
  try { const raw = JSON.parse(localStorage.getItem(KEY)); if (raw) return {...DEFAULTS, ...raw, settings: {...DEFAULTS.settings, ...(raw.settings || {})}, streak: {...DEFAULTS.streak, ...(raw.streak || {})}, stats: {days: {}, gram: {}, bestStreak: 0, ...(raw.stats || {})}}; } catch (e) {}
  return JSON.parse(JSON.stringify(DEFAULTS));
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

function streakNow() { const l = S.streak.last; if (!l) return 0; const d = daysBetween(l, today()); return d <= 1 ? S.streak.n : 0; }
function addXP(n) {
  const t = today();
  S.xp += n; S.xpDay[t] = (S.xpDay[t] || 0) + n;
  if (S.streak.last !== t) { S.streak.n = (S.streak.last && daysBetween(S.streak.last, t) === 1) ? S.streak.n + 1 : 1; S.streak.last = t; }
  if (!S.started) S.started = t;
  S.stats.bestStreak = Math.max(S.stats.bestStreak || 0, S.streak.n);
  save();
}
const xpToday = () => S.xpDay[today()] || 0;

/* ---------- statistiques d'apprentissage ---------- */
const SKILLS = {e: 'Écoute', c: 'Compréhension', w: 'Écriture', g: 'Grammaire', o: 'Oral'};
const SKILL_OF = {listen: 'e', pair: 'e', build_listen: 'e', mc_de_fr: 'c', mcq: 'c', build_fr: 'c', match: 'c', mc_fr_de: 'w', type: 'w', build_de: 'w', gap: 'g', article: 'g', speak: 'o'};
function dayStats(d = today()) {
  const D = S.stats.days;
  return D[d] = D[d] || {sec: 0, n: 0, ok: 0, sk: {}, rv: [0, 0]};
}
function trackTime() {
  if (!sess) return;
  const now = Date.now(), dt = Math.min(90, (now - (sess.lastT || sess.start)) / 1000);
  sess.lastT = now; dayStats().sec += Math.max(0, dt);
}
function track(ex, ok) {
  const d = dayStats(); d.n++; if (ok) d.ok++;
  const k = SKILL_OF[ex.t];
  if (k) { d.sk[k] = d.sk[k] || [0, 0]; d.sk[k][1]++; if (ok) d.sk[k][0]++; }
  if (ex.t === 'gap' && ex.lid && !ex.requeued) { const g = S.stats.gram[ex.lid] = S.stats.gram[ex.lid] || [0, 0]; g[1]++; if (ok) g[0]++; }
}
// cumuls sur les n derniers jours
function sumDays(n) {
  const out = {sec: 0, n: 0, ok: 0, sk: {}, rv: [0, 0], days: 0};
  for (let i = 0; i < n; i++) {
    const d = S.stats.days[addDays(today(), -i)]; if (!d) continue;
    out.days++; out.sec += d.sec; out.n += d.n; out.ok += d.ok; out.rv[0] += d.rv[0]; out.rv[1] += d.rv[1];
    for (const [k, v] of Object.entries(d.sk)) { out.sk[k] = out.sk[k] || [0, 0]; out.sk[k][0] += v[0]; out.sk[k][1] += v[1]; }
  }
  return out;
}

/* ---------- FSRS (v4.5, paramètres par défaut) ---------- */
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5, FACTOR = 19 / 81, RETENTION = 0.9;
const clampD = d => Math.min(10, Math.max(1, d));
const initD = g => clampD(W[4] - (g - 3) * W[5]);
const retr = (t, s) => Math.pow(1 + FACTOR * t / s, DECAY);
const ivl = s => Math.min(365, Math.max(1, Math.round(s / FACTOR * (Math.pow(RETENTION, 1 / DECAY) - 1))));
function nextD(d, g) { const d1 = d - W[6] * (g - 3); return clampD(W[7] * initD(4) + (1 - W[7]) * d1); }
function sRecall(d, s, r, g) { return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1) + 1); }
function sForget(d, s, r) { return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r))); }
// g : 1 = raté, 2 = difficile, 3 = bien
function grade(key, g) {
  const t = today(); let c = S.cards[key];
  if (!c) c = S.cards[key] = {s: W[g - 1], d: initD(g), reps: 1, lapses: g === 1 ? 1 : 0, last: t};
  else {
    if (c.last === t) { if (g === 1) { c.lapses++; c.due = addDays(t, 1); } save(); return; }
    const r = retr(daysBetween(c.last, t), c.s);
    const s2 = g === 1 ? sForget(c.d, c.s, r) : sRecall(c.d, c.s, r, g);
    c.d = nextD(c.d, g); c.s = s2; c.reps++; if (g === 1) c.lapses++; c.last = t;
  }
  c.due = addDays(t, g === 1 ? 1 : ivl(c.s));
  save();
}
function cardR(c) { return retr(Math.max(0, daysBetween(c.last, today())), c.s); }
const dueKeys = () => Object.keys(S.cards).filter(k => WORDS[k] && S.cards[k].due <= today()).sort((a, b) => cardR(S.cards[a]) - cardR(S.cards[b]));

/* ---------- contenu ---------- */
let COURSE = {units: []}, LESSONS = [], WORDS = {}, SENTS = [];
async function loadCourse() {
  const getJSON = u => fetch(u, {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
  const idx = await getJSON('content/index.json');
  const units = await Promise.all(idx.units.map(u => getJSON('content/units/' + u.file).catch(() => null)));
  COURSE.units = units.filter(Boolean);
  LESSONS = []; WORDS = {}; SENTS = [];
  COURSE.units.forEach((u, ui) => {
    u.lessons.forEach(l => {
      l.unit = ui; l.kind = 'lesson'; LESSONS.push(l);
      (l.words || []).forEach(w => { const k = wkey(w); if (!WORDS[k]) WORDS[k] = {...w, key: k, lid: l.id}; });
      (l.sentences || []).forEach(s => SENTS.push({...s, lid: l.id}));
    });
    if (u.story) { const st = {...u.story, id: u.id + '-story', unit: ui, kind: 'story', title: u.story.title || 'Dialogue'}; u.lessons.push(st); LESSONS.push(st); }
  });
}
const isDone = l => !!S.done[l.id];
function lessonUnlocked(l) { const i = LESSONS.indexOf(l); return i === 0 || isDone(l) || isDone(LESSONS[i - 1]) || LESSONS.slice(0, i).every(isDone) || LESSONS.slice(i + 1).some(isDone); }
const nextLesson = () => LESSONS.find(l => !isDone(l));
const learnedWords = () => Object.keys(S.cards).filter(k => WORDS[k]);

/* ---------- audio ---------- */
let deVoices = [];
// qualité d'une voix : Premium > Améliorée > voix réseau (Google, Microsoft Online) > voix connues > compactes
function voiceRank(v) {
  const n = (v.name + ' ' + (v.voiceURI || '')).toLowerCase();
  if (/premium/.test(n)) return 5;
  if (/enhanced|verbessert|erweitert|améliorée|natural|neural/.test(n)) return 4;
  if (/google|online|microsoft/.test(n)) return 3;
  if (/anna|helena|petra|markus|yannick|martin|katja|conrad/.test(n)) return 2;
  if (/compact/.test(n)) return 0;
  return 1;
}
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  const all = speechSynthesis.getVoices();
  deVoices = all.filter(v => /^de([-_]|$)/i.test(v.lang));
  // on écarte les voix "fun" de macOS/iOS
  const bad = /(Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Zarvox|Albert|Fred|Junior|Ralph|Kathy|Grandma|Grandpa|Rocko|Shelley|Flo|Eddy|Reed|Sandy)/i;
  const clean = deVoices.filter(v => !bad.test(v.name));
  if (clean.length) deVoices = clean;
  deVoices.sort((a, b) => voiceRank(b) - voiceRank(a) || (/de[-_]DE/i.test(b.lang) - /de[-_]DE/i.test(a.lang)));
}
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function mainVoice() { return deVoices.find(v => v.name === S.settings.voice) || deVoices[0] || null; }
// pour varier les voix, on ne garde que les meilleures (pas de voix compacte robotique si mieux existe)
function goodVoices() { if (!deVoices.length) return []; const top = voiceRank(deVoices[0]); return deVoices.filter(v => voiceRank(v) >= Math.max(1, top - 1)); }

// fichiers audio pré-enregistrés (voix neuronales) : content/audio/index.json = { "texte": "fichier.mp3" }
let AUDIO = {}, audioEl = null;
fetch('content/audio/index.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : {}).then(j => { AUDIO = j || {}; }).catch(() => {});
// voix : m = Thorsten (homme), f = Kerstin (femme)
function pickFile(f, vary) {
  const files = Array.isArray(f) ? f : [f];
  const m = files.find(x => x.startsWith('m_')) || files[0], w = files.find(x => x.startsWith('f_')) || files[0];
  const g = S.settings.gender;
  if (g === 'm') return m; if (g === 'f') return w;
  return Math.random() < 0.5 ? m : w;
}
const isFemale = who => /^(Frau|Lea|Anna|Nina|Julia|Vermieterin|Verkäuferin|Kundin|Personalchefin|Chefin|Kollegin|Passantin|Ärztin|Mutter)/i.test(who || '') || /in$/.test(who || '');
function playFile(text, opts) {
  const f = AUDIO[text] || AUDIO[text.replace(/[.!?]+$/, '')];
  if (!f || S.settings.engine === 'device') return false;
  try {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    audioEl = audioEl || new Audio();
    audioEl.pause();
    audioEl.src = 'content/audio/' + pickFile(f, opts.vary);
    audioEl.playbackRate = opts.slow ? 0.7 : Math.min(1.1, Math.max(0.8, S.settings.rate + 0.05));
    if ('preservesPitch' in audioEl) audioEl.preservesPitch = true;
    const p = audioEl.play(); if (p && p.catch) p.catch(() => sayTTS(text, opts));
    return true;
  } catch (e) { return false; }
}
function say(text, opts = {}) {
  if (!text) return;
  if (playFile(text, opts)) return;
  sayTTS(text, opts);
}
// dialogue : chaque personnage garde sa voix (fichiers audio si disponibles, sinon voix de l'appareil)
function playDialogue(lines) {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (audioEl) audioEl.pause();
  const who = [...new Set(lines.map(l => l.who))];
  const gv = goodVoices(); const vs = gv.length > 1 ? gv.slice(0, 2) : [mainVoice()];
  let i = 0;
  const nextLine = () => {
    if (i >= lines.length || view !== 'session') return;
    const ln = lines[i++], k = who.indexOf(ln.who);
    const f = AUDIO[ln.de];
    if (f && S.settings.engine !== 'device') {
      const files = Array.isArray(f) ? f : [f];
      audioEl = audioEl || new Audio();
      audioEl.src = 'content/audio/' + ((isFemale(ln.who) ? files.find(x => x.startsWith('f_')) : files.find(x => x.startsWith('m_'))) || files[0]);
      audioEl.playbackRate = Math.min(1.1, Math.max(0.8, S.settings.rate + 0.05));
      audioEl.onended = () => { audioEl.onended = null; setTimeout(nextLine, 350); };
      audioEl.play().catch(() => {});
    } else if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(ln.de); u.lang = 'de-DE';
      const v = vs[k % vs.length]; if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = S.settings.rate; u.onend = () => setTimeout(nextLine, 350);
      speechSynthesis.speak(u);
    }
  };
  nextLine();
}
function sayTTS(text, opts = {}) {
  if (!('speechSynthesis' in window)) return;
  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (busy) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  const gv = goodVoices();
  const v = (opts.vary && S.settings.vary && gv.length > 1) ? pick(gv) : mainVoice();
  if (v) { u.voice = v; u.lang = v.lang; }
  u.rate = opts.slow ? 0.62 : S.settings.rate;
  // Safari perd parfois une phrase lancée juste après cancel() : on laisse un court délai seulement dans ce cas
  if (busy) setTimeout(() => speechSynthesis.speak(u), 60); else speechSynthesis.speak(u);
}
let actx = null;
function beep(ok) {
  if (!S.settings.sounds) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [660, 880] : [220, 180];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      const t0 = actx.currentTime + i * 0.09;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.start(t0); o.stop(t0 + 0.18);
    });
  } catch (e) {}
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canSpeak = () => !!SR && S.settings.speak && Date.now() > (S.speakPause || 0);

/* ---------- icônes (SVG minimal) ---------- */
const I = {
  sound: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  slow: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  path: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="12" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M8 7l8 4M16 13l-8 4"/></svg>',
  cards: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="4" y="6" width="13" height="14" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
  flame: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M12 2c1 3.5-1.5 5-1.5 7.5 0 1.4 1 2.5 2.3 2.5 1.6 0 2.4-1.3 2.2-3.2C17.6 10.6 19 13 19 15.5 19 19.1 15.9 22 12 22s-7-2.9-7-6.5C5 10.5 10 7.5 12 2z"/></svg>'
};

/* ---------- navigation ---------- */
let view = 'home', sess = null, cur = null, sheet = null, toastT = null;
function go(v) { view = v; sheet = null; render(); window.scrollTo(0, 0); }
function toast(msg) { clearTimeout(toastT); let t = document.querySelector('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); } t.textContent = msg; toastT = setTimeout(() => t.remove(), 2200); }

function render() {
  if (view === 'session') return renderSession();
  if (view === 'end') return; // écran de fin déjà rendu
  const due = dueKeys().length;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">Deutsch</div>
      <div class="stat ${streakNow() ? 'on' : ''}" title="Série">${I.flame}<span>${streakNow()}</span></div>
      <div class="stat" title="XP du jour"><span>${xpToday()}</span><small>/${S.settings.goal} xp</small></div>
    </header>
    <main class="main">${view === 'home' ? homeHTML() : view === 'review' ? reviewHTML(due) : profileHTML()}</main>
    <nav class="tabbar"><div class="in">
      <button data-go="home" class="${view === 'home' ? 'on' : ''}">${I.path}<span>Parcours</span></button>
      <button data-go="review" class="${view === 'review' ? 'on' : ''}">${I.cards}<span>Révision${due ? ` <em class="dot">${due}</em>` : ''}</span></button>
      <button data-go="profile" class="${view === 'profile' ? 'on' : ''}">${I.user}<span>Progrès</span></button>
    </div></nav>
    ${sheet ? `<div class="overlay"><div class="sheet">${sheet}</div></div>` : ''}`;
}

function goalHTML() {
  const x = xpToday(), g = S.settings.goal, p = Math.min(100, Math.round(x / g * 100));
  return `<section class="goal">
    <div class="goal-top"><span>Objectif du jour</span><span class="muted">${x} / ${g} xp</span></div>
    <div class="bar"><i style="width:${p}%"></i></div>
    ${p >= 100 ? '<div class="goal-ok">Objectif atteint. Bis morgen !</div>' : ''}
  </section>`;
}

function homeHTML() {
  if (!LESSONS.length) return '<p class="muted center">Chargement du cours impossible. Vérifie ta connexion puis recharge.</p>';
  const due = dueKeys().length, nl = nextLesson();
  let h = goalHTML();
  const sv = savedSess(); if (sv) h += resumeLabel(sv);
  if (due) h += `<button class="cta-review" data-act="startReview"><div><b>Révision du jour</b><span>${due} mot${due > 1 ? 's' : ''} à revoir avant de les oublier</span></div><span class="arrow">→</span></button>`;
  if (nl) h += `<button class="btn primary next" data-act="open" data-id="${nl.id}">${isDone(LESSONS[0]) ? 'Continuer' : 'Commencer'} · ${esc(nl.title)}</button>`;
  COURSE.units.forEach((u, ui) => {
    const done = u.lessons.filter(isDone).length;
    h += `<section class="unit">
      <div class="unit-head">
        <div><small>${esc(u.level || 'A1')} · Unité ${ui + 1}</small><h2>${esc(u.title)}</h2>${u.desc ? `<p>${esc(u.desc)}</p>` : ''}</div>
        <button class="ghost-sm" data-act="guide" data-u="${ui}">Guide</button>
      </div>
      <div class="ubar"><i style="width:${Math.round(done / u.lessons.length * 100)}%"></i></div>
      <ol class="lessons">`;
    u.lessons.forEach(l => {
      const d = isDone(l), un = lessonUnlocked(l), isCur = nl && nl.id === l.id;
      const sub = l.kind === 'story' ? 'Dialogue · compréhension' : `${(l.words || []).length} mots${l.pairs ? ' · sons' : ''}`;
      h += `<li><button class="lesson ${d ? 'done' : ''} ${isCur ? 'cur' : ''} ${un ? '' : 'locked'}" data-act="open" data-id="${l.id}">
        <span class="mark">${d ? I.check : un ? '' : I.lock}</span>
        <span class="lt"><b>${esc(l.title)}</b><small>${sub}${d && S.done[l.id].n > 1 ? ` · fait ${S.done[l.id].n}×` : ''}</small></span>
      </button></li>`;
    });
    h += '</ol></section>';
  });
  if (!nl) h += '<p class="muted center pad">Tu as terminé toutes les leçons disponibles. Continue tes révisions pour ancrer ce que tu as appris.</p>';
  else h += '<p class="muted center pad small">Parcours complet A1 → B2.</p>';
  return h;
}

function reviewHTML(due) {
  const learned = learnedWords();
  let h = `<section class="block">
    <h2 class="h">Révision espacée</h2>
    <p class="muted">Chaque mot revient juste avant que tu l'oublies (algorithme FSRS). Plus tu le retrouves facilement, plus il revient tard.</p>
    ${due ? `<button class="btn primary" data-act="startReview">Réviser ${due} mot${due > 1 ? 's' : ''}</button>` : `<div class="empty">Rien à revoir aujourd'hui.</div>${learned.length ? '<button class="btn" data-act="startExtra">Entraînement libre sur les mots fragiles</button>' : ''}`}
  </section>
  <section class="block">
    <h2 class="h">Sprint 60 secondes</h2>
    <p class="muted">Un maximum de mots connus en une minute, pour gagner en rapidité. Record : <b>${S.sprintBest}</b></p>
    <button class="btn" data-act="startSprint" ${learned.length < 4 ? 'disabled' : ''}>Lancer le sprint</button>
    ${learned.length < 4 ? '<p class="muted small">Disponible après ta première leçon.</p>' : ''}
  </section>`;
  if (learned.length) {
    const rows = learned.map(k => ({k, r: cardR(S.cards[k])})).sort((a, b) => a.r - b.r);
    h += `<section class="block"><h2 class="h">Mes mots · ${learned.length}</h2><p class="muted small">Point plein = bien ancré · point vide = fragile</p><ul class="wl">` +
      rows.map(({k, r}) => `<li data-say="${esc(k)}"><span class="str s${r > 0.9 ? 3 : r > 0.75 ? 2 : 1}"></span><b>${artHTML(WORDS[k])}</b><span class="muted">${esc(WORDS[k].fr)}</span></li>`).join('') + '</ul></section>';
  }
  return h;
}

const canType = d => d.de.includes('___') && d.de !== '___' && !/[«»“„]/.test(d.answer) && d.answer.split(' ').length <= 2;
function gapOut(d) {
  const blank = d.de.includes('___') && d.de !== '___';
  const filled = blank ? d.de.replace('___', d.answer) : d.answer;
  const isQ = !d.de.includes('___');               // question en français (prononciation…)
  const frAns = /[«»]/.test(d.answer);
  const say = isQ || frAns ? '' : /[«»=]/.test(d.de) ? d.answer : filled;
  return {sol: filled, say};
}
// touches spéciales : ä ö ü ß, plus les majuscules si la réponse en contient (Übung, Öl, Äpfel…)
function umlautKeys(answer) {
  const keys = ['ä', 'ö', 'ü', 'ß'].concat(['Ä', 'Ö', 'Ü'].filter(c => (answer || '').includes(c)));
  return `<div class="umlauts">${keys.map(c => `<button data-act="ins" data-c="${c}">${c}</button>`).join('')}</div>`;
}
function ctxHTML(w) {
  // phrase d'exemple avec le mot caché : rappel en contexte
  if (!w.ex) return '';
  const f = w.de.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(^|[^\\p{L}])(' + f + ')(?=[^\\p{L}]|$)', 'iu').exec(w.ex);
  if (!m) return '';
  const i = m.index + m[1].length;
  return `<p class="ctx">${esc(w.ex.slice(0, i))}<span class="gap">…</span>${esc(w.ex.slice(i + m[2].length))}</p>`;
}
function artHTML(w) { return w.art ? `<span class="a-${w.art}">${w.art}</span> ${esc(w.de)}` : esc(w.de); }

function profileHTML() {
  const QL = ['compacte', '', 'standard', 'en ligne', 'améliorée', 'premium'];
  const voices = deVoices.map(v => `<option value="${esc(v.name)}" ${v.name === (mainVoice() || {}).name ? 'selected' : ''}>${esc(v.name)}${QL[voiceRank(v)] ? ' · ' + QL[voiceRank(v)] : ''}</option>`).join('');
  return progressHTML() + `
  <section class="block"><h2 class="h">Réglages</h2>
    <div class="set"><label>Objectif quotidien</label><div class="seg">${[20, 30, 50, 80].map(g => `<button data-act="goal" data-v="${g}" class="${S.settings.goal === g ? 'on' : ''}">${g}</button>`).join('')}</div></div>
    <div class="set"><label>Vitesse de la voix</label><div class="seg">${[[0.8, 'Lente'], [0.95, 'Normale'], [1.05, 'Rapide']].map(([v, l]) => `<button data-act="rate" data-v="${v}" class="${S.settings.rate === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="set"><label>Voix<small>Voix neuronales enregistrées, ou voix de l'iPhone</small></label><div class="seg">${[['neural', 'Neuronales'], ['device', 'iPhone']].map(([v, l]) => `<button data-act="engine" data-v="${v}" class="${S.settings.engine === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    ${S.settings.engine === 'neural' ? `<div class="set"><label>Locuteur</label><div class="seg">${[['mix', 'Alterner'], ['f', 'Femme'], ['m', 'Homme']].map(([v, l]) => `<button data-act="gender" data-v="${v}" class="${S.settings.gender === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
    <div class="set"><label>Voix de l'iPhone<small>Utilisée quand aucun enregistrement n'existe</small></label>${voices ? `<select data-act="voice">${voices}</select>` : '<span class="muted small">Aucune voix allemande</span>'}</div>
    <div class="set"><label>Varier les voix de l'iPhone<small>Entraîne l'oreille à plusieurs locuteurs</small></label><input type="checkbox" data-act="vary" ${S.settings.vary ? 'checked' : ''}></div>
    <div class="set"><label>Exercices de prononciation${SR ? '' : '<small>Non pris en charge par ce navigateur</small>'}</label><input type="checkbox" data-act="speakset" ${S.settings.speak ? 'checked' : ''} ${SR ? '' : 'disabled'}></div>
    <div class="set"><label>Sons</label><input type="checkbox" data-act="sounds" ${S.settings.sounds ? 'checked' : ''}></div>
    <p class="muted small">Pour une voix bien plus naturelle sur iPhone : Réglages → Accessibilité → Contenu énoncé → Voix → Allemand → télécharge « Anna (Premium) » ou « Helena (Premium) », puis rouvre l'app : elle les choisit automatiquement.</p>
  </section>
  <section class="block"><h2 class="h">Sauvegarde</h2>
    <p class="muted small">Ta progression est stockée sur cet appareil. Exporte-la de temps en temps (ou pour changer de téléphone).</p>
    <div class="row"><button class="btn" data-act="export">Exporter</button><button class="btn" data-act="import">Importer</button></div>
  </section>
  <section class="block"><h2 class="h">La méthode</h2>
    <ul class="method">
      <li><b>Se tester plutôt que relire.</b> Chaque mot est retrouvé de mémoire plusieurs fois, d'abord en le reconnaissant puis en l'écrivant.</li>
      <li><b>Espacer.</b> Les révisions suivent l'algorithme FSRS pour revenir juste avant l'oubli.</li>
      <li><b>Mélanger.</b> Les anciens mots reviennent dans les nouvelles leçons.</li>
      <li><b>Comprendre, produire, aller vite.</b> Dialogues à écouter, phrases à construire et à dire, sprint chronométré.</li>
      <li><b>Plusieurs voix.</b> L'écoute alterne les voix allemandes disponibles pour habituer l'oreille.</li>
    </ul>
  </section>
  <p class="muted small center">Version ${APP_VERSION}</p>`;
}


/* ---------- page Progrès ---------- */
const fmtMin = sec => { const m = Math.round(sec / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const pct = (a, b) => b ? Math.round(a / b * 100) : null;
function progressHTML() {
  const learnedK = learnedWords(), cards = learnedK.map(k => S.cards[k]);
  const mastered = cards.filter(c => c.s >= 21).length, learning = cards.filter(c => c.s >= 3 && c.s < 21).length, fresh = cards.length - mastered - learning;
  const done = LESSONS.filter(isDone).length;
  const all = Object.values(S.stats.days).reduce((t, d) => t + d.sec, 0);
  const m30 = sumDays(30), m7 = sumDays(7);
  const ret = pct(m30.rv[0], m30.rv[1]);
  const due = dueKeys().length;

  // compétences (30 jours)
  const skills = Object.entries(SKILLS).map(([k, label]) => { const v = m30.sk[k] || [0, 0]; return {k, label, ok: v[0], n: v[1], p: pct(v[0], v[1])}; });
  const rated = skills.filter(x => x.n >= 8 && x.k !== 'o');
  const weakest = rated.length ? rated.reduce((a, b) => a.p <= b.p ? a : b) : null;

  // grammaire à retravailler
  const gram = Object.entries(S.stats.gram).map(([lid, v]) => ({l: LESSONS.find(x => x.id === lid), ok: v[0], n: v[1], p: pct(v[0], v[1])}))
    .filter(x => x.l && x.n >= 4 && x.p < 85).sort((a, b) => a.p - b.p).slice(0, 4);
  // mots difficiles
  const hard = learnedK.filter(k => (S.cards[k].lapses || 0) >= 1).sort((a, b) => S.cards[b].lapses - S.cards[a].lapses || cardR(S.cards[a]) - cardR(S.cards[b])).slice(0, 8);

  // conseil
  let tip;
  if (!learnedK.length) tip = 'Commence par l\'unité 0 sur les sons, puis une leçon par jour.';
  else if (due >= 30) tip = `${due} mots attendent une révision : fais-la avant une nouvelle leçon, sinon ils vont s'oublier.`;
  else if (ret !== null && m30.rv[1] >= 20 && ret < 80) tip = `Tu retrouves ${ret} % des mots en révision (objectif 90 %). Révise chaque jour et ralentis un peu sur les nouvelles leçons.`;
  else if (weakest && weakest.p < 75) tip = `Ton point le plus faible ce mois-ci : ${weakest.label.toLowerCase()} (${weakest.p} %). Un entraînement ciblé de 5 minutes aide beaucoup.`;
  else if (gram.length) tip = `Point de grammaire à revoir : « ${gram[0].l.tip ? gram[0].l.tip.title : gram[0].l.title} ».`;
  else if (m7.days < 4) tip = 'La régularité compte plus que la durée : 10 minutes chaque jour valent mieux qu\'une heure le dimanche.';
  else tip = 'Bon rythme. Continue : une leçon et la révision du jour.';

  // calendrier : 12 semaines (lundi → dimanche)
  const dow = (new Date().getDay() + 6) % 7, start = addDays(today(), -(7 * 11 + dow));
  const lvl = sec => sec <= 0 ? 0 : sec < 300 ? 1 : sec < 900 ? 2 : sec < 1800 ? 3 : 4;
  let cal = '';
  for (let w = 0; w < 12; w++) {
    cal += '<div class="hcol">';
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, w * 7 + d), st = S.stats.days[day], fut = day > today();
      const sec = st ? st.sec : 0, xp = S.xpDay[day] || 0;
      const l = fut ? -1 : (st ? lvl(sec) : (xp ? 1 : 0));
      cal += `<i class="h${l}${day === today() ? ' now' : ''}" title="${day} · ${fmtMin(sec)}"></i>`;
    }
    cal += '</div>';
  }

  // révisions à venir
  const fc = [...Array(7)].map((_, i) => { const d = addDays(today(), i); return {d, n: learnedK.filter(k => i === 0 ? S.cards[k].due <= d : S.cards[k].due === d).length}; });
  const fmax = Math.max(1, ...fc.map(x => x.n));
  const dn = ['di', 'lu', 'ma', 'me', 'je', 've', 'sa'];

  // niveaux + projection
  const levels = {};
  LESSONS.forEach(l => { const lv = COURSE.units[l.unit].level || 'A1'; levels[lv] = levels[lv] || {t: 0, d: 0}; levels[lv].t++; if (isDone(l)) levels[lv].d++; });
  const recent = Object.values(S.done).filter(x => x.last && daysBetween(x.last, today()) < 28).length;
  const perWeek = recent / 4;
  const eta = lv => { const left = LESSONS.filter(l => !isDone(l) && ['A1', 'A2', 'B1', 'B2'].indexOf(COURSE.units[l.unit].level) <= ['A1', 'A2', 'B1', 'B2'].indexOf(lv)).length;
    if (!left) return 'terminé'; if (perWeek < 0.5) return ''; const d = new Date(); d.setDate(d.getDate() + Math.ceil(left / perWeek * 7)); return d.toLocaleDateString('fr-CH', {month: 'short', year: 'numeric'}); };

  return `
  <div class="insight"><b>Conseil</b><span>${esc(tip)}</span></div>
  <div class="kpis">
    <div><b>${streakNow()}</b><span>jours de série · record ${Math.max(S.stats.bestStreak || 0, streakNow())}</span></div>
    <div><b>${fmtMin(all)}</b><span>de pratique · ${fmtMin(m7.sec)} cette semaine</span></div>
    <div><b>${mastered}</b><span>mots maîtrisés sur ${learnedK.length}</span></div>
    <div><b>${done}/${LESSONS.length}</b><span>leçons terminées</span></div>
  </div>

  <section class="block"><h2 class="h">Régularité · 12 semaines</h2>
    <div class="heat">${cal}</div>
    <div class="heat-leg muted small"><span>moins</span><i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><span>plus</span></div>
  </section>

  <section class="block"><h2 class="h">Mémoire</h2>
    <div class="stack">${cards.length ? `<i class="m3" style="flex:${mastered}"></i><i class="m2" style="flex:${learning}"></i><i class="m1" style="flex:${fresh}"></i>` : '<i class="m0" style="flex:1"></i>'}</div>
    <div class="legend small"><span><i class="m3"></i>Maîtrisés ${mastered}</span><span><i class="m2"></i>En cours ${learning}</span><span><i class="m1"></i>Nouveaux ${fresh}</span></div>
    <p class="muted small">Maîtrisé = mot qui tient au moins 3 semaines en mémoire selon l'algorithme.</p>
    <div class="row-stat"><span>Taux de rappel en révision (30 j)</span><b>${ret === null ? '—' : ret + ' %'}</b></div>
    <p class="muted small">Objectif : environ 90 %. Nettement en dessous, tu avances trop vite ; à 100 %, tu peux ajouter des leçons.</p>
  </section>

  <section class="block"><h2 class="h">Compétences · 30 jours</h2>
    ${skills.map(x => `<div class="skill ${weakest && weakest.k === x.k ? 'weak' : ''}"><span>${x.label}</span><div class="bar"><i style="width:${x.p || 0}%"></i></div><b>${x.p === null ? '—' : x.p + ' %'}</b><button class="ghost-sm" data-act="trainSkill" data-k="${x.k}">S'entraîner</button></div>`).join('')}
    <p class="muted small">Pourcentage de bonnes réponses du premier coup. ${weakest ? `À travailler en priorité : <b>${weakest.label.toLowerCase()}</b>.` : 'Les chiffres apparaissent après quelques séances.'}</p>
  </section>

  ${gram.length ? `<section class="block"><h2 class="h">Grammaire à revoir</h2>
    ${gram.map(x => `<div class="row-stat"><span>${esc(x.l.tip ? x.l.tip.title : x.l.title)}<small class="muted"> · ${x.p} % (${x.n} essais)</small></span><button class="ghost-sm" data-act="trainGram" data-id="${x.l.id}">Revoir</button></div>`).join('')}
  </section>` : ''}

  ${hard.length ? `<section class="block"><h2 class="h">Mots difficiles</h2>
    <div class="chips">${hard.map(k => `<span class="chip" data-say="${esc(k)}">${artHTML(WORDS[k])}<small class="muted"> ×${S.cards[k].lapses}</small></span>`).join('')}</div>
    <button class="btn" data-act="startExtra">Entraîner ces mots</button>
  </section>` : ''}

  <section class="block"><h2 class="h">Révisions à venir</h2>
    <div class="week">${fc.map((x, i) => `<div class="${i === 0 ? 'today' : ''}"><em>${x.n || ''}</em><i style="height:${Math.round(x.n / fmax * 100)}%"></i><span>${i === 0 ? 'auj.' : dn[new Date(x.d + 'T12:00').getDay()]}</span></div>`).join('')}</div>
  </section>

  <section class="block"><h2 class="h">Niveau</h2>
    ${Object.entries(levels).map(([lv, o]) => `<div class="lvl"><span>${lv}</span><div class="bar"><i style="width:${Math.round(o.d / o.t * 100)}%"></i></div><span class="muted small">${o.d}/${o.t}${eta(lv) ? ' · ' + eta(lv) : ''}</span></div>`).join('')}
    <p class="muted small">${perWeek >= 0.5 ? `À ton rythme actuel (${perWeek.toFixed(1).replace('.', ',')} leçons par semaine), la date indique quand tu auras fini chaque niveau.` : 'Fais quelques leçons pour voir une estimation de fin pour chaque niveau.'} Objectif : B1/B2 pour travailler à Zurich.</p>
  </section>
`;
}

/* ---------- feuilles ---------- */
function openLesson(id) {
  const l = LESSONS.find(x => x.id === id); if (!l) return;
  if (!lessonUnlocked(l)) { toast('Termine d\'abord les leçons précédentes'); return; }
  const u = COURSE.units[l.unit];
  const words = (l.words || []).slice(0, 10).map(w => `<span class="chip">${artHTML(w)}</span>`).join('');
  sheet = `<small class="muted">${esc(u.level || 'A1')} · ${esc(u.title)}</small>
    <h2>${esc(l.title)}</h2>
    ${l.kind === 'story' ? '<p class="muted">Écoute un dialogue de la vie réelle, puis réponds aux questions de compréhension.</p>' : `<div class="chips">${words}</div>`}
    ${(() => { const sv = savedSess(); return sv && sv.lessonId === l.id ? `<button class="btn primary" data-act="resume">Reprendre · exercice ${sv.i + 1}/${sv.queue.length}</button><button class="btn" data-act="start" data-id="${l.id}">Recommencer</button>` : `<button class="btn primary" data-act="start" data-id="${l.id}">${isDone(l) ? 'Refaire' : 'Commencer'}</button>`; })()}
    ${l.tip ? `<button class="btn" data-act="tip" data-id="${l.id}">Lire le point de grammaire</button>` : ''}`;
  render();
}
function openGuide(ui) {
  const u = COURSE.units[ui];
  sheet = `<small class="muted">Guide · Unité ${ui + 1}</small><h2>${esc(u.title)}</h2>` +
    u.lessons.filter(l => l.tip).map(l => `<div class="tip"><h3>${esc(l.tip.title)}</h3>${l.tip.body}</div>`).join('') +
    `<button class="btn" data-act="closeSheet">Fermer</button>`;
  render();
}

/* ---------- sauvegarde de la leçon en cours ---------- */
const SESS_KEY = 'deutsch-session';
function saveSess() {
  if (!sess || sess.kind === 'sprint') return;
  try { localStorage.setItem(SESS_KEY, JSON.stringify({...sess, lessonId: sess.lesson ? sess.lesson.id : null, lesson: undefined, savedAt: Date.now()})); } catch (e) {}
}
function clearSess() { try { localStorage.removeItem(SESS_KEY); } catch (e) {} }
function savedSess() {
  try {
    const d = JSON.parse(localStorage.getItem(SESS_KEY));
    if (!d || Date.now() - d.savedAt > 7 * 864e5 || d.i >= d.queue.length) return null;
    if (d.kind === 'lesson' && !LESSONS.find(l => l.id === d.lessonId)) return null;
    return d;
  } catch (e) { return null; }
}
function resumeSess() {
  const d = savedSess(); if (!d) return go('home');
  sess = {...d, lesson: d.lessonId ? LESSONS.find(l => l.id === d.lessonId) : null, start: Date.now() - Math.min(d.savedAt - d.start, 3600e3)};
  // on reprend sur l'exercice en cours, sans la carte d'astuce ni les mots déjà présentés
  view = 'session'; sheet = null; render();
}
function resumeLabel(d) {
  const name = d.kind === 'lesson' ? (LESSONS.find(l => l.id === d.lessonId) || {}).title : d.kind === 'review' ? 'Révision' : 'Entraînement';
  return `<button class="cta-review resume" data-act="resume"><div><b>Reprendre : ${esc(name || '')}</b><span>Exercice ${d.i + 1} sur ${d.queue.length}</span></div><span class="arrow">→</span></button>`;
}

/* ---------- construction des sessions ---------- */
function wordPool(exclude) { const ks = Object.keys(WORDS).filter(k => !exclude || !exclude.includes(k)); return ks.map(k => WORDS[k]); }
function distractors(w, field, n, pool) {
  const ans = field === 'fr' ? w.fr : wkey(w);
  // priorité : mots de la leçon, puis mots déjà appris, puis le reste du cours (distracteurs plausibles)
  const learned = learnedWords().map(k => WORDS[k]);
  const src = shuffle(pool || []).concat(shuffle(learned), shuffle(wordPool()));
  const out = [];
  for (const x of src) { const v = field === 'fr' ? x.fr : wkey(x); if (v !== ans && !out.includes(v) && norm(v) !== norm(ans) && !sameMeaning(w, x)) out.push(v); if (out.length >= n) break; }
  return out;
}

function buildLesson(l) {
  if (l.kind === 'story') return [{t: 'story', st: l}].concat((l.questions || []).map(q => ({t: 'mcq', q})));
  const words = l.words || [], sents = l.sentences || [];
  const fresh = words.filter(w => !S.cards[wkey(w)]);
  const q = [];
  if (l.tip && !isDone(l)) q.push({t: 'tip', tip: l.tip});
  const batches = chunk(shuffle(words), 3);
  batches.forEach((b, i) => {
    b.filter(w => fresh.includes(w)).forEach(w => q.push({t: 'intro', w, key: wkey(w)}));
    shuffle(b).forEach(w => q.push({t: 'mc_de_fr', w, key: wkey(w), pool: words}));
    if (i > 0) shuffle(batches[i - 1]).forEach((w, j) => q.push({t: j % 2 ? 'mc_fr_de' : 'listen', w, key: wkey(w), pool: words}));
  });
  if (batches.length) shuffle(batches[batches.length - 1]).forEach((w, j) => q.push({t: j % 2 ? 'mc_fr_de' : 'listen', w, key: wkey(w), pool: words}));
  (l.pairs || []).forEach(p => q.push({t: 'pair', p}));
  if (words.length >= 4) q.push({t: 'match', ws: sample(words, Math.min(5, words.length))});
  sample(words.filter(w => w.art && !w.plonly), 3).forEach(w => q.push({t: 'article', w, key: wkey(w)}));
  // rappel actif : écrire chaque mot (le format le plus exigeant, donc le plus efficace)
  shuffle(words).forEach(w => q.push({t: 'type', w, key: wkey(w)}));
  // grammaire : exercices à trous (QCM la 1re fois, à écrire ensuite)
  shuffle(l.drills || []).forEach(d => q.push({t: 'gap', d, lid: l.id, typed: isDone(l) && canType(d)}));
  // entrelacement : 3 anciens mots
  const lessonKeys = words.map(wkey);
  const old = dueKeys().filter(k => !lessonKeys.includes(k)).slice(0, 3);
  if (old.length < 3) old.push(...sample(learnedWords().filter(k => !lessonKeys.includes(k) && !old.includes(k)), 3 - old.length));
  old.forEach(k => q.push({t: 'type', w: WORDS[k], key: k, old: true}));
  // phrases : comprendre, construire, écrire sous la dictée
  sents.forEach((s, i) => q.push({t: ['build_de', 'build_fr', 'build_listen'][i % 3], s}));
  if (canSpeak()) sample(sents, Math.min(2, sents.length)).forEach(s => q.push({t: 'speak', s}));
  return q;
}

function reviewExercise(k) {
  const w = WORDS[k], c = S.cards[k];
  if (c && c.s < 2.5) return {t: pick(['mc_de_fr', 'listen']), w, key: k};
  if (w.art && !w.plonly && Math.random() < 0.25) return {t: 'article', w, key: k};
  return {t: Math.random() < 0.8 ? 'type' : 'mc_fr_de', w, key: k};
}

function startSession(kind, lesson, opt) {
  let queue;
  if (kind === 'lesson') queue = buildLesson(lesson);
  else if (kind === 'review') { queue = dueKeys().slice(0, 20).map(reviewExercise); const ss = SENTS.filter(s => isDone(LESSONS.find(l => l.id === s.lid) || {})); sample(ss, Math.min(2, Math.floor(queue.length / 6))).forEach(s => queue.push({t: 'build_de', s}));
    const dr = LESSONS.filter(l => isDone(l) && l.drills).flatMap(l => l.drills.map(d => ({d, lid: l.id})));
    sample(dr, Math.min(3, dr.length)).forEach(x => queue.splice(Math.floor(Math.random() * (queue.length + 1)), 0, {t: 'gap', d: x.d, lid: x.lid, typed: canType(x.d) && Math.random() < 0.5})); }
  else if (kind === 'extra') queue = hardWords(12).map(k => ({...reviewExercise(k), practice: true}));
  else if (kind === 'skill') queue = skillQueue(opt);
  else if (kind === 'grammar') { const l = lesson; queue = (l.tip ? [{t: 'tip', tip: l.tip}] : []).concat(shuffle(l.drills || []).map(d => ({t: 'gap', d, lid: l.id, typed: canType(d)})), shuffle(l.drills || []).map(d => ({t: 'gap', d, lid: l.id, typed: false})), sample(l.sentences || [], 2).map(s => ({t: 'build_de', s}))); lesson = null; }
  else if (kind === 'sprint') queue = [];
  if (!queue || !queue.length) { toast('Pas encore assez de contenu pour cet entraînement'); return; }
  sess = {kind, lesson, queue, i: 0, mistakes: 0, err: {}, graded: {}, correct: 0, total: 0, start: Date.now()};
  if (kind !== 'sprint') { clearSess(); saveSess(); }
  if (kind === 'sprint') { sess.deadline = Date.now() + 60000; sess.queue = [sprintEx()]; }
  view = 'session'; sheet = null; render();
}
// mots difficiles : les plus souvent oubliés, puis les plus fragiles
function hardWords(n) {
  return learnedWords().map(k => ({k, c: S.cards[k]})).sort((a, b) => (b.c.lapses || 0) - (a.c.lapses || 0) || cardR(a.c) - cardR(b.c)).slice(0, n).map(x => x.k);
}
const doneLessons = () => LESSONS.filter(l => isDone(l) && l.kind !== 'story');
function skillQueue(k) {
  const words = learnedWords().map(x => WORDS[x]), sents = doneLessons().flatMap(l => l.sentences || []);
  const pick12 = (arr, n = 12) => shuffle(arr).slice(0, n);
  if (k === 'e') return pick12([...pick12(words, 7).map(w => ({t: 'listen', w, key: wkey(w)})), ...pick12(sents, 3).map(s => ({t: 'build_listen', s})), ...pick12(doneLessons().flatMap(l => l.pairs || []), 2).map(p => ({t: 'pair', p}))]);
  if (k === 'c') return pick12([...pick12(words, 8).map(w => ({t: 'mc_de_fr', w, key: wkey(w)})), ...pick12(sents, 4).map(s => ({t: 'build_fr', s}))]);
  if (k === 'w') return pick12([...pick12(words, 8).map(w => ({t: 'type', w, key: wkey(w)})), ...pick12(sents, 4).map(s => ({t: 'build_de', s}))]);
  if (k === 'g') return pick12([...pick12(doneLessons().flatMap(l => (l.drills || []).map(d => ({t: 'gap', d, lid: l.id, typed: canType(d) && Math.random() < 0.6}))), 9), ...pick12(words.filter(w => w.art && !w.plonly), 3).map(w => ({t: 'article', w, key: wkey(w)}))]);
  if (k === 'o') return canSpeak() ? pick12(sents, 8).map(s => ({t: 'speak', s})) : [];
  return [];
}
function sprintEx() { const k = pick(learnedWords()); const w = WORDS[k]; return {t: Math.random() < 0.5 ? 'mc_de_fr' : 'mc_fr_de', w, key: k, sprint: true}; }

/* ---------- rendu des exercices ---------- */
function renderSession() {
  const ex = sess.queue[sess.i];
  const prog = sess.kind === 'sprint' ? 100 : Math.round(sess.i / sess.queue.length * 100);
  app.innerHTML = `<div class="sess">
    <div class="sess-top"><button class="x" data-act="quit" aria-label="Quitter">${I.close}</button>
      <div class="bar"><i style="width:${prog}%"></i></div>
      ${sess.kind === 'sprint' ? `<span class="timer" id="timer">60</span><span class="score">${sess.correct}</span>` : ''}
    </div>
    <div class="sess-body" id="body"></div>
    <div class="foot" id="foot"></div></div>`;
  cur = {ex, ready: () => false};
  const body = document.getElementById('body');
  (EX[ex.t] || EX.tip)(ex, body);
  renderFoot();
  if (sess.kind === 'sprint') tickSprint();
}
function renderFoot(state, r) {
  const f = document.getElementById('foot'); if (!f) return;
  if (cur.noFoot && !state) { f.innerHTML = cur.footHTML || ''; f.className = 'foot plain'; return; }
  if (!state && sess && sess.kind === 'sprint') { f.className = 'foot plain'; f.innerHTML = '<p class="muted center small">Touche la bonne réponse, vite !</p>'; return; }
  if (!state) {
    f.className = 'foot';
    f.innerHTML = `<div class="row">${cur.skip ? `<button class="btn" data-act="${cur.skip}">${cur.skipLabel || 'Passer'}</button>` : ''}${cur.hideCheck ? '' : `<button class="btn primary" data-act="check" ${cur.ready() ? '' : 'disabled'}>${cur.cta || 'Valider'}</button>`}</div>`;
    return;
  }
  f.className = 'foot ' + (r.ok ? 'ok' : 'bad');
  f.innerHTML = `<div class="fb"><b>${r.ok ? (r.near ? 'Presque parfait' : pick(['Richtig !', 'Genau !', 'Sehr gut !', 'Super !'])) : 'Pas tout à fait'}</b>
    ${r.sol && (!r.ok || r.near) ? `<div class="sol">${r.ok ? 'Orthographe exacte' : 'Bonne réponse'} : <span class="de">${esc(r.sol)}</span></div>` : ''}
    ${r.ok && r.trans ? `<div class="note">${esc(r.trans)}</div>` : ''}
    ${!r.ok && r.trans ? `<div class="note">${esc(r.trans)}</div>` : ''}
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}</div>
    <div class="row">${r.say ? `<button class="icon-btn" data-act="sayit" data-t="${esc(r.say)}" aria-label="Écouter">${I.sound}</button>` : ''}<button class="btn primary" data-act="next" id="nextBtn">Continuer</button></div>`;
}
const refresh = () => { const b = document.querySelector('[data-act="check"]'); if (b) b.disabled = !cur.ready(); };

function head(kind, title) { return `<div class="q-kind">${kind}</div><h1 class="q-title">${title}</h1>`; }
function spk(text, cls = '') { return `<button class="spk ${cls}" data-act="sayit" data-t="${esc(text)}" aria-label="Écouter">${I.sound}</button>`; }
function slowBtn(text) { return `<button class="spk slow" data-act="sayslow" data-t="${esc(text)}" aria-label="Lentement">lent</button>`; }

function mcOptions(body, opts, answer, onPick, cls = '') {
  const box = document.createElement('div'); box.className = 'opts ' + cls;
  box.innerHTML = opts.map((o, i) => `<button class="opt" data-i="${i}"><span class="k">${i + 1}</span>${esc(o)}</button>`).join('');
  body.appendChild(box);
  cur.sel = null;
  box.addEventListener('click', e => { const b = e.target.closest('.opt'); if (!b || cur.locked) return; box.querySelectorAll('.opt').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); cur.sel = opts[+b.dataset.i]; if (onPick) onPick(cur.sel); refresh(); });
  cur.ready = () => cur.sel != null;
  cur.mark = ok => box.querySelectorAll('.opt').forEach(b => { const v = opts[+b.dataset.i]; if (v === answer) b.classList.add('ok'); else if (v === cur.sel && !ok) b.classList.add('bad'); b.disabled = true; });
}

const EX = {
  tip(ex, body) {
    body.innerHTML = head('Grammaire', esc(ex.tip.title)) + `<div class="tip">${ex.tip.body}</div>`;
    cur.ready = () => true; cur.cta = 'Compris'; cur.info = true;
  },
  intro(ex, body) {
    const w = ex.w;
    body.innerHTML = `<div class="intro"><span class="new">Nouveau mot</span>
      <div class="w" lang="de">${artHTML(w)}</div><div class="fr">${esc(w.fr)}</div>${w.pl ? `<div class="pl">pluriel : ${esc(w.pl)}</div>` : ''}${w.note ? `<div class="pl">${esc(w.note)}</div>` : ''}
      <div class="listen-row">${spk(wkey(w), 'big')}${slowBtn(wkey(w))}</div>
      ${w.ex ? `<button class="exs" data-act="sayit" data-t="${esc(w.ex)}"><span>${esc(w.ex)}</span>${w.exfr ? `<small>${esc(w.exfr)}</small>` : ''}</button>` : ''}</div>`;
    say(wkey(w)); cur.ready = () => true; cur.cta = 'Continuer'; cur.info = true;
  },
  mc_de_fr(ex, body) {
    const w = ex.w, opts = shuffle([w.fr, ...distractors(w, 'fr', 3, ex.pool)]);
    body.innerHTML = head('Que signifie', '') + `<div class="prompt-row">${spk(wkey(w))}<div class="prompt" lang="de">${artHTML(w)}</div></div>`;
    body.querySelector('.q-title').remove();
    mcOptions(body, opts, w.fr, ex.sprint ? () => answer(cur.check()) : null);
    if (!ex.sprint) say(wkey(w));
    cur.check = () => ({ok: cur.sel === w.fr, sol: w.fr, say: wkey(w)});
  },
  mc_fr_de(ex, body) {
    const w = ex.w, ans = wkey(ex.w), opts = shuffle([ans, ...distractors(w, 'de', 3, ex.pool)]);
    body.innerHTML = head('Comment dit-on', '« ' + esc(w.fr) + ' »');
    mcOptions(body, opts, ans, ex.sprint ? () => answer(cur.check()) : v => say(v));
    cur.check = () => ({ok: cur.sel === ans, sol: ans, say: ans});
  },
  listen(ex, body) {
    const w = ex.w, ans = wkey(w), opts = shuffle([ans, ...distractors(w, 'de', 3, ex.pool)]);
    body.innerHTML = head('Écoute', 'Qu\'entends-tu ?') + `<div class="listen-row">${spk(ans, 'big vary')}${slowBtn(ans)}</div>`;
    mcOptions(body, opts, ans);
    say(ans, {vary: true});
    cur.check = () => ({ok: cur.sel === ans, sol: ans, trans: w.fr, say: ans});
  },
  pair(ex, body) {
    const [a, b] = ex.p.words, target = pick([a, b]);
    body.innerHTML = head('Sons proches', 'Lequel entends-tu ?') + `<div class="listen-row">${spk(target, 'big vary')}${slowBtn(target)}</div>${ex.p.hint ? `<p class="muted center small">${esc(ex.p.hint)}</p>` : ''}`;
    mcOptions(body, [a, b], target, null, 'two');
    say(target, {vary: true});
    cur.check = () => ({ok: cur.sel === target, sol: target, note: ex.p.hint, say: target});
  },
  article(ex, body) {
    const w = ex.w;
    body.innerHTML = head('Genre', 'der, die ou das ?') + `<div class="noun-big" lang="de">… ${esc(w.de)}</div><div class="noun-sub">${esc(w.fr)}</div>`;
    mcOptions(body, ['der', 'die', 'das'], w.art, null, 'art');
    cur.check = () => ({ok: cur.sel === w.art, sol: wkey(w), say: wkey(w), note: w.art === 'der' ? 'Masculin' : w.art === 'die' ? 'Féminin' : 'Neutre'});
  },
  type(ex, body) {
    const w = ex.w, ans = wkey(w);
    body.innerHTML = head(ex.old ? 'Rappel · mot déjà vu' : 'Écris en allemand', '« ' + esc(w.fr) + ' »') +
      `${ctxHTML(w)}${w.art ? '<p class="muted small">Avec l\'article (der, die, das)</p>' : ''}
      <input class="type-in" id="tin" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ta réponse">
      ${umlautKeys(ans)}`;
    const inp = body.querySelector('#tin');
    inp.addEventListener('input', refresh);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const b = document.querySelector('[data-act="check"]'); if (b && !b.disabled) b.click(); else { const n = document.getElementById('nextBtn'); if (n) n.click(); } } });
    inp.focus();
    cur.ready = () => inp.value.trim().length > 0;
    cur.check = () => {
      inp.blur(); inp.disabled = true;
      const v = inp.value.trim().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ');
      const alts = [ans].concat(w.alt || []);
      const bare = x => x.replace(/[.!?]/g, '').trim();
      if (alts.some(a => bare(a) === bare(v))) return {ok: true, sol: ans, say: ans};
      const nv = norm(v);
      for (const a of alts) {
        const na = norm(a);
        if (na === nv) return {ok: true, near: true, sol: a, say: ans, note: /[A-ZÄÖÜ]/.test(w.de[0]) && v.replace(/^(der|die|das)\s+/i, '')[0] !== w.de[0] ? 'En allemand, tous les noms prennent une majuscule.' : 'Attention aux accents (ä, ö, ü, ß).'};
        if (na.length >= 5 && lev(na, nv) === 1) return {ok: true, near: true, sol: a, say: ans, note: 'Petite faute de frappe.'};
      }
      const syn = Object.values(WORDS).find(x => x.key !== ans && sameMeaning(w, x) && (norm(x.key) === nv || norm(x.de) === nv));
      if (syn) return {ok: true, near: true, sol: ans, say: ans, note: `« ${syn.key} » est aussi correct ; ici, on cherchait « ${ans} ».`};
      if (w.art) { const bare = norm(w.de); if (nv === bare || lev(nv, bare) <= 1) return {ok: false, sol: ans, say: ans, note: 'N\'oublie pas l\'article : il fait partie du mot.'};
        const m = nv.match(/^(der|die|das) (.+)$/); if (m && (m[2] === bare || lev(m[2], bare) <= 1) && m[1] !== w.art) return {ok: false, sol: ans, say: ans, note: 'Le mot est juste, mais pas l\'article.'}; }
      return {ok: false, sol: ans, say: ans};
    };
  },
  match(ex, body) {
    const ws = ex.ws, left = shuffle(ws), right = shuffle(ws);
    body.innerHTML = head('Associe', 'Relie les paires') + `<div class="match"><div class="col" id="mL" lang="de">${left.map((w, i) => `<button class="opt" data-side="L" data-k="${esc(wkey(w))}">${esc(wkey(w))}</button>`).join('')}</div><div class="col" id="mR">${right.map(w => `<button class="opt" data-side="R" data-k="${esc(wkey(w))}">${esc(w.fr)}</button>`).join('')}</div></div>`;
    let selL = null, selR = null, left_n = ws.length, errs = 0;
    cur.noFoot = true; cur.footHTML = '<p class="muted center small">Touche un mot allemand puis sa traduction</p>';
    body.querySelector('.match').addEventListener('click', e => {
      const b = e.target.closest('.opt'); if (!b || b.disabled) return;
      if (b.dataset.side === 'L') { body.querySelectorAll('[data-side=L]').forEach(x => x.classList.remove('sel')); selL = b; say(b.dataset.k); } else { body.querySelectorAll('[data-side=R]').forEach(x => x.classList.remove('sel')); selR = b; }
      b.classList.add('sel');
      if (selL && selR) {
        const ok = selL.dataset.k === selR.dataset.k;
        const a = selL, c = selR; selL = selR = null;
        if (ok) { [a, c].forEach(x => { x.classList.remove('sel'); x.classList.add('ok'); x.disabled = true; }); beep(true); left_n--; if (!left_n) { cur.check = () => ({ok: true}); setTimeout(() => answer(errs === 0 ? {ok: true} : {ok: true, note: errs + ' erreur(s) en route'}), 250); } }
        else { errs++; [a, c].forEach(x => { x.classList.remove('sel'); x.classList.add('bad'); }); beep(false); setTimeout(() => [a, c].forEach(x => x.classList.remove('bad')), 400); }
      }
    });
  },
  build_de(ex, body) { buildTiles(ex, body, 'de', 'Traduis', '« ' + esc(ex.s.fr) + ' »'); },
  build_fr(ex, body) { buildTiles(ex, body, 'fr', 'Traduis en français', ''); },
  build_listen(ex, body) { buildTiles(ex, body, 'de', 'Dictée', 'Écris ce que tu entends'); },
  speak(ex, body) {
    const s = ex.s;
    body.innerHTML = head('Prononce', 'Lis cette phrase à voix haute') + `<div class="prompt-row">${spk(s.de)}<div class="prompt" lang="de">${esc(s.de)}</div></div><p class="muted small">${esc(s.fr)}</p>
      <button class="mic" id="mic">${I.mic}</button><div class="heard" id="heard">Touche le micro puis parle</div>`;
    cur.skip = 'skipSpeak'; cur.skipLabel = 'Pas maintenant'; cur.hideCheck = true;
    cur.ready = () => false;
    const mic = body.querySelector('#mic'), heard = body.querySelector('#heard');
    mic.addEventListener('click', () => {
      try {
        speechSynthesis.cancel();
        const r = new SR(); r.lang = 'de-DE'; r.interimResults = false; r.maxAlternatives = 3;
        mic.classList.add('rec'); heard.textContent = 'J\'écoute…';
        r.onresult = e => {
          const alts = [...e.results[0]].map(a => a.transcript);
          const target = norm(s.de).split(' ');
          let best = 0, bestT = alts[0];
          alts.forEach(t => { const got = norm(t).split(' '); const hit = target.filter(x => got.some(g => g === x || (x.length > 4 && lev(g, x) <= 1))).length / target.length; if (hit > best) { best = hit; bestT = t; } });
          heard.textContent = '« ' + bestT + ' »';
          cur.check = () => ({ok: best >= 0.7, sol: s.de, say: s.de, note: best >= 0.7 ? (best < 1 ? 'Compris à ' + Math.round(best * 100) + ' %' : '') : 'Compris à ' + Math.round(best * 100) + ' %. Écoute le modèle et réessaie plus tard.'});
          answer(cur.check());
        };
        r.onerror = e => { mic.classList.remove('rec'); heard.textContent = e.error === 'not-allowed' ? 'Micro refusé. Autorise-le dans les réglages ou passe.' : 'Je n\'ai rien entendu. Réessaie.'; };
        r.onend = () => mic.classList.remove('rec');
        r.start();
      } catch (e) { heard.textContent = 'Reconnaissance vocale indisponible.'; }
    });
  },
  story(ex, body) {
    const st = ex.st;
    body.innerHTML = head('Dialogue', esc(st.title)) + (st.context ? `<p class="muted">${esc(st.context)}</p>` : '') +
      `<div class="story" lang="de">${st.lines.map((ln, i) => `<button class="line ${i % 2 ? 'r' : ''}" data-act="sayit" data-t="${esc(ln.de)}"><small>${esc(ln.who || '')}</small><span>${esc(ln.de)}</span><em class="tr">${esc(ln.fr)}</em></button>`).join('')}</div>
      <div class="row center"><button class="btn small" data-act="playAll">Tout écouter</button><button class="btn small" data-act="toggleTr">Traduction</button></div>`;
    cur.ready = () => true; cur.cta = 'Aux questions'; cur.info = true;
  },
  gap(ex, body) {
    const d = ex.d, full = d.de === '___';
    const sent = full ? '' : esc(d.de).replace('___', '<span class="gap" id="gapv">&nbsp;</span>');
    body.innerHTML = head(full ? 'Grammaire · choisis la phrase correcte' : d.de.includes('___') ? 'Grammaire · complète' : 'Prononciation', '') +
      (full ? '' : `<div class="gap-sent" lang="de">${sent}</div>`) + `<p class="muted gap-fr">${esc(d.fr || '')}</p>`;
    body.querySelector('.q-title').remove();
    const fill = v => { const g = body.querySelector('#gapv'); if (g) { g.textContent = v || '\u00a0'; g.classList.toggle('on', !!v); } };
    if (ex.typed) {
      body.insertAdjacentHTML('beforeend', `<input class="type-in" id="tin" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Le mot manquant">${umlautKeys(d.answer)}`);
      const inp = body.querySelector('#tin');
      inp.addEventListener('input', () => { fill(inp.value); refresh(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const b = document.querySelector('[data-act="check"]'); if (b && !b.disabled) b.click(); else { const n = document.getElementById('nextBtn'); if (n) n.click(); } } });
      inp.focus();
      cur.ready = () => inp.value.trim().length > 0;
      cur.check = () => { inp.blur(); inp.disabled = true; const v = inp.value.trim().replace(/[’‘`´]/g, "'"); const ok = v === d.answer || norm(v) === norm(d.answer); const near = ok && v !== d.answer; return {ok, near, ...gapOut(d), note: d.why}; };
    } else {
      mcOptions(body, shuffle(d.options), d.answer, v => fill(v), full ? 'sentences' : '');
      cur.check = () => ({ok: cur.sel === d.answer, ...gapOut(d), note: d.why});
    }
  },
  mcq(ex, body) {
    const q = ex.q, ans = q.options[q.answer];
    body.innerHTML = head('Compréhension', esc(q.q));
    mcOptions(body, shuffle(q.options), ans);
    cur.check = () => ({ok: cur.sel === ans, sol: ans, note: q.explain});
  }
};

function buildTiles(ex, body, lang, kind, title) {
  const s = ex.s, target = lang === 'de' ? s.de : s.fr;
  const toks = tokensOf(target);
  const otherSrc = SENTS.filter(x => x !== s).map(x => tokensOf(lang === 'de' ? x.de : x.fr)).flat();
  const extra = [...new Set(shuffle(otherSrc))].filter(t => !toks.some(x => norm(x) === norm(t))).slice(0, Math.min(4, Math.ceil(toks.length / 2)));
  const tiles = shuffle(toks.concat(extra)).map((t, i) => ({t, i}));
  const isListen = ex.t === 'build_listen';
  body.innerHTML = head(kind, title) +
    (ex.t === 'build_fr' ? `<div class="prompt-row">${spk(s.de)}<div class="prompt" lang="de">${esc(s.de)}</div></div>` : '') +
    (isListen ? `<div class="listen-row">${spk(s.de, 'big vary')}${slowBtn(s.de)}</div>` : '') +
    `<div class="answer-line" id="aline"></div><div class="bank" id="bank"></div>`;
  cur.picked = [];
  const draw = () => {
    body.querySelector('#aline').innerHTML = cur.picked.map(i => `<button class="tile" data-ti="${i}" data-from="a">${esc(tiles[i].t)}</button>`).join('');
    body.querySelector('#bank').innerHTML = tiles.map((x, i) => `<button class="tile ${cur.picked.includes(i) ? 'used' : ''}" data-ti="${i}" ${cur.picked.includes(i) ? 'disabled' : ''}>${esc(x.t)}</button>`).join('');
    refresh();
  };
  body.addEventListener('click', e => {
    const b = e.target.closest('.tile'); if (!b || cur.locked) return;
    const i = +b.dataset.ti;
    if (b.dataset.from === 'a') cur.picked = cur.picked.filter(x => x !== i);
    else if (!cur.picked.includes(i)) { cur.picked.push(i); if (lang === 'de') say(tiles[i].t); }
    draw();
  });
  draw();
  if (isListen) say(s.de, {vary: true});
  else if (ex.t === 'build_fr') say(s.de);
  cur.ready = () => cur.picked.length > 0;
  cur.check = () => {
    cur.locked = true;
    const got = norm(cur.picked.map(i => tiles[i].t).join(' '));
    const ok = [target].concat((lang === 'de' ? s.alt : s.altfr) || []).some(a => norm(a) === got);
    return {ok, sol: target, say: s.de, trans: lang === 'de' ? s.fr : null};
  };
}

/* ---------- logique de réponse ---------- */
function answer(r) {
  if (cur.answered) return; cur.answered = true; cur.locked = true;
  const ex = cur.ex;
  if (cur.mark) cur.mark(r.ok);
  beep(r.ok);
  trackTime();
  if (!cur.info) {
    if (sess.kind !== 'sprint') track(ex, r.ok);
    sess.total++;
    if (r.ok) sess.correct++;
    else {
      sess.mistakes++;
      if (ex.key) sess.err[ex.key] = (sess.err[ex.key] || 0) + 1;
      if (!ex.requeued && sess.kind !== 'sprint') sess.queue.push({...ex, requeued: true});
    }
    // notation FSRS à la première tentative (révisions, anciens mots, sprint exclu)
    if (ex.key && !sess.graded[ex.key] && (sess.kind === 'review' || ex.old)) { sess.graded[ex.key] = 1; grade(ex.key, r.ok ? 3 : 1); const rv = dayStats().rv; rv[1]++; if (r.ok) rv[0]++; save(); }
  }
  if (sess.kind === 'sprint') { renderFoot(); next(); return; }
  if (cur.info) { next(); return; }
  renderFoot('fb', r);
}
function next() {
  sess.i++;
  saveSess();
  if (sess.kind === 'sprint') { if (Date.now() < sess.deadline) { sess.queue.push(sprintEx()); return renderSession(); } return finish(); }
  if (sess.i >= sess.queue.length) return finish();
  renderSession();
}
let sprintTimer = null;
function tickSprint() {
  clearInterval(sprintTimer);
  sprintTimer = setInterval(() => {
    if (!sess || !sess.deadline) return clearInterval(sprintTimer);
    const t = document.getElementById('timer'); const left = Math.max(0, Math.ceil((sess.deadline - Date.now()) / 1000));
    if (t) t.textContent = left;
    if (left <= 0) { clearInterval(sprintTimer); if (view === 'session') finish(); }
  }, 250);
}

function finish() {
  clearSess();
  trackTime();
  clearInterval(sprintTimer);
  const k = sess.kind, mins = Math.max(1, Math.round((Date.now() - sess.start) / 60000));
  let xp = 0, title = '', sub = '';
  const acc = sess.total ? Math.round(sess.correct / sess.total * 100) : 100;
  const before = xpToday();
  if (k === 'lesson') {
    const l = sess.lesson;
    if (l.kind !== 'story') (l.words || []).forEach(w => { const key = wkey(w); if (!S.cards[key]) { const e = sess.err[key] || 0; grade(key, e === 0 ? 3 : e === 1 ? 2 : 1); } });
    const first = !isDone(l);
    S.done[l.id] = {n: (S.done[l.id]?.n || 0) + 1, last: today()};
    xp = (first ? 15 : 8) + (sess.mistakes === 0 ? 5 : 0);
    title = sess.mistakes === 0 ? 'Leçon parfaite' : 'Leçon terminée';
    sub = esc(l.title);
  } else if (k === 'skill' || k === 'grammar') { xp = Math.min(20, 5 + sess.total); title = 'Entraînement terminé'; sub = `${sess.correct} bonnes réponses sur ${sess.total}`;
  } else if (k === 'review' || k === 'extra') { xp = Math.min(20, 5 + sess.total); title = 'Révision terminée'; sub = `${Object.keys(sess.graded).length || sess.total} mots revus`; }
  else if (k === 'sprint') { xp = Math.round(sess.correct / 2); title = sess.correct > S.sprintBest ? 'Nouveau record !' : 'Sprint terminé'; sub = `${sess.correct} bonnes réponses en 60 s`; if (sess.correct > S.sprintBest) S.sprintBest = sess.correct; }
  addXP(xp);
  const reached = before < S.settings.goal && xpToday() >= S.settings.goal;
  view = 'end';
  app.innerHTML = `<div class="end">
    <h1>${title}</h1><p class="muted">${sub}</p>
    <div class="end-stats"><div><b>+${xp}</b><small>xp</small></div><div><b>${acc}%</b><small>précision</small></div><div><b>${k === 'sprint' ? sess.correct : mins + ' min'}</b><small>${k === 'sprint' ? 'score' : 'durée'}</small></div></div>
    ${reached ? '<p class="goal-done">Objectif du jour atteint · série de ' + streakNow() + ' jour' + (streakNow() > 1 ? 's' : '') + '</p>' : `<p class="muted small">Série : ${streakNow()} jour${streakNow() > 1 ? 's' : ''}</p>`}
    <button class="btn primary" data-act="home">Continuer</button></div>`;
  if (reached || (k === 'lesson' && sess.mistakes === 0)) confetti();
  sess = null;
}
function confetti() {
  const cols = ['#141414', '#c8102e', '#bdbdb8'];
  for (let i = 0; i < 40; i++) {
    const c = document.createElement('i'); c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw'; c.style.background = pick(cols); c.style.animationDuration = 1.6 + Math.random() * 1.6 + 's'; c.style.animationDelay = Math.random() * .4 + 's';
    document.body.appendChild(c); setTimeout(() => c.remove(), 3800);
  }
}

/* ---------- événements ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act],[data-go],[data-say]');
  if (!el) return;
  if (el.dataset.go) return go(el.dataset.go);
  if (el.dataset.say && !el.dataset.act) return say(el.dataset.say);
  const a = el.dataset.act;
  if (a === 'closeSheet') { sheet = null; return render(); }
  switch (a) {
    case 'open': return openLesson(el.dataset.id);
    case 'guide': return openGuide(+el.dataset.u);
    case 'tip': { const l = LESSONS.find(x => x.id === el.dataset.id); sheet = `<h2>${esc(l.tip.title)}</h2><div class="tip">${l.tip.body}</div><button class="btn" data-act="closeSheet">Fermer</button>`; return render(); }
    case 'start': return startSession('lesson', LESSONS.find(x => x.id === el.dataset.id));
    case 'startReview': return dueKeys().length ? startSession('review') : toast('Rien à revoir');
    case 'startExtra': return startSession('extra');
    case 'startSprint': return startSession('sprint');
    case 'sayit': return say(el.dataset.t, {vary: el.classList.contains('vary')});
    case 'sayslow': return say(el.dataset.t, {slow: true});
    case 'check': if (cur && !cur.answered) { if (cur.info) answer({ok: true}); else if (cur.check) answer(cur.check()); } return;
    case 'next': return next();
    case 'skipSpeak': S.speakPause = Date.now() + 3600e3; save(); sess.queue = sess.queue.filter((x, i) => i <= sess.i || x.t !== 'speak'); return next();
    case 'quit':
      if (sess && sess.kind === 'sprint') { if (!confirm('Quitter le sprint ?')) return; }
      else { saveSess(); toast('Progression gardée : tu reprendras ici'); }
      clearInterval(sprintTimer); sess = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); if (audioEl) audioEl.pause(); go('home'); return;
    case 'resume': return resumeSess();
    case 'trainSkill': return startSession('skill', null, el.dataset.k);
    case 'trainGram': return startSession('grammar', LESSONS.find(x => x.id === el.dataset.id));
    case 'home': return go('home');
    case 'ins': { const inp = document.getElementById('tin'); if (inp && !inp.disabled) { const p = inp.selectionStart ?? inp.value.length; inp.value = inp.value.slice(0, p) + el.dataset.c + inp.value.slice(p); inp.focus(); inp.setSelectionRange(p + 1, p + 1); refresh(); } return; }
    case 'playAll': return playDialogue(cur.ex.st.lines);
    case 'toggleTr': document.querySelector('.story').classList.toggle('show'); return;
    case 'goal': S.settings.goal = +el.dataset.v; save(); return render();
    case 'rate': S.settings.rate = +el.dataset.v; save(); say('Wie geht es Ihnen?'); return render();
    case 'engine': S.settings.engine = el.dataset.v; save(); render(); return say('Wie geht es Ihnen?');
    case 'gender': S.settings.gender = el.dataset.v; save(); render(); return say('Wie geht es Ihnen?');
    case 'export': { const code = btoa(unescape(encodeURIComponent(JSON.stringify(S)))); sheet = `<h2>Exporter</h2><p class="muted">Copie ce code et garde-le (Notes, mail…).</p><textarea class="code" readonly>${code}</textarea><button class="btn primary" data-act="copy">Copier</button><button class="btn" data-act="closeSheet">Fermer</button>`; return render(); }
    case 'copy': { const t = document.querySelector('textarea.code'); t.select(); (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(() => toast('Copié'), () => { document.execCommand('copy'); toast('Copié'); }); return; }
    case 'import': sheet = `<h2>Importer</h2><p class="muted">Colle ton code de sauvegarde. Cela remplace la progression actuelle.</p><textarea class="code" id="imp"></textarea><button class="btn primary" data-act="doImport">Importer</button><button class="btn" data-act="closeSheet">Annuler</button>`; return render();
    case 'doImport': try { const d = JSON.parse(decodeURIComponent(escape(atob(document.getElementById('imp').value.trim())))); if (!d.cards) throw 0; S = {...DEFAULTS, ...d, settings: {...DEFAULTS.settings, ...d.settings}}; save(); sheet = null; toast('Progression importée'); render(); } catch (err) { toast('Code invalide'); } return;
  }
});
document.addEventListener('change', e => {
  const a = e.target.dataset.act;
  if (a === 'voice') { S.settings.voice = e.target.value; save(); say('Hallo, ich bin deine Stimme.'); }
  if (a === 'vary') { S.settings.vary = e.target.checked; save(); }
  if (a === 'sounds') { S.settings.sounds = e.target.checked; save(); }
  if (a === 'speakset') { S.settings.speak = e.target.checked; S.speakPause = 0; save(); }
});
// clic hors de la feuille
document.addEventListener('click', e => { if (sheet && e.target.classList && e.target.classList.contains('overlay')) { sheet = null; render(); } }, true);
// raccourcis clavier (ordinateur)
document.addEventListener('keydown', e => {
  if (view !== 'session' || !cur || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'Enter') { const n = document.getElementById('nextBtn'); if (n) return n.click(); const b = document.querySelector('[data-act="check"]'); if (b && !b.disabled) b.click(); }
  if (/^[1-4]$/.test(e.key)) { const o = document.querySelectorAll('.opts .opt')[+e.key - 1]; if (o && !o.disabled) o.click(); }
});

/* ---------- démarrage ---------- */
(async function init() {
  try { await loadCourse(); } catch (e) { console.error(e); }
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
