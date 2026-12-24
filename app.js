'use strict';
const STORE = 'test-activ';
let st = null;       // ce se pastreaza in browser: incercarea, raspunsurile, iesirile netrimise
let info, questions; // de la server
let armed = false, done = false, endsAt = 0, tick, saveAt = 0, saving = null, pollTimer;

const save = () => { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* fara stocare: raman copiile de pe server */ } };
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
const forget = () => { st = null; try { localStorage.removeItem(STORE); } catch { /* nimic */ } };
const show = id => ['start', 'lobby', 'exam', 'result'].forEach(s => { $(s).hidden = s !== id; });
const running = () => !!questions && !done;

/* ---------- Intrarea ---------- */
async function init() {
  const code = new URLSearchParams(location.search).get('s') || '';
  $('code').value = code;
  st = load();
  if (st && code && st.code !== code.toUpperCase() && st.phase !== 'lucru') forget();
  if (st) {
    try {
      const r = await api('check', { attempt: st.attempt });
      if (r.result) return showResult(r.result);
      return await openLobby();
    } catch (e) {
      if (e.code !== 'sters') { $('startError').textContent = e.message + ' Reîncarcă pagina.'; $('startBtn').disabled = true; return; }
      forget();
    }
  }
  if (code) showInfo();
  else $('startInfo').hidden = true;
}
async function showInfo() {
  try {
    const i = await api('info', { code: $('code').value });
    $('startTitle').textContent = document.title = i.title;
    $('startInfo').hidden = false;
    $('startInfo').textContent = `${i.count} întrebări, ${i.minutes} minute. ` + (i.status === 'inchisa' || i.status === 'expirata'
      ? 'Codul nu mai este activ.' : i.attempts ? `Încercări: ${i.attempts}.` : 'Încercări nelimitate.');
  } catch (e) { $('startError').textContent = e.message; }
}
$('startForm').onsubmit = async e => {
  e.preventDefault();
  $('startError').textContent = '';
  $('startBtn').disabled = true;
  try {
    const r = await api('join', { code: $('code').value, name: $('name').value, klass: $('klass').value });
    st = { attempt: r.attempt, code: r.info.code, name: r.name, klass: r.klass, nr: r.nr, phase: 'asteapta', answers: [], marked: {}, cur: 0, events: [], n: 0 };
    save();
    await openLobby();
  } catch (err) { $('startError').textContent = err.message; }
  finally { $('startBtn').disabled = false; }
};

/* ---------- Asteptarea startului ---------- */
async function openLobby() {
  info = await api('info', { code: st.code });
  show('lobby');
  $('lobbyTitle').textContent = document.title = info.title;
  $('lobbyWho').textContent = `${st.name}, ${st.klass}` + (st.nr > 1 ? `, încercarea ${st.nr}` : '');
  $('leaveBtn').hidden = st.phase === 'lucru';
  const rules = [`Ai ${info.minutes} minute pentru ${info.count} întrebări. Răspunsurile se salvează singure.`];
  if (info.lock) rules.push('Testul se deschide pe tot ecranul. Dacă ieși din pagină, se blochează și doar profesorul îl poate debloca.', 'Timpul curge și cât testul este blocat.');
  if (info.lock && info.maxExits) rules.push(`La ieșirea ${info.maxExits} testul se încheie singur.`);
  $('lobbyRules').replaceChildren(...rules.map(t => el('li', '', t)));
  lobbyState();
}
function lobbyState() {
  clearTimeout(pollTimer);
  const s = info.status, again = st.phase === 'lucru';
  $('beginBtn').disabled = !again && s !== 'activa';
  $('beginBtn').textContent = again ? 'Continuă testul' : 'Începe testul';
  $('lobbyState').textContent = again ? 'Ai un test început. Timpul curge.' : s === 'asteptare' ? 'Ești înscris. Așteaptă ca profesorul să pornească testul.'
    : s === 'activa' ? 'Testul a pornit. Poți începe.' : 'Codul nu mai este activ. Cheamă profesorul.';
  if (!again && (s === 'asteptare' || s === 'activa')) pollTimer = setTimeout(async () => {
    try { info = await api('info', { code: st.code }, 1); $('lobbyError').textContent = ''; }
    catch (e) { $('lobbyError').textContent = e.message; }
    if (!$('lobby').hidden) lobbyState();
  }, (s === 'activa' ? 15000 : 5000) + Math.random() * 2000);
}
$('leaveBtn').onclick = () => { clearTimeout(pollTimer); forget(); show('start'); showInfo(); };

$('beginBtn').onclick = async () => {
  $('lobbyError').textContent = '';
  $('beginBtn').disabled = true;
  if (info.lock) {
    try { await goFullscreen(); }
    catch { $('lobbyError').textContent = 'Testul are nevoie de ecran complet. Permite-l și apasă din nou.'; lobbyState(); return; }
  }
  try {
    const r = await api('begin', { attempt: st.attempt });
    if (r.result) return showResult(r.result);
    clearTimeout(pollTimer);
    const again = st.phase === 'lucru';
    info = r.info;
    questions = r.questions;
    // Copia din browser este mai noua decat cea de pe server, daca exista.
    st.answers = questions.map((_, i) => st.answers[i] ?? r.answers[i] ?? null);
    st.phase = 'lucru';
    st.locked = r.locked;
    st.exits = r.exits;
    st.n = Math.max(st.n, r.lastEvent);
    endsAt = Date.now() + r.left;
    saveAt = Date.now() + 30000;
    save();
    show('exam');
    $('who').textContent = `${st.name}, ${st.klass}`;
    render();
    tick = setInterval(onTick, 500);
    onTick();
    if (again && info.lock && !st.locked) { armed = true; violation('a închis sau a reîncărcat pagina'); }
    else if (st.locked) showLock();
    else arm();
  } catch (e) {
    $('lobbyError').textContent = e.message;
    if (e.code === 'sters') { forget(); show('start'); $('startError').textContent = e.message; }
    else lobbyState();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
};

/* ---------- Salvarea ---------- */
// Raspunsurile pleaca grupat (la 12-20 s), iesirile din pagina imediat.
const changed = () => { save(); saveAt = Math.min(saveAt, Date.now() + 12000 + Math.random() * 8000); };
function sync() {
  saving ??= (async () => {
    saveAt = Date.now() + 35000 + Math.random() * 15000;
    try {
      const sent = st.events.slice();
      const r = await api('save', { attempt: st.attempt, answers: st.answers, events: sent }, 2);
      if (done) return;
      $('net').textContent = '';
      st.events = st.events.filter(e => !sent.includes(e));
      save();
      if (r.result) return showResult(r.result);
      endsAt = Date.now() + r.left;
      st.exits = r.exits;
      if (st.locked && !r.locked && !st.events.length) unlocked();
    } catch (e) {
      if (e.code === 'sters') { done = true; forget(); location.reload(); return; }
      $('net').textContent = 'Fără legătură. Răspunsurile sunt păstrate aici.';
      saveAt = Date.now() + 8000;
    }
  })().finally(() => { saving = null; });
  return saving;
}
function onTick() {
  const left = endsAt - Date.now();
  $('timer').textContent = fmt(left);
  $('timer').classList.toggle('low', left < 5 * 60000);
  if (done) return;
  if (left <= 0) return finish();
  if (st.locked && !$('lock').hidden && Date.now() >= saveAt - 30000 && !saving) sync(); // blocat: intreaba mai des
  else if (Date.now() >= saveAt) sync();
}

/* ---------- Ecran complet si blocare ---------- */
const fsSupported = !!document.documentElement.requestFullscreen;
async function goFullscreen() {
  if (!fsSupported) return;
  if (!document.fullscreenElement) await Promise.race([document.documentElement.requestFullscreen({ navigationUI: 'hide' }),
    wait(5000).then(() => { if (!document.fullscreenElement) throw new Error('fara raspuns'); })]);
  // In Chrome/Edge, pe https, prinde si Alt+Tab, tasta Windows, Esc.
  try { await navigator.keyboard?.lock?.(); } catch { /* browserul nu permite */ }
}
function arm() {
  armed = false;
  if (!info.lock) return;
  setTimeout(() => {
    if (!running() || st.locked) return;
    armed = true;
    if (document.hidden || !document.hasFocus() || (fsSupported && !document.fullscreenElement)) violation('a ieșit din ecranul complet');
  }, 800);
}
function violation(reason) {
  if (!armed || !running() || st.locked) return;
  armed = false;
  st.locked = true;
  st.exits = (st.exits || 0) + 1;
  st.events.push({ n: ++st.n, reason });
  save();
  showLock();
  if (saving) saving.then(() => { if (!done) sync(); }); else sync();
}
function showLock() {
  $('confirm').hidden = true;
  $('exam').inert = true;
  $('question').hidden = true;
  const m = info.maxExits;
  $('lockText').textContent = `Ai părăsit pagina testului (ieșirea ${st.exits}${m ? ` din ${m}` : ''}). Ridică mâna și cheamă profesorul.`
    + (m ? ` La ieșirea ${m} testul se încheie singur.` : '');
  $('lockError').textContent = '';
  $('unlock').value = '';
  $('pinLabel').hidden = false;
  $('lockBtn').textContent = 'Deblochează';
  $('lock').hidden = false;
}
// Profesorul a deblocat din panou; elevul trebuie sa apese, ca browserul sa permita ecranul complet.
function unlocked() {
  st.locked = false;
  save();
  $('lockText').textContent = 'Profesorul a deblocat testul.';
  $('pinLabel').hidden = true;
  $('lockBtn').textContent = 'Revin la test';
  $('lockError').textContent = '';
}
$('lockForm').onsubmit = async e => {
  e.preventDefault();
  $('lockError').textContent = '';
  try { await goFullscreen(); } catch { $('lockError').textContent = 'Browserul a refuzat ecranul complet. Apasă din nou.'; return; }
  if (st.locked) {
    if (!$('unlock').value.trim()) { $('lockError').textContent = 'Codul îl scrie profesorul.'; return; }
    $('lockBtn').disabled = true;
    try {
      while (saving) await saving;
      if (st.events.length) await sync(); // iesirea trebuie sa ajunga pe server inaintea deblocarii
      if (done) return;
      if (st.events.length) throw new Error('Nu există legătură cu serverul. Încearcă din nou.');
      await api('unlock', { attempt: st.attempt, pin: $('unlock').value });
    } catch (err) { $('lockError').textContent = err.message; return; }
    finally { $('lockBtn').disabled = false; }
    if (done) return;
    st.locked = false;
    save();
  }
  $('lock').hidden = true;
  $('exam').inert = false;
  $('question').hidden = false;
  render();
  arm();
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) violation('a ieșit din ecranul complet'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) violation('a schimbat fila sau a minimizat fereastra'); });
window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) violation('a trecut în altă fereastră'); }, 150));
window.addEventListener('beforeunload', e => { if (running()) { e.preventDefault(); e.returnValue = ''; } });
['contextmenu', 'copy', 'cut', 'paste', 'dragover', 'drop'].forEach(t =>
  document.addEventListener(t, e => { if (running()) e.preventDefault(); }));
document.addEventListener('keydown', e => {
  if (!running() || !info.lock) return;
  const altGr = e.getModifierState('AltGraph'); // diacritice
  if (((e.ctrlKey || e.altKey || e.metaKey) && !altGr) || /^F\d+$/.test(e.key) || e.key === 'Escape') e.preventDefault();
}, true);

/* ---------- Intrebarea curenta ---------- */
const HINT = {
  single: 'Alege un singur răspuns.', multi: 'Alege toate răspunsurile corecte.', text: 'Scrie răspunsul.',
  categorize: 'Alege grupa potrivită pentru fiecare rând.',
  drag: 'Trage fiecare răspuns în locul potrivit sau apasă pe răspuns, apoi pe loc. Un răspuns poate fi folosit de mai multe ori.'
};
function answered(v, a) {
  if (a == null) return false;
  if (v.type === 'single') return true;
  if (v.type === 'multi') return a.length > 0;
  if (v.type === 'text') return a.trim() !== '';
  const n = v.type === 'categorize' ? v.items.length : v.parts.filter(p => p == null).length;
  return Array.from({ length: n }).every((_, i) => a[i] != null);
}
function setAnswer(a) { st.answers[st.cur] = a; changed(); renderGrid(); }
function render() {
  const v = questions[st.cur], box = $('question');
  box.replaceChildren(el('p', 'qnum', `Întrebarea ${st.cur + 1} din ${questions.length}`), ...questionHead(v), el('p', 'hint', HINT[v.type]));
  ({ single: choice, multi: choice, categorize, drag, text: textInput })[v.type](box, v);
  box.scrollTop = 0;
  $('prevBtn').disabled = st.cur === 0;
  $('nextBtn').disabled = st.cur === questions.length - 1;
  $('markBtn').textContent = st.marked[st.cur] ? 'Scoate marcajul' : 'Marchează';
  renderGrid();
}
function renderGrid() {
  let n = 0;
  $('grid').replaceChildren(...questions.map((v, i) => {
    const b = el('button', '', i + 1), ok = answered(v, st.answers[i]);
    if (ok) { n++; b.classList.add('done'); }
    if (st.marked[i]) b.classList.add('marked');
    if (i === st.cur) b.classList.add('now');
    b.setAttribute('aria-label', `Întrebarea ${i + 1}${ok ? ', cu răspuns' : ''}${st.marked[i] ? ', marcată' : ''}`);
    b.onclick = () => go(i);
    return b;
  }));
  $('progress').textContent = `${n} din ${questions.length} rezolvate`;
  return n;
}
function go(i) { if (i >= 0 && i < questions.length) { st.cur = i; save(); render(); } }

function choice(box, v) {
  const multi = v.type === 'multi';
  const btns = v.options.map((t, i) => {
    const b = el('button', 'opt' + (multi ? ' multi' : ''));
    b.append(el('span', '', t));
    b.onclick = () => {
      const a = st.answers[st.cur] || [];
      setAnswer(!multi ? i : a.includes(i) ? a.filter(x => x !== i) : [...a, i]);
      paint();
    };
    box.append(b);
    return b;
  });
  const paint = () => btns.forEach((b, i) => {
    const a = st.answers[st.cur], on = multi ? (a || []).includes(i) : a === i;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  paint();
}
function categorize(box, v) {
  v.items.forEach((t, i) => {
    const row = el('div', 'cat');
    row.append(el('span', '', t));
    const btns = v.groups.map(g => {
      const b = el('button', '', g);
      b.onclick = () => { setAnswer({ ...st.answers[st.cur], [i]: g }); paint(); };
      row.append(b);
      return b;
    });
    const paint = () => btns.forEach((b, k) => {
      const on = st.answers[st.cur]?.[i] === v.groups[k];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
    paint();
    box.append(row);
  });
}
function drag(box, v) {
  let picked = null;
  const tpl = el('div', 'template'), bank = el('div', 'tokens'), slots = [], tokBtns = [];
  const pick = t => { picked = t; tokBtns.forEach(b => b.classList.toggle('on', b.textContent === t)); };
  const paint = () => slots.forEach((s, i) => {
    const a = st.answers[st.cur]?.[i];
    s.textContent = a ?? '\u00a0';
    s.classList.toggle('full', a != null);
    s.setAttribute('aria-label', `Locul ${i + 1}: ${a ?? 'gol'}`);
  });
  const put = (i, t) => {
    const a = { ...st.answers[st.cur] };
    if (t == null) delete a[i]; else a[i] = t;
    setAnswer(a);
    pick(null);
    paint();
  };
  v.parts.forEach(p => {
    if (p != null) return tpl.append(p);
    const i = slots.length, s = el('button', 'slot');
    s.onclick = () => put(i, picked); // fara raspuns ales: goleste locul
    s.ondragover = e => { e.preventDefault(); s.classList.add('over'); };
    s.ondragleave = () => s.classList.remove('over');
    s.ondrop = e => {
      e.preventDefault(); s.classList.remove('over');
      const t = e.dataTransfer.getData('text/plain');
      if (v.tokens.includes(t)) put(i, t);
    };
    slots.push(s);
    tpl.append(s);
  });
  v.tokens.forEach(t => {
    const b = el('button', 'token', t);
    b.draggable = true;
    b.ondragstart = e => e.dataTransfer.setData('text/plain', t);
    b.onclick = () => pick(picked === t ? null : t);
    tokBtns.push(b);
    bank.append(b);
  });
  paint();
  box.append(tpl, bank);
}
function textInput(box) {
  const i = el('input');
  i.style.maxWidth = '420px';
  i.maxLength = 200;
  i.value = st.answers[st.cur] || '';
  i.setAttribute('aria-label', 'Răspunsul tău');
  i.spellcheck = false;
  i.oninput = () => setAnswer(i.value);
  box.append(i);
}
$('prevBtn').onclick = () => go(st.cur - 1);
$('nextBtn').onclick = () => go(st.cur + 1);
$('markBtn').onclick = () => { st.marked[st.cur] = !st.marked[st.cur]; save(); render(); };
$('finishBtn').onclick = () => {
  const left = questions.length - renderGrid();
  $('confirmText').textContent = (left ? `Întrebări fără răspuns complet: ${left}. ` : 'Ai răspuns la toate întrebările. ') + 'După încheiere nu mai poți modifica nimic.';
  $('confirm').hidden = false;
};
$('confirmNo').onclick = () => { $('confirm').hidden = true; };
$('confirmYes').onclick = () => finish();

/* ---------- Final ---------- */
async function finish() {
  if (done) return;
  done = true;
  armed = false;
  $('confirm').hidden = $('lock').hidden = true;
  $('exam').inert = true;
  $('sending').hidden = false;
  $('sendAgain').hidden = true;
  $('sendText').textContent = 'Nu închide pagina.';
  try { showResult((await api('finish', { attempt: st.attempt, answers: st.answers, events: st.events }, 8)).result); }
  catch (e) {
    $('sendText').textContent = e.message + ' Nu închide pagina și cheamă profesorul.';
    $('sendAgain').hidden = false;
  }
}
$('sendAgain').onclick = () => { done = false; finish(); };
function showResult(r) {
  done = true;
  clearInterval(tick);
  clearTimeout(pollTimer);
  st.phase = 'gata';
  save();
  navigator.keyboard?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('lock').hidden = $('confirm').hidden = $('sending').hidden = true;
  $('exam').inert = false;
  show('result');
  document.title = r.title;
  $('resWho').textContent = `${r.name}, ${r.klass}` + (r.nr > 1 ? `, încercarea ${r.nr}` : '');
  $('resScore').textContent = r.percent != null ? `${r.percent}%` : '';
  $('resInfo').textContent = [r.percent != null && `${r.score} din ${r.max} puncte`, r.reason, r.exits && `ieșiri din pagină: ${r.exits}`,
    `durată: ${fmt(r.time)}`].filter(Boolean).join(' · ');
  $('review').replaceChildren(...reviewList(r.review || []));
}
$('againBtn').onclick = () => { const c = st.code; forget(); location.href = '?s=' + c; };

init();
