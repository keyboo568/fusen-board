'use strict';
const VERSION = '1.18';
const FILE = 'board.json';
// main=枝の色 on=その上の文字 tint=淡い色 ink=淡い色の上の文字（並び順は保存データの番号なので変えない）
const COLORS = [
  { main: '#e8cf4a', on: '#2e2800', tint: '#fcf5d8', ink: '#4d4410' },
  { main: '#de5443', on: '#ffffff', tint: '#f9dedb', ink: '#5e1a12' },
  { main: '#439d6b', on: '#ffffff', tint: '#def0e5', ink: '#1f5136' },
  { main: '#5b6ff5', on: '#ffffff', tint: '#dfe3fd', ink: '#1a2468' },
  { main: '#504db5', on: '#ffffff', tint: '#dcdcef', ink: '#211f52' },
  { main: '#070728', on: '#ffffff', tint: '#ececf1', ink: '#1c1c33' },
  { main: '#e3a25a', on: '#24170a', tint: '#faebde', ink: '#54351a' }
];
// 印は足し算で持つ（1=赤丸 2=① 4=チェック 8=星 16=繰り返し 32=進行中）
const LOOP = 16, WIP = 32;
const MARKS = [[1, 'red', '', '赤丸'], [2, 'one', '1', '優先の1'], [4, 'check', '✓', 'チェック'], [8, 'star', '★', '星'], [LOOP, 'loop', '🔁', '繰り返し'], [WIP, 'wip', '進行中', '進行中']];
// テーマ（シートごと・端末ごとに覚える）。top=中心 sub=枝とその先。枝ごとの色分けだけは付箋の色番号 c を使う
const T = (main, on, tint, ink) => ({ main, on, tint, ink });
const THEMES = {
  indigo: { name: '藍', top: COLORS[5], sub: COLORS[4] },
  forest: { name: '森', top: T('#12352a', '#ffffff'), sub: T('#2f8558', '#ffffff', '#dcefe4', '#1a4630') },
  sunset: { name: '夕焼け', top: T('#4a2412', '#ffffff'), sub: T('#cf5f22', '#ffffff', '#fbe6d8', '#5a2a10') },
  mustard: { name: 'からし', top: T('#3f3210', '#ffffff'), sub: COLORS[0] },
  mono: { name: 'モノトーン', top: T('#16161a', '#ffffff'), sub: T('#4b4d55', '#ffffff', '#e6e7ea', '#26272b') },
  branch: { name: '枝ごとに色分け' }
};
const BASE = 5, BRANCH = [4, 1, 3, 6, 2, 0];
const K = { board: 'fusen.board', cfg: 'fusen.cfg', view: 'fusen.view', views: 'fusen.views', sheet: 'fusen.sheet', themes: 'fusen.themes' };
const $ = id => document.getElementById(id);
const stage = $('stage'), world = $('world'), svg = $('lines'), notesEl = $('notes');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));

// 項目ごとに更新時刻 t と削除印 d を持ち、端末間は「新しい方」を採用する。
// 付箋の文字（text と list）だけは別の時刻 tt で比べる（古い画面で動かしただけで、文字まで古い内容に戻さないため）
let board = clean(load(K.board, {}));
let cfg = load(K.cfg, null);
// 表示中のシートと、シートごとの表示位置（端末ごとに覚える。K.view は 1.05 までの位置）
let cur = load(K.sheet, 'main'), views = load(K.views, { main: load(K.view, null) });
let view = views[cur] || { x: 40, y: 80, s: 1 };
// テーマはシートの th に持って同期する。themes は 1.17 までの端末ごとの控え（th がまだ無いシートだけで使う）
const themes = load(K.themes, {});
const themeKey = () => [(liveSheet(cur) || {}).th, themes[cur]].find(k => Object.hasOwn(THEMES, k)) || 'indigo';
const look = (n, lv) => { const t = THEMES[themeKey()]; return !t.sub ? COLORS[n.c] : lv === 0 ? t.top : t.sub; };
let sel = new Set(), selLink = null, editing = null, selectMode = false;
const els = new Map(), undo = [];

function clean(b) {
  const out = { v: 1, notes: {}, links: {}, sheets: {} };
  const old = Date.now() - 90 * 864e5;
  const num = v => Number.isFinite(v) ? v : 0;
  for (const id of Object.keys(b.notes || {}).sort()) {
    const n = b.notes[id];
    if (n.d) { if (n.t > old) out.notes[id] = { t: num(n.t), d: 1 }; continue; }
    out.notes[id] = { t: num(n.t), tt: Number.isFinite(n.tt) ? n.tt : num(n.t), x: num(n.x), y: num(n.y), c: COLORS[n.c] ? n.c : 0,
      text: String(n.text || ''), url: String(n.url || ''), ses: String(n.ses || ''), m: num(n.m) & 63, f: n.f ? 1 : 0, s: String(n.s || 'main'), list: 0 };
    if (Array.isArray(n.list)) setList(out.notes[id], n.list.map(i => [i && i[0] ? 1 : 0, String(i && i[1] || '')]));
  }
  for (const id of Object.keys(b.links || {}).sort()) {
    const l = b.links[id];
    if (l.d) { if (l.t > old) out.links[id] = { t: num(l.t), d: 1 }; continue; }
    out.links[id] = { t: num(l.t), a: String(l.a), b: String(l.b) };
  }
  // シートの削除印は消さない（消すと、久しぶりに開いた端末から最初のシートが復活するため）
  for (const id of Object.keys(b.sheets || {}).sort()) {
    const s = b.sheets[id];
    out.sheets[id] = s.d ? { t: num(s.t), d: 1 } : { t: num(s.t), name: String(s.name || 'シート'), o: num(s.o), th: String(s.th || '') };
  }
  if (!Object.values(out.sheets).some(s => !s.d)) out.sheets.main = { t: out.sheets.main ? out.sheets.main.t + 1 : 0, name: 'シート1', o: 0, th: '' };
  return out;
}
// タスク枠は list に [チェック済みか, 文字] を並べて持つ。text はいつも list をつないだもの
function setList(n, list) { n.list = list.length ? list : [[0, '']]; n.text = n.list.map(i => i[1]).join('\n'); }
function merge(a, b) {
  const r = { notes: { ...a.notes }, links: { ...a.links }, sheets: { ...a.sheets } };
  for (const k of ['notes', 'links', 'sheets']) for (const id in b[k]) {
    const p = r[k][id], q = b[k][id], n = !p || q.t > p.t ? q : p;
    const w = k === 'notes' && p && !p.d && !q.d ? (q.tt > p.tt ? q : p) : n;
    r[k][id] = w === n ? n : { ...n, text: w.text, list: w.list, tt: w.tt };
  }
  return clean(r);
}
const newId = () => crypto.randomUUID().slice(0, 13);
const live = id => { const n = board.notes[id]; return n && !n.d ? n : null; };
const liveSheet = id => { const s = board.sheets[id]; return s && !s.d ? s : null; };
const sheetIds = () => Object.keys(board.sheets).filter(liveSheet).sort((a, b) => board.sheets[a].o - board.sheets[b].o || (a < b ? -1 : 1));
// 消えたシートに残った付箋は、先頭のシートに出す
const sheetOf = n => liveSheet(n.s) ? n.s : sheetIds()[0];
const here = id => { const n = live(id); return !!n && sheetOf(n) === cur; };
const liveIds = () => Object.keys(board.notes).filter(here);
const liveLinks = () => Object.entries(board.links).filter(([, l]) => !l.d && here(l.a) && here(l.b));
// 中心=0、枝=1、その先=2以上。線のない付箋は 2 扱い
let depth = new Map();
function calcDepth() {
  const kids = new Map(), child = new Set();
  for (const [, l] of liveLinks()) { kids.set(l.a, [...(kids.get(l.a) || []), l.b]); child.add(l.b); }
  depth = new Map();
  let q = [...kids.keys()].filter(i => !child.has(i));
  q.forEach(i => depth.set(i, 0));
  while (q.length) { const i = q.shift(); for (const k of kids.get(i) || []) if (!depth.has(k)) { depth.set(k, depth.get(i) + 1); q.push(k); } }
}
// 折りたたんだ付箋の先をすべて隠す。hidden は隠れている付箋、under は付箋ごとの配下
let hidden = new Set(), parents = new Set();
function under(id) {
  const seen = new Set([id]), q = [id];
  while (q.length) { const i = q.pop(); for (const [, l] of liveLinks()) if (l.a === i && !seen.has(l.b)) { seen.add(l.b); q.push(l.b); } }
  seen.delete(id); return seen;
}
function calcHidden() {
  hidden = new Set(); parents = new Set(liveLinks().map(([, l]) => l.a));
  for (const id of liveIds()) if (board.notes[id].f && parents.has(id) && !hidden.has(id)) for (const i of under(id)) hidden.add(i);
}
const shownIds = () => liveIds().filter(i => !hidden.has(i));
const allFolded = () => { const p = [...sel].filter(i => parents.has(i)); return p.length > 0 && p.every(i => board.notes[i].f); };
function setFold(ids, f) {
  finishEdit(); pushUndo();
  const t = Date.now();
  for (const i of ids) if (live(i) && parents.has(i)) Object.assign(board.notes[i], { f, t });
  changed();
}
const depthOf = id => depth.has(id) ? depth.get(id) : 2;
function childColor(id) {
  const c = board.notes[id].c;
  if (c !== BASE) return c;
  const used = liveLinks().filter(([, l]) => l.a === id).map(([, l]) => board.notes[l.b].c);
  return BRANCH.find(b => !used.includes(b)) ?? BRANCH[used.length % BRANCH.length];
}
function paint(ids, c) {
  const t = Date.now();
  for (const id of ids) {
    const old = board.notes[id].c, seen = new Set([id]), q = [id];
    while (q.length) {
      const i = q.pop(); Object.assign(board.notes[i], { c, t });
      if (old !== BASE) for (const [, l] of liveLinks()) if (l.a === i && !seen.has(l.b) && board.notes[l.b].c === old) { seen.add(l.b); q.push(l.b); }
    }
  }
}
const linkId = (a, b) => [a, b].sort().join('_');

function changed() { store(K.board, board); render(); scheduleSync(); }
function pushUndo() { undo.push(JSON.stringify(board)); if (undo.length > 60) undo.shift(); }
function doUndo() {
  finishEdit();
  if (!undo.length) return;
  const old = JSON.parse(undo.pop()), t = Date.now(), touched = new Set();
  const same = (a, b) => JSON.stringify({ ...a, t: 0, tt: 0 }) === JSON.stringify({ ...b, t: 0, tt: 0 });
  for (const k of ['notes', 'links', 'sheets']) for (const id in board[k]) {
    const o = old[k][id], n = board[k][id];
    if (o ? same(o, n) : n.d) continue;
    if (k === 'notes') touched.add(o && !o.d ? o.s : n.s);
    board[k][id] = o ? { ...o, t } : { t, d: 1 };
    if (k === 'notes' && o && !o.d) board[k][id].tt = n.d || textKey(o) !== textKey(n) ? t : n.tt;
  }
  // 別のシートの操作を戻したときは、そのシートを見せる
  const to = [...touched].find(liveSheet);
  if (to && !touched.has(cur)) setSheet(to);
  changed();
}

// ---- リンク ----
function safeUrl(s) {
  s = s.trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}
// スマホ・タブレットはブラウザ、PCはデスクトップアプリで開く（claude://…/epitaxy/ は公式文書にない形）
const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function sessionUrl(s, mobile = MOBILE) {
  s = s.trim();
  if (!s) return '';
  if (/^local_[\w-]+$/.test(s)) return 'claude://claude.ai/epitaxy/' + s;
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)) return 'claude://claude.ai/epitaxy/local_' + s;
  const m = s.match(/^(?:(?:https|claude):\/\/claude\.ai\/(?:code|epitaxy)\/)?(session_\w+)\/?(?:[?#]\S*)?$/);
  if (m) return (mobile ? 'https://claude.ai/code/' : 'claude://claude.ai/epitaxy/') + m[1];
  if (/^(claude|https):\/\/claude\.ai\/[^\s"'<>]+$/.test(s)) return s;
  return null;
}
function markEl(m) {
  const s = document.createElement('span'); s.className = 'mark ' + m[1]; s.textContent = m[2];
  return s;
}
function chip(href, label) {
  const a = document.createElement('a');
  a.className = 'chip'; a.href = href; a.textContent = label; a.title = href; a.draggable = false;
  if (href.startsWith('https:') || href.startsWith('http:')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return a;
}

// ---- 表示 ----
function render() {
  if (!liveSheet(cur)) useSheet(sheetIds()[0]);
  calcDepth(); calcHidden();
  for (const i of hidden) sel.delete(i);
  if (selLink) { const l = board.links[selLink]; if (!l || l.d || hidden.has(l.a) || hidden.has(l.b)) selLink = null; }
  for (const [id, el] of els) if (!here(id)) { if (editing === id) editing = null; el.remove(); els.delete(id); sel.delete(id); }
  for (const id of liveIds()) {
    const n = board.notes[id];
    let el = els.get(id);
    if (!el) {
      el = document.createElement('div'); el.className = 'note'; el.dataset.id = id;
      const tx = document.createElement('div'); tx.className = 'text';
      const ch = document.createElement('div'); ch.className = 'chips';
      const h = document.createElement('div'); h.className = 'handle'; h.title = 'ドラッグして他の付箋につなぐ';
      const mk = document.createElement('div'); mk.className = 'marks';
      const fo = document.createElement('button'); fo.className = 'fold'; fo.title = 'ひらく';
      fo.onclick = () => { fo.blur(); setFold([id], 0); };
      el.append(tx, ch, h, mk, fo); notesEl.append(el); els.set(id, el);
    }
    el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; 
    const lv = depthOf(id), k = look(n, lv);
    el.classList.toggle('root', lv === 0); el.classList.toggle('branch', lv === 1);
    el.style.setProperty('--main', look(n, 1).main);
    el.style.setProperty('--bg', lv < 2 ? k.main : k.tint);
    el.style.setProperty('--fg', lv < 2 ? k.on : k.ink);
    el.classList.toggle('loop', !!(n.m & LOOP)); el.classList.toggle('wip', !!(n.m & WIP));
    el.classList.toggle('sel', sel.has(id));
    el.classList.toggle('away', hidden.has(id));
    el.classList.toggle('near', !!g && g.k === 'move' && g.snap === id);
    const folded = !!n.f && parents.has(id);
    el.classList.toggle('folded', folded);
    if (folded) el.children[4].textContent = '＋' + under(id).size;
    if (editing !== id) showText(el, n);
    else if (textKey(n) !== el._base) { // 入力状態のまま置いている間に、他の端末で文字が変わった
      if (el._before === el._base) el._before = textKey(n);
      el._base = textKey(n); el._shown = null; showText(el, n); caretEnd(el, n);
    }
    if (el.dataset.m !== String(n.m)) {
      el.dataset.m = n.m;
      const on = MARKS.filter(m => m[0] < LOOP && n.m & m[0]); // 繰り返しと進行中は右上の札と色で見せる
      el.children[3].replaceChildren(...on.map(markEl));
      el.style.setProperty('--mk', on.length ? (1.75 + 0.85 * (on.length - 1)) + 'em' : '0px');
    }
    const key = n.url + '\n' + n.ses;
    if (el.dataset.links !== key) {
      el.dataset.links = key;
      const list = [], u = safeUrl(n.url), s = sessionUrl(n.ses);
      if (u) list.push(chip(u, new URL(u).hostname + ' ↗'));
      if (s) list.push(chip(s, '▶ Claudeを開く'));
      el.children[1].replaceChildren(...list);
      el.children[1].hidden = !list.length;
    }
  }
  drawLines(); drawSheets();
  $('empty').hidden = els.size > 0;
  $('tools').hidden = !sel.size && !selLink;
  $('count').textContent = selLink ? '線を選択中' : sel.size + '枚';
  for (const b of ['bEdit', 'bChild', 'bUrl']) $(b).hidden = sel.size !== 1;
  $('bTask').hidden = !sel.size; $('bTask').textContent = allTask() ? 'ふつうの付箋に戻す' : 'タスクにする';
  $('bFold').hidden = ![...sel].some(i => parents.has(i));
  $('bFold').textContent = allFolded() ? 'ひらく' : '折りたたむ';
  $('bLink').hidden = sel.size < 2;
  $('bLink').textContent = allLinked() ? '線を外す' : '線でつなぐ';
  $('marks').hidden = !sel.size;
  MARKS.forEach((m, i) => $('marks').children[i].setAttribute('aria-pressed', allMarked(m[0])));
}
const allMarked = v => sel.size > 0 && [...sel].every(i => live(i) && board.notes[i].m & v);
const box = id => { const n = board.notes[id], e = els.get(id); return { x: n.x, y: n.y, w: e.offsetWidth, h: e.offsetHeight }; };
// ---- タスク枠 ----
const textKey = n => n.list ? 'L' + JSON.stringify(n.list) : 'T' + n.text;
function itemEl(done, text) {
  const d = document.createElement('div'); d.className = 'item' + (done ? ' done' : '') + (text ? '' : ' blank');
  text ? d.textContent = text : d.append(document.createElement('br')); return d;
}
function showText(el, n) {
  const key = textKey(n); if (el._shown === key) return;
  const tx = el.children[0]; el._shown = key;
  if (n.list) tx.replaceChildren(...n.list.map(i => itemEl(...i))); else tx.textContent = n.text;
}
// 編集中の画面の文字を付箋に写す
function readInto(n, tx) {
  if (n.list) setList(n, [...tx.childNodes].map(c => [c.classList && c.classList.contains('done') ? 1 : 0, c.nodeType === 1 ? readText(c) : c.textContent]));
  else n.text = readText(tx);
}
const caretItem = () => { const a = getSelection().anchorNode, e = a && (a.nodeType === 1 ? a : a.parentElement); return e && e.closest('.item'); };
// 全部消したときなどに、項目の外へ出た文字を項目に入れ直す
function tidyItems(tx) {
  const s = getSelection(), a = s.anchorNode, o = s.anchorOffset;
  let last = null, fixed = false;
  for (const c of [...tx.childNodes]) {
    if (c.nodeName === 'DIV') { c.classList.add('item'); last = null; continue; }
    if (!last) { last = document.createElement('div'); last.className = 'item'; c.before(last); }
    last.append(c); fixed = true;
  }
  if (!tx.firstChild) { tx.append(itemEl(0, '')); s.collapse(tx.firstChild, 0); }
  else if (fixed && a !== tx && tx.contains(a)) s.collapse(a, o);
  else if (fixed) { s.selectAllChildren(tx.lastChild); s.collapseToEnd(); }
  for (const c of tx.querySelectorAll('[style]')) c.removeAttribute('style'); // 項目をつなげたときにブラウザが付ける色を外す
  if (tx.children.length === 1 && !readText(tx.firstChild)) tx.firstChild.classList.remove('done');
}
// 押した所がチェックボックスなら、その項目を返す
function itemAt(el, x, y) {
  return [...el.querySelectorAll('.item')].find(d => {
    const r = d.getBoundingClientRect(), em = parseFloat(getComputedStyle(d).fontSize) * view.s;
    return x > r.left - 6 && x < r.left + 1.5 * em && y >= r.top && y < Math.min(r.bottom, r.top + 1.6 * em) && (el.classList.contains('editing') || !d.classList.contains('blank'));
  });
}
function toggleItem(id, i) {
  const n = live(id); if (!n || !n.list || !n.list[i]) return;
  pushUndo(); setList(n, n.list.map((v, k) => k === i ? [v[0] ? 0 : 1, v[1]] : v)); n.t = n.tt = Date.now(); changed();
}
const allTask = () => sel.size > 0 && [...sel].every(i => live(i) && board.notes[i].list);
function toggleTask() {
  const was = editing; finishEdit(); pushUndo();
  const off = allTask(), t = Date.now();
  for (const i of [...sel].filter(live)) {
    const n = board.notes[i];
    if (off) n.list = 0; else if (!n.list) setList(n, n.text.split('\n').map(s => [0, s])); else continue;
    n.t = n.tt = t;
  }
  changed();
  const one = sel.size === 1 && [...sel][0];
  if (one && (was === one || !board.notes[one].text)) startEdit(one);
}
function curve(a, b, fromRoot) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y, gap = Math.abs(dx) - (a.w + b.w) / 2;
  if (gap > 0) {
    const s = Math.sign(dx), x1 = ac.x + s * a.w / 2, x2 = bc.x - s * b.w / 2;
    if (Math.abs(dy) < 6) return `M${x1} ${ac.y}L${x2} ${bc.y}`;
    // 中心からは大きな弧、枝からは角の丸いカギ線
    if (fromRoot) return `M${ac.x} ${ac.y}Q${ac.x + dx * 0.12} ${bc.y} ${x2} ${bc.y}`;
    const m = x1 + s * Math.min(24, gap / 2), v = Math.sign(dy), r = Math.min(12, gap / 2, Math.abs(dy) / 2);
    return `M${x1} ${ac.y}L${m - s * r} ${ac.y}Q${m} ${ac.y} ${m} ${ac.y + v * r}L${m} ${bc.y - v * r}Q${m} ${bc.y} ${m + s * r} ${bc.y}L${x2} ${bc.y}`;
  }
  const s = Math.sign(dy) || 1, y1 = ac.y + s * a.h / 2, y2 = bc.y - s * b.h / 2, m = (y1 + y2) / 2;
  return `M${ac.x} ${y1}C${ac.x} ${m} ${bc.x} ${m} ${bc.x} ${y2}`;
}
function path(d, cls, id) {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d); p.setAttribute('class', cls); if (id) p.dataset.link = id;
  return p;
}
function drawLines(temp) {
  const out = [];
  for (const [id, l] of liveLinks()) {
    if (hidden.has(l.a) || hidden.has(l.b)) continue;
    const root = depthOf(l.a) === 0, d = curve(box(l.a), box(l.b), root);
    const v = path(d, 'v' + (root ? ' big' : '') + (selLink === id ? ' sel' : ''));
    v.style.stroke = look(board.notes[l.b], 1).main;
    out.push(path(d, 'h', id), v);
  }
  if (temp) out.push(path(temp, 'v sel'));
  svg.replaceChildren(...out);
}
function applyView() { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; views[cur] = view; store(K.views, views); }
const toWorld = (x, y) => ({ x: (x - view.x) / view.s, y: (y - view.y) / view.s });
function zoomAt(x, y, s) {
  s = Math.min(3, Math.max(0.15, s));
  const w = toWorld(x, y);
  view = { s, x: x - w.x * s, y: y - w.y * s }; applyView();
}
function fit() {
  const b = shownIds().map(box);
  if (!b.length) { view = { x: 40, y: 80, s: 1 }; return applyView(); }
  const x1 = Math.min(...b.map(r => r.x)), y1 = Math.min(...b.map(r => r.y));
  const x2 = Math.max(...b.map(r => r.x + r.w)), y2 = Math.max(...b.map(r => r.y + r.h));
  const W = innerWidth - 40, H = innerHeight - 216;
  const s = Math.max(0.15, Math.min(1.2, W / (x2 - x1), H / (y2 - y1)));
  view = { s, x: 20 + (W - (x2 - x1) * s) / 2 - x1 * s, y: 100 + (H - (y2 - y1) * s) / 2 - y1 * s }; applyView();
}
function reveal(id) {
  const r = els.get(id).getBoundingClientRect();
  if (r.right > innerWidth - 20) view.x -= r.right - innerWidth + 20;
  if (r.left < 20) view.x += 20 - r.left;
  if (r.bottom > innerHeight * 0.8) view.y -= r.bottom - innerHeight * 0.8;
  if (r.top < 60) view.y += 60 - r.top;
  applyView();
}

// ---- 操作 ----
function select(ids) { sel = new Set(ids); selLink = null; render(); }
function addNote(x, y, parent) {
  finishEdit(); pushUndo();
  const id = newId(), t = Date.now(), alone = parent && !liveLinks().some(([, l]) => l.a === parent || l.b === parent);
  board.notes[id] = { t, tt: t, x: Math.round(x), y: Math.round(y), c: parent ? childColor(parent) : BASE, text: '', url: '', ses: '', m: 0, f: 0, s: cur, list: 0 };
  if (parent) board.links[linkId(parent, id)] = { t, a: parent, b: id };
  sel = new Set([id]); selLink = null; render();
  if (parent) { if (alone) settle(parent); placeChild(parent, id); els.get(id)._auto = true; }
  changed(); reveal(id); startEdit(id);
}
function addAtCenter() {
  const p = toWorld(innerWidth / 2 - 40, innerHeight / 2 - 60);
  while (liveIds().some(i => Math.abs(board.notes[i].x - p.x) < 15 && Math.abs(board.notes[i].y - p.y) < 15)) { p.x += 24; p.y += 24; }
  addNote(p.x, p.y);
}
// 子がつくと親の表示が大きくなるので、描画した後の大きさで位置を決める
function placeChild(parent, id) {
  const p = box(parent), c = box(id);
  Object.assign(board.notes[id], { x: Math.round(p.x + p.w + 70), y: Math.round(p.y + (p.h - c.h) / 2) });
  settle(id);
}
// 他の付箋（折りたたみ中のものも含む）と重なるなら、空いている所まで下げる
function settle(id) {
  const n = board.notes[id], { x, w, h } = box(id);
  let y = n.y;
  for (const b of liveIds().filter(i => i !== id).map(box).sort((a, b) => a.y - b.y))
    if (x < b.x + b.w + 10 && x + w + 10 > b.x && y < b.y + b.h + 14 && y + h + 14 > b.y) y = b.y + b.h + 16;
  if (y !== n.y) { n.y = Math.round(y); n.t = Date.now(); }
}
function addChild(id) {
  finishEdit();
  if (live(id) && board.notes[id].f) Object.assign(board.notes[id], { f: 0, t: Date.now() });
  if (live(id)) addNote(board.notes[id].x, board.notes[id].y, id);
}
const parentOf = id => { const l = liveLinks().find(([, l]) => l.b === id); return l ? l[1].a : null; };
// 選んだ付箋と同じ親につながる付箋を、すぐ下に足す（親がなければ線なし）
function addSibling(id) {
  finishEdit();
  const n = live(id); if (!n) return;
  pushUndo();
  const parent = parentOf(id), b = box(id), k = newId(), t = Date.now();
  board.notes[k] = { t, tt: t, x: n.x, y: Math.round(b.y + b.h + 16), c: n.c, text: '', url: '', ses: '', m: 0, f: 0, s: cur, list: 0 };
  if (parent) board.links[linkId(parent, k)] = { t, a: parent, b: k };
  select([k]);
  const el = els.get(k); el._auto = true;
  if (parent) { el._above = id; makeRoom(k, id); } else settle(k);
  changed(); reveal(k); startEdit(k);
}
// id を above のすぐ下に置くため、同じ親の下の付箋を配下ごと下げる。下げた先でぶつかる枝も一緒に下げる
function makeRoom(id, above) {
  const n = board.notes[id], me = box(id), t = Date.now();
  const all = new Map(liveIds().filter(i => i !== id).map(i => [i, box(i)]));
  const hit = (a, b, d = 0) => a.x < b.x + b.w + 10 && a.x + a.w + 10 > b.x && a.y + d < b.y + b.h + 14 && a.y + d + a.h + 14 > b.y;
  const own = under(above), stay = new Set([above, ...own]);
  for (let p = parentOf(id); p && !stay.has(p); p = parentOf(p)) stay.add(p);
  for (const b of [...own].filter(i => all.has(i)).map(i => all.get(i)).sort((a, b) => a.y - b.y)) if (hit(me, b)) me.y = b.y + b.h + 16;
  if (me.y !== n.y) Object.assign(n, { y: Math.round(me.y), t });
  const free = [...all.keys()].filter(i => !stay.has(i));
  if (!free.some(i => hit(me, all.get(i)))) return;
  const move = new Set();
  const take = i => {
    for (let p = parentOf(i), seen = new Set([i]); p && !stay.has(p) && !seen.has(p); p = parentOf(p)) { seen.add(p); i = p; }
    for (const k of [i, ...under(i)]) if (k !== id && !stay.has(k)) move.add(k);
  };
  const parent = parentOf(id), a = all.get(above);
  for (const [, l] of liveLinks()) if (l.a === parent && l.b !== id && !stay.has(l.b)) { const b = all.get(l.b); if (b.y > a.y && b.x < a.x + a.w && b.x + b.w > a.x) take(l.b); }
  let d = 0;
  for (let again = true; again;) {
    again = false;
    for (const i of free) {
      const b = all.get(i);
      if (!move.has(i)) {
        if (hit(me, b) || [...move].some(m => { const o = all.get(m); return hit(o, b, d) && (b.y > o.y || !hit(o, b)); })) { take(i); again = true; }
      } else if (hit(b, me, d)) { d = me.y + me.h + 16 - b.y; again = true; }
    }
  }
  for (const i of move) { const o = board.notes[i]; Object.assign(o, { y: Math.round(o.y + d), t }); }
}
function startEdit(id) {
  if (editing === id) return;
  finishEdit();
  const el = els.get(id), tx = el.children[0];
  editing = id; pushUndo(); el._before = textKey(board.notes[id]);
  el._base = el._before; // 画面に出ている文字の元。付箋の文字がこれと違えば、他の端末から届いたもの
  el.classList.add('editing'); tx.contentEditable = 'true'; tx.focus();
  caretEnd(el, board.notes[id]);
}
function caretEnd(el, n) {
  const tx = el.children[0]; if (document.activeElement !== tx) return;
  const r = document.createRange(); r.selectNodeContents(n.list ? tx.lastChild : tx); r.collapse(!!n.list && !readText(tx.lastChild));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function readText(tx) { return tx.innerText.replace(/\r/g, '').replace(/\n$/, ''); }
function finishEdit() {
  if (!editing) return;
  const id = editing, el = els.get(id), n = live(id); editing = null;
  const tx = el.children[0], work = n && { list: n.list, text: '' };
  if (n) { readInto(work, tx); while (work.list && work.list.length > 1 && !work.list.at(-1)[1].trim()) setList(work, work.list.slice(0, -1)); }
  tx.contentEditable = 'false'; el.classList.remove('editing'); tx.blur(); getSelection().removeAllRanges();
  if (!n) return;
  if (el._before === textKey(work)) undo.pop();
  if (textKey(n) === el._base && textKey(n) !== textKey(work)) { Object.assign(n, work); n.t = n.tt = Date.now(); }
  el._shown = null; showText(el, n);
  if (el._above && live(el._above)) { render(); makeRoom(id, el._above); }
  else if (el._auto) settle(id);
  el._auto = false; el._above = null;
  changed();
}
function removeNotes(ids) {
  const t = Date.now(), s = new Set(ids);
  for (const id of ids) board.notes[id] = { t, d: 1 };
  for (const [k, l] of Object.entries(board.links)) if (!l.d && (s.has(l.a) || s.has(l.b))) board.links[k] = { t, d: 1 };
}
function del() {
  finishEdit();
  if (!sel.size && !selLink) return;
  pushUndo();
  if (selLink) { board.links[selLink] = { t: Date.now(), d: 1 }; selLink = null; } else removeNotes([...sel]);
  changed();
}
function connect(a, b) {
  if (a === b) return;
  const t = Date.now(); board.links[linkId(a, b)] = { t, a, b };
  if (board.notes[a].f) Object.assign(board.notes[a], { f: 0, t });
}
// ドラッグした付箋を他の付箋の右側に近づけると、その付箋につなぐ（NEAR=反応する距離）
const NEAR = { x: 60, y: 12 };
function nearTo(id) {
  const m = box(id), skip = under(id).add(id); let best = null, min = Infinity;
  for (const i of shownIds()) {
    if (skip.has(i)) continue;
    const b = box(i), gx = Math.max(0, m.x - b.x - b.w), gy = Math.max(0, m.y - b.y - b.h, b.y - m.y - m.h);
    if (m.x < b.x + b.w / 2 || gx > NEAR.x || gy > NEAR.y) continue;
    const far = gx + gy + Math.abs(m.y + m.h / 2 - b.y - b.h / 2) / 100;
    if (far < min) { min = far; best = i; }
  }
  return best === parentOf(id) ? null : best;
}
function joinTo(p, id) {
  const t = Date.now(), old = parentOf(id);
  if (old) board.links[linkId(old, id)] = { t, d: 1 };
  const c = childColor(p); connect(p, id); paint([id], c); render();
  // 重なっていれば、つないだ付箋の右の空いている所へ配下ごとずらす
  const all = [id, ...under(id)], a = box(p), m = box(id), x0 = m.x, y0 = m.y;
  if (m.x < a.x + a.w + 20) m.x = a.x + a.w + 70;
  for (const b of liveIds().filter(i => !all.includes(i)).map(box).sort((q, r) => q.y - r.y))
    if (m.x < b.x + b.w + 10 && m.x + m.w + 10 > b.x && m.y < b.y + b.h + 10 && m.y + m.h + 10 > b.y) m.y = b.y + b.h + 16;
  if (m.x !== x0 || m.y !== y0) for (const i of all) { const n = board.notes[i]; Object.assign(n, { x: Math.round(n.x + m.x - x0), y: Math.round(n.y + m.y - y0), t }); }
}
function allLinked() {
  const [a, ...r] = sel;
  return r.length > 0 && r.every(b => { const l = board.links[linkId(a, b)]; return l && !l.d; });
}
function toggleLink() {
  finishEdit();
  const [a, ...r] = sel; if (!r.length) return;
  pushUndo();
  const off = allLinked();
  for (const b of r) off ? board.links[linkId(a, b)] = { t: Date.now(), d: 1 } : connect(a, b);
  changed();
}

// ---- シート ----
function useSheet(id) {
  cur = id; store(K.sheet, cur); sel.clear(); selLink = null;
  view = views[cur] || { x: 40, y: 80, s: 1 }; applyView();
}
function setSheet(id) {
  if (id === cur || !liveSheet(id)) return;
  finishEdit(); const first = !views[id];
  useSheet(id); render(); if (first) fit();
}
function addSheet() {
  finishEdit(); pushUndo();
  const ids = sheetIds(), names = ids.map(i => board.sheets[i].name), id = newId();
  let n = ids.length + 1; while (names.includes('シート' + n)) n++;
  board.sheets[id] = { t: Date.now(), name: 'シート' + n, o: Math.max(...ids.map(i => board.sheets[i].o)) + 1, th: '' };
  useSheet(id); changed();
}
function delSheet(id) {
  const ids = sheetIds(), notes = Object.keys(board.notes).filter(i => live(i) && sheetOf(board.notes[i]) === id);
  if (ids.length < 2 || !ids.includes(id)) return;
  if (notes.length && !confirm(`「${board.sheets[id].name}」と、中の付箋${notes.length}枚を削除しますか？（「元に戻す」で戻せます）`)) return;
  finishEdit(); pushUndo(); removeNotes(notes);
  board.sheets[id] = { t: Date.now(), d: 1 };
  if (id === cur) { const k = ids.indexOf(id); useSheet(ids[k + 1] || ids[k - 1]); }
  changed();
}
let sheetKey = '', nameFor = null;
function drawSheets() {
  const ids = sheetIds(), key = JSON.stringify([cur, ids.map(i => [i, board.sheets[i].name])]);
  if (key === sheetKey) return;
  sheetKey = key;
  $('sheets').replaceChildren(...ids.map(id => {
    const b = document.createElement('button'), on = id === cur;
    b.textContent = board.sheets[id].name + (on ? ' ▾' : ''); b.setAttribute('aria-pressed', on);
    const open = () => { const r = b.getBoundingClientRect(); sheetMenu(id, r.left, r.top); };
    b.onclick = () => { b.blur(); on ? open() : setSheet(id); };
    b.oncontextmenu = e => { e.preventDefault(); open(); };
    return b;
  }));
  const now = $('sheets').querySelector('[aria-pressed=true]'); if (now) now.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function sheetMenu(id, x, y) {
  const list = [item('名前を変える', () => { finishEdit(); nameFor = id; $('iName').value = board.sheets[id].name; $('dName').showModal(); $('iName').select(); })];
  if (sheetIds().length > 1) list.push(item('シートを削除', () => delSheet(id), 'danger'));
  showMenu(x, y, list, true);
}

// ---- マウス・タッチ ----
const pts = new Map();
let g = null, lastTap = { t: 0 };
let space = false;
const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
stage.addEventListener('mousedown', e => { if (!e.target.closest('.editing')) e.preventDefault(); });
stage.addEventListener('contextmenu', e => { if (!e.target.closest('.editing,.chip')) e.preventDefault(); });
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('.chip,.fold')) return;
  const el = e.target.closest('.note'), id = el && el.dataset.id;
  if (id && id === editing && !e.target.closest('.handle')) {
    const d = e.button === 0 && itemAt(el, e.clientX, e.clientY);
    if (d) { e.preventDefault(); d.classList.toggle('done'); saveEdit(); }
    return;
  }
  e.preventDefault(); finishEdit();
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { stage.setPointerCapture(e.pointerId); } catch {}
  if (pts.size === 2) { if (g && g.k === 'mark') $('marquee').hidden = true; if (g && g.k === 'move' && g.moved) { g.snap = null; changed(); } g = { k: 'pinch', m: mid(), s: view.s }; return; }
  if (pts.size > 2) return;
  const touch = e.pointerType === 'touch', add = e.shiftKey || e.ctrlKey || e.metaKey || selectMode;
  g = { x: e.clientX, y: e.clientY, moved: false, add, id };
  if (e.button === 1 || e.button === 2 || space) { g.k = 'pan'; g.id = null; g.pan = true; g.v = { ...view }; if (e.button === 2) g.menu = { id, line: e.target.dataset && e.target.dataset.link }; return; }
  if (id && live(id)) {
    if (e.target.closest('.handle')) { g.k = 'link'; return; }
    g.k = 'move'; g.was = sel.has(id);
    const d = !add && itemAt(el, e.clientX, e.clientY); if (d) g.box = [...d.parentNode.children].indexOf(d);
    if (!g.was) select(add ? [...sel, id] : [id]);
    return;
  }
  const line = e.target.dataset && e.target.dataset.link;
  if (line) { g.k = 'none'; sel.clear(); selLink = line; render(); return; }
  if (touch && !selectMode) { g.k = 'pan'; g.v = { ...view }; }
  else { g.k = 'mark'; g.base = add ? [...sel] : []; }
});
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId) || !g) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (g.k === 'pinch') {
    if (pts.size < 2) return;
    const m = mid(); view.x += m.x - g.m.x; view.y += m.y - g.m.y;
    zoomAt(m.x, m.y, view.s * m.d / g.m.d); g.m = m; return;
  }
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.moved) {
    if (Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return;
    g.moved = true;
    if (g.k === 'move') { pushUndo(); const all = new Set(sel); /* 配下も一緒に動かす。Altを押していれば選んだ付箋だけ（折りたたみ中の配下は動かす） */ for (const i of sel) if (live(i)) for (const k of under(i)) if (!e.altKey || (board.notes[i].f && hidden.has(k))) all.add(k); g.from = [...all].filter(live).map(i => [i, board.notes[i].x, board.notes[i].y]); }
  }
  if (g.k === 'pan') { view.x = g.v.x + dx; view.y = g.v.y + dy; applyView(); }
  if (g.k === 'move') {
    const t = Date.now();
    for (const [i, x, y] of g.from) { const n = live(i); if (n) { n.x = Math.round(x + dx / view.s); n.y = Math.round(y + dy / view.s); n.t = t; } }
    g.snap = sel.size === 1 && !e.altKey && live(g.id) ? nearTo(g.id) : null;
    render();
    if (g.snap) drawLines(curve(box(g.snap), box(g.id), depthOf(g.snap) === 0));
  }
  if (g.k === 'link') {
    const a = box(g.id), p = toWorld(e.clientX, e.clientY);
    drawLines(`M${a.x + a.w} ${a.y + a.h / 2}L${p.x} ${p.y}`);
  }
  if (g.k === 'mark') {
    const r = { l: Math.min(g.x, e.clientX), t: Math.min(g.y, e.clientY), w: Math.abs(dx), h: Math.abs(dy) }, m = $('marquee');
    m.hidden = false; m.style.cssText = `left:${r.l}px;top:${r.t}px;width:${r.w}px;height:${r.h}px`;
    const hit = [...els].filter(([i, el]) => { if (hidden.has(i)) return false; const b = el.getBoundingClientRect(); return b.left < r.l + r.w && b.right > r.l && b.top < r.t + r.h && b.bottom > r.t; }).map(([i]) => i);
    select([...g.base, ...hit]);
  }
});
function up(e) {
  if (!pts.delete(e.pointerId) || !g) return;
  const q = g;
  if (q.k === 'pinch') { if (!pts.size) g = null; return; }
  g = null; $('marquee').hidden = true;
  if (q.k === 'move' && q.moved) { if (q.snap && e.type === 'pointerup' && live(q.snap) && live(q.id)) joinTo(q.snap, q.id); return changed(); }
  if (e.type === 'pointercancel') return render();
  if (q.k === 'link') {
    const o = document.elementFromPoint(e.clientX, e.clientY), t = o && o.closest('.note');
    if (t && t.dataset.id !== q.id) { pushUndo(); connect(q.id, t.dataset.id); return changed(); }
    return render();
  }
  if (q.menu && !q.moved) return openMenu(e.clientX, e.clientY, q.menu);
  if (q.moved || q.pan || q.k === 'none') return;
  if (q.box >= 0) { lastTap = { t: 0 }; return toggleItem(q.id, q.box); }
  const now = Date.now(), dbl = now - lastTap.t < 380 && lastTap.id === q.id && Math.hypot(q.x - lastTap.x, q.y - lastTap.y) < 24;
  lastTap = dbl ? { t: 0 } : { t: now, id: q.id, x: q.x, y: q.y };
  if (q.id) {
    if (dbl && !q.add) { select([q.id]); return startEdit(q.id); }
    if (q.add) { if (q.was) { sel.delete(q.id); render(); } } else select([q.id]);
  } else {
    if (dbl && !q.add) { const p = toWorld(e.clientX, e.clientY); return addNote(p.x - 20, p.y - 20); }
    if (!q.add) select([]);
  }
}
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', up);
stage.addEventListener('wheel', e => {
  e.preventDefault();
  const u = e.deltaMode === 1 ? 20 : 1;
  if (e.ctrlKey || e.metaKey) return zoomAt(e.clientX, e.clientY, view.s * Math.exp(-e.deltaY * u * 0.0025));
  view.x -= (e.shiftKey ? e.deltaY : e.deltaX) * u; if (!e.shiftKey) view.y -= e.deltaY * u; applyView();
}, { passive: false });

function saveEdit() {
  const n = editing && live(editing); if (!n) return;
  const el = els.get(editing); readInto(n, el.children[0]); n.t = n.tt = Date.now(); el._base = textKey(n);
  store(K.board, board); drawLines(); scheduleSync();
}
const editingList = () => editing && live(editing) && live(editing).list;
notesEl.addEventListener('input', e => {
  if (editingList() && !e.isComposing) {
    tidyItems(els.get(editing).children[0]);
    // 改行で増えた項目はチェックなしから始める（行の頭で改行したときは、前にできた空の項目のほう）
    const d = e.inputType === 'insertParagraph' && caretItem(), p = d && d.previousElementSibling;
    if (d) (readText(d) && p && !readText(p) ? p : d).classList.remove('done');
  }
  saveEdit();
});
notesEl.addEventListener('compositionend', () => { if (editingList()) { tidyItems(els.get(editing).children[0]); saveEdit(); } });
notesEl.addEventListener('paste', e => {
  if (!editing) return;
  e.preventDefault(); const text = e.clipboardData.getData('text/plain');
  if (!editingList()) return document.execCommand('insertText', false, text);
  text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').forEach((s, i) => { if (i) document.execCommand('insertParagraph'); if (s) document.execCommand('insertText', false, s); });
});
notesEl.addEventListener('drop', e => e.preventDefault());

// ---- キーボード（日本語変換中のキーは無視） ----
addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229 || document.querySelector('dialog[open]')) return;
  const ctrl = e.ctrlKey || e.metaKey, one = sel.size === 1 ? [...sel][0] : null;
  if (e.key === 'Tab' && !e.shiftKey && !ctrl && (editing || one)) { e.preventDefault(); return addChild(editing || one); }
  if (editing) {
    // Enterで確定（タスク枠では次のチェック）、Shift/Ctrl+Enterで改行。スマホはShiftが使えないのでEnterは改行のまま
    if (e.key === 'Enter' && (e.shiftKey || ctrl)) { e.preventDefault(); document.execCommand('insertLineBreak'); }
    else if (e.key === 'Escape' || (e.key === 'Enter' && !MOBILE && !editingList())) { e.preventDefault(); if (e.repeat) return; const id = editing; finishEdit(); select(live(id) ? [id] : []); }
    return;
  }
  if (e.target.closest('button,a') && (e.key === 'Enter' || e.key === ' ')) return;
  if (e.key === ' ') { space = true; e.preventDefault(); }
  else if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
  else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); select(shownIds()); }
  else if (e.key === 'Enter' && one && !e.shiftKey && !ctrl) { e.preventDefault(); if (!e.repeat) addSibling(one); }
  else if ((e.key === 'Enter' || e.key === 'F2') && one && !e.repeat) { e.preventDefault(); startEdit(one); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); }
  else if (e.key === 'Escape') select([]);
});
addEventListener('keyup', e => { if (e.key === ' ') space = false; });
addEventListener('blur', () => { space = false; });

// ---- ボタン ----
$('bAdd').onclick = addAtCenter;
$('bSheet').onclick = () => { $('bSheet').blur(); addSheet(); };
$('bMode').onclick = () => { selectMode = !selectMode; $('bMode').setAttribute('aria-pressed', selectMode); };
$('bUndo').onclick = doUndo;
$('bFit').onclick = fit;
$('bTheme').onclick = () => { $('bTheme').blur(); themeMenu(); };
$('bEdit').onclick = () => { if (sel.size === 1) startEdit([...sel][0]); };
$('bChild').onclick = () => { if (sel.size === 1) addChild([...sel][0]); };
$('bTask').onclick = toggleTask;
$('bFold').onclick = () => setFold([...sel], allFolded() ? 0 : 1);
$('bLink').onclick = toggleLink;
$('bDel').onclick = del;
MARKS.forEach(m => {
  const b = document.createElement('button'); b.append(markEl(m)); b.title = m[3]; b.setAttribute('aria-label', m[3]);
  b.onclick = () => {
    finishEdit(); pushUndo();
    const off = allMarked(m[0]), t = Date.now();
    for (const i of [...sel].filter(live)) { const n = board.notes[i]; n.m = off ? n.m & ~m[0] : n.m | m[0]; n.t = t; }
    changed();
  };
  $('marks').append(b);
});
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
let urlFor = null;
$('bUrl').onclick = () => {
  finishEdit();
  urlFor = [...sel][0]; const n = live(urlFor); if (!n) return;
  $('iUrl').value = n.ses || n.url;
  $('eUrl').textContent = n.ses && n.url ? `この付箋にはリンクが2つついています（もう1つは ${n.url}）。決定すると、上の欄のものだけが残ります` : ''; $('dUrl').showModal();
};
$('okUrl').onclick = () => {
  const v = $('iUrl').value.trim(), n = live(urlFor), ses = sessionUrl(v), url = ses === null ? safeUrl(v) : '';
  if (ses === null && /^(session|local|cshk)[_-][^.]*$/.test(v)) return $('eUrl').textContent = 'セッションIDの形が正しくありません';
  if (url === null) return $('eUrl').textContent = 'リンクの形が正しくありません（http / https のURLか、ClaudeのセッションID）';
  if (n) { pushUndo(); Object.assign(n, { url, ses: ses ? v : '', t: Date.now() }); changed(); }
  $('dUrl').close();
};
$('okName').onclick = () => {
  const s = liveSheet(nameFor), name = $('iName').value.trim();
  if (s && name && name !== s.name) { pushUndo(); Object.assign(s, { name, t: Date.now() }); changed(); }
  $('dName').close();
};
$('iName').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('okName').click(); } };

// ---- 右クリックメニュー（中身は下のボタンと同じ働き） ----
const menu = $('menu');
const closeMenu = () => { menu.hidden = true; };
function item(label, fn, cls) {
  const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
  b.onclick = () => { closeMenu(); fn(); }; return b;
}
function showMenu(x, y, list, above) {
  menu.replaceChildren(...list); menu.hidden = false;
  if (above) y -= menu.offsetHeight + 6;
  menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px';
}
function themeMenu() {
  const r = $('bTheme').getBoundingClientRect();
  showMenu(r.left, r.bottom + 6, Object.entries(THEMES).map(([key, t]) => {
    const b = item(t.name, () => { finishEdit(); pushUndo(); Object.assign(board.sheets[cur], { th: key, t: Date.now() }); changed(); });
    const dots = document.createElement('span'); dots.className = 'dots';
    for (const c of t.sub ? [t.top.main, t.sub.main, t.sub.tint] : [2, 1, 0].map(i => COLORS[i].main)) { const d = document.createElement('i'); d.style.background = c; dots.append(d); }
    b.prepend(dots); b.setAttribute('aria-pressed', key === themeKey()); return b;
  }));
}
function openMenu(x, y, on) {
  if (on.id && live(on.id)) { if (!sel.has(on.id)) select([on.id]); }
  else { select([]); if (on.line) { selLink = on.line; render(); } }
  const list = [];
  if (sel.size) {
    for (const [b, label] of [['bEdit', '編集'], ['bTask', $('bTask').textContent], ['bUrl', 'リンクをつける'], ['bChild', 'つながる付箋を追加'], ['bFold', $('bFold').textContent], ['bLink', $('bLink').textContent]])
      if (!$(b).hidden) list.push(item(label, () => $(b).click()));
    const row = document.createElement('div'); row.className = 'mrow';
    for (const o of $('marks').children) { const c = o.cloneNode(true); c.onclick = () => { closeMenu(); o.click(); }; row.append(c); }
    list.push(row);
    list.push(item('削除', del, 'danger'));
  } else if (selLink) list.push(item('線を削除', del, 'danger'));
  else {
    const p = toWorld(x, y);
    list.push(item('ここに付箋を追加', () => addNote(p.x - 20, p.y - 20)), item('元に戻す', doUndo), item('全体表示', fit));
  }
  showMenu(x, y, list);
}
menu.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointerdown', e => { if (!menu.contains(e.target)) closeMenu(); }, true);
addEventListener('keydown', e => { if (!menu.hidden) { closeMenu(); if (e.key === 'Escape') e.stopPropagation(); } }, true);
addEventListener('wheel', closeMenu, { capture: true, passive: true });
addEventListener('blur', closeMenu);

// ---- GitHubへの保存 ----
let timer = 0, running = false, again = false, privateOk = false;
function status(cls, text) { $('dot').className = cls; $('status').textContent = text; }
function scheduleSync(ms = 3000) { if (!cfg) return; status('busy', '保存待ち'); clearTimeout(timer); timer = setTimeout(sync, ms); }
async function api(path, opt = {}, c = cfg) {
  return fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}${path}`, {
    cache: 'no-store', ...opt,
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + c.token, 'X-GitHub-Api-Version': '2022-11-28' }
  });
}
async function checkRepo(c) {
  const r = await api('', {}, c);
  if (r.status === 401) throw new Error('トークンが無効か期限切れです');
  if (r.status === 404) throw new Error('リポジトリが見つかりません（名前かトークンの対象を確認）');
  if (!r.ok) throw new Error('GitHubエラー ' + r.status);
  if (!(await r.json()).private) throw new Error('保存先が公開リポジトリです。非公開にしてください');
}
const enc = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
// 届いた項目 n のうち、届く前（w）と変わった所だけを控えに写す（自分の移動などの「元に戻す」を残すため）
function patch(o, id, n, w) {
  if (!o[id] || !w || o[id].d || w.d || n.d) { o[id] = n; return; }
  for (const k in n) if (JSON.stringify(n[k]) !== JSON.stringify(w[k])) o[id][k] = n[k];
}
async function syncOnce(c) {
  if (!privateOk) { await checkRepo(c); privateOk = true; }
  const r = await api('/contents/' + FILE, {}, c);
  let sha, remote = null;
  if (r.ok) {
    const j = await r.json();
    if (j.encoding !== 'base64' || !j.content) throw new Error('保存データを読めません（上書きを中止しました）');
    sha = j.sha; remote = clean(JSON.parse(dec(j.content)));
  } else if (r.status === 404) { privateOk = false; await checkRepo(c); privateOk = true; }
  else throw new Error(r.status === 401 ? 'トークンが無効か期限切れです' : 'GitHubエラー ' + r.status);
  if (c !== cfg) return true;
  const mine = JSON.stringify(clean(board));
  board = remote ? merge(board, remote) : clean(board);
  const text = JSON.stringify(board);
  if (text !== mine) {
    // 他の端末から届いた分は「元に戻す」の控えにも入れる（入れないと、元に戻したときに消えてしまう）
    const was = JSON.parse(mine), got = [];
    for (const k of ['notes', 'links', 'sheets']) for (const id in board[k]) if (JSON.stringify(board[k][id]) !== JSON.stringify(was[k][id])) got.push([k, id]);
    undo.forEach((u, i) => { const o = JSON.parse(u); for (const [k, id] of got) patch(o[k], id, board[k][id], was[k][id]); undo[i] = JSON.stringify(o); });
    store(K.board, board); if (!g) render(); }
  if (remote && text === JSON.stringify(remote)) return true;
  const p = await api('/contents/' + FILE, { method: 'PUT', body: JSON.stringify({ message: 'update', content: enc(text), sha }) }, c);
  if (p.ok) return true;
  if (p.status === 409 || p.status === 422) return false;
  throw new Error(p.status === 403 || p.status === 404 ? 'トークンに書き込み権限がありません' : 'GitHubエラー ' + p.status);
}
async function sync() {
  if (!cfg) return status('', 'この端末だけ');
  if (running) { again = true; return; }
  clearTimeout(timer); running = true; again = false; status('busy', '保存中');
  const c = cfg;
  try {
    let ok = false;
    for (let i = 0; i < 4 && !ok; i++) ok = await syncOnce(c);
    if (!ok) throw new Error('保存が混み合っています');
    if (c === cfg) { status('ok', '保存済み'); $('eSet').textContent = ''; }
  } catch (e) {
    if (c === cfg) {
      const net = e instanceof TypeError;
      status('err', net ? 'オフライン' : '保存エラー');
      $('eSet').textContent = net ? 'GitHubにつながりません。付箋はこの端末に残っています' : e.message;
    }
  }
  running = false;
  if (again) scheduleSync(1500);
}
$('bSet').onclick = () => {
  finishEdit();
  $('iOwner').value = cfg ? cfg.owner : (location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '');
  $('iRepo').value = cfg ? cfg.repo : 'fusen-data'; $('iTok').value = '';
  $('iTok').placeholder = cfg ? '設定済み（変えるときだけ入力）' : 'github_pat_…';
  $('bOff').hidden = !cfg; $('dSet').showModal();
};
$('okSet').onclick = async () => {
  const c = { owner: $('iOwner').value.trim(), repo: $('iRepo').value.trim(), token: $('iTok').value.trim() || (cfg ? cfg.token : '') };
  if (!c.owner || !c.repo || !c.token) return $('eSet').textContent = '3つとも入力してください';
  $('eSet').textContent = '確認中…';
  try { await checkRepo(c); } catch (e) { return $('eSet').textContent = e instanceof TypeError ? 'GitHubにつながりません' : e.message; }
  cfg = c; privateOk = true; store(K.cfg, cfg); $('iTok').value = ''; $('eSet').textContent = ''; $('dSet').close(); sync();
};
$('bOff').onclick = () => {
  const synced = $('dot').className === 'ok';
  if (!confirm(synced ? 'この端末からトークンと付箋の控えを消します。GitHub側の付箋は残ります。' : 'まだGitHubに保存できていない変更があるかもしれません。この端末のトークンと付箋の控えを消しますか？')) return;
  cfg = null; privateOk = false; clearTimeout(timer); undo.length = 0;
  localStorage.removeItem(K.cfg); localStorage.removeItem(K.board);
  board = clean({}); sel.clear(); selLink = null; render(); status('', 'この端末だけ'); $('dSet').close();
};
document.addEventListener('visibilitychange', () => { if (cfg) sync(); });
addEventListener('online', () => { if (cfg) sync(); });
setInterval(() => { if (cfg && !document.hidden && !g) sync(); }, 60000);

$('ver').textContent = 'v' + VERSION;
applyView(); render(); sync();
