'use strict';
const STORE = 'test-activ';
let st = null;       // ce se pastreaza in browser: incercarea, raspunsurile, iesirile netrimise
let info, questions; // de la server
let ready = false, startsAt = 0; // testare: elevul a apasat „Sunt gata”, testul porneste singur
let armed = false, done = false, endsAt = 0, tick, saveAt = 0, saving = null, pollTimer;

const save = () => { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* fara stocare: raman copiile de pe server */ } };
const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };
const forget = () => { st = null; try { localStorage.removeItem(STORE); } catch { /* nimic */ } };
const show = id => ['start', 'lobby', 'exam', 'result'].forEach(s => { $(s).hidden = s !== id; });
const running = () => !!questions && !done;
const practice = () => info?.mode === 'practice';
const homework = () => info?.mode === 'homework';
const repeats = m => m === 'practice' || m === 'homework';
const day = t => new Date(t).toLocaleString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const minutesText = m => m ? `${m} minute` : 'fără limită de timp';
const who = () => [st.name, st.klass].filter(Boolean).join(', ');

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
    $('startInfo').textContent = `${i.mode === 'practice' ? 'Exersare: ' : ''}${i.count} ${i.mode === 'homework' ? 'probleme' : 'întrebări'}, ${minutesText(i.minutes)}. `
      + (i.mode === 'homework' ? `Deschisă de ${day(i.opensAt)} până ${day(i.endsAt)}. ` : '') + (i.status === 'inchisa' || i.status === 'expirata'
      ? 'Codul nu mai este activ.' : i.attempts ? `Încercări: ${i.attempts}.` : 'Încercări nelimitate.');
  } catch (e) { $('startError').textContent = e.message; }
}
async function join(code, name, klass) {
  const r = await api('join', { code, name, klass });
  st = { attempt: r.attempt, sid: r.info.id, mode: r.info.mode, code: r.info.code, name: r.name, klass: r.klass, nr: r.nr, phase: r.resume ? 'lucru' : 'asteapta',
    answers: [], marked: {}, cur: 0, events: [], n: 0 };
  save();
  await openLobby();
}
$('startForm').onsubmit = async e => {
  e.preventDefault();
  $('startError').textContent = '';
  $('startBtn').disabled = true;
  try {
    await join($('code').value, $('name').value, $('klass').value);
  } catch (err) { $('startError').textContent = err.message; }
  finally { $('startBtn').disabled = false; }
};

/* ---------- Asteptarea startului ---------- */
const setInfo = i => { info = i; startsAt = Date.now() + (i.startsIn || 0); };
async function openLobby() {
  setInfo(await api('info', { id: st.sid, code: st.code }));
  ready = false;
  show('lobby');
  $('lobbyTitle').textContent = document.title = info.title;
  $('lobbyWho').textContent = who() + (st.nr > 1 ? `, încercarea ${st.nr}` : '');
  $('leaveBtn').hidden = st.phase === 'lucru';
  const what = homework() ? 'probleme cu subîntrebări' : 'întrebări';
  const rules = [info.minutes ? `Ai ${info.minutes} minute pentru ${info.count} ${what}. Răspunsurile se salvează singure.`
    : `Ai ${info.count} ${what}, fără limită de timp. Răspunsurile se salvează singure.`];
  if (practice()) rules.push('Poți ieși din pagină și continua mai târziu, cu același nume și același cod.', 'Poți face testul de câte ori vrei. De fiecare dată primești alte întrebări.');
  else if (homework()) {
    rules.push(`Tema este deschisă de ${day(info.opensAt)} până ${day(info.endsAt)}. La sfârșit se încheie singură.`,
      info.attempts ? `Poți face tema de cel mult ${info.attempts} ori.` : 'Poți face tema de câte ori vrei.', 'Când scrii o comandă SQL, rezultatul apare imediat sub ea.');
  } else if (st.nr === 1) rules.push('Testul începe la toți în același timp, când profesorul apasă Start.');
  if (!practice()) rules.push('Numele tău apare peste întrebări, deci se vede cine a făcut o poză.');
  if (info.lock && homework()) rules.push('Pagina se deschide pe tot ecranul. Dacă ieși, se blochează. Atunci o deblochează profesorul sau închei încercarea și începi alta.');
  else if (info.lock) rules.push('Testul se deschide pe tot ecranul. Dacă ieși din pagină, se blochează și doar profesorul îl poate debloca.', 'Timpul curge și cât testul este blocat.');
  if (info.lock && info.maxExits) rules.push(`La ieșirea ${info.maxExits} testul se încheie singur.`);
  $('lobbyRules').replaceChildren(...rules.map(t => el('li', '', t)));
  lobbyState();
}
function lobbyState() {
  clearTimeout(pollTimer);
  const s = info.status, again = st.phase === 'lucru', left = startsAt - Date.now(), test = !practice() && !homework(), open = s === 'activa';
  const soon = open && left > 0; // numaratoarea de dupa Start
  $('beginBtn').disabled = !again && (ready || !(open || test && s === 'asteptare'));
  $('beginBtn').textContent = again ? (homework() ? 'Continuă tema' : 'Continuă testul') : ready ? 'Ești gata' : test && (soon || !open) ? 'Sunt gata' : homework() ? 'Începe tema' : 'Începe testul';
  $('lobbyState').textContent = again ? 'Ai un test început.' + (info.minutes ? ' Timpul curge.' : '')
    : homework() && !open && s === 'asteptare' ? `Ești înscris. Tema se deschide ${day(info.opensAt)}.`
    : soon ? `Testul începe în ${Math.ceil(left / 1000)} secunde.` + (ready ? '' : ' Apasă „Sunt gata”.')
    : s === 'asteptare' ? (!test ? 'Ești înscris. Așteaptă ca profesorul să pornească sesiunea.'
      : ready ? 'Ești gata. Testul începe singur când profesorul apasă Start. Rămâi pe această pagină.' : 'Ești înscris. Apasă „Sunt gata” și așteaptă profesorul.')
    : open ? (ready ? 'Testul începe…' : 'Poți începe.') : 'Codul nu mai este activ. Cheamă profesorul.';
  if (again || !(s === 'asteptare' || open)) return;
  if (homework() && !open) { pollTimer = setTimeout(async () => { try { setInfo(await api('info', { id: st.sid, code: st.code }, 1)); } catch { /* se reincearca */ } if (!$('lobby').hidden) lobbyState(); }, Math.min(Math.max(left, 0) + 500 + Math.random() * 3000, 60000)); return; }
  if (soon) { pollTimer = setTimeout(lobbyState, 250); return; }
  if (open && ready) { pollTimer = setTimeout(begin, Math.random() * 1500); return; } // nu intreaba toti in aceeasi secunda
  pollTimer = setTimeout(async () => {
    try { setInfo(await api('info', { id: st.sid, code: st.code }, 1)); $('lobbyError').textContent = ''; }
    catch (e) { $('lobbyError').textContent = e.message; }
    if (!$('lobby').hidden) lobbyState();
  }, (open ? 15000 : 4000) + Math.random() * 1500);
}
$('leaveBtn').onclick = () => { clearTimeout(pollTimer); ready = false; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); forget(); show('start'); showInfo(); };

$('beginBtn').onclick = async () => {
  $('lobbyError').textContent = '';
  $('beginBtn').disabled = true;
  clearTimeout(pollTimer);
  if (info.lock) {
    try { await goFullscreen(); }
    catch { $('lobbyError').textContent = 'Testul are nevoie de ecran complet. Permite-l și apasă din nou.'; lobbyState(); return; }
  }
  if (st.phase !== 'lucru' && (info.status !== 'activa' || startsAt > Date.now())) { ready = true; lobbyState(); return; }
  await begin();
};
async function begin() {
  ready = false;
  $('beginBtn').disabled = true;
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
    endsAt = r.left == null ? Infinity : Date.now() + r.left;
    // Prima salvare noteaza pe server ca elevul a inceput; la testare toti incep odata, deci se imprastie.
    saveAt = Date.now() + (again ? 30000 : 1000 + Math.random() * 9000);
    document.body.classList.toggle('noselect', !practice());
    save();
    show('exam');
    $('who').textContent = who();
    $('timer').hidden = endsAt === Infinity;
    watermark();
    $('finishBtn').textContent = homework() ? 'Încheie tema' : 'Încheie testul';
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
    if (e.code !== 'asteapta' && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
}

// Numele elevului peste intrebari: o poza facuta cu alt telefon arata de la cine vine.
function watermark() {
  const text = `${who()} · ${new Date().toLocaleDateString('ro-RO')}`.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`), w = Math.max(300, text.length * 10 + 70);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="170"><text x="16" y="125" transform="rotate(-16 16 125)" font-family="Segoe UI,Arial,sans-serif" font-size="17" fill="#17242e" fill-opacity=".13">${text}</text></svg>`;
  $('mark').style.backgroundImage = practice() ? 'none' : `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}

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
      endsAt = r.left == null ? Infinity : Date.now() + r.left;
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
  if (left < Infinity) $('timer').textContent = fmt(left);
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
  $('lockText').textContent = `Ai părăsit pagina testului (ieșirea ${st.exits}${m ? ` din ${m}` : ''}). ${homework() ? 'Scrie-i profesorului sau închei încercarea.' : 'Ridică mâna și cheamă profesorul.'}`
    + (m ? ` La ieșirea ${m} ${homework() ? 'încercarea' : 'testul'} se încheie singur${homework() ? 'ă' : ''}.` : '');
  $('lockError').textContent = '';
  $('unlock').value = '';
  $('pinLabel').hidden = false;
  $('lockBtn').textContent = 'Deblochează';
  $('lockEnd').hidden = !homework(); // acasa profesorul nu este langa elev
  $('lock').hidden = false;
}
// Profesorul a deblocat din panou; elevul trebuie sa apese, ca browserul sa permita ecranul complet.
function unlocked() {
  st.locked = false;
  save();
  $('lockText').textContent = 'Profesorul a deblocat testul.';
  $('pinLabel').hidden = $('lockEnd').hidden = true;
  $('lockBtn').textContent = 'Revin la test';
  $('lockError').textContent = '';
}
$('lockEnd').onclick = () => { if (confirm('Încercarea se încheie cu răspunsurile de până acum. Continui?')) finish(); };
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
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) return;
  violation('a ieșit din ecranul complet');
  if (ready && info.lock && !$('lobby').hidden) { ready = false; $('lobbyError').textContent = 'Ai ieșit din ecranul complet. Apasă din nou butonul.'; lobbyState(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) return; violation('a schimbat fila sau a minimizat fereastra'); if (running() && practice()) sync(); });
window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) violation('a trecut în altă fereastră'); }, 150));
window.addEventListener('beforeunload', e => { if (running() && !practice()) { e.preventDefault(); e.returnValue = ''; } });
['contextmenu', 'copy', 'cut', 'paste', 'dragover', 'drop'].forEach(t =>
  document.addEventListener(t, e => { if (running() && !practice()) e.preventDefault(); }));
document.addEventListener('keydown', e => {
  if (!running() || !info.lock) return;
  const altGr = e.getModifierState('AltGraph'); // diacritice
  if (((e.ctrlKey || e.altKey || e.metaKey) && !altGr) || /^F\d+$/.test(e.key) || e.key === 'Escape') e.preventDefault();
}, true);

/* ---------- Intrebarea curenta ---------- */
const HINT = {
  single: 'Alege un singur răspuns.', multi: 'Alege toate răspunsurile corecte.', text: 'Scrie răspunsul.', sql: 'Scrie interogarea SQL.', task: 'Rezolvă toate subpunctele. Fiecare comandă lucrează pe tabelele de mai sus.',
  categorize: 'Alege grupa potrivită pentru fiecare rând.',
  drag: 'Trage fiecare răspuns în locul potrivit sau apasă pe răspuns, apoi pe loc. Un răspuns poate fi folosit de mai multe ori.'
};
function answered(v, a) {
  if (a == null) return false;
  if (v.type === 'single') return true;
  if (v.type === 'multi') return a.length > 0;
  if (v.type === 'task') return v.steps.every((_, i) => a[i] != null && String(a[i]).trim() !== '');
  if (v.type === 'text' || v.type === 'sql') return a.trim() !== '';
  const n = v.type === 'categorize' ? v.items.length : v.parts.filter(p => p == null).length;
  return Array.from({ length: n }).every((_, i) => a[i] != null);
}
function setAnswer(a) { st.answers[st.cur] = a; changed(); renderGrid(); }
function render() {
  const v = questions[st.cur], box = $('question');
  box.replaceChildren(el('p', 'qnum', `${v.type === 'task' ? 'Problema' : 'Întrebarea'} ${st.cur + 1} din ${questions.length}`), ...questionHead(v), el('p', 'hint', HINT[v.type]));
  ({ single: choice, multi: choice, categorize, drag, text: textInput, sql: sqlInput, task: taskInput })[v.type](box, v);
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
function sqlInput(box) { box.append(sqlArea(st.answers[st.cur], setAnswer)); }
function sqlArea(value, onInput) {
  const t = el('textarea', 'sql');
  t.rows = 6;
  t.maxLength = 3000;
  t.value = value || '';
  t.setAttribute('aria-label', 'Interogarea ta');
  t.spellcheck = false;
  ['autocomplete', 'autocorrect', 'autocapitalize'].forEach(k => t.setAttribute(k, 'off'));
  t.oninput = () => onInput(t.value);
  return t;
}

/* ---------- Problema cu subintrebari: elevul vede imediat ce face comanda lui ---------- */
function taskInput(box, v) {
  const views = [], set = (i, x) => setAnswer({ ...st.answers[st.cur], [i]: x });
  let timer;
  v.steps.forEach((s, i) => {
    const d = el('div', 'step'), a = st.answers[st.cur]?.[i];
    d.append(el('p', 'step-q', `${letter(i)} ${s.prompt}`));
    if (s.kind === 'single') {
      const btns = s.options.map((t, k) => {
        const b = el('button', 'opt');
        b.append(el('span', '', t));
        b.onclick = () => { set(i, k); paint(); };
        d.append(b);
        return b;
      });
      const paint = () => btns.forEach((b, k) => { const on = st.answers[st.cur]?.[i] === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      paint();
    } else if (s.kind === 'text') {
      const f = el('input');
      f.style.maxWidth = '420px'; f.maxLength = 200; f.value = a || ''; f.spellcheck = false;
      f.setAttribute('aria-label', `Răspunsul la ${letter(i)}`);
      f.oninput = () => set(i, f.value);
      d.append(f);
    } else {
      const t = sqlArea(a, x => { set(i, x); clearTimeout(timer); timer = setTimeout(simulate, 200); });
      t.rows = 4;
      t.setAttribute('aria-label', `Comanda la ${letter(i)}`);
      views[i] = el('div', 'sim');
      d.append(t, views[i]);
    }
    box.append(d);
  });
  function simulate() {
    if (!views.length || !box.contains(views.find(Boolean))) return;
    let db;
    try { db = sqlStart(v.tables); } catch { return; }
    v.steps.forEach((s, i) => { if (s.kind === 'sql') db = simStep(views[i], st.answers[st.cur]?.[i], db); });
  }
  simulate();
}
function simStep(box, text, db) {
  if (!text?.trim()) { box.replaceChildren(el('p', 'soft', 'Rezultatul apare aici în timp ce scrii.')); return db; }
  let out;
  try { out = sqlExec(text, db); } catch { out = { db, steps: [], error: 'Comanda nu poate fi rulată.' }; }
  let draft = null;
  // CREATE TABLE neterminat: arata coloanele scrise pana acum.
  if (out.error && /create\s+table/i.test(text)) for (const t of [text + ')', text.slice(0, text.lastIndexOf(',')) + ')']) {
    try { const r = sqlExec(t, db); if (!r.error && r.steps.at(-1)?.kind === 'create') { draft = r; break; } } catch { /* inca nu se poate */ }
  }
  const nodes = [], shown = draft || out, touched = [...new Set(shown.steps.map(s => s.table).filter(Boolean))];
  if (out.error) nodes.push(el('p', 'sim-note', (draft ? 'Neterminat: ' : '') + out.error));
  shown.steps.forEach(s => {
    if (s.res) nodes.push(simTable('Rezultat', s.res.cols.map(c => /^c\d+$/.test(c) ? '(fără nume)' : c), s.res.rows));
    if (s.dropped) nodes.push(el('p', 'soft', `Tabelul ${s.dropped} a fost șters.`));
  });
  touched.forEach(n => { const t = shown.db.find(x => x.name === n); if (t) nodes.push(simTable(t.name, t.cols, t.rows, t.def)); });
  box.replaceChildren(...nodes);
  return out.db;
}
function simTable(name, cols, rows, def) {
  const wrap = el('div', 'scroll'), t = el('table'), head = el('tr'), low = s => s.toLowerCase(), has = (u, c) => u?.c.some(x => low(x) === low(c));
  t.append(el('caption', '', name));
  cols.forEach((c, i) => {
    const th = el('th', '', c), d = def?.cols[i];
    if (d && !d.loose) {
      const fk = def.fk.find(f => has(f, c));
      th.append(el('small', '', [sqlTypeText(d), has(def.pk, c) ? 'PRIMARY KEY' : d.nn && 'NOT NULL', def.uq.some(u => has(u, c)) && 'UNIQUE', d.ident && 'IDENTITY', d.dv && 'DEFAULT', fk && `→ ${fk.t}`].filter(Boolean).join(' · ')));
    }
    head.append(th);
  });
  t.append(head, ...rows.slice(0, 100).map(r => { const tr = el('tr'); r.forEach(x => tr.append(el('td', x == null ? 'null' : '', x == null ? 'NULL' : typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : x))); return tr; }));
  wrap.append(t);
  if (!rows.length) wrap.append(el('p', 'soft', 'Niciun rând.'));
  return wrap;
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
  $('resTitle').textContent = { practice: 'Exersare încheiată', homework: 'Temă încheiată' }[st.mode] || 'Test încheiat';
  $('againBtn').textContent = repeats(st.mode) ? 'Mai fac o dată' : 'Înapoi la început';
  $('againError').textContent = '';
  $('resWho').textContent = [r.name, r.klass].filter(Boolean).join(', ') + (r.nr > 1 ? `, încercarea ${r.nr}` : '');
  $('resScore').textContent = r.percent != null ? `${r.percent}%` : '';
  $('resInfo').textContent = [r.percent != null && `${r.score} din ${r.max} puncte`, r.reason, r.exits && `ieșiri din pagină: ${r.exits}`,
    `durată: ${fmt(r.time)}`].filter(Boolean).join(' · ');
  $('review').replaceChildren(...reviewList(r.review || []));
}
$('againBtn').onclick = async () => {
  const { code, name, klass, mode } = st;
  if (!repeats(mode)) { forget(); location.href = '?s=' + code; return; }
  $('againBtn').disabled = true;
  try {
    questions = null; done = false; saving = null;
    await join(code, name, klass);
  } catch (e) { done = true; $('againError').textContent = e.message; }
  finally { $('againBtn').disabled = false; }
};

init();
