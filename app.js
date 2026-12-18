'use strict';
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const STORE = 'test-activ';
let box, test, st, armed = false, tick;

const save = () => localStorage.setItem(STORE, JSON.stringify(st));
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
const show = id => ['start', 'exam', 'result'].forEach(s => { $(s).hidden = s !== id; });
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const range = n => [...Array(n).keys()];
const fmt = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/* ---------- Întrebări: spații libere, corectare ---------- */
// "[[WHERE]] state = 'UT'" -> bucăți de text și spații cu răspunsul lor
const parts = q => q.template.split(/(\[\[.+?\]\])/).map(p => /^\[\[.+\]\]$/.test(p) ? { blank: p.slice(2, -2) } : { text: p });
const blanks = q => parts(q).filter(p => p.blank != null).map(p => p.blank);
const tokens = q => [...new Set([...blanks(q), ...(q.extra || [])])];
const normText = s => (s || '').trim().replace(/\s+/g, ' ').toUpperCase();

// Întoarce o fracție 0..1
function grade(q, a) {
  if (a == null) return 0;
  if (q.type === 'single') return q.options[a]?.correct ? 1 : 0;
  if (q.type === 'multi') return q.options.every((o, i) => !!o.correct === a.includes(i)) ? 1 : 0;
  if (q.type === 'text') return q.accepted.some(x => normText(x) === normText(a)) ? 1 : 0;
  if (q.type === 'categorize') return q.items.filter((it, i) => a[i] === it.group).length / q.items.length;
  const b = blanks(q);
  return b.filter((x, i) => a[i] === x).length / b.length;
}
function answered(q, a) {
  if (a == null) return false;
  if (q.type === 'single') return true;
  if (q.type === 'multi') return a.length > 0;
  if (q.type === 'text') return a.trim() !== '';
  const need = q.type === 'categorize' ? q.items.length : blanks(q).length;
  return range(need).every(i => a[i] != null);
}
function describe(q, a) {
  if (!a && a !== 0) return '(fără răspuns)';
  if (q.type === 'single') return q.options[a].text;
  if (q.type === 'multi') return a.map(i => q.options[i].text).join(' ; ') || '(fără răspuns)';
  if (q.type === 'text') return a;
  if (q.type === 'categorize') return q.items.map((it, i) => `${it.text} → ${a[i] ?? '?'}`).join('\n');
  return blanks(q).map((_, i) => `${i + 1}. ${a[i] ?? '?'}`).join('\n');
}
function correctAnswer(q) {
  if (q.type === 'single' || q.type === 'multi') return q.options.filter(o => o.correct).map(o => o.text).join(' ; ');
  if (q.type === 'text') return q.accepted.join(' / ');
  if (q.type === 'categorize') return q.items.map(i => `${i.text} → ${i.group}`).join('\n');
  return blanks(q).map((b, i) => `${i + 1}. ${b}`).join('\n');
}

/* ---------- Ecran complet și blocare ---------- */
const fsSupported = !!document.documentElement.requestFullscreen;
async function goFullscreen() {
  if (!fsSupported) return;
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  // În Chrome/Edge prinde și Alt+Tab, tasta Windows, Esc.
  try { await navigator.keyboard?.lock?.(); } catch { /* browserul nu permite */ }
}
function arm() {
  armed = false;
  setTimeout(() => {
    if (!st || st.result || st.locked) return;
    armed = true;
    checkPresence('a ieșit din ecranul complet');
  }, 800);
}
function checkPresence(reason) {
  if (document.hidden || !document.hasFocus() || (fsSupported && !document.fullscreenElement)) violation(reason);
}
function violation(reason) {
  if (!armed || !st || st.result || st.locked) return;
  armed = false;
  st.exits++;
  st.log.push({ t: new Date().toISOString(), reason });
  st.locked = true;
  save();
  if (test.maxExits > 0 && st.exits >= test.maxExits) return finish('prea multe ieșiri din test');
  showLock();
}
function showLock() {
  $('confirm').hidden = true;
  $('exam').inert = true;
  $('question').hidden = true;
  $('lockText').textContent = `Ai părăsit pagina testului (ieșirea ${st.exits}${test.maxExits > 0 ? ` din ${test.maxExits}` : ''}). Ridică mâna și cheamă profesorul.`
    + (test.maxExits > 0 ? ` La ieșirea ${test.maxExits} testul se încheie automat.` : '');
  $('lockError').textContent = '';
  $('unlock').value = '';
  $('lock').hidden = false;
}
const teacherOk = async value => value.trim() !== '' && await Vault.hash(value, test.id) === test.unlockHash;

$('lockForm').onsubmit = async e => {
  e.preventDefault();
  try { await goFullscreen(); } catch { $('lockError').textContent = 'Browserul a refuzat ecranul complet. Apasă din nou.'; return; }
  if (!await teacherOk($('unlock').value)) { $('lockError').textContent = 'Cod greșit.'; return; }
  if (st.result) return;
  st.locked = false;
  save();
  $('lock').hidden = true;
  $('exam').inert = false;
  $('question').hidden = false;
  render();
  arm();
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) violation('a ieșit din ecranul complet'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) violation('a schimbat fila sau a minimizat fereastra'); });
window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) violation('a trecut în altă fereastră'); }, 150));
window.addEventListener('beforeunload', e => { if (st && !st.result) { e.preventDefault(); e.returnValue = ''; } });
['contextmenu', 'copy', 'cut', 'paste', 'dragover', 'drop'].forEach(t =>
  document.addEventListener(t, e => { if (st && !st.result) e.preventDefault(); }));
document.addEventListener('keydown', e => {
  if (!st || st.result) return;
  const altGr = e.getModifierState('AltGraph'); // diacritice
  if (((e.ctrlKey || e.altKey || e.metaKey) && !altGr) || /^F\d+$/.test(e.key) || e.key === 'Escape') e.preventDefault();
}, true);

/* ---------- Start ---------- */
async function init() {
  if (!window.crypto?.subtle) return fail('Pagina trebuie deschisă prin https (GitHub Pages) sau din aplicația profesorului.');
  try {
    const r = await fetch('test.enc.json', { cache: 'no-store' });
    if (!r.ok) throw 0;
    box = await r.json();
  } catch { return fail('Testul nu a putut fi încărcat. Verifică internetul și reîncarcă pagina.'); }
  $('startTitle').textContent = document.title = box.title;
  const old = load();
  if (old && old.id === box.id) {
    $('name').value = old.name; $('klass').value = old.klass;
    $('name').readOnly = $('klass').readOnly = true;
    $('resumeNote').hidden = false;
    $('resumeNote').textContent = old.result ? 'Testul a fost deja dat pe acest calculator. Introdu codul testului ca să vezi rezultatul.'
      : 'Ai un test început. Introdu codul testului ca să continui; profesorul trebuie să îl deblocheze.';
    $('startBtn').textContent = old.result ? 'Vezi rezultatul' : 'Continuă testul';
  }
}
function fail(msg) { $('startError').textContent = msg; $('startBtn').disabled = true; }

$('startForm').onsubmit = async e => {
  e.preventDefault();
  if (!box) return;
  $('startError').textContent = '';
  $('startBtn').disabled = true;
  try {
    try { test = await Vault.decrypt(box, $('code').value); }
    catch { $('startError').textContent = 'Codul testului este greșit.'; return; }

    const old = load();
    const resume = old && old.id === test.id;
    if (resume && old.result) { st = old; return showResult(); }
    try { await goFullscreen(); }
    catch { $('startError').textContent = 'Testul are nevoie de ecran complet. Permite-l și apasă din nou.'; return; }

    if (resume) {
      st = old;
      // Pagina a fost închisă sau reîncărcată în timpul testului.
      if (!st.locked) { st.exits++; st.log.push({ t: new Date().toISOString(), reason: 'a închis sau a reîncărcat pagina' }); st.locked = true; }
    } else {
      let order = range(test.questions.length);
      if (test.shuffle || test.count < order.length) shuffle(order);
      order = order.slice(0, test.count);
      if (!test.shuffle) order.sort((a, b) => a - b);
      st = { id: test.id, name: $('name').value.trim(), klass: $('klass').value.trim(), order, opts: {}, answers: {},
        marked: {}, cur: 0, startedAt: Date.now(), exits: 0, log: [], locked: false, result: null };
      order.forEach(qi => {
        const q = test.questions[qi];
        const n = q.options ? q.options.length : q.type === 'drag' ? tokens(q).length : 0;
        // Cuvintele de tras se amestecă mereu, altfel ordinea lor dă răspunsul.
        st.opts[qi] = test.shuffle || q.type === 'drag' ? shuffle(range(n)) : range(n);
      });
    }
    save();
    show('exam');
    $('who').textContent = `${st.name}, ${st.klass}`;
    render();
    if (Date.now() >= endsAt()) return finish('timp expirat');
    tick = setInterval(onTick, 500);
    onTick();
    if (st.locked) {
      if (test.maxExits > 0 && st.exits >= test.maxExits) finish('prea multe ieșiri din test');
      else showLock();
    } else arm();
  } finally { $('startBtn').disabled = false; }
};

const endsAt = () => st.startedAt + test.minutes * 60000;
function onTick() {
  const left = endsAt() - Date.now();
  $('timer').textContent = fmt(left);
  $('timer').classList.toggle('low', left < 5 * 60000);
  if (left <= 0) finish('timp expirat');
}

/* ---------- Întrebarea curentă ---------- */
const HINT = {
  single: 'Alege un singur răspuns.', multi: 'Alege toate răspunsurile corecte.', text: 'Scrie răspunsul.',
  categorize: 'Alege grupa potrivită pentru fiecare rând.',
  drag: 'Trage fiecare răspuns în locul potrivit sau apasă pe răspuns, apoi pe loc. Un răspuns poate fi folosit de mai multe ori.'
};
function setAnswer(qi, a) { st.answers[qi] = a; save(); renderGrid(); }

function renderTables(text) {
  const wrap = el('div', 'tables');
  text.trim().split(/\n\s*\n/).forEach(block => {
    const t = el('table');
    block.trim().split('\n').forEach((line, r) => {
      const tr = el('tr');
      line.split('|').forEach(c => tr.append(el(r ? 'td' : 'th', '', c.trim())));
      t.append(tr);
    });
    wrap.append(t);
  });
  return wrap;
}

function render() {
  const qi = st.order[st.cur], q = test.questions[qi], box = $('question');
  box.replaceChildren(el('p', 'qnum', `Întrebarea ${st.cur + 1} din ${st.order.length}`), el('div', 'prompt', q.prompt));
  if (q.image) { const i = el('img'); i.src = q.image; i.alt = ''; i.draggable = false; box.append(i); }
  if (q.tables) box.append(renderTables(q.tables));
  if (q.code) box.append(el('pre', '', q.code));
  box.append(el('p', 'hint', HINT[q.type]));
  ({ single: choice, multi: choice, categorize, drag, text: textInput })[q.type](box, q, qi);
  box.scrollTop = 0;
  $('prevBtn').disabled = st.cur === 0;
  $('nextBtn').disabled = st.cur === st.order.length - 1;
  $('markBtn').textContent = st.marked[qi] ? 'Scoate marcajul' : 'Marchează';
  renderGrid();
}
function renderGrid() {
  let done = 0;
  $('grid').replaceChildren(...st.order.map((qi, i) => {
    const b = el('button', '', i + 1), ok = answered(test.questions[qi], st.answers[qi]);
    if (ok) { done++; b.classList.add('done'); }
    if (st.marked[qi]) b.classList.add('marked');
    if (i === st.cur) b.classList.add('now');
    b.setAttribute('aria-label', `Întrebarea ${i + 1}${ok ? ', cu răspuns' : ''}${st.marked[qi] ? ', marcată' : ''}`);
    b.onclick = () => go(i);
    return b;
  }));
  $('progress').textContent = `${done} din ${st.order.length} rezolvate`;
  return done;
}
function go(i) { if (i >= 0 && i < st.order.length) { st.cur = i; save(); render(); } }

function choice(box, q, qi) {
  const multi = q.type === 'multi';
  const btns = st.opts[qi].map(oi => {
    const b = el('button', 'opt' + (multi ? ' multi' : ''));
    b.append(el('span', '', q.options[oi].text));
    b.onclick = () => {
      const a = st.answers[qi];
      if (multi) setAnswer(qi, (a || []).includes(oi) ? a.filter(x => x !== oi) : [...(a || []), oi]);
      else setAnswer(qi, oi);
      paint();
    };
    box.append(b);
    return [b, oi];
  });
  function paint() {
    const a = st.answers[qi];
    btns.forEach(([b, oi]) => {
      const on = multi ? (a || []).includes(oi) : a === oi;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
  }
  paint();
}

function categorize(box, q, qi) {
  q.items.forEach((it, i) => {
    const row = el('div', 'cat');
    row.append(el('span', '', it.text));
    const btns = q.groups.map(g => {
      const b = el('button', '', g);
      b.onclick = () => { setAnswer(qi, { ...st.answers[qi], [i]: g }); paint(); };
      row.append(b);
      return b;
    });
    const paint = () => btns.forEach((b, k) => {
      const on = st.answers[qi]?.[i] === q.groups[k];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
    paint();
    box.append(row);
  });
}

function drag(box, q, qi) {
  const toks = tokens(q);
  let picked = null;
  const tpl = el('div', 'template'), bank = el('div', 'tokens');
  const slots = [], tokBtns = [];
  const pick = t => { picked = t; tokBtns.forEach(b => b.classList.toggle('on', b.textContent === t)); };
  const put = (i, t) => {
    const a = { ...st.answers[qi] };
    if (t == null) delete a[i]; else a[i] = t;
    setAnswer(qi, a);
    pick(null);
    paint();
  };
  const paint = () => slots.forEach((s, i) => {
    const v = st.answers[qi]?.[i];
    s.textContent = v ?? '\u00a0';
    s.classList.toggle('full', v != null);
    s.setAttribute('aria-label', `Locul ${i + 1}: ${v ?? 'gol'}`);
  });
  parts(q).forEach(p => {
    if (p.blank == null) return tpl.append(p.text);
    const i = slots.length, s = el('button', 'slot');
    s.onclick = () => put(i, picked); // fără răspuns ales: golește locul
    s.ondragover = e => { e.preventDefault(); s.classList.add('over'); };
    s.ondragleave = () => s.classList.remove('over');
    s.ondrop = e => {
      e.preventDefault(); s.classList.remove('over');
      const t = e.dataTransfer.getData('text/plain');
      if (toks.includes(t)) put(i, t);
    };
    slots.push(s);
    tpl.append(s);
  });
  st.opts[qi].forEach(k => {
    const t = toks[k], b = el('button', 'token', t);
    b.draggable = true;
    b.ondragstart = e => e.dataTransfer.setData('text/plain', t);
    b.onclick = () => pick(picked === t ? null : t);
    tokBtns.push(b);
    bank.append(b);
  });
  paint();
  box.append(tpl, bank);
}

function textInput(box, q, qi) {
  const i = el('input');
  i.style.maxWidth = '420px';
  i.value = st.answers[qi] || '';
  i.setAttribute('aria-label', 'Răspunsul tău');
  i.spellcheck = false;
  i.oninput = () => setAnswer(qi, i.value);
  box.append(i);
}

$('prevBtn').onclick = () => go(st.cur - 1);
$('nextBtn').onclick = () => go(st.cur + 1);
$('markBtn').onclick = () => { const qi = st.order[st.cur]; st.marked[qi] = !st.marked[qi]; save(); render(); };
$('finishBtn').onclick = () => {
  const left = st.order.length - renderGrid();
  $('confirmText').textContent = (left ? `Întrebări fără răspuns complet: ${left}. ` : 'Ai răspuns la toate întrebările. ') + 'După încheiere nu mai poți modifica nimic.';
  $('confirm').hidden = false;
};
$('confirmNo').onclick = () => { $('confirm').hidden = true; };
$('confirmYes').onclick = () => finish('încheiat de elev');

/* ---------- Final ---------- */
function finish(reason) {
  if (st.result) return;
  clearInterval(tick);
  armed = false;
  let score = 0, max = 0;
  const details = st.order.map(qi => {
    const q = test.questions[qi], pts = q.points || 1, got = grade(q, st.answers[qi]) * pts;
    score += got; max += pts;
    return { nr: qi + 1, got: Math.round(got * 100) / 100, max: pts };
  });
  score = Math.round(score * 100) / 100;
  st.result = { score, max, percent: Math.round(score / max * 100), reason, endedAt: Date.now(), details, sent: false,
    uid: crypto.randomUUID() };
  st.locked = false;
  save();
  navigator.keyboard?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showResult();
}
function showResult() {
  const r = st.result;
  $('lock').hidden = $('confirm').hidden = true;
  $('question').hidden = false;
  $('exam').inert = false;
  show('result');
  $('resWho').textContent = `${st.name}, ${st.klass}`;
  $('resScore').textContent = test.showScore ? `${r.percent}%` : '';
  $('resInfo').textContent = [test.showScore && `${r.score} din ${r.max} puncte`, `motiv: ${r.reason}`, `ieșiri din pagină: ${st.exits}`,
    `durată: ${fmt(r.endedAt - st.startedAt)}`].filter(Boolean).join(' · ');
  $('review').replaceChildren(...(test.showAnswers ? st.order.map((qi, i) => {
    const q = test.questions[qi], a = st.answers[qi], g = grade(q, a), d = el('div', 'rev');
    d.append(el('p', '', `${i + 1}. ${q.prompt}`), el('p', g === 1 ? 'ok' : 'no', `Răspunsul tău: ${describe(q, a)}`));
    if (g < 1) d.append(el('p', 'ok', `Corect: ${correctAnswer(q)}`));
    return d;
  }) : []));
  send();
}
async function send() {
  const r = st.result, note = $('resSend'), again = $('resendBtn');
  again.hidden = true;
  if (!test.resultsUrl) { note.textContent = 'Arată acest ecran profesorului.'; return; }
  if (r.sent) { note.textContent = 'Rezultatul a ajuns la profesor.'; return; }
  note.textContent = 'Se trimite rezultatul…';
  try {
    const resp = await fetch(test.resultsUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ uid: r.uid, test: test.title, name: st.name, klass: st.klass, score: r.score, max: r.max, percent: r.percent,
        reason: r.reason, exits: st.exits, log: st.log, startedAt: st.startedAt, endedAt: r.endedAt, details: r.details }) });
    if (!(await resp.json()).ok) throw 0;
    r.sent = true;
    save();
    note.textContent = 'Rezultatul a ajuns la profesor.';
  } catch {
    note.textContent = 'Rezultatul nu s-a trimis. Nu închide pagina și cheamă profesorul.';
    again.hidden = false;
  }
}
$('resendBtn').onclick = send;
$('againForm').onsubmit = async e => {
  e.preventDefault();
  if (!await teacherOk($('againCode').value)) { $('againError').textContent = 'Cod greșit.'; return; }
  localStorage.removeItem(STORE);
  location.reload();
};

init();
