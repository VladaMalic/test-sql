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
    const t = el('table'), lines = block.split('\n');
    // Primul rand fara | este numele tabelului.
    if (lines.length > 1 && !lines[0].includes('|') && lines[1].includes('|')) t.append(el('caption', '', lines.shift().trim()));
    lines.forEach((line, r) => {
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
  if (v.type === 'text' || v.type === 'sql') return String(a).trim() || none;
  if (v.type === 'task') return '';
  if (v.type === 'categorize') return v.items.map((t, i) => `${t} → ${a[i] ?? '?'}`).join('\n');
  let n = 0;
  return v.parts.map(p => p ?? `[${a[n++] ?? '?'}]`).join('');
}
const letter = i => String.fromCharCode(97 + i) + ')';
function describeKey(v, key) {
  if (v.type === 'text') return key.join(' / ');
  if (v.type === 'sql') return key[0];
  return describe(v, v.type === 'single' ? key[0] : key);
}
// onMark(i, full, element): doar in panou, pentru raspunsurile scrise.
function reviewList(review, onMark) {
  return review.map(({ v, a, key, got, max, why, sub }, i) => {
    const d = el('div', 'rev'), full = got === max;
    const head = questionHead(v);
    head[0].prepend(`${i + 1}. `);
    d.append(...head);
    if (v.type === 'task') d.append(el('p', full ? 'ok' : 'no', `${got} din ${max} puncte`));
    const line = (cls, label, text) => { const p = el('div', cls); p.append(el('strong', '', label), el('pre', 'ans', text)); return p; };
    if (v.type === 'task') {
      v.steps.forEach((s, j) => {
        const ok = sub[j].ok, box = el('div', 'step'), say = x => s.kind === 'single' ? s.options[x] : x, given = a?.[j];
        box.append(el('p', 'step-q', `${letter(j)} ${s.prompt}`), line(ok ? 'ok' : 'no', ok ? 'Răspunsul dat: corect' : 'Răspunsul dat: greșit', given == null || given === '' ? '(fără răspuns)' : String(say(given) ?? '-')));
        if (!ok && sub[j].why && given) box.append(el('p', 'why', sub[j].why));
        if (!ok) box.append(line('ok', s.kind === 'sql' ? 'O variantă corectă' : 'Răspunsul corect', String(say(key[j][0]))));
        if (onMark && s.kind !== 'single') {
          const b = el('button', '', ok ? 'Anulează punctul' : 'Acordă punctul');
          b.onclick = () => onMark(i, !ok, b, j);
          box.append(b);
        }
        d.append(box);
      });
      return d;
    }
    d.append(line(full ? 'ok' : 'no', `Răspunsul dat (${got} din ${max} p)`, describe(v, a)));
    if (!full && why) d.append(el('p', 'why', why));
    if (!full) d.append(line('ok', v.type === 'sql' ? 'O variantă corectă' : 'Răspunsul corect', describeKey(v, key)));
    if (onMark && (v.type === 'sql' || v.type === 'text')) {
      const b = el('button', '', full ? 'Anulează punctul' : 'Acordă punctul');
      b.onclick = () => onMark(i, !full, b);
      d.append(b);
    }
    return d;
  });
}
