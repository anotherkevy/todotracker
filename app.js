// Life Todo — app logic.
// ─────────────────────────────────────────────────────────────────────────────
// DATA-SAFETY RULES FOR FUTURE UPDATES
//  1. Never rename/remove the localStorage keys below (LS_*). Add new ones instead.
//  2. Every task carries `v` (its schema version). When a field changes shape,
//     bump ITEM_SCHEMA and add a step in migrateItem(). Old data is upgraded
//     on load and on every pull from the cloud — nothing is ever thrown away.
//  3. Deletes are soft (`deleted: true`) so they sync correctly across devices.
// ─────────────────────────────────────────────────────────────────────────────
const APP_VERSION = '1.1.0';
const ITEM_SCHEMA = 1;
const LS_ITEMS = 'lifetodo.items.v1';
const LS_META = 'lifetodo.meta';
const LS_DIRTY = 'lifetodo.dirty';

const CATS = {
  errands:   { label: 'Errands',   icon: '🚗', ctx: ['out'],    mins: 30, add: 'Add an errand…' },
  shopping:  { label: 'Shopping',  icon: '🛒', ctx: ['store'],  mins: 0,  add: 'Add item (e.g. milk @costco)…' },
  household: { label: 'Home',      icon: '🏠', ctx: ['home'],   mins: 15, add: 'Add a household task…' },
  daily:     { label: 'Daily',     icon: '☀️', ctx: ['home'],   mins: 30, add: 'Add a daily habit…' },
  finance:   { label: 'Finance',   icon: '💵', ctx: ['laptop'], mins: 15, add: 'Add a bill or money task…' },
};
const CTX = {
  home:   { icon: '🏠', label: 'At home' },
  laptop: { icon: '💻', label: 'Laptop' },
  phone:  { icon: '📱', label: 'Phone only' },
  out:    { icon: '🚗', label: 'Out & about' },
  store:  { icon: '🛒', label: 'At a store' },
};
const PLACES = [
  { id: 'home',    label: '🏠 Home',          ctx: ['home', 'laptop', 'phone'], words: ['home', 'house', 'apartment', 'couch', 'apt'] },
  { id: 'coffee',  label: '☕ Coffee shop',    ctx: ['laptop', 'phone'],         words: ['coffee', 'cafe', 'café', 'starbucks', 'library', 'office', 'work', 'desk', 'laptop'] },
  { id: 'out',     label: '🚗 Out & about',    ctx: ['out', 'store', 'phone'],   words: ['out', 'car', 'driving', 'errand', 'town', 'downtown', 'around'] },
  { id: 'store',   label: '🛒 At a store',     ctx: ['store', 'phone'],          words: ['store', 'costco', 'target', 'grocery', 'trader', 'safeway', 'walmart', 'mall', 'shop', 'market'] },
  { id: 'waiting', label: '⏳ Just my phone',  ctx: ['phone'],                   words: ['waiting', 'line', 'phone', 'commute', 'train', 'bus', 'doctor', 'appointment'] },
];
const TIMES = [{ m: 15, l: '15 min' }, { m: 30, l: '30 min' }, { m: 60, l: '1 hr' }, { m: 9999, l: '2 hr+' }];
const RECURS = [['', 'Does not repeat'], ['1d', 'Every day'], ['2d', 'Every 2 days'], ['3d', 'Every 3 days'],
  ['1w', 'Every week'], ['2w', 'Every 2 weeks'], ['1m', 'Every month'], ['3m', 'Every 3 months'],
  ['6m', 'Every 6 months'], ['12m', 'Every year']];

// ── Storage ─────────────────────────────────────────────────────────────────
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
let meta = load(LS_META, {});
let items = load(LS_ITEMS, []).map(migrateItem);
let dirty = new Set(load(LS_DIRTY, []));
function persist() {
  localStorage.setItem(LS_ITEMS, JSON.stringify(items));
  localStorage.setItem(LS_META, JSON.stringify(meta));
  localStorage.setItem(LS_DIRTY, JSON.stringify([...dirty]));
}
function migrateItem(it) {
  it = { ...it };
  if (!it.v) it.v = 1;
  // Future example:
  // if (it.v < 2) { it.newField = deriveFrom(it); it.v = 2; }
  return it;
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const byId = id => items.find(i => i.id === id);
function upsertItem(it, { silent } = {}) {
  it.updatedAt = new Date().toISOString();
  const idx = items.findIndex(i => i.id === it.id);
  if (idx >= 0) items[idx] = it; else items.push(it);
  dirty.add(it.id);
  persist(); scheduleSync();
  if (!silent) render();
}
function newItem(cat, title, extra = {}) {
  const c = CATS[cat];
  return { id: uid(), v: ITEM_SCHEMA, cat, title, notes: '', ctx: [...c.ctx], mins: c.mins || null,
    priority: 'normal', due: null, recur: null, createdAt: new Date().toISOString(), ...extra };
}

// ── Dates ───────────────────────────────────────────────────────────────────
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (s, n) => {
  const d = parseD(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return ymd(d);
};
const diffDays = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);
const addRecur = (s, r) => r.unit === 'month' ? addMonths(s, r.n) : addDays(s, r.unit === 'week' ? r.n * 7 : r.n);
const recurFromCode = c => { if (!c) return null; const n = parseInt(c), u = c.slice(-1); return { n, unit: u === 'm' ? 'month' : u === 'w' ? 'week' : 'day' }; };
const recurToCode = r => r ? `${r.n}${r.unit[0]}` : '';
const recurLabel = r => (RECURS.find(x => x[0] === recurToCode(r)) || [, `every ${r.n} ${r.unit}s`])[1].toLowerCase();
const fmtDate = s => parseD(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const money = n => '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// ── Task semantics ──────────────────────────────────────────────────────────
const doneToday = it => (it.history || []).includes(today());
function isOpen(it) {
  if (it.deleted) return false;
  if (it.cat === 'daily') return !doneToday(it);
  if (it.recur) return true;
  return !it.done;
}
const daysUntil = it => it.due ? diffDays(today(), it.due) : null;
function streak(it) {
  const h = new Set(it.history || []); let d = today(), s = 0;
  if (!h.has(d)) d = addDays(d, -1);
  while (h.has(d)) { s++; d = addDays(d, -1); }
  return s;
}
function complete(id) {
  const it = byId(id); if (!it) return;
  const before = JSON.parse(JSON.stringify(it)); const n = { ...it };
  if (n.cat === 'daily') {
    n.history = [...new Set([...(n.history || []), today()])].sort().slice(-180);
  } else if (n.recur) {
    const anchor = n.cat === 'finance' && n.due ? n.due : today();
    let nx = addRecur(anchor, n.recur);
    while (nx <= today()) nx = addRecur(nx, n.recur);
    n.due = nx; n.lastDone = today();
    n.history = [...(n.history || []), today()].slice(-60);
  } else {
    n.done = true; n.doneAt = new Date().toISOString();
  }
  upsertItem(n);
  toast(n.recur && n.cat !== 'daily' ? `✓ ${n.title} — next ${fmtDate(n.due)}` : `✓ ${n.title}`, () => upsertItem(before));
}
function uncomplete(id) {
  const it = byId(id); if (!it) return; const n = { ...it };
  if (n.cat === 'daily') n.history = (n.history || []).filter(d => d !== today());
  else { n.done = false; n.doneAt = null; }
  upsertItem(n);
}
function removeItem(id) {
  const it = byId(id); if (!it) return; const before = { ...it };
  upsertItem({ ...it, deleted: true });
  toast(`Deleted “${it.title}”`, () => upsertItem({ ...before, deleted: false }));
}

// ── UI helpers ──────────────────────────────────────────────────────────────
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  t.classList.remove('hidden');
  if (undo) t.querySelector('button').onclick = () => { undo(); t.classList.add('hidden'); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 4000);
}
function dueChip(du) {
  if (du === null) return '';
  if (du < 0) return `<span class="chip bad">Overdue ${-du}d</span>`;
  if (du === 0) return `<span class="chip warn">Today</span>`;
  if (du === 1) return `<span class="chip warn">Tomorrow</span>`;
  if (du <= 7) return `<span class="chip">in ${du}d</span>`;
  return `<span class="chip">${fmtDate(addDays(today(), du))}</span>`;
}
function row(it, { showCat = false } = {}) {
  const open = isOpen(it), du = daysUntil(it), m = [];
  if (showCat) m.push(`<span>${CATS[it.cat].icon} ${CATS[it.cat].label}</span>`);
  if (it.cat === 'daily') { const s = streak(it); if (s) m.push(`<span>🔥 ${s} day${s > 1 ? 's' : ''}</span>`); }
  else if (open || it.recur) m.push(dueChip(du));
  if (it.recur && it.cat !== 'daily') m.push(`<span>↻ ${esc(recurLabel(it.recur))}</span>`);
  if (it.amount) m.push(`<span>${money(it.amount)}</span>`);
  if (it.qty) m.push(`<span>×${esc(it.qty)}</span>`);
  if (it.mins && it.cat !== 'shopping') m.push(`<span>${it.mins >= 60 ? (it.mins / 60) + 'h' : it.mins + 'm'}</span>`);
  if (it.cat !== 'shopping' && it.ctx?.length) m.push(`<span>${it.ctx.map(c => CTX[c]?.icon || '').join('')}</span>`);
  const meta = m.filter(Boolean).join('');
  return `<div class="item ${it.priority === 'high' ? 'hi' : ''} ${open ? '' : 'checked'} ${open && du !== null && du < 0 ? 'overdue' : ''}" data-id="${it.id}">
    <button class="check" data-act="toggle" aria-label="${open ? 'Complete' : 'Undo'}">${open ? '' : '✓'}</button>
    <div class="body" data-act="edit">
      <div class="t">${it.priority === 'high' ? '<b class="flag">!</b> ' : ''}${esc(it.title)}</div>
      ${meta ? `<div class="m">${meta}</div>` : ''}
      ${it.notes ? `<div class="n">${esc(it.notes)}</div>` : ''}
    </div></div>`;
}
const cmp = (a, b) => {
  const da = a.due || '9999', db = b.due || '9999';
  if (da !== db) return da < db ? -1 : 1;
  const p = x => x.priority === 'high' ? 0 : x.priority === 'low' ? 2 : 1;
  if (p(a) !== p(b)) return p(a) - p(b);
  return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1;
};
const quickAdd = cat => `<form class="quick" data-cat="${cat}">
  <input name="q" placeholder="${esc(CATS[cat].add)}" autocomplete="off" enterkeyhint="done">
  <button type="submit" class="add">Add</button>
  <button type="button" class="more" data-act="new" data-cat="${cat}" aria-label="Add with details">⋯</button></form>`;

// ── App state ───────────────────────────────────────────────────────────────
const ui = { tab: meta.tab || 'now', place: null, mins: 60, showDone: {} };
const TABS = [['now', '⚡', 'Now'], ...Object.entries(CATS).map(([k, c]) => [k, c.icon, c.label])];

function render() {
  $('#tabs').innerHTML = TABS.map(([k, ic, l]) => {
    const n = k === 'now' ? 0 : items.filter(i => i.cat === k && isOpen(i) && (k === 'daily' || k === 'shopping' || !i.due || daysUntil(i) <= 0)).length;
    return `<button data-tab="${k}" class="${ui.tab === k ? 'on' : ''}"><span class="ic">${ic}</span><span>${l}</span>${n ? `<i class="badge">${n}</i>` : ''}</button>`;
  }).join('');
  const v = $('#view');
  if (ui.tab === 'now') { $('#title').textContent = 'What can I knock out?'; v.innerHTML = viewNow(); }
  else if (ui.tab === 'settings') { $('#title').textContent = 'Settings'; v.innerHTML = viewSettings(); }
  else { $('#title').textContent = CATS[ui.tab].label; v.innerHTML = viewCat(ui.tab); }
}

// ── Category views ──────────────────────────────────────────────────────────
function viewCat(cat) {
  const all = items.filter(i => i.cat === cat && !i.deleted);
  const open = all.filter(isOpen).sort(cmp);
  const closed = all.filter(i => !isOpen(i));
  let h = quickAdd(cat);

  if (cat === 'daily') {
    const done = closed.length, total = all.length;
    h += total ? `<div class="summary"><div class="bar"><i style="width:${total ? 100 * done / total : 0}%"></i></div><span>${done} of ${total} done today</span></div>` : '';
    h += section('', open.concat(closed));
  } else if (cat === 'shopping') {
    const groups = {};
    open.forEach(i => (groups[i.store || 'Anywhere'] ||= []).push(i));
    const keys = Object.keys(groups).sort((a, b) => a === 'Anywhere' ? 1 : b === 'Anywhere' ? -1 : a.localeCompare(b));
    h += keys.map(k => section(k === 'Anywhere' && keys.length === 1 ? '' : k, groups[k])).join('');
    if (closed.length) h += `<div class="sec-h"><span>In the cart (${closed.length})</span><button class="link" data-act="clearcart">Clear</button></div>${closed.map(i => row(i)).join('')}`;
  } else {
    if (cat === 'finance') {
      const soon = open.filter(i => i.amount && i.due && daysUntil(i) <= 30).reduce((s, i) => s + Number(i.amount), 0);
      if (soon) h += `<div class="summary"><span>Due in the next 30 days: <b>${money(soon)}</b></span></div>`;
    }
    const now = open.filter(i => !i.due || daysUntil(i) <= 7), later = open.filter(i => i.due && daysUntil(i) > 7);
    h += section(later.length ? 'Up next' : '', now) + (later.length ? section('Later', later) : '');
    if (closed.length) {
      const showing = ui.showDone[cat];
      h += `<div class="sec-h"><button class="link" data-act="showdone" data-cat="${cat}">${showing ? 'Hide' : 'Show'} completed (${closed.length})</button></div>`;
      if (showing) h += closed.sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 40).map(i => row(i)).join('');
    }
  }
  if (!all.length) h += `<p class="empty">Nothing here yet. Add your first one above.</p>`;
  return h;
}
const section = (title, list) => list.length ? `${title ? `<div class="sec-h"><span>${esc(title)}</span></div>` : ''}<div class="list">${list.map(i => row(i)).join('')}</div>` : '';

// ── Proactive "Now" view ────────────────────────────────────────────────────
function parseFreeText(s) {
  s = s.toLowerCase(); let place = null, mins = null;
  for (const p of PLACES) if (p.words.some(w => s.includes(w))) { place = p.id; break; }
  const m = s.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes)\b/);
  if (m) mins = Math.round(parseFloat(m[1]) * (m[2].startsWith('h') ? 60 : 1));
  else if (/half (an )?hour/.test(s)) mins = 30;
  else if (/an hour|1 hour/.test(s)) mins = 60;
  else if (/few minutes|quick|couple min/.test(s)) mins = 15;
  else if (/all day|afternoon|morning|evening|free/.test(s)) mins = 9999;
  return { place, mins };
}
function suggestions(placeId, mins) {
  const P = PLACES.find(p => p.id === placeId), avail = new Set(P.ctx);
  const cands = items.filter(i => isOpen(i) && i.cat !== 'shopping'
    && (i.ctx || []).some(c => avail.has(c))
    && (!i.recur || i.cat === 'daily' || daysUntil(i) === null || daysUntil(i) <= 1)
    && (i.mins || 15) <= mins);
  const score = i => {
    let s = 10; const du = daysUntil(i);
    if (i.priority === 'high') s += 30; if (i.priority === 'low') s -= 10;
    if (du !== null) { if (du < 0) s += 40 + Math.min(-du, 10) * 2; else if (du === 0) s += 30; else if (du === 1) s += 15; else if (du <= 7) s += 5; }
    if (i.cat === 'daily') s += 20;
    return s;
  };
  cands.sort((a, b) => score(b) - score(a));
  const plan = [], rest = []; let used = 0;
  for (const c of cands) { const m = c.mins || 15; if (used + m <= mins) { plan.push(c); used += m; } else rest.push(c); }
  return { plan, rest, used, avail };
}
function viewNow() {
  let h = `<form class="ask" data-act="ask"><input name="q" placeholder="e.g. “At a coffee shop for 45 min”" autocomplete="off" enterkeyhint="go"><button>Go</button></form>
    <div class="label">Where are you?</div>
    <div class="chips">${PLACES.map(p => `<button class="pill ${ui.place === p.id ? 'on' : ''}" data-act="place" data-v="${p.id}">${p.label}</button>`).join('')}</div>
    <div class="label">How much time?</div>
    <div class="chips">${TIMES.map(t => `<button class="pill ${ui.mins === t.m ? 'on' : ''}" data-act="mins" data-v="${t.m}">${t.l}</button>`).join('')}</div>`;

  if (!ui.place) {
    const open = items.filter(isOpen);
    const overdue = open.filter(i => i.cat !== 'daily' && daysUntil(i) !== null && daysUntil(i) < 0).sort(cmp);
    const todayL = open.filter(i => i.cat !== 'daily' && daysUntil(i) === 0);
    const daily = open.filter(i => i.cat === 'daily');
    h += `<div class="sec-h"><span>Today at a glance</span></div>`;
    if (!overdue.length && !todayL.length && !daily.length) h += `<p class="empty">You're all caught up 🎉</p>`;
    if (overdue.length) h += `<div class="sec-h small"><span>Overdue</span></div><div class="list">${overdue.map(i => row(i, { showCat: true })).join('')}</div>`;
    if (todayL.length) h += `<div class="sec-h small"><span>Due today</span></div><div class="list">${todayL.map(i => row(i, { showCat: true })).join('')}</div>`;
    if (daily.length) h += `<div class="sec-h small"><span>Daily habits left</span></div><div class="list">${daily.map(i => row(i, { showCat: true })).join('')}</div>`;
    return h;
  }
  const { plan, rest, used, avail } = suggestions(ui.place, ui.mins);
  const shop = items.filter(i => i.cat === 'shopping' && isOpen(i));
  if (avail.has('store') && shop.length) {
    const stores = [...new Set(shop.map(i => i.store).filter(Boolean))];
    h += `<button class="card-link" data-act="goto" data-v="shopping">🛒 <b>${shop.length} thing${shop.length > 1 ? 's' : ''} on your shopping list</b>${stores.length ? `<span>${esc(stores.join(', '))}</span>` : ''}</button>`;
  }
  if (!plan.length && !rest.length) return h + `<p class="empty">Nothing fits here right now. Enjoy the free time ☕</p>`;
  const tl = ui.mins >= 9999 ? '' : ` of ${ui.mins} min`;
  h += `<div class="sec-h"><span>Your plan · ~${used} min${tl}</span></div><div class="list">${plan.map(i => row(i, { showCat: true })).join('')}</div>`;
  if (rest.length) h += `<div class="sec-h"><span>If you have more time</span></div><div class="list">${rest.slice(0, 10).map(i => row(i, { showCat: true })).join('')}</div>`;
  return h;
}

// ── Edit sheet ──────────────────────────────────────────────────────────────
function openSheet(it, isNew) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <form class="panel" id="editForm">
    <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>${isNew ? 'New' : 'Edit'}</b><button class="link strong">Save</button></div>
    <label>Title<input name="title" required value="${esc(it.title)}"></label>
    <label>List<select name="cat">${Object.entries(CATS).map(([k, c]) => `<option value="${k}" ${it.cat === k ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label>
    <div class="two" data-show="shopping"><label>Store<input name="store" value="${esc(it.store || '')}" placeholder="Costco"></label><label>Qty<input name="qty" value="${esc(it.qty || '')}" placeholder="2"></label></div>
    <div class="two" data-hide="daily shopping"><label>Due<input type="date" name="due" value="${it.due || ''}"></label>
      <label>Repeats<select name="recur">${RECURS.map(([c, l]) => `<option value="${c}" ${recurToCode(it.recur) === c ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="two" data-hide="shopping"><label>Takes (min)<input type="number" inputmode="numeric" name="mins" value="${it.mins || ''}" placeholder="15"></label>
      <label>Priority<select name="priority">${['low', 'normal', 'high'].map(p => `<option ${it.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div>
    <label data-show="finance errands">Amount ($)<input type="number" step="0.01" inputmode="decimal" name="amount" value="${it.amount || ''}"></label>
    <div data-hide="shopping"><div class="label">Where can I do this?</div>
      <div class="chips">${Object.entries(CTX).map(([k, c]) => `<label class="pill check-pill"><input type="checkbox" name="ctx" value="${k}" ${(it.ctx || []).includes(k) ? 'checked' : ''}>${c.icon} ${c.label}</label>`).join('')}</div></div>
    <label>Notes<textarea name="notes" rows="3">${esc(it.notes || '')}</textarea></label>
    ${isNew ? '' : '<button type="button" class="danger" data-act="delete">Delete</button>'}
  </form>`;
  s.classList.remove('hidden');
  const f = $('#editForm');
  const vis = () => {
    const cat = f.cat.value;
    f.querySelectorAll('[data-show]').forEach(e => e.style.display = e.dataset.show.split(' ').includes(cat) ? '' : 'none');
    f.querySelectorAll('[data-hide]').forEach(e => e.style.display = e.dataset.hide.split(' ').includes(cat) ? 'none' : '');
  };
  f.cat.onchange = vis; vis();
  f.onsubmit = e => {
    e.preventDefault();
    const n = { ...it, title: f.title.value.trim(), cat: f.cat.value, notes: f.notes.value.trim(),
      store: f.store.value.trim() || null, qty: f.qty.value.trim() || null,
      due: f.due.value || null, recur: recurFromCode(f.recur.value),
      mins: parseInt(f.mins.value) || null, priority: f.priority.value,
      amount: f.amount.value ? Number(f.amount.value) : null,
      ctx: [...f.querySelectorAll('input[name=ctx]:checked')].map(x => x.value) };
    if (n.cat === 'daily') { n.recur = null; n.due = null; }
    if (n.recur && !n.due) n.due = today();
    closeSheet(); upsertItem(n);
  };
  f.querySelector('[data-act=delete]')?.addEventListener('click', () => { closeSheet(); removeItem(it.id); });
  if (isNew) setTimeout(() => f.title.focus(), 50);
}
const closeSheet = () => { $('#sheet').classList.add('hidden'); $('#sheet').innerHTML = ''; };

// ── Settings / sync UI ──────────────────────────────────────────────────────
function viewSettings() {
  const c = cfg(); const configured = c.url && c.key;
  const n = items.filter(i => !i.deleted).length;
  return `<div class="card">
    <h3>Cloud sync ${syncLabel()}</h3>
    <p class="muted">Your ${n} tasks are saved on this device. Turn on sync to back them up and share them between your iPhone and computer.</p>
    ${!configured ? `<form data-act="savecfg" class="stack">
        <input name="url" placeholder="Supabase project URL" value="${esc(meta.sbUrl || '')}" autocapitalize="off" autocorrect="off">
        <input name="key" placeholder="Supabase anon key" value="${esc(meta.sbKey || '')}" autocapitalize="off" autocorrect="off">
        <button class="primary">Connect</button></form>`
      : user ? `<p>Signed in as <b>${esc(user.email)}</b></p>
        <div class="row-btns"><button data-act="syncnow">Sync now</button><button data-act="signout">Sign out</button></div>`
      : `<form data-act="signin" class="stack">
        <input name="email" type="email" placeholder="Email" autocomplete="email" autocapitalize="off">
        <input name="pw" type="password" placeholder="Password" autocomplete="current-password">
        <div class="row-btns"><button class="primary">Sign in</button><button type="button" data-act="signup">Create account</button></div></form>`}
    ${configured && meta.sbUrl ? '<button class="link" data-act="forgetcfg">Disconnect Supabase project</button>' : ''}
    ${syncMsg ? `<p class="muted small">${esc(syncMsg)}</p>` : ''}
  </div>
  <div class="card"><h3>Backup</h3>
    <p class="muted">Download a copy of everything, or restore from a backup file. Restoring merges with what's here; it never wipes anything.</p>
    <div class="row-btns"><button data-act="export">Export backup</button><label class="btn">Import backup<input type="file" accept="application/json" data-act="import" hidden></label></div></div>
  <p class="muted small center">Life Todo v${APP_VERSION} · data schema v${ITEM_SCHEMA}</p>`;
}

// ── Cloud sync (Supabase) ───────────────────────────────────────────────────
const cfg = () => ({ url: meta.sbUrl || window.LIFETODO_CONFIG?.supabaseUrl || '', key: meta.sbKey || window.LIFETODO_CONFIG?.supabaseAnonKey || '' });
let sb = null, user = null, syncState = 'local', syncMsg = '';
const syncLabel = () => ({ local: '<span class="chip">Off</span>', signedout: '<span class="chip warn">Signed out</span>', ok: '<span class="chip ok">On</span>', syncing: '<span class="chip">Syncing…</span>', error: '<span class="chip bad">Error</span>' }[syncState]);
function setSync(state, msg = '') {
  syncState = state; if (state === 'error' || msg) syncMsg = msg; else if (state === 'ok') syncMsg = 'Last synced ' + new Date().toLocaleTimeString();
  const d = $('#syncDot'); d.className = 'sync-dot ' + state; d.title = syncMsg || state;
}
async function initSync() {
  const { url, key } = cfg();
  if (!url || !key) { setSync('local'); return; }
  try { const mod = await import('https://esm.sh/@supabase/supabase-js@2'); sb = mod.createClient(url, key); }
  catch { setSync('error', 'Could not load sync library (offline?). Your data is still safe on this device.'); return; }
  const { data } = await sb.auth.getSession(); user = data.session?.user || null;
  sb.auth.onAuthStateChange((_e, s) => {
    const was = user?.id; user = s?.user || null;
    if (user && user.id !== was) pull();
    if (!user) setSync('signedout');
    if (ui.tab === 'settings') render();
  });
  if (user) await pull(); else setSync('signedout');
}
async function pull() {
  if (!sb || !user) return; setSync('syncing');
  const { data, error } = await sb.from('items').select('id,data');
  if (error) { setSync('error', error.message); return; }
  const map = new Map(items.map(i => [i.id, i])), remote = new Set();
  for (const r of data) {
    remote.add(r.id); const ri = migrateItem(r.data), li = map.get(r.id);
    if (!li || (ri.updatedAt || '') > (li.updatedAt || '')) { map.set(r.id, ri); dirty.delete(r.id); }
    else if ((li.updatedAt || '') > (ri.updatedAt || '')) dirty.add(r.id);
  }
  for (const i of map.values()) if (!remote.has(i.id)) dirty.add(i.id);
  items = [...map.values()]; persist(); render(); await push();
}
let pushing = false, pushTimer;
function scheduleSync() { clearTimeout(pushTimer); pushTimer = setTimeout(push, 800); }
async function push() {
  if (!sb || !user) return;
  if (!dirty.size) { setSync('ok'); return; }
  if (pushing) return scheduleSync();
  pushing = true; setSync('syncing');
  const rows = [...dirty].map(byId).filter(Boolean).map(i => ({ id: i.id, user_id: user.id, data: i, updated_at: i.updatedAt }));
  const { error } = await sb.from('items').upsert(rows, { onConflict: 'user_id,id' });
  pushing = false;
  if (error) { setSync('error', error.message); return; }
  rows.forEach(r => { if (byId(r.id)?.updatedAt === r.updated_at) dirty.delete(r.id); });
  persist(); setSync('ok'); if (dirty.size) scheduleSync();
}

// ── Backup ──────────────────────────────────────────────────────────────────
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: 'lifetodo', schema: ITEM_SCHEMA, exportedAt: new Date().toISOString(), items }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `lifetodo-backup-${today()}.json`; a.click();
}
async function importBackup(file) {
  try {
    const j = JSON.parse(await file.text()); const incoming = (j.items || []).map(migrateItem);
    const map = new Map(items.map(i => [i.id, i])); let n = 0;
    for (const ri of incoming) { const li = map.get(ri.id); if (!li || (ri.updatedAt || '') > (li.updatedAt || '')) { map.set(ri.id, ri); dirty.add(ri.id); n++; } }
    items = [...map.values()]; persist(); scheduleSync(); render(); toast(`Restored ${n} task${n === 1 ? '' : 's'}`);
  } catch { toast('That file is not a valid backup'); }
}

// ── First-run examples (fixed ids + old timestamp so they never clash across devices) ──
function seed() {
  const t = today(), old = '2000-01-01T00:00:00.000Z';
  const S = (id, cat, title, x = {}) => ({ ...newItem(cat, title, x), id: 'seed-' + id, updatedAt: old, createdAt: old });
  [S('refund', 'errands', 'Return package & get refund', { mins: 20, ctx: ['out'], due: addDays(t, 3) }),
   S('car', 'errands', 'Car service – oil change', { mins: 90, ctx: ['out'], notes: 'Call to book first', due: addDays(t, 10) }),
   S('carcall', 'errands', 'Book car service appointment', { mins: 5, ctx: ['phone'], priority: 'high' }),
   S('milk', 'shopping', 'Milk'), S('eggs', 'shopping', 'Eggs', { qty: '2 dozen' }),
   S('towels', 'shopping', 'Paper towels', { store: 'Costco' }),
   S('vacuum', 'household', 'Vacuum', { mins: 30, recur: { n: 1, unit: 'week' }, due: t }),
   S('counters', 'household', 'Clean countertops', { mins: 10, recur: { n: 3, unit: 'day' }, due: t }),
   S('laundry', 'household', 'Laundry', { mins: 20, recur: { n: 1, unit: 'week' }, due: addDays(t, 2) }),
   S('workout', 'daily', 'Workout', { mins: 45 }), S('music', 'daily', 'Play music', { mins: 30 }),
   S('bills', 'finance', 'Pay credit card bill', { mins: 5, ctx: ['laptop', 'phone'], recur: { n: 1, unit: 'month' }, due: addDays(t, 5), amount: null }),
   S('rebalance', 'finance', 'Rebalance stock investments', { mins: 30, recur: { n: 3, unit: 'month' }, due: addDays(t, 14) }),
   S('401k', 'finance', 'Review 401k contributions', { mins: 20, recur: { n: 6, unit: 'month' }, due: addDays(t, 30) }),
   S('trip', 'finance', 'Log & split trip expenses', { mins: 20, ctx: ['laptop'] }),
  ].forEach(i => { items.push(i); dirty.add(i.id); });
}

// ── Events ──────────────────────────────────────────────────────────────────
document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; meta.tab = ui.tab; persist(); render(); window.scrollTo(0, 0); return; }
  if (e.target.closest('#settingsBtn')) { ui.tab = 'settings'; render(); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const id = a.closest('.item')?.dataset.id, act = a.dataset.act;
  if (act === 'toggle') { const it = byId(id); isOpen(it) ? complete(id) : uncomplete(id); }
  else if (act === 'edit') openSheet({ ...byId(id) }, false);
  else if (act === 'new') openSheet(newItem(a.dataset.cat, ''), true);
  else if (act === 'close') closeSheet();
  else if (act === 'place') { ui.place = ui.place === a.dataset.v ? null : a.dataset.v; render(); }
  else if (act === 'mins') { ui.mins = Number(a.dataset.v); render(); }
  else if (act === 'goto') { ui.tab = a.dataset.v; render(); }
  else if (act === 'showdone') { ui.showDone[a.dataset.cat] = !ui.showDone[a.dataset.cat]; render(); }
  else if (act === 'clearcart') { items.filter(i => i.cat === 'shopping' && i.done && !i.deleted).forEach(i => upsertItem({ ...i, deleted: true }, { silent: true })); render(); }
  else if (act === 'export') exportBackup();
  else if (act === 'syncnow') pull();
  else if (act === 'signout') { await sb.auth.signOut(); render(); }
  else if (act === 'forgetcfg') { delete meta.sbUrl; delete meta.sbKey; persist(); location.reload(); }
  else if (act === 'signup') {
    const f = a.closest('form'); const { error, data } = await sb.auth.signUp({ email: f.email.value, password: f.pw.value });
    syncMsg = error ? error.message : (data.session ? '' : 'Check your email to confirm, then sign in here.'); render();
  }
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  if (f.classList.contains('quick')) {
    let q = f.q.value.trim(); if (!q) return; const cat = f.dataset.cat, x = {};
    if (q.endsWith('!')) { x.priority = 'high'; q = q.slice(0, -1).trim(); }
    if (cat === 'shopping') { const m = q.match(/^(.*?)\s*@\s*(.+)$/); if (m) { q = m[1]; x.store = m[2].replace(/\b\w/g, c => c.toUpperCase()); } }
    if (cat === 'household' && !x.recur) { x.recur = { n: 1, unit: 'week' }; x.due = today(); }
    upsertItem(newItem(cat, q, x)); setTimeout(() => $('form.quick input')?.focus(), 0);
  } else if (f.dataset.act === 'ask') {
    const r = parseFreeText(f.q.value); if (r.place) ui.place = r.place; if (r.mins) ui.mins = r.mins >= 120 ? 9999 : r.mins;
    if (!r.place && !r.mins) toast('Try something like “home for an hour”'); render();
  } else if (f.dataset.act === 'savecfg') {
    meta.sbUrl = f.url.value.trim(); meta.sbKey = f.key.value.trim(); persist(); await initSync(); render();
  } else if (f.dataset.act === 'signin') {
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value, password: f.pw.value });
    syncMsg = error ? error.message : ''; render();
  }
});
document.addEventListener('change', e => { if (e.target.dataset.act === 'import' && e.target.files[0]) importBackup(e.target.files[0]); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); pull(); } });
setInterval(() => { if (!document.hidden) pull(); }, 120000);

// ── Boot ────────────────────────────────────────────────────────────────────
if (!meta.seeded && !items.length) { seed(); meta.seeded = true; persist(); }
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
render();
initSync();
