'use strict';
// Folosit si de pagina elevului, si de panoul profesorului.
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const fmt = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600);
  return (h ? h + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');
};
const wait = ms => new Promise(r => setTimeout(r, ms));

// Reincearca singur cand internetul sau serverul are o problema de moment.
async function api(action, data = {}, tries = 4) {
  if (!window.API) throw new Error('Serverul nu este configurat încă. Pașii sunt în CITESTE-MA.md.');
  for (let i = 1; ; i++) {
    let out;
    try {
      const r = await fetch(window.API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ do: action, ...data }) });
      out = await r.json();
    } catch { out = { ok: false, code: 'retry', error: 'Nu există legătură cu serverul. Verifică internetul.' }; }
    if (out.ok) return out;
    if (out.code !== 'retry' || i >= tries) throw Object.assign(new Error(out.error || 'Eroare'), { code: out.code });
    await wait(i * 1000 + Math.random() * 1500);
  }
}

function renderTables(text) {
  const wrap = el('div', 'tables');
  text.replace(/^\n+|\n+$/g, '').split(/\n[ \t]*\n/).forEach(block => {
    const t = el('table');
    block.split('\n').forEach((line, r) => {
      const tr = el('tr');
      line.split('|').forEach(c => tr.append(el(r ? 'td' : 'th', '', c.trim())));
      t.append(tr);
    });
    wrap.append(t);
  });
  return wrap;
}
// Partea comuna a unei intrebari: text, imagine, tabele, cod.
function questionHead(v) {
  const out = [el('div', 'prompt', v.prompt)];
  if (v.image) { const i = el('img'); i.src = v.image; i.alt = ''; i.draggable = false; out.push(i); }
  if (v.tables) out.push(renderTables(v.tables));
  if (v.code) out.push(el('pre', '', v.code));
  return out;
}
function describe(v, a) {
  const none = '(fără răspuns)';
  if (a == null) return none;
  if (v.type === 'single') return (v.options || [])[a] ?? none;
  if (v.type === 'multi') return a.map(i => (v.options || [])[i]).join('\n') || none;
  if (v.type === 'text') return String(a) || none;
  if (v.type === 'categorize') return v.items.map((t, i) => `${t} → ${a[i] ?? '?'}`).join('\n');
  let n = 0;
  return v.parts.map(p => p ?? `[${a[n++] ?? '?'}]`).join('');
}
function describeKey(v, key) {
  if (v.type === 'text') return key.join(' / ');
  return describe(v, v.type === 'single' ? key[0] : key);
}
function reviewList(review) {
  return review.map(({ v, a, key, got, max }, i) => {
    const d = el('div', 'rev'), full = got === max;
    const head = questionHead(v);
    head[0].prepend(`${i + 1}. `);
    d.append(...head);
    const line = (cls, label, text) => { const p = el('div', cls); p.append(el('strong', '', label), el('pre', 'ans', text)); return p; };
    d.append(line(full ? 'ok' : 'no', `Răspunsul dat (${got} din ${max} p)`, describe(v, a)));
    if (!full) d.append(line('ok', 'Răspunsul corect', describeKey(v, key)));
    return d;
  });
}
