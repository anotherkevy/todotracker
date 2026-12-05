import { parseEntry, shopListFor } from './parse.js';
// Life Todo — app logic.
// ─────────────────────────────────────────────────────────────────────────────
// DATA-SAFETY RULES FOR FUTURE UPDATES
//  1. Never rename/remove the localStorage keys below (LS_*). Add new ones instead.
//  2. Every task carries `v` (its schema version). When a field changes shape,
//     bump ITEM_SCHEMA and add a step in migrateItem(). Old data is upgraded
//     on load and on every pull from the cloud — nothing is ever thrown away.
//  3. Deletes are soft (`deleted: true`) so they sync correctly across devices.
// ─────────────────────────────────────────────────────────────────────────────
const APP_VERSION = '1.55.0';
const ITEM_SCHEMA = 4;
const PRIORITIES = [['', 'None'], ['optional', 'Optional'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];   // v1.53: Optional = nice to do, never late
const isOptional = i => i.priority === 'optional';
const PREFS_ID = 'prefs'; // synced settings record (e.g. pinned lists); not a task
// v1.41: shopping is sorted into 6 default lists (an item's `store` names its default list)
const SHOP_LISTS = [['online', 'Online', 'globe'], ['groceries', 'Groceries', 'bag'], ['costco', 'Costco', 'box'], ['hardware', 'Hardware store', 'tools'], ['gear', 'Gear', 'backpack'], ['furniture', 'Furniture', 'sofa']];   // v1.42: line icons
const DEFAULT_STORES = SHOP_LISTS.map(x => x[1]);
const mapStore = s => !s ? null : DEFAULT_STORES.includes(s) ? s : /costco|bulk/i.test(s) ? 'Costco' : (shopListFor(s) || 'Groceries');
const LS_ITEMS = 'lifetodo.items.v1';
const LS_META = 'lifetodo.meta';
const LS_DIRTY = 'lifetodo.dirty';
const LS_SEEN = 'lifetodo.seenVersion'; // v1.25.11: last app version opened on this device (for "What's new")
const LS_STASH = 'lifetodo.stash'; // your tasks, set aside on this device while signed out (restored on sign-in)

const BUILTIN_CATS = {
  general:   { label: 'General',   icon: 'i:general', ctx: [], add: 'Add anything…' },   // v1.50: not tied to any place   // v1.25.10: first category
  errands:   { label: 'Errands',   icon: 'i:errands', ctx: ['out'], add: 'Add an errand…' },
  shopping:  { label: 'Shopping',  icon: 'i:shopping', ctx: ['store'], add: 'Add item (e.g. milk @costco)…' },
  household: { label: 'Household', icon: 'i:household', ctx: ['home'], add: 'Add a household task…' },
  daily:     { label: 'Daily',     icon: 'i:daily', ctx: ['home'], add: 'Add a daily habit…' },
  gym:       { label: 'Gym',       icon: 'i:gym', ctx: ['gym'], add: 'Add a workout or class…' },
  finance:   { label: 'Finance',   icon: 'i:finance', ctx: ['laptop'], add: 'Add a bill or money task…' },
  desk:      { label: 'Desk',      icon: 'i:desk', ctx: ['laptop'], add: 'Add a desk / laptop task…' },
  travel:    { label: 'Travel',    icon: 'i:plane', ctx: ['laptop', 'out'], add: 'Add a trip task…' },   // v1.49
  shared:    { label: 'Shared',    icon: 'i:shared', ctx: [], add: '', sharedOnly: true },   // v1.49: shared lists from categories you don't have; no loose tasks
};
// v1.27.4: the live category set. Built-ins can be hidden and reordered (not renamed); people can add
// their own (id 'c_…', emoji, name, ring color, weekly goal, places). Hidden / deleted categories are
// simply absent from CATS, so every `CATS[i.cat]` check already leaves their tasks out everywhere.
// Settings live in the synced prefs record as `catPrefs` = { order: [], hidden: [], custom: [] }.
const CATS = {};
// v1.42: line icons in the style of Today / Favorites / Activity (24×24, 2px stroke, round ends). A category, ring or
// list icon stored as "i:<name>" draws one of these; anything else is an emoji (custom categories can still use 1–2 emoji).
const ICONS = {

  // built-in categories
  general: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  errands: '<circle cx="15" cy="4.5" r="2"/><path d="M8 9.5l3-2h3l2.5 3.5 2.5 1"/><path d="M14 7.5l-3 6"/><path d="M11 13.5l3 2.5-1 5"/><path d="M11 13.5l-2.5 3.5H5"/><path d="M2 9h3M1 13h3"/>',   // v1.43: a person dashing
  shopping: '<circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h10.8L20 8H6.2"/>',
  household: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  daily: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',   // habit: a loop around a check
  gym: '<path d="M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12"/>',
  finance: '<circle cx="12" cy="12" r="9.5"/><path d="M15 8.6c-.6-.9-1.7-1.4-3-1.4-1.8 0-3 .9-3 2.3 0 3.1 6 1.6 6 4.8 0 1.4-1.3 2.4-3 2.4-1.4 0-2.6-.6-3.2-1.6"/><path d="M12 5.6v12.8"/>',   // v1.52: $ in a circle
  desk: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  // library for your own categories
  paw: '<circle cx="7" cy="9" r="1.8"/><circle cx="17" cy="9" r="1.8"/><circle cx="10" cy="5.5" r="1.8"/><circle cx="14" cy="5.5" r="1.8"/><path d="M12 12c-3 0-5.5 3-5.5 5.5 0 2 1.5 3 3 3 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5c1.5 0 3-1 3-3C17.5 15 15 12 12 12z"/>',
  plant: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 14c0-3-2.5-5.5-6-5.5 0 3 2.5 5.5 6 5.5z"/><path d="M7 21h10"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4"/><path d="M9 7h6"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  bike: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5 9 9h6l3.5 7.5M9 9 12 16.5h-6.5M15 9l-1.5-3H11"/>',
  baby: '<path d="M10 3h4v3h-4z"/><path d="M9 6h6l1 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9z"/><path d="M8 12h8M8 16h8"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  cook: '<path d="M4 10h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z"/><path d="M2 10h20M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2"/>',
  shared: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.7 2.8 2.4 3.2 4.7"/>',   // v1.49: two people
  plane: '<path d="M10.5 13 3 10.5l1.5-1.5 7.5 1L16 6c1-1 3-1.5 3.5-1s0 2.5-1 3.5L14.5 12l1 7.5L14 21l-2.5-7.5L8 17v3l-1.5 1-1-3.5L2 16.5l1-1.5h3z"/>',
  mind: '<circle cx="12" cy="5" r="2"/><path d="M12 8v5M5 12c2.5 0 4.5-1 7-1s4.5 1 7 1M7 20l2-5h6l2 5M5 20h14"/>',
  bath: '<path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M6 12V6a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2"/>',
  tools: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.2L4 17l3 3 5.3-5.2a4 4 0 0 0 5.2-5.3l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  health: '<rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="m9.5 9.5 5 5"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r="1"/><circle cx="18" cy="13.5" r="1"/>',
  school: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2 2 10 2 12 0v-5M22 9v6"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M12 3a14 14 0 0 1 0 18M3.5 9h17M3.5 15h17"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="14" r="3.5"/>',
  laundry: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13" r="4.5"/><path d="M8 6.5h.01M11 6.5h5"/>',
  idea: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  heart: '<path d="M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9z"/>',
  gift: '<rect x="3" y="9" width="18" height="12" rx="1.5"/><path d="M3 13h18M12 9v12M12 9C10 9 7.5 8.5 7.5 6.5S10 4 12 9zM12 9c2 0 4.5-.5 4.5-2.5S14 4 12 9z"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
  coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  shirt: '<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z"/>',
  car: '<path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  tree: '<path d="M12 3 6 11h3l-4 6h14l-4-6h3z"/><path d="M12 17v4"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 6 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-6-3.5-9S9.5 5.5 12 3z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  tooth: '<path d="M7 3c-2 0-3.5 2-3 4.5.4 2 1.5 3 2 5 .6 2.5.5 8.5 2.5 8.5s2-5 3.5-5 1.5 5 3.5 5 1.9-6 2.5-8.5c.5-2 1.6-3 2-5C20.5 5 19 3 17 3c-2 0-3 1-5 1S9 3 7 3z"/>',
  kid: '<circle cx="12" cy="6" r="3"/><path d="M8 21v-6l-2-3 3-2h6l3 2-2 3v6M10 21v-4h4v4"/>',
  // default shopping lists
  bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  backpack: '<path d="M6 9a6 6 0 0 1 12 0v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9 5V3.5h6V5M9 21v-6h6v6M6 13h12"/>',
  sofa: '<path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/><path d="M3 11a2 2 0 0 1 2 2v2h14v-2a2 2 0 0 1 4 0v5H1v-5a2 2 0 0 1 2-2z"/><path d="M4 18v2M20 18v2"/>',
};
const ICON_LIB = ['paw', 'plant', 'book', 'music', 'bike', 'baby', 'kid', 'palette', 'cook', 'coffee', 'plane', 'car', 'mind', 'bath', 'tools', 'health', 'tooth', 'game', 'school', 'work', 'ball', 'camera', 'laundry', 'idea', 'heart', 'gift', 'calendar', 'phone', 'shirt', 'home', 'tree', 'film', 'code', 'globe', 'star'];
const svgIc = (k, cls = 'lic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
const isLineIc = icon => typeof icon === 'string' && icon.startsWith('i:') && !!ICONS[icon.slice(2)];
// v1.28.1: a custom category's icon can be 1–2 emoji. `ic` is the HTML for fixed-size spots (two emoji shrink to fit).
const graphemes = s => { try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s || '')].map(x => x.segment); } catch { return Array.from(s || ''); } };
const isEmoji = g => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(g);
const onlyEmoji = (s, max = 2) => graphemes(s).filter(isEmoji).slice(0, max);
const escIc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));   // (esc isn't defined yet at load)
const icHTML = icon => isLineIc(icon) ? svgIc(icon.slice(2)) : graphemes(icon).length > 1 ? `<span class="ic2">${escIc(icon)}</span>` : escIc(icon);
const PLACE_CTX = { home: 'home', desk: 'laptop', out: 'out', gym: 'gym', store: 'store' };   // place id → task "where" key
const catPrefsRaw = () => (items.find(i => i.id === PREFS_ID) || {}).catPrefs || {};
const customCats = () => (catPrefsRaw().custom || []).filter(c => c && c.id && !c.deleted);
const hiddenCats = () => new Set(catPrefsRaw().hidden || []);
// every category this person has (shown or hidden), in their order
function allMyCats() {
  const all = { ...BUILTIN_CATS }, names = catPrefsRaw().names || {};
  for (const [k, o] of Object.entries(names)) if (all[k] && o) { const label = (o.label || '').trim() || all[k].label;   // v1.44: renamed built-ins
    all[k] = { ...all[k], label, icon: o.icon || all[k].icon, add: label === BUILTIN_CATS[k].label ? all[k].add : `Add to ${label}…`, renamed: label !== BUILTIN_CATS[k].label || (o.icon && o.icon !== BUILTIN_CATS[k].icon),
      ...(Array.isArray(o.places) ? { ctx: o.places.map(p => PLACE_CTX[p] || p), places: o.places } : {}) }; }   // v1.50: where you can do a built-in category
  customCats().forEach(c => { all[c.id] = { label: c.label || 'Category', icon: c.icon || '📌', ic: icHTML(c.icon || '📌'), ctx: (c.places || []).map(p => PLACE_CTX[p] || p), add: `Add to ${c.label || 'this category'}…`, custom: true, color: c.color, places: c.places || [] }; });
  const order = (catPrefsRaw().order || []).filter(k => all[k]);
  Object.keys(all).forEach(k => { if (!order.includes(k)) order.push(k); });
  return order.map(k => [k, all[k]]);
}
const catKnownToMe = k => !!BUILTIN_CATS[k] || (catPrefsRaw().custom || []).some(c => c.id === k);
function applyCatPrefs() {
  const hid = hiddenCats();
  Object.keys(CATS).forEach(k => delete CATS[k]);
  for (const [k, c] of allMyCats()) if (!hid.has(k)) CATS[k] = { ...c, raw: c.icon, icon: icHTML(c.icon), ic: icHTML(c.icon) };   // v1.42: .icon is HTML (line icon or emoji)
  if (!Object.keys(CATS).length) CATS.general = { ...BUILTIN_CATS.general, raw: BUILTIN_CATS.general.icon, icon: icHTML(BUILTIN_CATS.general.icon), ic: icHTML(BUILTIN_CATS.general.icon) };   // never end up with none
  // v1.49: Travel starts hidden if you already made your own "Travel"; Shared exists only while it holds a list, always last
  if (CATS.travel && !catPrefsRaw().travelSeen && (catPrefsRaw().custom || []).some(c => /^travel$/i.test((c.label || '').trim()))) delete CATS.travel;
  const sh = CATS.shared; delete CATS.shared;
  if (sh && (meta.sharedLists || []).some(l => !CATS[l.kind || 'shopping'])) CATS.shared = sh;
}
// v1.42: the start page is "Today" — a sunrise (Household now has the house)
const HOME_ICON = `<svg class="svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3 18h18M6 21h12"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 3v3M4.2 8.2l2 2M19.8 8.2l-2 2M2 14h2.5M19.5 14H22"/></svg>`;
// Activity icon: concentric progress rings (matches the score ring on the page)
const ACTIVITY_ICON = `<svg class="svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.2">
  <circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2a10 10 0 1 1-9.6 12.8"/>
  <circle cx="12" cy="12" r="6" opacity=".25"/><path d="M12 6a6 6 0 1 1-5.2 9"/>
  <circle cx="12" cy="12" r="2" opacity=".25"/><path d="M12 10a2 2 0 1 1-2 2"/></svg>`;
const CTX = {
  home:   { icon: '🏠', label: 'Home' },
  laptop: { icon: '💻', label: 'Desk' },   // key stays 'laptop' so saved tasks keep working
  phone:  { icon: '📱', label: 'Phone' },
  out:    { icon: '🚗', label: 'Out & about' },
  store:  { icon: '🛒', label: 'Store' },
  gym:    { icon: '🏋️', label: 'Gym' },
};
// Home page: proactive suggestions, optionally narrowed to where you are
// v1.27.3: "Where are you?" — picking a place boosts the tasks you can do there (it doesn't hide the rest).
// A task fits a place when its category or its own "where" includes the place's key; phone calls fit home and desk.
// v1.50: a task is doable where its category is, unless you set its own places (ctxSet) — then exactly those
const taskCtx = i => i.ctxSet ? (i.ctx || []) : [...new Set([...(CATS[i.cat]?.ctx || []), ...(i.ctx || [])])];
const fitsCtx = (i, key) => taskCtx(i).includes(key);
const CONTEXTS = [
  { id: 'all',   icon: '✨', label: 'Anywhere', pill: 'Ready for anything', sub: 'Ready for anything', grad: 'linear-gradient(135deg,#a78bfa,#60a5fa)' },
  { id: 'home',  icon: '🏠', label: 'Home', pill: 'At home', q: 'Still at home?', for: 'home', at: 'at home', sub: 'Household, Daily', grad: 'linear-gradient(135deg,#ffd60a,#ff9f0a)', match: i => fitsCtx(i, 'home') || (i.ctx?.includes('phone') && i.cat !== 'shopping') },
  { id: 'desk',  icon: '💻', label: 'At my desk', pill: 'At my desk', q: 'Still at your desk?', for: 'your desk', at: 'at your desk', sub: 'Desk, Finance', grad: 'linear-gradient(135deg,#64d2ff,#0a84ff)', match: i => fitsCtx(i, 'laptop') || (i.ctx?.includes('phone') && i.cat !== 'shopping') },
  { id: 'out',   icon: '🚗', label: 'Out & about', pill: 'Out & about', q: 'Still out and about?', for: 'errands', at: 'while you\'re out', sub: 'Errands', grad: 'linear-gradient(135deg,#30d158,#64d2ff)', match: i => fitsCtx(i, 'out') },
  { id: 'gym',   icon: '🏋️', label: 'Gym', pill: 'At the gym', q: 'Still at the gym?', for: 'the gym', at: 'at the gym', sub: 'Gym', grad: 'linear-gradient(135deg,#ff375f,#ff9f0a)', match: i => fitsCtx(i, 'gym') },
  { id: 'store', icon: '🛒', label: 'Store', pill: 'At the store', q: 'Still at the store?', for: 'the store', at: 'at the store', sub: 'Shopping lists', grad: 'linear-gradient(135deg,#ff9f0a,#ffd60a)', match: i => fitsCtx(i, 'store') },
];
const GREETINGS = {
  home:  ['Welcome home', 'Home sweet home', 'Cozy day in', 'Let\'s get the house in order', 'Good to be home'],
  desk:  ['Time to focus', 'Let\'s clear the desk', 'Heads down', 'Let\'s get some work done', 'Focus mode on'],
  out:   ['Safe travels', 'Out and about', 'Let\'s knock out some errands', 'Enjoy the trip', 'On the move'],
  gym:   ['Have a good workout', 'Let\'s get those reps in', 'Crush it today', 'Time to sweat', 'Strong day ahead'],
  store: ['Happy shopping', 'Got your list', 'Let\'s fill the cart', 'Shop smart', 'Don\'t forget the milk'],
};
const PLACE_CHECK_MS = 60 * 60 * 1000;   // "Still at …?" after an hour
const RECURS = [['', 'Does not repeat'], ['1d', 'Every day'], ['2d', 'Every 2 days'], ['3d', 'Every 3 days'],
  ['1w', 'Every week'], ['2w', 'Every 2 weeks'], ['1m', 'Every month'], ['3m', 'Every 3 months'],
  ['6m', 'Every 6 months'], ['12m', 'Every year']];

// ── Storage ─────────────────────────────────────────────────────────────────
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
let meta = load(LS_META, {});
let items = load(LS_ITEMS, []).map(migrateItem);
let dirty = new Set(load(LS_DIRTY, []));
applyCatPrefs();
function persist() {
  localStorage.setItem(LS_ITEMS, JSON.stringify(items));
  localStorage.setItem(LS_META, JSON.stringify(meta));
  localStorage.setItem(LS_DIRTY, JSON.stringify([...dirty]));
}
function migrateItem(it) {
  it = { ...it };
  if (!it.v) it.v = 1;
  // v2: shopping items are filed under a store section (Costco / Bulk, Groceries, or a custom store)
  if (it.v < 2) {
    if (it.cat === 'shopping') {
      if (!it.store) it.store = 'Groceries';
      else if (/costco|bulk/i.test(it.store)) it.store = 'Costco / Bulk';
    }
    it.v = 2;
  }
  // v3: priority is none/low/medium/high ('normal' → none)
  if (it.v < 3) { if (it.priority === 'normal') it.priority = null; it.v = 3; }
  // v4 (v1.41): old stores move to the default shopping lists (Costco / Bulk → Costco, Amazon → Online, IKEA → Furniture…; others → Groceries)
  if (it.v < 4) { if (it.cat === 'shopping' && it.store) it.store = mapStore(it.store); it.v = 4; }
  // Future: if (it.v < 5) { ...; it.v = 5; }
  return it;
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const byId = id => items.find(i => i.id === id);
function upsertItem(it, { silent } = {}) {
  it.updatedAt = new Date().toISOString();
  const idx = items.findIndex(i => i.id === it.id);
  if (idx >= 0) items[idx] = it; else items.push(it);
  if (!it.demo) dirty.add(it.id);
  persist(); scheduleSync();
  if (!silent) render();
}
function newItem(cat, title, extra = {}) {
  const c = CATS[cat] || BUILTIN_CATS[cat] || { ctx: [] };
  const d = {};   // no default due date, repeat or list — only what you specify (v1.41: shopping has no default store either)
  return { id: uid(), v: ITEM_SCHEMA, cat, title, notes: '', ctx: [...c.ctx],
    priority: null, due: null, recur: null, createdAt: new Date().toISOString(), ...d, ...extra };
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
// v1.30.8: a repeat is { n, unit } plus optionally wd (weekday 0–6) for weeks, or md (day of month) / nth + wd for months.
// Years are months × 12. Old repeats have none of the extra fields and behave as before.
const WD_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH_NAMES = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th');
const dim = (y, m) => new Date(y, m + 1, 0).getDate();
function nthWeekday(y, m, nth, wd) {   // m: 0–11; nth 1–4 or -1 (last)
  if (nth === -1) { const last = new Date(y, m, dim(y, m)); last.setDate(last.getDate() - ((last.getDay() - wd + 7) % 7)); return ymd(last); }
  const first = new Date(y, m, 1); first.setDate(1 + ((wd - first.getDay() + 7) % 7) + (nth - 1) * 7); return ymd(first);
}
const onMonthDay = (y, m, md) => ymd(new Date(y, m, Math.min(md, dim(y, m))));
// the first date on or after s that fits the repeat's day
function alignRecur(s, r) {
  if (!r) return s;
  if (r.unit === 'week' && r.wds?.length) { for (let k = 0; k < 7; k++) { const d = addDays(s, k); if (r.wds.includes(parseD(d).getDay())) return d; } }   // v1.51: several weekdays
  if (r.unit === 'week' && r.wd !== undefined) return addDays(s, (r.wd - parseD(s).getDay() + 7) % 7);
  if (r.unit === 'month' && (r.md || r.nth)) {
    const d = parseD(s); let y = d.getFullYear(), m = d.getMonth();
    for (let i = 0; i < 3; i++) { const c = r.md ? onMonthDay(y, m, r.md) : nthWeekday(y, m, r.nth, r.wd); if (c >= s) return c; m++; if (m > 11) { m = 0; y++; } }
  }
  return s;
}
function addRecur(s, r) {
  if (r.unit === 'month') {
    if (r.md || r.nth) { const d = parseD(s), t = new Date(d.getFullYear(), d.getMonth() + r.n, 1); return r.md ? onMonthDay(t.getFullYear(), t.getMonth(), r.md) : nthWeekday(t.getFullYear(), t.getMonth(), r.nth, r.wd); }
    return addMonths(s, r.n);
  }
  if (r.unit === 'week' && r.wds?.length) return alignRecur(addDays(s, 1), r);   // v1.51: the next of its weekdays
  const nx = addDays(s, r.unit === 'week' ? r.n * 7 : r.n);
  return r.unit === 'week' && r.wd !== undefined ? alignRecur(nx, r) : nx;
}
// form code: "3w", "1m", "12m", plus "@w6" (weekday), "@d5" (day of month) or "@n1w6" / "@n-1w6" (nth weekday)
function recurFromCode(c) {
  if (!c) return null;
  const [base, day] = c.split('@'), n = parseInt(base), u = base.slice(-1);
  const r = { n, unit: u === 'm' ? 'month' : u === 'w' ? 'week' : 'day' };
  let m;
  if (day && (m = /^w(\d)$/.exec(day))) r.wd = +m[1];
  else if (day && (m = /^k(\d+)$/.exec(day))) r.wds = [...m[1]].map(Number);   // v1.51: several weekdays, e.g. @k24
  else if (day && (m = /^d(\d+)$/.exec(day))) r.md = +m[1];
  else if (day && (m = /^n(-?\d)w(\d)$/.exec(day))) { r.nth = +m[1]; r.wd = +m[2]; }
  return r;
}
const recurToCode = r => !r ? '' : `${r.n}${r.unit[0]}` + (r.unit === 'week' && r.wds?.length ? `@k${r.wds.join('')}` : r.unit === 'week' && r.wd !== undefined ? `@w${r.wd}` : r.unit === 'month' && r.md ? `@d${r.md}` : r.unit === 'month' && r.nth ? `@n${r.nth}w${r.wd}` : '');
function recurLabel(r) {
  const { n, unit } = r;
  let base = unit === 'month' && n % 12 === 0 ? (n === 12 ? 'every year' : `every ${n / 12} years`)
    : n === 1 ? `every ${unit}` : `every ${n} ${unit}s`;
  if (unit === 'day' && n === 1) base = 'every day';
  if (unit === 'week' && r.wds?.length) { const w = r.wds; base = w.join('') === '12345' ? 'every weekday' : w.join('') === '06' ? 'every weekend' : `every ${w.map(d => WD_NAMES[d]).join(w.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1')}`; }   // v1.51
  else if (unit === 'week' && r.wd !== undefined) base += ` on ${WD_NAMES[r.wd]}`;
  else if (unit === 'month' && r.md) base += ` on the ${ordinal(r.md)}`;
  else if (unit === 'month' && r.nth) base += ` on the ${NTH_NAMES[r.nth]} ${WD_NAMES[r.wd]}`;
  return base;
}
const fmtDate = s => parseD(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const fmtTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'am' : 'pm'}`; };
function fmtDue(d, t) {
  const n = diffDays(today(), d);
  const day = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 && n < 7 ? parseD(d).toLocaleDateString(undefined, { weekday: 'short' }) : fmtDate(d);
  return t ? `${day} ${fmtTime(t)}` : day;
}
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
// ── v1.25: repeating tasks rest after check-off until their next cycle ───────
// showDate: when a repeating task should reappear before its due date.
//   "Notify me" set → that many days early; Finance → start of the due week (weekly / every 2 weeks)
//   or the 1st of the due month (monthly or longer); everything else → on the due date.
const hasNotify = it => it.notify !== null && it.notify !== undefined && it.notify !== '';
function showDate(it) {
  if (!it.due) return null;
  if (hasNotify(it)) return addDays(it.due, -Number(it.notify));
  if (it.cat === 'finance' && it.recur) {
    const { n, unit } = it.recur;
    if (unit === 'month') return it.due.slice(0, 8) + '01';
    if (unit === 'week' || (unit === 'day' && n >= 7)) return addDays(it.due, -((parseD(it.due).getDay() + 6) % 7));
  }
  return it.due;
}
const isRepeating = it => !!it.recur && it.cat !== 'daily';
const hiddenNow = it => isRepeating(it) && !it.deleted && !!it.hideUntil && today() < it.hideUntil;
const restingUntil = it => { const d = showDate(it); return d && d > today() ? d : null; };
// "Coming up": a task with Notify me, between its notify date and the day before it's due
const isComingUp = it => hasNotify(it) && it.due && isOpen(it) && !hiddenNow(it) && it.cat !== 'daily'
  && today() >= addDays(it.due, -Number(it.notify)) && today() < it.due;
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
    // v1.28.3: remember the cycle so a same-day untick (Scheduled → Current cycle) can put it back
    n.prevCycle = { day: today(), due: n.due ?? null, hideUntil: n.hideUntil ?? null, lastDone: n.lastDone ?? null, missed: n.missed || null, by: n.historyBy?.[today()] ?? null };
    if ((n.hh || n.sl) && user) n.historyBy = { ...(n.historyBy || {}), [today()]: user.id };
    if (n.due && n.due < today()) { // keep the late days so the penalty stays on record after the due date moves on
      const late = []; for (let d = addDays(n.due, 1); d < today() && late.length < 90; d = addDays(d, 1)) late.push(d);
      n.missed = [...(n.missed || []), ...late].slice(-180);
    }
    const fixedDay = n.recur.wd !== undefined || n.recur.md || n.recur.nth || n.recur.wds?.length;   // v1.30.8: set repeat day → keep the cadence from the due date (v1.51: several weekdays too)
    const anchor = (n.cat === 'finance' || fixedDay) && n.due ? n.due : today();
    let nx = addRecur(anchor, n.recur);
    while (nx <= today()) nx = addRecur(nx, n.recur);
    n.due = nx; n.lastDone = today();
    n.history = [...(n.history || []), today()].slice(-60);
    n.hideUntil = restingUntil(n);   // v1.25.5: rest until the next cycle
  } else {
    n.done = true; n.doneAt = new Date().toISOString();
    if ((n.hh || n.sl) && user) n.doneBy = user.id;
  }
  const ptsBefore = dayPoints(today());
  upsertItem(n);
  const ptsAfter = dayPoints(today()), gained = ptsAfter - ptsBefore, goal = dailyGoal();
  const reached = ptsBefore < goal && ptsAfter >= goal;
  // v1.34.3: no points in the pop-up (points live on Activity)
  const nextTxt = n.recur && n.cat !== 'daily' ? `Next: ${fmtDate(n.due)}` : '';
  const fin = (() => { try { return listsOfItem(id).map(listById).find(l => l && isListDone(l)); } catch { return null; } })();   // v1.41
  const cel = fin ? { icon: '🎉', title: `Completed ${fin.name}`, sub: 'Moved to Archived' }
    : reached ? { icon: '🎉', title: 'Productive day!', sub: 'You reached your daily goal' }
    : { icon: '✓', title: n.title, sub: nextTxt };
  toast('', () => upsertItem(before), { center: true, ...cel });
}

// ── Scoring ──────────────────────────────────────────────────────────────────
// Net daily score = points earned for completions − penalties for missed deadlines.
// Everything is derived from data stored on each task, so it syncs across devices.
const PRIORITY_BONUS = { high: 15, medium: 10, low: 5 };
const LATE_PENALTY = 5; // per overdue task, per day it stays incomplete
const taskPoints = it => it.cat === 'shopping' ? 3 : 10 + (PRIORITY_BONUS[it.priority] || 0);
const dailyGoal = () => prefs().goal || 50;
function completionsByDay() {
  const map = {};
  const add = (d, it) => (map[d] ||= []).push({ id: it.id, title: it.title, cat: it.cat, pts: taskPoints(it) });
  for (const it of items) {
    if (!CATS[it.cat]) continue;
    const me = user?.id;
    const sh = it.hh || it.sl;   // shared: points go to whoever checked it off
    if (it.cat === 'daily' || it.recur) (it.history || []).forEach(d => { if (!sh || !it.historyBy?.[d] || it.historyBy[d] === me) add(d, it); });
    else if (it.done && it.doneAt && !it.cleared && (!sh || !it.doneBy || it.doneBy === me)) add(ymd(new Date(it.doneAt)), it);   // v1.45: cleared from a list = no points
    if (!it.recur && it.cat !== 'daily') for (const e of it.doneLog || []) if (e.at && (!sh || !e.by || e.by === me)) add(ymd(new Date(e.at)), it);   // v1.45: earlier check-offs kept by Reset
  }
  for (const b of prefs().listBonusLog || []) if (b.date && b.pts) (map[b.date] ||= []).push({ id: b.id, title: b.title, cat: CATS[b.cat] ? b.cat : 'general', pts: b.pts, bonus: true, listDone: true });   // v1.45
  // v1.41: a finished list pays a bonus of LIST_BONUS points, split by how many of its items each person checked off.
  // It lives only while the list is finished (uncheck an item → it's gone; finish again → it's back, dated that day).
  try { for (const l of shoppingLists()) { const c = listCompletion(l), pts = listBonusMine(c);
    if (pts) (map[c.date] ||= []).push({ id: 'listdone-' + l.id, title: `🎉 Completed ${l.name}`, cat: listHome(l) || listKind(l), pts, bonus: true, listDone: true }); } } catch {}
  return map;
}
function penaltiesByDay() {
  return {};   // v1.34.3: late penalties are off (missed dates are still saved on tasks; the old code is kept below)
  const map = {}, t = today(), floor = addDays(t, -120);
  const add = (d, it) => { if (d >= floor) (map[d] ||= []).push({ id: it.id, title: it.title, cat: it.cat, pts: -LATE_PENALTY }); };
  const range = (from, to, it) => { for (let d = from > floor ? from : floor; d <= to; d = addDays(d, 1)) add(d, it); };
  for (const it of items) {
    if (!CATS[it.cat] || it.cat === 'daily') continue;
    if ((it.hh || it.sl) && it.assignee && it.assignee !== user?.id) continue;   // shared task: only the assignee loses points
    (it.missed || []).forEach(d => add(d, it));                       // recurring tasks finished late
    if (it.deleted && !it.done) continue;
    if (isOpen(it) && it.due && it.due < t) range(addDays(it.due, 1), t, it);   // still overdue: today counts
    else if (!it.recur && it.done && it.doneAt && it.due) {             // one-off finished late
      const doneDay = ymd(new Date(it.doneAt));
      if (doneDay > it.due) range(addDays(it.due, 1), addDays(doneDay, -1), it);
    }
  }
  return map;
}
function rating(net, goal) {
  if (net < 0) return { k: 'low', label: 'Light day' };
  if (net === 0) return { k: 'none', label: 'No activity' };
  if (net >= goal * 1.5) return { k: 'great', label: 'Great day' };
  if (net >= goal) return { k: 'goal', label: 'Productive' };
  if (net >= goal / 2) return { k: 'half', label: 'Getting there' };
  return { k: 'low', label: 'Light day' };
}
// v1.27.6: closing a ring for the day (its weekly goal ÷ 7) earns a bonus. Bonuses count toward the
// daily score only, never toward the rings themselves.
const DAY_RING_BONUS = 5;
function ringBonusByDay() {
  const pbd = catPointsByDay(), out = {};
  for (const d in pbd) for (const r of ringDefs()) {
    const pts = r.cats.reduce((a, c) => a + (pbd[d][c] || 0), 0);
    if (r.cats.length && pts >= Math.max(1, Math.round(r.goal / 7))) (out[d] ||= []).push({ id: 'ring-' + r.id, title: `Closed the ${r.name} ring`, cat: r.cats[0], pts: DAY_RING_BONUS, bonus: true });
  }
  return out;
}
function scoreStats() {
  const earned = completionsByDay(), lost = penaltiesByDay(), goal = dailyGoal(), t = today();
  for (const [d, l] of Object.entries(ringBonusByDay())) earned[d] = [...(earned[d] || []), ...l];
  const sum = l => (l || []).reduce((s, c) => s + c.pts, 0);
  const net = d => sum(earned[d]) + sum(lost[d]);
  let streak = 0, d = net(t) >= goal ? t : addDays(t, -1);
  while (net(d) >= goal) { streak++; d = addDays(d, -1); }
  const days = [...new Set([...Object.keys(earned), ...Object.keys(lost)])];
  const best = days.reduce((m, k) => Math.max(m, net(k)), 0);
  const productive = days.filter(k => net(k) >= goal).length;
  const week = [...Array(7)].map((_, i) => net(addDays(t, i - 6)));
  return { earned, lost, goal, net, today: net(t), todayEarned: sum(earned[t]), todayLost: -sum(lost[t]),
    todayCount: (earned[t] || []).length, streak, best, productive, weekAvg: Math.round(week.reduce((s, x) => s + x, 0) / 7),
    weekProductive: week.filter(x => x >= goal).length, rating: rating(net(t), goal) };
}
const dayPoints = d => scoreStats().net(d);
// v1.28.3: a repeating task checked off today can be unticked: back to its previous due date, points removed
const doneTodayRep = it => isRepeating(it) && !it.deleted && it.prevCycle?.day === today() && it.lastDone === today();
function uncomplete(id) {
  const it = byId(id); if (!it) return; const n = { ...it };
  if (doneTodayRep(it)) {
    const pc = it.prevCycle, h = [...(n.history || [])], k = h.lastIndexOf(today());
    if (k >= 0) h.splice(k, 1);
    n.history = h; n.due = pc.due; n.lastDone = pc.lastDone; n.missed = pc.missed || undefined;
    if (pc.hideUntil) n.hideUntil = pc.hideUntil; else delete n.hideUntil;
    if (n.historyBy) { n.historyBy = { ...n.historyBy }; if (pc.by) n.historyBy[today()] = pc.by; else delete n.historyBy[today()]; }
    delete n.prevCycle; upsertItem(n); return;
  }
  if (n.cat === 'daily') n.history = (n.history || []).filter(d => d !== today());
  else { n.done = false; n.doneAt = null; delete n.cleared; }
  upsertItem(n);
}
function removeItem(id) {
  const it = byId(id); if (!it) return; const before = { ...it };
  if (isRepeating(it)) { openRepeatDelete(it); return; }   // v1.25.7
  upsertItem({ ...it, deleted: true });
  toast(`Deleted “${it.title}”`, () => upsertItem({ ...before, deleted: false }));
}
// v1.25.7: a repeating task asks whether to skip this occurrence or delete the whole series
function openRepeatDelete(it) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-rd="cancel"></div>
  <div class="action-sheet" role="dialog" aria-label="Delete repeating task">
    <div class="as-group"><div class="as-h"><b>Delete “${esc(it.title)}”?</b>It repeats ${esc(recurLabel(it.recur))}.</div>
      <button class="as-btn" data-rd="skip">Skip this one</button>
      <button class="as-btn" data-rd="all">Delete all future</button></div>
    <button class="as-cancel" data-rd="cancel">Cancel</button>
  </div>`;
  s.classList.remove('hidden');
  s.querySelectorAll('[data-rd]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const what = b.dataset.rd; closeSheet();
    const before = JSON.parse(JSON.stringify(it));
    if (what === 'skip') {
      const n = { ...it }; let nx = addRecur(n.due || today(), n.recur);
      while (nx <= today()) nx = addRecur(nx, n.recur);
      n.due = nx; n.hideUntil = restingUntil(n);
      upsertItem(n); toast(`Skipped · Next: ${fmtDate(n.due)}`, () => upsertItem(before));
    } else if (what === 'all') {
      upsertItem({ ...it, deleted: true });
      toast(`Deleted “${it.title}”`, () => upsertItem({ ...before, deleted: false }));
    } else render();   // put a swiped row back
  });
}

// ── UI helpers ──────────────────────────────────────────────────────────────
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer, toastHideTimer;
function toast(msg, undo, opts = {}) {
  const t = $('#toast');
  clearTimeout(toastTimer); clearTimeout(toastHideTimer);
  t.className = 'toast' + (opts.center ? ' center' : '');
  const body = opts.center && opts.title
    ? `<div class="cel-title">${esc(opts.title)}</div><div class="cel-icon ${opts.icon === '✓' ? 'ok' : ''}">${esc(opts.icon || '✓')}</div>${opts.sub ? `<div class="cel-sub">${esc(opts.sub)}</div>` : ''}`
    : `<span>${esc(msg)}</span>`;
  t.innerHTML = body + (undo ? '<button>Undo</button>' : '');
  t.classList.remove('hidden');
  void t.offsetWidth;                 // reflow so the fade-in transition runs
  t.classList.add('show');
  if (undo) t.querySelector('button').onclick = e => { e.stopPropagation(); undo(); hideToast(); };
  t.classList.toggle('tappable', !!opts.tapTo);
  t.onclick = e => { if (e.target.closest('button')) return; if (opts.tapTo) opts.tapTo(); hideToast(); };   // tap: run action (if any), then dismiss
  toastTimer = setTimeout(hideToast, opts.center ? 2400 : 4000);
}
function hideToast() {
  const t = $('#toast'); clearTimeout(toastTimer);
  t.classList.remove('show');         // fade out, then hide once the transition ends
  toastHideTimer = setTimeout(() => t.classList.add('hidden'), 260);
}
// v1.34.3: an overdue task says when it's from, not how late it is
const fromLabel = du => du === -1 ? 'From yesterday' : du >= -6 ? `From ${parseD(addDays(today(), du)).toLocaleDateString(undefined, { weekday: 'short' })}` : `From ${fmtDate(addDays(today(), du))}`;
function dueChip(du, time) {
  if (du === null) return '';
  const t = time ? ' ' + fmtTime(time) : '';
  if (du < 0) return `<span class="chip from">${fromLabel(du)}</span>`;   // v1.34.3: calmer than "Overdue 2d"
  if (du === 0) {
    const late = time && new Date().toTimeString().slice(0, 5) > time;
    return `<span class="chip ${late ? 'bad' : 'warn'}">Today${t}</span>`;
  }
  if (du === 1) return `<span class="chip warn">Tomorrow${t}</span>`;
  if (du <= 6) return `<span class="chip">${parseD(addDays(today(), du)).toLocaleDateString(undefined, { weekday: 'short' })}${t}</span>`;
  return `<span class="chip">${fmtDate(addDays(today(), du))}${t}</span>`;
}
const TRASH_IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
const PEN_IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
// v1.36.3: the pill grows out of the right edge as the row slides (sized in pillTo); notifications use a grey "Clear" pill
const swipeBg = (label, kind = '') => `<div class="swipe-bg"><button class="swipe-pill ${kind}" data-swipe-go aria-label="${label}">${kind === 'clear' ? '<span class="pl">Clear</span>' : TRASH_IC}</button></div>`;
// v1.39: priority shown as a small pennant in the priority color (replaces the "High" / "Medium" / "Low" chips)
const FLAG_IC = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5.5 3v18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5.5 3.2 20 8.6 5.5 14z" fill="currentColor"/></svg>';
const pflag = p => `<span class="pflag pf-${p}" role="img" aria-label="${PRIORITIES.find(x => x[0] === p)?.[1] || p} priority" title="${PRIORITIES.find(x => x[0] === p)?.[1] || p} priority">${FLAG_IC}</span>`;
function row(it, { showCat = false, inList = null, lists = false, reorder = false, dueIn = false, rec = null, readonly = false, doneRep = false, unpin = false } = {}) {
  const open = doneRep ? false : isOpen(it), du = daysUntil(it), m = [];
  if (lists) { const n = shoppingLists().filter(l => !l.dflt && (l.itemIds || []).includes(it.id)).length; if (n) m.push(`<span class="chip in-list">📋 ${n}</span>`); }
  if (it.hh || it.sl) {
    if (it.assignee) { const nm = assigneeNeedsName(it); m.push(`<span class="chip assignee ${it.assignee === user?.id ? 'me' : ''} ${nm ? '' : 'avatar-only'}">${assigneeAvatar(it.assignee)}${nm ? ' ' + esc(memberNameAny(it.assignee)) : ''}</span>`); }
    if (it.createdBy && it.createdBy !== user?.id) m.push(`<span class="by">by ${esc(memberNameAny(it.createdBy))}</span>`);
  }
  if (showCat && CATS[it.cat]) m.push(`<span>${CATS[it.cat].icon} ${CATS[it.cat].label}</span>`);
  if (it.cat === 'daily') { const s = streak(it); if (s) m.push(`<span>🔥 ${s} day${s > 1 ? 's' : ''}</span>`); }
  else if (dueIn && du > 0) m.push(`<span class="chip warn">${du === 1 ? 'Due tomorrow' : du <= 7 ? `Due in ${du} days` : `Due ${fmtDate(it.due)}`}</span>`);
  else if ((open || it.recur) && !(isOptional(it) && du !== null && du < 0)) m.push(dueChip(du, it.dueTime));   // v1.53: an optional task is never "From …"
  if (isOptional(it) && open) m.unshift('<span class="chip opt-chip">Optional</span>');
  if (it.recur && it.cat !== 'daily') m.push(`<span>↻ ${esc(recurLabel(it.recur))}</span>`);
  if (it.cat !== 'shopping' && !showCat && it.ctx?.length) m.push(`<span>${it.ctx.map(c => CTX[c]?.icon || '').join('')}</span>`);
  if (it.priority) m.unshift(`<span class="vh">${it.priority[0].toUpperCase() + it.priority.slice(1)} priority</span>`);   // v1.44: the edge stripe shows priority; this is for screen readers
  if (it.refund) m.unshift(`<span class="chip refund-chip">↩︎ Refund</span>`);
  if (isOpen(it) && taskTacks().includes(it.id) && CATS[ui.tab]) m.unshift(`<span class="row-tack" aria-label="Pinned">${TACK_IC(true)}</span>`);   // v1.47
  if (it.done && it.cleared) m.push('<span class="chip">Cleared · no points</span>');   // v1.45
  if (doneRep) { m.length = 0; m.push(`<span class="rchip r-ok">Done today</span>`, `<span>Next: ${fmtDate(it.due)}</span>`); if (showCat && CATS[it.cat]) m.push(`<span>${CATS[it.cat].icon}</span>`); }
  // v1.27.2: Recommended rows show their reason chips and a "Not now" link instead
  const meta = rec ? rec.map(([k, l]) => k === 'hp' ? '<span class="vh">High priority</span>' : `<span class="rchip r-${k}">${esc(l)}</span>`).join('') + (CATS[it.cat] ? `<span class="rcat">${CATS[it.cat].ic}</span>` : '') : m.filter(Boolean).join('');
  const tail = readonly ? '' : rec ? `<button class="notnow" data-act="notnow">Not now</button>` : reorder
    ? `<span class="drag-handle" aria-label="Drag to reorder" role="button"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>`
    : inList ? `<button class="rm-list" data-act="removefromlist" data-list="${inList}" aria-label="Remove from list">✕</button>`
    : '';   // v1.54: no ☆ on rows — Add to Favorites is in the press-and-hold menu
  return `<div class="swipe ${reorder ? 'reorder-item' : ''} ${readonly ? 'ro' : ''}" data-id="${it.id}" ${unpin ? 'data-swipe="unpin" data-kind="task"' : ''}>${readonly ? '' : swipeBg(unpin ? 'Remove from Favorites' : 'Delete')}<div class="item ${it.priority ? 'p-' + it.priority : ''} ${it.refund ? 'refund' : ''} ${open ? '' : 'checked'} ${open && du !== null && du < 0 ? 'overdue' : ''}" data-id="${it.id}">
    ${readonly ? '<span class="ro-dot"></span>' : `<button class="check" data-act="toggle" aria-label="${open ? 'Complete' : 'Undo'}">${open ? '' : '✓'}</button>`}
    <div class="body" ${readonly ? '' : 'data-act="edit"'}>
      <div class="t">${esc(it.title)}</div>
      ${meta ? `<div class="m">${meta}</div>` : ''}
      ${it.notes ? `<div class="n">${esc(it.notes)}</div>` : ''}
    </div>${tail}</div></div>`;
}
const cmp = (a, b) => {
  const da = (a.due || '9999') + (a.dueTime || '99'), db = (b.due || '9999') + (b.dueTime || '99');
  if (da !== db) return da < db ? -1 : 1;
  const p = x => ({ high: 0, medium: 1, low: 2 })[x.priority] ?? 3;
  if (p(a) !== p(b)) return p(a) - p(b);
  return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1;
};
const storesInUse = () => {   // v1.41: the default shopping lists
  return [...DEFAULT_STORES];
};

// ── App state ───────────────────────────────────────────────────────────────
if (meta.where === 'remote') meta.where = 'desk';   // v1.27.3: Remote became "At my desk"
const ui = { tab: meta.tab || 'now', where: CONTEXTS.some(c => c.id === meta.where) ? meta.where : 'all', showDone: {}, drawer: false, openList: null, listsExpanded: false };
const SCHED_ICON = `<svg class="svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>`;
const TABS = () => [['now', HOME_ICON, 'Today'], ['pinned', '★', 'Favorites'], ['score', ACTIVITY_ICON, 'Activity'], ['scheduled', SCHED_ICON, 'Scheduled'], ...Object.entries(CATS).map(([k, c]) => [k, c.ic, c.label])];
const scheduledItems = () => items.filter(i => isRepeating(i) && !i.deleted && CATS[i.cat] && !(i.hh && hh && i.hh !== hh.id)).sort(cmp);
const badgeCount = k => k === 'scheduled' ? scheduledItems().length : !CATS[k] ? 0 : items.filter(i => i.cat === k && isOpen(i) && !hiddenNow(i) && (k === 'daily' || k === 'shopping' || !i.due || daysUntil(i) <= 0)).length;

function render() {
  applyCatPrefs();
  try { recordAllClear(); } catch {}
  try { recordMilestones(); } catch {}
  if (ui.tab !== 'notifications') ui.nfFilter = null;   // the filter isn't remembered: the page opens on All
  trackHistory();
  if (!['now', 'pinned', 'score', 'scheduled', 'settings', 'whatsnew', 'categories', 'notifications', 'search'].includes(ui.tab) && !CATS[ui.tab]) { ui.tab = 'now'; ui.openList = null; }
  // Side drawer (mobile: slides in from ☰; desktop: always-visible sidebar)
  $('#drawerNav').innerHTML = `<button data-tab="search" class="nav-search ${ui.tab === 'search' ? 'on' : ''}"><span class="ic">${SEARCH_IC}</span><span>Search</span></button>` + TABS().map(([k, ic, l]) => {
    const n = badgeCount(k);
    return `<button data-tab="${k}" class="${ui.tab === k ? 'on' : ''}"><span class="ic">${ic}</span><span>${l}</span>${n ? `<i class="badge ${k === 'scheduled' ? 'count' : ''}">${n}</i>` : ''}</button>`
      + (k === 'scheduled' ? '<hr class="nav-div">' : '');   // v1.24.6: separate categories from Home / Pinned / Activity
  }).join('') + `<hr class="nav-div"><button data-tab="settings" class="${ui.tab === 'settings' ? 'on' : ''}"><span class="ic">⚙︎</span><span>Settings</span></button>`;
  document.body.classList.toggle('drawer-open', ui.drawer);
  document.body.classList.toggle('on-settings', ui.tab === 'settings' || ui.tab === 'categories');
  document.body.classList.toggle('settings-main', ui.tab === 'settings');   // v1.29.1: no avatar on the main Settings page
  document.body.classList.toggle('on-home', ui.tab === 'now');
  // Bottom bar: Now (home) + add button
  $('#tabs').innerHTML = `<button data-tab="now" class="${ui.tab === 'now' ? 'on' : ''}"><span class="ic">${HOME_ICON}</span><span>Today</span></button>
    <button data-tab="pinned" class="${ui.tab === 'pinned' ? 'on' : ''}"><span class="ic">★</span><span>Favorites</span></button>
    <button data-tab="score" class="${ui.tab === 'score' ? 'on' : ''}"><span class="ic">${ACTIVITY_ICON}</span><span>Activity</span></button>`;
  // List pin toggle in the app bar
  $('#catMore').classList.toggle('hidden', !CATS[ui.tab]);   // v1.44: ⋯ category menu (Archived lists, Category settings)
  renderAvatar();
  if (ui.tab === 'notifications') markNotifsSeen();   // opening the page clears the bell dot
  $('#searchBtn')?.classList.toggle('on', ui.tab === 'search');
  { const bb = $('#bellBtn'); if (bb) { bb.classList.toggle('on', ui.tab === 'notifications'); bb.querySelector('.bell-dot').classList.toggle('hidden', !hasUnread()); } }
  try { const n = attention().all.length; n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); } catch {}
  const v = $('#view');
  const banner = setupBanner();
  if (ui.tab === 'now') { $('#title').textContent = greeting(); v.innerHTML = inviteBanner() + banner + viewNow(); }
  else if (ui.tab === 'settings') { $('#title').textContent = 'Settings'; v.innerHTML = viewSettings(); }
  else if (ui.tab === 'categories') { $('#title').textContent = 'Categories'; v.innerHTML = viewCategories(); }
  else if (ui.tab === 'score') { $('#title').textContent = 'Activity'; v.innerHTML = banner + viewScore(); }
  else if (ui.tab === 'pinned') { $('#title').textContent = 'Favorites'; v.innerHTML = banner + viewPinned(); }
  else if (ui.tab === 'scheduled') { $('#title').textContent = 'Scheduled'; v.innerHTML = viewScheduled(); }
  else if (ui.tab === 'whatsnew') { $('#title').textContent = "What's new"; v.innerHTML = viewWhatsNew(); }
  else if (ui.tab === 'notifications') { $('#title').textContent = 'Notifications'; v.innerHTML = viewNotifications(); }
  else if (ui.tab === 'search') { $('#title').textContent = 'Search'; v.innerHTML = viewSearch(); wireSearch(); }
  else { $('#title').textContent = CATS[ui.tab].label; v.innerHTML = inviteBanner() + banner + viewCat(ui.tab); }
  document.body.classList.toggle('in-list', !!v.querySelector('.lv-bar'));
  document.body.classList.toggle('no-fab', ui.tab === 'shared' && !v.querySelector('.lv-bar'));   // v1.49: no loose tasks in Shared
  { const back = v.firstElementChild?.matches?.('.link.back') ? v.firstElementChild : null, mb = $('#menuBtn');   // v1.50: sub-pages get a round ‹ in place of ☰
    document.body.classList.toggle('sub-page', !!back);
    mb.dataset.orig ||= mb.innerHTML;
    mb.innerHTML = back ? BACK_IC : mb.dataset.orig; mb.classList.toggle('ph-round', !!back);
    mb.setAttribute('aria-label', back ? back.textContent.replace('‹', '').trim() ? `Back to ${back.textContent.replace('‹', '').trim()}` : 'Back' : 'Open categories'); }
  if (ui.tab !== 'pinned') ui.reorderMode = false;
  if (ui.tab !== 'categories') ui.catReorder = false;
  v.classList.toggle('fav-edit', ui.tab === 'pinned' && !!ui.reorderMode);   // v1.47   // v1.46: list pages swap the title bar for the floating bar
  // Page-transition slide: forward (into a page) slides left, back slides right.
  if (ui.nav) { v.classList.remove('view-fwd', 'view-back'); void v.offsetWidth; v.classList.add(ui.nav === 'back' ? 'view-back' : 'view-fwd'); ui.nav = null; }
}

// ── Pinned ──────────────────────────────────────────────────────────────────
const prefs = () => byId(PREFS_ID) || { id: PREFS_ID, v: ITEM_SCHEMA, cat: '_prefs', pinnedLists: [] };
const pinnedLists = () => (prefs().pinnedLists || []).filter(k => CATS[k]);
function togglePinList(cat) {
  const p = { ...prefs() }, s = new Set(p.pinnedLists || []);
  s.has(cat) ? s.delete(cat) : s.add(cat); p.pinnedLists = [...s]; upsertItem(p);
  toast(s.has(cat) ? `★ Added ${CATS[cat].label} to Favorites` : `Removed ${CATS[cat].label} from Favorites`);   // v1.40: the star = Favorites
}
// v1.31.3: pinned lists (ids, in pinned order); lists that are gone are skipped
const pinnedListIds = () => (prefs().pinnedListIds || []).filter(id => listById(id));
function togglePinListId(id) {
  const l = listById(id); if (!l) return;
  const p = { ...prefs() }, cur = p.pinnedListIds || [], on = cur.includes(id);
  p.pinnedListIds = on ? cur.filter(x => x !== id) : [...cur, id]; upsertItem(p);
  toast(on ? `Removed ${l.name} from Favorites` : `★ Added ${l.name} to Favorites`);
}
// v1.47: no pencil — press and hold any favorite to start editing; then drag categories, lists and tasks
// in place (cards stay cards). While editing, each item has a − to remove it, and Done ends it.
function viewPinned() {
  const lists = pinnedLists(), plists = pinnedListIds().map(listById);
  const tasks = items.filter(i => i.pinned && !i.deleted && CATS[i.cat] && !hiddenNow(i));
  const open = tasks.filter(isOpen).sort(cmp), closed = tasks.filter(i => !isOpen(i));
  if (!lists.length && !plists.length && !tasks.length) ui.reorderMode = false;
  const ed = !!ui.reorderMode, x = (kind, id) => ed ? `<button type="button" class="fav-x" data-act="favremove" data-kind="${kind}" data-id="${id}" aria-label="Remove from Favorites">−</button>` : '';
  const done = ed ? `<button class="link strong" data-act="reordermode">Done</button>` : '';
  let h = ed ? '<p class="fav-hint">Drag to reorder</p>' : '', placed = false;
  const head = t => { const y = `<div class="sec-h"><span>${t}</span>${placed ? '' : done}</div>`; placed = true; return y; };
  if (lists.length) {
    h += head('Categories') + `<div class="pin-grid fav-sort" data-reorder="lists">${lists.map(k => {
      const n = items.filter(i => i.cat === k && isOpen(i)).length;
      return `<div class="swipe swipe-card" data-id="${k}" data-swipe="unpin" data-kind="cat">${x('cat', k)}${swipeBg('Remove from Favorites')}<button class="pin-card sw-item" data-tab="${k}"><span class="ic">${CATS[k].ic}</span><b>${CATS[k].label}</b><span>${n} open</span></button></div>`;
    }).join('')}</div>`;
  }
  if (plists.length) h += head('Lists') + `<div class="list-cards fav-sort" data-reorder="plists">${plists.map(l => `<div class="swipe swipe-card" data-id="${l.id}" data-swipe="unpin" data-kind="list">${x('list', l.id)}${swipeBg('Remove from Favorites')}${listCard(l, { pinned: true })}</div>`).join('')}</div>`;
  if (open.length || closed.length) {
    h += head('Tasks');
    if (open.length) h += `<div class="list fav-sort" data-reorder="tasks">${pinnedOrdered(open).map(i => row(i, { showCat: true, unpin: true }).replace(/^(<div[^>]*>)/, '$1' + x('task', i.id))).join('')}</div>`;
    if (closed.length) h += `<div class="list">${closed.map(i => row(i, { showCat: true, unpin: true })).join('')}</div>`;
  }
  if (!h) h = `<p class="empty">No favorites yet.<br><span class="small">Tap ☆ on any task, list, or next to a category's name to add it here.</span></p>`;
  return h;
}
function pinnedListReorderRow(l) {
  const { done, total } = listProgress(l), home = listHome(l) || 'general';
  return `<div class="swipe reorder-item" data-id="${l.id}" data-swipe="unpin" data-kind="list">${swipeBg('Remove from Favorites')}<div class="item list-row">
    <span class="list-ic">${CATS[home]?.ic || '📋'}</span>
    <div class="body"><div class="t">${esc(l.name)}</div><div class="m"><span>${done}/${total}</span></div></div>
    <span class="drag-handle" aria-label="Drag to reorder" role="button"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span></div></div>`;
}
// A pinned list rendered as a draggable row (reorder mode)
function listReorderRow(k) {
  const n = items.filter(i => i.cat === k && isOpen(i)).length;
  return `<div class="swipe reorder-item" data-id="${k}" data-swipe="unpin" data-kind="cat">${swipeBg('Remove from Favorites')}<div class="item list-row">
    <span class="list-ic">${CATS[k].ic}</span>
    <div class="body"><div class="t">${CATS[k].label}</div><div class="m"><span>${n} open</span></div></div>
    <span class="drag-handle" aria-label="Drag to reorder" role="button"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span></div></div>`;
}
function pinnedOrdered(open) {
  const order = prefs().pinnedOrder || [];
  const rank = id => { const i = order.indexOf(id); return i < 0 ? 1e9 : i; };
  return [...open].sort((a, b) => rank(a.id) - rank(b.id) || cmp(a, b));
}

// ── Scheduled (v1.25.6, v1.28.3): Current cycle (checkable) and Upcoming (resting; Skip / ↺) ─────────
const startsOn = it => it.hideUntil || showDate(it) || it.due;
const isSkipping = it => !!it.skipped && !!it.skipped.hideUntil && today() < it.skipped.hideUntil;
function upcomingRow(it) {
  const sk = isSkipping(it), st = sk ? it.skipped.hideUntil : startsOn(it);
  const chips = sk ? `<span class="rchip r-sk">Skipping ${fmtDate(st)}</span><span>back ${fmtDate(startsOn(it))}</span>`
    : `<span class="rchip">Starts ${fmtDate(st)}</span><span>↻ ${esc(recurLabel(it.recur))}</span>${CATS[it.cat] ? `<span>${CATS[it.cat].icon}</span>` : ''}`;
  const tail = sk ? `<button class="unskip" data-act="unskip" aria-label="Bring this cycle back">↺</button>` : `<button class="notnow" data-act="skipnext">Skip</button>`;
  return `<div class="swipe ro ${sk ? 'skipping' : ''}" data-id="${it.id}"><div class="item" data-id="${it.id}">
    <button class="lock" data-act="locked" aria-label="Not open yet">🔒</button>
    <div class="body" data-act="edit"><div class="t">${esc(it.title)}</div><div class="m">${chips}</div></div>${tail}</div></div>`;
}
// v1.45: Search — tasks (open and completed) and lists, across every shown category. Matches every word
// against the title, notes, list / store name. Typing only redraws the results (the keyboard stays up).
const SEARCH_IC = '<svg class="svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>';
function viewSearch() {
  return `<div class="search-box"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg><input id="searchQ" type="search" placeholder="Search tasks and lists" value="${esc(ui.searchQ || '')}" autocomplete="off" enterkeyhint="search"></div><div id="searchRes">${searchResults(ui.searchQ || '')}</div>`;
}
function searchResults(q) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return `<p class="empty small-empty">Find any task or list by name, notes or store.</p>`;
  const hit = t => { t = t.toLowerCase(); return words.every(w => t.includes(w)); };
  const lists = shoppingLists().filter(l => !l.dflt && hit(l.name));
  const tasks = items.filter(i => CATS[i.cat] && !i.deleted && !i.hh && i.title && hit([i.title, i.notes || '', i.store || ''].join(' ')));
  const open = tasks.filter(isOpen).sort(cmp), done = tasks.filter(i => !isOpen(i)).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  let h = '';
  if (lists.length) h += `<div class="sec-h"><span>Lists · ${lists.length}</span></div><div class="list">${lists.slice(0, 10).map(l => { const p = listProgress(l);
    return `<div class="lrow" role="button" tabindex="0" data-act="openlist" data-id="${l.id}"><span class="lc-ring">${listRing(p.done, p.total)}</span><span class="lc-nm"><b>${esc(l.name)}</b><small>${CATS[listHome(l)]?.ic || ''} ${esc(CATS[listHome(l)]?.label || '')} · ${p.total ? `${p.done} of ${p.total}` : 'Empty'}</small></span><span class="chev lr-chev">›</span></div>`; }).join('')}</div>`;
  if (open.length) h += `<div class="sec-h"><span>Tasks · ${open.length}</span></div><div class="list">${open.slice(0, 40).map(i => row(i, { showCat: true })).join('')}</div>`;
  if (done.length) h += `<div class="sec-h"><span>Completed · ${done.length}</span></div><div class="list">${done.slice(0, 20).map(i => row(i, { showCat: true })).join('')}</div>`;
  return h || `<p class="empty small-empty">No matches for “${esc(q.trim())}”.</p>`;
}
function wireSearch() {
  const inp = $('#searchQ'); if (!inp) return;
  inp.addEventListener('input', () => { ui.searchQ = inp.value; $('#searchRes').innerHTML = searchResults(inp.value); });
  if (!ui.searchQ) setTimeout(() => inp.focus(), 60);
}
function viewScheduled() {
  const all = scheduledItems();
  if (!all.length) return `<p class="empty">No repeating tasks yet.<br><span class="small">Pick a repeat in the Schedule menu when adding a task — it shows up here.</span></p>`;
  const done = all.filter(doneTodayRep), current = all.filter(i => !doneTodayRep(i) && !hiddenNow(i)).sort(cmp);
  const upcoming = all.filter(i => !doneTodayRep(i) && hiddenNow(i)).sort((a, b) => (isSkipping(a) ? a.skipped.hideUntil : startsOn(a)).localeCompare(isSkipping(b) ? b.skipped.hideUntil : startsOn(b)));
  let h = `<div class="sec-h"><span>Current</span><span class="sec-note">${done.length} of ${current.length + done.length} done</span></div>`;
  h += current.length + done.length ? `<div class="list">${current.map(i => row(i, { showCat: true })).join('')}${done.map(i => row(i, { doneRep: true, showCat: true })).join('')}</div>` : `<p class="empty small-empty">Nothing out right now 🎉</p>`;
  if (upcoming.length) h += `<div class="sec-h"><span>Upcoming</span></div><div class="list">${upcoming.map(upcomingRow).join('')}</div>`;
  return h;
}
function skipNextCycle(it) {
  const start = startsOn(it), due = addRecur(it.due, it.recur);
  const n = { ...it, skipped: { due: it.due, hideUntil: it.hideUntil || start }, due };
  n.hideUntil = restingUntil(n) || due;
  confirmSheet(`Skip “${it.title}” on ${fmtDate(start)}?`, `It won't show up then. Next time after that: ${fmtDate(n.hideUntil)}.`, `Skip ${fmtDate(start)}`, () => upsertItem(n), false);
}
function unskipCycle(it) {
  if (!it.skipped) return;
  const n = { ...it, due: it.skipped.due, hideUntil: it.skipped.hideUntil }; delete n.skipped; upsertItem(n);
}

// ── Category rings (v1.26.1) ────────────────────────────────────────────────
// Points per category over a day / week (Mon–Sun) / month, against a weekly goal per category
// (day goal = weekly ÷ 7, month goal = weekly × days in month ÷ 7). Built on completionsByDay().
const RING_COLORS = { finance: '#34c759', gym: '#ff2d55', errands: '#ff9f0a', household: '#0a84ff', general: '#5e5ce6', shopping: '#30b0c7', desk: '#8e8e93', daily: '#ffcc00' };
const ringColor = cat => RING_COLORS[cat] || CATS[cat]?.color || '#8e8e93';
// v1.31.4: up to 4 rings by life area; each ring adds up the points of its categories (a category is in one ring at most)
const RING_PALETTE = ['#0a84ff', '#ff2d55', '#34c759', '#ff9f0a', '#af52de', '#30b0c7', '#ffcc00', '#5e5ce6', '#ff6b6b', '#8e8e93'];
const RING_ICONS = ['i:home', 'i:heart', 'i:finance', 'i:errands', 'i:plant', 'i:car', 'i:work', 'i:star', 'i:book', 'i:mind', 'i:palette'];   // v1.42: line icons
const RING_EMOJI_IC = { '🏠': 'i:home', '🌱': 'i:heart', '💵': 'i:desk', '🚗': 'i:errands', '💼': 'i:work', '🎯': 'i:star', '📚': 'i:book', '🧘': 'i:mind', '🎨': 'i:palette', '⭐': 'i:star' };
const ricon = r => icHTML(r.icon);
const DEFAULT_RINGS = [
  { id: 'home', name: 'Home', icon: 'i:home', color: '#0a84ff', cats: ['household', 'general'], goal: 90 },
  { id: 'life', name: 'Lifestyle', icon: 'i:heart', color: '#ff2d55', cats: ['gym', 'daily', 'travel'], goal: 100 },
  { id: 'money', name: 'Money & admin', icon: 'i:desk', color: '#34c759', cats: ['finance', 'desk'], goal: 60 },
  { id: 'errands', name: 'Errands', icon: 'i:errands', color: '#ff9f0a', cats: ['errands', 'shopping'], goal: 55 },
];
function ringDefs() {
  let saved = Array.isArray(prefs().rings) && prefs().rings.length ? prefs().rings : DEFAULT_RINGS, seen = new Set();
  // v1.49: Travel joins Lifestyle in rings saved before it existed (until the rings are edited again)
  if (saved !== DEFAULT_RINGS && !prefs().ringsHaveTravel && !saved.some(r => (r.cats || []).includes('travel'))) saved = saved.map(r => r.id === 'life' ? { ...r, cats: [...(r.cats || []), 'travel'] } : r);
  return saved.slice(0, 4).map(r => ({ ...r, icon: r.id === 'money' && r.icon === 'i:finance' ? 'i:desk' : RING_EMOJI_IC[r.icon] || r.icon,   // v1.50: Money & admin → computer goal: Math.max(5, Number(r.goal) || 5),
    cats: (r.cats || []).filter(c => CATS[c] && !seen.has(c) && seen.add(c)) }));
}
const ringById = id => ringDefs().find(r => r.id === id);
const ringOfCat = cat => ringDefs().find(r => r.cats.includes(cat));
// kept for older callers: per-category goal list derived from the rings
const ringGoals = () => ringDefs().flatMap(r => r.cats.map(cat => ({ cat, goal: r.goal, on: true })));
const weekStartOf = d => addDays(d, -((parseD(d).getDay() + 6) % 7));
const monthStartOf = d => d.slice(0, 8) + '01';
const daysInMonth = d => { const x = parseD(d); return new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); };
function catPointsByDay() {
  const m = {}, e = completionsByDay();
  for (const d in e) for (const c of e[d]) { (m[d] ||= {})[c.cat] = (m[d][c.cat] || 0) + c.pts; }
  return m;
}
// one span = { start, end, goal factor }
function spanOf(kind, ref) {
  if (kind === 'day') return { start: ref, end: ref, len: 1, factor: 1 / 7 };
  if (kind === 'month') { const st = monthStartOf(ref), n = daysInMonth(ref); return { start: st, end: addDays(st, n - 1), len: n, factor: n / 7 }; }
  const st = weekStartOf(ref); return { start: st, end: addDays(st, 6), len: 7, factor: 1 };
}
const prevSpanRef = (kind, sp) => addDays(sp.start, -1);
function spanPoints(pbd, cat, sp, upTo) {
  let sum = 0; for (let d = sp.start; d <= sp.end && d <= upTo; d = addDays(d, 1)) sum += (pbd[d] && pbd[d][cat]) || 0;
  return sum;
}
// v1.30.5: a category is "all clear" when it has nothing open for you right now
const isAllClear = cat => !items.some(i => i.cat === cat && !i.deleted && isOpen(i) && !hiddenNow(i) && !((i.hh || i.sl) && i.assignee && i.assignee !== user?.id));
const clearDays = cat => ((prefs().allClear || {})[cat] || []);
// remember today's all-clear categories (synced in prefs) so past all-clear days keep streaks going
function recordAllClear() {
  if (items.some(i => i.demo)) return;
  const t = today(), cur = prefs().allClear || {}, next = { ...cur }; let changed = false;
  for (const cat of Object.keys(CATS)) {
    if (!isAllClear(cat)) continue;
    const l = cur[cat] || []; if (l.includes(t)) continue;
    next[cat] = [...l, t].slice(-400); changed = true;
  }
  if (changed) upsertItem({ ...prefs(), allClear: next }, { silent: true });
}
const ringPts = (pbd, r, sp, upTo) => r.cats.reduce((a, c) => a + spanPoints(pbd, c, sp, upTo), 0);
const ringClearNow = r => r.cats.length > 0 && r.cats.every(isAllClear);
const ringClearOn = (r, d) => r.cats.length > 0 && r.cats.every(c => clearDays(c).includes(d));
function ringStats(kind = 'week', ref = today()) {
  const pbd = catPointsByDay(), t = today(), sp = spanOf(kind, ref);
  const elapsed = Math.min(sp.len, diffDays(sp.start, t) + 1);
  // pace counts only finished days, so a new week / month doesn't start out "behind"
  const frac = kind === 'day' ? (new Date().getHours() >= 18 ? 1 : 0) : (elapsed - 1) / sp.len;
  return ringDefs().map(r => {
    const goal = Math.max(1, Math.round(r.goal * sp.factor)), pts = ringPts(pbd, r, sp, t);
    // v1.30.5 / v1.31.4: nothing to do in any of the ring's categories → the current ring shows full ("All clear"); no points added
    const clear = pts < goal && sp.start <= t && t <= sp.end && ringClearNow(r);
    const status = pts >= goal ? 'done' : clear ? 'clear' : kind !== 'day' && pts < goal * frac ? 'behind' : 'ok';   // days are never "behind"
    const clearIn = span => { for (let d = span.start; d <= span.end && d <= t; d = addDays(d, 1)) if (ringClearOn(r, d)) return true; return false; };
    let streak = pts >= goal || clear ? 1 : 0, p = spanOf(kind, prevSpanRef(kind, sp));
    for (let i = 0; i < 400; i++) { const g = Math.max(1, Math.round(r.goal * p.factor)); if (ringPts(pbd, r, p, t) >= g || clearIn(p)) { streak++; p = spanOf(kind, prevSpanRef(kind, p)); } else break; }
    return { ...r, on: true, goalSpan: goal, pts, status, clear, streak, left: Math.max(0, diffDays(t, sp.end)) };
  });
}
const STATUS_LABEL = { clear: 'All clear ✓', done: 'Done ✓', ok: 'On track', behind: 'Behind' };
const statusPill = (r, kind) => kind === 'day' ? (r.status === 'done' ? '<span class="rpill rp-done">Done today</span>' : r.status === 'clear' ? '<span class="rpill rp-clear">All clear ✓</span>' : '')
  : `<span class="rpill rp-${r.status}">${STATUS_LABEL[r.status]}</span>`;
const streakLabel = (n, kind) => n ? `🔥 ${n}${kind === 'day' ? 'd' : kind === 'week' ? (n > 1 ? ' wks' : ' wk') : ' mo'}` : '';
function ringsSVG(list, size = 220, stroke = 20, gap = 5) {
  const c = size / 2;
  return `<svg class="rings-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${list.map((r, i) => {
    const rad = c - stroke / 2 - 2 - i * (stroke + gap); if (rad <= stroke / 2) return '';
    const C = 2 * Math.PI * rad, f = r.clear ? 1 : Math.max(0, Math.min(1, r.goalSpan ? r.pts / r.goalSpan : 0));
    return `<circle cx="${c}" cy="${c}" r="${rad}" fill="none" stroke="${r.color}" stroke-opacity=".18" stroke-width="${stroke}"/>
      ${f > 0 ? `<circle cx="${c}" cy="${c}" r="${rad}" fill="none" stroke="${r.color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${c} ${c})"/>` : ''}`;
  }).join('')}</svg>`;
}
function viewRings() {
  const kind = ui.ringSpan || meta.ringSpan || 'week', big = ringStats(kind), t = today();
  const sp = spanOf(kind, t);
  const sub = kind === 'day' ? parseD(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    : kind === 'week' ? `${fmtDate(sp.start)} – ${fmtDate(sp.end)} · day ${diffDays(sp.start, t) + 1} of 7`
    : `${parseD(t).toLocaleDateString(undefined, { month: 'long' })} · day ${parseD(t).getDate()} of ${sp.len}`;
  let h = `<div class="seg3" role="tablist">${['day', 'week', 'month'].map(k => `<button class="${k === kind ? 'on' : ''}" data-act="ringspan" data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
  if (kind === 'week') {   // Mon–Sun strip of small rings, each day against the day goal
    const pbd = catPointsByDay();
    h += `<div class="card ring-week">${[...Array(7)].map((_, i) => { const d = addDays(sp.start, i);
      const l = big.map(r => { const pts = d <= t ? r.cats.reduce((a, c) => a + ((pbd[d] || {})[c] || 0), 0) : 0, g = Math.max(1, Math.round(r.goal / 7));
        return { ...r, goalSpan: g, pts, clear: pts < g && (d === t ? ringClearNow(r) : d < t && ringClearOn(r, d)) }; });
      return `<div class="rw-day ${d === t ? 'today' : ''}"><span>${parseD(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>${ringsSVG(l, 44, 5, 1.5)}</div>`; }).join('')}</div>`;
  }
  const closed = kind === 'day' ? big.filter(r => r.status === 'done') : [];
  const catsLine = r => r.cats.length ? r.cats.map(c => `${CATS[c].icon} ${esc(CATS[c].label)}`).join(' · ') : 'No categories yet';
  h += `<div class="card rings-hero">${ringsSVG(big, 220, 20, 5)}<div class="muted small">${esc(sub)}</div></div>
    ${closed.length ? `<div class="ring-cheer">🎉 You closed ${esc(closed.map(r => r.name).join(' and '))} today · <b>+${closed.length * DAY_RING_BONUS} bonus pts</b></div>` : ''}
    <div class="sec-h"><span>Your rings</span><button class="link" data-act="ringgoals">Edit rings</button></div>
    <div class="card ring-legend">${big.map(r => `<button class="rl-row" data-act="catpage" data-cat="${r.id}"><span class="rl-dot" style="background:${r.color}"></span><b>${ricon(r)} ${esc(r.name)}</b>${statusPill(r, kind)}${r.streak ? `<span class="rl-streak">${streakLabel(r.streak, kind)}</span>` : ''}<span class="rl-pts" style="color:${r.color}">${r.pts}/${r.goalSpan}</span><span class="chev">›</span><small class="rl-cats">${catsLine(r)}</small></button>`).join('')}</div>`;
  return h;
}
// v1.31.4: Edit rings — name, icon, goal, categories and a color no other ring uses (max 4 rings)
function openRingGoals() {
  const rs = ringDefs().map(r => ({ ...r, cats: [...r.cats] })), st = { adding: null };
  const s = $('#sheet');
  const draw = () => {
    const used = new Set(rs.flatMap(r => r.cats)), free = Object.keys(CATS).filter(c => !used.has(c));
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <div class="panel" id="ringEdit">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>Edit rings</b><button class="link strong" data-re="save">Save</button></div>
      <p class="muted small">Up to 4 rings. Each category counts toward one ring. Faded colors are taken by another ring.</p>
      ${rs.map((r, i) => `<div class="re-card">
        <div class="re-top"><span class="rl-dot" style="background:${r.color}"></span><button type="button" class="re-ic" data-re="icon" data-i="${i}" aria-label="Change icon">${ricon(r)}</button>
          <input class="re-name" data-i="${i}" value="${esc(r.name)}" maxlength="20" aria-label="Ring name">
          <span class="re-goal"><button type="button" class="rg-step" data-re="dec" data-i="${i}" aria-label="Less">−</button><b>${r.goal} pts</b><button type="button" class="rg-step" data-re="inc" data-i="${i}" aria-label="More">+</button></span></div>
        <div class="chips re-cats">${r.cats.map(c => `<button type="button" class="pill re-cat" data-re="rm" data-i="${i}" data-c="${c}">${CATS[c].icon} ${esc(CATS[c].label)} <span class="x">✕</span></button>`).join('')}
          ${free.length ? `<button type="button" class="pill re-add" data-re="add" data-i="${i}">＋ Category</button>` : ''}</div>
        ${st.adding === i ? `<div class="chips re-pick">${free.map(c => `<button type="button" class="pill" data-re="pick" data-i="${i}" data-c="${c}">${CATS[c].icon} ${esc(CATS[c].label)}</button>`).join('')}</div>` : ''}
        <div class="re-sw">${RING_PALETTE.map(c => { const taken = rs.some((o, k) => k !== i && o.color === c);
          return `<button type="button" class="sw ${c === r.color ? 'on' : ''} ${taken ? 'used' : ''}" ${taken ? 'disabled' : ''} data-re="col" data-i="${i}" data-c="${c}" style="background:${c}" aria-label="Color"></button>`; }).join('')}</div>
      </div>`).join('')}
      <p class="muted small">Not in a ring: ${free.length ? esc(free.map(c => CATS[c].label).join(', ')) : 'none'}. Points per week; the day goal is a seventh of it and the month goal scales with the month. Closing a day ring earns +${DAY_RING_BONUS} bonus pts.</p>
    </div>`;
    s.querySelectorAll('.re-name').forEach(inp => inp.oninput = () => { rs[+inp.dataset.i].name = inp.value; });
    s.querySelectorAll('[data-re]').forEach(b => b.onclick = () => {
      const i = Number(b.dataset.i), k = b.dataset.re, r = rs[i];
      if (k === 'dec') r.goal = Math.max(5, r.goal - 5);
      else if (k === 'inc') r.goal = Math.min(500, r.goal + 5);
      else if (k === 'icon') r.icon = RING_ICONS[(RING_ICONS.indexOf(r.icon) + 1) % RING_ICONS.length];
      else if (k === 'rm') r.cats = r.cats.filter(c => c !== b.dataset.c);
      else if (k === 'add') st.adding = st.adding === i ? null : i;
      else if (k === 'pick') { r.cats.push(b.dataset.c); st.adding = null; }
      else if (k === 'col') r.color = b.dataset.c;
      else if (k === 'save') {
        if (new Set(rs.map(x => x.color)).size < rs.length) { toast('Each ring needs its own color'); return; }
        rs.forEach((x, n) => { x.name = (x.name || '').trim() || DEFAULT_RINGS[n]?.name || 'Ring'; });
        closeSheet(); upsertItem({ ...prefs(), ringsHaveTravel: true, rings: rs.map(({ id, name, icon, color, cats, goal }) => ({ id, name, icon, color, cats, goal })) }); toast('Rings saved'); return;
      }
      draw();
    });
  };
  s.classList.remove('hidden'); draw();
}

// ── Settings → Categories (v1.27.4) ────────────────────────────────────────
const CAT_EMOJIS = ['🐶', '🐱', '🌱', '📚', '🎸', '🚲', '👶', '🎨', '🍳', '✈️', '🧘', '🚿', '🛠️', '💊', '🎮', '⌨️', '🎓', '💼', '⚽️', '🎵', '📷', '🧺', '💡', '🚗'];
const CAT_COLORS = ['#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#bf5af2', '#8e8e93'];
const CAT_GOALS = [[0, 'Off'], [20, '20 pts'], [40, '40 pts'], [60, '60 pts'], [80, '80 pts']];
const PLACE_CHIPS = [['home', '🏠 Home'], ['desk', '💻 Desk'], ['out', '🚗 Out & about'], ['gym', '🏋️ Gym'], ['store', '🛒 Store']];
function saveCatPrefs(patch, opts) { upsertItem({ ...prefs(), catPrefs: { ...catPrefsRaw(), ...patch } }, opts); }
const sharedListsOfCat = k => sharedLists.filter(l => listKind(l) === k);
function catSetRow(k, c, on, group) {
  const tasks = items.filter(i => i.cat === k && isOpen(i) && !i.deleted).length;
  const sub = !on && tasks ? `${tasks} task${tasks === 1 ? '' : 's'} hidden` : c.custom ? 'Your category' : c.renamed ? `Was ${BUILTIN_CATS[k].label}` : '';
  const ro = !!ui.catReorder;   // v1.51: handles only after tapping Reorder; otherwise the switch and an (i) that opens the category
  return `<div class="swipe reorder-item" data-id="${k}"><div class="cat-row ${on ? '' : 'off'}">
    <button class="cat-row-main" ${ro ? 'disabled' : `data-act="editcat" data-cat="${k}"`}><span class="cat-e" style="background:color-mix(in srgb, ${ringColor(k)} 18%, transparent)">${c.ic || icHTML(c.icon)}</span><span class="cat-n">${esc(c.label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>
    ${ro ? `<span class="drag-handle" aria-label="Drag to reorder ${esc(c.label)}" role="button"><svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>`
      : `<button class="rg-tog ${on ? 'on' : ''}" data-act="togglecat" data-cat="${k}" aria-label="${on ? 'Hide' : 'Show'} ${esc(c.label)}"></button>
    <button class="cat-info" data-act="editcat" data-cat="${k}" aria-label="About ${esc(c.label)}">${INFO_IC}</button>`}</div></div>`;
}
const INFO_IC = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/></svg>';
function viewCategories() {
  const hid = hiddenCats(), all = allMyCats().filter(([k]) => k !== 'shared');   // v1.49: Shared isn't a setting — it shows up on its own
  const shown = all.filter(([k]) => !hid.has(k)), hidden = all.filter(([k]) => hid.has(k));
  let h = `<button class="link back" data-tab="settings">‹ Settings</button>
    <div class="sec-h"><span>Shown</span><button class="link ${ui.catReorder ? 'strong' : ''}" data-act="catreorder">${ui.catReorder ? 'Done' : 'Reorder'}</button></div><div class="list reorder-list ${ui.catReorder ? 'reorder-on cat-ro' : ''}" data-reorder="cats" data-group="shown">${shown.map(([k, c]) => catSetRow(k, c, true)).join('')}</div>`;
  h += `<div class="sec-h"><span>Hidden</span></div>`;
  h += hidden.length ? `<div class="list reorder-list ${ui.catReorder ? 'reorder-on cat-ro' : ''}" data-reorder="cats" data-group="hidden">${hidden.map(([k, c]) => catSetRow(k, c, false)).join('')}</div>` : `<p class="empty small-empty">Nothing hidden.</p>`;
  if (ui.catReorder) return h;
  h += `<button class="card setrow add-cat" data-act="addcat"><span>＋ Add a category</span></button>
    <p class="muted small">Hiding a category hides its tasks, lists and ring everywhere; turn it back on and they return. Hiding also leaves any lists in it that others share with you.</p>`;
  return h;
}
function toggleCategory(k) {
  const hid = hiddenCats(), c = allMyCats().find(([x]) => x === k)?.[1]; if (!c) return;
  if (hid.has(k)) { hid.delete(k); saveCatPrefs({ hidden: [...hid] }); toast(`${c.label} is shown again`); return; }
  if (Object.keys(CATS).length <= 1) { toast('Keep at least one category'); return; }
  const leaving = sharedListsOfCat(k);
  const doHide = async () => {
    for (const l of leaving) await leaveList(l.id, { quiet: true });
    const h2 = hiddenCats(); h2.add(k); saveCatPrefs({ hidden: [...h2] });
    toast(`${c.label} hidden${leaving.length ? ` · left ${leaving.length} shared list${leaving.length === 1 ? '' : 's'}` : ''}`);
  };
  if (!leaving.length) { doHide(); return; }
  confirmSheet(`Hide ${c.label}?`, `You'll leave ${leaving.length} shared list${leaving.length === 1 ? '' : 's'}: ${leaving.map(l => `“${l.name}”`).join(', ')}. Turning ${c.label} back on doesn't rejoin; you'd need a new invite.`, 'Hide and leave', doHide);
}
// small two-button action sheet
function confirmSheet(title, body, okLabel, onOk, danger = true) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-cs="no"></div>
  <div class="action-sheet" role="dialog" aria-label="${esc(title)}">
    <div class="as-group"><div class="as-h"><b>${esc(title)}</b>${esc(body)}</div>
      <button class="as-btn ${danger ? 'red' : 'as-blue'}" data-cs="ok">${esc(okLabel)}</button></div>
    <button class="as-cancel" data-cs="no">Cancel</button></div>`;
  s.classList.remove('hidden');
  s.querySelectorAll('[data-cs]').forEach(b => b.onclick = e => { e.stopPropagation(); closeSheet(); if (b.dataset.cs === 'ok') onOk(); else render(); });
}
function openCatEditor(id) {
  const bi = id && BUILTIN_CATS[id] ? allMyCats().find(([k]) => k === id)?.[1] : null;   // v1.44: built-ins can change name and icon
  if (bi) return openBuiltinEditor(id, bi);
  const ex = id ? customCats().find(c => c.id === id) : null;
  const st = ex ? { ...ex, places: [...(ex.places || [])], ring: ringOfCat(ex.id)?.id || '' } : { label: '', icon: 'i:' + ICON_LIB[0], color: CAT_COLORS[6], goal: 40, places: ['home'], ring: '' };
  const s = $('#sheet');
  // v1.28.1: "Select custom…" — type 1–2 emoji. Typing only updates the preview and counter (no redraw),
  // so the iPhone keyboard stays up.
  const openCustomEmoji = () => pickEmoji(st.icon, st.color, v => { if (v) st.icon = v; draw(); });
  const draw = () => {
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <form class="panel" id="catForm">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>${ex ? 'Edit category' : 'New category'}</b><button class="link strong">${ex ? 'Save' : 'Add'}</button></div>
      <div class="cat-big" style="background:color-mix(in srgb, ${st.color} 22%, transparent)">${icHTML(st.icon)}</div>
      <input name="label" required value="${esc(st.label)}" placeholder="Name, e.g. Pets" autocomplete="off" maxlength="24">
      <div class="label">Icon</div>
      <div class="emo-wrap"><div class="emo-grid ic-grid">${ICON_LIB.map(k => `<button type="button" class="${st.icon === 'i:' + k ? 'on' : ''}" data-emo="i:${k}" aria-label="${k}">${svgIc(k)}</button>`).join('')}</div>
        <button type="button" class="emo-custom ${isLineIc(st.icon) ? '' : 'on'}" data-custom>${isLineIc(st.icon) ? 'Use an emoji instead…' : `Emoji: ${esc(st.icon)} · Change`}</button></div>
      <div class="label">Color</div>
      <div class="swatches">${CAT_COLORS.map(c => `<button type="button" class="${c === st.color ? 'on' : ''}" data-col="${c}" style="background:${c}" aria-label="Color"></button>`).join('')}</div>
      <div class="label">Counts toward</div>
      <div class="chips">${[...ringDefs().map(r => [r.id, `${ricon(r)} ${esc(r.name)}`]), ['', 'No ring']].map(([v, l]) => `<button type="button" class="pill ${st.ring === v ? 'on' : ''}" data-ring="${v}">${l}</button>`).join('')}</div>
      <div class="label">Where can you do it?</div>
      <div class="chips">${PLACE_CHIPS.map(([v, l]) => `<button type="button" class="pill ${st.places.includes(v) ? 'on' : ''}" data-place="${v}">${l}</button>`).join('')}</div>
      ${ex ? `<div class="cat-acts"><button type="button" class="btn-wide" data-hidecat>${hiddenCats().has(ex.id) ? 'Show category' : 'Hide category'}</button><button type="button" class="danger" data-delcat>Delete category</button></div>` : ''}
    </form>`;
    s.classList.remove('hidden');
    const f = $('#catForm');
    const keep = () => { st.label = f.label.value; };
    f.querySelectorAll('[data-emo]').forEach(b => b.onclick = () => { keep(); st.icon = b.dataset.emo; draw(); });
    f.querySelector('[data-custom]').onclick = () => { keep(); openCustomEmoji(); };
    f.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { keep(); st.color = b.dataset.col; draw(); });
    f.querySelectorAll('[data-ring]').forEach(b => b.onclick = () => { keep(); st.ring = b.dataset.ring; draw(); });
    f.querySelectorAll('[data-place]').forEach(b => b.onclick = () => { keep(); const v = b.dataset.place; st.places = st.places.includes(v) ? st.places.filter(x => x !== v) : [...st.places, v]; draw(); });
    f.querySelector('[data-delcat]')?.addEventListener('click', () => deleteCategory(ex.id));
    f.querySelector('[data-hidecat]')?.addEventListener('click', () => { closeSheet(); toggleCategory(ex.id); });
    f.onsubmit = e => {
      e.preventDefault(); const label = f.label.value.trim(); if (!label) return;
      const def = { id: ex ? ex.id : 'c_' + uid().slice(0, 8), label, icon: st.icon, color: st.color, goal: st.goal, places: st.places };
      const raw = catPrefsRaw(), custom = (raw.custom || []).filter(c => c.id !== def.id).concat(def);
      const p = { ...prefs(), catPrefs: { ...raw, custom, order: ex ? (raw.order || []) : [...allMyCats().map(([k]) => k), def.id] } };
      p.rings = ringDefs().map(r => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, goal: r.goal, cats: [...r.cats.filter(c => c !== def.id), ...(r.id === st.ring ? [def.id] : [])] }));   // v1.31.4
      closeSheet(); upsertItem(p); toast(ex ? 'Category saved' : `Added ${def.label}`);
    };
  };
  draw();
}
// v1.44: a built-in category's editor — name and icon only (color comes from its ring); Reset puts both back
function pickEmoji(cur, color, done) {   // v1.44: the Custom emoji screen, shared by both editors
  const s = $('#sheet'), start = isLineIc(cur) ? '' : cur;
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <form class="panel" id="emoForm">
    <div class="panel-h"><button type="button" class="link" data-emo-back>‹ Back</button><b>Custom emoji</b><button class="link strong" data-emo-done>Done</button></div>
    <div class="cat-big" style="background:color-mix(in srgb, ${color} 22%, transparent)"></div>
    <input name="emo" class="emo-input" value="${esc(start)}" placeholder="🙂" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Custom emoji">
    <div class="emo-count muted small"></div>
    <p class="muted small center">Use the emoji key 🌐 on your keyboard. Up to 2 emoji.</p>
  </form>`;
  s.classList.remove('hidden');
  const f = $('#emoForm'), inp = f.emo, big = f.querySelector('.cat-big'), cnt = f.querySelector('.emo-count'), btn = f.querySelector('[data-emo-done]');
  const sync = () => {
    const g = onlyEmoji(inp.value), v = g.join('');
    if (inp.value !== v) { inp.value = v; try { inp.setSelectionRange(v.length, v.length); } catch {} }
    big.innerHTML = g.length ? icHTML(v) : '<span class="muted">?</span>';
    cnt.textContent = `${g.length} of 2 emoji`; btn.disabled = !g.length; btn.classList.toggle('off', !g.length);
    return v;
  };
  inp.addEventListener('input', sync); sync();
  f.querySelector('[data-emo-back]').onclick = () => done(null);
  f.onsubmit = e => { e.preventDefault(); const v = sync(); if (v) done(v); };
  setTimeout(() => inp.focus(), 60);
}
function openBuiltinEditor(id, c) {
  const CTX_PLACE = Object.fromEntries(Object.entries(PLACE_CTX).map(([p, x]) => [x, p])), basePlaces = (base0 => (base0.ctx || []).map(x => CTX_PLACE[x] || x))(BUILTIN_CATS[id]);
  const base = BUILTIN_CATS[id], st = { label: c.label, icon: c.icon, ring: ringOfCat(id)?.id || '', places: c.places ? [...c.places] : [...basePlaces] }, s = $('#sheet');   // v1.50: ring and places too
  const draw = () => {
    const changed = st.label !== base.label || st.icon !== base.icon || st.places.length !== basePlaces.length || st.places.some(p => !basePlaces.includes(p));
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <form class="panel" id="catForm">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>Edit category</b><button class="link strong">Save</button></div>
      <div class="cat-big" style="background:color-mix(in srgb, ${ringColor(id)} 22%, transparent)">${icHTML(st.icon)}</div>
      <input name="label" required value="${esc(st.label)}" placeholder="${esc(base.label)}" autocomplete="off" maxlength="24">
      <div class="label">Icon</div>
      <div class="emo-wrap"><div class="emo-grid ic-grid">${[base.icon.slice(2), ...ICON_LIB.filter(k => 'i:' + k !== base.icon)].map(k => `<button type="button" class="${st.icon === 'i:' + k ? 'on' : ''}" data-emo="i:${k}" aria-label="${k}">${svgIc(k)}</button>`).join('')}</div>
        <button type="button" class="emo-custom ${isLineIc(st.icon) ? '' : 'on'}" data-custom>${isLineIc(st.icon) ? 'Use an emoji instead…' : `Emoji: ${esc(st.icon)} · Change`}</button></div>
      ${changed ? `<button type="button" class="link reset-cat" data-reset>Reset to ${esc(base.label)}</button>` : ''}
      <div class="label">Counts toward</div>
      <div class="chips">${[...ringDefs().map(r => [r.id, `${ricon(r)} ${esc(r.name)}`]), ['', 'No ring']].map(([v, l]) => `<button type="button" class="pill ${st.ring === v ? 'on' : ''}" data-ring="${v}">${l}</button>`).join('')}</div>
      <div class="label">Where can you do it?</div>
      <div class="chips">${PLACE_CHIPS.map(([v, l]) => `<button type="button" class="pill ${st.places.includes(v) ? 'on' : ''}" data-place="${v}">${l}</button>`).join('')}</div>
      <p class="muted small cat-note">Built-in category · its color comes from its ring</p>
      <div class="cat-acts"><button type="button" class="btn-wide" data-hidecat>${hiddenCats().has(id) ? 'Show category' : 'Hide category'}</button></div>
    </form>`;
    s.classList.remove('hidden');
    const f = $('#catForm'), keep = () => { st.label = f.label.value; };
    f.querySelectorAll('[data-emo]').forEach(b => b.onclick = () => { keep(); st.icon = b.dataset.emo; draw(); });
    f.querySelector('[data-custom]').onclick = () => { keep(); pickEmoji(st.icon, ringColor(id), v => { if (v) st.icon = v; draw(); }); };
    f.querySelector('[data-reset]')?.addEventListener('click', () => { st.label = base.label; st.icon = base.icon; st.places = [...basePlaces]; draw(); });
    f.querySelector('[data-hidecat]').onclick = () => { closeSheet(); toggleCategory(id); };
    f.querySelectorAll('[data-ring]').forEach(b => b.onclick = () => { keep(); st.ring = b.dataset.ring; draw(); });
    f.querySelectorAll('[data-place]').forEach(b => b.onclick = () => { keep(); const v = b.dataset.place; st.places = st.places.includes(v) ? st.places.filter(x => x !== v) : [...st.places, v]; draw(); });
    f.onsubmit = e => {
      e.preventDefault(); const label = f.label.value.trim() || base.label, names = { ...(catPrefsRaw().names || {}) };
      const samePlaces = st.places.length === basePlaces.length && st.places.every(p => basePlaces.includes(p));
      if (label === base.label && st.icon === base.icon && samePlaces) delete names[id]; else names[id] = { label, icon: st.icon, ...(samePlaces ? {} : { places: st.places }) };
      if ((ringOfCat(id)?.id || '') !== st.ring) upsertItem({ ...prefs(), ringsHaveTravel: true, rings: ringDefs().map(r => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, goal: r.goal, cats: [...r.cats.filter(c => c !== id), ...(r.id === st.ring ? [id] : [])] })) }, { silent: true });
      closeSheet(); saveCatPrefs({ names }); render(); toast('Category saved');
    };
  };
  draw();
}
function deleteCategory(id) {
  const c = customCats().find(x => x.id === id); if (!c) return;
  const n = items.filter(i => i.cat === id && !i.deleted).length;
  confirmSheet(`Delete ${c.label}?`, n ? `Its ${n} task${n === 1 ? '' : 's'} will be hidden for good and won't appear anywhere.` : 'This can\'t be undone.', 'Delete category', async () => {
    for (const l of sharedListsOfCat(id)) await leaveList(l.id, { quiet: true, noCopy: true });
    items.filter(i => (i.cat === id || (i.cat === '_list' && i.kind === id)) && !i.deleted).forEach(i => upsertItem({ ...i, deleted: true }, { silent: true }));
    const raw = catPrefsRaw();
    saveCatPrefs({ custom: (raw.custom || []).map(x => x.id === id ? { ...x, deleted: true } : x), order: (raw.order || []).filter(k => k !== id), hidden: (raw.hidden || []).filter(k => k !== id) });
    if (ui.tab === id) ui.tab = 'categories';
    render(); toast(`Deleted ${c.label}`);
  });
}

// ── Activity page ──────────────────────────────────────────────────────────────
// ── Category page in Activity (v1.27.7): one category's ring, stats and open tasks (read-only) ──
function viewCatPage(rid) {   // v1.31.4: a ring's page (its categories together)
  const kind = ui.catSpan === 'month' ? 'month' : 'week', t = today(), ring = ringById(rid), c = { icon: ricon(ring), label: ring.name };
  const wk = ringStats('week').find(r => r.id === rid), mo = ringStats('month').find(r => r.id === rid), cur = kind === 'month' ? mo : wk;
  const pct = Math.round(100 * cur.pts / cur.goalSpan), left = cur.left;
  const pill = cur.status === 'behind' ? '<span class="rpill rp-behind">A little behind</span>' : statusPill(cur, kind);
  let h = `<button class="link back" data-act="catpage-back">‹ Activity</button>
    <div class="card cp-head">${ringsSVG([cur], 76, 11, 0)}<div><h2>${c.icon} ${esc(c.label)}</h2>
      <p class="muted small">${esc(ring.cats.map(k => CATS[k].label).join(' · ') || 'No categories')}</p><p class="muted small">${pct}% of this ${kind}'s goal · ${left ? `${left} day${left === 1 ? '' : 's'} left` : 'last day'}</p>${pill}</div></div>
    <div class="seg3 seg2" role="tablist">${['week', 'month'].map(k => `<button class="${k === kind ? 'on' : ''}" data-act="catspan" data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
    <div class="stat-row"><div class="stat"><b>${wk.pts} / ${wk.goalSpan}</b><span>pts this week</span></div><div class="stat"><b>${mo.pts}</b><span>pts this month</span></div><div class="stat"><b>🔥 ${wk.streak}</b><span>week streak</span></div></div>`;
  { const wkStart = weekStartOf(t), fins = shoppingLists().map(l => [l, listCompletion(l)]).filter(([l, c]) => c && c.date >= wkStart && ring.cats.includes(listHome(l)));   // v1.41
    if (fins.length) h += `<div class="cp-lists">🎉 ${fins.length} list${fins.length === 1 ? '' : 's'} completed this week<small>${fins.map(([l]) => esc(l.name)).join(' · ')}</small></div>`; }
  const pbd = catPointsByDay(), ptsOn = d => d <= t ? ring.cats.reduce((a, k) => a + ((pbd[d] || {})[k] || 0), 0) : null;
  let bars;
  if (kind === 'week') { const st = weekStartOf(t); bars = [...Array(7)].map((_, i) => { const d = addDays(st, i); return { v: ptsOn(d), l: parseD(d).toLocaleDateString(undefined, { weekday: 'narrow' }), now: d === t }; }); }
  else { const sp = spanOf('month', t); bars = []; for (let d = weekStartOf(sp.start), n = 1; d <= sp.end; d = addDays(d, 7), n++) { let v = 0; for (let k = 0; k < 7; k++) { const x = addDays(d, k); if (x >= sp.start && x <= sp.end) v += ptsOn(x) || 0; } bars.push({ v: d <= t ? v : null, l: 'W' + n, now: t >= d && t < addDays(d, 7) }); } }
  const max = Math.max(1, ...bars.map(b => b.v || 0));
  h += `<div class="card cp-chart">${bars.map(b => `<div class="cpc"><span class="cpv">${b.v || ''}</span><i style="height:${b.v ? Math.max(6, 70 * b.v / max) : 2}px;background:${b.v ? ring.color : 'var(--line)'}"></i><span class="${b.now ? 'now' : ''}">${b.l}</span></div>`).join('')}</div>`;
  const open = items.filter(i => ring.cats.includes(i.cat) && isOpen(i) && !hiddenNow(i) && !i.deleted && !othersShared(i)).sort(cmp);
  h += `<div class="sec-h"><span>Open ${esc(c.label)} tasks</span><span class="sec-count">${open.length}</span></div>`;
  h += open.length ? `<div class="list">${open.slice(0, 20).map(i => row(i, { readonly: true, showCat: ring.cats.length > 1 })).join('')}</div>${open.length > 20 ? `<p class="muted small center">+ ${open.length - 20} more</p>` : ''}` : `<p class="empty small-empty">Nothing open 🎉</p>`;
  return h + (ring.cats.length === 1 ? `<button class="primary open-cat" data-tab="${ring.cats[0]}">Open ${esc(CATS[ring.cats[0]].label)} ›</button>` : '');
}
function viewScore() {
  if (ui.catPage) { if (ringById(ui.catPage)) return viewCatPage(ui.catPage); ui.catPage = null; }
  const s = scoreStats(), t = today(), pct = Math.max(0, Math.min(100, Math.round(100 * s.today / s.goal)));
  const RR = 52, C = 2 * Math.PI * RR;
  let h = viewRings() + `<div class="sec-h"><span>Daily score</span></div><div class="score-hero card">
    <svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="${RR}" class="ring-bg"/><circle cx="60" cy="60" r="${RR}" class="ring-fg rf-${s.rating.k}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"/></svg>
    <div class="ring-txt"><b class="${s.today < 0 ? 'neg' : ''}">${s.today}</b><span>of ${s.goal} pts</span></div>
    <div class="hero-rate rate rate-${s.rating.k}">${s.rating.label}</div>
    <div class="hero-sub">+${s.todayEarned} earned</div></div>
  <div class="stat-row">
    <div class="stat"><b>🔥 ${s.streak}</b><span>day streak</span></div>
    <div class="stat"><b>${s.weekAvg}</b><span>avg pts / day (7d)</span></div>
    <div class="stat"><b>${s.weekProductive}/7</b><span>productive days this week</span></div>
  </div>`;
  // last 7 days
  const days7 = [...Array(7)].map((_, i) => addDays(t, i - 6));
  const max = Math.max(s.goal * 1.25, ...days7.map(s.net));
  h += `<div class="sec-h"><span>Last 7 days</span></div><div class="card week">
    <div class="goal-line" style="bottom:calc((100% - 52px) * ${0.8 * s.goal / max} + 28px)"><span>goal</span></div>
    ${days7.map(d => { const p = s.net(d), r = rating(p, s.goal); return `<div class="wcol"><span class="wv ${p < 0 ? 'neg' : ''}">${p || ''}</span><div class="wbar c-${r.k} ${d === t ? 'today' : ''}" style="height:${p > 0 ? 80 * p / max : 3}%"></div><span class="wd">${parseD(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>`; }).join('')}</div>`;
  // 5-week calendar, Monday-first, colored by daily rating
  const offset = (parseD(t).getDay() + 6) % 7, start = addDays(t, -(28 + offset));
  const cells = [...Array(35)].map((_, i) => addDays(start, i));
  h += `<div class="sec-h"><span>Daily activity</span></div><div class="card cal">
    ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<div class="cal-dow">${x}</div>`).join('')}
    ${cells.map(d => { if (d > t) return `<div class="cell future">${parseD(d).getDate()}</div>`;
      const p = s.net(d), r = rating(p, s.goal);
      return `<div class="cell c-${r.k} ${d === t ? 'today' : ''}" title="${fmtDate(d)}: ${p} pts · ${r.label}">${parseD(d).getDate()}</div>`; }).join('')}
    <div class="cal-key">${[['none', 'None'], ['low', 'Light'], ['half', 'Half'], ['goal', 'Goal'], ['great', 'Great']].map(([k, l]) => `<span class="cell c-${k}"></span>${l}`).join('')}</div></div>`;
  // today's breakdown
  const done = s.earned[t] || [], lost = s.lost[t] || [];
  h += `<div class="sec-h"><span>Today</span></div>` + (done.length || lost.length
    ? `<div class="list">${done.map(c => `<div class="log-row"><span>${CATS[c.cat]?.icon || ''} ${esc(c.title)}</span><b>+${c.pts}</b></div>`).join('')}
       ${lost.map(c => `<div class="log-row late"><span>⏰ ${esc(c.title)} <i>overdue</i></span><b>${c.pts}</b></div>`).join('')}</div>`
    : `<p class="empty small">Check something off to start scoring.</p>`);
  h += `<div class="sec-h"><span>Daily goal</span></div><div class="chips">${[30, 50, 80, 100, 150].map(g => `<button class="pill ${s.goal === g ? 'on' : ''}" data-act="goal" data-v="${g}">${g} pts</button>`).join('')}</div>
    <p class="muted small how">Each completed task is worth 10 pts, plus +5 for low, +10 for medium, or +15 for high priority. Shopping items are worth 3 pts. Closing a category's ring for the day earns +${DAY_RING_BONUS} bonus pts. Hit your daily goal for a productive day.</p>`;
  return h;
}

// ── Category views ──────────────────────────────────────────────────────────
function viewCat(cat) {
  const all = items.filter(i => i.cat === cat && !i.deleted && !i.hh);
  const tk = taskTacks(), open = all.filter(i => isOpen(i) && !hiddenNow(i)).sort((a, b) => ((tk.includes(b.id) - tk.includes(a.id)) || (tk.indexOf(a.id) - tk.indexOf(b.id))) || cmp(a, b));   // v1.47: pinned tasks first
  const closed = all.filter(i => !isOpen(i));
  let h = '';

  if (cat === 'daily') {
    const done = closed.length, total = all.length;
    h += total ? `<div class="summary"><div class="bar"><i style="width:${total ? 100 * done / total : 0}%"></i></div><span>${done} of ${total} done today</span></div>` : '';
    h += section('', open.concat(closed));
  } else {
    // v1.25.9 / v1.27.5: lists at the top, loose to-dos below (every category except Daily)
    if (ui.openList && listById(ui.openList) && listHome(listById(ui.openList)) === cat) return listDetailView(listById(ui.openList));
    if (ui.openList && leftCopyById(ui.openList)) return viewLeftCopy(leftCopyById(ui.openList));   // v1.41
    if (ui.archPage === cat) return viewArchived(cat);
    if (ui.donePage === cat) return viewCompleted(cat, closed);   // v1.45
    if (ui.listsPage === cat) return viewAllLists(cat);
    if (cat === 'household') h += householdMovedNote();
    if (cat === 'shared') return sharedPage();   // v1.49
    h += shoppingListsSection(cat);
    // v1.40: "All items" (was To-dos): the first 5, then Show all; add with the floating +
    h += `<div class="sec-h"><span>All items${open.length ? ` · ${open.length}` : ''}</span></div>`;
    if (!open.length) h += `<p class="empty small-empty">Nothing here yet 🎉</p>`;
    const ordered = [...open.filter(i => !i.due || daysUntil(i) <= 7), ...open.filter(i => i.due && daysUntil(i) > 7)];   // due soon (or undated) first, far-off last
    const more = !!ui.allItems?.[cat], shown = more ? ordered : ordered.slice(0, ALL_ITEMS_MAX);
    if (shown.length) h += `<div class="list">${shown.map(i => row(i, { lists: true })).join('')}${allItemsBtn(cat, ordered.length)}</div>`;
    // v1.45: completed tasks moved to ⋯ → Completed tasks
  }
  if (!all.length && cat === 'daily') h += `<p class="empty">Nothing here yet. Tap + to add one.</p>`;
  return h;
}
const section = (title, list) => list.length ? `${title ? `<div class="sec-h"><span>${esc(title)}</span></div>` : ''}<div class="list">${list.map(i => row(i)).join('')}</div>` : '';

// ── Lists (named collections of to-dos, in Shopping or General) ─────────────
// A list is a `_list` record holding name, kind, stores and itemIds. Items stay single
// to-dos, so an item in several lists is one item — checking it checks all.
// v1.25: `kind` is the category the list belongs to ('shopping' | 'general'); missing = 'shopping'.
// v1.27.5: every category except Daily can hold lists (custom ones too)
const listKinds = () => Object.keys(CATS).filter(k => k !== 'daily');
const listKind = l => l?.kind || 'shopping';
// where a list shows up: its own category, or General for a shared list from a category you don't have
// (someone else's custom category). Lists from your hidden / deleted categories don't show at all.
const listHome = l => CATS[listKind(l)] && listKind(l) !== 'shared' ? listKind(l) : (l.shared ? (CATS.shared ? 'shared' : 'general') : null);   // v1.49: shared lists from categories you don't have (or hid) live in Shared
const privateListDefs = () => items.filter(i => i.cat === '_list' && !i.deleted && !i.archived);
// v1.41: copies of shared lists you left (read-only, under Archived → Shared)
const leftCopies = kind => items.filter(i => i.cat === '_list' && !i.deleted && i.archived === 'left' && (!kind || (CATS[i.kind] ? i.kind : 'general') === kind))
  .sort((a, b) => (b.leftAt || '').localeCompare(a.leftAt || ''));
const leftCopyById = id => items.find(i => i.id === id && i.cat === '_list' && i.archived === 'left' && !i.deleted);
function shoppingLists(kind) {
  const priv = privateListDefs().map(l => ({ ...l, kind: listKind(l), shared: false }));
  const shared = sharedLists.map(l => ({ id: l.id, name: l.name, kind: listKind(l), catLabel: l.catLabel || null, catIcon: l.catIcon || null, due: l.due || null, stores: l.stores || [], shared: true, ownerId: l.ownerId, members: l.members || [], invites: l.invites || [], createdAt: l.createdAt,
    itemIds: items.filter(i => i.sl === l.id && !i.deleted).map(i => i.id) }));
  // v1.41: the 6 default shopping lists — shopping items whose `store` names them and that aren't in another list
  const inOther = new Set(priv.flatMap(l => l.itemIds || []));
  const dflt = CATS.shopping && (!kind || kind === 'shopping') ? SHOP_LISTS.map(([k, name, ic]) => ({ id: 'dl-' + k, name, icon: svgIc(ic), kind: 'shopping', dflt: true, shared: false, stores: [], createdAt: '',
    itemIds: items.filter(i => i.cat === 'shopping' && !i.deleted && !i.sl && !i.hh && i.store === name && !inOther.has(i.id)).map(i => i.id) })) : [];
  return [...dflt, ...priv, ...shared].filter(l => listHome(l) && (!kind || listHome(l) === kind)).sort((a, b) => (a.createdAt || '') < (b.createdAt || '') ? -1 : 1);
}
const listById = id => shoppingLists().find(l => l.id === id);
// hidden = a checked-off repeating item waiting for its next cycle (v1.25.5)
const listItemsOf = l => (l.shared
  ? items.filter(i => i.sl === l.id && !i.deleted)
  : (l.itemIds || []).map(byId).filter(i => i && i.cat === listKind(l) && !i.deleted)).filter(i => !hiddenNow(i));
function listProgress(l) { const its = listItemsOf(l); const done = its.filter(i => !isOpen(i)).length; return { its, done, total: its.length }; }
function addListItem(listId, itemId) {
  const l = listById(listId); if (!l) return; const it = byId(itemId); if (!it) return;
  if (l.dflt) { if (it.store !== l.name) upsertItem({ ...it, store: l.name }, { silent: true }); return; }   // v1.41
  if (l.shared) { if (it.sl === listId) return; upsertItem({ ...it, sl: listId, createdBy: it.createdBy || user?.id, movedFromPersonal: !it.sl }); }
  else { const def = items.find(i => i.id === listId && i.cat === '_list'); if (!def || (def.itemIds || []).includes(itemId)) return; upsertItem({ ...def, itemIds: [...(def.itemIds || []), itemId] }, { silent: true }); }
  const n = byId(itemId); if (l.due && n && isOpen(n) && !n.due && !n.recur) upsertItem({ ...n, due: l.due, dueFromList: l.id }, { silent: true });   // v1.55: the list's deadline
}
// v1.55: a list deadline — dates every open task in the list that has none; tasks that took the old deadline follow a change
async function setListDue(l, d) {
  const old = l.due || null; d = d || null; if (old === d) return;
  if (l.shared) await sb?.from('lists').update({ due: d }).eq('id', l.id);
  else { const def = items.find(i => i.id === l.id && i.cat === '_list'); if (def) upsertItem({ ...def, due: d }, { silent: true }); }
  for (const i of listItemsOf(l)) {
    if (!isOpen(i) || i.recur) continue;
    if (!i.due && d) upsertItem({ ...i, due: d, dueFromList: l.id }, { silent: true });
    else if (i.dueFromList === l.id && i.due === old) { const n = { ...i, due: d || '' }; if (!d) { delete n.dueFromList; n.dueTime = n.dueTime || ''; } upsertItem(n, { silent: true }); }
  }
  if (l.shared) await loadSharedLists();
}
const listDueChip = l => l.due ? dueChip(diffDays(today(), l.due)) : '';
function removeListItem(listId, itemId) {
  const l = listById(listId); if (!l) return;
  if (l.dflt) { const it = byId(itemId); if (it) upsertItem({ ...it, store: null }); return; }   // v1.41
  if (l.shared) {
    const it = byId(itemId); if (!it) return;
    // drop it from the shared list for everyone (tombstone), but keep it as a personal to-do
    const stamp = new Date(Date.now() - 3000).toISOString();
    if (sb && user) sb.from('list_items').upsert({ list_id: listId, id: itemId, updated_at: stamp, data: { id: itemId, cat: it.cat, title: it.title, deleted: true, updatedAt: stamp } }, { onConflict: 'list_id,id' }).then(() => {});
    upsertItem({ ...it, sl: null });
  } else {
    const def = items.find(i => i.id === listId && i.cat === '_list'); if (def) upsertItem({ ...def, itemIds: (def.itemIds || []).filter(x => x !== itemId) });
  }
}
function newShoppingList(name, stores, itemIds, kind = 'shopping') {
  const l = { id: 'sl-' + uid(), cat: '_list', kind, name: name.trim() || (kind === 'shopping' ? 'Shopping list' : 'List'), stores: kind === 'shopping' ? (stores || []) : [], itemIds: itemIds || [], createdAt: new Date().toISOString() };
  upsertItem(l); return l;
}

const ALL_ITEMS_MAX = 5;
const allItemsBtn = (cat, n) => n > ALL_ITEMS_MAX ? `<button class="ai-more" data-act="allitems" data-cat="${cat}">${ui.allItems?.[cat] ? 'Show less' : `Show all ${n}`}</button>` : '';
// ── v1.40: list cards, the Other lists stack, the Lists page, list pins (📌) and recent order ──────────
// Pins and "last used" times are yours (synced in prefs: listTacks = [ids], listUsed = { id: iso }).
const listTacks = () => prefs().listTacks || [];
const taskTacks = () => prefs().taskTacks || [];   // v1.47: tasks pinned to the top of their category's All items
const toggleTaskTack = id => { const t = taskTacks(), on = t.includes(id); upsertItem({ ...prefs(), taskTacks: on ? t.filter(x => x !== id) : [id, ...t].slice(0, 200) }); toast(on ? 'Unpinned' : 'Pinned'); };
const listUsedAt = id => (prefs().listUsed || {})[id] || '';
function touchList(ids) {
  ids = (Array.isArray(ids) ? ids : [ids]).filter(Boolean); if (!ids.length || items.some(i => i.demo)) return;
  const now = new Date().toISOString(), u = { ...(prefs().listUsed || {}) }; ids.forEach(id => { u[id] = now; });
  const keep = Object.keys(u).sort((a, b) => u[b].localeCompare(u[a])).slice(0, 200);
  upsertItem({ ...prefs(), listUsed: Object.fromEntries(keep.map(k => [k, u[k]])) }, { silent: true });
}
const listsOfItem = id => { const it = byId(id); return [it?.sl, ...privateListDefs().filter(l => (l.itemIds || []).includes(id)).map(l => l.id)].filter(Boolean); };
const listModifiedAt = l => listItemsOf(l).reduce((m, i) => (i.updatedAt || '') > m ? i.updatedAt : m, l.updatedAt || l.createdAt || '');
function sortedLists(kind) {
  const t = listTacks();
  return shoppingLists(kind).sort((a, b) => { const ta = t.indexOf(a.id), tb = t.indexOf(b.id);
    if ((ta >= 0) !== (tb >= 0)) return ta >= 0 ? -1 : 1;
    if (ta >= 0) return ta - tb;
    return listUsedAt(b.id).localeCompare(listUsedAt(a.id)) || listModifiedAt(b).localeCompare(listModifiedAt(a)); });
}
function toggleTack(id) {
  const p = prefs(), t = p.listTacks || [], on = t.includes(id), l = listById(id);
  upsertItem({ ...p, listTacks: on ? t.filter(x => x !== id) : [...t, id] });
  toast(on ? `Unpinned ${l?.name || 'list'}` : `📌 Pinned ${l?.name || 'list'} to the top`);
}
const TACK_IC = on => `<svg viewBox="0 0 24 24" width="20" height="20" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M9 3h6l-1 6.5 3.5 3V14h-11v-1.5L10 9.5z"/><path d="M12 14v7" fill="none"/></svg>`;
function listRing(done, total, size = 34) {
  const r = 13, C = 2 * Math.PI * r, f = total ? done / total : 0, c = total && done === total ? 'var(--ok)' : 'var(--accent)';
  return `<svg class="lring" width="${size}" height="${size}" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="${r}" fill="none" style="stroke:${c}" stroke-opacity=".18" stroke-width="4"/>${f ? `<circle cx="17" cy="17" r="${r}" fill="none" style="stroke:${c}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 17 17)"/>` : ''}</svg>`;
}
const listFaces = l => l.shared ? `<span class="faces">${(l.members || []).map(face).join('')}</span>` : '';
const listCreator = l => !l.shared ? 'you' : !l.ownerId ? '' : l.ownerId === user?.id ? 'you' : memberNameAny(l.ownerId);
const whenLabel = iso => { const d = ymd(new Date(iso)), n = diffDays(d, today()); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? parseD(d).toLocaleDateString(undefined, { weekday: 'short' }) : fmtDate(d); };
// ── v1.41: finished lists (Completed), lists you left (Shared), the list bonus ──────────────────────
const LIST_BONUS = 20;
// a list is finished when it has items and none is open; who checked what decides the bonus split
function listCompletion(l) {
  if (!l || l.dflt) return null;
  const all = listItemsOf(l), its = all.filter(i => !(isOptional(i) && isOpen(i)));   // v1.53: unchecked optional items don't hold a list open
  if (!its.length || its.some(isOpen)) return null;
  const me = user?.id || 'me', counts = {}; let lastT = '', lastBy = null;
  for (const i of its) {
    const who = l.shared ? (i.doneBy || i.createdBy || '?') : me, t = i.doneAt || i.updatedAt || '';
    counts[who] = (counts[who] || 0) + 1; if (t > lastT) { lastT = t; lastBy = who; }
  }
  return { date: lastT ? ymd(new Date(lastT)) : today(), at: lastT, counts, total: its.length, lastBy, mine: counts[me] || 0 };
}
const isListDone = l => !!listCompletion(l);
const listBonusMine = c => c && c.mine ? Math.round(LIST_BONUS * c.mine / c.total) : 0;
// lists on the category page: not finished, and default lists only while they have something in them
const activeLists = kind => sortedLists(kind).filter(l => !isListDone(l) && !(l.dflt && !listItemsOf(l).some(isOpen)));
const completedLists = kind => sortedLists(kind).filter(isListDone).sort((a, b) => (listCompletion(b).at || '').localeCompare(listCompletion(a).at || ''));
const ARCHIVE_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>';
// v1.49: Shared — shared lists from categories you don't have. Only lists (no loose tasks, no + New list).
// Each card says which category the sharer keeps it in; opening one offers to add that category.
const srcCat = l => { const k = listKind(l), b = BUILTIN_CATS[k] && k !== 'shared' ? allMyCats().find(([x]) => x === k)?.[1] || BUILTIN_CATS[k] : null;
  return { label: l.catLabel || b?.label || 'Their category', icon: l.catIcon || b?.icon || 'i:star', builtin: !!b }; };
// v1.49: opening a list in Shared asks once per category: add the sharer's category (the list moves there), or just open it
function askAddSharedCat(l, el) {
  const c = srcCat(l), owner = listCreator(l) || 'they', s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-sc="close"></div>
  <div class="action-sheet" role="dialog" aria-label="Add ${esc(c.label)}">
    <div class="as-group"><div class="as-h"><span class="sc-ic">${icHTML(c.icon)}</span><b>Add “${esc(c.label)}” to your categories?</b>${esc(owner === 'you' ? '' : owner)} keeps “${esc(l.name)}” in ${esc(c.label)}. Add the category and the list moves there.</div>
      <button class="as-btn as-blue" data-sc="add">Add ${esc(c.label)}</button><button class="as-btn as-blue" data-sc="open">Just open the list</button></div>
    <button class="as-cancel" data-sc="close">Cancel</button></div>`;
  s.classList.remove('hidden');
  const go = () => { el.dataset.go = '1'; el.click(); delete el.dataset.go; };
  s.querySelectorAll('[data-sc]').forEach(b => b.onclick = e => { e.stopPropagation(); const v = b.dataset.sc; closeSheet();
    upsertItem({ ...prefs(), sharedCatNo: [...new Set([...(prefs().sharedCatNo || []), listKind(l)])] }, { silent: true });   // v1.49: asked once per category, whatever the answer
    if (v === 'close') { render(); return; }
    if (v === 'open') { go(); return; }
    addSharedCat(l); ui.nav = 'fwd'; ui.tab = listKind(l); ui.openList = l.id; meta.tab = ui.tab; persist(); render(); window.scrollTo(0, 0); toast(`Added ${c.label}`); });
}
function addSharedCat(l) {
  const k = listKind(l), c = srcCat(l), raw = catPrefsRaw();
  if (BUILTIN_CATS[k]) { saveCatPrefs({ hidden: (raw.hidden || []).filter(x => x !== k) }); return; }
  const custom = raw.custom || [];
  if (!custom.some(x => x.id === k)) saveCatPrefs({ custom: [...custom, { id: k, label: c.label, icon: c.icon, color: CAT_COLORS[custom.length % CAT_COLORS.length], goal: 40, places: ['home'] }], order: [...allMyCats().map(([x]) => x).filter(x => x !== 'shared'), k] });
}
function sharedPage() {
  const all = activeLists('shared'), arch = completedLists('shared').length + leftCopies('shared').length;
  let h = `<p class="shared-note">Lists people shared with you from categories you don't have.</p><div class="sec-h"><span>Lists · ${all.length}</span></div>`;
  h += all.length ? `<div class="lgrid">${all.map(listGridCard).join('')}</div>` : `<p class="empty small-empty">${arch ? 'No open lists.' : 'Nothing shared with you here.'}</p>`;
  return h;
}
function listGridCard(l) {
  const { done, total } = listProgress(l), by = listCreator(l), left = total - done;
  return `<div class="lcard" role="button" tabindex="0" data-act="openlist" data-id="${l.id}">${listTacks().includes(l.id) ? `<span class="lc-tack" aria-label="Pinned">${TACK_IC(true)}</span>` : ''}
    <div class="lc-h"><span class="lc-ring">${listRing(done, total)}</span><span class="lc-nm"><b>${l.icon ? `${l.icon} ` : ''}${esc(l.name)}</b><small>${l.dflt ? `${left} to get` : total ? `${done} of ${total} done` : 'Empty'}</small></span></div>${l.due && left ? `<div class="lc-due">${listDueChip(l)}</div>` : ''}
    ${l.dflt ? '<div class="lc-by">Default list</div>' : listHome(l) === 'shared' ? `<div class="lc-src">${icHTML(srcCat(l).icon)}<span>${esc(srcCat(l).label)}</span></div>` : by ? `<div class="lc-by">Created by ${esc(by)}</div>` : ''}${l.shared ? `<div class="lc-sh">${listFaces(l)}</div>` : ''}</div>`;
}
function shoppingListsSection(kind = 'shopping') {
  const all = activeLists(kind), arch = completedLists(kind).length + leftCopies(kind).length;
  let h = `<div class="sec-h"><span>Lists${all.length ? ` · ${all.length}` : ''}</span><button class="link" data-act="newlist" data-kind="${kind}">+ New list</button></div>`;
  if (!all.length) h += `<p class="empty small-empty">${arch ? 'No open lists.' : 'No lists yet. Group tasks into lists and share with others.'}</p>`;
  else { const stack = all.length > 4, shown = stack ? all.slice(0, 3) : all;
    h += `<div class="lgrid">${shown.map(listGridCard).join('')}${stack ? `<div class="lstack" role="button" tabindex="0" data-act="alllists" data-kind="${kind}"><div class="lcard"><div class="ls-ic"><span></span><span></span><span></span></div><b class="ls-t">Other lists</b><span class="lc-by">${all.length - 3} more · see all ${all.length}</span></div></div>` : ''}</div>`; }
  return h;   // v1.44: Archived moved to the category's ⋯ menu
}
// v1.45: ⋯ → Completed tasks — a category's checked-off loose tasks, newest first; uncheck to bring one back
function viewCompleted(cat, closed) {
  const name = CATS[cat]?.label || '', list = [...closed].sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  let h = `<button class="link back" data-act="done-back">‹ ${esc(name)}</button><div class="list-detail-h"><h2>Completed · ${list.length}</h2></div>`;
  if (!list.length) return h + `<p class="empty small-empty">No completed tasks.</p>`;
  const t = today(), groups = [['Today', x => x === t], ['This week', x => x && x > addDays(t, -7)], ['Earlier', () => true]], used = new Set();
  for (const [title, test] of groups) { const g = list.filter(i => !used.has(i.id) && test((i.doneAt || '').slice(0, 10))).slice(0, 100); g.forEach(i => used.add(i.id));
    if (g.length) h += `<div class="sec-h"><span>${title}</span></div><div class="list">${g.map(i => row(i)).join('')}</div>`; }
  return h + `<p class="muted small center">Uncheck a task to move it back to ${esc(name)}.</p>`;
}
function viewArchived(cat) {
  const done = completedLists(cat), gone = leftCopies(cat), name = CATS[cat]?.label || '';
  let h = `<button class="link back" data-act="archive-back">‹ ${esc(name)}</button><div class="list-detail-h"><h2>Archived · ${done.length + gone.length}</h2></div>`;
  if (done.length) h += `<div class="sec-h"><span>Completed</span></div><div class="list">${done.map(l => { const c = listCompletion(l);
    return `<div class="lrow" role="button" tabindex="0" data-act="openlist" data-id="${l.id}"><span class="lc-ring">${listRing(c.total, c.total)}</span><span class="lc-nm"><b>${esc(l.name)}</b><small>${listFaces(l)}${c.total} of ${c.total} · done ${esc(fmtDate(c.date))}</small></span><span class="chev lr-chev">›</span></div>`; }).join('')}</div>`;
  if (gone.length) h += `<div class="sec-h"><span>Shared</span></div><div class="list">${gone.map(c => { const sn = c.snapshot || [], d = sn.filter(x => x.done).length;
    return `<div class="lrow" role="button" tabindex="0" data-act="openleft" data-id="${c.id}"><span class="lc-ring grey">${listRing(d, sn.length)}</span><span class="lc-nm"><b>${esc(c.name)}</b><small>${copyFaces(c)}${sn.length ? `${d} of ${sn.length}` : 'Empty'} · left ${esc(whenLabel(c.leftAt))}</small></span><span class="chev lr-chev">›</span></div>`; }).join('')}</div>`;
  if (!done.length && !gone.length) h += `<p class="empty small-empty">Nothing archived.</p>`;
  return h + `<p class="muted small center">Completed lists come back when you uncheck an item. Lists you left are a copy that no longer updates. Press and hold a list for more.</p>`;
}
const copyFaces = c => (c.members || []).filter(m => m.user_id !== user?.id).length ? `<span class="faces">${(c.members || []).filter(m => m.user_id !== user?.id).map(face).join('')}</span>` : '';
function viewLeftCopy(c) {
  const sn = c.snapshot || [], d = sn.filter(x => x.done).length, home = CATS[c.kind] ? c.kind : 'general';
  const it = x => `<div class="swipe ro"><div class="item ${x.done ? 'checked' : ''}"><span class="ro-dot"></span><div class="body"><div class="t">${esc(x.title)}</div>${x.byName ? `<div class="m"><span class="by">by ${esc(x.byName)}</span></div>` : ''}</div></div></div>`;
  const open = sn.filter(x => !x.done), closed = sn.filter(x => x.done);
  return listBar(home, `<button class="lv-b" data-act="leftmenu" data-id="${c.id}" aria-label="More">${MORE_IC}</button>`) + `
    <div class="ld-top"><span class="ld-ring grey">${listRing(d, sn.length, 40)}</span><div class="ld-t"><h2>${esc(c.name)}</h2><div class="ld-sub">${copyFaces(c)}<span>Shared by ${esc(c.ownerName || 'someone')}${sn.length ? ` · ${d} of ${sn.length}` : ''}</span></div></div></div>
    <div class="left-banner">You left this list ${esc(whenLabel(c.leftAt))}.<small>It's a copy now: ${esc(c.ownerName || 'their')}${c.ownerName ? '’s' : ''} changes won't show here and you can't check items off. Ask to rejoin from ⋯.</small></div>
    ${open.length ? `<div class="list">${open.map(it).join('')}</div>` : ''}${closed.length ? `<div class="store-h">Checked off · ${closed.length}</div><div class="list">${closed.map(it).join('')}</div>` : ''}${sn.length ? '' : '<p class="empty small-empty">This list was empty.</p>'}`;
}
function listRow(l) {
  const { done, total } = listProgress(l), on = listTacks().includes(l.id), when = listUsedAt(l.id) || listModifiedAt(l);
  return `<div class="lrow" role="button" tabindex="0" data-act="openlist" data-id="${l.id}"><span class="lc-ring">${listRing(done, total)}</span>
    <span class="lc-nm"><b>${l.icon ? `${l.icon} ` : ''}${esc(l.name)}</b><small>${listFaces(l)}${l.dflt ? `${total - done} to get` : total ? `${done} of ${total}` : 'Empty'}${when ? ` · ${esc(whenLabel(when))}` : ''}</small></span>
    <button class="tack ${on ? 'on' : ''}" data-act="tack" data-id="${l.id}" aria-pressed="${on}" aria-label="${on ? 'Unpin' : 'Pin'}">${TACK_IC(on)}</button></div>`;
}
function viewAllLists(cat) {
  const all = activeLists(cat), t = listTacks(), pinned = all.filter(l => t.includes(l.id)), rest = all.filter(l => !t.includes(l.id)), name = CATS[cat]?.label || '';
  let h = `<button class="link back" data-act="alllists-back">‹ ${esc(name)}</button><div class="list-detail-h"><h2>Lists · ${all.length}</h2></div>`;
  if (pinned.length) h += `<div class="sec-h"><span>Pinned</span></div><div class="list">${pinned.map(listRow).join('')}</div>`;
  h += `<div class="sec-h"><span>${pinned.length ? 'Recent' : 'All lists'}</span><button class="link" data-act="newlist" data-kind="${cat}">+ New list</button></div>`;
  h += rest.length ? `<div class="list">${rest.map(listRow).join('')}</div>` : `<p class="empty small-empty">${all.length ? 'Every list is pinned.' : 'No lists yet.'}</p>`;
  return h + `<p class="muted small center">📌 Pin a list to keep it at the top of ${esc(name)}. Others are sorted by when you last opened or changed them.</p>`;
}
function listCard(l, { pinned = false } = {}) {
  const { done, total } = listProgress(l), pct = total ? Math.round(100 * done / total) : 0;
  const stores = listKind(l) === 'shopping' ? (l.stores || []).join(' · ') : '';
  const others = l.shared ? (l.members || []).filter(m => m.user_id !== user?.id) : [];
  const who = l.shared ? `<div class="lc-stores lc-who"><span class="faces">${(l.members || []).map(face).join('')}</span>${others.length ? `Shared with ${esc(others.map(memberFirst).join(', '))}` : 'Shared'}</div>` : '';
  const home = listHome(l) || 'general', on = (prefs().pinnedListIds || []).includes(l.id);
  // v1.31.3: on Pinned the card shows its category; everywhere a ☆ pins / unpins it (the card itself opens the list)
  return `<div class="list-card ${pinned ? 'sw-item' : ''}" role="button" tabindex="0" data-act="openlist" data-id="${l.id}">
    <div class="lc-top"><b>${pinned && CATS[home] ? `${CATS[home].ic} ` : ''}${esc(l.name)}</b><span class="lc-count">${done}/${total}</span>${pinned ? '' : `<button class="lc-star ${on ? 'on' : ''}" data-act="pinlistid" data-id="${l.id}" aria-label="${on ? 'Unpin list' : 'Pin list'}">${on ? '★' : '☆'}</button>`}</div>
    ${pinned && CATS[home] ? `<div class="lc-stores">${esc(CATS[home].label)}</div>` : ''}${stores ? `<div class="lc-stores">${esc(stores)}</div>` : ''}${who}
    <div class="bar ${pct >= 100 && total ? 'done' : ''}"><i style="width:${pct}%"></i></div></div>`;
}
// v1.46: list pages get a floating bar instead of the app's title bar — a round ‹ back on the left and a pill
// with the list's actions on the right (like Gmail's message view); it stays at the top while scrolling.
const BACK_IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const MORE_IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.5" cy="12" r="1.9"/></svg>';
function listBar(home, acts) {
  const back = ui.archPage === home ? 'Archived' : ui.listsPage === home ? 'Lists' : CATS[home]?.label || '';
  return `<div class="lv-bar"><button class="lv-back" data-act="backlist" aria-label="Back to ${esc(back)}">${BACK_IC}</button><div class="lv-pill">${acts}</div></div>`;
}
function listDetailView(l) {
  // v1.40: ring + sharing next to the title; ⋯ opens List settings (name, stores, people); no bar or share link at the bottom
  const { its, done, total } = listProgress(l), kind = listKind(l), home = listHome(l) || 'general', by = listCreator(l);
  const fav = (prefs().pinnedListIds || []).includes(l.id), tack = listTacks().includes(l.id), stores = '';   // v1.41: no store chips (default lists replace them)
  const acts = `<button class="lv-b tack-btn ${tack ? 'on' : ''}" data-act="tack" data-id="${l.id}" aria-pressed="${tack}" aria-label="${tack ? 'Unpin' : 'Pin'}">${TACK_IC(tack)}</button>`
    + `<button class="lv-b" data-act="listmenu" data-id="${l.id}" aria-label="More" aria-haspopup="menu">${MORE_IC}</button>`;   // v1.54: ★ moved into ⋯
  let h = listBar(home, acts) + `<div class="ld-top"><span class="ld-ring">${listRing(done, total, 40)}</span><div class="ld-t"><h2>${l.icon ? `${l.icon} ` : ''}${esc(l.name)}</h2>
      ${l.shared ? `<div class="ld-sub">${listFaces(l)}${by ? `<span>Created by ${esc(by)}</span>` : ''}</div>` : ''}${l.due && its.some(isOpen) ? `<div class="ld-sub ld-due">${listDueChip(l)}<span>List deadline</span></div>` : ''}</div></div>
    <div class="sec-h"><span>Items${total ? ` · ${done} of ${total} done` : ''}</span></div>`;   // v1.46: no "+ Add items" — the + adds to this list
  if (!its.length) return h + `<p class="empty small-empty">No items yet. Tap + to add one.</p>`;
  const open = its.filter(isOpen), closed = its.filter(i => !isOpen(i));
  if (open.length) h += `<div class="list">${open.sort(cmp).map(i => row(i, { inList: l.id })).join('')}</div>`;   // v1.41: no store groups
  if (closed.length) h += `<div class="store-h">Checked off · ${closed.length}</div><div class="list">${closed.map(i => row(i, { inList: l.id })).join('')}</div>`;
  return h;
}
function listShareLink(l) {
  if (!user) return `<button class="share-link" data-act="list-share" data-id="${l.id}">👥 Sign in to share this list</button>`;
  if (!l.shared) return `<button class="share-link" data-act="list-share" data-id="${l.id}">👥 Share this list</button>`;
  const others = (l.members || []).filter(m => m.user_id !== user.id);
  const who = others.length ? `Shared with ${others.map(memberFirst).join(', ')}` : ((l.invites || []).length ? 'Invite pending' : 'Shared');
  return `<button class="share-link" data-act="list-share" data-id="${l.id}"><span class="faces">${(l.members || []).map(face).join('')}</span>${esc(who)} · <u>Manage</u></button>`;
}
// v1.40: one List settings sheet (⋯ on a list) — name, stores, people, invites, leave / delete. Replaces Edit list + Share.
function openListShareSheet(list) { openListSettings(list); }
function openListSettings(list) {
  if (!list) return;
  const kind = listKind(list), shop = false;   // v1.41: no store chips — the default shopping lists replace them
  const st = { name: list.name, due: list.due || '', stores: new Set(list.stores || []), newstore: '', sel: new Set(), email: '', removing: null, adding: false };
  const keep = f => { st.name = f.lname.value; st.due = f.ldue.value; st.email = f.email ? f.email.value : st.email; if (f.newstore) st.newstore = f.newstore.value; };
  const draw = () => {
    const known = user ? knownCollaborators() : [], members = list.shared ? (list.members || []) : [];
    const memberIds = new Set(members.map(m => m.user_id)), invites = list.shared ? (list.invites || []) : [];
    const shareable = known.filter(c => !memberIds.has(c.id)), isOwner = !list.shared || list.ownerId === user?.id;
    const avSm = uid => (a => `<span class="av-sm" style="background:${a.bg}">${avInner(a)}</span>`)(lookOf(uid));
    const stores = [...new Set([...storesInUse(), ...st.stores])];
    const people = list.shared ? members.map(m => { const me = m.user_id === user?.id;
        return `<div class="lm-row"><button type="button" class="member-chip" data-member="${m.user_id}">${avSm(m.user_id)}<span>${esc(m.name || m.email || 'Someone')}${me ? ' <i class="muted">(you)</i>' : ''}</span></button>${m.user_id === list.ownerId ? '<small>Created the list</small>' : ''}${st.removing === m.user_id && !me && isOwner ? `<button type="button" class="danger-sm" data-removemember="${m.user_id}">Remove</button>` : ''}</div>`; }).join('')
      : user ? `<div class="lm-row">${avSm(user.id)}<span>${esc(profileName() || 'You')} <i class="muted">(you)</i></span></div>` : '';
    const s = $('#sheet');
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <form class="panel" id="listSettings">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>List settings</b><button class="link strong">Save</button></div>
      <label>Name<input name="lname" required value="${esc(st.name)}" autocomplete="off"></label>
      <label>Deadline<input name="ldue" type="date" value="${esc(st.due || '')}"><span class="auto-hint">Tasks in the list without a date get this one</span></label>
      ${shop ? `<div><div class="label">Stores (optional)</div><div class="chips">${stores.map(x => `<button type="button" class="pill ${st.stores.has(x) ? 'on' : ''}" data-store="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
        <label>Add a store<input name="newstore" placeholder="e.g. Target" autocomplete="off" value="${esc(st.newstore)}"></label>` : ''}
      <div class="label lm-label">People</div>
      ${user ? `<div class="lm-sec">${people}
        ${shareable.length ? `<button type="button" class="lm-row lm-add" data-addpeople>＋ Add people</button>` : ''}
        ${st.adding && shareable.length ? `<div class="avatar-grid lm-grid">${shareable.map(c => `<button type="button" class="avatar-pick ${st.sel.has(c.id) ? 'on' : ''}" data-sel="${c.id}">${(a => `<span class="av-big" style="background:${a.bg}">${avInner(a)}</span>`)(lookOf(c.id))}<span class="av-name">${esc(memberFirstName(c))}</span></button>`).join('')}</div>` : ''}</div>
      <label>Invite by email<input name="email" type="email" placeholder="their@email.com" autocapitalize="off" autocomplete="off" value="${esc(st.email)}"></label>
      ${invites.length ? `<div class="label">Pending</div><div class="list">${invites.map(i => `<div class="log-row"><span>✉️ ${esc(i.email)}</span><button type="button" class="link" data-act="list-invite-cancel" data-list="${list.id}" data-id="${i.id}">Cancel</button></div>`).join('')}</div>` : ''}
      <p class="muted small">Everyone here sees and checks off this list together. Open an item to assign it.</p>`
      : `<p class="muted small">Sign in (Settings → Account) to share this list.</p>`}
      ${listHome(list) === 'shared' ? `<button type="button" class="btn-wide" data-act="list-addcat" data-id="${list.id}"><span>+ Add</span><span class="addcat-ic">${icHTML(srcCat(list).icon)}</span><span>${esc(srcCat(list).label)}</span></button>` : ''}
      <button type="button" class="btn-wide" data-act="list-clone" data-id="${list.id}">${CLONE_IC}<span>Clone</span></button>
      ${listHome(list) === 'shared' ? '' : `<button type="button" class="btn-wide" data-act="list-move" data-id="${list.id}">${MOVE_IC}<span>Move to another category</span></button>`}
      <button type="button" class="btn-wide" data-act="list-reset" data-id="${list.id}">${RESET_IC}<span>Reset (uncheck all)</span></button>
      ${list.shared ? '' : `<button type="button" class="btn-wide" data-act="list-clear" data-id="${list.id}">${CLEAR_IC}<span>Clear list</span></button>`}
      ${list.shared ? (list.ownerId && list.ownerId !== user?.id ? `<button type="button" class="danger" data-act="list-leave" data-id="${list.id}">Leave shared list</button>` : '') : `<button type="button" class="danger" data-act="deletelist" data-id="${list.id}">Delete list</button>`}
    </form>`;
    s.classList.remove('hidden');
    const f = $('#listSettings');
    f.querySelectorAll('[data-store]').forEach(b => b.onclick = () => { keep(f); const v = b.dataset.store; st.stores.has(v) ? st.stores.delete(v) : st.stores.add(v); draw(); });
    f.querySelector('[data-addpeople]')?.addEventListener('click', () => { keep(f); st.adding = !st.adding; draw(); });
    f.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { keep(f); const id = b.dataset.sel; st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id); draw(); });
    f.querySelectorAll('[data-member]').forEach(b => b.onclick = () => { const uid = b.dataset.member; if (uid === user?.id || !isOwner) return; keep(f); st.removing = st.removing === uid ? null : uid; draw(); });
    f.querySelectorAll('[data-removemember]').forEach(b => b.onclick = () => removeListMember(list.id, b.dataset.removemember));
    f.onsubmit = async e => {
      e.preventDefault(); keep(f);
      const name = st.name.trim() || list.name, stores = [...st.stores], ns = (st.newstore || '').trim(); if (ns && !stores.includes(ns)) stores.push(ns);
      const changed = name !== list.name || (shop && JSON.stringify(stores) !== JSON.stringify(list.stores || []));
      closeSheet();
      if ((st.due || null) !== (list.due || null)) { await setListDue(list, st.due); if (!changed && !st.sel.size && !(st.email || '').trim()) { render(); toast(st.due ? `Deadline set · ${fmtDate(st.due)}` : 'Deadline removed'); return; } }
      if (changed) {
        if (list.shared) { await sb?.from('lists').update({ name, stores }).eq('id', list.id); await loadSharedLists(); }
        else { const def = items.find(i => i.id === list.id && i.cat === '_list'); if (def) upsertItem({ ...def, name, stores: shop ? stores : (def.stores || []) }, { silent: true }); }
      }
      const email = (st.email || '').trim();
      if (st.sel.size || email) await shareList(listById(list.id) || { ...list, name, stores }, [...st.sel], email ? [email] : []);
      else { render(); if (changed) toast('List saved'); }
    };
  };
  draw();
}
async function removeListMember(listId, uid) {
  const { error } = await sb.from('list_members').delete().eq('list_id', listId).eq('user_id', uid);
  if (error) { toast('Couldn\'t remove: ' + error.message); return; }
  await loadSharedLists(); render(); openListSettings(listById(listId)); toast('Removed from list');
}
function openListSheet(existing, kindArg) {
  const l = existing, stores = storesInUse(), kind = l ? listKind(l) : (kindArg || 'shopping'), shop = false;   // v1.41: no store chips on lists
  const sel = new Set(l ? (l.stores || []) : []);
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <form class="panel" id="listForm">
    <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>${l ? 'Edit list' : shop ? 'New shopping list' : `New ${CATS[kind] ? CATS[kind].label : ''} list`}</b><button class="link strong">${l ? 'Save' : 'Create'}</button></div>
    <label>Name<input name="name" required value="${esc(l ? l.name : '')}" placeholder="${shop ? 'e.g. Costco run' : kind === 'household' ? 'e.g. Our home' : kind === 'gym' ? 'e.g. Push day' : 'e.g. Japan trip'}" autocomplete="off"></label>
    ${shop ? `<div><div class="label">Stores (optional)</div><div class="chips">${stores.map(st => `<label class="pill check-pill"><input type="checkbox" name="stores" value="${esc(st)}" ${sel.has(st) ? 'checked' : ''}>${esc(st)}</label>`).join('')}</div></div>
    <label>Add a store<input name="newstore" placeholder="e.g. Target" autocomplete="off"></label>` : ''}
    ${l ? '<button type="button" class="danger" data-act="deletelist" data-id="' + l.id + '">Delete list</button>' : ''}
  </form>`;
  s.classList.remove('hidden');
  const f = $('#listForm');
  f.onsubmit = e => {
    e.preventDefault();
    const stores = [...f.querySelectorAll('input[name=stores]:checked')].map(x => x.value);
    const ns = f.newstore?.value.trim(); if (ns && !stores.includes(ns)) stores.push(ns);
    if (l) { closeSheet(); if (l.shared) { sb?.from('lists').update({ name: f.name.value.trim() || l.name, stores }).eq('id', l.id).then(() => loadSharedLists().then(render)); } else upsertItem({ ...items.find(i => i.id === l.id), name: f.name.value.trim() || l.name, stores }); }
    else { closeSheet(); const nl = newShoppingList(f.name.value, stores, [], kind); ui.openList = nl.id; render(); }
  };
  if (!l) setTimeout(() => f.name.focus(), 50);
}
// v1.45: shopping suggestions from past items — "mi" → Milk · Groceries ×2 (most used first; usual list and quantity)
function shopSuggest(q, n = 3) {
  q = q.trim().toLowerCase(); if (q.length < 2) return [];
  const by = new Map();
  for (const i of items) {
    if (i.cat !== 'shopping' || !i.title || i.demo) continue;
    const key = i.title.trim().toLowerCase(), words = key.split(/\s+/);
    if (!(key.startsWith(q) || words.some(w => w.startsWith(q))) || key === q) continue;
    const g = by.get(key) || { title: i.title.trim(), n: 0, last: '', stores: {}, open: null };
    g.n++; const at = i.doneAt || i.updatedAt || i.createdAt || ''; if (at > g.last) { g.last = at; g.title = i.title.trim(); }
    if (i.store) g.stores[i.store] = (g.stores[i.store] || 0) + 1;
    if (!i.deleted && isOpen(i)) g.open = i;
    by.set(key, g);
  }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return [...by.values()].map(g => ({ title: g.title, store: top(g.stores), open: g.open, n: g.n, last: g.last }))
    .sort((a, b) => (!!a.open - !!b.open) || b.n - a.n || b.last.localeCompare(a.last)).slice(0, n);
}
const suggHTML = list => list.map((x, k) => `<button type="button" class="sugg-b ${x.open ? 'on-list' : ''}" data-sugg="${k}"><b>${esc(x.title)}</b>${x.store ? `<span>· ${esc(x.store)}</span>` : ''}${x.open ? '<i>On your list</i>' : ''}</button>`).join('');
function openAddToListSheet(l) {
  const inList = new Set(listItemsOf(l).map(i => i.id));
  const kind = listKind(l);
  const pickable = items.filter(i => i.cat === kind && !i.deleted && isOpen(i) && !hiddenNow(i) && !inList.has(i.id) && !(l.shared && i.sl && i.sl !== l.id) && !i.hh);
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <form class="panel" id="addToList">
    <div class="panel-h"><button type="button" class="link" data-act="close">Done</button><b>Add to ${esc(l.name)}</b><span></span></div>
    <label>New item<div class="quick-add-row"><input name="newitem" placeholder="${kind === 'shopping' ? 'e.g. Paper towels' : kind === 'household' ? 'e.g. Clean the bathroom' : 'e.g. Book flights'}" autocomplete="off" enterkeyhint="done"><button type="submit" class="add">Add</button></div></label>
    ${pickable.length ? `<div class="label">Existing todos</div><div class="list">${pickable.map(i => `<div class="pick-row"><span>${esc(i.title)}${i.store ? ` <i class="muted">· ${esc(i.store)}</i>` : ''}</span><button type="button" class="pick-add" data-add="${i.id}" aria-label="Add">+</button></div>`).join('')}</div>` : ''}
  </form>`;
  s.classList.remove('hidden');
  const f = $('#addToList');
  if (kind === 'shopping') {   // v1.45: suggestions from past items
    const row = f.querySelector('.quick-add-row').closest('label'); const box = document.createElement('div'); box.className = 'sugg hidden'; row.after(box);
    let sg = []; f.newitem.addEventListener('input', () => { sg = shopSuggest(f.newitem.value).filter(x => !x.open || !inList.has(x.open.id)); box.classList.toggle('hidden', !sg.length); box.innerHTML = suggHTML(sg);
      box.querySelectorAll('[data-sugg]').forEach(b => b.onclick = () => { const x = sg[+b.dataset.sugg]; if (!x) return; touchList(l.id);
        if (x.open) addListItem(l.id, x.open.id);
        else { const it = newItem(kind, x.title, { store: l.dflt ? l.name : (x.store || shopListFor(x.title) || null) }); upsertItem(it, { silent: true }); addListItem(l.id, it.id); }
        render(); openAddToListSheet(listById(l.id)); setTimeout(() => $('#addToList [name=newitem]')?.focus(), 0); }); });
  }
  f.onsubmit = e => {
    e.preventDefault(); const t = f.newitem.value.trim(); if (!t) return;
    const norm = s => s.trim().toLowerCase().replace(/s$/, '');
    // reuse an existing open to-do of the same name so the item links across lists (check once = checked everywhere)
    let existing = items.find(i => i.cat === kind && !i.deleted && isOpen(i) && norm(i.title) === norm(t));
    if (existing && l.shared && existing.sl && existing.sl !== l.id) existing = null;  // can't live in two shared lists
    touchList(l.id);
    if (existing) addListItem(l.id, existing.id);
    else { const it = newItem(kind, t, kind === 'shopping' ? { store: l.dflt ? l.name : (shopListFor(t) || null) } : {}); upsertItem(it, { silent: true }); addListItem(l.id, it.id); }
    f.newitem.value = ''; render(); openAddToListSheet(listById(l.id)); setTimeout(() => $('#addToList [name=newitem]')?.focus(), 0);
  };
  f.querySelectorAll('[data-add]').forEach(btn => btn.onclick = () => { addListItem(l.id, btn.dataset.add); render(); openAddToListSheet(listById(l.id)); });
}


// ── Home (v1.27.2 / v1.27.3 / v1.27.6) ──────────────────────────────────────
const othersShared = i => (i.hh || i.sl) && i.assignee && i.assignee !== user?.id;   // someone else's shared task
const mineShared = i => !!i.sl && i.assignee === user?.id;
// due-date reason chip, colored by how close the deadline is
function dueReason(i) {
  const du = daysUntil(i); if (du === null || i.cat === 'daily') return null;
  if (du < 0) return ['from', fromLabel(du)];
  if (du === 0) return ['d0', 'Due today'];
  if (du === 1) return ['d1', 'Due tomorrow'];
  if (du <= 6) return ['d3', `Due ${parseD(i.due).toLocaleDateString(undefined, { weekday: 'short' })}`];
  return ['dl', `Due ${fmtDate(i.due)}`];
}
// how much a task deserves attention right now, and why (assigned to you weighs most)
function recommend(i, behind, place) {
  const du = daysUntil(i), why = []; let s = 0;
  if (du !== null && i.cat !== 'daily') s += du < 0 ? 60 + Math.min(-du, 10) * 2 : du === 0 ? 40 : du === 1 ? 22 : du <= 3 ? 12 : du <= 7 ? 5 : 0;
  else if (du === null && i.cat !== 'daily') s += 12;   // v1.30.4: no deadline ≈ due in a few days
  if (mineShared(i)) { s += 35; why.push(['me', 'Assigned to you']); }
  const dr = dueReason(i); if (dr) why.push(dr);
  if (behind?.has(i.cat)) { s += 12; why.push(['cu', 'Catch up']); }   // v1.44: no ring name
  s += ({ high: 30, medium: 15, low: 5 })[i.priority] || 0;
  if (i.priority === 'high') why.push(['hp', 'High priority']);
  if (i.cat === 'daily') s += 18;
  if (i.pinned) s += 8;
  if (place?.match(i)) s += 25;
  const far = du !== null && du > 7 && i.cat !== 'daily';   // v1.30.4: due more than a week out → always at the bottom
  if (isOptional(i)) return { s: s - 100, why: why.filter(w => w[0] !== 'from'), far: true };   // v1.53: optional tasks sit at the bottom
  return { s, why, far };
}
const suggestScore = i => recommend(i, null, null).s;
const notNowToday = id => (meta.notNow || {})[id] === today();
function suggestionsFor(where) {
  const c = CONTEXTS.find(x => x.id === where) || CONTEXTS[0];
  return items.filter(i => isOpen(i) && !hiddenNow(i) && CATS[i.cat] && !i.deleted && !othersShared(i)
      && !(i.recur && i.cat !== 'daily' && daysUntil(i) !== null && daysUntil(i) > 2) // repeating chore not due yet
      && (where === 'store' ? true : i.cat !== 'shopping')                    // shopping only when at a store
      && (!c.match || c.match(i)))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || suggestScore(b) - suggestScore(a) || cmp(a, b));
}
// ⏰ Due now: overdue, due today, or due tomorrow morning. No points talk here (v1.27.6)
function attention() {
  const t = today(), tm = addDays(t, 1);
  const open = items.filter(i => isOpen(i) && !hiddenNow(i) && CATS[i.cat] && i.cat !== 'daily' && !othersShared(i) && i.due && !isOptional(i));   // v1.53: optional tasks aren't "due"
  const overdue = open.filter(i => i.due < t).sort(cmp), dueToday = open.filter(i => i.due === t).sort(cmp);
  const morning = open.filter(i => i.due === tm && i.dueTime && i.dueTime <= '12:00').sort(cmp);
  return { overdue, today: dueToday, morning, all: [...overdue, ...dueToday, ...morning] };
}
function alertArea() {
  const a = attention(); if (!a.all.length) return '';
  const showAll = ui.showAlerts, list = showAll ? a.all : a.all.slice(0, 4);
  return `<div class="alert-area"><div class="alert-h"><span>Due</span></div>
    <div class="list">${list.map(i => row(i, { showCat: true })).join('')}</div>
    ${a.all.length > 4 ? `<button class="link alert-more" data-act="alertsall">${showAll ? 'Show less' : `Show all ${a.all.length}`}</button>` : ''}</div>`;
}
// compact rings card → Activity (no points)
function ringsHome(st) {
  const big = st.filter(r => r.on).slice(0, 4); if (!big.length) return '';
  const left = diffDays(today(), spanOf('week', today()).end);
  return `<button class="ring-compact" data-tab="score" aria-label="Open Activity">${ringsSVG(big, 52, 6, 1.5)}
    <div class="rc-txt"><b>This week · ${left ? `${left} day${left === 1 ? '' : 's'} left` : 'last day'}</b>
    <div class="rc-dots">${big.map(r => `<span><i style="background:${r.color}"></i>${esc(r.name)}${r.status === 'done' ? ' ✓' : ''}</span>`).join('')}</div></div><span class="chev">›</span></button>`;
}
// Catch up: up to 3 categories behind on this week's goal (gentle, no points)
function catchUp(st) {
  const b = st.filter(r => r.on && r.status === 'behind').sort((x, y) => x.pts / x.goalSpan - y.pts / y.goalSpan).slice(0, 3);
  if (!b.length) return '';
  return `<div class="catchup"><div class="cu-h">Catch up</div>${b.map(r => `<button class="cu-row" data-act="catpage" data-cat="${r.id}">${ringsSVG([r], 28, 4.5, 0)}
    <span class="cu-n">${ricon(r)} ${esc(r.name)}</span><span class="cu-m">${Math.round(100 * r.pts / r.goalSpan)}% this week · ${r.left ? `${r.left} day${r.left === 1 ? '' : 's'} left` : 'last day'}</span><span class="chev">›</span></button>`).join('')}</div>`;
}
function placePill() {
  const c = CONTEXTS.find(x => x.id === ui.where) || CONTEXTS[0];
  return `<button class="place-pill" data-act="placepick"><span class="pp-ic pp-${c.id}" style="background:${c.grad}"><span>${c.icon}</span></span>${esc(c.pill)}<span class="car">▾</span></button>`;
}
// "Still at the gym?" an hour after picking a place; stays until answered
function placePrompt() {
  const c = CONTEXTS.find(x => x.id === ui.where);
  if (!c || c.id === 'all' || !meta.whereAt || Date.now() - meta.whereAt < PLACE_CHECK_MS) return '';
  if (!meta.promptShownAt) { meta.promptShownAt = Date.now(); persist(); }
  return `<div class="place-q"><b>${esc(c.q)}</b><p>Your tasks are sorted for ${esc(c.for)}</p>
    <div class="pq-btns"><button class="pq-yes" data-act="placeyes">Yes</button><button data-act="placeno">No</button></div></div>`;
}
function setPlace(id, { undo = true } = {}) {
  const prev = ui.where; ui.where = id; meta.where = id; meta.whereAt = Date.now(); delete meta.promptShownAt; meta.greet = null; ui.recMore = {};
  persist(); render(); window.scrollTo(0, 0);
  const c = CONTEXTS.find(x => x.id === id);
  if (undo && prev !== id) toast(`Switched to ${c.label}`, () => setPlace(prev, { undo: false }));
}
function openPlacePicker(fromPrompt) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-pp="close"></div>
  <div class="panel place-sheet" role="dialog" aria-label="Where are you?"><h4>${fromPrompt ? 'Where are you now?' : 'Where are you?'}</h4>
    <p class="muted small center pp-sub">Choose a location to get relevant task recommendations</p>
    <div class="place-opts">${CONTEXTS.map(c => { const was = fromPrompt && c.id === ui.where, on = !fromPrompt && c.id === ui.where;
      return `<button class="place-opt ${on ? 'on' : ''} ${was ? 'was' : ''}" ${was ? 'disabled' : ''} data-pp="${c.id}"><span class="po-ic" style="background:${c.grad}">${c.icon}</span><span class="po-t"><b>${esc(c.label)}</b><small>${was ? 'You were here' : esc(c.sub)}</small></span></button>`; }).join('')}</div></div>`;
  s.classList.remove('hidden');
  s.querySelectorAll('[data-pp]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const v = b.dataset.pp; closeSheet();
    if (v === 'close') { if (fromPrompt) { meta.whereAt = Date.now(); delete meta.promptShownAt; persist(); } render(); return; }
    if (v === ui.where) { meta.whereAt = Date.now(); delete meta.promptShownAt; persist(); render(); return; }
    setPlace(v);
  });
}
// v1.55: a list in Recommended — its ring, name, why, and its category; tap opens it
function listRecRow(x) {
  const l = x.list, { done, total } = listProgress(l), kind = listKind(l), c = CATS[kind] || srcCat(l);
  const chips = x.why.map(([k, t]) => `<span class="rchip r-${k}">${esc(t)}</span>`).join('');
  return `<div class="swipe ro"><div class="item rec-list ${x.pri ? 'p-' + x.pri : ''}" data-id="${l.id}">
    <span class="lc-ring">${listRing(done, total, 28)}</span>
    <div class="body" data-act="openlist" data-id="${l.id}" role="button" tabindex="0"><div class="t">${esc(l.name)}</div>
      <div class="m">${chips}<span class="rlst">${x.open.length} to do · ${done} of ${total}</span><span class="rcat">${c?.ic || icHTML(c?.icon || '')}</span></div></div>
    <button class="notnow" data-act="notnow">Not now</button></div></div>`;
}
function recSection(title, list, key) {
  if (!list.length) return '';
  const more = ui.recMore?.[key], shown = list.slice(0, more ? 30 : 3);
  return `<div class="rec-card"><div class="rec-h"><span>${esc(title)}</span><span class="sec-count">${list.length}</span></div>
    <div class="list">${shown.map(x => x.list ? listRecRow(x) : row(x.i, { rec: x.why })).join('')}</div>
    ${list.length > 3 ? `<button class="link rec-more" data-act="recmore" data-k="${key}">${more ? 'Show less' : `Show ${Math.min(list.length, 30) - 3} more`}</button>` : ''}</div>`;
}
// ── Productive hours + Do Not Disturb (v1.34.4, reworked v1.38.2) ──────────
// Synced prefs `quiet` = { auto (Productive hours on), per: 'daily' | 'each', from, to,
//   days: { 0–6: { on, from, to } }, override: { on, until } }. Old `manual: true` reads as an override with no end.
// With Productive hours on, DnD is on outside the day's hours (a day switched off = DnD all day; times may run past
// midnight). Flipping the switch yourself sets an override that lasts until the schedule's next change.
// The send-reminders function applies the same rules.
const QUIET_DEFAULT = { auto: true, per: 'daily', from: '09:00', to: '21:00' };
const quietPrefs = () => ({ ...QUIET_DEFAULT, ...(prefs().quiet || {}) });
const nowHM = () => new Date().toTimeString().slice(0, 5);
const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayCfg = (q, wd) => q.per === 'each' ? { on: true, from: q.from, to: q.to, ...((q.days || {})[wd] || {}) } : { on: true, from: q.from, to: q.to };
// is it DnD time by the schedule, on weekday wd at "HH:MM"?
function schedDndAt(q, wd, hm) {
  if (!q.auto) return false;
  const prev = dayCfg(q, (wd + 6) % 7);
  if (prev.on && prev.from > prev.to && hm < prev.to) return false;   // yesterday's hours run past midnight
  const c = dayCfg(q, wd);
  if (!c.on) return true;
  return c.from <= c.to ? !(hm >= c.from && hm < c.to) : !(hm >= c.from);
}
const schedDnd = (q, d = new Date()) => schedDndAt(q, d.getDay(), d.toTimeString().slice(0, 5));
// the next minute the schedule flips (ISO), or null
function nextChange(q, start = new Date()) {
  const s0 = schedDnd(q, start), d = new Date(start); d.setSeconds(0, 0);
  for (let i = 0; i < 8 * 1440; i++) { d.setMinutes(d.getMinutes() + 1); if (schedDnd(q, d) !== s0) return d.toISOString(); }
  return null;
}
const dndOverride = q => q.override || (q.manual ? { on: true, until: null } : null);
function inDnd(d = new Date()) {
  const q = quietPrefs(), o = dndOverride(q);
  if (o && (!o.until || d.toISOString() < o.until)) return !!o.on;
  return schedDnd(q, d);
}
const outsideHours = () => schedDnd(quietPrefs());
const fmtHM = t => fmtTime(t).replace(/(am|pm)$/, m => ' ' + m.toUpperCase());
function saveQuiet(patch) { const q = { ...quietPrefs(), ...patch }; if (q.manual && !('override' in patch) && !q.override) q.override = { on: true, until: null }; delete q.manual; upsertItem({ ...prefs(), quiet: q }); }
function toggleDnd() {
  const q = quietPrefs(), on = !inDnd();
  saveQuiet({ override: { on, until: q.auto ? nextChange(q) : null } });
  toast(on ? 'Do Not Disturb is on' : 'Do Not Disturb is off');
}
// when Do Not Disturb ends next, in words: "9 AM" today, "Mon 9 AM" later
function dndEndsLabel() {
  const q = quietPrefs(), o = dndOverride(q), now = new Date();
  const iso = o && (!o.until || now.toISOString() < o.until) ? o.until : nextChange(q);
  if (!iso) return null;
  const d = new Date(iso), t = fmtHM(d.toTimeString().slice(0, 5));
  return ymd(d) === today() ? t : ymd(d) === addDays(today(), 1) ? t : `${WD_SHORT[d.getDay()]} ${t}`;
}
const MOON_IC = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M20.2 15.1A8.6 8.6 0 0 1 8.9 3.8a.6.6 0 0 0-.8-.7A9.6 9.6 0 1 0 20.9 15.9a.6.6 0 0 0-.7-.8Z"/></svg>';
function quietHome() {
  const q = quietPrefs(), o = dndOverride(q), byHand = !!(o && o.on && (!o.until || new Date().toISOString() < o.until));
  const ends = dndEndsLabel();
  const done = (completionsByDay()[today()] || []).filter(c => !c.bonus).slice(0, 12);
  return `<div class="card quiet-card" data-act="open-dnd" role="button" tabindex="0"><span class="qc-chev" aria-hidden="true">›</span><div class="qc-moon">${MOON_IC}</div><h3>${byHand ? 'Do Not Disturb is on' : 'Outside your productive hours'}</h3>
    <p class="muted">${byHand ? `No recommendations or reminders${ends ? ` until ${esc(ends)}` : ' for now'}. You can turn it off in Settings.` : `No recommendations until ${esc(ends || fmtHM(q.from))}. Enjoy your ${nowHM() < '12:00' ? 'morning' : 'evening'}.`}</p></div>`
    + (done.length ? `<div class="sec-h"><span>Done today</span></div><div class="list">${done.map(c => `<div class="log-row"><span>${CATS[c.cat]?.icon || ''} ${esc(c.title)}</span><b class="ok-tick">✓</b></div>`).join('')}</div>` : '');
}
// v1.39: the after-hours / DnD card on Home opens Settings at the Do Not Disturb card, which glows briefly
function openDndSettings() {
  ui.tab = 'settings'; ui.drawer = false; ui.openList = null; ui.catPage = null; meta.tab = ui.tab; persist(); render();
  const c = document.querySelector('.dnd-card'); if (!c) return;
  const top = c.getBoundingClientRect().top + window.scrollY - (document.querySelector('header')?.offsetHeight || 60) - 12;
  window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  c.classList.add('dnd-glow'); setTimeout(() => c.classList.remove('dnd-glow'), 1600);
}
function dndCard() {
  const q = quietPrefs(), on = inDnd();
  const times = (act, c, wd) => `<input type="time" data-act="${act}-from" ${wd !== undefined ? `data-wd="${wd}"` : ''} value="${esc(c.from)}" aria-label="From"><input type="time" data-act="${act}-to" ${wd !== undefined ? `data-wd="${wd}"` : ''} value="${esc(c.to)}" aria-label="To">`;
  let h = `<div class="card dnd-card"><h3><span class="dnd-ic">${MOON_IC}</span><span class="dnd-title">Do Not Disturb</span><button class="rg-tog ${on ? 'on' : ''}" data-act="dnd-toggle" aria-label="Do Not Disturb"></button></h3>
    <p class="muted small">No reminders or notifications on your devices, and Today won't recommend tasks. Notifications can be seen in the notifications page.</p>
    <div class="dnd-row"><b>Productive hours</b><button class="rg-tog ${q.auto ? 'on' : ''}" data-act="dnd-auto" aria-label="Productive hours"></button></div>`;
  if (q.auto) {
    h += `<p class="muted small">Do Not Disturb turns on outside these hours and off inside them. You can still flip it yourself; it switches back at the next change.</p>
      <div class="seg3 seg2 dnd-seg" role="tablist"><button class="${q.per !== 'each' ? 'on' : ''}" data-act="dnd-per" data-v="daily">Every day</button><button class="${q.per === 'each' ? 'on' : ''}" data-act="dnd-per" data-v="each">Each day</button></div>`;
    if (q.per !== 'each') h += `<div class="dnd-times"><label>From<input type="time" data-act="dnd-from" value="${esc(q.from)}"></label><label>To<input type="time" data-act="dnd-to" value="${esc(q.to)}"></label></div>`;
    else h += `<div class="dnd-days">${[1, 2, 3, 4, 5, 6, 0].map(wd => { const c = dayCfg(q, wd);
      return `<div class="dnd-day ${c.on ? '' : 'off'}"><b>${WD_SHORT[wd]}</b>${c.on ? times('dnd-day', c, wd) : '<small>Rest day · Do Not Disturb all day</small>'}<button class="rg-tog ${c.on ? 'on' : ''}" data-act="dnd-day-on" data-wd="${wd}" aria-label="${WD_SHORT[wd]} productive hours"></button></div>`; }).join('')}</div>`;
  }
  return h + '</div>';
}
function viewNow() {
  let st = []; try { st = ringStats('week'); } catch {}
  if (inDnd()) return placePill() + ringsHome(st) + quietHome();
  const behind = new Map(st.filter(r => r.status === 'behind').flatMap(r => r.cats.map(c => [c, r.name])));   // v1.31.4: category → its ring
  const where = ui.where, c = CONTEXTS.find(x => x.id === where) || CONTEXTS[0];
  if (meta.notNow) { const t = today(); for (const k in meta.notNow) if (meta.notNow[k] !== t) delete meta.notNow[k]; }
  let h = placePill() + placePrompt() + ringsHome(st) + alertArea();
  // v1.25.8: tasks with "Notify me" show in Coming up from their notify date until due
  const alerted = new Set(attention().all.map(i => i.id));
  const coming = items.filter(i => isComingUp(i) && CATS[i.cat] && !alerted.has(i.id) && !othersShared(i)).sort(cmp);
  if (coming.length) h += `<div class="coming-area"><div class="coming-h"><span>🔔 Coming up</span><span class="alert-count">${coming.length}</span></div>
    <div class="list">${coming.map(i => row(i, { showCat: true, dueIn: true })).join('')}</div></div>`;
  if (where === 'store') return h + storeSuggestions() + catchUp(st);
  const skip = new Set([...alerted, ...coming.map(i => i.id)]);
  const place = where === 'all' ? null : c;
  const ok = i => isOpen(i) && !hiddenNow(i) && CATS[i.cat] && !i.deleted && !othersShared(i) && !skip.has(i.id)
      && !(i.recur && i.cat !== 'daily' && daysUntil(i) !== null && daysUntil(i) > 2) && i.cat !== 'shopping';
  // v1.55: a task in a list is recommended as its whole list, ranked by its most pressing task
  const inList = new Map(); for (const l of activeLists()) if (!l.dflt) for (const i of listItemsOf(l)) if (!inList.has(i.id)) inList.set(i.id, l);
  const listRecs = [...new Set(inList.values())].filter(l => !notNowToday(l.id)).map(l => {
    const open = listItemsOf(l).filter(ok); if (!open.length) return null;
    const r = open.map(i => ({ i, ...recommend(i, behind, place) })).sort((a, b) => (a.far ? 1 : 0) - (b.far ? 1 : 0) || b.s - a.s);
    const why = [], dated = open.filter(i => i.due && !isOptional(i)).sort((a, b) => a.due.localeCompare(b.due));
    if (open.some(mineShared)) why.push(['me', 'Assigned to you']);
    const dr = dated[0] && dueReason(dated[0]); if (dr) why.push(dr);
    if (r.some(x => x.why.some(w => w[0] === 'cu'))) why.push(['cu', 'Catch up']);
    const p = ['high', 'medium', 'low'].find(v => open.some(i => i.priority === v));
    return { list: l, i: r[0].i, open, s: r[0].s + Math.min(open.length - 1, 5), why, far: r[0].far, pri: p };
  }).filter(Boolean);
  const scored = [...items.filter(i => ok(i) && !inList.has(i.id) && !notNowToday(i.id)).map(i => ({ i, ...recommend(i, behind, place) })), ...listRecs]
    .sort((a, b) => (a.far ? 1 : 0) - (b.far ? 1 : 0) || b.s - a.s || cmp(a.i, b.i));
  if (place) {
    const fits = x => x.list ? x.open.some(i => place.match(i)) : place.match(x.i);
    const here = scored.filter(fits), rest = scored.filter(x => !fits(x));
    h += here.length ? recSection(`Recommended ${c.at}`, here, 'here') : `<p class="empty small-empty">Nothing to do ${esc(c.at)} right now 🎉</p>`;
    h += recSection('Everything else', rest, 'else');
  } else h += scored.length ? recSection('Recommended', scored, 'all') : `<p class="empty">You're all caught up 🎉</p>`;
  return h + catchUp(st);
}
function storeSuggestions() {
  const shop = suggestionsFor('store').filter(i => i.cat === 'shopping'), other = suggestionsFor('store').filter(i => i.cat !== 'shopping');
  let h = '';
  if (!shop.length && !other.length) return `<div class="sec-h"><span>Suggested · Store</span></div><p class="empty">Your shopping list is empty 🎉</p>`;
  const groups = {}; shop.forEach(i => (groups[i.store || 'Other'] ||= []).push(i));
  for (const st of [...storesInUse(), 'Other']) {
    const g = (groups[st] || []).sort((a, b) => (b.refund ? 1 : 0) - (a.refund ? 1 : 0));
    if (g.length) h += `<div class="sec-h"><span>${esc(st)} · ${g.length}</span></div><div class="list">${g.map(i => row(i)).join('')}</div>`;
  }
  if (other.length) h += `<div class="sec-h"><span>Also while you're out</span></div><div class="list">${other.map(i => row(i, { showCat: true })).join('')}</div>`;
  const lists = shoppingLists('shopping').filter(l => !l.dflt && listProgress(l).total > listProgress(l).done);
  if (lists.length) h += `<div class="sec-h"><span>Your lists</span></div><div class="list-cards">${lists.map(listCard).join('')}</div>`;
  return h;
}

// ── Edit sheet ──────────────────────────────────────────────────────────────
// v1.24: Category / Priority / Schedule are tile buttons under the text field. Each opens a small menu
// inside the same sheet. The real values still live in form fields (cat, priority, due, time, recur),
// so smart entry, "hand-picked wins" and the save logic are unchanged.
const TILE_FLAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>';
const TILE_FLAG_ON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4" fill="none"/><path d="M5 4h11l-2 4 2 4H5"/></svg>';
const TILE_CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/><circle cx="12" cy="15.5" r="1.4" fill="currentColor"/></svg>';
const PRIORITY_PTS = { low: '+5 pts', medium: '+10 pts', high: '+15 pts' };
// v1.25.2: repeat chips (third value = only shown after "More…")
// v1.30.8: the common repeats as chips; anything else comes from the Custom repeat wheel (More…)
const REPEAT_CHIPS = [['', 'Never'], ['1d', 'Daily'], ['1w', 'Weekly'], ['2w', 'Every 2 weeks'], ['1m', 'Monthly']];
const WHEEL_UNITS = [['d', 'days', 'day'], ['w', 'weeks', 'week'], ['m', 'months', 'month'], ['y', 'years', 'year']];
// v1.25.8: "Notify me" — days before the due date
const NOTIFY_CHIPS = [['0', 'On the day'], ['1', '1 day before'], ['3', '3 days before'], ['7', '1 week before']];
// v1.25.1: line icons for the Category button (white on blue, blue on light — they follow currentColor)
const CI = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const CAT_ICONS = {
  errands: `<svg ${CI}><path d="M5 17h14v-5l-2-5H7l-2 5z"/><path d="M5 12h14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/></svg>`,
  shopping: `<svg ${CI}><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h10.8L20 8H6.2"/></svg>`,
  household: `<svg ${CI}><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>`,
  daily: `<svg ${CI}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  gym: `<svg ${CI}><path d="M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12"/></svg>`,
  finance: `<svg ${CI}><circle cx="12" cy="12" r="9.5"/><path d="M15 8.6c-.6-.9-1.7-1.4-3-1.4-1.8 0-3 .9-3 2.3 0 3.1 6 1.6 6 4.8 0 1.4-1.3 2.4-3 2.4-1.4 0-2.6-.6-3.2-1.6"/><path d="M12 5.6v12.8"/></svg>`,
  desk: `<svg ${CI}><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>`,
  general: `<svg ${CI}><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6"/></svg>`,
};
// v1.40: put a task in one list (or none). Leaving a shared list keeps it as your own task, like ✕ on the list page.
const RETURN_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const LIST_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/></svg>';
function moveToList(id, to) {
  privateListDefs().filter(l => l.id !== to && (l.itemIds || []).includes(id)).forEach(l => upsertItem({ ...l, itemIds: l.itemIds.filter(x => x !== id) }, { silent: true }));
  const it = byId(id); if (!it) return;
  if (it.sl && it.sl !== to) { removeListItem(it.sl, id); const n = byId(id); if (n?.assignee) upsertItem({ ...n, assignee: null }, { silent: true }); }
  if (to) { addListItem(to, id); touchList(to); }
  render();
}
// v1.40: Assign to as avatar circles (you first), plus who created the task
function assignBlock(it) {
  const ms = (sharedLists.find(l => l.id === it.sl) || {}).members || [], by = it.createdBy ? (it.createdBy === user?.id ? 'you' : memberNameAny(it.createdBy)) : '';
  const order = [...ms.filter(m => m.user_id === user?.id), ...ms.filter(m => m.user_id !== user?.id)];
  return `${by ? `<p class="sh-by">Created by ${esc(by)}</p>` : ''}<div class="as-wrap"><div class="label">Assign to</div><input type="hidden" name="assignee2" value="${esc(it.assignee || '')}">
    <div class="as-av">${order.map(m => { const a = lookOf(m.user_id), on = it.assignee === m.user_id, nm = m.user_id === user?.id ? 'Me' : memberFirstName(m);
      return `<button type="button" class="avatar-pick ${on ? 'on' : ''}" data-assign="${m.user_id}" aria-pressed="${on}" aria-label="Assign to ${esc(nm)}"><span class="av-big" style="background:${a.bg}">${avInner(a)}</span><span class="av-name">${esc(nm)}</span></button>`; }).join('')}</div></div>`;
}
function openSheet(it, isNew, opts = {}) {
  const s = $('#sheet');
  // v1.40: the list this task is in (a shared list, or the first private list holding it); new tasks start in none
  const dlOf = st => { const k = SHOP_LISTS.find(x => x[1] === st); return k ? 'dl-' + k[0] : ''; };   // v1.41: a default shopping list's id
  const listChoice0 = isNew ? '' : (it.sl || privateListDefs().find(l => (l.itemIds || []).includes(it.id))?.id || (it.cat === 'shopping' ? dlOf(it.store) : '') || '');
  const listRowOn = cat => (listKinds().includes(cat) && (!isNew || !!CATS[ui.tab])) || !!opts.list;   // v1.49: always when opened from a list   // new tasks: only when + is pressed on a category page
  const t = today(), dow = new Date().getDay();
  const DATE_CHIPS = [['Today', t], ['Tomorrow', addDays(t, 1)], ['This weekend', addDays(t, (6 - dow + 7) % 7)], ['Next week', addDays(t, ((1 - dow + 7) % 7) || 7)]];
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <form class="panel" id="editForm">
   <div class="main-view">
    <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button>${isNew ? '' : '<b>Edit</b>'}<button class="link strong">${isNew ? 'Add' : 'Save'}</button></div>
    <label>${isNew ? 'Add an item' : 'Item'}<input name="title" required value="${esc(it.title)}" autocomplete="off" enterkeyhint="done" ${isNew ? 'placeholder="e.g. Refund box on Amazon by Friday"' : ''}></label>
    <div class="sugg hidden"></div>
    <div class="nlp hidden"></div>
    <input type="hidden" name="cat" value="${it.cat}"><input type="hidden" name="priority" value="${it.priority || ''}">
    <div class="opt-tiles">
      <button type="button" class="opt-tile" data-open="category"></button>
      <button type="button" class="opt-tile" data-open="priority"></button>
      <button type="button" class="opt-tile" data-open="schedule"></button>
    </div>
    <div class="tl-card"><button type="button" class="tl-row" data-open="list"></button>
      <div class="tl-row tl-refund" data-show="shopping"><span class="ti rf">${RETURN_IC}</span>Refund<input type="checkbox" name="refund" hidden ${it.refund ? 'checked' : ''}><button type="button" class="rg-tog rf-tog ${it.refund ? 'on' : ''}" data-refund aria-label="Refund" aria-pressed="${!!it.refund}"></button></div></div>
    ${it.sl && user ? assignBlock(it) : ''}
    <button type="button" class="more-toggle" data-act="moreopts">${isNew ? 'More options' : 'Details'} <span class="chev">›</span></button>
    <div class="more-opts">
      <div class="tl-card act-card">
        <div class="tl-row"><span class="ti">${STAR_SM_IC(false)}</span>Add to Favorites<input type="checkbox" name="pinned" hidden ${it.pinned ? 'checked' : ''}><button type="button" class="rg-tog ${it.pinned ? 'on' : ''}" data-tog="pinned" aria-label="Add to Favorites" aria-pressed="${!!it.pinned}"></button></div>
        <div class="tl-row"><span class="ti">${TACK_IC(false)}</span><span class="tl-lab">Pin<small>Keeps it at the top of its category</small></span><input type="checkbox" name="tack" hidden ${taskTacks().includes(it.id) ? 'checked' : ''}><button type="button" class="rg-tog ${taskTacks().includes(it.id) ? 'on' : ''}" data-tog="tack" aria-label="Pin" aria-pressed="${taskTacks().includes(it.id)}"></button></div>
      </div>
      <div data-hide="shopping"><div class="label">Where</div>
        <div class="chips">${Object.entries(CTX).map(([k, c]) => `<label class="pill check-pill"><input type="checkbox" name="ctx" value="${k}" ${taskCtx(it).includes(k) ? 'checked' : ''}>${c.icon} ${c.label}</label>`).join('')}</div></div>
      <label>Notes<textarea name="notes" rows="3">${esc(it.notes || '')}</textarea></label>
    </div>
    ${isNew ? '' : '<button type="button" class="danger" data-act="delete">Delete</button>'}
   </div>
   <div class="sub-view" data-view="category">
    <div class="panel-h"><button type="button" class="link" data-back>‹ Back</button><b>Category</b><span class="ph-sp"></span></div>
    <div class="opt-list">${Object.entries(CATS).map(([k, c]) => `<button type="button" class="opt-row" data-pick-cat="${k}"><span class="ic">${c.ic || c.icon}</span>${c.label}<span class="ck">✓</span></button>`).join('')}</div>
   </div>
   <div class="sub-view" data-view="priority">
    <div class="panel-h"><button type="button" class="link" data-back>‹ Back</button><b>Priority</b><span class="ph-sp"></span></div>
    <div class="opt-list">${PRIORITIES.map(([k, l]) => `<button type="button" class="opt-row" data-pick-pri="${k}"><span class="pdot pdot-${k || 'none'}"></span>${l}<span class="pts">${PRIORITY_PTS[k] || ''}</span><span class="ck">✓</span></button>`).join('')}</div>
   </div>
   <div class="sub-view" data-view="schedule">
    <div class="panel-h"><button type="button" class="link" data-back>‹ Back</button><b>Schedule</b><button type="button" class="link strong" data-sched-clear>Clear</button></div>
    <div><div class="label">Date</div><div class="chips">${DATE_CHIPS.map(([l, d]) => `<button type="button" class="pill date-chip" data-date="${d}">${l}</button>`).join('')}</div></div>
    <div class="two"><label>Pick a date<input type="date" name="due" value="${it.due || ''}"></label>
      <label>Time<input type="time" name="time" value="${it.dueTime || ''}"></label></div>
    <div><div class="label">Repeats</div><input type="hidden" name="recur" value="${recurToCode(it.recur)}">
      <div class="chips repeat-chips">${REPEAT_CHIPS.map(([c, l]) => `<button type="button" class="pill rep-chip" data-rep="${c}">${l}</button>`).join('')}<button type="button" class="pill rep-chip rep-custom hidden" data-rep="__custom"></button><button type="button" class="pill rep-more" data-rep-more>More…</button></div></div>
    <div class="notify-row"><div class="label">Notify me</div><input type="hidden" name="notify" value="${hasNotify(it) ? Number(it.notify) : ''}">
      <div class="chips">${NOTIFY_CHIPS.map(([v, l]) => `<button type="button" class="pill ntf-chip" data-ntf="${v}">${l}</button>`).join('')}<button type="button" class="pill ntf-chip" data-ntf="custom">Custom…</button></div>
      <label class="ntf-custom hidden">Days before<input type="number" inputmode="numeric" min="0" max="365" name="notifyDays" placeholder="e.g. 10"></label></div>
    <button type="button" class="primary" data-back>Done</button>
   </div>
   <div class="sub-view" data-view="repeat">
    <div class="panel-h"><button type="button" class="link" data-rc-back>‹ Back</button><b>Custom repeat</b><button type="button" class="link strong" data-rc-done>Done</button></div>
    <div class="rc-sum"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg><span class="rc-sum-t"></span></div>
    <div class="wheel"><div class="wheel-band"></div>
      <div class="wheel-col" data-wheel="n">${[...Array(30)].map((_, k) => `<div class="wheel-item">${k + 1}</div>`).join('')}</div>
      <div class="wheel-col" data-wheel="u">${WHEEL_UNITS.map(u => `<div class="wheel-item">${u[1]}</div>`).join('')}</div></div>
    <div class="opt-list rc-dayrow"><button type="button" class="opt-row" data-rc-day><span class="rc-day-t"></span><span class="chev">›</span></button></div>
    <p class="muted small rc-note"></p>
   </div>
   <div class="sub-view" data-view="repday">
    <div class="panel-h"><button type="button" class="link" data-rd-back>‹ Back</button><b>Repeat on</b><span class="ph-sp"></span></div>
    <div class="opt-list rd-list"></div>
   </div>
   <div class="sub-view" data-view="list">
    <div class="panel-h"><button type="button" class="link" data-back>‹ Back</button><b>List</b><span class="ph-sp"></span></div>
    <p class="muted small tl-hint">Add your item to a list to organize or share your tasks.</p>
    <input type="hidden" name="listId" value="${esc(opts.list || listChoice0)}">
    <div class="opt-list tl-list"></div>
    <div class="tl-new hidden"><input name="newlist" placeholder="List name" autocomplete="off" enterkeyhint="done"><button type="button" class="primary" data-newlist-go>Create</button></div>
   </div>
  </form>`;
  s.classList.remove('hidden');
  const f = $('#editForm');
  let ctxCat = it.cat;
  const vis = () => {
    const cat = f.cat.value;
    if (cat !== ctxCat) { ctxCat = cat; if (!touched.has('ctx') && !it.ctxSet && CATS[cat]) f.querySelectorAll('input[name=ctx]').forEach(x => x.checked = CATS[cat].ctx.includes(x.value)); }   // v1.50: moving a task to another category takes that category's places
    f.querySelectorAll('[data-show]').forEach(e => e.style.display = e.dataset.show.split(' ').includes(cat) ? '' : 'none');
    f.querySelectorAll('[data-hide]').forEach(e => e.style.display = e.dataset.hide.split(' ').includes(cat) ? 'none' : '');
    updateTiles();
  };
  // Tiles show the current value, or their name when nothing is set
  const updateTiles = () => {
    const cat = f.cat.value, pri = f.priority.value, due = f.due.value, time = f.time.value, rc = recurFromCode(f.recur.value);
    const tile = k => f.querySelector(`.opt-tile[data-open=${k}]`);
    const sl = !CATS[cat] && f.listId.value ? listById(f.listId.value) : null, sc = sl ? srcCat(sl) : null;   // v1.49: a Shared list's own category
    const c = CATS[cat] || (sc && { label: esc(sc.label), ic: icHTML(sc.icon) }) || BUILTIN_CATS[cat] || { label: 'Shared', icon: '📋' }, catSet = !isNew || cat !== it.cat || touched.has('cat') || !!parsed.cat;
    tile('category').className = 'opt-tile' + (catSet ? ' set' : '');
    tile('category').innerHTML = `<span class="ti">${c.ic || c.icon}</span><span class="tv">${c.label}</span>`;
    tile('priority').className = 'opt-tile' + (pri ? ` pri-${pri}` : '');
    tile('priority').innerHTML = `<span class="ti">${pri ? TILE_FLAG_ON : TILE_FLAG}</span><span class="tv">${pri ? PRIORITIES.find(x => x[0] === pri)[1] : 'Priority'}</span>`;
    let sv = '', fixed = cat === 'daily';
    if (fixed) sv = 'Every day';
    else if (due && rc && isNew && due === today() && !time) sv = recurLabel(rc).replace(/^./, x => x.toUpperCase());
    else if (due) sv = fmtDue(due, time) + (rc ? ' ↻' : '');
    else if (rc) sv = recurLabel(rc).replace(/^./, x => x.toUpperCase());
    else if (time) sv = fmtTime(time);
    tile('schedule').className = 'opt-tile' + (sv ? ' set' : '') + (fixed ? ' fixed' : '');
    tile('schedule').innerHTML = `<span class="ti">${TILE_CAL}</span><span class="tv">${sv || 'Schedule'}</span>`;
    // ticks in the menus
    f.querySelectorAll('[data-pick-cat]').forEach(b => b.classList.toggle('on', b.dataset.pickCat === cat));
    f.querySelectorAll('[data-pick-pri]').forEach(b => b.classList.toggle('on', b.dataset.pickPri === pri));
    f.querySelectorAll('.date-chip').forEach(b => b.classList.toggle('on', b.dataset.date === due));
    const code = f.recur.value, known = REPEAT_CHIPS.some(x => x[0] === code);
    f.querySelectorAll('.rep-chip[data-rep]').forEach(b => b.classList.toggle('on', b.dataset.rep === code));
    const cust = f.querySelector('.rep-custom'); cust.classList.toggle('hidden', known); cust.classList.toggle('on', !known);
    if (!known && rc) cust.textContent = recurLabel(rc).replace(/^./, x => x.toUpperCase());
    const nv = f.notify.value, std = NOTIFY_CHIPS.some(x => x[0] === nv);
    f.querySelectorAll('.ntf-chip').forEach(b => b.classList.toggle('on', b.dataset.ntf === 'custom' ? (nv !== '' && !std) || ntfCustom : (b.dataset.ntf === nv && !ntfCustom)));
    f.querySelector('.ntf-custom').classList.toggle('hidden', !(ntfCustom || (nv !== '' && !std)));
    f.querySelector('.notify-row').style.display = due && cat !== 'daily' ? '' : 'none';
    // v1.40: List row — follows the category (a list from another category resets to none)
    const lr = f.querySelector('.tl-row'), lid = f.listId.value, cur = lid ? listById(lid) : null;
    if (lid && (!cur || (listHome(cur) !== cat && listKind(cur) !== cat))) f.listId.value = '';   // v1.49: a Shared list keeps its own category
    lr.classList.toggle('hidden', !listRowOn(cat));
    const sel = f.listId.value ? listById(f.listId.value) : null;
    lr.innerHTML = `<span class="ti">${LIST_IC}</span>List<span class="v">${sel ? `${listFaces(sel)}${sel.icon ? `${sel.icon} ` : ''}${esc(sel.name)}` : 'None'}</span><span class="chev">›</span>`;
    { const t = f.querySelector('[data-refund]'); t.classList.toggle('on', f.refund.checked); t.setAttribute('aria-pressed', f.refund.checked); }
    f.querySelector('.tl-list').innerHTML = `<button type="button" class="opt-row ${sel ? '' : 'on'}" data-pick-list="">No list<span class="ck">✓</span></button>`
      + (listRowOn(cat) ? sortedLists(cat) : []).map(l => `<button type="button" class="opt-row ${sel?.id === l.id ? 'on' : ''}" data-pick-list="${l.id}"><span class="tl-nm">${l.icon ? `${l.icon} ` : ''}${esc(l.name)}</span>${listFaces(l)}<span class="ck">✓</span></button>`).join('')
      + `<button type="button" class="opt-row tl-add" data-new-list>＋ New list…</button>`;
    f.querySelectorAll('[data-pick-list]').forEach(b => b.onclick = () => { f.listId.value = b.dataset.pickList; touched.add('list'); updateTiles(); showView(null); });
    f.querySelector('[data-new-list]').onclick = () => { const w = f.querySelector('.tl-new'); w.classList.remove('hidden'); setTimeout(() => f.newlist.focus(), 0); };
  };
  const showView = v => { if (v) f.dataset.view = v; else delete f.dataset.view; f.scrollTop = 0; };
  f.querySelectorAll('.opt-tile').forEach(b => b.onclick = () => {
    if (b.dataset.open === 'schedule' && f.cat.value === 'daily') { toast('Daily habits repeat every day'); return; }
    showView(b.dataset.open);
  });
  f.querySelectorAll('[data-back]').forEach(b => b.onclick = () => showView(null));
  f.querySelector('.tl-row').onclick = () => showView('list');
  f.querySelectorAll('[data-pick-cat]').forEach(b => b.onclick = () => { f.cat.value = b.dataset.pickCat; touched.add('cat'); sync(); showView(null); });
  f.querySelectorAll('[data-pick-pri]').forEach(b => b.onclick = () => { f.priority.value = b.dataset.pickPri; touched.add('priority'); updateTiles(); showView(null); });
  f.querySelectorAll('.date-chip').forEach(b => b.onclick = () => { f.due.value = b.dataset.date; touched.add('due'); updateTiles(); });
  let ntfCustom = false;
  if (hasNotify(it) && !NOTIFY_CHIPS.some(x => x[0] === String(it.notify))) f.notifyDays.value = it.notify;
  f.querySelectorAll('.rep-chip[data-rep]').forEach(b => b.onclick = () => { if (b.dataset.rep === '__custom') return; f.recur.value = b.dataset.rep; touched.add('recur'); updateTiles(); });
  // v1.30.8: Custom repeat — a two-column wheel (1–30 × days / weeks / months / years) and, for weeks and months, a repeat day
  const rc = { n: 1, u: 'w', day: null };   // day: { wd } | { md } | { nth, wd }
  const rcRecur = () => { const r = { n: rc.u === 'y' ? rc.n * 12 : rc.n, unit: rc.u === 'd' ? 'day' : rc.u === 'w' ? 'week' : 'month' }; if (rc.u === 'w' || rc.u === 'm') Object.assign(r, rc.day || {}); return r; };
  const rcBase = () => f.due.value || today();
  const rcDefaultDay = () => { const d = parseD(rcBase()); return rc.u === 'w' ? { wd: d.getDay() } : rc.u === 'm' ? { md: d.getDate() } : null; };
  const wheelEls = () => [f.querySelector('[data-wheel=n]'), f.querySelector('[data-wheel=u]')];
  const ITEM_H = 44;
  const rcPaint = () => {
    if ((rc.u === 'w' && rc.day?.wd === undefined) || (rc.u === 'm' && !rc.day?.md && !rc.day?.nth) || rc.u === 'd' || rc.u === 'y') rc.day = rcDefaultDay();
    if (rc.u === 'w' && rc.day && (rc.day.md || rc.day.nth)) rc.day = rcDefaultDay();
    if (rc.u === 'm' && rc.day && rc.day.wd !== undefined && !rc.day.nth) rc.day = rcDefaultDay();
    const r = rcRecur(), lbl = recurLabel(r).replace(/^./, x => x.toUpperCase());
    f.querySelector('.rc-sum-t').textContent = lbl;
    const row = f.querySelector('.rc-dayrow'); row.classList.toggle('hidden', !(rc.u === 'w' || rc.u === 'm'));
    f.querySelector('.rc-day-t').textContent = rc.u === 'w' ? `On ${WD_NAMES[r.wd]}` : r.md ? `On the ${ordinal(r.md)}` : r.nth ? `On the ${NTH_NAMES[r.nth]} ${WD_NAMES[r.wd]}` : '';
    const start = alignRecur(rcBase(), r);
    f.querySelector('.rc-note').textContent = `Starts ${parseD(start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}.`;
    wheelEls().forEach((c, k) => c.querySelectorAll('.wheel-item').forEach((it, idx) => it.classList.toggle('on', idx === (k === 0 ? rc.n - 1 : WHEEL_UNITS.findIndex(u => u[0] === rc.u)))));
  };
  const openRepeat = () => {
    const r = recurFromCode(f.recur.value) || { n: 1, unit: 'week' };
    if (r.unit === 'month' && r.n % 12 === 0 && !r.md && !r.nth) { rc.n = r.n / 12; rc.u = 'y'; } else { rc.n = Math.min(30, r.n); rc.u = r.unit[0]; }
    rc.day = r.wd !== undefined || r.md || r.nth ? { ...(r.wd !== undefined ? { wd: r.wd } : {}), ...(r.md ? { md: r.md } : {}), ...(r.nth ? { nth: r.nth } : {}) } : null;
    showView('repeat'); rcPaint();
    const [cn, cu] = wheelEls(); cn.scrollTop = (rc.n - 1) * ITEM_H; cu.scrollTop = WHEEL_UNITS.findIndex(u => u[0] === rc.u) * ITEM_H;
  };
  wheelEls().forEach((col, k) => { let tmr; col.addEventListener('scroll', () => { clearTimeout(tmr); tmr = setTimeout(() => {
    const idx = Math.max(0, Math.min(col.children.length - 1, Math.round(col.scrollTop / ITEM_H)));
    if (k === 0) rc.n = idx + 1; else { const nu = WHEEL_UNITS[idx][0]; if (nu !== rc.u) { rc.u = nu; rc.day = null; } }
    rcPaint(); }, 90); }, { passive: true });
    col.addEventListener('click', e => { const it = e.target.closest('.wheel-item'); if (!it) return; col.scrollTo({ top: [...col.children].indexOf(it) * ITEM_H, behavior: 'smooth' }); }); });
  f.querySelector('[data-rep-more]').onclick = openRepeat;
  f.querySelector('.rep-custom').onclick = openRepeat;
  f.querySelector('[data-rc-back]').onclick = () => showView('schedule');
  f.querySelector('[data-rc-done]').onclick = () => {
    const r = rcRecur(); f.recur.value = recurToCode(r); touched.add('recur');
    const base = rcBase(), start = alignRecur(base, r);
    if (start !== f.due.value) { f.due.value = start; touched.add('due'); }
    updateTiles(); showView('schedule');
  };
  f.querySelector('[data-rc-day]').onclick = () => {
    const d = parseD(rcBase()), wd = d.getDay(), nthN = Math.ceil(d.getDate() / 7), isLast = d.getDate() + 7 > dim(d.getFullYear(), d.getMonth());
    const opts = rc.u === 'w' ? [1, 2, 3, 4, 5, 6, 0].map(x => [{ wd: x }, WD_NAMES[x]])
      : [[{ md: d.getDate() }, `On the ${ordinal(d.getDate())}`], ...(nthN <= 4 ? [[{ nth: nthN, wd }, `On the ${NTH_NAMES[nthN]} ${WD_NAMES[wd]}`]] : []), ...(isLast ? [[{ nth: -1, wd }, `On the last ${WD_NAMES[wd]}`]] : [])];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const list = f.querySelector('.rd-list');
    list.innerHTML = opts.map(([v, l], k) => `<button type="button" class="opt-row ${same(v, rc.day) ? 'on' : ''}" data-rd="${k}">${esc(l)}<span class="ck">✓</span></button>`).join('');
    list.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { rc.day = opts[+b.dataset.rd][0]; showView('repeat'); rcPaint(); });
    showView('repday');
  };
  f.querySelector('[data-rd-back]').onclick = () => showView('repeat');
  f.querySelectorAll('.ntf-chip').forEach(b => b.onclick = () => {
    if (b.dataset.ntf === 'custom') { ntfCustom = true; f.notify.value = f.notifyDays.value; setTimeout(() => f.notifyDays.focus(), 0); }
    else { ntfCustom = false; f.notify.value = f.notify.value === b.dataset.ntf ? '' : b.dataset.ntf; }   // tap again to turn off
    updateTiles();
  });
  f.notifyDays.addEventListener('input', () => { f.notify.value = f.notifyDays.value === '' ? '' : String(Math.max(0, Math.min(365, parseInt(f.notifyDays.value) || 0))); });
  f.querySelector('[data-sched-clear]').onclick = () => { f.due.value = ''; f.time.value = ''; f.recur.value = ''; f.notify.value = ''; ntfCustom = false; ['due', 'time', 'recur'].forEach(k => touched.add(k)); updateTiles(); };
  ['due', 'time', 'recur'].forEach(k => f.elements[k].addEventListener('change', updateTiles));
  f.querySelector('[data-act=moreopts]').onclick = () => f.classList.toggle('expanded');
  const makeList = () => { const nm = f.newlist.value.trim(); if (!nm) return; const l = newShoppingList(nm, [], [], f.cat.value); f.newlist.value = ''; f.querySelector('.tl-new').classList.add('hidden'); f.listId.value = l.id; touched.add('list'); updateTiles(); showView(null); };
  f.querySelector('[data-newlist-go]').onclick = makeList;
  f.newlist.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); makeList(); } });
  // v1.40: Assign to — tap an avatar to assign, tap it again for anyone
  f.querySelectorAll('[data-assign]').forEach(b => b.onclick = () => {
    f.assignee2.value = f.assignee2.value === b.dataset.assign ? '' : b.dataset.assign;
    f.querySelectorAll('[data-assign]').forEach(x => { const on = x.dataset.assign === f.assignee2.value; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  });
  f.querySelectorAll('[data-tog]').forEach(b => { b.onclick = () => { const c = f.elements[b.dataset.tog]; c.checked = !c.checked; b.classList.toggle('on', c.checked); b.setAttribute('aria-pressed', c.checked); }; });   // v1.54
  f.querySelector('[data-refund]').onclick = () => { f.refund.checked = !f.refund.checked; touched.add('refund'); updateTiles(); };   // v1.41

  // ── Smart entry: read list, store, refund, dates, times, priority… from the name (new items only).
  // Anything you change by hand is left alone; everything else follows what you type.
  const touched = new Set(opts.list ? ['list', 'cat'] : []);   // v1.46: opened from a list page → that list (and its category) stay picked
  const FIELDS = ['cat', 'refund', 'priority', 'due', 'time', 'recur', 'assignee'];
  FIELDS.forEach(k => f.querySelectorAll(`[name=${k}]`).forEach(el => el.addEventListener('change', () => touched.add(k))));
  f.querySelectorAll('input[name=ctx]').forEach(el => el.addEventListener('change', () => touched.add('ctx')));
  const setField = (k, v) => {
    if (k === 'refund') f.refund.checked = !!v;
    else if (k === 'priority') f.priority.value = v || '';
    else if (k === 'ctx') f.querySelectorAll('input[name=ctx]').forEach(x => x.checked = (v || []).includes(x.value));
    else if (k === 'assignee') { if (f.elements.assignee) f.elements.assignee.value = v || ''; }
    else f.elements[k].value = v ?? '';
  };
  let parsed = {};
  const sync = () => {
    if (isNew) {
      parsed = f.title.value.trim() ? parseEntry(f.title.value, { stores: storesInUse(), members: [] }) : {};
      if (parsed.cat && !CATS[parsed.cat]) delete parsed.cat;   // v1.27.4: never guess a hidden category
      const cat = touched.has('cat') ? f.cat.value : (parsed.cat || it.cat);
      const d = newItem(cat, '');
      const want = { cat, refund: parsed.refund, priority: parsed.priority || '',
        due: parsed.due || d.due || '', time: parsed.time || '', recur: recurToCode(parsed.recur || d.recur),
        ctx: [...new Set([...(CATS[cat]?.ctx || d.ctx || []), ...(parsed.ctx || [])])], assignee: parsed.assignee || '' };   // v1.50: the category's places, plus any detected (📱 for calls)
      for (const k of [...FIELDS, 'ctx']) if (!touched.has(k)) setField(k, want[k]);
      if (!touched.has('list')) {   // v1.41: smart pick of a default shopping list
        const det = cat === 'shopping' ? (parsed.store || shopListFor(f.title.value)) : null;
        if (det && dlOf(det)) f.listId.value = dlOf(det); else if (f.listId.value.startsWith('dl-')) f.listId.value = '';
      }
      renderDetected(); renderSugg(cat);
    }
    vis();
  };
  let sugg = [];
  const renderSugg = cat => {   // v1.45
    const box = f.querySelector('.sugg'); sugg = cat === 'shopping' ? shopSuggest(f.title.value) : [];
    box.classList.toggle('hidden', !sugg.length); box.innerHTML = suggHTML(sugg);
    box.querySelectorAll('[data-sugg]').forEach(b => b.onclick = () => { const x = sugg[+b.dataset.sugg]; if (!x) return;
      if (x.open) { closeSheet(); openSheet(x.open, false); return; }
      f.title.value = x.title; sync();
      if (x.store && dlOf(x.store) && !touched.has('list')) f.listId.value = dlOf(x.store);
      touched.add('list'); box.classList.add('hidden'); renderDetected(); vis?.(); f.title.focus(); });
  };
  const renderDetected = () => {
    const p = parsed, chips = [];
    if (p.cat && CATS[p.cat] && !opts.list) chips.push(`${CATS[p.cat].icon} ${CATS[p.cat].label}`);   // v1.49: no category chip when the list decides it
    if (p.store) { const k = (SHOP_LISTS.find(x => x[1] === p.store) || [])[2]; chips.push(`${k ? svgIc(k) : '🏬'} ${esc(p.store)}`); }
    if (p.refund) chips.push('↩︎ Refund');
    if (p.due) chips.push(`📅 ${fmtDue(p.due, p.time)}`);
    else if (p.time) chips.push(`🕒 ${fmtTime(p.time)}`);
    if (p.recur) chips.push(`↻ ${recurLabel(p.recur)}`);
    if (p.daily) chips.push('↻ every day');
    if (p.priority) chips.push(p.priority === 'optional' ? 'Optional' : `<span class="pchip-${p.priority}">${PRIORITIES.find(x => x[0] === p.priority)[1]} priority</span>`);
    if (p.ctx?.includes('phone')) chips.push('📱 Phone');
    if (p.assignee) chips.push(`👤 ${esc(memberName(p.assignee))}`);
    const box = f.querySelector('.nlp');
    box.classList.toggle('hidden', !chips.length && !p.changed);
    box.innerHTML = `${chips.map(c => `<span class="nlp-chip">${c}</span>`).join('')}${p.changed && p.title ? `<span class="nlp-save">Saves as “${esc(p.title)}”</span>` : ''}`;
  };
  if (isNew) f.title.addEventListener('input', sync);
  sync();

  f.onsubmit = e => {
    e.preventDefault();
    const choice = f.listId.value, dl = choice.startsWith('dl-') ? listById(choice) : null;
    const store = dl ? dl.name : choice ? (it.store || null) : null;   // v1.41: a shopping item's store = its default list
    // use the cleaned-up name unless you overrode the list it was cleaned for (e.g. kept "order printer ink" on Desk)
    const title = isNew && parsed.changed && parsed.title && (!parsed.cat || parsed.cat === f.cat.value) ? parsed.title : f.title.value.trim();
    const n = { ...it, demo: undefined, title, cat: f.cat.value, notes: f.notes.value.trim(),
      store: f.cat.value === 'shopping' ? store : (it.store || null),
      refund: f.cat.value === 'shopping' ? (f.refund.checked || undefined) : it.refund,
      due: f.due.value || null, dueTime: f.time.value || null, recur: recurFromCode(f.recur.value),
      priority: f.priority.value || null,
      pinned: f.pinned.checked,   // v1.54: Favorites and Pin in Details (amount removed; old values stay in the data, unused)
      ...(() => { const on = [...f.querySelectorAll('input[name=ctx]:checked')].map(x => x.value), set = touched.has('ctx') || !!it.ctxSet, cc = CATS[f.cat.value]?.ctx || [];
        return { ctx: set ? on : on.filter(x => !cc.includes(x)), ctxSet: set }; })() };   // v1.50: untouched = follows its category (only extras like 📱 are stored)
    n.assignee = n.sl ? ((f.elements.assignee2 && f.elements.assignee2.value) || null) : null;
    if (n.cat === 'daily') { n.recur = null; n.due = null; n.dueTime = null; }
    if (n.dueTime && !n.due) n.due = today();
    if (n.recur && !n.due && n.cat !== 'daily') n.due = today();   // v1.25.3: a repeat with no date starts today
    n.notify = n.due && n.cat !== 'daily' && f.notify.value !== '' ? Number(f.notify.value) : null;
    if (isRepeating(n) && n.hideUntil) n.hideUntil = restingUntil(n); else delete n.hideUntil;   // re-time a resting repeat after edits
    closeSheet(); upsertItem(n);
    { const t = taskTacks(); if (f.tack.checked !== t.includes(n.id)) upsertItem({ ...prefs(), taskTacks: f.tack.checked ? [n.id, ...t].slice(0, 200) : t.filter(x => x !== n.id) }); }
    if (f.listId.value !== listChoice0) moveToList(n.id, f.listId.value);   // v1.40 / v1.41
    else if (!isNew) touchList(listsOfItem(n.id));
    if (isNew && n.cat !== ui.tab && CATS[n.cat]) toast(`Added to ${CATS[n.cat].label}${n.store && n.cat === 'shopping' ? ` · ${n.store}` : ''}${n.refund && n.cat === 'shopping' ? ' (refund)' : ''}${n.due ? ` · ${fmtDue(n.due, n.dueTime)}` : ''}`, null, { tapTo: () => gotoItem(n.id) });
  };
  f.querySelector('[data-act=delete]')?.addEventListener('click', () => { closeSheet(); removeItem(it.id); });
  if (isNew) setTimeout(() => f.title.focus(), 50);
}
const closeSheet = () => { $('#sheet').classList.add('hidden'); $('#sheet').innerHTML = ''; };
// Jump to a todo (from the "Added to…" toast) and open it for editing
function gotoItem(id) {
  const cur = byId(id); if (!cur || !CATS[cur.cat]) return;
  ui.tab = cur.cat; ui.openList = null; ui.listsPage = null; ui.archPage = null; ui.donePage = null; ui.drawer = false; meta.tab = ui.tab; persist();
  render(); window.scrollTo(0, 0);
  openSheet({ ...cur }, false);
}

// ── Profile / greeting ──────────────────────────────────────────────────────
// Name lives in the account (Supabase user metadata) so it follows you across devices;
// a local copy keeps the greeting working offline or without an account.
const profileName = () => (user?.user_metadata?.name || meta.name || '').trim();
// Profile circle: initials on a color picked from the name (stable per name)
const AVATAR_COLORS = ['#e2602f', '#3a86c8', '#2e9d63', '#8e5bd0', '#d0457a', '#c98a12', '#13867f', '#5b6bd8'];
// v1.26.2: chosen avatar = { initials, color, pattern, photo }; anyone without one keeps automatic initials + color
const AV_PRESET_COLORS = ['#3a86c8', '#2e9d63', '#e2602f', '#8e5bd0', '#d0457a', '#c98a12', '#13867f', '#5b6bd8', '#1c1c1e', '#ff6b6b'];
const AV_PATTERNS = {
  solid: c => c,
  soft: c => `linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 45%, #fff))`,
  sunset: c => `linear-gradient(135deg, ${c}, #ff9f0a)`,
  stripes: c => `repeating-linear-gradient(45deg, ${c} 0 18%, color-mix(in srgb, ${c} 72%, #fff) 18% 36%)`,
  dots: c => `radial-gradient(color-mix(in srgb, #fff 45%, ${c}) 18%, transparent 21%) 0 0 / 34% 34%, ${c}`,
  waves: c => `radial-gradient(circle at 50% 125%, color-mix(in srgb, ${c} 60%, #fff) 32%, transparent 33%), radial-gradient(circle at 50% -25%, color-mix(in srgb, ${c} 70%, #000) 32%, transparent 33%), ${c}`,
};
const myAvatar = () => (user?.user_metadata?.avatar || meta.avatar || null);
// how a person renders: { initials, bg, photo }
function avatarLook(style, name, seed) {
  const st = style && typeof style === 'object' ? style : {};
  const color = AV_PRESET_COLORS.includes(st.color) || /^#[0-9a-f]{6}$/i.test(st.color || '') ? st.color : avatarColor(seed || name);
  const bg = (AV_PATTERNS[st.pattern] || AV_PATTERNS.solid)(color);
  return { initials: (st.initials || initialsOf(name)).slice(0, 2).toUpperCase(), bg, photo: st.photo || null };
}
const avInner = a => a.photo ? `<img src="${esc(a.photo)}" alt="" loading="lazy">` : esc(a.initials);
function lookOf(uid) {
  if (uid && uid === user?.id) return avatarLook(myAvatar(), memberFullNameAny(uid), memberFullNameAny(uid) || uid);
  const all = [...(hh?.members || []), ...sharedLists.flatMap(l => l.members || [])];
  const m = all.find(x => x.user_id === uid);
  return avatarLook(m?.avatar, memberFullNameAny(uid), memberFullNameAny(uid) || uid);
}
function renderAvatar() {
  const el = $('#avatar'); if (!el) return;
  // Signed out → generic person icon (unless an avatar was set on this device). Signed in → your avatar.
  const name = user ? (profileName() || (user.email || '').split('@')[0]) : '';
  const words = name.split(/\s+/).filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || '').slice(0, 1);
  if (initials) {
    const a = avatarLook(myAvatar(), name, name || user?.email || '');
    el.innerHTML = avInner(a); el.style.background = a.bg; el.classList.remove('anon'); el.classList.toggle('has-photo', !!a.photo);
  } else {
    el.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.2"/><path d="M4.2 20.2c0-4.1 3.5-6.6 7.8-6.6s7.8 2.5 7.8 6.6z"/></svg>';
    el.style.background = ''; el.classList.add('anon');
  }
  $('#settingsBtn').classList.toggle('on', ui.tab === 'settings');
}
function greeting() {
  const h = new Date().getHours(), name = profileName().split(/\s+/)[0];
  let part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const list = GREETINGS[ui.where];
  if (list) {   // v1.27.3: a phrase for the place, picked when the place is picked (never the same twice in a row)
    if (!meta.greet || meta.greet.place !== ui.where || meta.greet.i >= list.length) {
      const last = meta.greetLast?.[ui.where]; let i = Math.floor(Math.random() * list.length);
      if (i === last) i = (i + 1) % list.length;
      meta.greet = { place: ui.where, i }; meta.greetLast = { ...(meta.greetLast || {}), [ui.where]: i }; persist();
    }
    part = list[meta.greet.i];
  }
  // v1.30.6: your name only when the greeting wishes you something
  const WISH = /^(Good (morning|afternoon|evening)|Welcome home|Safe travels)$/;
  return name && WISH.test(part) ? `${part}, ${name}` : part;
}
async function saveName(name) {
  name = name.trim(); meta.name = name; persist();
  if (sb && user) {
    const { data, error } = await sb.auth.updateUser({ data: { name } });
    if (error) { toast('Saved on this device — couldn\'t update your account: ' + error.message); render(); return; }
    user = data.user;
    if (hh) sb.from('household_members').update({ name }).eq('household_id', hh.id).eq('user_id', user.id).then(() => loadHousehold().then(render));
    if (sharedLists.length) sb.from('list_members').update({ name }).eq('user_id', user.id).then(() => loadSharedLists().then(render));
  }
  ui.editingName = false;
  toast(name ? `Profile updated — hi, ${name.split(/\s+/)[0]} 👋` : 'Name cleared'); render();
}

// ── Avatar editor (v1.26.2) ─────────────────────────────────────────────────
function openAvatarEditor() {
  const name = profileName() || (user?.email || '').split('@')[0];
  const cur = myAvatar() || {};
  const st = { initials: cur.initials || initialsOf(name), color: cur.color || avatarLook(null, name, name || user?.email || '').bg, pattern: cur.pattern || 'solid', photo: cur.photo || null, busy: false };
  if (!AV_PRESET_COLORS.includes(st.color)) st.color = AV_PRESET_COLORS[0];
  const s = $('#sheet');
  const draw = () => {
    const a = avatarLook(st, name, name);
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <div class="panel" id="avEdit">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>Avatar</b><button class="link strong" data-av="done">${st.busy ? 'Saving…' : 'Done'}</button></div>
      <div class="av-preview" style="background:${a.bg}">${avInner(a)}</div>
      <label>Initials<input name="initials" maxlength="2" value="${esc(st.initials)}" autocapitalize="characters" autocomplete="off"></label>
      <div><div class="label">Color</div><div class="av-swatches">${AV_PRESET_COLORS.map(c => `<button class="av-sw ${c === st.color ? 'on' : ''}" data-av="color" data-v="${c}" style="background:${c}" aria-label="Color"></button>`).join('')}</div></div>
      <div><div class="label">Pattern</div><div class="av-swatches">${Object.keys(AV_PATTERNS).map(k => `<button class="av-sw av-pat ${k === st.pattern ? 'on' : ''}" data-av="pattern" data-v="${k}" style="background:${AV_PATTERNS[k](st.color)}" aria-label="${k}"></button>`).join('')}</div></div>
      <div><div class="label">Photo</div>${user ? `<div class="av-photo-btns">
        <label class="btn">Choose photo<input type="file" accept="image/*" data-av="file" hidden></label>
        <label class="btn">Take photo<input type="file" accept="image/*" capture="user" data-av="file" hidden></label>
        ${st.photo ? '<button class="btn danger-txt" data-av="nophoto">Remove photo</button>' : ''}</div>` : '<p class="muted small">Sign in to add a photo.</p>'}</div>
    </div>`;
    const f = s.querySelector('#avEdit');
    f.querySelector('[name=initials]').oninput = e => { st.initials = e.target.value.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2); const p = f.querySelector('.av-preview'); if (!st.photo) p.textContent = st.initials || '?'; };
    f.querySelectorAll('[data-av=color]').forEach(b => b.onclick = () => { st.color = b.dataset.v; draw(); });
    f.querySelectorAll('[data-av=pattern]').forEach(b => b.onclick = () => { st.pattern = b.dataset.v; draw(); });
    f.querySelector('[data-av=nophoto]')?.addEventListener('click', () => { st.photo = null; draw(); });
    f.querySelectorAll('[data-av=file]').forEach(inp => inp.onchange = async () => {
      const file = inp.files?.[0]; if (!file) return;
      st.busy = true; draw();
      try { st.photo = await uploadAvatarPhoto(file); } catch (e) { toast('Couldn\'t upload photo: ' + (e.message || e)); }
      st.busy = false; draw();
    });
    f.querySelector('[data-av=done]').onclick = async () => { if (st.busy) return; closeSheet(); await saveAvatar({ initials: st.initials || initialsOf(name), color: st.color, pattern: st.pattern, photo: st.photo || null }); };
  };
  s.classList.remove('hidden'); draw();
}
// shrink to a 256px square JPEG in the browser, then upload to the public `avatars` bucket
async function uploadAvatarPhoto(file) {
  if (!sb || !user) throw new Error('sign in first');
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('not an image')); i.src = URL.createObjectURL(file); });
  const side = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 256;
  c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  const path = `${user.id}/avatar-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}
async function saveAvatar(av) {
  meta.avatar = av; persist();
  if (sb && user) {
    const { data, error } = await sb.auth.updateUser({ data: { avatar: av } });
    if (error) { toast('Saved on this device — couldn\'t update your account: ' + error.message); render(); return; }
    user = data.user;
    // copy onto your member rows so the people you share with see it
    if (hh) sb.from('household_members').update({ avatar: av }).eq('household_id', hh.id).eq('user_id', user.id).then(() => loadHousehold().then(render));
    if (sharedLists.length) sb.from('list_members').update({ avatar: av }).eq('user_id', user.id).then(() => loadSharedLists().then(render));
  }
  toast('Avatar updated'); render();
}

// ── Password recovery ───────────────────────────────────────────────────────
// 1) "Forgot password?" → we email a reset message.  2) Either tap its link (opens the app and asks
// for a new password) or type the 6-digit code from it here — handy in the Home Screen app, since
// email links open in Safari.
const appUrl = () => location.origin + location.pathname;
function recoveryForm() {
  if (ui.forgot === 'code') return `<form data-act="forgot-code" class="stack">
      <p class="small">We sent a reset email to <b>${esc(ui.forgotEmail)}</b>. Tap the link in it, or enter the 6-digit code from the email:</p>
      <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="6-digit code">
      <input name="pw" type="password" placeholder="New password (at least 6 characters)" autocomplete="new-password">
      <input name="pw2" type="password" placeholder="Confirm new password" autocomplete="new-password">
      <div class="row-btns"><button class="primary">Set new password</button><button type="button" data-act="forgot-resend">Resend email</button></div>
      <p id="rec-msg" class="muted small"></p>
      <button type="button" class="link forgot" data-act="forgot-cancel">Back to sign in</button></form>`;
  return `<form data-act="forgot-send" class="stack">
      <p class="small">Enter your account email and we'll send you a link (and code) to reset your password.</p>
      <input name="email" type="email" placeholder="Email" autocomplete="email" autocapitalize="off" value="${esc(ui.lastEmail || '')}">
      <div class="row-btns"><button class="primary">Send reset email</button></div>
      <p id="rec-msg" class="muted small"></p>
      <button type="button" class="link forgot" data-act="forgot-cancel">Back to sign in</button></form>`;
}
// show a message inside the recovery form without re-rendering (keeps what you typed)
const recMsg = t => { const m = $('#rec-msg'); if (m) m.textContent = t; else { syncMsg = t; render(); } };
async function sendRecovery(email) {
  email = (email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) { recMsg('Enter the email you signed up with.'); return; }
  recMsg('Sending…');
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  if (error) { recMsg(/rate|seconds|too many/i.test(error.message) ? 'Too many reset emails — please wait a minute and try again.' : error.message); return; }
  ui.forgot = 'code'; ui.forgotEmail = email; ui.lastEmail = email; syncMsg = ''; render();
}
const pwProblem = (a, b) => (a || '').length < 6 ? 'Password must be at least 6 characters.' : a !== b ? 'Passwords don\'t match.' : '';
async function recoverWithCode(code, pw, pw2) {
  code = (code || '').replace(/\s/g, '');
  const bad = !/^\d{6,10}$/.test(code) ? 'Enter the code from the email.' : pwProblem(pw, pw2);
  if (bad) { recMsg(bad); return; }
  recMsg('Checking code…');
  const { error } = await sb.auth.verifyOtp({ email: ui.forgotEmail, token: code, type: 'recovery' });
  if (error) { recMsg(/expired|invalid/i.test(error.message) ? 'That code is invalid or expired — tap “Resend email” for a new one.' : error.message); return; }
  await finishNewPassword(pw);
}
async function setNewPassword(pw, pw2) {
  const bad = pwProblem(pw, pw2);
  if (bad) { $('#newpw-msg').textContent = bad; return; }
  $('#newpw-msg').textContent = 'Saving…';
  await finishNewPassword(pw);
}
async function finishNewPassword(pw) {
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) { const m = $('#newpw-msg'); if (m) m.textContent = error.message; else recMsg(error.message); return; }
  ui.forgot = null; syncMsg = ''; closeSheet(); render();
  toast('Password updated — you\'re signed in ✓');
}
function openNewPasswordSheet(fromLink = true) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop"></div>
  <form class="panel" data-act="newpw">
    <div class="panel-h"><button type="button" class="link" data-act="close">${fromLink ? 'Later' : 'Cancel'}</button><b>${fromLink ? 'Set a new password' : 'Change password'}</b><button class="link strong">Save</button></div>
    <p class="muted small">${fromLink ? `You opened a password reset link${user?.email ? ` for <b>${esc(user.email)}</b>` : ''}. Choose a new password.` : `Choose a new password for <b>${esc(user?.email || '')}</b>.`}</p>
    <input name="pw" type="password" placeholder="New password (at least 6 characters)" autocomplete="new-password">
    <input name="pw2" type="password" placeholder="Confirm new password" autocomplete="new-password">
    <button class="primary">Save new password</button>
    <p id="newpw-msg" class="muted small"></p>
  </form>`;
  s.classList.remove('hidden');
  setTimeout(() => s.querySelector('input[name=pw]')?.focus(), 60);
}

// ── Shared shopping lists ───────────────────────────────────────────────────
const memberNameAny = uid => {
  if (uid === user?.id) return 'You';
  const all = [...(hh?.members || []), ...sharedLists.flatMap(l => l.members || [])];
  const m = all.find(x => x.user_id === uid);
  return m ? (m.name || (m.email || '').split('@')[0] || 'Someone') : 'Someone';
};
// the real name/email behind an assignee (not "You"), for initials + color
const memberFullNameAny = uid => {
  if (uid === user?.id) return profileName() || (user?.email || '').split('@')[0] || '';
  const all = [...(hh?.members || []), ...sharedLists.flatMap(l => l.members || [])];
  const m = all.find(x => x.user_id === uid);
  return m ? (m.name || m.email || '') : '';
};
// the avatar (initials + color) a person renders as
function avatarOf(uid) { const a = lookOf(uid); return { initials: a.photo ? uid : a.initials, color: a.bg }; }
// small avatar used on the assignee chip
function assigneeAvatar(uid) {
  const a = lookOf(uid);
  return `<span class="av-xs" style="background:${a.bg}" title="${esc(memberNameAny(uid))}">${avInner(a)}</span>`;
}
// Spell out the name only when another assignable person renders the same avatar
function assigneeNeedsName(it) {
  const members = it.hh ? (hh?.members || []) : it.sl ? ((sharedLists.find(l => l.id === it.sl) || {}).members || []) : [];
  if (members.length < 2) return false;
  const mine = avatarOf(it.assignee).initials;
  return members.filter(m => avatarOf(m.user_id).initials === mine).length > 1;
}
function knownCollaborators() {
  const m = new Map();
  (hh?.members || []).forEach(x => { if (x.user_id && x.user_id !== user?.id) m.set(x.user_id, { id: x.user_id, name: x.name, email: x.email, avatar: x.avatar }); });
  sharedLists.forEach(l => (l.members || []).forEach(x => { if (x.user_id && x.user_id !== user?.id) m.set(x.user_id, { id: x.user_id, name: x.name, email: x.email, avatar: x.avatar }); }));
  return [...m.values()];
}
async function loadSharedLists() {
  if (!sb || !user) { sharedLists = []; myListInvites = []; return; }
  const { data: mem, error } = await sb.from('list_members').select('list_id').eq('user_id', user.id);
  if (error) return;
  const ids = [...new Set((mem || []).map(m => m.list_id))];
  const out = [];
  for (const id of ids) {
    const [{ data: l }, { data: members }, { data: invites }] = await Promise.all([
      sb.from('lists').select('*').eq('id', id).maybeSingle(),
      sb.from('list_members').select('user_id,name,email,avatar').eq('list_id', id).order('joined_at'),
      sb.from('list_invites').select('id,email').eq('list_id', id).is('accepted_at', null)]);
    if (l) out.push({ id, name: l.name, kind: l.kind || 'shopping', catLabel: l.cat_label || null, catIcon: l.cat_icon || null, due: l.due || null, stores: l.stores || [], ownerId: l.owner_id, createdAt: l.created_at, members: members || [], invites: invites || [] });
  }
  sharedLists = out; meta.sharedLists = out; applyCatPrefs();   // v1.49: Shared appears / goes with its lists
  for (const l of out) { const c = CATS[l.kind]; if (l.ownerId === user.id && c && (l.catLabel !== c.label || l.catIcon !== c.raw)) sb.from('lists').update({ cat_label: c.label, cat_icon: c.raw }).eq('id', l.id).then(() => {}); }   // v1.49: keep the category's name / icon current
  items.filter(i => i.archived === 'left' && !i.deleted && ids.includes(i.origin)).forEach(c => upsertItem({ ...c, deleted: true }, { silent: true }));   // v1.41: added back → the copy goes
  persist();
  for (const l of sharedLists) { const me = l.members.find(m => m.user_id === user.id), nm = profileName(); if (me && nm && me.name !== nm) sb.from('list_members').update({ name: nm }).eq('list_id', l.id).eq('user_id', user.id).then(() => {}); }
  const inSet = new Set(ids);
  const { data: inv } = await sb.from('list_invites').select('id,list_id,inviter_name,list_name').is('accepted_at', null).eq('email', (user.email || '').toLowerCase());
  myListInvites = (inv || []).filter(i => !inSet.has(i.list_id));
  subscribeLists();
}
function subscribeLists() {
  if (listsChannel || !sb) return;
  listsChannel = sb.channel('my-lists').on('postgres_changes', { event: '*', schema: 'public', table: 'list_items' }, p => {
    const d = p.new?.data, lid = p.new?.list_id; if (!d || !sharedLists.some(l => l.id === lid)) return;
    const map = new Map(items.map(i => [i.id, i])); if (mergeListItem(map, lid, d)) { items = [...map.values()]; persist(); render(); }
  }).subscribe();
}
async function shareList(local, addIds = [], inviteEmails = []) {
  if (!sb || !user) { ui.tab = 'settings'; render(); toast('Sign in first to share a list'); return; }
  let listId = local.shared ? local.id : null;
  if (!listId) {
    if (!addIds.length && !inviteEmails.length) { toast('Pick someone to share with'); return; }
    listId = crypto.randomUUID();
    const kc = CATS[listKind(local)];   // v1.49: so people without this category see its name and icon
    let { error } = await sb.from('lists').insert({ id: listId, name: local.name, stores: local.stores || [], kind: listKind(local), cat_label: kc?.label || null, cat_icon: kc?.raw || null });
    if (!error) ({ error } = await sb.from('list_members').insert({ list_id: listId, name: profileName() || null, email: (user.email || '').toLowerCase() }));
    if (error) { toast('Couldn\'t share: ' + error.message); return; }
    listItemsOf(local).forEach(it => upsertItem({ ...it, sl: listId, createdBy: it.createdBy || user.id, movedFromPersonal: !it.sl }, { silent: true }));
    const def = items.find(i => i.id === local.id && i.cat === '_list'); if (def) upsertItem({ ...def, deleted: true }, { silent: true });
  }
  for (const id of addIds) { const c = knownCollaborators().find(x => x.id === id); if (c) await sb.from('list_members').insert({ list_id: listId, user_id: id, name: c.name || null, email: c.email || null }); }
  for (const email of inviteEmails) { const e = email.trim().toLowerCase(); if (/^\S+@\S+\.\S+$/.test(e)) await sb.from('list_invites').insert({ list_id: listId, email: e, inviter_name: profileName() || user.email, list_name: local.name }); }
  await loadSharedLists(); await pullSharedLists(); persist(); ui.openList = listId; render(); push();
  toast('List shared');
}
async function acceptListInvite(inv) {
  const { error } = await sb.from('list_members').insert({ list_id: inv.list_id, name: profileName() || null, email: (user.email || '').toLowerCase() });
  if (error) { toast('Couldn\'t join: ' + error.message); return; }
  await sb.from('list_invites').update({ accepted_at: new Date().toISOString() }).eq('id', inv.id);
  await loadSharedLists(); await pullSharedLists(); persist(); ui.tab = listHome(shoppingLists().find(x => x.id === inv.list_id) || {}) || 'general'; ui.openList = inv.list_id; render(); push();
  toast(`You're now sharing “${inv.list_name || 'the list'}”`);
}
async function declineListInvite(inv) { await sb.from('list_invites').delete().eq('id', inv.id); myListInvites = myListInvites.filter(i => i.id !== inv.id); render(); }
async function cancelListInvite(listId, id) { await sb.from('list_invites').delete().eq('id', id); await loadSharedLists(); render(); openListSettings(listById(listId)); }
// v1.41: leaving a shared list archives it — a read-only copy under Archived → Shared, no more updates from the others.
// Its tasks leave your lists, except ones that also sit in one of your own lists (those stay as your tasks).
async function leaveList(listId, { quiet = false, noCopy = false } = {}) {
  const l = sharedLists.find(x => x.id === listId); if (!l) return;
  const its = items.filter(i => i.sl === listId && !i.deleted);
  if (!noCopy) upsertItem({ id: 'arch-' + listId, v: ITEM_SCHEMA, cat: '_list', kind: listKind(l), name: l.name, archived: 'left', origin: listId, ownerId: l.ownerId || null,
    ownerName: l.ownerId === user?.id ? 'you' : l.ownerId ? memberNameAny(l.ownerId) : '', members: (l.members || []).map(m => ({ user_id: m.user_id, name: m.name, email: m.email, avatar: m.avatar })),
    snapshot: its.map(i => ({ title: i.title, done: !isOpen(i), notes: i.notes || '', store: i.store || null, priority: i.priority || null, amount: i.amount ?? null, ctx: i.ctx || [], recur: i.recur || null, refund: i.refund || undefined, byName: i.createdBy && i.createdBy !== user?.id ? memberNameAny(i.createdBy) : '' })),
    leftAt: new Date().toISOString(), createdAt: l.createdAt || new Date().toISOString() }, { silent: true });
  const holders = privateListDefs();
  for (const i of its) {
    const hs = holders.filter(p => (p.itemIds || []).includes(i.id)); if (!hs.length) continue;
    const n = { ...i, id: uid() }; delete n.sl; delete n.assignee; delete n.createdBy; delete n.movedFromPersonal; upsertItem(n, { silent: true });
    hs.forEach(p => upsertItem({ ...byId(p.id), itemIds: (byId(p.id).itemIds || []).map(x => x === i.id ? n.id : x) }, { silent: true }));
  }
  items = items.filter(i => i.sl !== listId);
  await sb.from('list_members').delete().eq('list_id', listId).eq('user_id', user.id);
  sharedLists = sharedLists.filter(x => x.id !== listId); meta.sharedLists = sharedLists;
  persist(); if (quiet) return; closeSheet(); ui.openList = null; render(); toast(`Left “${l.name}” · moved to Archived`);
}
function confirmLeave(l) {
  if (!l) return;
  const owner = l.ownerId && l.ownerId !== user?.id ? memberNameAny(l.ownerId) : '';
  confirmSheet(`Leave “${l.name}”?`, `Are you sure you want to leave this list${owner ? ` shared by ${owner}` : ''}? The list will move to archives.`, 'Leave list', () => leaveList(l.id));
}
// ask the list's creator to add you back (they get a notification and a push; once a day at most)
async function askRejoin(c) {
  if (!c) return; if (!sb || !user) { toast('Sign in to ask to rejoin'); return; }
  const { data, error } = await sb.rpc('request_rejoin', { p_list: c.origin });
  if (error) { toast('Couldn’t send: ' + error.message); return; }
  const who = c.ownerName && c.ownerName !== 'you' ? c.ownerName : 'the list’s creator';
  if (data === 'sent' || data === 'already asked') { upsertItem({ ...c, rejoinAt: new Date().toISOString() }, { silent: true }); render(); }
  toast(data === 'sent' ? `Asked ${who} to share it again` : data === 'already asked' ? `You already asked ${who} today` : data === 'gone' ? 'That list no longer exists' : data === 'already a member' ? 'You’re already on this list' : 'You can’t rejoin this list');
}
const rejoinPending = c => !!c?.rejoinAt && Date.now() - new Date(c.rejoinAt) < 86400000;
// the creator answers a rejoin request: Share adds them back (needs the database's list_left record), Not now just clears it
async function answerRejoin(nid, yes) {
  const x = notifFeed().find(n => n.id === nid); if (!x?.n) return;
  const n = x.n, d = n.data || {};
  if (yes) {
    const { error } = await sb.from('list_members').insert({ list_id: n.list_id, user_id: n.actor, name: d.actorName || null, email: d.email || null });
    if (error && !/duplicate/i.test(error.message)) { toast('Couldn’t share: ' + error.message); return; }
    await loadSharedLists(); toast(`Shared “${d.list || 'the list'}” with ${d.actorName || 'them'} again`);
  }
  const p = prefs(); upsertItem({ ...p, notifHidden: [nid, ...(p.notifHidden || []).filter(z => z !== nid)].slice(0, 500) });
}

// ── v1.41: Clone a list — same items, all unchecked, as a new list (optionally shared) ──────────────
function cloneSource(id) {
  const c = leftCopyById(id);
  if (c) return { name: c.name, kind: c.kind, members: c.members || [], items: c.snapshot || [] };
  const l = listById(id); if (!l) return null;
  const its = l.shared ? items.filter(i => i.sl === l.id && !i.deleted) : (l.itemIds || []).map(byId).filter(i => i && !i.deleted);
  return { name: l.name, kind: listKind(l), members: l.shared ? (l.members || []) : [], items: its };
}
function openClone(id) {
  const src = cloneSource(id); if (!src) return;
  const others = src.members.filter(m => m.user_id && m.user_id !== user?.id);
  const st = { name: `${src.name} (copy)`, on: new Set(others.map(m => m.user_id)), sel: new Set(), adding: false, email: '' };
  const draw = () => {
    const known = user ? knownCollaborators().filter(c => !others.some(m => m.user_id === c.id)) : [];
    const avSm = uid => (a => `<span class="av-sm" style="background:${a.bg}">${avInner(a)}</span>`)(lookOf(uid));
    const s = $('#sheet');
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <form class="panel" id="cloneForm">
      <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>Clone</b><button class="link strong">Create</button></div>
      <label>Name<input name="cname" required value="${esc(st.name)}" autocomplete="off"></label>
      ${user ? `<div class="label lm-label">Share with</div>
      <div class="lm-sec"><div class="lm-row">${avSm(user.id)}<span>${esc(profileName() || 'You')} <i class="muted">(you)</i></span></div>
        ${others.map(m => `<div class="lm-row">${avSm(m.user_id)}<span>${esc(m.name || m.email || 'Someone')}</span><button type="button" class="rg-tog ${st.on.has(m.user_id) ? 'on' : ''}" data-cl-on="${m.user_id}" aria-label="Share with ${esc(m.name || '')}"></button></div>`).join('')}
        ${known.length ? `<button type="button" class="lm-row lm-add" data-cl-add>＋ Add people</button>` : ''}
        ${st.adding && known.length ? `<div class="avatar-grid lm-grid">${known.map(c => `<button type="button" class="avatar-pick ${st.sel.has(c.id) ? 'on' : ''}" data-cl-sel="${c.id}">${(a => `<span class="av-big" style="background:${a.bg}">${avInner(a)}</span>`)(lookOf(c.id))}<span class="av-name">${esc(memberFirstName(c))}</span></button>`).join('')}</div>` : ''}</div>
      <label>Invite by email<input name="email" type="email" placeholder="their@email.com" autocapitalize="off" autocomplete="off" value="${esc(st.email)}"></label>
      ${others.length ? `<p class="muted small">Starts with the same people as “${esc(src.name)}”. Switch someone off to keep the copy to yourself.</p>` : ''}` : ''}
    </form>`;
    s.classList.remove('hidden');
    const f = $('#cloneForm'), keep = () => { st.name = f.cname.value; if (f.email) st.email = f.email.value; };
    f.querySelectorAll('[data-cl-on]').forEach(b => b.onclick = () => { keep(); const v = b.dataset.clOn; st.on.has(v) ? st.on.delete(v) : st.on.add(v); draw(); });
    f.querySelector('[data-cl-add]')?.addEventListener('click', () => { keep(); st.adding = !st.adding; draw(); });
    f.querySelectorAll('[data-cl-sel]').forEach(b => b.onclick = () => { keep(); const v = b.dataset.clSel; st.sel.has(v) ? st.sel.delete(v) : st.sel.add(v); draw(); });
    f.onsubmit = async e => {
      e.preventDefault(); keep(); closeSheet();
      const kind = CATS[src.kind] ? src.kind : 'general', base = Date.now();
      // copied: name, notes, store, quantity, priority, amount, where and repeats; not dates, assignees or history
      const ids = src.items.map((d, k) => { const it = newItem(kind, d.title, { notes: d.notes || '', priority: d.priority || null, amount: d.amount ?? null, ctx: [...(d.ctx || [])], recur: d.recur || null,
        ...(kind === 'shopping' ? { store: d.store || null, refund: d.refund || undefined } : {}), createdAt: new Date(base + k).toISOString() });
        if (it.recur && kind !== 'daily') it.due = today();
        upsertItem(it, { silent: true }); return it.id; });
      const l = newShoppingList(st.name.trim() || `${src.name} (copy)`, [], ids, kind);
      ui.tab = listHome(listById(l.id)) || kind; ui.openList = l.id; ui.listsPage = null; ui.archPage = null; ui.donePage = null; ui.nav = 'fwd'; meta.tab = ui.tab;
      const share = [...st.on, ...st.sel], email = (st.email || '').trim();
      if (share.length || email) await shareList(listById(l.id), share, email ? [email] : []);
      else { persist(); render(); window.scrollTo(0, 0); }
      toast(`Cloned “${src.name}”`);
    };
  };
  draw();
}

// ── v1.41: press and hold a list (cards, rows, Favorites, Archived) for its menu ───────────────────
const CLONE_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
const EXIT_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/></svg>';
const REJOIN_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 8l4 4-4 4M18 12H8"/></svg>';
function listMenuActs(id) {
  const c = leftCopyById(id);
  if (c) return [rejoinPending(c) ? ['', 'Request sent', REJOIN_IC, 'off'] : ['rejoin', 'Ask to rejoin', REJOIN_IC], ['clone', 'Clone', CLONE_IC], ['delcopy', 'Delete copy', TRASH_IC, 'red']];
  const l = listById(id); if (!l) return [];
  const tk = listTacks().includes(id), fv = pinnedListIds().includes(id);   // v1.47
  return [...(listHome(l) === 'shared' ? [['addcat', `+ Add ${srcCat(l).label}`, icHTML(srcCat(l).icon)]] : []),   // v1.49
    ['tack', tk ? 'Unpin' : 'Pin', TACK_IC(tk)], ['fav', fv ? 'Remove from Favorites' : 'Add to Favorites', STAR_SM_IC(fv)],...(l.dflt ? [] : [['edit', 'Edit', PEN_IC]]), ['clone', 'Clone', CLONE_IC], ...(l.dflt || listHome(l) === 'shared' ? [] : [['move', 'Move to…', MOVE_IC]]), ['reset', 'Reset', RESET_IC], ...(l.shared ? [] : [['clear', 'Clear list', CLEAR_IC]]), ...(l.shared && l.ownerId && l.ownerId !== user?.id ? [['leave', 'Leave', EXIT_IC, 'red']] : [])];
}
// v1.45: Clear list — every item leaves the list and goes to the category's Completed tasks.
// Items you had checked off keep their points; unchecked ones are marked done as "cleared" (no points).
// Repeating items just leave the list (they stay open). The list itself stays, empty, ready to reuse.
function clearList(id) {
  const l = listById(id); if (!l || l.shared) return;
  const its = (l.dflt || l.shared ? listItemsOf(l) : (l.itemIds || []).map(byId).filter(i => i && !i.deleted));
  if (!its.length) { toast('This list is already empty'); return; }
  const checked = its.filter(i => !isOpen(i)).length, open = its.length - checked;
  const body = open ? `Its ${its.length} item${its.length === 1 ? '' : 's'} move to Completed tasks. ${checked ? `Only the ${checked} you checked off count${checked === 1 ? 's' : ''} for points.` : 'Unchecked items don\'t count for points.'}` : `Its ${its.length} checked-off item${its.length === 1 ? '' : 's'} move to Completed tasks.`;
  confirmSheet(`Clear “${l.name}”?`, body, 'Clear list', () => {
    const before = its.map(i => JSON.parse(JSON.stringify(i))), def = l.dflt ? null : items.find(i => i.id === l.id && i.cat === '_list'), defBefore = def && JSON.parse(JSON.stringify(def)), now = new Date().toISOString();
    for (const i of its) {
      const n = { ...i };
      if (isOpen(i) && !i.recur && i.cat !== 'daily') { n.done = true; n.doneAt = now; n.cleared = true; }
      if (l.dflt) n.store = null;
      upsertItem(n, { silent: true });
    }
    if (def) upsertItem({ ...def, itemIds: [] }, { silent: true });
    touchList(l.id); render();
    toast(`Cleared ${l.name}`, () => { before.forEach(b => upsertItem(b, { silent: true })); if (defBefore) upsertItem(defBefore, { silent: true }); render(); });
  });
}
const CLEAR_IC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h11M4 12h8M4 17h6"/><path d="M15 14l5 5M20 14l-5 5"/></svg>';
// v1.45: Reset — uncheck every item so the list can be used again (a reusable checklist). Check-offs keep their
// points (moved to the item's doneLog); a finished list's bonus is kept for you (prefs.listBonusLog).
function resetList(id) {
  const l = listById(id); if (!l) return;
  const its = listItemsOf(l).filter(i => !i.recur && i.cat !== 'daily' && i.done);
  if (!its.length) { toast('Nothing is checked off'); return; }
  confirmSheet(`Reset “${l.name}”?`, `Unchecks ${its.length} item${its.length === 1 ? '' : 's'} so you can use the list again${l.shared ? ', for everyone on it' : ''}. Points already earned stay.`, 'Reset', () => {
    const before = its.map(i => JSON.parse(JSON.stringify(i))), p0 = prefs(), c = listCompletion(l), bonus = c ? listBonusMine(c) : 0;
    for (const i of its) upsertItem({ ...i, done: false, doneAt: null, doneBy: null, doneLog: [...(i.doneLog || []), { at: i.doneAt, by: i.doneBy || null }].slice(-50) }, { silent: true });
    if (bonus) upsertItem({ ...prefs(), listBonusLog: [...(prefs().listBonusLog || []), { id: `listdone-${l.id}-${c.date}`, title: `🎉 Completed ${l.name}`, cat: listHome(l) || listKind(l), pts: bonus, date: c.date }].slice(-200) }, { silent: true });
    touchList(l.id); render();
    toast(`Reset ${l.name}`, () => { before.forEach(b => upsertItem(b, { silent: true })); if (bonus) upsertItem({ ...prefs(), listBonusLog: p0.listBonusLog || [] }, { silent: true }); render(); });
  }, false);
}
const RESET_IC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>';
const STAR_SM_IC = on => `<svg viewBox="0 0 24 24" width="20" height="20" fill="${on ? '#ffcc00' : 'none'}" stroke="${on ? '#ffcc00' : 'currentColor'}" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`;
// v1.47: press and hold a task in a category — Edit · Favorites · Pin · Delete
function taskMenuActs(id) {
  const it = byId(id); if (!it) return [];
  const tk = taskTacks().includes(id);
  return [['edit', 'Edit', PEN_IC], ['fav', it.pinned ? 'Remove from Favorites' : 'Add to Favorites', STAR_SM_IC(!!it.pinned)],
    ...(isOpen(it) ? [['tack', tk ? 'Unpin' : 'Pin', TACK_IC(tk)]] : []), ['delete', 'Delete', TRASH_IC, 'red']];
}
function runTaskAct(act, id) {
  const it = byId(id); if (!it) return;
  if (act === 'edit') openSheet(it, false);
  else if (act === 'fav') { upsertItem({ ...it, pinned: !it.pinned }); toast(it.pinned ? 'Removed from Favorites' : 'Added to Favorites'); }
  else if (act === 'tack') toggleTaskTack(id);
  else if (act === 'delete') removeItem(id);
}
const PLUS_SM_IC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
// v1.50: Move a list to another category — the list and its tasks change category (for everyone on a shared list)
const MOVE_IC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h6l2 2h10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 14h6M15.5 11.5 18 14l-2.5 2.5"/></svg>';
function openMoveList(id) {
  const l = listById(id); if (!l || l.dflt) return;
  const cur = listKind(l), opts = Object.entries(CATS).filter(([k]) => !['daily', 'shared', cur].includes(k)), s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-act="close"></div><form class="panel" id="moveForm">
    <div class="panel-h"><button type="button" class="link" data-act="close">Cancel</button><b>Move list</b><span></span></div>
    <p class="muted small mv-note">Move “${esc(l.name)}” and its ${listItemsOf(l).length} item${listItemsOf(l).length === 1 ? '' : 's'} to another category${l.shared ? '. It moves for everyone on the list' : ''}.</p>
    <div class="opt-list">${opts.map(([k, c]) => `<button type="button" class="opt-row" data-move="${k}"><span class="ic">${c.ic}</span>${esc(c.label)}<span class="chev">›</span></button>`).join('')}</div></form>`;
  s.classList.remove('hidden');
  s.querySelectorAll('[data-move]').forEach(b => b.onclick = () => { closeSheet(); moveListTo(id, b.dataset.move); });
}
async function moveListTo(id, cat) {
  const l = listById(id); if (!l || !CATS[cat]) return;
  for (const i of listItemsOf(l)) if (i.cat !== cat && !i.deleted) upsertItem({ ...i, cat }, { silent: true });
  if (l.shared) { const c = CATS[cat]; l.kind = cat; const sl = sharedLists.find(x => x.id === id); if (sl) sl.kind = cat;
    sb?.from('lists').update({ kind: cat, cat_label: c.label, cat_icon: c.raw }).eq('id', id).then(() => loadSharedLists().then(render)); }
  else { const def = items.find(i => i.id === id && i.cat === '_list'); if (def) upsertItem({ ...def, kind: cat }, { silent: true }); }
  if (ui.openList === id) { ui.tab = cat; meta.tab = cat; ui.listsPage = null; ui.archPage = null; persist(); }
  touchList(id); render(); toast(`Moved to ${CATS[cat].label}`);
}
function runListAct(act, id) {
  if (act === 'move') return openMoveList(id);
  if (act === 'addcat') { const l = listById(id); addSharedCat(l); toast(`Added ${srcCat(l).label}`); render(); return; }
  if (act === 'tack') return toggleTack(id);
  if (act === 'fav') return togglePinListId(id);
  if (act === 'clear') return clearList(id);
  if (act === 'reset') return resetList(id);
  if (act === 'edit') openListSettings(listById(id));
  else if (act === 'clone') openClone(id);
  else if (act === 'leave') confirmLeave(listById(id));
  else if (act === 'rejoin') askRejoin(leftCopyById(id));
  else if (act === 'delcopy') { const c = leftCopyById(id); if (c) confirmSheet(`Delete your copy of “${c.name}”?`, 'This removes it from Archived. It doesn’t affect the shared list.', 'Delete copy', () => { upsertItem({ ...c, deleted: true }); if (ui.openList === id) { ui.openList = null; render(); } toast('Copy deleted'); }); }
}
const closeListMenu = () => document.getElementById('lpMenu')?.remove();
// v1.44: ⋯ next to a category's title — Archived lists (count; greyed when empty) and Category settings
function openCatMenu(btn) {
  closeListMenu(); const cat = ui.tab; if (!CATS[cat]) return;
  const hasLists = cat !== 'daily', arch = hasLists ? completedLists(cat).length + leftCopies(cat).length : 0;
  const nDone = hasLists ? items.filter(i => i.cat === cat && !i.deleted && !i.hh && !isOpen(i)).length : 0;   // v1.45
  const fv = pinnedLists().includes(cat);   // v1.54: Favorites moved here from the ☆ by the title
  const acts = [['favcat', fv ? 'Remove from Favorites' : 'Add to Favorites', STAR_SM_IC(fv), ''], ...(hasLists ? [['archive', 'Archived lists', arch ? `<span class="cm-n">${arch}</span>${ARCHIVE_IC}` : ARCHIVE_IC, arch ? '' : 'off'],
      ['donetasks', 'Completed tasks', nDone ? `<span class="cm-n">${nDone}</span>${DONE_SM_IC}` : DONE_SM_IC, nDone ? '' : 'off']] : []),
    ...(cat === 'shared' ? [] : [
    ['editcat', 'Edit category', PEN_SM_IC, ''], ['hidecat', 'Hide category', HIDE_SM_IC, ''],
    ...(CATS[cat].custom ? [['delcat', 'Delete category', TRASH_SM_IC, 'red']] : [])])];   // v1.49: Shared can't be edited or hidden
  const r = btn.getBoundingClientRect(), w = Math.min(250, innerWidth - 32), left = Math.max(16, Math.min(r.right - w, innerWidth - w - 16));
  const wrap = document.createElement('div'); wrap.id = 'lpMenu';
  wrap.innerHTML = `<div class="cm-scrim light" data-lp="close"></div><div class="cm-menu" role="menu" style="top:${r.bottom + 6}px;left:${left}px;width:${w}px">${acts.map(([a, l, ic, cls]) => `<button type="button" role="menuitem" class="${cls}" data-lp="${a}" ${cls === 'off' ? 'disabled' : ''}><span>${esc(l)}${cls === 'off' ? `<small>${a === 'donetasks' ? 'Nothing completed yet' : 'No archived lists yet'}</small>` : ''}</span><span class="cm-ic">${ic}</span></button>`).join('')}</div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-lp]'); if (!b) return; closeListMenu();
    if (b.dataset.lp === 'archive') { ui.nav = 'fwd'; ui.archPage = cat; ui.openList = null; ui.listsPage = null; render(); window.scrollTo(0, 0); }
    else if (b.dataset.lp === 'donetasks') { ui.nav = 'fwd'; ui.donePage = cat; ui.archPage = null; ui.openList = null; ui.listsPage = null; render(); window.scrollTo(0, 0); }
    else if (b.dataset.lp === 'favcat') togglePinList(cat);
    else if (b.dataset.lp === 'editcat') openCatEditor(cat);
    else if (b.dataset.lp === 'hidecat') toggleCategory(cat);
    else if (b.dataset.lp === 'delcat') deleteCategory(cat); });
}
const SM_SVG = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const DONE_SM_IC = SM_SVG('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>');
const PEN_SM_IC = SM_SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>');
const HIDE_SM_IC = SM_SVG('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6.4 6.4A17 17 0 0 0 2.5 12S6 19 12 19a9.6 9.6 0 0 0 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>');
const TRASH_SM_IC = SM_SVG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>');
function openListMenu(el, id, fresh = false, kind = 'list') {
  closeListMenu(); const bar = el.classList?.contains('lv-b');   // v1.54: the list page's ⋯
  let acts = kind === 'task' ? taskMenuActs(id) : listMenuActs(id); if (!acts.length) return;
  if (kind === 'task' && !CATS[ui.tab]) acts = acts.filter(x => x[0] !== 'tack');   // v1.54: Pin (top of its category) only means something on a category page
  if (bar) acts = acts.filter(x => x[0] !== 'tack').map(x => x[0] === 'edit' ? ['edit', 'List settings', x[2]] : x);
  try { navigator.vibrate?.(10); } catch {}
  const r = el.getBoundingClientRect(), w = Math.min(240, innerWidth - 32), mh = 52 * acts.length;
  const top = r.bottom + 10 + mh < innerHeight - 10 ? r.bottom + 10 : Math.max(10, r.top - 10 - mh), left = Math.max(16, Math.min(r.right - w, innerWidth - w - 16));
  const wrap = document.createElement('div'); wrap.id = 'lpMenu';
  wrap.innerHTML = `<div class="cm-scrim${bar ? ' light' : ''}" data-lp="close"></div><div class="cm-menu" role="menu" style="top:${top}px;left:${left}px;width:${w}px">${acts.map(([a, l, ic, cls]) => `<button type="button" role="menuitem" class="${cls || ''}" data-lp="${a || 'close'}" ${cls === 'off' ? 'disabled' : ''}><span>${esc(l)}</span>${ic}</button>`).join('')}</div>`;
  if (!bar) { const lift = el.cloneNode(true); lift.classList.add('cm-lift'); lift.removeAttribute('data-act');
    Object.assign(lift.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
    wrap.insertBefore(lift, wrap.lastChild); }
  document.body.appendChild(wrap);
  if (fresh) wrap.dataset.fresh = 'hold';   // the finger lifting after a long press isn't a tap (see pointerup below)
  wrap.addEventListener('click', e => { e.stopPropagation(); const fr = wrap.dataset.fresh; if (fr === 'hold' || (fr && Date.now() - Number(fr) < 120)) return; const b = e.target.closest('[data-lp]'); if (!b) return; closeListMenu(); if (b.dataset.lp !== 'close') (kind === 'task' ? runTaskAct : runListAct)(b.dataset.lp, id); });
}
let lp = null;
const lpTarget = t => !t.closest?.('.fav-sort') && (t.closest?.('[data-act=openlist][data-id], [data-act=openleft][data-id]')
  || (ui.tab !== 'pinned' && !t.closest?.('.check, .rm-list, .unskip, .lock, .notnow') && t.closest?.('#view .swipe:not(.ro) > .item[data-id]')));   // v1.54: every task row (Today, Search, Scheduled too), since the ☆ is gone   // v1.47: Favorites uses hold-to-edit; tasks in a category have a menu
const lpKind = el => el.classList.contains('item') ? 'task' : 'list';
document.addEventListener('pointerdown', e => {
  const el = lpTarget(e.target); if (!el || e.button > 0 || document.getElementById('lpMenu')) return;
  lp = { el, x: e.clientX, y: e.clientY, timer: setTimeout(() => { const s = lp; lp = null; if (!s || swipe?.active) return; suppressClick = true; openListMenu(s.el, s.el.dataset.id, true, lpKind(s.el)); }, 480) };
});
const lpCancel = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
document.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 8) lpCancel(); });
document.addEventListener('pointerup', () => { if (lp) { lpCancel(); return; } const m = document.getElementById('lpMenu');
  if (m?.dataset.fresh === 'hold') { m.dataset.fresh = String(Date.now()); setTimeout(() => { suppressClick = false; delete m.dataset.fresh; }, 120); } });
document.addEventListener('pointercancel', lpCancel);
document.addEventListener('scroll', lpCancel, { passive: true });
document.addEventListener('contextmenu', e => { const el = lpTarget(e.target); if (!el) return; e.preventDefault(); lpCancel(); openListMenu(el, el.dataset.id, false, lpKind(el)); });

// ── Settings / sync UI ──────────────────────────────────────────────────────
function viewSettings() {
  const c = cfg(); const configured = c.url && c.key;
  const n = items.filter(i => !i.deleted && CATS[i.cat]).length;
  // v1.26.2: one Account card — profile (tap ✎ to rename, tap the avatar to edit it) + cloud sync
  const name = profileName(), a = avatarLook(myAvatar(), name || (user?.email || '').split('@')[0], name || user?.email || '');
  const showName = !!user || !!name || !configured;
  const nameBlock = ui.editingName || !name
    ? `<form data-act="savename" class="acct-name-edit"><input name="name" value="${esc(name)}" placeholder="Add your name" autocomplete="given-name" autocapitalize="words" ${ui.editingName ? 'autofocus' : ''}><button class="primary">${name ? 'Done' : 'Save'}</button></form>`
    : `<div class="acct-name"><b>${esc(name)}</b><button class="pen" data-act="editname" aria-label="Edit name">✎</button></div>`;
  const avBtn = (user || name) ? `<button class="acct-av" data-act="editavatar" aria-label="Edit avatar" style="background:${a.bg}">${avInner(a)}<span class="cam">📷</span></button>`
    : `<span class="acct-av anon"><svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.2"/><path d="M4.2 20.2c0-4.1 3.5-6.6 7.8-6.6s7.8 2.5 7.8 6.6z"/></svg></span>`;
  const syncRow = (on, right, text) => `<div class="acct-sync"><span class="sync-dot ${syncState}"></span>Cloud sync ${syncLabel()}${right ? `<small>${esc(right)}</small>` : ''}</div>${text ? `<p class="muted small">${text}</p>` : ''}`;
  let body;
  if (!configured) body = `<div class="acct-head">${avBtn}<div class="acct-id">${showName ? nameBlock : ''}<span class="muted small">Tasks are only on this device</span></div></div>
    <div class="acct-sep"></div>${syncRow(false, '', 'Connect a Supabase project to back up and sync your tasks.')}
    <form data-act="savecfg" class="stack">
        <input name="url" placeholder="Supabase project URL" value="${esc(meta.sbUrl || '')}" autocapitalize="off" autocorrect="off">
        <input name="key" placeholder="Supabase anon key" value="${esc(meta.sbKey || '')}" autocapitalize="off" autocorrect="off">
        <button class="primary">Connect</button></form>`;
  else if (user) body = `<div class="acct-head">${avBtn}<div class="acct-id">${nameBlock}<span class="muted small">${esc(user.email || '')}</span></div></div>
    ${ui.editingName ? '<p class="muted small">Updates your profile everywhere, including what people you share with see.</p>' : ''}
    <div class="acct-sep"></div>${syncRow(true, syncState === 'ok' && syncMsg ? syncMsg.replace('Last synced', 'Synced').replace(/(\d+:\d{2}):\d{2}/, '$1') : '', syncState === 'error' ? esc(syncMsg) : `Your ${n} tasks are backed up and synced across your devices.`)}
    <div class="row-btns"><button data-act="syncnow">Sync now</button><button data-act="changepw">Change password</button><button data-act="signout">Sign out</button></div>`;
  else body = `<div class="acct-head">${avBtn}<div class="acct-id"><b>Not signed in</b><span class="muted small">Tasks are only on this device</span></div></div>
    ${ui.forgot ? recoveryForm() : `<form data-act="signin" class="stack">
        <input name="email" type="email" placeholder="Email" autocomplete="email" autocapitalize="off" value="${esc(ui.lastEmail || '')}">
        <input name="pw" type="password" placeholder="Password" autocomplete="current-password">
        <div class="row-btns"><button class="primary">Sign in</button><button type="button" data-act="signup">Create account</button></div>
        <button type="button" class="link forgot" data-act="forgot">Forgot password?</button></form>`}
    <div class="acct-sep"></div>${syncRow(false, '', 'Sign in to back up your tasks and use them on your iPhone and computer.')}
    ${syncMsg ? `<p class="muted small">${esc(syncMsg)}</p>` : ''}`;
  return `<div class="card acct"><h3>Account</h3>${body}
    ${configured && meta.sbUrl ? '<button class="link" data-act="forgetcfg">Disconnect Supabase project</button>' : ''}
  </div>
  ${dndCard()}
  ${remindersCard()}
  <div class="card"><h3>Backup</h3>
    <p class="muted">Download a copy of everything, or restore from a backup file. Restoring merges with what's here; it never wipes anything.</p>
    <div class="row-btns"><button data-act="export">Export backup</button><label class="btn">Import backup<input type="file" accept="application/json" data-act="import" hidden></label></div></div>
  <button class="card setrow" data-tab="categories"><span>Categories</span><span class="muted">${Object.keys(CATS).length} shown ›</span></button>
  <button class="card setrow" data-act="whatsnew"><span>What's new</span><span class="muted">v${APP_VERSION} ›</span></button>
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
    if (_e === 'PASSWORD_RECOVERY') setTimeout(() => { ui.tab = 'settings'; render(); openNewPasswordSheet(); }, 0);
    const was = user?.id; user = s?.user || null;
    if (user && !meta.name && meta.stashedName) { meta.name = meta.stashedName; delete meta.stashedName; persist(); }
    if (user && !user.user_metadata?.name && meta.name) sb.auth.updateUser({ data: { name: meta.name } }).then(r => { if (r.data?.user) { user = r.data.user; render(); } });
    else if (user?.user_metadata?.name && user.user_metadata.name !== meta.name) { meta.name = user.user_metadata.name; persist(); render(); }
    if (user && user.id !== was) pull();
    if (user) { meta.lastUserId = user.id; persist(); }
    if (!user) { setSync('signedout'); if (was) { stashPersonal(); render(); } }
    if (ui.tab === 'settings') render();
  });
  if (user && openedFromResetLink) { ui.tab = 'settings'; render(); openNewPasswordSheet(); }
  if (user) { meta.lastUserId = user.id; persist(); await pull(); }
  else { setSync('signedout'); if (items.some(i => !i.demo)) { stashPersonal(); render(); } }
}
async function pull() {
  // Signing in replaces the demo tasks with the tasks saved to your account
  let fromDemo = false;
  if (sb && user && (items.some(i => i.demo) || load(LS_STASH, []).length)) { clearDemo(); restoreStash(); fromDemo = true; render(); }
  if (!sb || !user) return; setSync('syncing');
  const { data, error } = await sb.from('items').select('id,data');
  if (error) { setSync('error', error.message); return; }
  const map = new Map(items.map(i => [i.id, i])), remote = new Set();
  for (const r of data) {
    remote.add(r.id);
    if (r.data.movedTo) { const li = map.get(r.id); if (li && !li.hh && !li.sl) map.delete(r.id); continue; }  // moved into a shared space
    const ri = migrateItem(r.data), li = map.get(r.id);
    if (li?.hh || li?.sl) continue;
    if (!li || (ri.updatedAt || '') > (li.updatedAt || '')) { map.set(r.id, ri); dirty.delete(r.id); }
    else if ((li.updatedAt || '') > (ri.updatedAt || '')) dirty.add(r.id);
  }
  for (const i of map.values()) if (!i.hh && !i.sl && !remote.has(i.id)) dirty.add(i.id);
  items = [...map.values()];
  await retireHousehold();
  await loadSharedLists();
  await pullSharedLists();
  await loadNotifs();
  persist(); render();
  if (fromDemo && !openedFromResetLink) { const n = items.filter(i => !i.deleted && CATS[i.cat]).length; ui.tab = 'now'; render(); toast(n ? `Signed in — loaded your ${n} task${n === 1 ? '' : 's'}` : 'Signed in — demo cleared. Tap + to add your first task'); }
  await push();
}
// v1.27.1: push any last unsynced edits to the old shared Household (so the server copy is complete),
// then drop household-shared tasks from this device. They live on in the shared list they were moved into.
async function retireHousehold() {
  const left = items.filter(i => i.hh);
  if (!left.length) return;
  const unsynced = left.filter(i => dirty.has(i.id) && !i.deleted);
  if (unsynced.length && sb && user) {
    const rows = unsynced.map(i => { const d = { ...i }; delete d.hh; delete d.movedFromPersonal; return { household_id: i.hh, id: i.id, data: d, updated_at: i.updatedAt }; });
    const { error } = await sb.from('shared_items').upsert(rows, { onConflict: 'household_id,id' });
    if (error) return;   // try again on the next sync rather than lose an edit
  }
  left.forEach(i => dirty.delete(i.id));
  items = items.filter(i => !i.hh);
}
async function pullShared() {
  // drop shared tasks from a household you're no longer in
  items = items.filter(i => !i.hh || i.hh === hh?.id);
  if (!hh) return;
  const { data, error } = await sb.from('shared_items').select('id,data').eq('household_id', hh.id);
  if (error) { setSync('error', error.message); return; }
  const map = new Map(items.map(i => [i.id, i])), remote = new Set();
  for (const r of data) { remote.add(r.id); mergeShared(map, r.data); }
  for (const i of map.values()) if (i.hh === hh.id && !remote.has(i.id)) dirty.add(i.id);
  items = [...map.values()];
}
function mergeShared(map, d) {
  const ri = migrateItem({ ...d, hh: hh.id }), li = map.get(ri.id);
  if (!li || (ri.updatedAt || '') > (li.updatedAt || '')) { map.set(ri.id, ri); dirty.delete(ri.id); return true; }
  if ((li.updatedAt || '') > (ri.updatedAt || '')) dirty.add(ri.id);
  return false;
}
function mergeListItem(map, listId, d) {
  const ri = migrateItem({ ...d, sl: listId }), li = map.get(ri.id);
  if (!li || (ri.updatedAt || '') > (li.updatedAt || '')) { map.set(ri.id, ri); dirty.delete(ri.id); return true; }
  if ((li.updatedAt || '') > (ri.updatedAt || '')) dirty.add(ri.id);
  return false;
}
async function pullSharedLists() {
  const ids = new Set(sharedLists.map(l => l.id));
  items = items.filter(i => !i.sl || ids.has(i.sl));   // drop items from lists I left
  for (const l of sharedLists) {
    const { data, error } = await sb.from('list_items').select('id,data').eq('list_id', l.id);
    if (error) { setSync('error', error.message); continue; }
    const map = new Map(items.map(i => [i.id, i])), remote = new Set();
    for (const r of data) { remote.add(r.id); mergeListItem(map, l.id, r.data); }
    for (const i of map.values()) if (i.sl === l.id && !remote.has(i.id)) dirty.add(i.id);
    items = [...map.values()];
  }
}
let pushing = false, pushTimer;
function scheduleSync() { clearTimeout(pushTimer); pushTimer = setTimeout(push, 800); }
async function push() {
  if (!sb || !user) return;
  if (!dirty.size) { setSync('ok'); return; }
  if (pushing) return scheduleSync();
  pushing = true; setSync('syncing');
  [...dirty].forEach(id => { if (byId(id)?.demo) dirty.delete(id); });
  const all = [...dirty].map(byId).filter(i => i && !i.demo);
  const slIds = new Set(sharedLists.map(l => l.id));
  const mine = all.filter(i => !i.hh && !i.sl), shared = all.filter(i => i.hh && i.hh === hh?.id), slItems = all.filter(i => i.sl && slIds.has(i.sl));
  const prow = mine.map(i => ({ id: i.id, user_id: user.id, data: i, updated_at: i.updatedAt }));
  // an item moved into a shared space leaves a marker in your personal table so other devices drop their copy
  [...shared, ...slItems].filter(i => i.movedFromPersonal).forEach(i => prow.push({ id: i.id, user_id: user.id, updated_at: i.updatedAt,
    data: { id: i.id, cat: i.cat, movedTo: i.hh || i.sl, deleted: true, updatedAt: i.updatedAt } }));
  const srow = shared.map(i => { const d = { ...i }; delete d.hh; delete d.movedFromPersonal; return { household_id: i.hh, id: i.id, data: d, updated_at: i.updatedAt }; });
  const lrow = slItems.map(i => { const d = { ...i }; delete d.sl; delete d.movedFromPersonal; return { list_id: i.sl, id: i.id, data: d, updated_at: i.updatedAt }; });
  const results = await Promise.all([
    prow.length ? sb.from('items').upsert(prow, { onConflict: 'user_id,id' }) : { error: null },
    srow.length ? sb.from('shared_items').upsert(srow, { onConflict: 'household_id,id' }) : { error: null },
    lrow.length ? sb.from('list_items').upsert(lrow, { onConflict: 'list_id,id' }) : { error: null }]);
  pushing = false;
  const err = results.find(r => r.error)?.error;
  if (err) { setSync('error', err.message); return; }
  [...mine, ...shared, ...slItems].forEach(i => { const cur = byId(i.id); if (cur?.updatedAt === i.updatedAt) { dirty.delete(i.id); if (cur.movedFromPersonal) delete cur.movedFromPersonal; } });
  persist(); setSync('ok'); if (dirty.size) scheduleSync();
}

const confirmLeaveHH = () => { try { return confirm('Leave shared Household? You\'ll keep a copy of its tasks.'); } catch { return true; } };
const confirmLeaveList = () => { try { return confirm('Leave this shared list? You\'ll keep a private copy of its items.'); } catch { return true; } };
// ── Shared Household list ───────────────────────────────────────────────────
// One household per person. Household tasks live in shared_items and sync between members.
// v1.27.1: whole-Household sharing is retired — sharing only happens through lists. `hh` stays null;
// the last known household (meta.hh) is kept only to explain the move once.
let hh = null, myInvites = [], hhChannel = null;
const legacyHH = meta.hh || null;
let sharedLists = meta.sharedLists || [], myListInvites = [], listsChannel = null;
const memberName = uid => uid === user?.id ? 'You' : (hh?.members.find(m => m.user_id === uid)?.name || 'Someone');
const memberFirst = m => (m.name || m.email || '').split(/[\s@]/)[0];
async function loadHousehold() {
  if (!sb || !user) return;
  const { data: mem, error } = await sb.from('household_members').select('household_id').eq('user_id', user.id).limit(1);
  if (error) return;
  const hid = mem?.[0]?.household_id;
  if (hid) {
    const [{ data: members }, { data: invites }] = await Promise.all([
      sb.from('household_members').select('user_id,name,email,avatar').eq('household_id', hid).order('joined_at'),
      sb.from('household_invites').select('id,email,created_at').eq('household_id', hid).is('accepted_at', null)]);
    hh = { id: hid, members: members || [], invites: invites || [] };
    const me = hh.members.find(m => m.user_id === user.id), nm = profileName();
    if (me && nm && me.name !== nm) { me.name = nm; sb.from('household_members').update({ name: nm }).eq('household_id', hid).eq('user_id', user.id).then(() => {}); }
    subscribeShared();
  } else { hh = null; unsubscribeShared(); }
  const { data: inv } = await sb.from('household_invites').select('id,household_id,inviter_name').is('accepted_at', null).eq('email', (user.email || '').toLowerCase());
  myInvites = (inv || []).filter(i => i.household_id !== hh?.id);
  meta.hh = hh; persist();
}
function subscribeShared() {
  if (!hh || hhChannel?.hid === hh.id) return;
  unsubscribeShared();
  hhChannel = sb.channel('hh-' + hh.id).on('postgres_changes', { event: '*', schema: 'public', table: 'shared_items', filter: `household_id=eq.${hh.id}` }, p => {
    if (!p.new?.data) return;
    const map = new Map(items.map(i => [i.id, i]));
    if (mergeShared(map, p.new.data)) { items = [...map.values()]; persist(); render(); }
  }).subscribe();
  hhChannel.hid = hh.id;
}
function unsubscribeShared() { if (hhChannel) { sb.removeChannel(hhChannel); hhChannel = null; } }
// move your existing Household tasks into the shared list
function shareMyHouseholdTasks() {
  items.filter(i => i.cat === 'household' && !i.hh && !i.demo && !i.deleted).forEach(i =>
    upsertItem({ ...i, hh: hh.id, createdBy: i.createdBy || user.id, movedFromPersonal: true }, { silent: true }));
}
async function createHousehold() {
  const id = crypto.randomUUID();
  let { error } = await sb.from('households').insert({ id });
  if (!error) ({ error } = await sb.from('household_members').insert({ household_id: id, name: profileName() || null, email: (user.email || '').toLowerCase() }));
  if (error) { toast('Couldn\'t set up sharing: ' + error.message); return false; }
  await loadHousehold(); shareMyHouseholdTasks(); return true;
}
async function inviteMember(email) {
  email = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) { toast('Enter a valid email'); return; }
  if (!hh && !(await createHousehold())) return;
  const { error } = await sb.from('household_invites').insert({ household_id: hh.id, email, inviter_name: profileName() || user.email });
  if (error && !/duplicate/i.test(error.message)) { toast('Invite failed: ' + error.message); return; }
  await loadHousehold(); render(); openShareSheet(email);
}
async function acceptInvite(inv) {
  if (hh) {
    if (hh.members.length > 1) { toast('Leave your current shared Household first (Household → Manage)'); return; }
    await sb.from('household_members').delete().eq('household_id', hh.id).eq('user_id', user.id);
    hh = null;
  }
  const { error } = await sb.from('household_members').insert({ household_id: inv.household_id, name: profileName() || null, email: (user.email || '').toLowerCase() });
  if (error) { toast('Couldn\'t join: ' + error.message); return; }
  await sb.from('household_invites').update({ accepted_at: new Date().toISOString() }).eq('id', inv.id);
  await loadHousehold(); shareMyHouseholdTasks(); await pullShared(); persist(); render(); push();
  toast(`You're now sharing Household with ${inv.inviter_name || 'them'}`);
}
async function declineInvite(inv) { await sb.from('household_invites').delete().eq('id', inv.id); myInvites = myInvites.filter(i => i.id !== inv.id); render(); }
async function cancelInvite(id) { await sb.from('household_invites').delete().eq('id', id); await loadHousehold(); render(); openShareSheet(); }
async function leaveHousehold() {
  if (!hh) return;
  // keep a personal copy of the shared tasks
  items.filter(i => i.hh === hh.id && !i.deleted).forEach(i => { const n = { ...i, id: uid() }; delete n.hh; delete n.assignee; delete n.movedFromPersonal; upsertItem(n, { silent: true }); });
  items = items.filter(i => i.hh !== hh.id);
  await sb.from('household_members').delete().eq('household_id', hh.id).eq('user_id', user.id);
  unsubscribeShared(); hh = null; meta.hh = null; persist(); closeSheet(); render(); toast('You left shared Household — you kept a copy of its tasks');
}
// one-time note on Household after the move (v1.27.1)
function householdMovedNote() {
  if (!legacyHH || meta.hhNoteSeen || !user) return '';
  const l = shoppingLists('household').find(x => x.shared && x.name === 'Our home') || shoppingLists('household').find(x => x.shared);
  if (!l) return '';
  const others = (legacyHH.members || []).filter(m => m.user_id !== user.id).map(memberFirst).filter(Boolean);
  return `<div class="setup-banner hh-moved"><div class="sb-txt"><b>🏠 Household sharing moved to lists</b><span>The tasks you shared${others.length ? ` with ${esc(others.join(', '))}` : ''} are now in the list “${esc(l.name)}”${others.length ? ', still shared with ' + esc(others.length > 1 ? 'them' : others[0]) : ''}.</span></div>
    <div class="sb-btns"><button class="primary" data-act="openlist" data-id="${l.id}">Open list</button><button data-act="hhnote">Got it</button></div></div>`;
}
function shareCard() {
  if (!user) return `<button class="share-link" data-act="setup">👥 Sign in to share</button>`;
  const others = hh ? hh.members.filter(m => m.user_id !== user.id) : [];
  if (!others.length && !hh?.invites?.length) return `<button class="share-link" data-act="share">👥 Share</button>`;
  const who = others.length ? `Shared with ${others.map(memberFirst).join(', ')}` : `Invite sent to ${hh.invites[0].email}`;
  return `<button class="share-link" data-act="share"><span class="faces">${[...hh.members].map(m => face(m)).join('')}</span>${esc(who)} · <u>Manage</u></button>`;
}
function avatarColor(seed) { let h = 0; for (const ch of String(seed || '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVATAR_COLORS[h % AVATAR_COLORS.length]; }
function initialsOf(s) { const w = String(s || '').replace(/@.*/, '').trim().split(/\s+/).filter(Boolean); return (((w[0] || '')[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() || '?'; }
const memberFirstName = c => (c.name || c.email || '').split(/[\s@]/)[0] || '?';
function face(m) {
  const a = m.user_id ? lookOf(m.user_id) : avatarLook(m.avatar, m.name || m.email || '', m.name || m.email || '');
  return `<i class="face" style="background:${a.bg}" title="${esc(m.name || m.email || '')}">${a.photo ? avInner(a) : esc(a.initials.slice(0, 1))}</i>`;
}
function inviteBanner() {
  let h = myInvites.map(i => `<div class="setup-banner invite"><div class="sb-txt"><b>🏠 ${esc(i.inviter_name || 'Someone')} invited you to share their Household</b><span>You'll both see and add Household tasks, and can assign them to each other.</span></div>
    <div class="sb-btns"><button class="primary" data-act="inv-accept" data-id="${i.id}">Accept</button><button data-act="inv-decline" data-id="${i.id}">Decline</button></div></div>`).join('');
  h += myListInvites.map(i => `<div class="setup-banner invite"><div class="sb-txt"><b>👥 ${esc(i.inviter_name || 'Someone')} shared the list “${esc(i.list_name || 'Shopping')}” with you</b><span>You'll both see, add and check off its items.</span></div>
    <div class="sb-btns"><button class="primary" data-act="list-inv-accept" data-id="${i.id}">Accept</button><button data-act="list-inv-decline" data-id="${i.id}">Decline</button></div></div>`).join('');
  return h;
}
function openShareSheet(justInvited) {
  const s = $('#sheet'), url = location.origin + location.pathname;
  const members = hh?.members || [], invites = hh?.invites || [];
  const msg = `Join my shared Household on Life Todo: ${url} — create an account (or sign in) with ${justInvited || 'the email I invited'} and accept the invite.`;
  s.innerHTML = `<div class="backdrop" data-act="close"></div>
  <div class="panel">
    <div class="panel-h"><span></span><b>Share Household</b><button class="link strong" data-act="close">Done</button></div>
    <p class="muted small">Everyone here sees, adds and completes Household tasks together. Assign a task by starting it with a name, e.g. “Lara cleans the carpet stains”.</p>
    ${members.length ? `<div class="label">Members</div><div class="list">${members.map(m => `<div class="log-row"><span>${face(m)} ${esc(m.name || m.email)}${m.user_id === user.id ? ' <i class="muted">(you)</i>' : ''}</span><span class="muted small">${esc(m.email || '')}</span></div>`).join('')}</div>` : ''}
    ${invites.length ? `<div class="label">Waiting to accept</div><div class="list">${invites.map(i => `<div class="log-row"><span>✉️ ${esc(i.email)}</span><button class="link" data-act="inv-cancel" data-id="${i.id}">Cancel</button></div>`).join('')}</div>` : ''}
    <form data-act="invite" class="stack"><div class="label">Invite by email</div>
      <input name="email" type="email" placeholder="their@email.com" autocapitalize="off" autocomplete="off">
      <button class="primary">Send invite</button></form>
    ${justInvited ? `<div class="card invite-msg"><b>Invite created for ${esc(justInvited)}</b><p class="muted small">Send them this message so they know where to go:</p><p class="small">${esc(msg)}</p>
      <button class="primary" data-act="copy-invite" data-msg="${esc(msg)}">Copy message</button></div>` : ''}
    ${hh && members.length > 1 ? '<button class="danger" data-act="leave-hh">Leave</button>' : ''}
  </div>`;
  s.classList.remove('hidden');
}

// ── Reminders (Web Push via Supabase Edge Function) ─────────────────────────
const REMIND_HOURS = [[7, '7 AM'], [9, '9 AM'], [12, 'Noon'], [15, '3 PM'], [18, '6 PM'], [21, '9 PM']];
const reminderHours = () => meta.reminderHours || [9, 18];
const fnUrl = () => cfg().url + '/functions/v1/send-reminders';
let pushOn = false, pushMsg = '';
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function remindersCard() {
  let body;
  if (!pushSupported()) body = isIOS && !standalone
    ? `<p class="muted">On iPhone, reminders work once the app is on your Home Screen: Safari → Share → <b>Add to Home Screen</b>, then open it from there.</p>`
    : `<p class="muted">This browser doesn't support notifications.</p>`;
  else if (!sb || !user) body = `<p class="muted">Sign in to cloud sync above first — reminders are sent from your synced tasks.</p>`;
  else if (!pushOn) body = `<p class="muted">Get a notification on this device when tasks are due today, coming up, or high priority.</p>
      <div class="row-btns"><button class="primary" data-act="remind-on">Turn on reminders</button></div>`;
  else body = `<p class="muted">You'll get a summary at these times (only when something needs attention):</p>
      <div class="chips">${REMIND_HOURS.map(([h, l]) => `<button class="pill ${reminderHours().includes(h) ? 'on' : ''}" data-act="remind-hour" data-v="${h}">${l}</button>`).join('')}</div>
      <div class="row-btns" style="margin-top:10px"><button data-act="remind-test">Send a test</button><button data-act="remind-off">Turn off</button></div>`;
  return `<div class="card"><h3>Reminders ${pushOn ? '<span class="chip ok">On</span>' : ''}</h3>${body}${pushMsg ? `<p class="muted small">${esc(pushMsg)}</p>` : ''}</div>`;
}
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function saveSubscription(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: user.id, subscription: j,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, hours: reminderHours() }, { onConflict: 'endpoint' });
  if (error) throw error;
}
async function enableReminders() {
  try {
    pushMsg = 'Turning on…'; render();
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in Settings → Notifications → Life Todo.');
    const reg = await navigator.serviceWorker.ready;
    const r = await fetch(fnUrl() + '?action=key', { headers: { apikey: cfg().key } });
    const { publicKey } = await r.json();
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(publicKey) });
    await saveSubscription(sub);
    pushOn = true; pushMsg = '';
  } catch (e) { pushMsg = e.message || String(e); }
  render();
}
async function disableReminders() {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
  pushOn = false; pushMsg = 'Reminders turned off.'; render();
}
async function toggleReminderHour(h) {
  const s = new Set(reminderHours()); s.has(h) ? s.delete(h) : s.add(h);
  meta.reminderHours = [...s].sort((a, b) => a - b); persist(); render();
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) try { await saveSubscription(sub); } catch (e) { pushMsg = e.message; render(); }
}
async function testReminder() {
  pushMsg = 'Sending…'; render();
  try {
    const { data } = await sb.auth.getSession();
    const r = await fetch(fnUrl() + '?action=test', { method: 'POST', headers: { apikey: cfg().key, Authorization: 'Bearer ' + data.session.access_token } });
    const j = await r.json(); pushMsg = j.sent ? 'Test sent — check your notifications.' : (j.error || 'Nothing was sent.');
  } catch (e) { pushMsg = e.message; }
  render();
}
async function checkPush() {
  if (!pushSupported()) return;
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); pushOn = !!sub && Notification.permission === 'granted'; } catch {}
}

// ── Notifications (v1.34.1) ─────────────────────────────────────────────────
// Shared: rows the database writes when a collaborator changes a shared list (table `notifications`).
// Due soon / Activity / Updates: worked out by the app with fixed ids, so every device shows the same ones.
// v1.38.3: no read state per row. The bell dot = anything newer than prefs.notifSeenAt (set when you open the page);
// Clear all = prefs.notifClearedAt; swipe-cleared ids = prefs.notifHidden. All synced.
let serverNotifs = meta.notifCache || [], notifChannel = null;
async function loadNotifs() {
  if (!sb || !user) { serverNotifs = []; return; }
  const { data, error } = await sb.from('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(150);
  if (error) return;
  serverNotifs = data || []; meta.notifCache = serverNotifs.slice(0, 60); persist();
  if (!notifChannel) notifChannel = sb.channel('my-notifs').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, p => {
    if (!p.new || serverNotifs.some(n => n.id === p.new.id)) return;
    serverNotifs = [p.new, ...serverNotifs]; meta.notifCache = serverNotifs.slice(0, 60); persist(); render();
  }).subscribe();
}
const notifRead = () => prefs().notifRead || { before: '', ids: [] };
const localISO = (d, hm) => new Date(`${d}T${hm}:00`).toISOString();
function notifFeed() {
  const out = [], t = today(), q = { ...quietPrefs(), from: dayCfg(quietPrefs(), new Date().getDay()).from };
  for (const n of serverNotifs) out.push({ id: 's-' + n.id, sid: n.id, type: 'shared', t: n.created_at, read: !!n.read_at, n });
  const mine = i => isOpen(i) && !hiddenNow(i) && CATS[i.cat] && i.cat !== 'daily' && !i.deleted && !othersShared(i) && !isOptional(i);   // v1.53: optional tasks don't notify
  if (nowHM() >= q.from) {   // tasks due today, from the start of your productive hours (overdue isn't mentioned)
    const due = items.filter(i => mine(i) && i.due === t).sort(cmp);
    if (due.length) out.push({ id: 'due-' + t, type: 'due', t: localISO(t, q.from), due });
  }
  for (const i of items.filter(i => mine(i) && hasNotify(i) && i.due && isComingUp(i))) {
    const d = addDays(i.due, -Number(i.notify)); if (d === t && nowHM() < q.from) continue;
    out.push({ id: `ntf-${i.id}-${d}`, type: 'due', t: localISO(d, q.from), item: i });
  }
  for (const a of prefs().notifLog || []) out.push({ ...a, type: 'activity' });
  // app updates from the version notifications started with (same time on every device: the release time in changelog.js)
  const since = notifRead().since || APP_VERSION;
  const nowISO = new Date().toISOString();
  CHANGELOG().filter(e => verCmp(e.version, APP_VERSION) <= 0 && verCmp(e.version, since) >= 0 && e.date && diffDays(e.date, t) <= 14)
    .map(e => ({ e, at: e.released ? new Date(e.released).toISOString() : localISO(e.date, q.from) }))   // v1.37.1: the real release time when known
    .filter(x => x.at <= nowISO).slice(0, 3)
    .forEach(({ e, at }) => out.push({ id: 'upd-' + e.version, type: 'update', t: at, e }));
  const hidden = new Set(prefs().notifHidden || []), cleared = prefs().notifClearedAt || '';   // swipe-cleared / Clear all (synced)
  return out.filter(x => !hidden.has(x.id) && x.t > cleared).sort((a, b) => (b.t || '').localeCompare(a.t || ''));
}
function clearAllNotifs() {
  const before = prefs().notifClearedAt || null;
  upsertItem({ ...prefs(), notifClearedAt: new Date().toISOString() });
  toast('Notifications cleared', () => upsertItem({ ...prefs(), notifClearedAt: before }));
}
function clearNotif(id) {
  const p = prefs(), before = p.notifHidden || [];
  upsertItem({ ...p, notifHidden: [id, ...before.filter(x => x !== id)].slice(0, 500) });
  toast('Notification cleared', () => upsertItem({ ...prefs(), notifHidden: (prefs().notifHidden || []).filter(x => x !== id) }));
}
const notifSeenAt = () => prefs().notifSeenAt || notifRead().before || '';
const hasUnread = () => { try { const seen = notifSeenAt(); return notifFeed().some(x => x.t > seen && x.type !== 'update'); } catch { return false; } };   // v1.53: app updates never light the bell
function markNotifsSeen() { const f = notifFeed(); if (f.length && f[0].t > notifSeenAt()) upsertItem({ ...prefs(), notifSeenAt: new Date().toISOString() }, { silent: true }); }
// Activity milestones are written once, when they happen (positive only — never points lost)
function recordMilestones() {
  if (items.some(i => i.demo)) return;
  const p = prefs(), log = p.notifLog || [], have = new Set(log.map(x => x.id)), add = [], t = today(), now = new Date().toISOString(), wk = spanOf('week', t).start;
  let st, pbd; try { st = ringStats('week'); pbd = catPointsByDay(); } catch { return; }
  const put = (id, text, sub, ring) => { if (!have.has(id)) add.push({ id, t: now, text, sub, ring }); };
  for (const r of st) {
    if (!r.cats.length) continue;
    const dayPts = r.cats.reduce((a, c) => a + ((pbd[t] || {})[c] || 0), 0);
    if (dayPts >= Math.max(1, Math.round(r.goal / 7))) put(`act-day-${r.id}-${t}`, `You closed your <b>${esc(r.name)}</b> ring today 🎉`, `${esc(r.name)}`, r.id);
    if (r.pts >= r.goalSpan) put(`act-week-${r.id}-${wk}`, `You hit your <b>${esc(r.name)}</b> goal this week 🎉`, `${r.pts} of ${r.goalSpan} pts`, r.id);
    else if (r.pts * 2 >= r.goalSpan) put(`act-half-${r.id}-${wk}`, `Halfway to your <b>${esc(r.name)}</b> goal this week`, `${r.pts} of ${r.goalSpan} pts · ${r.left ? `${r.left} day${r.left === 1 ? '' : 's'} left` : 'last day'}`, r.id);
    if (r.pts >= r.goalSpan && [2, 4, 8, 12, 26, 52].includes(r.streak)) put(`act-streak-${r.id}-${r.streak}-${wk}`, `🔥 ${r.streak}-week streak on <b>${esc(r.name)}</b>`, 'Keep it going', r.id);
  }
  // v1.41: you checked off the last item of a list
  try { for (const l of shoppingLists()) { const c = listCompletion(l); if (!c || c.lastBy !== (user?.id || 'me') || c.date !== t) continue;
    const pts = listBonusMine(c); put(`act-list-${l.id}-${t}`, `You completed <b>${esc(l.name)}</b> 🎉`, `${esc(l.name)}${pts ? ` · +${pts} pts` : ''}`, ringOfCat(listHome(l))?.id); } } catch {}
  if (!add.length && p.notifRead) return;
  upsertItem({ ...p, notifLog: [...add, ...log].slice(0, 80), notifRead: p.notifRead || { before: localISO(t, '00:00'), ids: [], since: APP_VERSION } }, { silent: true });
}
const NF_FILTERS = [['all', 'All'], ['tasks', 'Tasks'], ['activity', 'Activity'], ['update', 'Updates']];
const nfGroup = x => x.type === 'shared' && x.n?.kind === 'list_done' ? 'activity' : x.type === 'shared' || x.type === 'due' ? 'tasks' : x.type;   // v1.38.3: Tasks = due + shared-task updates; v1.41: finished lists = Activity
const PRI_NAME = { high: 'High', medium: 'Medium', low: 'Low' };
function notifView(x) {
  if (x.type === 'shared') {
    const n = x.n, d = n.data || {}, who = `<b>${esc(d.actorName || 'Someone')}</b>`, ti = `“${esc(d.title || 'a task')}”`, list = d.list ? `<b>${esc(d.list)}</b>` : 'a shared list';
    const a = n.actor ? lookOf(n.actor) : avatarLook(null, d.actorName || '?', d.actorName || '?');
    const text = n.kind === 'added' ? `${who} added ${ti} to ${list}`
      : n.kind === 'assigned' ? (d.assignee === user?.id ? `${who} assigned you ${ti}` : `${who} assigned ${ti} to ${esc(memberNameAny(d.assignee))}`)
      : n.kind === 'priority' ? (d.priority ? `${who} changed ${ti} to ${PRI_NAME[d.priority] || d.priority} priority` : `${who} removed the priority from ${ti}`)
      : n.kind === 'due' ? (d.due ? `${who} moved ${ti} to ${esc(fmtDate(d.due))}` : `${who} removed the due date from ${ti}`)
      : n.kind === 'done' ? `${who} checked off ${ti}`
      : n.kind === 'list_done' ? `${who} completed ${list} 🎉`   // v1.41
      : n.kind === 'left' ? `${who} left ${list}`
      : n.kind === 'rejoin' ? `${who} asked to rejoin ${list}`
      : `${who} removed ${ti} from ${list}`;
    const c = CATS[d.cat] || CATS[d.kind];
    return { ic: avInner(a), bg: a.bg, text, sub: `${c ? c.icon + ' ' : ''}${esc(d.list || '')}` };
  }
  if (x.type === 'due') {
    if (x.item) return { ic: '🔔', bg: '#f2b04b', text: `“${esc(x.item.title)}” is due ${daysUntil(x.item) === 1 ? 'tomorrow' : esc(fmtDue(x.item.due))}`, sub: `${CATS[x.item.cat]?.icon || ''} ${esc(CATS[x.item.cat]?.label || '')}` };
    return { ic: '🔔', bg: '#f2b04b', text: x.due.length === 1 ? `“${esc(x.due[0].title)}” is due today` : `${x.due.length} tasks are due today`, sub: esc(x.due.slice(0, 3).map(i => i.title).join(' · ')) };
  }
  if (x.type === 'activity') { const r = ringById(x.ring); return { ic: '◎', bg: r?.color || '#34c759', text: x.text, sub: x.sub }; }
  return { ic: '✦', bg: 'var(--accent)', text: `Life Todo updated to <b>v${esc(shortVer(x.e.version))}</b>`, sub: `<span class="nf-go">See what's new ›</span>` };
}
function nfTime(iso) {
  const d = new Date(iso), mins = Math.round((Date.now() - d) / 60000);
  if (ymd(d) === today()) return mins < 1 ? 'now' : mins < 60 ? `${mins}m` : mins < 360 ? `${Math.floor(mins / 60)}h` : fmtTime(d.toTimeString().slice(0, 5));
  const days = diffDays(ymd(d), today());
  return days < 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : fmtDate(ymd(d));
}
function viewNotifications() {
  const all = notifFeed(), f = ui.nfFilter || 'all', list = f === 'all' ? all : all.filter(x => nfGroup(x) === f), t = today();
  // v1.38.3: scrolling outlined pills; Today / Earlier; no read state; Clear all
  let h = `<div class="nf-pills" role="tablist">${NF_FILTERS.map(([k, l]) => `<button class="${k === f ? 'on' : ''}" data-act="nffilter" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (!list.length) return h + `<p class="empty">${all.length ? 'Nothing here right now.' : 'No notifications.'}<br><span class="small">Tasks due today, updates from shared lists, your goals and app updates show up here.</span></p>`;
  const rowH = x => { const v = notifView(x);
    if (x.n?.kind === 'rejoin') {   // v1.41: the creator answers right here
      const back = (sharedLists.find(l => l.id === x.n.list_id)?.members || []).some(m => m.user_id === x.n.actor);
      return `<div class="swipe nf-sw" data-id="${esc(x.id)}" data-swipe="clear" data-kind="notif">${swipeBg('Clear', 'clear')}<div class="nf-row sw-item" role="button" tabindex="0" data-act="nfopen" data-nid="${esc(x.id)}"><span class="nf-ic" style="background:${v.bg}">${v.ic}</span><span class="nf-t">${v.text}${v.sub ? `<small>${v.sub}</small>` : ''}${back ? '<small class="nf-done">Shared ✓</small>' : `<span class="nf-acts"><button type="button" class="primary" data-act="rejoin-share" data-nid="${esc(x.id)}">Share</button><button type="button" class="btn" data-act="rejoin-no" data-nid="${esc(x.id)}">Not now</button></span>`}</span><span class="nf-time">${nfTime(x.t)}</span></div></div>`;
    }
    return `<div class="swipe nf-sw" data-id="${esc(x.id)}" data-swipe="clear" data-kind="notif">${swipeBg('Clear', 'clear')}<button class="nf-row sw-item" data-act="nfopen" data-nid="${esc(x.id)}"><span class="nf-ic" style="background:${v.bg}">${v.ic}</span><span class="nf-t">${v.text}${v.sub ? `<small>${v.sub}</small>` : ''}</span><span class="nf-time">${nfTime(x.t)}</span></button></div>`; };
  const todayL = list.filter(x => ymd(new Date(x.t)) === t), earlier = list.filter(x => ymd(new Date(x.t)) !== t);
  const clear = `<button class="link" data-act="nfclearall">Clear all</button>`;
  if (todayL.length) h += `<div class="sec-h"><span>Today</span>${clear}</div><div class="list nf-list">${todayL.map(rowH).join('')}</div>`;
  if (earlier.length) h += `<div class="sec-h"><span>Earlier</span>${todayL.length ? '' : clear}</div><div class="list nf-list">${earlier.slice(0, 60).map(rowH).join('')}</div>`;
  return h;
}
function openNotif(id) {
  const x = notifFeed().find(n => n.id === id); if (!x) return;
  ui.prevTab = 'notifications'; ui.nav = 'fwd'; ui.drawer = false; ui.catPage = null; ui.openList = null; ui.listsPage = null; ui.archPage = null; ui.donePage = null;
  if (x.type === 'shared') { const l = listById(x.n.list_id), c = leftCopyById('arch-' + x.n.list_id);
    if (l) { ui.tab = listHome(l) || 'general'; ui.openList = l.id; } else if (c) { ui.tab = CATS[c.kind] ? c.kind : 'general'; ui.openList = c.id; } else ui.tab = 'now'; }
  else if (x.type === 'due') { if (x.item) { render(); gotoItem(x.item.id); return; } ui.tab = 'now'; }
  else if (x.type === 'activity') { ui.tab = 'score'; if (ringById(x.ring)) ui.catPage = x.ring; }
  else ui.tab = 'whatsnew';
  meta.tab = ui.tab; persist(); render(); window.scrollTo(0, 0);
}

// ── What's new (v1.25.11) ───────────────────────────────────────────────────
// changelog.js (window.LIFETODO_CHANGELOG) lists releases newest first. Each device remembers the last
// version it opened; the first open of a newer version shows a popup with what changed since then.
const CHANGELOG = () => (window.LIFETODO_CHANGELOG || []);
const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
const shortVer = v => String(v).replace(/\.0$/, '');
const fmtLong = s => parseD(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
function checkWhatsNew() {
  let seen = null; try { seen = localStorage.getItem(LS_SEEN); } catch {}
  try { localStorage.setItem(LS_SEEN, APP_VERSION); } catch {}
  ui.newSince = seen;
  if (!seen || verCmp(APP_VERSION, seen) <= 0) return;       // first install or nothing new: no popup
  const fresh = CHANGELOG().filter(e => verCmp(e.version, seen) > 0 && verCmp(e.version, APP_VERSION) <= 0);
  if (!fresh.length) return;
  const bullets = fresh.flatMap(e => e.highlights || []).slice(0, 6);
  setTimeout(() => {
    if (!$('#sheet').classList.contains('hidden')) return;       // don't cover a reset-password prompt etc.
    const s = $('#sheet');
    s.innerHTML = `<div class="backdrop" data-act="close"></div>
    <div class="panel wn-pop" role="dialog" aria-label="What's new">
      <span class="wn-tag">Updated to v${esc(shortVer(APP_VERSION))}</span><h3>What's new</h3>
      <ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>
      <div class="wn-btns"><button class="wn-b2" data-act="close">Dismiss</button><button class="wn-b1" data-act="whatsnew">Learn more</button></div>
    </div>`;
    s.classList.remove('hidden');
  }, 500);
}
function viewWhatsNew() {
  const since = ui.newSince;
  return `<button class="link back" data-act="whatsnew-back">‹ Back</button>` + CHANGELOG().map(e => `<div class="card wn-ver">
    <div class="wn-vh"><b>v${esc(shortVer(e.version))}${since && verCmp(e.version, since) > 0 ? ' <span class="wn-new">NEW</span>' : ''}</b><span class="muted small">${e.date ? fmtLong(e.date) : ''}</span></div>
    <ul>${(e.changes || e.highlights || []).map(c => `<li>${esc(c)}</li>`).join('')}</ul>
    ${(e.shots || []).length ? `<div class="wn-shots">${e.shots.map(sh => `<button class="wn-shot" data-act="shot" data-src="${esc(sh.src)}" data-cap="${esc(sh.caption || '')}"><img src="${esc(sh.src)}" alt="${esc(sh.caption || '')}" loading="lazy"><span>${esc(sh.caption || '')}</span></button>`).join('')}</div>` : ''}
  </div>`).join('') || '<p class="empty">No release notes yet.</p>';
}
function openShot(src, cap) {
  const s = $('#sheet');
  s.innerHTML = `<div class="backdrop" data-act="close"></div><div class="shot-view" data-act="close"><img src="${esc(src)}" alt="${esc(cap || '')}">${cap ? `<p>${esc(cap)}</p>` : ''}</div>`;
  s.classList.remove('hidden');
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

// ── Demo tasks for new visitors (not signed in) ─────────────────────────────
// Flagged demo:true: they never sync, and they're cleared when you sign in.
// Editing a demo task in the pop-up turns it into a real task of yours.
function seedDemo() {
  const t = today(), now = new Date().toISOString();
  const D = (id, cat, title, x = {}) => ({ ...newItem(cat, title, x), id: 'demo-' + id, demo: true, createdAt: now });
  const past = n => [...Array(n)].map((_, k) => addDays(t, -(k + 1)));
  [D('return', 'errands', 'Return package to UPS', { due: addDays(t, -1) }),
   D('oil', 'errands', 'Oil change', { due: addDays(t, 6) }),
   D('dentist', 'errands', 'Call dentist to book cleaning', { ctx: ['phone'], priority: 'high' }),
   D('milk', 'shopping', 'Milk', { store: 'Groceries' }), D('eggs', 'shopping', 'Eggs', { store: 'Groceries' }),
   D('towels', 'shopping', 'Paper towels', { store: 'Costco' }),
   D('headphones', 'shopping', 'Refund headphones', { store: 'Online', refund: true }),
   D('vacuum', 'household', 'Vacuum', { recur: { n: 1, unit: 'week' }, due: t }),
   D('counters', 'household', 'Clean countertops', { recur: { n: 3, unit: 'day' }, due: addDays(t, 1) }),
   D('laundry', 'household', 'Laundry', { recur: { n: 1, unit: 'week' }, due: addDays(t, 3) }),
   D('workout', 'daily', 'Workout', { history: [t, ...past(4)] }), D('read', 'daily', 'Read 20 minutes', { history: [t, ...past(2)] }),
   D('stretch', 'daily', 'Stretch 10 minutes', { history: [addDays(t, -1), addDays(t, -3)] }),
   D('yoga', 'gym', 'Yoga class', { due: addDays(t, 1), dueTime: '18:00', recur: { n: 1, unit: 'week' } }),
   D('run', 'gym', 'Evening run', { due: addDays(t, (6 - new Date().getDay() + 7) % 7 || 7) }),
   D('card', 'finance', 'Pay credit card bill', { ctx: ['laptop', 'phone'], recur: { n: 1, unit: 'month' }, due: addDays(t, 4) }),
   D('rebalance', 'finance', 'Rebalance investments', { recur: { n: 3, unit: 'month' }, due: addDays(t, 14) }),
   D('401k', 'finance', 'Review 401k contributions', { priority: 'low' }),
   D('resume', 'desk', 'Update resume', { priority: 'medium', pinned: true }),
   D('inbox', 'desk', 'Reply to emails', { due: t }),
   D('trip', 'general', 'Plan weekend trip', { pinned: true }),
   D('book', 'general', 'Pick the next book club book', {}),
  ].forEach(i => items.push(i));
  // a little past activity so the Activity page isn't empty
  items.push({ ...newItem('desk', 'Set up budget spreadsheet', { priority: 'high' }), id: 'demo-done1', demo: true, done: true, doneAt: new Date(Date.now() - 86400000).toISOString() });
  items.push({ ...newItem('errands', 'Drop off dry cleaning'), id: 'demo-done2', demo: true, done: true, doneAt: new Date(Date.now() - 2 * 86400000).toISOString() });
  items.push({ id: 'demo-sl1', cat: '_list', demo: true, name: 'Weekend groceries', stores: ['Groceries'], itemIds: ['demo-milk', 'demo-eggs'], createdAt: new Date().toISOString() });
  items.push({ id: 'demo-sl2', cat: '_list', demo: true, name: 'Costco run', stores: [], itemIds: ['demo-towels'], createdAt: new Date().toISOString() });
}
const hasDemo = () => items.some(i => i.demo && !i.deleted);
function clearDemo() { items = items.filter(i => !i.demo); dirty = new Set([...dirty].filter(id => !id.startsWith('demo-'))); persist(); }

// Signed-out mode is generic: your own tasks (and name) are set aside on this device and only demo
// tasks are shown. Signing in brings them back and uploads anything that hadn't synced yet.
function stashPersonal() {
  const personal = items.filter(i => !i.demo);
  if (personal.length) {
    const m = new Map(load(LS_STASH, []).map(i => [i.id, i]));
    personal.forEach(i => { const o = m.get(i.id); if (!o || (i.updatedAt || '') >= (o.updatedAt || '')) m.set(i.id, i); });
    localStorage.setItem(LS_STASH, JSON.stringify([...m.values()]));
  }
  items = items.filter(i => i.demo); dirty = new Set();
  if (meta.name) { meta.stashedName = meta.name; meta.name = ''; }
  meta.demoCleared = false;
  if (!hasDemo()) seedDemo();
  meta.seeded = true; persist();
}
function restoreStash() {
  const stash = load(LS_STASH, []); if (!stash.length) return;
  const m = new Map(items.map(i => [i.id, i]));
  stash.map(migrateItem).forEach(i => { const o = m.get(i.id); if (!o || (i.updatedAt || '') > (o.updatedAt || '')) m.set(i.id, i); });
  items = [...m.values()]; localStorage.removeItem(LS_STASH); persist();
}

// Setup banner: shown until you're signed in and have a name (dismissible per visit)
function setupBanner() {
  if (ui.bannerHidden || ui.tab !== 'now') return '';
  const needAcct = !user, needName = !profileName();
  if (!needAcct && !needName && !hasDemo()) return '';
  const msg = hasDemo() ? 'These are demo tasks to show you around.' : 'Almost set up!';
  const asks = [needAcct && 'connect an account to save & sync your tasks', needName && 'add your name'].filter(Boolean);
  if (!asks.length && !hasDemo()) return '';
  return `<div class="setup-banner"><div class="sb-txt"><b>👋 ${msg}</b>${asks.length ? `<span>${asks.join(' and ').replace(/^./, c => c.toUpperCase())}.</span>` : ''}</div>
    <div class="sb-btns">${asks.length ? '<button class="primary" data-act="setup">Set up</button>' : ''}${hasDemo() ? '<button data-act="cleardemo">Clear demo tasks</button>' : ''}</div>
    <button class="sb-x" data-act="hidebanner" aria-label="Dismiss">✕</button></div>`;
}

// ── Events ──────────────────────────────────────────────────────────────────
document.addEventListener('click', async e => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; ui.drawer = false; ui.openList = null; ui.catPage = null; ui.listsPage = null; ui.archPage = null; ui.donePage = null; meta.tab = ui.tab; if (CATS[ui.tab]) meta.lastCat = ui.tab; persist(); render(); window.scrollTo(0, 0); return; }
  if (e.target.closest('#bellBtn')) { if (ui.tab !== 'notifications') { ui.nav = 'fwd'; ui.tab = 'notifications'; ui.openList = null; ui.catPage = null; } ui.drawer = false; meta.tab = ui.tab; persist(); render(); window.scrollTo(0, 0); return; }
  if (e.target.closest('#settingsBtn')) { ui.tab = 'settings'; ui.drawer = false; render(); return; }
  if (e.target.closest('#menuBtn') && document.body.classList.contains('sub-page')) { $('#view > .link.back')?.click(); return; }   // v1.50
  if (e.target.closest('#menuBtn') || e.target.closest('#scrim')) { ui.drawer = !ui.drawer && !e.target.closest('#scrim'); render(); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const id = a.closest('.item')?.dataset.id, act = a.dataset.act;
  if (act === 'toggle') { const it = byId(id); doneTodayRep(it) ? uncomplete(id) : isOpen(it) ? complete(id) : uncomplete(id); touchList(listsOfItem(id)); }
  else if (act === 'edit') openSheet({ ...byId(id) }, false);
  else if (act === 'menu') { ui.drawer = true; render(); }
  else if (act === 'pin') { const it = byId(a.closest('.item').dataset.id); upsertItem({ ...it, pinned: !it.pinned }); }
  else if (act === 'pinlist') togglePinList(ui.tab);
  else if (act === 'pinlistid') togglePinListId(a.dataset.id);
  else if (act === 'setup') { ui.tab = 'settings'; render(); window.scrollTo(0, 0); }
  else if (act === 'cleardemo') { clearDemo(); meta.demoCleared = true; persist(); render(); toast('Demo tasks cleared — tap + to add your own'); }
  else if (act === 'hidebanner') { ui.bannerHidden = true; render(); }
  else if (act === 'share') openShareSheet();
  else if (act === 'inv-accept') acceptInvite(myInvites.find(i => i.id === a.dataset.id));
  else if (act === 'inv-decline') declineInvite(myInvites.find(i => i.id === a.dataset.id));
  else if (act === 'inv-cancel') cancelInvite(a.dataset.id);
  else if (act === 'leave-hh') { if (confirmLeaveHH()) leaveHousehold(); }
  else if (act === 'copy-invite') { navigator.clipboard?.writeText(a.dataset.msg).then(() => toast('Invite message copied'), () => toast('Couldn\'t copy — select the text instead')); }
  else if (act === 'forgot') { ui.forgot = 'request'; syncMsg = ''; const em = a.closest('form')?.email?.value; if (em) ui.lastEmail = em.trim(); render(); }
  else if (act === 'forgot-cancel') { ui.forgot = null; syncMsg = ''; render(); }
  else if (act === 'forgot-resend') { await sendRecovery(ui.forgotEmail); if (ui.forgot === 'code') toast('Reset email sent again'); }
  else if (act === 'changepw') openNewPasswordSheet(false);
  else if (act === 'alertsall') { ui.showAlerts = !ui.showAlerts; render(); }
  else if (act === 'nffilter') { ui.nfFilter = a.dataset.v; render(); }
  else if (act === 'nfopen') openNotif(a.dataset.nid);
  else if (act === 'nfclearall') clearAllNotifs();
  else if (act === 'reordermode') { ui.reorderMode = !ui.reorderMode; render(); }
  else if (act === 'favremove') unpinThing(a.dataset.kind, a.dataset.id);   // v1.47
  else if (act === 'dnd-toggle') toggleDnd();
  else if (act === 'open-dnd') openDndSettings();
  else if (act === 'dnd-auto') { const q = quietPrefs(), auto = !q.auto, o = dndOverride(q);
    // keep a switch you flipped yourself, but let the new schedule take over at its next change
    saveQuiet({ auto, override: o && o.on ? { on: true, until: auto ? nextChange({ ...q, auto }) : null } : null }); }
  else if (act === 'dnd-per') { const q = quietPrefs(), per = a.dataset.v; if (per === 'each' && !q.days) { const days = {}; for (let wd = 0; wd < 7; wd++) days[wd] = { on: true, from: q.from, to: q.to }; saveQuiet({ per, days }); } else saveQuiet({ per }); }
  else if (act === 'dnd-day-on') { const q = quietPrefs(), wd = +a.dataset.wd, c = dayCfg(q, wd); saveQuiet({ days: { ...(q.days || {}), [wd]: { ...c, on: !c.on } } }); }
  else if (act === 'ringspan') { ui.ringSpan = a.dataset.v; meta.ringSpan = ui.ringSpan; persist(); render(); }
  else if (act === 'ringgoals') openRingGoals();
  else if (act === 'skipnext') { const it = byId(id); if (it) skipNextCycle(it); }
  else if (act === 'unskip') { const it = byId(id); if (it) unskipCycle(it); }
  else if (act === 'locked') { const it = byId(id); if (it) toast(`Opens ${fmtDate(isSkipping(it) ? startsOn(it) : startsOn(it))} — you can check it off then`); }
  else if (act === 'catspan') { ui.catSpan = a.dataset.v; render(); }
  else if (act === 'togglecat') toggleCategory(a.dataset.cat);
  else if (act === 'addcat') openCatEditor(null);
  else if (act === 'editcat') openCatEditor(a.dataset.cat);
  else if (act === 'editname') { ui.editingName = true; render(); setTimeout(() => $('.acct-name-edit input')?.focus(), 0); }
  else if (act === 'editavatar') openAvatarEditor();
  else if (act === 'goal') { upsertItem({ ...prefs(), goal: Number(a.dataset.v) }); }
  else if (act === 'remind-on') enableReminders();
  else if (act === 'remind-off') disableReminders();
  else if (act === 'remind-test') testReminder();
  else if (act === 'remind-hour') toggleReminderHour(Number(a.dataset.v));
  else if (act === 'new') {
    if (!a.dataset.cat && listKinds().includes(ui.tab) && ui.openList && listById(ui.openList)) { const l = listById(ui.openList), k = listKind(l); ui.drawer = false; openSheet(newItem(k, '', l.dflt ? { store: l.name } : {}), true, { list: l.id }); return; }   // v1.46 (v1.49: always the list's own category, even one you don't have)
    const cat = a.dataset.cat || (CATS[ui.tab] ? ui.tab : 'general'); // from Now/Pinned/Activity, unmatched tasks land in General
    ui.drawer = false; render();
    openSheet(newItem(cat, '', a.dataset.store ? { store: a.dataset.store } : {}), true);
  }
  else if (act === 'newlist') openListSheet(null, a.dataset.kind || 'shopping');
  else if (act === 'openlist' && listHome(listById(a.dataset.id)) === 'shared' && !(prefs().sharedCatNo || []).includes(listKind(listById(a.dataset.id))) && !a.dataset.go) askAddSharedCat(listById(a.dataset.id), a);   // v1.49
  else if (act === 'openlist') { const k = listHome(listById(a.dataset.id)) || 'general'; if (ui.listsPage !== k) ui.listsPage = null; if (ui.archPage !== k) ui.archPage = null; ui.nav = 'fwd'; ui.tab = k; ui.openList = a.dataset.id; meta.tab = k; meta.lastCat = k; persist(); touchList(a.dataset.id); render(); window.scrollTo(0, 0); }
  else if (act === 'alllists') { ui.nav = 'fwd'; ui.listsPage = a.dataset.kind; ui.openList = null; render(); window.scrollTo(0, 0); }
  else if (act === 'alllists-back') { ui.nav = 'back'; ui.listsPage = null; render(); window.scrollTo(0, 0); }
  else if (act === 'tack') toggleTack(a.dataset.id);
  else if (act === 'catmenu') openCatMenu(a);
  else if (act === 'archive') { ui.nav = 'fwd'; ui.archPage = a.dataset.kind; ui.openList = null; ui.listsPage = null; render(); window.scrollTo(0, 0); }
  else if (act === 'listmenu') openListMenu(a, a.dataset.id);
  else if (act === 'list-addcat') { const l = listById(a.dataset.id); closeSheet(); addSharedCat(l); ui.tab = listKind(l); ui.openList = l.id; meta.tab = ui.tab; persist(); render(); toast(`Added ${srcCat(l).label}`); }   // v1.49
  else if (act === 'list-move') openMoveList(a.dataset.id);   // v1.50
  else if (act === 'catreorder') { ui.catReorder = !ui.catReorder; render(); }   // v1.51
  else if (act === 'list-reset') { closeSheet(); resetList(a.dataset.id); }
  else if (act === 'list-clear') { closeSheet(); clearList(a.dataset.id); }
  else if (act === 'done-back') { ui.nav = 'back'; ui.donePage = null; render(); window.scrollTo(0, 0); }
  else if (act === 'archive-back') { ui.nav = 'back'; ui.archPage = null; render(); window.scrollTo(0, 0); }
  else if (act === 'openleft') { const c = leftCopyById(a.dataset.id); if (c) { const k = CATS[c.kind] ? c.kind : 'general'; if (ui.archPage !== k) ui.archPage = null; ui.nav = 'fwd'; ui.tab = k; ui.openList = c.id; meta.tab = k; persist(); render(); window.scrollTo(0, 0); } }
  else if (act === 'leftmenu') openListMenu(a, a.dataset.id);
  else if (act === 'rejoin-share' || act === 'rejoin-no') answerRejoin(a.dataset.nid, act === 'rejoin-share');
  else if (act === 'allitems') { ui.allItems = { ...(ui.allItems || {}), [a.dataset.cat]: !ui.allItems?.[a.dataset.cat] }; render(); }
  else if (act === 'backlist') { ui.nav = 'back'; ui.openList = null; render(); }
  else if (act === 'editlist') openListSettings(listById(a.dataset.id));
  else if (act === 'deletelist') { const l = listById(a.dataset.id); closeSheet(); if (l) { upsertItem({ ...l, deleted: true }); ui.openList = null; render(); toast(`Deleted list “${l.name}”`, () => upsertItem({ ...l, deleted: false })); } }
  else if (act === 'addtolist') openAddToListSheet(listById(a.dataset.id));
  else if (act === 'removefromlist') { removeListItem(a.dataset.list, id); touchList(a.dataset.list); }
  else if (act === 'list-share') openListSettings(listById(a.dataset.id));
  else if (act === 'list-leave') { closeSheet(); confirmLeave(listById(a.dataset.id)); }
  else if (act === 'list-clone') { closeSheet(); openClone(a.dataset.id); }
  else if (act === 'list-invite-cancel') cancelListInvite(a.dataset.list, a.dataset.id);
  else if (act === 'list-inv-accept') acceptListInvite(myListInvites.find(i => i.id === a.dataset.id));
  else if (act === 'list-inv-decline') declineListInvite(myListInvites.find(i => i.id === a.dataset.id));
  else if (act === 'close') closeSheet();
  else if (act === 'placepick') openPlacePicker(false);
  else if (act === 'placeyes') { meta.whereAt = Date.now(); delete meta.promptShownAt; persist(); render(); }
  else if (act === 'placeno') openPlacePicker(true);
  else if (act === 'notnow' && listById(id)) { const l = listById(id); meta.notNow = { ...(meta.notNow || {}), [id]: today() }; persist(); render(); toast(`“${l.name}” hidden until tomorrow`, () => { delete meta.notNow[id]; persist(); render(); }); }   // v1.55
  else if (act === 'notnow') { const it = byId(id); if (it) { meta.notNow = { ...(meta.notNow || {}), [id]: today() }; persist(); render(); toast(`“${it.title}” hidden until tomorrow`, () => { delete meta.notNow[id]; persist(); render(); }); } }
  else if (act === 'recmore') { ui.recMore = { ...(ui.recMore || {}), [a.dataset.k]: !ui.recMore?.[a.dataset.k] }; render(); }
  else if (act === 'catpage') { ui.nav = 'fwd'; ui.tab = 'score'; ui.catPage = a.dataset.cat; ui.drawer = false; render(); window.scrollTo(0, 0); }
  else if (act === 'catpage-back') { ui.nav = 'back'; ui.catPage = null; render(); window.scrollTo(0, 0); }
  else if (act === 'where') { ui.where = a.dataset.v; ui.moreSugg = false; meta.where = ui.where; persist(); render(); }
  else if (act === 'moresugg') { ui.moreSugg = !ui.moreSugg; render(); }
  else if (act === 'hhnote') { meta.hhNoteSeen = true; persist(); render(); }
  else if (act === 'togglelists') { ui.listsExpanded = !ui.listsExpanded; render(); }
  else if (act === 'goto') { ui.tab = a.dataset.v; render(); }
  else if (act === 'whatsnew') { closeSheet(); if (ui.tab !== 'whatsnew') ui.prevTab = ui.tab; ui.nav = 'fwd'; ui.tab = 'whatsnew'; ui.drawer = false; render(); window.scrollTo(0, 0); }
  else if (act === 'whatsnew-back') { ui.nav = 'back'; ui.tab = ui.prevTab && ui.prevTab !== 'whatsnew' ? ui.prevTab : 'now'; render(); window.scrollTo(0, 0); }
  else if (act === 'shot') openShot(a.dataset.src, a.dataset.cap);
  else if (act === 'showdone') { ui.showDone[a.dataset.cat] = !ui.showDone[a.dataset.cat]; render(); }
  else if (act === 'clearcart') { items.filter(i => i.cat === 'shopping' && i.done && !i.deleted).forEach(i => upsertItem({ ...i, deleted: true }, { silent: true })); render(); }
  else if (act === 'export') exportBackup();
  else if (act === 'syncnow') pull();
  else if (act === 'signout') { await push(); await sb.auth.signOut(); unsubscribeShared(); if (listsChannel) { sb.removeChannel(listsChannel); listsChannel = null; } hh = null; meta.hh = null; myInvites = []; sharedLists = []; serverNotifs = []; meta.notifCache = []; if (notifChannel) { sb.removeChannel(notifChannel); notifChannel = null; } myListInvites = []; meta.sharedLists = []; stashPersonal(); ui.tab = 'now'; render(); toast('Signed out — your tasks are safe in your account'); }
  else if (act === 'forgetcfg') { delete meta.sbUrl; delete meta.sbKey; persist(); location.reload(); }
  else if (act === 'signup') {
    const f = a.closest('form'); const { error, data } = await sb.auth.signUp({ email: f.email.value, password: f.pw.value, options: { data: { name: (meta.name || '').trim() } } });
    syncMsg = error ? error.message : (data.session ? '' : 'Check your email to confirm, then sign in here.'); render();
  }
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  if (f.dataset.act === 'invite') { await inviteMember(f.email.value); return; }
  if (f.dataset.act === 'savename') { await saveName(f.elements.namedItem('name').value); return; }
  if (f.dataset.act === 'savecfg') {
    meta.sbUrl = f.url.value.trim(); meta.sbKey = f.key.value.trim(); persist(); await initSync(); render();
  } else if (f.dataset.act === 'signin') {
    ui.lastEmail = f.email.value.trim();
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value, password: f.pw.value });
    syncMsg = error ? (/invalid login/i.test(error.message) ? 'Wrong email or password. Tap “Forgot password?” to reset it.' : error.message) : ''; render();
  } else if (f.dataset.act === 'forgot-send') {
    await sendRecovery(f.email.value);
  } else if (f.dataset.act === 'forgot-code') {
    await recoverWithCode(f.code.value, f.pw.value, f.pw2.value);
  } else if (f.dataset.act === 'newpw') {
    await setNewPassword(f.pw.value, f.pw2.value);
  }
});
// ── Pull to refresh: sync with the cloud + check for an app update ─────────
const PTR_MAX = 110, PTR_TRIGGER = 64, PTR_HOLD = 56;
let ptr = null, refreshing = false;
const ptrEl = () => $('#ptr'), viewEl = () => $('#view');
function setPtr(px, { animate = false } = {}) {
  const el = ptrEl(), v = viewEl(), ready = px >= PTR_TRIGGER;
  [el, v].forEach(x => x.style.transition = animate ? 'transform .25s ease, opacity .25s ease' : 'none');
  v.style.transform = px ? `translateY(${px}px)` : '';
  el.style.opacity = Math.min(1, px / PTR_TRIGGER);
  el.style.transform = `translate(-50%, ${px - 44}px) rotate(${refreshing ? 0 : px * 3}deg)`;
  el.classList.toggle('ready', ready && !refreshing);
}
async function doRefresh() {
  refreshing = true; ptrEl().classList.add('spin'); setPtr(PTR_HOLD, { animate: true });
  const started = Date.now();
  const jobs = [];
  if (sb && user) jobs.push(pull());
  if ('serviceWorker' in navigator) jobs.push(navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}));
  await Promise.all(jobs);
  await new Promise(r => setTimeout(r, Math.max(0, 700 - (Date.now() - started))));   // let the spinner be seen
  refreshing = false; ptrEl().classList.remove('spin', 'ready'); setPtr(0, { animate: true });
  render();
  if (!cfg().url) toast('Refreshed');
  else if (!user) toast('Refreshed — sign in to sync with the cloud');
  else toast(syncState === 'error' ? `Sync failed: ${syncMsg}` : `Synced ✓  ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
}
document.addEventListener('touchstart', e => {
  if (refreshing || e.touches.length > 1 || window.scrollY > 0 || ui.drawer || !$('#sheet').classList.contains('hidden') || e.target.closest('.reorder-item')) { ptr = null; return; }
  ptr = { x: e.touches[0].clientX, y: e.touches[0].clientY, px: 0, active: false };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!ptr) return;
  const dx = e.touches[0].clientX - ptr.x, dy = e.touches[0].clientY - ptr.y;
  if (!ptr.active) {
    if (dy > 8 && dy > Math.abs(dx) * 1.2 && window.scrollY <= 0) ptr.active = true;
    else if (Math.abs(dx) > 8 || dy < -4) { ptr = null; return; }
    else return;
  }
  ptr.px = Math.min(PTR_MAX, Math.max(0, dy - 8) * 0.55);   // resistance
  setPtr(ptr.px);
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!ptr) return; const p = ptr; ptr = null;
  if (!p.active) return;
  if (p.px >= PTR_TRIGGER) { suppressClick = true; setTimeout(() => suppressClick = false, 300); doRefresh(); }
  else setPtr(0, { animate: true });
});
document.addEventListener('touchcancel', () => { if (ptr?.active) setPtr(0, { animate: true }); ptr = null; });

// ── v1.30.9: swipe gestures (phones and tablets) ────────────────────────────
// Edge swipe (from the left 24px) drags the side panel in; a right swipe anywhere else goes back.
const navKey = () => `${ui.tab}|${ui.openList || ''}|${ui.catPage || ''}|${ui.listsPage || ''}|${ui.archPage || ''}|${ui.donePage || ''}`;
function trackHistory() {
  const k = navKey();
  if (ui.lastKey && ui.lastKey !== k && !ui.skipHist) { (ui.hist ||= []).push(ui.lastKey); if (ui.hist.length > 20) ui.hist.shift(); }
  ui.skipHist = false; ui.lastKey = k;
}
function goBack() {
  const before = navKey();
  if (ui.openList) ui.openList = null;
  else if (ui.archPage) ui.archPage = null;   // v1.41: the Archived page
  else if (ui.donePage) ui.donePage = null;   // v1.45: Completed tasks
  else if (ui.listsPage) ui.listsPage = null;   // v1.40: the Lists page
  else if (ui.catPage) ui.catPage = null;
  else if (ui.tab === 'whatsnew') ui.tab = ui.prevTab && ui.prevTab !== 'whatsnew' ? ui.prevTab : 'now';
  else if (ui.tab === 'categories') ui.tab = 'settings';
  else {
    const h = ui.hist || []; while (h.length && h[h.length - 1] === before) h.pop();
    const k = h.pop(); if (!k) return false;
    const [tab, list, cat, lsp, arp, dp] = k.split('|'); ui.tab = tab; ui.openList = list || null; ui.catPage = cat || null; ui.listsPage = lsp || null; ui.archPage = arp || null; ui.donePage = dp || null;
  }
  const h = ui.hist || []; if (h.length && h[h.length - 1] === navKey()) h.pop();
  ui.skipHist = true; ui.nav = 'back'; ui.drawer = false; meta.tab = ui.tab; persist(); render(); window.scrollTo(0, 0);
  return true;
}
let gest = null;
const GEST_EDGE = 24, GEST_BACK = 70;
const gestBlocked = t => window.innerWidth >= 900 || swOpen || swipe?.active || !$('#sheet').classList.contains('hidden') || reorder || refreshing
  || t.closest('input, textarea, select, .wn-shots, .ring-week, .wheel, .drag-handle');
document.addEventListener('touchstart', e => {
  gest = null; if (e.touches.length !== 1 || gestBlocked(e.target)) return;
  const x = e.touches[0].clientX, y = e.touches[0].clientY;
  gest = { x, y, dx: 0, dy: 0, mode: ui.drawer ? 'close' : x <= GEST_EDGE ? 'edge' : 'back', active: false, t: Date.now() };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!gest) return;
  gest.dx = e.touches[0].clientX - gest.x; gest.dy = e.touches[0].clientY - gest.y;
  if (!gest.active) {
    if (Math.abs(gest.dy) > 12 && Math.abs(gest.dy) > Math.abs(gest.dx)) { gest = null; return; }   // vertical: scrolling / pull to refresh
    if (Math.abs(gest.dx) < 12) return;
    if ((gest.mode === 'close' && gest.dx > 0) || (gest.mode !== 'close' && gest.dx < 0)) { gest = null; return; }   // wrong way (swipe-left-to-delete lives here)
    gest.active = true; ptr = null; swipe = null;
  }
  if (gest.mode === 'edge' || gest.mode === 'close') {
    const d = $('#drawer'), w = d.offsetWidth, off = gest.mode === 'edge' ? Math.min(0, -w + gest.dx) : Math.min(0, gest.dx);
    d.style.transition = 'none'; d.style.transform = `translateX(${off}px)`;
    const sc = $('#scrim'); sc.style.transition = 'none'; sc.style.opacity = String(1 + off / w); sc.style.pointerEvents = 'none';
  }
}, { passive: true });
function gestEnd() {
  const g = gest; gest = null; if (!g || !g.active) return;
  suppressClick = true; setTimeout(() => suppressClick = false, 300);
  const d = $('#drawer'), sc = $('#scrim'), w = d.offsetWidth, fast = Date.now() - g.t < 250 && Math.abs(g.dx) > 40;
  if (g.mode === 'edge' || g.mode === 'close') {
    [d, sc].forEach(x => { x.style.transition = ''; x.style.transform = ''; x.style.opacity = ''; x.style.pointerEvents = ''; });
    ui.drawer = g.mode === 'edge' ? (g.dx > w / 3 || fast) : !(-g.dx > w / 3 || fast);
    render(); return;
  }
  if (g.dx > GEST_BACK && Math.abs(g.dy) < g.dx * 0.6) goBack();
}
document.addEventListener('touchend', gestEnd);
document.addEventListener('touchcancel', () => { if (gest?.active) { gest.dx = 0; gestEnd(); } gest = null; });

// ── Swipe left (touch or mouse) — v1.31.2 red pill ─────────────────────────
// Short swipe: the row stays open with a red pill (tap it to act, tap anywhere else to close).
// Long swipe (past ~55% of the row): acts straight away. On Pinned the action is "unpin"; elsewhere "delete".
let swipe = null, suppressClick = false, swOpen = null;
const SW_OPEN = 100, SW_MIN = 60, SW_LONG_MIN = 200;
// v1.32.3: a long swipe must cross 55% of the row AND at least 200px, so narrow cards don't act on a normal swipe
const isLongSwipe = (dx, el) => -dx > Math.max(el.offsetWidth * 0.55, SW_LONG_MIN);
const swItemOf = t => t.closest('.swipe > .sw-item, .swipe > .item');
// v1.36.3: size the pill to the gap the row leaves (a dot first, then a pill up to 52px tall, 8px from each side);
// `fill` = long swipe: the pill takes the whole row. The row's right corners round off as it moves.
function pillTo(wrap, gap, anim, fill = false) {
  const pill = wrap.querySelector(':scope > .swipe-bg .swipe-pill'), el = wrap.querySelector(':scope > .sw-item, :scope > .item'); if (!pill) return;
  const w = Math.max(0, (fill ? wrap.offsetWidth : gap) - 16), h = Math.min(52, Math.max(0, wrap.offsetHeight - 16), w);
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  pill.style.transition = anim ? `width .2s ${ease}, height .2s ${ease}` : 'none';
  pill.style.width = w + 'px'; pill.style.height = h + 'px';
  pill.classList.toggle('show-ic', w >= (pill.classList.contains('clear') ? 64 : 40));
  if (el && !wrap.classList.contains('swipe-card')) { const r = gap > 0 ? Math.min(16, gap / 4) + 'px' : ''; el.style.borderTopRightRadius = r; el.style.borderBottomRightRadius = r; }
}
function closeSwipe(anim = true) {
  if (!swOpen) return; const el = swOpen.el; swOpen = null;
  el.style.transition = anim ? '' : 'none'; el.style.transform = '';
  const w = el.parentElement; pillTo(w, 0, anim); setTimeout(() => w.classList.remove('swiping', 'open'), 200);
}
function swipeAct(wrap) {
  const id = wrap.dataset.id, kind = wrap.dataset.kind || 'task', mode = wrap.dataset.swipe || 'delete';
  const el = wrap.querySelector(':scope > .sw-item, :scope > .item');
  swOpen = null; el.style.transform = 'translateX(-110%)'; pillTo(wrap, 0, true, true);
  wrap.style.height = wrap.offsetHeight + 'px'; requestAnimationFrame(() => wrap.classList.add('collapsing'));
  setTimeout(() => mode === 'unpin' ? unpinThing(kind, id) : mode === 'clear' ? clearNotif(id) : removeItem(id), 220);
}
function unpinThing(kind, id) {
  const before = JSON.parse(JSON.stringify(prefs()));
  if (kind === 'task') { const it = byId(id); if (!it) return; upsertItem({ ...it, pinned: false }); toast(`Removed ${it.title} from Favorites`, () => upsertItem({ ...byId(id), pinned: true })); return; }
  const p = { ...prefs() }, label = kind === 'cat' ? CATS[id]?.label : listById(id)?.name;
  if (kind === 'cat') p.pinnedLists = (p.pinnedLists || []).filter(k => k !== id); else p.pinnedListIds = (p.pinnedListIds || []).filter(k => k !== id);
  upsertItem(p); toast(`Removed ${label || ''} from Favorites`, () => upsertItem({ ...prefs(), pinnedLists: before.pinnedLists, pinnedListIds: before.pinnedListIds }));
}
document.addEventListener('pointerdown', e => {
  if (swOpen && !e.target.closest('[data-swipe-go]')) { closeSwipe(); swOpen = null; suppressClick = true; setTimeout(() => suppressClick = false, 300); return; }
  const el = swItemOf(e.target); if (!el || e.button > 0 || el.parentElement.classList.contains('ro') || e.target.closest('.drag-handle') || e.target.closest('.fav-edit .fav-sort')) return;   // v1.47: no swipes while editing Favorites  // v1.32.1: swipe works in edit mode too, except from the ≡ handle
  swipe = { el, x: e.clientX, y: e.clientY, dx: 0, base: swOpen?.el === el ? -SW_OPEN : 0, active: false };
});
document.addEventListener('pointermove', e => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (!swipe.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; } // vertical scroll
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) && (dx < 0 || swipe.base)) { swipe.active = true; swipe.el.style.transition = 'none'; swipe.el.parentElement.classList.add('swiping'); }
    else return;
  }
  swipe.dx = Math.min(0, swipe.base + dx);
  swipe.el.style.transform = `translateX(${swipe.dx}px)`;
  const armed = isLongSwipe(swipe.dx, swipe.el);
  swipe.el.parentElement.classList.toggle('armed', armed);
  pillTo(swipe.el.parentElement, -swipe.dx, armed !== swipe.armed, armed); swipe.armed = armed;
});
const endSwipe = () => {
  if (!swipe) return; const s = swipe; swipe = null;
  if (!s.active) return;
  suppressClick = true; setTimeout(() => suppressClick = false, 300);
  const w = s.el.parentElement; s.el.style.transition = ''; w.classList.remove('armed');
  if (isLongSwipe(s.dx, s.el)) swipeAct(w);
  else if (-s.dx > SW_MIN) { if (swOpen && swOpen.el !== s.el) closeSwipe(); s.el.style.transform = `translateX(${-SW_OPEN}px)`; pillTo(w, SW_OPEN, true); w.classList.add('open'); swOpen = { el: s.el, y: window.scrollY }; }
  else { s.el.style.transform = ''; pillTo(w, 0, true); if (swOpen?.el === s.el) swOpen = null; setTimeout(() => w.classList.remove('swiping', 'open'), 200); }
};
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);
document.addEventListener('click', e => { const go = e.target.closest('[data-swipe-go]'); if (!go) return; e.preventDefault(); e.stopPropagation(); swipeAct(go.closest('.swipe')); }, true);
// v1.32.2: ignore tiny scrolls (iPhone address bar / rubber-band); close once the page really moves
document.addEventListener('scroll', () => { if (swOpen && Math.abs(window.scrollY - (swOpen.y ?? window.scrollY)) > 10) closeSwipe(); }, { passive: true });

// ── v1.48: sheet headers use round buttons (like the list page's ‹): the left Cancel / ‹ Back becomes a round ‹,
// the right confirm (Save, Add, Create, Done…) a round ✓. The words stay as accessible labels. "Clear" stays text.
const CHECK_IC = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function roundHeaders(root) {
  root.querySelectorAll('.panel-h:not([data-rh])').forEach(h => {
    h.dataset.rh = '1';
    const k = [...h.children], l = k[0], r = k.length > 1 ? k[k.length - 1] : null;
    if (l?.tagName === 'BUTTON' && /^(cancel|‹ back|done)$/i.test(l.textContent.trim())) { l.setAttribute('aria-label', l.textContent.trim().replace('‹ ', '')); l.classList.add('ph-round'); l.innerHTML = BACK_IC; }
    else if (l?.tagName === 'SPAN' && !l.textContent.trim()) l.classList.add('ph-sp');
    if (r?.tagName === 'BUTTON' && !/^clear$/i.test(r.textContent.trim())) { r.setAttribute('aria-label', r.textContent.trim()); r.classList.add('ph-round', 'ph-ok'); r.innerHTML = CHECK_IC; }
  });
}
new MutationObserver(() => roundHeaders(document.getElementById('sheet'))).observe(document.getElementById('sheet'), { childList: true, subtree: true });

// ── v1.47: Favorites — press and hold to edit, then drag cards and rows in place ──
// A hold (480 ms; 220 ms once editing) on anything in a .fav-sort picks it up. The first hold turns on edit mode
// (the page redraws with − badges and Done; the item is picked up again by its id). The item follows the finger
// in 2D; the others glide aside (FLIP). Moving 8px before the hold fires is a scroll or a swipe, not a drag.
let fav = null;
const favItemOf = t => { const c = t.closest?.('.fav-sort > [data-id]'); return c && !t.closest('.fav-x') ? c : null; };
function favDown(t, x, y) {
  const el = favItemOf(t); if (!el || fav) return;
  fav = { id: el.dataset.id, sort: el.parentElement.dataset.reorder, x0: x, y0: y, x, y, el: null,
    timer: setTimeout(() => favLift(), ui.reorderMode ? 220 : 480) };
}
function favLift() {
  if (!fav || swipe?.active) { fav = null; return; }
  if (!ui.reorderMode) { ui.reorderMode = true; closeSwipe?.(); render(); }
  const el = document.querySelector(`#view .fav-sort[data-reorder="${fav.sort}"] > [data-id="${CSS.escape(fav.id)}"]`); if (!el) { fav = null; return; }
  const r = el.getBoundingClientRect();
  Object.assign(fav, { el, cont: el.parentElement, gx: fav.x - r.left, gy: fav.y - r.top, active: true });
  swipe = null; ptr = null; suppressClick = true;
  try { navigator.vibrate && navigator.vibrate(12); } catch {}
  el.classList.add('fav-dragging'); document.body.classList.add('reordering');
  favMove(fav.x, fav.y);
}
function favMove(x, y) {
  if (!fav) return; fav.x = x; fav.y = y;
  if (!fav.active) { if (Math.hypot(x - fav.x0, y - fav.y0) > 8) { clearTimeout(fav.timer); fav = null; } return; }
  const { el, cont } = fav, rows = !cont.classList.contains('pin-grid');   // v1.47.1: lists and tasks move up and down only; category cards move freely
  const follow = () => { el.style.transition = 'none'; el.style.transform = ''; const r = el.getBoundingClientRect();
    el.style.transform = rows ? `translateY(${Math.round(y - fav.gy - r.top)}px)` : `translate(${Math.round(x - fav.gx - r.left)}px, ${Math.round(y - fav.gy - r.top)}px) scale(1.04)`; };
  follow();
  const kids = [...cont.children], me = kids.indexOf(el), firsts = kids.filter(c => c !== el).map(c => [c, c.getBoundingClientRect()]);
  if (rows) {   // like the old handle drag: place the row before the first sibling whose middle is below the dragged row's middle
    const mid = (y - fav.gy) + el.offsetHeight / 2;
    const target = kids.find(c => c !== el && mid < c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2) || null;
    if (target ? el.nextElementSibling === target : cont.lastElementChild === el) return;
    if (target) cont.insertBefore(el, target); else cont.appendChild(el);
  } else {
    const hit = kids.find(c => { if (c === el) return false; const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    if (!hit) return;
    if (kids.indexOf(hit) > me) hit.after(el); else hit.before(el);
  }
  follow();
  for (const [c, r0] of firsts) { const r1 = c.getBoundingClientRect(), dx = r0.left - r1.left, dy = r0.top - r1.top; if (!dx && !dy) continue;
    c.style.transition = 'none'; c.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(() => { c.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; c.style.transform = ''; }); }
}
function favUp() {
  if (!fav) return; const f = fav; fav = null; clearTimeout(f.timer);
  if (!f.active) return;
  setTimeout(() => suppressClick = false, 300);
  f.el.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; f.el.style.transform = '';
  f.el.classList.remove('fav-dragging'); document.body.classList.remove('reordering');
  const ids = [...f.cont.children].map(c => c.dataset.id).filter(Boolean), key = ({ lists: 'pinnedLists', plists: 'pinnedListIds' })[f.sort] || 'pinnedOrder';
  upsertItem({ ...prefs(), [key]: ids }, { silent: true });
}
document.addEventListener('touchstart', e => { if (e.touches.length === 1) favDown(e.target, e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
document.addEventListener('touchmove', e => { if (!fav) return; if (fav.active) e.preventDefault(); favMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
document.addEventListener('touchend', favUp); document.addEventListener('touchcancel', favUp);
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' && e.button === 0) favDown(e.target, e.clientX, e.clientY); });
document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' && fav) favMove(e.clientX, e.clientY); });
document.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') favUp(); });
document.addEventListener('scroll', () => { if (fav && !fav.active) { clearTimeout(fav.timer); fav = null; } }, { passive: true });
document.addEventListener('contextmenu', e => { if (e.target.closest?.('.fav-sort')) e.preventDefault(); });
// while editing, taps on favorites don't open them (only − and Done act)
document.addEventListener('click', e => { if (e.target.closest?.('.fav-edit .fav-sort') && !e.target.closest('.fav-x')) { e.preventDefault(); e.stopPropagation(); } }, true);

// ── Reorder pinned tasks via a drag handle (tap "Reorder" to show handles) ──
// Long-press was unreliable on iOS (it triggers text selection / the callout
// menu before a drag can start), so dragging begins from an explicit handle:
// no delay, and the handle's touch-action:none stops the page from scrolling.
let reorder = null;
function reorderBegin(target, y) {
  const handle = target.closest && target.closest('.drag-handle'); if (!handle) return false;
  const el = handle.closest('.swipe.reorder-item'); if (!el) return false;
  // grab = where the finger sits inside the row, so the row tracks the finger exactly
  reorder = { el, cont: el.parentElement, grab: y - el.getBoundingClientRect().top };
  swipe = null; ptr = null;
  try { navigator.vibrate && navigator.vibrate(10); } catch {}
  el.classList.add('reorder-dragging'); document.body.classList.add('reordering');
  moveReorder(y);
  return true;
}
// The dragged row follows the finger; displaced rows glide to their new spots (FLIP).
function moveReorder(y) {
  const el = reorder.el, cont = reorder.cont; if (!cont) return;
  const follow = () => { el.style.transition = 'none'; el.style.transform = ''; const nat = el.getBoundingClientRect().top; el.style.transform = `translateY(${Math.round((y - reorder.grab) - nat)}px)`; };
  follow();
  const mid = (y - reorder.grab) + el.offsetHeight / 2;
  let target = null;
  for (const s of cont.children) { if (s === el) continue; const sr = s.getBoundingClientRect(); if (mid < sr.top + sr.height / 2) { target = s; break; } }
  const willMove = target ? el.nextSibling !== target : cont.lastElementChild !== el;
  if (!willMove) return;
  const others = [...cont.children].filter(c => c !== el);
  const firsts = others.map(c => [c, c.getBoundingClientRect().top]);
  if (target) cont.insertBefore(el, target); else cont.appendChild(el);
  follow();                                     // re-anchor under the finger after the DOM move
  for (const [c, top0] of firsts) {             // animate the rows that shifted
    const dy = top0 - c.getBoundingClientRect().top;
    if (!dy) continue;
    c.style.transition = 'none'; c.style.transform = `translateY(${dy}px)`;
    requestAnimationFrame(() => { c.style.transition = 'transform .18s cubic-bezier(.2,.8,.2,1)'; c.style.transform = ''; });
  }
}
function reorderEnd() {
  if (!reorder) return;
  const r = reorder; reorder = null;
  suppressClick = true; setTimeout(() => suppressClick = false, 300);
  // let the lifted row settle into place rather than snapping
  r.el.style.transition = 'transform .18s cubic-bezier(.2,.8,.2,1)'; r.el.style.transform = '';
  r.el.classList.remove('reorder-dragging');
  document.body.classList.remove('reordering');
  const ids = [...r.cont.children].map(c => c.dataset.id).filter(Boolean);
  if (r.cont.dataset.reorder === 'cats') {   // v1.27.4: category order (shown and hidden groups keep their own order)
    const hid = hiddenCats(), rest = allMyCats().map(([k]) => k).filter(k => !ids.includes(k));
    const order = r.cont.dataset.group === 'hidden' ? [...rest.filter(k => !hid.has(k)), ...ids, ...rest.filter(k => hid.has(k))] : [...ids, ...rest];
    saveCatPrefs({ order }, { silent: true }); return;
  }
  const cur = prefs(), key = ({ lists: 'pinnedLists', plists: 'pinnedListIds' })[r.cont.dataset.reorder] || 'pinnedOrder';
  // persist silently so the in-flight settle animation isn't interrupted by a re-render
  upsertItem({ ...cur, [key]: ids }, { silent: true });
}
// Touch (iOS / Android)
document.addEventListener('touchstart', e => { if (e.touches.length === 1) reorderBegin(e.target, e.touches[0].clientY); }, { passive: true });
document.addEventListener('touchmove', e => { if (reorder) { e.preventDefault(); moveReorder(e.touches[0].clientY); } }, { passive: false });
document.addEventListener('touchend', reorderEnd);
document.addEventListener('touchcancel', reorderEnd);
// Mouse / pen (desktop)
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' && e.button === 0) reorderBegin(e.target, e.clientY); });
document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' && reorder) moveReorder(e.clientY); });
document.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') reorderEnd(); });
document.addEventListener('pointercancel', e => { if (e.pointerType !== 'touch') reorderEnd(); });

document.addEventListener('change', e => {
  if (e.target.dataset.act === 'import' && e.target.files[0]) importBackup(e.target.files[0]);
  const da = e.target.dataset.act || '';
  if ((da === 'dnd-from' || da === 'dnd-to') && /^\d\d:\d\d$/.test(e.target.value)) saveQuiet({ [da === 'dnd-from' ? 'from' : 'to']: e.target.value });
  if ((da === 'dnd-day-from' || da === 'dnd-day-to') && /^\d\d:\d\d$/.test(e.target.value)) {
    const q = quietPrefs(), wd = +e.target.dataset.wd, c = dayCfg(q, wd);
    saveQuiet({ days: { ...(q.days || {}), [wd]: { ...c, [da === 'dnd-day-from' ? 'from' : 'to']: e.target.value } } });
  }
});
// v1.27.3: an unanswered "Still at …?" resets the place to Anywhere the next time the app is opened
function resetUnansweredPlace(minAgeMs = 0) {
  if (ui.where !== 'all' && meta.promptShownAt && Date.now() - meta.promptShownAt >= minAgeMs) {
    ui.where = 'all'; meta.where = 'all'; meta.greet = null; delete meta.promptShownAt; delete meta.whereAt; persist();
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { resetUnansweredPlace(10 * 60 * 1000); render(); pull(); } });
setInterval(() => { if (!document.hidden) pull(); }, 120000);

// ── Boot ────────────────────────────────────────────────────────────────────
const openedFromResetLink = /type=recovery/.test(location.hash) || /type=recovery/.test(location.search);
// Supabase sends you back with #error=…&error_code=otp_expired when a link was already used or expired
const authLinkError = (() => { const q = new URLSearchParams(location.hash.slice(1) + '&' + location.search.slice(1)); return q.get('error_code') || q.get('error'); })();
if (authLinkError) {
  history.replaceState(null, '', location.pathname);
  ui.tab = 'settings'; ui.forgot = 'request';
  setTimeout(() => recMsg(/expired|otp/i.test(authLinkError)
    ? 'That reset link expired or was already used (each link works once). Send a new email below — or use the code from it.'
    : 'That sign-in link didn\'t work. Send a new reset email below.'), 50);
}
{
  const hasSession = Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k));
  if (!hasSession && items.some(i => !i.demo)) stashPersonal();          // signed out → generic demo view
  else if (!hasSession && !items.length && !meta.demoCleared) { seedDemo(); meta.seeded = true; persist(); }
}
if (location.hash === '#notifications') { ui.tab = 'notifications'; history.replaceState(null, '', location.pathname + location.search); }
navigator.serviceWorker?.addEventListener?.('message', e => { if (e.data?.open === 'notifications') { ui.nav = 'fwd'; ui.tab = 'notifications'; ui.drawer = false; render(); window.scrollTo(0, 0); } });
resetUnansweredPlace();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  // Always check for a new version (bypassing the browser cache), and reload once when it takes over.
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden && reg) reg.update?.().catch(() => {}); });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
render();
checkWhatsNew();
initSync();
checkPush();
// v1.39: keyboard access for the tappable after-hours card
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-act="open-dnd"]')) { e.preventDefault(); openDndSettings(); } });
