'use strict';
const TYPES = { single: 'un răspuns', multi: 'mai multe răspunsuri', drag: 'trage și plasează', categorize: 'grupe', text: 'răspuns scris', sql: 'scrie interogarea', task: 'problemă cu subîntrebări' };
const MODE = { test: 'Testare', practice: 'Exersare', homework: 'Temă' }, modeOf = s => s.mode || 'test';
const minutesText = m => m ? `${m} minute` : 'fără limită de timp';
const STATUS = { asteptare: 'Neîncepută', activa: 'Activă', expirata: 'Cod expirat', inchisa: 'Închisă' };
const PUPIL = { asteapta: 'Așteaptă', lucru: 'Lucrează', gata: 'Terminat' };
let token = sessionStorage.getItem('panou'), sessions = [], lessons = {}, tasks = {}, questions = null, current = null, attempts = [], timer, msgTimer;

function msg(text, bad) {
  $('msg').textContent = text;
  $('msg').className = bad ? 'bad' : '';
  clearTimeout(msgTimer);
  if (!bad) msgTimer = setTimeout(() => { $('msg').textContent = ''; }, 5000);
}
async function call(action, data) {
  try { return await api(action, { token, ...data }); }
  catch (e) { if (e.code === 'login') logout(e.message); throw e; }
}
// Pentru butoane: opreste dublul clic si arata eroarea.
const act = f => async e => {
  const b = e?.currentTarget;
  if (b) b.disabled = true;
  try { await f(e); } catch (err) { msg(err.message, true); }
  finally { if (b) b.disabled = false; }
};
const button = (text, f, cls) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act(f); return b; };
const when = t => new Date(t).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = m => m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? 'zi' : 'zile'}` : m % 60 === 0 ? `${m / 60} ${m === 60 ? 'oră' : 'ore'}` : `${m} minute`;
const byName = (a, b) => a.localeCompare(b, 'ro', { numeric: true });

/* ---------- Autentificare ---------- */
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  $('loginBtn').disabled = true;
  $('loginError').textContent = '';
  try {
    token = (await api('login', { code: $('loginCode').value })).token;
    sessionStorage.setItem('panou', token);
    $('loginCode').value = '';
    await open();
  } catch (err) { $('loginError').textContent = err.message; }
  finally { $('loginBtn').disabled = false; }
};
function logout(why) {
  token = null; questions = null; current = null;
  sessionStorage.removeItem('panou');
  clearTimeout(timer);
  document.querySelectorAll('.overlay').forEach(o => { o.hidden = true; });
  $('panel').hidden = true;
  $('login').hidden = false;
  $('loginError').textContent = typeof why === 'string' ? why : '';
  $('loginCode').focus();
}
$('logout').onclick = () => logout();
async function open() { await refresh(); $('login').hidden = true; $('panel').hidden = false; tab('sessions'); }
async function refresh() {
  const r = await call('state');
  sessions = r.sessions;
  lessons = r.lessons;
  tasks = r.tasks || {};
  $('oldServer').hidden = r.v >= 3;
  listSessions();
}
const home = () => current && modeOf(current) === 'homework' ? 'homework' : 'sessions'; // lista din care face parte sesiunea deschisa
function tab(name) {
  clearTimeout(timer);
  if (name !== 'session') current = null;
  ['sessions', 'homework', 'session', 'questions', 'account'].forEach(t => { $('tab-' + t).hidden = t !== name; });
  document.querySelectorAll('[data-tab]').forEach(b => {
    if (b.dataset.tab === (name === 'session' ? home() : name)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
document.querySelectorAll('[data-tab]').forEach(b => {
  b.onclick = act(async () => {
    tab(b.dataset.tab);
    if (b.dataset.tab === 'sessions' || b.dataset.tab === 'homework') await refresh();
    if (b.dataset.tab === 'questions') await loadQuestions();
  });
});

/* ---------- Lista sesiunilor ---------- */
const status = s => modeOf(s) === 'homework' ? { asteptare: 'Programată', activa: 'Deschisă', expirata: 'Terminată', inchisa: 'Închisă' }[s.now] : STATUS[s.now];
function listSessions() {
  const row = s => {
    const b = el('button', 'session'), g = el('div', 'grow');
    g.append(el('strong', '', s.title), el('small', '', `${modeOf(s) === 'homework' ? `${when(s.startedAt)} – ${when(s.closesAt)} · ${s.count} probleme` : `${MODE[modeOf(s)]} · ${when(s.createdAt)} · ${s.count} întrebări`} · ${minutesText(s.minutes)} · ${s.pupils} înscrieri`));
    b.append(g, el('span', 'code', s.code), el('span', 'badge ' + s.now, status(s)));
    b.onclick = act(() => openSession(s));
    return b;
  };
  const hw = sessions.filter(s => modeOf(s) === 'homework'), other = sessions.filter(s => modeOf(s) !== 'homework');
  $('sessionList').replaceChildren(...other.map(row));
  $('homeworkList').replaceChildren(...hw.map(row));
  if (!hw.length) $('homeworkList').append(el('p', 'panel', Object.keys(tasks).length ? 'Nu ai nicio temă. Apasă „Temă nouă”.'
    : 'Nu există probleme pentru teme. Intră la Setări și importă din nou fișierul intrebari.json.'));
  if (!other.length) $('sessionList').append(el('p', 'panel', Object.keys(lessons).length ? 'Nu ai nicio sesiune. Apasă „Sesiune nouă”.'
    : 'Nu există întrebări. Intră la Setări și importă fișierul intrebari.json.'));
}

/* ---------- Formularul sesiunii ---------- */
const form = $('sessionForm'), F = form.elements;
const DEFAULTS = { test: { mode: 'test', code: '', title: 'Test SQL: baze de date', count: 30, minutes: 30, attempts: 1, activeMinutes: 60, maxExits: 3, shuffleQ: true, shuffleO: true, balance: true,
  lock: true, showScore: true, showAnswers: false },
  practice: { mode: 'practice', code: '', title: 'Exersare SQL', count: 20, minutes: 0, attempts: 0, activeMinutes: 7 * 1440, maxExits: 0, shuffleQ: true, shuffleO: true, balance: true,
    lock: false, showScore: true, showAnswers: true },
  homework: { mode: 'homework', code: '', title: 'Temă SQL', count: 5, minutes: 60, attempts: 3, activeMinutes: 0, maxExits: 3, shuffleQ: true, shuffleO: true, balance: true,
    lock: true, showScore: true, showAnswers: false } };
const poolOf = () => F.mode.value === 'homework' ? tasks : lessons;
const localTime = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
let editId = null;
const checked = () => [...$('lessonBoxes').querySelectorAll('input:checked')].map(i => i.value);
function poolInfo() {
  const n = checked().reduce((s, l) => s + (poolOf()[l] || 0), 0);
  $('poolInfo').textContent = `${n} ${F.mode.value === 'homework' ? 'probleme' : 'întrebări'} în lecțiile alese. Fiecare elev primește ${F.count.value || 0}, alese la întâmplare.`;
}
// Codul se genereaza singur, fara litere si cifre care se confunda (0/O, 1/I/L).
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(6)), n => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[n % 31]).join('');
$('genCode').onclick = () => { F.code.value = newCode(); };
function modeUI() {
  const m = F.mode.value, p = m === 'practice', h = m === 'homework';
  form.querySelectorAll('[data-only]').forEach(x => { x.hidden = !x.dataset.only.split(' ').includes(m); });
  $('modes').hidden = h;
  F.opensAt.required = F.endsAt.required = h;
  $('countLabel').textContent = h ? 'Probleme pentru un elev' : 'Întrebări pentru un elev';
  $('lessonsLabel').textContent = h ? 'Probleme din' : 'Lecții incluse';
  F.minutes.min = m === 'test' ? 1 : 0;
  $('minNote').textContent = p ? '0 = fără limită de timp' : h ? 'Pentru o încercare. 0 = până la sfârșitul temei.' : 'Același ceas pentru toată clasa, de la Start.';
  $('activeNote').textContent = p ? 'În această perioadă elevii pot intra și repeta testul.' : 'În această perioadă elevii pot intra. Cine întârzie are doar timpul rămas.';
}
function fill(d) {
  F.mode.value = modeOf(d);
  F.code.value = d.code;
  ['title', 'count', 'minutes', 'attempts', 'maxExits'].forEach(k => { F[k].value = d[k]; });
  ['shuffleQ', 'shuffleO', 'balance', 'lock', 'showScore', 'showAnswers'].forEach(k => { F[k].checked = d[k]; });
  const m = d.activeMinutes, u = m && m % 1440 === 0 ? 1440 : m && m % 60 === 0 ? 60 : 1;
  F.activeUnit.value = u;
  F.activeValue.value = m / u;
  if (modeOf(d) === 'homework') {
    const end = new Date(Date.now() + 7 * 86400000).setHours(23, 59, 0, 0);
    F.opensAt.value = localTime(d.startedAt || Date.now());
    F.endsAt.value = localTime(d.closesAt || end);
  }
  modeUI();
}
// La o sesiune noua, felul ales aduce setarile lui; codul scris ramane.
form.querySelectorAll('[name=mode]').forEach(x => { x.onchange = () => { if (editId) modeUI(); else fill({ ...DEFAULTS[F.mode.value], code: F.code.value }); poolInfo(); }; });
function sessionForm(s, mode = 'test') {
  editId = s?.id || null;
  fill(s || { ...DEFAULTS[mode], code: newCode() });
  F.roster.value = (s || sessions[0])?.roster?.join('\n') || '';
  $('lessonBoxes').replaceChildren(...Object.keys(poolOf()).sort(byName).map(l => {
    const lab = el('label', 'check'), i = el('input');
    i.type = 'checkbox'; i.value = l; i.checked = !s || s.lessons.includes(l);
    lab.append(i, `${l} (${poolOf()[l]})`);
    return lab;
  }));
  const hw = F.mode.value === 'homework';
  $('sfTitle').textContent = hw ? (s ? 'Setările temei' : 'Temă nouă') : s ? 'Setările sesiunii' : 'Sesiune nouă';
  $('sfSave').textContent = s ? 'Salvează' : hw ? 'Creează tema' : 'Creează sesiunea';
  $('sfError').textContent = '';
  poolInfo();
  $('sessionBox').hidden = false;
  form.scrollTop = 0;
}
form.oninput = poolInfo;
const setAll = v => { $('lessonBoxes').querySelectorAll('input').forEach(i => { i.checked = v; }); poolInfo(); };
$('allLessons').onclick = () => setAll(true);
$('noLessons').onclick = () => setAll(false);
$('sfCancel').onclick = () => { $('sessionBox').hidden = true; };
$('newSession').onclick = () => sessionForm();
$('newHomework').onclick = () => sessionForm(null, 'homework');
form.onsubmit = async e => {
  e.preventDefault();
  const data = { lessons: checked(), activeMinutes: F.activeValue.value * F.activeUnit.value, roster: F.roster.value.split('\n'), mode: F.mode.value, code: F.code.value };
  ['title', 'count', 'minutes', 'attempts', 'maxExits'].forEach(k => { data[k] = F[k].value; });
  ['shuffleQ', 'shuffleO', 'balance', 'lock', 'showScore', 'showAnswers'].forEach(k => { data[k] = F[k].checked; });
  if (data.mode === 'homework') { data.opensAt = new Date(F.opensAt.value).getTime(); data.endsAt = new Date(F.endsAt.value).getTime(); }
  $('sfSave').disabled = true;
  try {
    const r = await call(editId ? 'updateSession' : 'createSession', { id: editId, data });
    $('sessionBox').hidden = true;
    msg(editId ? 'Setările sunt salvate.' : data.mode === 'homework' ? 'Tema este gata. Trimite linkul. Se deschide singură la data aleasă.' : 'Sesiunea este gata. Trimite linkul, apoi apasă Start.');
    await openSession(r.session);
  } catch (err) { $('sfError').textContent = err.message; }
  finally { $('sfSave').disabled = false; }
};

/* ---------- O sesiune ---------- */
async function openSession(s) {
  current = s;
  tab('session');
  attempts = [];
  drawSession();
  drawPupils();
  await monitor();
}
async function monitor() {
  clearTimeout(timer);
  const id = current?.id;
  if (!id) return;
  try {
    const r = await call('monitor', { id });
    if (current?.id !== id) return;
    current = r.session;
    attempts = r.attempts;
    drawSession();
    drawPupils();
    if ($('msg').className === 'bad') msg('');
  } catch (e) { if (token) msg(e.message, true); }
  if (current?.id === id) timer = setTimeout(monitor, document.hidden ? 20000 : 5000);
}
async function command(action, data = {}) { await call(action, { id: current.id, ...data }); await monitor(); }
function drawSession() {
  const s = current, hw = modeOf(s) === 'homework', link = new URL('./?s=' + s.code, location.href).href, local = ['localhost', '127.0.0.1'].includes(location.hostname);
  $('sTitle').textContent = `${s.title} (${MODE[modeOf(s)].toLowerCase()})`;
  $('sStatus').textContent = status(s);
  $('sStatus').className = 'badge ' + s.now;
  $('sTime').textContent = hw ? `${when(s.startedAt)} – ${when(s.closesAt)}` : s.now === 'activa' ? s.closesAt ? `codul este activ până la ${when(s.closesAt)}` : 'activă până o oprești' : '';
  $('sCode').textContent = s.code;
  $('sPin').textContent = s.pin;
  $('sLink').value = link;
  $('linkNote').textContent = local ? 'Ai deschis panoul prin localhost, deci linkul merge doar pe acest calculator. Pentru elevi, deschide panoul la adresa din fereastra neagră.' : '';
  $('sInfo').textContent = [hw ? `${s.count} probleme pentru un elev` : `${s.count} întrebări din ${s.lessons.length} lecții`, minutesText(s.minutes), s.attempts ? `încercări: ${s.attempts}` : 'încercări nelimitate',
    hw ? '' : `cod activ după Start: ${s.activeMinutes ? span(s.activeMinutes) : 'până îl oprești'}`, s.lock ? 'cu blocare la ieșire' : 'fără blocare',
    s.roster.length ? `${s.roster.length} elevi pe listă` : ''].filter(Boolean).join(' · ');
  const b = [];
  if (s.now === 'asteptare') b.push(button(hw ? 'Deschide acum' : 'Start', () => command('start'), 'primary'));
  if (s.now === 'activa') {
    if (s.closesAt) b.push(hw ? button('+1 zi', () => command('extend', { minutes: 1440 })) : button('+15 minute', () => command('extend', { minutes: 15 })));
    if (!hw) b.push(button('Oprește codul', async () => { if (confirm('Nu mai poate începe nimeni. Cine lucrează își termină testul. Continui?')) await command('stopEntry'); }));
  }
  if (hw ? s.now === 'inchisa' : s.now === 'expirata' || s.now === 'inchisa') b.push(button(hw ? 'Deschide din nou' : 'Pornește din nou', () => command('start'), 'primary'));
  if (s.now === 'activa' || s.now === 'expirata' && !hw) b.push(button('Încheie pentru toți', async () => {
    if (confirm(`${hw ? 'Tema' : 'Testul'} se încheie acum pentru toți elevii, cu răspunsurile salvate până în acest moment. Continui?`)) await command('close');
  }));
  b.push(button('Setări', () => sessionForm(current)));
  b.push(button('Șterge', async () => {
    if (!confirm(`Ștergi ${hw ? 'tema' : 'sesiunea'} „${s.title}” și toate încercările elevilor din ea? Nu se poate anula.`)) return;
    await call('deleteSession', { id: s.id });
    tab(home());
    await refresh();
  }));
  $('sActions').replaceChildren(...b);
}
function drawPupils() {
  const list = [...attempts].sort((a, b) => b.locked - a.locked || byName(a.name, b.name) || a.nr - b.nr);
  $('pTitle').textContent = `Elevi (${new Set(list.map(a => a.name.toLowerCase())).size})`;
  $('pEmpty').hidden = !!list.length;
  $('csv').hidden = !list.length;
  const head = el('tr');
  ['Nume', 'Clasa', 'Încercarea', 'Stare', 'Rezolvate', 'Nota', 'Ieșiri', ''].forEach(t => head.append(el('th', '', t)));
  $('pupils').hidden = !list.length;
  $('pupils').replaceChildren(head, ...list.map(a => {
    const tr = el('tr', a.locked ? 'alert' : ''), acts = el('td');
    const state = el('td'), exits = el('td', '', a.exits || '');
    state.append(el('span', 'badge ' + (a.locked ? 'blocat' : a.state), a.locked ? 'Blocat' : PUPIL[a.state]));
    if (a.state === 'lucru' && a.left != null) state.append(` ${fmt(a.left)}`);
    if (a.reason) state.title = a.reason;
    exits.title = a.log.map(l => `${new Date(l.t).toLocaleTimeString('ro-RO')}: ${l.reason}`).join('\n');
    if (a.locked) acts.append(button('Deblochează', () => command('unlockPupil', { attempt: a.id }), 'primary'));
    if (a.state !== 'asteapta') acts.append(button('Răspunsuri', () => detail(a)));
    if (a.state === 'lucru') acts.append(button('Încheie', async () => { if (confirm(`Închei testul pentru ${a.name}?`)) await command('finishPupil', { attempt: a.id }); }));
    if (a.state === 'gata' && current.attempts) acts.append(button('+1 încercare', async () => {
      await command('extraAttempt', { attempt: a.id }); msg(`${a.name} mai poate încerca o dată.`);
    }));
    acts.append(button('Șterge', async () => {
      if (confirm(`Ștergi încercarea ${a.nr} a elevului ${a.name}? Răspunsurile se pierd.`)) await command('deleteAttempt', { attempt: a.id });
    }));
    tr.append(el('td', '', a.name), el('td', '', a.klass), el('td', '', a.nr), state, el('td', '', a.total ? `${a.done} din ${a.total}` : ''),
      el('td', '', a.state === 'gata' ? `${a.percent}% (${a.score} din ${a.max})` : ''), exits, acts);
    return tr;
  }));
}
async function detail(a) {
  const r = await call('detail', { attempt: a.id });
  $('dTitle').textContent = `${a.name}, încercarea ${a.nr}`;
  // Profesorul poate da sau lua punctul la raspunsurile scrise, dupa ce elevul a terminat.
  const mark = (i, full, b, j) => act(async () => { await call('setMark', { attempt: a.id, i, full, j }); await detail(a); msg('Nota este corectată.'); monitor(); })({ currentTarget: b });
  $('dBody').replaceChildren(...reviewList(r.review, r.state === 'gata' ? mark : null));
  $('detail').hidden = false;
}
$('dClose').onclick = () => { $('detail').hidden = true; };
$('back').onclick = act(async () => { tab(home()); await refresh(); });
$('copyLink').onclick = async () => {
  $('sLink').select();
  try { await navigator.clipboard.writeText($('sLink').value); } catch { document.execCommand('copy'); } // fara https nu exista clipboard
  msg('Linkul este copiat.');
};
function download(name, text, type) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('csv').onclick = () => {
  // Un nume care incepe cu = + - @ nu trebuie sa devina formula in Excel.
  const cell = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replaceAll('"', '""')}"`; };
  const dec = n => n == null ? '' : String(n).replace('.', ',');
  const rows = [['Nume', 'Clasa', 'Încercarea', 'Stare', 'Puncte', 'Din', 'Procent', 'Ieșiri', 'Motiv', 'Început', 'Terminat'],
    ...[...attempts].sort((a, b) => byName(a.name, b.name) || a.nr - b.nr).map(a => [a.name, a.klass, a.nr, PUPIL[a.state], dec(a.score), a.max, a.percent, a.exits, a.reason,
      a.startedAt ? when(a.startedAt) : '', a.endedAt ? when(a.endedAt) : ''])];
  download(`rezultate-${current.code}.csv`, '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n'), 'text/csv');
};

/* ---------- Intrebari ---------- */
async function loadQuestions() {
  if (!questions) { $('qTitle').textContent = 'Se încarcă întrebările…'; questions = (await call('questions')).questions; }
  drawQuestions();
}
function drawQuestions() {
  const names = [...new Set(questions.map(q => q.lesson))].sort(byName), keep = $('fLesson').value;
  $('fLesson').replaceChildren(new Option('Toate lecțiile', ''), ...names.map(l => new Option(`${l} (${questions.filter(q => q.lesson === l).length})`, l)));
  $('fLesson').value = names.includes(keep) ? keep : '';
  $('lessonNames').replaceChildren(...names.map(l => new Option(l, l)));
  filterQuestions();
}
function filterQuestions() {
  const l = $('fLesson').value, t = $('fText').value.trim().toLowerCase();
  const list = questions.filter(q => (!l || q.lesson === l) && (!t || JSON.stringify({ ...q, image: '' }).toLowerCase().includes(t)));
  $('qTitle').textContent = `Întrebări (${list.length}${list.length < questions.length ? ` din ${questions.length}` : ''})`;
  $('qList').replaceChildren(...list.map(q => {
    const row = el('div', 'q'), body = el('div'), acts = el('div', 'acts');
    body.append(el('p', '', q.prompt), el('small', '', `${q.lesson} · ${TYPES[q.type]} · ${q.points || 1} p`));
    acts.append(button('Modifică', () => edit(q)), button('Șterge', async () => {
      if (!confirm('Ștergi întrebarea?')) return;
      await call('deleteQuestion', { id: q.id });
      questions = questions.filter(x => x !== q);
      drawQuestions();
    }));
    row.append(body, acts);
    return row;
  }));
  if (!list.length) $('qList').append(el('p', 'soft', 'Nicio întrebare găsită.'));
}
$('fLesson').onchange = $('fText').oninput = filterQuestions;

const LINES = {
  drag: ['Răspunsuri greșite în plus, câte unul pe rând', 'Opțional. Cele corecte se iau din textul de mai sus.'],
  categorize: ['Afirmațiile, câte una pe rând', 'Grupa, apoi | și textul: Yes | Each column name must be unique.'],
  text: ['Răspunsurile acceptate, câte unul pe rând', 'Literele mari sau mici nu contează.'],
  sql: ['Interogarea corectă', 'Este suficientă o variantă. Serverul rulează interogarea elevului pe tabel și compară rezultatul, deci orice formă corectă primește punctul.']
};
let editing = null, image = '';
function optionRow(o = { text: '' }) {
  const d = el('div', 'option'), c = el('input'), t = el('textarea', 'mono');
  c.type = 'checkbox'; c.checked = !!o.correct; c.setAttribute('aria-label', 'Corect');
  t.value = o.text; t.rows = Math.min(8, o.text.split('\n').length); t.setAttribute('aria-label', 'Textul variantei');
  c.onchange = () => { if (c.checked && $('eType').value === 'single') $('eOptions').querySelectorAll('input').forEach(x => { x.checked = x === c; }); };
  const x = el('button', '', 'Scoate'); x.type = 'button'; x.onclick = () => d.remove();
  d.append(c, t, x);
  return d;
}
// Un subpunct: felul, textul si raspunsul corect.
const STEP = { sql: ['Comandă SQL', 'Comanda corectă. Orice altă formă cu același rezultat primește punctul.'], text: ['Răspuns scris', 'Răspunsurile acceptate, câte unul pe rând.'],
  single: ['Alege varianta', 'Variantele, câte una pe rând. Pune * în fața celei corecte.'] };
function stepRow(s = { kind: 'sql', prompt: '', accepted: [] }) {
  const d = el('div', 'step'), k = el('select'), p = el('textarea'), a = el('textarea', 'mono'), h = el('small'), x = el('button', '', 'Scoate subîntrebarea');
  k.append(...Object.entries(STEP).map(([v, t]) => new Option(t[0], v)));
  k.value = s.kind; k.setAttribute('aria-label', 'Felul subîntrebării'); k.dataset.f = 'kind';
  p.value = s.prompt; p.rows = 2; p.placeholder = 'Textul subîntrebării'; p.setAttribute('aria-label', p.placeholder); p.dataset.f = 'prompt';
  a.value = s.kind === 'single' ? s.options.map(o => (o.correct ? '*' : '') + o.text).join('\n') : s.accepted.join('\n'); a.rows = 3; a.setAttribute('aria-label', 'Răspunsul corect'); a.dataset.f = 'answer';
  k.onchange = () => { h.textContent = STEP[k.value][1]; };
  k.onchange();
  x.type = 'button'; x.onclick = () => d.remove();
  d.append(k, p, a, h, x);
  return d;
}
function readSteps() {
  return [...$('eSteps').children].map((d, i) => {
    const f = n => d.querySelector(`[data-f=${n}]`).value.trim(), kind = f('kind'), prompt = f('prompt'), lines = f('answer').split('\n').map(s => s.trim()).filter(Boolean), no = t => { throw new Error(`Subîntrebarea ${letter(i)} ${t}`); };
    if (!prompt) no('nu are text.');
    if (!lines.length) no('nu are răspuns corect.');
    if (kind === 'sql') return { kind, prompt, accepted: [f('answer')] };
    if (kind === 'text') return { kind, prompt, accepted: lines };
    const options = lines.map(l => l[0] === '*' ? { text: l.slice(1).trim(), correct: true } : { text: l });
    if (options.length < 2 || options.filter(o => o.correct).length !== 1) no('are nevoie de cel puțin două variante și o singură steluță.');
    return { kind, prompt, options };
  });
}
$('addStep').onclick = () => $('eSteps').append(stepRow());
function typeUI() {
  const t = $('eType').value, opts = t === 'single' || t === 'multi';
  $('forDrag').hidden = t !== 'drag';
  $('forCat').hidden = t !== 'categorize';
  $('forOptions').hidden = !opts;
  $('forLines').hidden = opts || t === 'task';
  $('forSteps').hidden = t !== 'task';
  $('forCode').hidden = $('forPoints').hidden = t === 'task';
  $('tablesHelp').textContent = t === 'sql' || t === 'task' ? (t === 'task' ? 'Opțional, dacă elevul pornește de la tabele gata făcute. ' : '') + 'Primul rând este numele tabelului, al doilea are coloanele, apoi datele, separate prin |. Un rând gol începe alt tabel.'
    : 'Opțional. Coloane separate prin |, primul rând este antetul. Un rând gol începe alt tabel.';
  $('eTables').placeholder = t === 'sql' || t === 'task' ? 'Pupils\nID | Name | Grade\n1 | Ana | 9\n2 | Dan | 7' : 'Type | Color\nSedan | Red';
  if (LINES[t]) [$('linesLabel').textContent, $('linesHelp').textContent] = LINES[t];
}
function imgUI() { $('imgState').textContent = image ? 'Imagine adăugată.' : 'Opțional.'; $('imgDel').hidden = !image; }
function edit(q) {
  editing = q || null;
  q = q || { type: 'single', prompt: '', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], lesson: $('fLesson').value };
  $('eLesson').value = q.lesson;
  $('eType').value = q.type;
  $('ePrompt').value = q.prompt;
  $('eTemplate').value = q.template || '';
  $('eGroups').value = (q.groups || ['Yes', 'No']).join(', ');
  $('eOptions').replaceChildren(...(q.options || [{ text: '' }, { text: '' }]).map(optionRow));
  $('eSteps').replaceChildren(...(q.steps || [undefined]).map(s => stepRow(s)));
  $('eLines').value = (q.type === 'drag' ? q.extra || [] : q.type === 'categorize' ? q.items.map(i => `${i.group} | ${i.text}`) : q.accepted || []).join('\n');
  $('eCode').value = q.code || '';
  $('eTables').value = q.tables || '';
  $('ePoints').value = q.points || 1;
  $('eImage').value = '';
  image = q.image || '';
  $('edError').textContent = '';
  typeUI(); imgUI();
  $('editor').hidden = false;
  $('ePrompt').focus();
}
function build() {
  const type = $('eType').value, lines = $('eLines').value.split('\n').map(s => s.trim()).filter(Boolean);
  const q = { type, prompt: $('ePrompt').value.trim(), points: Number($('ePoints').value) || 1, lesson: $('eLesson').value.trim() };
  if (editing) { q.id = editing.id; if (editing.src) q.src = editing.src; }
  if (!q.prompt) throw new Error('Scrie textul întrebării.');
  if (type === 'single' || type === 'multi') {
    q.options = [...$('eOptions').children].map(d => ({ text: d.querySelector('textarea').value.trim(), ...(d.querySelector('input').checked && { correct: true }) })).filter(o => o.text);
    const ok = q.options.filter(o => o.correct).length;
    if (q.options.length < 2) throw new Error('Scrie cel puțin două variante.');
    if (type === 'single' && ok !== 1) throw new Error('Bifează exact un răspuns corect.');
    if (!ok) throw new Error('Bifează răspunsurile corecte.');
  } else if (type === 'drag') {
    q.template = $('eTemplate').value.trim();
    if (!/\[\[.+?\]\]/.test(q.template)) throw new Error('Pune cel puțin un răspuns între [[ și ]].');
    q.extra = lines;
  } else if (type === 'categorize') {
    q.groups = $('eGroups').value.split(',').map(s => s.trim()).filter(Boolean);
    if (q.groups.length < 2) throw new Error('Scrie cel puțin două grupe.');
    q.items = lines.map(l => {
      const k = l.indexOf('|'), group = q.groups.find(g => g.toLowerCase() === l.slice(0, k).trim().toLowerCase());
      if (k < 0 || !group) throw new Error(`Rândul „${l}” trebuie să înceapă cu una dintre grupe, apoi |.`);
      return { group, text: l.slice(k + 1).trim() };
    });
    if (!q.items.length) throw new Error('Scrie cel puțin o afirmație.');
  } else if (type === 'task') {
    q.steps = readSteps();
    if (!q.steps.length) throw new Error('Adaugă cel puțin o subîntrebare.');
    q.points = q.steps.length;
  } else if (type === 'sql') {
    q.accepted = [$('eLines').value.trim()];
    if (!q.accepted[0]) throw new Error('Scrie interogarea corectă.');
    if (!$('eTables').value.trim()) throw new Error('Scrie tabelul pe care lucrează elevul.');
  } else {
    q.accepted = lines;
    if (!lines.length) throw new Error('Scrie cel puțin un răspuns acceptat.');
  }
  if (type !== 'task' && $('eCode').value.trim()) q.code = $('eCode').value.trimEnd();
  if ($('eTables').value.trim()) q.tables = $('eTables').value.replace(/^\n+|\s+$/g, '');
  if (image) q.image = image;
  return q;
}
$('eType').onchange = typeUI;
$('addOption').onclick = () => $('eOptions').append(optionRow());
$('imgDel').onclick = () => { image = ''; $('eImage').value = ''; imgUI(); };
// Micsoreaza imaginea, ca testul sa se incarce repede.
$('eImage').onchange = async () => {
  const f = $('eImage').files[0];
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f), k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height)), c = el('canvas');
    c.width = bmp.width * k; c.height = bmp.height * k;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0, c.width, c.height);
    image = c.toDataURL('image/webp', .85);
    imgUI();
  } catch { $('edError').textContent = 'Imaginea nu poate fi citită.'; }
};
$('addQ').onclick = () => edit();
$('edCancel').onclick = () => { $('editor').hidden = true; };
$('edForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const q = build();
    q.id = (await call('saveQuestion', { question: q })).id;
    if (editing) questions[questions.indexOf(editing)] = q; else questions.push(q);
    $('editor').hidden = true;
    drawQuestions();
    msg('Întrebarea este salvată.');
  } catch (err) { $('edError').textContent = err.message; }
};

/* ---------- Setari ---------- */
$('codeForm').onsubmit = async e => {
  e.preventDefault();
  if ($('newCode').value !== $('newCode2').value) return msg('Cele două coduri nu sunt la fel.', true);
  try {
    token = (await call('changeCode', { code: $('newCode').value })).token;
    sessionStorage.setItem('panou', token);
    e.target.reset();
    msg('Codul este schimbat.');
  } catch (err) { msg(err.message, true); }
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const f = $('importFile').files[0];
  $('importFile').value = '';
  if (!f) return;
  try {
    let data;
    try { data = JSON.parse(await f.text()); } catch { throw new Error('Fișierul nu este valid.'); }
    msg('Se importă…');
    const r = await call('importQuestions', { questions: data.questions });
    questions = null;
    await refresh();
    msg(`Import reușit: ${r.added} întrebări noi, ${r.total} în total.`);
  } catch (err) { msg(err.message, true); }
};
$('exportBtn').onclick = act(async () => {
  const { questions: list } = await call('questions');
  download('intrebari.json', JSON.stringify({ questions: list }, null, 1), 'application/json');
});

if (token) open().catch(e => { if (token) logout(e.message); }); else logout();
