// Copie a motorului SQL din profesor/Cod.gs, pentru rezultatul afisat in timp ce elevul scrie. Nota se da pe server.
function range(n) { var r = []; for (var i = 0; i < n; i++) r.push(i); return r; }
/* ---------- Interogarile scrise de elev: un mic motor SQL ---------- */
// Ruleaza interogarea elevului si pe cea corecta pe aceleasi tabele si compara rezultatele, deci orice varianta corecta primeste punctul.
var SQL_WORDS = ('SELECT DISTINCT ALL TOP PERCENT FROM AS INNER LEFT RIGHT FULL OUTER CROSS JOIN ON WHERE GROUP BY HAVING ORDER ASC DESC LIMIT UNION INTERSECT EXCEPT ' +
  'AND OR NOT IN BETWEEN LIKE IS NULL EXISTS CASE WHEN THEN ELSE END INSERT INTO VALUES UPDATE SET DELETE').split(' ');
function sqlErr(m) { throw { sql: m }; }
function sqlTokens(text) {
  text = String(text).replace(/[\u2018\u2019\u201a\u00b4]/g, "'").replace(/[\u201c\u201d\u201e]/g, '"').replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  var re = /\s+|(\d+(?:\.\d+)?)|N?'((?:[^']|'')*)'|"([^"]*)"|\[([^\]]+)\]|`([^`]+)`|([\p{L}_@#][\p{L}\p{N}_@#$]*)|(<>|!=|<=|>=|[=<>+\-*\/%(),.;])|([\s\S])/gu, m, out = [];
  while ((m = re.exec(text))) {
    if (m[1] != null) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2] != null) out.push({ t: 'str', v: m[2].replace(/''/g, "'") });
    else if (m[3] != null) out.push({ t: 'dq', v: m[3] });
    else if (m[4] != null || m[5] != null) out.push({ t: 'id', v: m[4] || m[5] });
    else if (m[6] != null) { var u = m[6].toUpperCase(); out.push(SQL_WORDS.indexOf(u) >= 0 ? { t: 'kw', v: u } : { t: 'id', v: m[6] }); }
    else if (m[7] != null) out.push({ t: 'op', v: m[7] === '!=' ? '<>' : m[7] });
    else if (m[8] != null) sqlErr('Caracter nepermis: ' + m[8]);
  }
  return out;
}
// many: accepta mai multe instructiuni si intoarce o lista.
function sqlParse(text, many) {
  var k = sqlTokens(text), i = 0;
  function is(v, d) { var x = k[i + (d || 0)]; return !!x && (x.t === 'kw' || x.t === 'op') && x.v === v; }
  function eat(v) { if (is(v)) { i++; return true; } return false; }
  function need(v) { if (!eat(v)) sqlErr('Lipsește ' + v + (k[i] ? ' înainte de „' + k[i].v + '”' : ' la final') + '.'); }
  function w(v, d) { var x = k[i + (d || 0)]; return !!x && (x.t === 'id' || x.t === 'kw') && x.v.toUpperCase() === v; }
  function eatw(v) { if (w(v)) { i++; return true; } return false; }
  function needw(v) { if (!eatw(v)) sqlErr('Lipsește ' + v + (k[i] ? ' înainte de „' + k[i].v + '”' : ' la final') + '.'); }
  function starts() { return ['CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'GO'].some(function (v) { return w(v); }); }
  function name() {
    var x = k[i];
    if (!x || (x.t !== 'id' && x.t !== 'dq')) sqlErr('Lipsește un nume' + (x ? ' înainte de „' + x.v + '”' : ' la final') + '.');
    i++;
    return x.v;
  }
  function tableName() { var n = name(); while (eat('.')) n = name(); return n; }
  function list(f) { var a = [f()]; while (eat(',')) a.push(f()); return a; }
  function expr() { var l = and(); while (eat('OR')) l = { k: 'or', a: l, b: and() }; return l; }
  function and() { var l = not(); while (eat('AND')) l = { k: 'and', a: l, b: not() }; return l; }
  function not() { return eat('NOT') ? { k: 'not', a: not() } : cmp(); }
  function cmp() {
    var l = add(), n;
    for (;;) {
      if (k[i] && k[i].t === 'op' && ['=', '<>', '<', '>', '<=', '>='].indexOf(k[i].v) >= 0) { var o = k[i++].v; l = { k: 'cmp', o: o, a: l, b: add() }; continue; }
      if (eat('IS')) { n = eat('NOT'); need('NULL'); l = { k: 'isnull', a: l, n: n }; continue; }
      n = is('NOT') && (is('IN', 1) || is('LIKE', 1) || is('BETWEEN', 1));
      if (n) i++;
      if (eat('IN')) {
        need('(');
        l = is('SELECT') ? { k: 'in', a: l, q: query(), n: n } : { k: 'in', a: l, l: list(add), n: n };
        need(')');
      } else if (eat('LIKE')) l = { k: 'like', a: l, b: add(), n: n };
      else if (eat('BETWEEN')) { var x = add(); need('AND'); l = { k: 'between', a: l, x: x, y: add(), n: n }; } else return l;
    }
  }
  function add() { var l = mul(); while (is('+') || is('-')) { var o = k[i++].v; l = { k: 'math', o: o, a: l, b: mul() }; } return l; }
  function mul() { var l = unary(); while (is('*') || is('/') || is('%')) { var o = k[i++].v; l = { k: 'math', o: o, a: l, b: unary() }; } return l; }
  function unary() { if (eat('-')) return { k: 'math', o: '-', a: { k: 'val', v: 0 }, b: unary() }; eat('+'); return atom(); }
  function atom() {
    var x = k[i], e;
    if (!x) sqlErr('Interogarea nu este terminată.');
    if (x.t === 'num' || x.t === 'str') { i++; return { k: 'val', v: x.v }; }
    if (eat('NULL')) return { k: 'val', v: null };
    if (eat('EXISTS')) { need('('); e = { k: 'exists', q: query() }; need(')'); return e; }
    if (eat('(')) { e = is('SELECT') ? { k: 'sub', q: query() } : expr(); need(')'); return e; }
    if (eat('CASE')) {
      e = { k: 'case', a: is('WHEN') ? null : expr(), w: [], e: null };
      while (eat('WHEN')) { var c = expr(); need('THEN'); e.w.push([c, expr()]); }
      if (!e.w.length) sqlErr('Lipsește WHEN.');
      if (eat('ELSE')) e.e = expr();
      need('END');
      return e;
    }
    if ((is('LEFT') || is('RIGHT')) && is('(', 1)) x = { t: 'id', v: x.v };
    if (x.t !== 'id' && x.t !== 'dq') sqlErr('Nu mă așteptam la „' + x.v + '”.');
    i++;
    if (x.t === 'id' && eat('(')) {
      e = { k: 'fn', f: x.v.toUpperCase(), d: false, l: [] };
      if (eat('*')) e.star = true;
      else if (!is(')')) { e.d = eat('DISTINCT'); e.l = list(expr); }
      need(')');
      return e;
    }
    e = { k: 'col', c: x.v, t: null, dq: x.t === 'dq' };
    while (eat('.')) { e.t = e.c; e.c = name(); e.dq = false; }
    return e;
  }
  function item() {
    if (eat('*')) return { star: true };
    if (k[i] && k[i].t === 'id' && is('.', 1) && is('*', 2)) { i += 3; return { star: true, t: k[i - 3].v }; }
    var it = { e: expr() }, x;
    if (eat('AS')) { x = k[i++]; if (!x || (x.t !== 'id' && x.t !== 'str' && x.t !== 'dq')) sqlErr('Lipsește numele de după AS.'); it.as = x.v; }
    else if (k[i] && !starts() && (k[i].t === 'id' || k[i].t === 'str' || k[i].t === 'dq')) it.as = k[i++].v;
    return it;
  }
  function source() {
    var s = {};
    if (eat('(')) { s.q = query(); need(')'); eat('AS'); s.as = name(); return s; }
    s.t = tableName();
    s.as = eat('AS') || (k[i] && k[i].t === 'id' && !starts()) ? name() : s.t;
    return s;
  }
  function core() {
    need('SELECT');
    var q = { d: false, from: [], joins: [] };
    if (eat('DISTINCT')) q.d = true; else eat('ALL');
    if (eat('TOP')) { var p = eat('('); q.top = k[i] && k[i].t === 'num' ? k[i++].v : sqlErr('După TOP scrie un număr.'); if (p) need(')'); if (is('PERCENT')) sqlErr('TOP PERCENT nu este acceptat aici.'); }
    q.items = list(item);
    if (eat('FROM')) {
      q.from.push({ s: source(), j: 'CROSS' });
      for (;;) {
        if (eat(',')) { q.from.push({ s: source(), j: 'CROSS' }); continue; }
        var j = null;
        if (eat('CROSS')) { need('JOIN'); j = 'CROSS'; }
        else if (eat('INNER')) { need('JOIN'); j = 'INNER'; }
        else if (is('LEFT') || is('RIGHT') || is('FULL')) { j = k[i++].v; eat('OUTER'); need('JOIN'); }
        else if (eat('JOIN')) j = 'INNER';
        if (!j) break;
        var f = { s: source(), j: j };
        if (j !== 'CROSS') { need('ON'); f.on = expr(); }
        q.from.push(f);
      }
    }
    if (eat('WHERE')) q.where = expr();
    if (eat('GROUP')) { need('BY'); q.group = list(expr); }
    if (eat('HAVING')) q.having = expr();
    return q;
  }
  function query() {
    var q = { parts: [core()], ops: [] };
    while (is('UNION') || is('INTERSECT') || is('EXCEPT')) { var o = k[i++].v; if (o === 'UNION' && eat('ALL')) o = 'ALL'; q.ops.push(o); q.parts.push(core()); }
    if (eat('ORDER')) { need('BY'); q.order = list(function () { var e = { e: expr(), desc: false }; if (eat('DESC')) e.desc = true; else eat('ASC'); return e; }); }
    if (eat('LIMIT')) q.limit = k[i] && k[i].t === 'num' ? k[i++].v : sqlErr('După LIMIT scrie un număr.');
    return q;
  }
  function names() { need('('); var l = list(name); need(')'); return l; }
  function type(c) {
    var x = k[i], t = x && x.t === 'id' && SQL_TYPES[x.v.toUpperCase()];
    if (!t) sqlErr(x ? '„' + x.v + '” nu este un tip de date pentru coloana ' + c.name + '.' : 'Lipsește tipul coloanei ' + c.name + '.');
    i++;
    if (x.v.toUpperCase() === 'DOUBLE') eatw('PRECISION');
    c.type = t;
    if (eat('(')) {
      if (eatw('MAX')) c.len = -1; else { if (!k[i] || k[i].t !== 'num') sqlErr('Lipsește lungimea coloanei ' + c.name + '.'); c.len = k[i++].v; }
      if (eat(',')) { if (!k[i] || k[i].t !== 'num') sqlErr('Lipsește numărul de zecimale.'); c.scale = k[i++].v; }
      need(')');
    }
    if (t === 'DATETIME' || t === 'FLOAT' || t === 'TIME') c.len = undefined;
    if (SQL_INTS[t]) c.len = undefined;
    if (t === 'DECIMAL') { c.len = c.len || 18; c.scale = c.scale || 0; }
    return c;
  }
  function refs(x) {
    needw('REFERENCES');
    x.k = 'fk'; x.t = tableName();
    if (is('(')) x.rc = names();
    while (eat('ON')) {
      var del = eat('DELETE'), act;
      if (!del) need('UPDATE');
      if (eatw('CASCADE')) act = 'CASCADE'; else if (eatw('NO')) needw('ACTION'); else { need('SET'); if (eat('NULL')) act = 'NULL'; else needw('DEFAULT'); }
      if (del && act) x.del = act;
    }
    return x;
  }
  function rule() { // regula scrisa separat de coloane, sau null
    var x = {}, at = i;
    if (eatw('CONSTRAINT')) x.n = name();
    if (eatw('PRIMARY')) { needw('KEY'); eatw('CLUSTERED') || eatw('NONCLUSTERED'); x.k = 'pk'; x.c = names(); return x; }
    if (eatw('FOREIGN')) { needw('KEY'); x.c = names(); return refs(x); }
    if (w('UNIQUE')) { i++; x.k = 'uq'; x.c = names(); return x; }
    if (w('CHECK')) { i++; need('('); x.k = 'ck'; x.e = expr(); need(')'); return x; }
    if (i !== at) sqlErr('După CONSTRAINT lipsește regula.');
    return null;
  }
  function column(rules) {
    var c = type({ name: name() }), n;
    for (;;) {
      n = eatw('CONSTRAINT') ? name() : undefined;
      if (eatw('PRIMARY')) { needw('KEY'); eatw('CLUSTERED') || eatw('NONCLUSTERED'); rules.push({ k: 'pk', n: n, c: [c.name] }); }
      else if (eat('NOT')) { need('NULL'); c.nn = true; }
      else if (eat('NULL')) c.nn = false;
      else if (eatw('UNIQUE')) rules.push({ k: 'uq', n: n, c: [c.name] });
      else if (eatw('DEFAULT')) c.dv = unary();
      else if (eatw('CHECK')) { need('('); rules.push({ k: 'ck', n: n, e: expr() }); need(')'); }
      else if (eatw('IDENTITY') || eatw('AUTO_INCREMENT')) {
        c.ident = [1, 1];
        if (eat('(')) { c.ident = list(function () { return k[i] && k[i].t === 'num' ? k[i++].v : sqlErr('IDENTITY are nevoie de două numere: IDENTITY(1,1).'); }); need(')'); if (c.ident.length !== 2) sqlErr('IDENTITY are nevoie de două numere: IDENTITY(1,1).'); }
      } else if (w('REFERENCES') || w('FOREIGN')) { if (eatw('FOREIGN')) needw('KEY'); rules.push(refs({ n: n, c: [c.name] })); }
      else if (n) sqlErr('După CONSTRAINT lipsește regula.');
      else return c;
    }
  }
  function body() { var o = { cols: [], rules: [] }; list(function () { var x = rule(); if (x) o.rules.push(x); else o.cols.push(column(o.rules)); }); return o; }
  function structure() {
    var o, x;
    if (eatw('CREATE')) {
      if (!w('TABLE')) sqlErr('Aici se poate folosi doar CREATE TABLE.');
      i++;
      x = tableName(); need('('); o = body(); need(')');
      return { kind: 'create', t: x, cols: o.cols, rules: o.rules };
    }
    if (eatw('DROP')) { needw('TABLE'); x = w('IF'); if (x) { i++; need('EXISTS'); } return { kind: 'drop', safe: x, list: list(tableName) }; }
    if (eatw('TRUNCATE')) { needw('TABLE'); return { kind: 'truncate', t: tableName() }; }
    needw('ALTER'); needw('TABLE');
    o = { kind: 'alter', t: tableName() };
    if (eatw('ADD')) { eatw('COLUMN'); x = eat('('); o.add = body(); if (x) need(')'); }
    else if (eatw('DROP')) { if (eatw('CONSTRAINT')) o.dropRule = name(); else { needw('COLUMN'); o.dropCol = list(name); } }
    else if (eatw('ALTER') || eatw('MODIFY')) { eatw('COLUMN'); o.col = type({ name: name() }); if (eat('NOT')) { need('NULL'); o.col.nn = true; } else eat('NULL'); }
    else sqlErr('După numele tabelului scrie ADD, DROP COLUMN sau ALTER COLUMN.');
    return o;
  }
  if (many) {
    var all = [];
    for (;;) { while (eat(';') || eatw('GO')) { /* sfarsit de instructiune */ } if (i >= k.length) return all; all.push(starts() ? structure() : statement()); }
  }
  var one = statement();
  eat(';');
  if (i < k.length) sqlErr('Nu mă așteptam la „' + k[i].v + '”.');
  return one;
  function statement() {
  var r;
  if (is('SELECT')) r = { kind: 'select', q: query() };
  else if (eat('INSERT')) {
    eat('INTO');
    r = { kind: 'insert', t: tableName() };
    if (eat('(')) { r.cols = list(name); need(')'); }
    if (is('SELECT')) r.q = query();
    else { need('VALUES'); r.rows = list(function () { need('('); var a = list(expr); need(')'); return a; }); }
  } else if (eat('UPDATE')) {
    r = { kind: 'update', t: tableName() };
    need('SET');
    r.set = list(function () { var c = name(); while (eat('.')) c = name(); need('='); return [c, expr()]; });
    if (eat('WHERE')) r.where = expr();
  } else if (eat('DELETE')) {
    eat('FROM');
    r = { kind: 'delete', t: tableName() };
    if (eat('WHERE')) r.where = expr();
  } else if (many && k[i]) sqlErr('Nu mă așteptam la „' + k[i].v + '”.');
  else sqlErr('Interogarea trebuie să înceapă cu SELECT, INSERT, UPDATE sau DELETE.');
  return r;
  }
}
var SQL_AGG = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'];
function sqlLow(s) { return String(s).toLowerCase(); }
function sqlDate(s) { var m = /^(\d{4})([-\/.]?)(\d{2})\2(\d{2})$/.exec(s); return m ? m[1] + '-' + m[3] + '-' + m[4] : null; }
function sqlCompare(a, b) { // -1, 0, 1 sau null cand una dintre valori este NULL
  if (a == null || b == null) return null;
  if (typeof a !== typeof b) {
    var s = typeof a === 'string' ? a : b;
    if (s.trim() === '' || !isFinite(s)) sqlErr('Compari un număr cu textul „' + s + '”.');
    a = Number(a); b = Number(b);
  }
  if (typeof a === 'string') { a = sqlDate(a) || sqlLow(a).replace(/ +$/, ''); b = sqlDate(b) || sqlLow(b).replace(/ +$/, ''); }
  return a < b ? -1 : a > b ? 1 : 0;
}
function sqlKey(v) { return v == null ? 'n' : typeof v === 'number' ? '#' + Math.round(v * 100) / 100 : '$' + sqlLow(v).replace(/ +$/, ''); }
function sqlRowKey(r) { return r.map(sqlKey).join('\u0001'); }
function sqlBool(v) { if (v === true || v === false || v === null) return v; sqlErr('Condiția nu este completă.'); }
function sqlValue(v) { if (v === true || v === false) sqlErr('O condiție nu poate fi folosită ca valoare.'); return v; }
function sqlNum(v) { if (v == null) return null; if (typeof v === 'string' && (v.trim() === '' || !isFinite(v))) sqlErr('„' + v + '” nu este număr.'); return Number(v); }
function sqlHasAgg(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.k === 'fn' && SQL_AGG.indexOf(e.f) >= 0) return true;
  return Object.keys(e).some(function (p) { return p !== 'q' && (Array.isArray(e[p]) ? e[p].some(sqlHasAgg) : sqlHasAgg(e[p])); });
}
// env: { cols: [{t, c}], row, up, group (randurile grupei), keys (expresiile din GROUP BY) }
function sqlFind(e, env) {
  for (var x = env; x; x = x.up) {
    var hit = [];
    x.cols.forEach(function (c, i) { if (sqlLow(c.c) === sqlLow(e.c) && (!e.t || sqlLow(c.t) === sqlLow(e.t))) hit.push(i); });
    if (hit.length > 1) sqlErr('Coloana ' + e.c + ' există în mai multe tabele. Scrie și numele tabelului.');
    if (hit.length) return { env: x, i: hit[0] };
  }
  return null;
}
function sqlSame(a, b, env) {
  if (a.k === 'col' && b.k === 'col') { var x = sqlFind(a, env), y = sqlFind(b, env); return !!x && !!y && x.env === y.env && x.i === y.i; }
  return sqlLow(JSON.stringify(a)) === sqlLow(JSON.stringify(b));
}
function sqlEval(e, env, db) {
  var ev = function (x) { return sqlEval(x, env, db); }, val = function (x) { return sqlValue(ev(x)); }, a, b, c;
  if (env.group && env.keys.some(function (g) { return sqlSame(g, e, env); })) {
    var first = { cols: env.cols, row: env.group[0], up: env.up };
    return sqlEval(e, first, db);
  }
  switch (e.k) {
    case 'val': return e.v;
    case 'col':
      a = sqlFind(e, env);
      if (!a) { if (e.dq) return e.c; sqlErr('Coloana ' + (e.t ? e.t + '.' : '') + e.c + ' nu există.'); }
      if (a.env.group) sqlErr('Coloana ' + e.c + ' trebuie pusă în GROUP BY sau într-o funcție agregată.');
      return a.env.row ? a.env.row[a.i] : null;
    case 'and': a = sqlBool(ev(e.a)); b = sqlBool(ev(e.b)); return a === false || b === false ? false : a === null || b === null ? null : true;
    case 'or': a = sqlBool(ev(e.a)); b = sqlBool(ev(e.b)); return a === true || b === true ? true : a === null || b === null ? null : false;
    case 'not': a = sqlBool(ev(e.a)); return a === null ? null : !a;
    case 'isnull': a = val(e.a) == null; return e.n ? !a : a;
    case 'cmp':
      c = sqlCompare(val(e.a), val(e.b));
      return c === null ? null : e.o === '=' ? c === 0 : e.o === '<>' ? c !== 0 : e.o === '<' ? c < 0 : e.o === '>' ? c > 0 : e.o === '<=' ? c <= 0 : c >= 0;
    case 'between':
      a = val(e.a); b = sqlCompare(a, val(e.x)); c = sqlCompare(a, val(e.y));
      if (b === null || c === null) return null;
      return (b >= 0 && c <= 0) !== !!e.n;
    case 'like':
      a = val(e.a); b = val(e.b);
      if (a == null || b == null) return null;
      var re = String(b).replace(/\[\^?[^\]]*\]|[\s\S]/g, function (x) { return x === '%' ? '[\\s\\S]*' : x === '_' ? '[\\s\\S]' : x.length > 1 ? x.replace(/\\/g, '\\\\') : x.replace(/[.*+?^${}()|\[\]\\\/]/g, '\\$&'); });
      return new RegExp('^' + re + '$', 'i').test(String(a)) !== !!e.n;
    case 'in':
      a = val(e.a);
      if (a == null) return null;
      var set = e.q ? sqlQuery(e.q, db, env) : null, nul = false;
      if (set && set.cols.length !== 1) sqlErr('Subinterogarea trebuie să aibă o singură coloană.');
      c = (set ? set.rows.map(function (r) { return r[0]; }) : e.l.map(val)).some(function (x) { if (x == null) { nul = true; return false; } return sqlCompare(a, x) === 0; });
      return c ? !e.n : nul ? null : !!e.n;
    case 'exists': return sqlQuery(e.q, db, env).rows.length > 0;
    case 'sub':
      a = sqlQuery(e.q, db, env);
      if (a.cols.length !== 1 || a.rows.length > 1) sqlErr('Subinterogarea trebuie să dea o singură valoare.');
      return a.rows.length ? a.rows[0][0] : null;
    case 'case':
      for (var w = 0; w < e.w.length; w++) if (e.a ? sqlCompare(val(e.a), val(e.w[w][0])) === 0 : sqlBool(ev(e.w[w][0])) === true) return val(e.w[w][1]);
      return e.e ? val(e.e) : null;
    case 'math':
      a = val(e.a); b = val(e.b);
      if (a == null || b == null) return null;
      if (e.o === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
      a = sqlNum(a); b = sqlNum(b);
      if (e.o === '+') return a + b;
      if (e.o === '-') return a - b;
      if (e.o === '*') return a * b;
      if (b === 0) sqlErr('Împărțire la zero.');
      return e.o === '/' ? a / b : a % b;
    case 'fn': return sqlFn(e, env, db, val);
  }
  sqlErr('Expresie necunoscută.');
}
function sqlFn(e, env, db, val) {
  var f = e.f;
  if (SQL_AGG.indexOf(f) >= 0) {
    if (!env.group) sqlErr('Funcția ' + f + ' nu poate fi folosită aici.');
    if (e.star) { if (f !== 'COUNT') sqlErr(f + '(*) nu există.'); return env.group.length; }
    if (e.l.length !== 1) sqlErr('Funcția ' + f + ' are nevoie de o coloană.');
    if (sqlHasAgg(e.l[0])) sqlErr('O funcție agregată nu poate conține alta.');
    var v = env.group.map(function (r) { return sqlValue(sqlEval(e.l[0], { cols: env.cols, row: r, up: env.up }, db)); }).filter(function (x) { return x != null; });
    if (e.d) { var seen = {}; v = v.filter(function (x) { var t = sqlKey(x); if (seen[t]) return false; return (seen[t] = true); }); }
    if (f === 'COUNT') return v.length;
    if (!v.length) return null;
    if (f === 'MIN' || f === 'MAX') return v.reduce(function (m, x) { var c = sqlCompare(x, m); return (f === 'MIN' ? c < 0 : c > 0) ? x : m; });
    var sum = v.reduce(function (s, x) { return s + sqlNum(x); }, 0);
    return f === 'SUM' ? sum : sum / v.length;
  }
  var a = e.l.map(val), s = function (x) { return x == null ? null : String(x); }, x = a[0];
  if (f === 'GETDATE' || f === 'NOW') return new Date().toISOString().slice(0, 10);
  if (f === 'CONCAT') return a.map(function (y) { return y == null ? '' : String(y); }).join('');
  if (f === 'COALESCE' || f === 'ISNULL' || f === 'IFNULL') { for (var i = 0; i < a.length; i++) if (a[i] != null) return a[i]; return null; }
  if (['UPPER', 'LOWER', 'LEN', 'LENGTH', 'TRIM', 'LTRIM', 'RTRIM', 'ABS', 'ROUND', 'YEAR', 'MONTH', 'DAY', 'LEFT', 'RIGHT', 'SUBSTRING', 'REPLACE'].indexOf(f) < 0) sqlErr('Funcția ' + f + ' nu este acceptată aici.');
  if (!a.length) sqlErr('Funcția ' + f + ' are nevoie de o valoare.');
  if (a.some(function (y) { return y == null; })) return null;
  switch (f) {
    case 'UPPER': return s(x).toUpperCase();
    case 'LOWER': return s(x).toLowerCase();
    case 'LEN': case 'LENGTH': return s(x).replace(/ +$/, '').length;
    case 'TRIM': case 'LTRIM': case 'RTRIM': return s(x).trim();
    case 'ABS': return Math.abs(sqlNum(x));
    case 'ROUND': var p = Math.pow(10, a[1] || 0); return Math.round(sqlNum(x) * p) / p;
    case 'LEFT': return s(x).slice(0, a[1]);
    case 'RIGHT': return a[1] > 0 ? s(x).slice(-a[1]) : '';
    case 'SUBSTRING': return s(x).substr(a[1] - 1, a[2]);
    case 'REPLACE': return s(x).split(String(a[1])).join(String(a[2]));
  }
  var d = sqlDate(s(x));
  if (!d) sqlErr('„' + x + '” nu este o dată.');
  return Number(d.split('-')[f === 'YEAR' ? 0 : f === 'MONTH' ? 1 : 2]);
}
function sqlTable(db, name) {
  for (var i = 0; i < db.length; i++) if (sqlLow(db[i].name) === sqlLow(name)) return db[i];
  sqlErr('Tabelul ' + name + ' nu există.');
}
function sqlCore(q, db, up, order) {
  var cols = [], rows = [[]], names = [];
  q.from.forEach(function (f) {
    var src = f.s.q ? sqlQuery(f.s.q, db, up) : sqlTable(db, f.s.t), n = src.cols.length;
    if (names.indexOf(sqlLow(f.s.as)) >= 0) sqlErr('Numele ' + f.s.as + ' apare de două ori. Folosește alias.');
    names.push(sqlLow(f.s.as));
    var left = cols.length, all = cols.concat(src.cols.map(function (c) { return { t: f.s.as, c: c }; })), out = [], used = {};
    if (rows.length * src.rows.length > 20000) sqlErr('Rezultatul este prea mare.');
    rows.forEach(function (l) {
      var hit = false;
      src.rows.forEach(function (r, i) {
        var row = l.concat(r);
        if (!f.on || sqlBool(sqlEval(f.on, { cols: all, row: row, up: up }, db)) === true) { hit = true; used[i] = 1; out.push(row); }
      });
      if (!hit && (f.j === 'LEFT' || f.j === 'FULL')) out.push(l.concat(range(n).map(function () { return null; })));
    });
    if (f.j === 'RIGHT' || f.j === 'FULL') src.rows.forEach(function (r, i) { if (!used[i]) out.push(range(left).map(function () { return null; }).concat(r)); });
    cols = all;
    rows = out;
  });
  if (f0(q.where) && sqlHasAgg(q.where)) sqlErr('În WHERE nu se pot folosi funcții agregate. Folosește HAVING.');
  // Un rand gol verifica numele coloanelor si cand tabelul nu are randuri.
  if (q.where) rows = rows.filter(function (r) { return sqlBool(sqlEval(q.where, { cols: cols, row: r, up: up }, db)) === true; });
  var items = [];
  q.items.forEach(function (it) {
    if (!it.star) return items.push(it);
    if (!q.from.length) sqlErr('Lipsește FROM.');
    var n = items.length;
    cols.forEach(function (c) { if (!it.t || sqlLow(it.t) === sqlLow(c.t)) items.push({ e: { k: 'col', c: c.c, t: c.t }, as: c.c }); });
    if (items.length === n) sqlErr('Tabelul ' + it.t + ' nu există.');
  });
  var ord = (order || []).map(function (o) {
    var e = o.e;
    if (e.k === 'val' && typeof e.v === 'number') { if (!items[e.v - 1]) sqlErr('ORDER BY ' + e.v + ' nu există.'); e = items[e.v - 1].e; }
    else if (e.k === 'col' && !e.t) items.forEach(function (it) { if (it.as && sqlLow(it.as) === sqlLow(e.c)) e = it.e; });
    return e;
  });
  var grouped = !!q.group || !!q.having || items.concat(ord.map(function (e) { return { e: e }; })).some(function (it) { return sqlHasAgg(it.e); }), envs;
  if (grouped) {
    var by = {}, list = [];
    (q.group || []).forEach(function (g) { if (sqlHasAgg(g)) sqlErr('În GROUP BY nu se pot folosi funcții agregate.'); });
    rows.forEach(function (r) {
      var id = sqlRowKey((q.group || []).map(function (g) { return sqlValue(sqlEval(g, { cols: cols, row: r, up: up }, db)); }));
      if (!by[id]) list.push(by[id] = []);
      by[id].push(r);
    });
    if (!q.group && !list.length) list.push([]);
    envs = list.map(function (g) { return { cols: cols, group: g, keys: q.group || [], up: up }; });
    if (q.having) envs = envs.filter(function (x) { return sqlBool(sqlEval(q.having, x, db)) === true; });
  } else envs = rows.map(function (r) { return { cols: cols, row: r, up: up }; });
  var out = envs.map(function (x) {
    return { r: items.map(function (it) { return sqlValue(sqlEval(it.e, x, db)); }), o: ord.map(function (e) { return sqlValue(sqlEval(e, x, db)); }) };
  });
  if (q.d) { var had = {}; out = out.filter(function (x) { var id = sqlRowKey(x.r); if (had[id]) return false; return (had[id] = true); }); }
  return { cols: items.map(function (it, i) { return it.as || (it.e.k === 'col' ? it.e.c : 'c' + (i + 1)); }), out: out };
}
function f0(x) { return x || null; }
function sqlQuery(q, db, up) {
  var single = q.parts.length === 1, first = sqlCore(q.parts[0], db, up, single ? q.order : null), out = first.out;
  for (var i = 1; i < q.parts.length; i++) {
    var next = sqlCore(q.parts[i], db, up, null), op = q.ops[i - 1];
    if (next.cols.length !== first.cols.length) sqlErr('Cele două SELECT-uri trebuie să aibă același număr de coloane.');
    if (op === 'ALL') { out = out.concat(next.out); continue; }
    var keys = {}, had = {};
    next.out.forEach(function (x) { keys[sqlRowKey(x.r)] = 1; });
    out = (op === 'UNION' ? out.concat(next.out) : out.filter(function (x) { return !!keys[sqlRowKey(x.r)] === (op === 'INTERSECT'); }))
      .filter(function (x) { var id = sqlRowKey(x.r); if (had[id]) return false; return (had[id] = true); });
  }
  if (q.order) {
    if (!single) out.forEach(function (x) {
      x.o = q.order.map(function (o) { return sqlEval(o.e.k === 'val' ? { k: 'col', c: first.cols[o.e.v - 1] } : o.e, { cols: first.cols.map(function (c) { return { c: c, t: '' }; }), row: x.r }, db); });
    });
    out = out.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) {
      for (var j = 0; j < q.order.length; j++) {
        var x = a.o[j], y = b.o[j], c = x == null ? (y == null ? 0 : -1) : y == null ? 1 : sqlCompare(x, y);
        if (c) return q.order[j].desc ? -c : c;
      }
      return a.i - b.i;
    });
  }
  var n = q.limit != null ? q.limit : q.parts[0].top;
  if (n != null) out = out.slice(0, n);
  return { cols: first.cols, rows: out.map(function (x) { return x.r; }), keys: q.order ? out.map(function (x) { return sqlRowKey(x.o); }) : null };
}
// Ruleaza instructiunea. Pentru INSERT, UPDATE si DELETE rezultatul este continutul tabelelor dupa modificare.
function sqlRun(p, tables) {
  if (p.kind === 'select') return sqlQuery(p.q, tables, null);
  var db = tables.map(function (t) { return { name: t.name, cols: t.cols, rows: t.rows.map(function (r) { return r.slice(); }) }; }), t = sqlTable(db, p.t);
  var cols = t.cols.map(function (c) { return { t: t.name, c: c }; }), at = function (c) {
    for (var i = 0; i < t.cols.length; i++) if (sqlLow(t.cols[i]) === sqlLow(c)) return i;
    sqlErr('Coloana ' + c + ' nu există.');
  };
  var hit = function (r) { return !p.where || sqlBool(sqlEval(p.where, { cols: cols, row: r }, tables)) === true; };
  if (p.kind === 'delete') t.rows = t.rows.filter(function (r) { return !hit(r); });
  if (p.kind === 'update') {
    var set = p.set.map(function (s) { return [at(s[0]), s[1]]; });
    t.rows = t.rows.map(function (r) {
      if (!hit(r)) return r;
      var n = r.slice();
      set.forEach(function (s) { n[s[0]] = sqlValue(sqlEval(s[1], { cols: cols, row: r }, tables)); });
      return n;
    });
  }
  if (p.kind === 'insert') {
    var idx = p.cols ? p.cols.map(at) : range(t.cols.length);
    (p.q ? sqlQuery(p.q, tables, null).rows : p.rows.map(function (r) { return r.map(function (e) { return sqlValue(sqlEval(e, { cols: [] }, tables)); }); })).forEach(function (v) {
      if (v.length !== idx.length) sqlErr('Numărul de valori nu este egal cu numărul de coloane.');
      var n = t.cols.map(function () { return null; });
      v.forEach(function (x, i) { n[idx[i]] = x; });
      t.rows.push(n);
    });
  }
  return { db: db };
}
// Tabelele din intrebare: primul rand este numele, al doilea antetul. Un rand gol desparte tabelele.
function sqlTables(text) {
  return String(text || '').replace(/\r/g, '').split(/\n[ \t]*\n/).filter(function (b) { return b.trim(); }).map(function (b) {
    var l = b.trim().split('\n'), cut = function (x) { return x.split('|').map(function (c) { return c.trim(); }); };
    if (l.length < 2) sqlErr('Fiecare tabel are nevoie de nume, antet și rânduri.');
    var cols = cut(l[1]);
    return { name: l[0].replace(/^(table|tabel(ul)?)\s*:?\s+/i, '').trim(), cols: cols, rows: l.slice(2).map(function (x) {
      var r = cut(x);
      if (r.length !== cols.length) sqlErr('Un rând din tabelul ' + l[0] + ' nu are toate coloanele.');
      return r.map(function (v) { return v === '' || v === 'NULL' ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v; });
    }) };
  });
}
// Aceleasi tabele cu alte date: valorile se muta intre randuri. Asa nu trece un raspuns care nimereste doar rezultatul vizibil.
function sqlVariants(db) {
  var turn = function (step) {
    return db.map(function (t) {
      return { name: t.name, cols: t.cols, rows: t.rows.map(function (r, i) { return r.map(function (v, j) { return j ? t.rows[(i + j * step) % t.rows.length][j] : v; }); }) };
    });
  };
  return [db, turn(1), turn(2), db.map(function (t) { return { name: t.name, cols: t.cols, rows: t.rows.filter(function (_, i) { return i % 3 !== 1; }) }; })];
}
function sqlSameRows(a, b, keys) { // keys: ordinea ceruta; randurile cu aceeasi cheie pot fi in orice ordine
  if (a.length !== b.length) return false;
  if (!keys) keys = a.map(function () { return ''; });
  for (var i = 0; i < a.length;) {
    var j = i;
    while (j < a.length && keys[j] === keys[i]) j++;
    if (a.slice(i, j).map(sqlRowKey).sort().join('\n') !== b.slice(i, j).map(sqlRowKey).sort().join('\n')) return false;
    i = j;
  }
  return true;
}
function sqlOrders(n) { // ordinile posibile ale coloanelor
  if (n > 5) return [range(n)];
  var out = [];
  (function go(p) { if (p.length === n) return out.push(p); range(n).forEach(function (i) { if (p.indexOf(i) < 0) go(p.concat(i)); }); })([]);
  return out;
}
function sqlPlain(s) { return sqlTokens(s).map(function (t) { return t.t === 'str' ? "'" + t.v + "'" : String(t.v).toUpperCase(); }).join(' ').replace(/( ;)+$/, ''); }
// Compara doua SELECT-uri pe toate seturile de date. '' = acelasi rezultat.
function sqlSameResult(good, mine, sets) {
  for (var i = 0, maps = null; i < sets.length; i++) {
    var a = sqlRun(good, sets[i]), b = sqlRun(mine, sets[i]);
    if (a.cols.length !== b.cols.length) return 'Rezultatul are ' + b.cols.length + ' coloane, dar trebuie ' + a.cols.length + '.';
    if (a.keys && !b.keys && a.rows.length > 1) return 'Rezultatul nu este ordonat.';
    maps = (maps || sqlOrders(a.cols.length)).filter(function (m) { return sqlSameRows(a.rows, b.rows.map(function (r) { return m.map(function (c) { return r[c]; }); }), a.keys); });
    if (!maps.length) return 'Rezultatul interogării nu este cel cerut.';
  }
  return '';
}
// '' = corect, altfel motivul.
function sqlCheck(text, accepted, tables) {
  try {
    text = String(text || '').slice(0, 3000);
    if (!text.trim()) return 'Fără răspuns.';
    if (!String(tables || '').trim()) return accepted.some(function (k) { return sqlPlain(k) === sqlPlain(text); }) ? '' : 'Nu este instrucțiunea cerută.';
    var mine = sqlParse(text), good = sqlParse(accepted[0]), sets = sqlVariants(sqlTables(tables));
    if (mine.kind !== good.kind) return 'Nu este instrucțiunea cerută.';
    if (good.kind === 'select') return sqlSameResult(good, mine, sets);
    return sets.every(function (t) {
      var a = sqlRun(good, t).db, b = sqlRun(mine, t).db;
      return a.every(function (x, j) { return sqlSameRows(x.rows, b[j].rows); });
    }) ? '' : 'Tabelul nu arată cum trebuie după această instrucțiune.';
  } catch (e) {
    if (e && e.sql) return e.sql;
    return 'Interogarea nu poate fi verificată.';
  }
}

/* ---------- Problemele cu subintrebari: CREATE, ALTER, DROP si regulile tabelelor ---------- */
// Tabel: { name, cols, rows, def }. def (doar la tabelele create cu CREATE TABLE): { cols: [tip si reguli], pk, uq, ck, fk }.
var SQL_TYPES = { INT: 'INT', INTEGER: 'INT', BIGINT: 'BIGINT', SMALLINT: 'SMALLINT', TINYINT: 'TINYINT', BIT: 'BIT', BOOLEAN: 'BIT', BOOL: 'BIT', DECIMAL: 'DECIMAL', NUMERIC: 'DECIMAL', DEC: 'DECIMAL',
  FLOAT: 'FLOAT', REAL: 'FLOAT', DOUBLE: 'FLOAT', MONEY: 'MONEY', VARCHAR: 'VARCHAR', NVARCHAR: 'VARCHAR', VARCHAR2: 'VARCHAR', CHAR: 'CHAR', NCHAR: 'CHAR', TEXT: 'TEXT', NTEXT: 'TEXT',
  DATE: 'DATE', DATETIME: 'DATETIME', DATETIME2: 'DATETIME', SMALLDATETIME: 'DATETIME', TIME: 'TIME' };
var SQL_INTS = { INT: [-2147483648, 2147483647], BIGINT: [-9007199254740991, 9007199254740991], SMALLINT: [-32768, 32767], TINYINT: [0, 255] };
function sqlTypeText(c) { return c.type + (c.len ? '(' + (c.len === -1 ? 'MAX' : c.len) + (c.scale != null ? ', ' + c.scale : '') + ')' : ''); }
function sqlFit(v, c, name) { // valoarea, asa cum se pastreaza in coloana
  if (v == null) return null;
  var bad = function () { sqlErr('Valoarea „' + v + '” nu se potrivește cu ' + name + ' ' + sqlTypeText(c) + '.'); }, n;
  if (c.type === 'VARCHAR' || c.type === 'CHAR' || c.type === 'TEXT' || c.type === 'TIME') {
    v = String(v);
    if (c.type !== 'TEXT' && c.type !== 'TIME' && c.len !== -1 && v.length > (c.len || 1)) sqlErr('Textul „' + v + '” este prea lung pentru ' + name + ' ' + sqlTypeText(c) + '.');
    return v;
  }
  if (c.type === 'DATE' || c.type === 'DATETIME') {
    var m = /^(\d{4}[-\/.]?\d{2}[-\/.]?\d{2})([ T]\d{2}:\d{2}.*)?$/.exec(String(v)), d = m && sqlDate(m[1]);
    if (!d || new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) bad();
    return c.type === 'DATE' || !m[2] ? d : d + ' ' + m[2].slice(1);
  }
  if (c.type === 'BIT') { if (/^true$/i.test(v)) return 1; if (/^false$/i.test(v)) return 0; }
  if (typeof v === 'string' && (v.trim() === '' || !isFinite(v))) bad();
  n = Number(v);
  if (c.type === 'BIT') return n ? 1 : 0;
  if (SQL_INTS[c.type]) { n = n < 0 ? Math.ceil(n) : Math.floor(n); if (n < SQL_INTS[c.type][0] || n > SQL_INTS[c.type][1]) bad(); }
  if (c.type === 'DECIMAL') {
    var p = Math.pow(10, c.scale || 0);
    n = Math.round(n * p) / p;
    if (Math.abs(n) >= Math.pow(10, (c.len || 18) - (c.scale || 0))) bad();
  }
  return n;
}
function sqlAt(t, c) {
  for (var i = 0; i < t.cols.length; i++) if (sqlLow(t.cols[i]) === sqlLow(c)) return i;
  sqlErr('Coloana ' + c + ' nu există în tabelul ' + t.name + '.');
}
function sqlHas(db, name) { return db.some(function (t) { return sqlLow(t.name) === sqlLow(name); }); }
function sqlClone(db) {
  return db.map(function (t) { return { name: t.name, cols: t.cols.slice(), rows: t.rows.map(function (r) { return r.slice(); }), def: t.def && JSON.parse(JSON.stringify(t.def)) }; });
}
// Verifica toate regulile dupa o modificare.
function sqlRules(db) {
  db.forEach(function (t) {
    var d = t.def;
    if (!d) return;
    t.rows.forEach(function (r) {
      d.cols.forEach(function (c, i) { if (r[i] == null && c.nn) sqlErr('Coloana ' + t.cols[i] + ' nu poate fi NULL.'); });
      d.ck.forEach(function (k) {
        if (sqlBool(sqlEval(k.e, { cols: t.cols.map(function (c) { return { t: t.name, c: c }; }), row: r }, db)) === false) sqlErr('Un rând nu respectă regula CHECK din tabelul ' + t.name + '.');
      });
    });
    (d.pk ? [d.pk] : []).concat(d.uq).forEach(function (u) {
      var seen = {}, at = u.c.map(function (c) { return sqlAt(t, c); });
      t.rows.forEach(function (r) {
        var id = sqlRowKey(at.map(function (i) { return r[i]; }));
        if (seen[id]) sqlErr('Valoare repetată în ' + u.c.join(', ') + ' (' + (u === d.pk ? 'PRIMARY KEY' : 'UNIQUE') + ').');
        seen[id] = 1;
      });
    });
    d.fk.forEach(function (f) {
      var p = sqlTable(db, f.t), at = f.c.map(function (c) { return sqlAt(t, c); }), to = f.rc.map(function (c) { return sqlAt(p, c); }), have = {};
      p.rows.forEach(function (r) { have[sqlRowKey(to.map(function (i) { return r[i]; }))] = 1; });
      t.rows.forEach(function (r) {
        var v = at.map(function (i) { return r[i]; });
        if (v.every(function (x) { return x != null; }) && !have[sqlRowKey(v)]) sqlErr('Valoarea ' + v.join(', ') + ' din ' + t.name + '.' + f.c.join(', ') + ' nu există în tabelul ' + p.name + ' (FOREIGN KEY).');
      });
    });
  });
}
function sqlCascade(db, before) { // randurile copil, cand parintele a fost sters
  for (var again = true, n = 0; again && n < 20; n++) {
    again = false;
    db.forEach(function (t) {
      (t.def ? t.def.fk : []).forEach(function (f) {
        if (!f.del) return;
        var p = sqlTable(db, f.t), old = sqlTable(before, f.t), to = f.rc.map(function (c) { return sqlAt(p, c); }), at = f.c.map(function (c) { return sqlAt(t, c); }), keys = function (x) {
          var o = {}; x.rows.forEach(function (r) { o[sqlRowKey(to.map(function (i) { return r[i]; }))] = 1; }); return o;
        }, now = keys(p), was = keys(old), gone = function (r) { var id = sqlRowKey(at.map(function (i) { return r[i]; })); return was[id] && !now[id]; };
        if (!t.rows.some(gone)) return;
        again = true;
        if (f.del === 'CASCADE') t.rows = t.rows.filter(function (r) { return !gone(r); });
        else t.rows.forEach(function (r) { if (gone(r)) at.forEach(function (i) { r[i] = null; }); });
      });
    });
  }
}
function sqlAddRule(db, t, x) { // o regula de tabel: PRIMARY KEY, UNIQUE, CHECK, FOREIGN KEY
  var d = t.def;
  if (!d) sqlErr('Tabelul ' + t.name + ' nu poate primi reguli aici.');
  (x.c || []).forEach(function (c) { sqlAt(t, c); });
  if (x.k === 'pk') {
    if (d.pk) sqlErr('Un tabel poate avea un singur PRIMARY KEY.');
    d.pk = { n: x.n, c: x.c };
    x.c.forEach(function (c) { d.cols[sqlAt(t, c)].nn = true; });
  } else if (x.k === 'uq') d.uq.push({ n: x.n, c: x.c });
  else if (x.k === 'ck') {
    sqlEval(x.e, { cols: t.cols.map(function (c) { return { t: t.name, c: c }; }), row: t.cols.map(function () { return null; }) }, db);
    d.ck.push({ n: x.n, e: x.e });
  } else {
    var p = sqlTable(db, x.t), rc = x.rc || (p.def && p.def.pk ? p.def.pk.c : p.cols.slice(0, 1));
    rc.forEach(function (c) { sqlAt(p, c); });
    if (rc.length !== x.c.length) sqlErr('FOREIGN KEY trebuie să aibă același număr de coloane ca tabelul ' + p.name + '.');
    if (p.def && ![p.def.pk].concat(p.def.uq).some(function (u) { return u && u.c.map(sqlLow).sort().join() === rc.map(sqlLow).sort().join(); }))
      sqlErr('În tabelul ' + p.name + ', coloana ' + rc.join(', ') + ' nu este PRIMARY KEY.');
    d.fk.push({ n: x.n, c: x.c, t: p.name, rc: rc, del: x.del });
  }
}
function sqlAddCol(db, t, c) {
  if (t.cols.some(function (x) { return sqlLow(x) === sqlLow(c.name); })) sqlErr('Coloana ' + c.name + ' apare de două ori.');
  t.cols.push(c.name);
  t.def.cols.push({ type: c.type, len: c.len, scale: c.scale, nn: !!c.nn || !!c.ident, dv: c.dv, ident: c.ident });
  var v = c.dv ? sqlFit(sqlValue(sqlEval(c.dv, { cols: [] }, db)), c, c.name) : null;
  if (t.rows.length && c.nn && v == null && !c.ident) sqlErr('Tabelul are deja rânduri. O coloană NOT NULL nouă are nevoie de DEFAULT.');
  t.rows.forEach(function (r, i) { r.push(c.ident ? c.ident[0] + i * c.ident[1] : c.nn ? v : null); });
}
// Ruleaza o instructiune. Intoarce { db, table } sau { db, res } pentru SELECT.
function sqlDo(p, old) {
  if (p.kind === 'select') return { db: old, res: sqlQuery(p.q, old, null) };
  var db = sqlClone(old), t, i;
  if (p.kind === 'create') {
    if (sqlHas(db, p.t)) sqlErr('Tabelul ' + p.t + ' există deja.');
    t = { name: p.t, cols: [], rows: [], def: { cols: [], pk: null, uq: [], ck: [], fk: [] } };
    db.push(t);
    if (!p.cols.length) sqlErr('Tabelul are nevoie de cel puțin o coloană.');
    p.cols.forEach(function (c) { sqlAddCol(db, t, c); });
    p.rules.forEach(function (x) { sqlAddRule(db, t, x); });
    return { db: db, table: t.name };
  }
  if (p.kind === 'drop') {
    p.list.forEach(function (n) {
      if (!sqlHas(db, n)) { if (p.safe) return; sqlErr('Tabelul ' + n + ' nu există.'); }
      db.forEach(function (x) { if (sqlLow(x.name) !== sqlLow(n) && x.def && x.def.fk.some(function (f) { return sqlLow(f.t) === sqlLow(n); })) sqlErr('Tabelul ' + n + ' nu poate fi șters: tabelul ' + x.name + ' are o cheie externă spre el.'); });
      db = db.filter(function (x) { return sqlLow(x.name) !== sqlLow(n); });
    });
    return { db: db, dropped: p.list.join(', ') };
  }
  t = sqlTable(db, p.t);
  if (p.kind === 'alter') {
    if (!t.def) t.def = { cols: t.cols.map(function (_, j) { return { type: t.rows.some(function (r) { return typeof r[j] === 'string'; }) ? 'TEXT' : 'FLOAT', loose: true }; }), pk: null, uq: [], ck: [], fk: [] };
    if (p.add) { p.add.cols.forEach(function (c) { sqlAddCol(db, t, c); }); p.add.rules.forEach(function (x) { sqlAddRule(db, t, x); }); }
    if (p.dropCol) p.dropCol.forEach(function (c) {
      i = sqlAt(t, c);
      var used = function (u) { return u && u.c.some(function (x) { return sqlLow(x) === sqlLow(c); }); };
      if (used(t.def.pk) || t.def.uq.some(used) || t.def.fk.some(used)) sqlErr('Coloana ' + c + ' este folosită într-o cheie sau regulă.');
      if (t.cols.length === 1) sqlErr('Tabelul trebuie să rămână cu o coloană.');
      t.cols.splice(i, 1); t.def.cols.splice(i, 1);
      t.rows.forEach(function (r) { r.splice(i, 1); });
    });
    if (p.dropRule) {
      var had = false, keep = function (x) { if (x.n && sqlLow(x.n) === sqlLow(p.dropRule)) { had = true; return false; } return true; };
      ['uq', 'ck', 'fk'].forEach(function (k) { t.def[k] = t.def[k].filter(keep); });
      if (t.def.pk && !keep(t.def.pk)) t.def.pk = null;
      if (!had) sqlErr('Regula ' + p.dropRule + ' nu există.');
    }
    if (p.col) {
      i = sqlAt(t, p.col.name);
      var o = t.def.cols[i];
      t.def.cols[i] = { type: p.col.type, len: p.col.len, scale: p.col.scale, nn: !!p.col.nn || !!(t.def.pk && t.def.pk.c.some(function (x) { return sqlLow(x) === sqlLow(p.col.name); })), dv: o.dv, ident: o.ident };
      t.rows.forEach(function (r) { r[i] = sqlFit(r[i], t.def.cols[i], t.cols[i]); });
    }
  } else if (p.kind === 'truncate') t.rows = [];
  else {
    var n = t.rows.length, d = t.def;
    if (p.kind === 'insert' && d) {
      // Coloanele omise primesc valoarea DEFAULT sau numarul automat.
      var idx = p.cols ? p.cols.map(function (c) { return sqlAt(t, c); }) : range(t.cols.length).filter(function (j) { return !d.cols[j].ident; });
      if (idx.some(function (j) { return d.cols[j].ident; })) sqlErr('Coloana cu IDENTITY se completează singură. Nu o scrie în INSERT.');
      if (uniq2(idx).length !== idx.length) sqlErr('O coloană apare de două ori.');
      var vals = p.q ? sqlQuery(p.q, old, null).rows : p.rows.map(function (r) { return r.map(function (e) { return sqlValue(sqlEval(e, { cols: [] }, old)); }); });
      vals.forEach(function (v) {
        if (v.length !== idx.length) sqlErr('Sunt ' + v.length + ' valori pentru ' + idx.length + ' coloane.');
        t.rows.push(d.cols.map(function (c, j) {
          var at = idx.indexOf(j);
          if (at >= 0) return v[at];
          if (c.ident) { c.next = c.next == null ? c.ident[0] + t.rows.length * c.ident[1] : c.next; c.next += c.ident[1]; return c.next - c.ident[1]; }
          return c.dv ? sqlValue(sqlEval(c.dv, { cols: [] }, old)) : null;
        }));
      });
    } else t.rows = sqlTable(sqlRun(p, old).db, p.t).rows;
    if (d) t.rows.forEach(function (r, k) { if (p.kind === 'update' || k >= n) d.cols.forEach(function (c, j) { if (!c.loose) r[j] = sqlFit(r[j], c, t.cols[j]); }); });
    if (p.kind === 'delete') sqlCascade(db, old);
  }
  sqlRules(db);
  return { db: db, table: t.name };
}
function uniq2(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
// Ruleaza tot textul; la prima greseala se opreste si pastreaza ce a mers pana acolo.
function sqlExec(text, db) {
  var out = { db: db, steps: [] };
  try { sqlParse(text, true).forEach(function (p) { var r = sqlDo(p, out.db); r.kind = p.kind; out.db = r.db; out.steps.push(r); }); }
  catch (e) { if (!e || !e.sql) throw e; out.error = e.sql; }
  return out;
}
function sqlRuleTest(t, probes) { // cum se poarta regulile CHECK la cateva valori
  var cols = t.cols.map(function (c) { return { t: t.name, c: c }; });
  return t.cols.map(sqlLow).sort().map(function (c) {
    var i = sqlAt(t, c);
    return probes.map(function (v) {
      var row = t.cols.map(function () { return null; });
      row[i] = v;
      return t.def.ck.some(function (k) { try { return sqlEval(k.e, { cols: cols, row: row }, []) === false; } catch (e) { return false; } }) ? 1 : 0;
    }).join('');
  }).join('|');
}
function sqlLiterals(e, out) {
  if (e && typeof e === 'object') { if (e.k === 'val' && e.v != null) out.push(e.v); Object.keys(e).forEach(function (k) { sqlLiterals(e[k], out); }); }
  return out;
}
function sqlSchema(g, m) { // diferenta de structura intre tabelul corect si cel al elevului; '' = la fel
  var i, miss = g.cols.filter(function (c) { return !m.cols.some(function (x) { return sqlLow(x) === sqlLow(c); }); });
  if (miss.length) return 'Lipsește coloana ' + miss[0] + '.';
  if (m.cols.length > g.cols.length) return 'Tabelul are coloane în plus.';
  if (!g.def || !m.def) return '';
  var set = function (u) { return u ? u.c.map(sqlLow).sort().join() : ''; }, dv = function (c) { return c.dv ? sqlKey(sqlFit(sqlEval(c.dv, { cols: [] }, []), c, '')) : ''; };
  if (set(g.def.pk) !== set(m.def.pk)) return 'Cheia primară nu este cea cerută.';
  for (i = 0; i < g.cols.length; i++) {
    var a = g.def.cols[i], b = m.def.cols[sqlAt(m, g.cols[i])], n = g.cols[i];
    if (a.type !== b.type || (a.len || 0) !== (b.len || 0) || (a.scale || 0) !== (b.scale || 0)) return 'Tipul coloanei ' + n + ' nu este cel cerut.';
    if (a.nn && !b.nn) return 'Coloana ' + n + ' trebuie să fie NOT NULL.';
    if (!a.ident !== !b.ident) return 'Verifică numerotarea automată la coloana ' + n + '.';
    if (dv(a) !== dv(b)) return 'Verifică valoarea DEFAULT la coloana ' + n + '.';
  }
  if (g.def.uq.map(set).sort().join('|') !== m.def.uq.map(set).sort().join('|')) return 'Verifică regula UNIQUE.';
  var fk = function (f) { return f.c.map(sqlLow).join() + '>' + sqlLow(f.t) + '.' + f.rc.map(sqlLow).join() + ' ' + (f.del || ''); };
  if (g.def.fk.map(fk).sort().join('|') !== m.def.fk.map(fk).sort().join('|')) return 'Cheia externă nu este cea cerută.';
  var probes = ['', 'zz'];
  sqlLiterals(g.def.ck, []).concat(sqlLiterals(m.def.ck, [])).forEach(function (v) { probes.push(v); if (typeof v === 'number') probes.push(v - 1, v + 1, v + 0.01, v - 0.01); });
  return sqlRuleTest(g, probes) === sqlRuleTest(m, probes) ? '' : 'Verifică regula CHECK.';
}
function sqlDiff(good, mine, only) { // compara doua baze de date; only: doar randurile acestor tabele
  for (var i = 0; i < good.length; i++) {
    var g = good[i];
    if (only && only.indexOf(sqlLow(g.name)) < 0) continue;
    if (!sqlHas(mine, g.name)) return 'Lipsește tabelul ' + g.name + '.';
    var m = sqlTable(mine, g.name), why = sqlSchema(g, m);
    if (why) return why;
    var at = g.cols.map(function (c) { return sqlAt(m, c); });
    if (!sqlSameRows(g.rows, m.rows.map(function (r) { return at.map(function (j) { return r[j]; }); }))) return 'Datele din tabelul ' + g.name + ' nu sunt cele cerute.';
  }
  return !only && mine.length > good.length ? 'Există un tabel în plus.' : '';
}
// before: tabelele dupa rezolvarile corecte de mai sus; own: tabelele dupa ce a scris elevul mai sus. '' = corect.
function sqlStepCheck(text, key, before, own) {
  text = String(text || '').slice(0, 5000);
  if (!text.trim()) return 'Fără răspuns.';
  var good = sqlParse(key, true), mine;
  try { mine = sqlParse(text, true); } catch (e) { return e.sql || 'Comanda nu poate fi verificată.'; }
  if (good.every(function (p) { return p.kind === 'select'; })) {
    if (mine.length !== good.length || mine.some(function (p) { return p.kind !== 'select'; })) return 'Aici trebuie scris un SELECT.';
    return good.map(function (p, i) { return sqlSameResult(p, mine[i], sqlVariants(before)); }).filter(String)[0] || '';
  }
  var g = sqlExec(key, before), m = sqlExec(text, before), why = m.error || sqlDiff(g.db, m.db);
  if (why && good.every(function (p) { return p.kind === 'insert'; })) {
    // Ordinea coloanelor poate fi alta in tabelul facut de elev.
    var o = sqlExec(text, own);
    if (!o.error && !sqlDiff(g.db, o.db, good.map(function (p) { return sqlLow(p.t); }))) return '';
  }
  if (why) return why;
  if (good.every(function (p) { return p.kind === 'update' || p.kind === 'delete'; })) {
    var sets = sqlVariants(before).slice(1);
    for (var i = 0; i < sets.length; i++) {
      var x = sqlExec(key, sets[i]);
      if (x.error) continue; // datele amestecate nu respecta regulile
      var y = sqlExec(text, sets[i]);
      if (y.error || sqlDiff(x.db, y.db)) return 'Comanda nu modifică rândurile cerute.';
    }
  }
  return '';
}
function sqlStart(tables) { return String(tables || '').trim() ? sqlTables(tables) : []; }
// Nota pe subpuncte: [{ ok, why }].
function taskCheck(p, a) {
  a = a && typeof a === 'object' ? a : {};
  var before = sqlStart(p.tb), own = before;
  return p.key.map(function (k, i) {
    var x = a[i], out;
    if (p.kinds[i] === 'sql') {
      try {
        var why = sqlStepCheck(x, k[0], before, own);
        out = { ok: !why, why: why };
        before = sqlExec(k[0], before).db;
        own = sqlExec(String(x || '').slice(0, 5000), own).db;
      } catch (e) { out = { ok: false, why: e.sql || 'Comanda nu poate fi verificată.' }; }
      return out;
    }
    if (p.kinds[i] === 'single') return { ok: x != null && k[0] === x };
    var t = function (s) { return String(s == null ? '' : s).trim().toUpperCase().replace(/\s+/g, ' ').replace(/[.;]$/, ''); };
    return { ok: k.some(function (y) { return t(y) === t(x); }) };
  });
}
