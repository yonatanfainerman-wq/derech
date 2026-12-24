import * as C from './core.js';
const API = 'https://api.transitous.org/api', STRIDE = 'https://open-bus-stride-api.hasadna.org.il';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const P = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', back: '<path d="m9 5 7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  home: '<path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/>', work: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>', loc: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  swap: '<path d="M8 5v14l-3.5-3.5M16 19V5l3.5 3.5"/>', walk: '<circle cx="13" cy="4.3" r="1.6"/><path d="m9 21 2.4-6L9.5 12l1-4.5 3 .5 1.5 3 2.5 1M10.500 7.500 7.500 9.500 7 12.500M12 14l2.500 2.500 1 4.500"/>',
  bus: '<rect x="5" y="4" width="14" height="14" rx="3"/><path d="M5 12.500h14M8 18v2M16 18v2M8.500 15.300h.01M15.500 15.300h.01"/>',
  rail: '<rect x="6" y="3.500" width="12" height="13.500" rx="4"/><path d="M6 11h12M9 14h.01M15 14h.01M9 17l-2.500 3.500M15 17l2.500 3.500"/>'
  , star: '<path d="m12 4 2.500 5.100 5.600.800-4 4 .900 5.600-5-2.700-5 2.700.900-5.600-4-4 5.600-.800z"/>', share: '<path d="M12 15V4M8 7.500 12 3.500l4 4M6 11.500v8h12v-8"/>',
  chair: '<circle cx="10" cy="4.500" r="1.500"/><path d="M10 8v6h5l2.500 5M10 10.500h4M7.500 11.500a4.700 4.700 0 1 0 6.500 6"/>'
}; P.tram = P.rail;
const I = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const store = { get: (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch {} } };

const S = { view: 'home', pos: null, from: null, to: null, list: [], sort: 'fast', mode: 'all', when: { type: 'now' }, pool: [], it: null, idx: 0, onboard: false, better: null, error: '', loading: false, warned: '' };
// Wide windows put everything in one column beside the map (the same rule is in style.css).
const wide = matchMedia('(min-width:840px),(min-width:600px) and (max-height:560px)');
// A yes/no question, so that one stray tap never throws anything away.
function ask(title, text, yes, no) {
  const d = $('#ask'); d.innerHTML = `<form method="dialog"><h2 id="askT">${title}</h2><p>${text}</p><div class="two"><button class="go" value="yes">${yes}</button><button class="go ghost" value="no" autofocus>${no}</button></div></form>`;
  d.returnValue = ''; d.showModal(); return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'yes'), { once: true }));
}
// Replaces a panel's content without losing the scroll position, opened details or keyboard focus.
function paint(el, html) {
  if (el.shown === html) return; el.shown = html; const act = el.contains(document.activeElement) ? document.activeElement : null, id = x => [x.tagName, x.dataset.a, x.dataset.i, x.dataset.k].join();
  const keep = el.scrollTop, open = [...el.querySelectorAll('details')].map(d => d.open), same = act && [...el.querySelectorAll(act.tagName)].filter(x => id(x) === id(act)).indexOf(act);
  el.innerHTML = html; el.querySelectorAll('details').forEach((d, i) => d.open = !!open[i]); el.scrollTop = keep;
  if (act) [...el.querySelectorAll(act.tagName)].filter(x => id(x) === id(act))[same]?.focus({ preventScroll: true });
}
const HERE = { name: 'המיקום שלי', here: true };
const origin = () => !S.from || S.from.here ? S.pos : [S.from.lat, S.from.lon];
let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3500); }
// One more try after a dropped connection or a busy server; never after a timeout or a cancelled search.
async function getJSON(url, ms, signal) {
  try { return await getOnce(url, ms, signal); }
  catch (e) { if (signal?.aborted || e.name === 'AbortError' || /HTTP 4(?!29)/.test(e.message) || url.startsWith(STRIDE)) throw e; await new Promise(r => setTimeout(r, 1200)); if (signal?.aborted) throw e; return getOnce(url, ms, signal); }
}
async function getOnce(url, ms = 20000, signal) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms); signal?.addEventListener('abort', () => c.abort()); if (signal?.aborted) c.abort();
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}

// ---------- map
// The ready-made dark style is black on black. These colours keep it dark but readable.
const NIGHT = [[/^background/, '#1a2128'], [/water|river/, '#1b3a52'], [/wood|park/, '#1f302b'], [/landuse|landcover|pier/, '#1d252d'], [/building/, '#27313b'], [/casing|dashline/, '#1a2128'], [/motorway/, '#5b6a78'], [/major/, '#4a5764'], [/minor|path|taxiway|runway|aeroway/, '#36424d'], [/rail/, '#4a5764'], [/boundary/, '#4a5764']];
function nightColors() {
  if (!dark.matches) return;
  for (const l of map.getStyle().layers) {
    if (l.source === 'r') continue; if (l.type === 'symbol') { map.setPaintProperty(l.id, 'text-color', /water/.test(l.id) ? '#8fb6d3' : '#c3cdd6'); map.setPaintProperty(l.id, 'text-halo-color', '#14181d'); continue; }
    const c = NIGHT.find(([k]) => k.test(l.id))?.[1]; if (c && ['background', 'fill', 'line'].includes(l.type)) map.setPaintProperty(l.id, l.type + '-color', c);
  }
}
const mapNote = m => { const el = $('#mapload'); el.hidden = !m; el.lastChild.textContent = m || ''; };
let map, mapReady = false; const marks = {};
const dark = matchMedia('(prefers-color-scheme:dark)');
const styleUrl = () => `https://tiles.openfreemap.org/styles/${dark.matches ? 'dark' : 'positron'}`;
async function initMap() {
  try {
    const src = await (await fetch('vendor/rtl.js')).blob();
    await maplibregl.setRTLTextPlugin(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), false).catch(e => console.warn('rtl', e));
    map = new maplibregl.Map({ container: 'map', style: styleUrl(), center: store.get('pos') || [34.8, 32.075], zoom: store.get('pos') ? 14 : 13, attributionControl: false, dragRotate: false, pitchWithRotate: false });
    if (S.pos) mark('me', S.pos, 'me'); if (S.view === 'home') homeMap(0);
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('style.load', () => { mapReady = true; hebrewLabels(); nightColors(); drawRoute(); });
    const shown = () => mapNote(''); map.on('sourcedata', e => { if (e.tile?.state === 'loaded') shown(); }); map.on('idle', () => { if (mapReady) shown(); }); // gone as soon as anything can be seen
    map.once('load', () => fit()); map.on('dragstart', () => fitted = null); map.on('move', () => { if (S.view === 'adjust') { const c = map.getCenter(); marks.aim?.setLngLat(c); } }); map.on('zoomstart', e => { if (e.originalEvent) fitted = null; });
    // Tiles that failed to arrive stay blank until asked for again, so ask again a few times.
    let tries = 0, again; const reload = () => { mapReady = false; map.setStyle(styleUrl(), { diff: false }); };
    map.on('error', e => { if (e.tile || !mapReady) { clearTimeout(again); if (tries < 4) again = setTimeout(() => { tries++; reload(); }, 2000 * 2 ** tries); else { mapNote('המפה לא נטענה. כדאי לבדוק את החיבור לאינטרנט.'); } } });
    addEventListener('online', () => { tries = 0; reload(); });
    map.once('idle', () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
    map.on('contextmenu', e => pickOnMap(e.lngLat));
    let hold; map.on('touchstart', e => { if (e.points.length > 1) return clearTimeout(hold); hold = setTimeout(() => pickOnMap(e.lngLat), 650); });
    for (const ev of ['touchend', 'touchmove', 'touchcancel', 'movestart']) map.on(ev, () => clearTimeout(hold));
    dark.addEventListener('change', reload);
  } catch (e) { console.warn('map', e); mapNote('המפה לא נטענה'); }
}
function hebrewLabels() {
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && /name/.test(JSON.stringify(l.layout?.['text-field'] || '')))
    map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:he'], ['get', 'name']]);
}
function pickOnMap(ll) { if (['nav', 'adjust'].includes(S.view) || $('#ask').open) return; navigator.vibrate?.(20); setDest({ name: 'נקודה במפה', lat: ll.lat, lon: ll.lng }); }
function mark(id, ll, cls, html = '') {
  if (!map) return; if (!ll) { marks[id]?.remove(); delete marks[id]; return; }
  if (!marks[id]) { const el = document.createElement('div'); el.className = cls; marks[id] = new maplibregl.Marker({ element: el }).setLngLat([ll[1], ll[0]]).addTo(map); }
  const el = marks[id].getElement(); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } marks[id].setLngLat([ll[1], ll[0]]);
}
const color = k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
function drawRoute() {
  markEnds();
  if (!mapReady) return; const legs = S.it?.legs || [];
  const data = { type: 'FeatureCollection', features: legs.map(l => ({ type: 'Feature', properties: { k: C.kind(l), c: color(C.kind(l)) }, geometry: { type: 'LineString', coordinates: l.line.map(p => [p[1], p[0]]) } })) };
  if (map.getSource('r')) map.getSource('r').setData(data); else {
    map.addSource('r', { type: 'geojson', data }); const layout = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'r0', type: 'line', source: 'r', filter: ['!=', 'k', 'walk'], layout, paint: { 'line-color': dark.matches ? '#14181d' : '#fff', 'line-width': 10 } });
    map.addLayer({ id: 'r1', type: 'line', source: 'r', filter: ['!=', 'k', 'walk'], layout, paint: { 'line-color': ['get', 'c'], 'line-width': 6 } });
    map.addLayer({ id: 'r2', type: 'line', source: 'r', filter: ['==', 'k', 'walk'], layout, paint: { 'line-color': ['get', 'c'], 'line-width': 5, 'line-dasharray': [0, 1.8] } });
  }
}
// The chosen ends of the journey, shown even before there is a route or a map style.
function markEnds() { const on = S.view !== 'home', at = p => on && p?.lat ? [p.lat, p.lon] : null; mark('dest', at(S.to), 'pin'); mark('orig', at(S.from), 'org'); }
// Shows all the points in the part of the map that no panel covers.
let fitted = null;
// Home: the surroundings of the person, in the middle of the part of the map that shows.
function homeMap(ms) { const p = S.pos || (store.get('pos') || [34.8, 32.075]).slice().reverse(); fit([p], 14.5, ms); fitted = null; }
function fit(pts = fitted, maxZoom = 16, ms = 600) {
  if (!pts?.length) return; fitted = pts; if (!map) return; map.resize();
  const b = new maplibregl.LngLatBounds(), H = innerHeight, box = $('#panel').getBoundingClientRect(); pts.forEach(p => b.extend([p[1], p[0]]));
  const m = $('#map'), e = Math.min(70, m.clientWidth * .12, m.clientHeight * .15); let padding = { top: e, bottom: e, left: e, right: e };
  if (!wide.matches) { const top = $('#top').offsetHeight + 45; padding = { top, bottom: Math.max(40, Math.min(H - box.top + 35, H - top - 40)), left: 45, right: 45 }; }
  map.fitBounds(b, { padding, maxZoom, duration: ms });
}

// ---------- location
let watching = false;
function watch() {
  if (watching || !navigator.geolocation) return; watching = true;
  navigator.geolocation.watchPosition(p => {
    const first = !S.pos; S.pos = [p.coords.latitude, p.coords.longitude]; S.acc = p.coords.accuracy; S.posAt = Date.now();
    mark('me', S.pos, 'me'); if (first) { store.set('pos', [+S.pos[1].toFixed(2), +S.pos[0].toFixed(2)]); showFound(); }
    if (first && S.view === 'home') homeMap(0);
    if (first && S.needPos) plan();
    if (S.view === 'nav') { advance(); renderNav(); } else if (S.view === 'home') loadNear();
  }, e => { if (e.code === 1) { watching = false; S.denied = true; } if (S.view === 'results' && !origin()) { S.error = 'loc'; S.loading = false; render(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
const livePos = () => S.pos && Date.now() - S.posAt < 60e3 && S.acc < 150 ? S.pos : null;

// ---------- search
// What is on screen, bottom to top. The browser's history holds one entry per screen, so Back goes back one screen.
const stk = [{ v: 'home' }]; let hd = 0, moving = false;
const cur = () => stk[stk.length - 1];
function sync() {
  if (moving) return; const want = stk.length - 1;
  if (want < hd) { moving = true; history.go(want - hd); } else { while (hd < want) history.pushState({ d: ++hd }, '', hashOf(stk[hd].v)); history.replaceState({ d: hd }, '', hashOf(cur().v)); }
  snap();
}
// Every screen has an address. A journey's address holds all that is needed to find it again on another phone.
const ll = p => p.lat.toFixed(5) + ',' + p.lon.toFixed(5);
function hashOf(v) {
  const plain = { search: '#/search', board: '#/stop', nav: '#/journey', adjust: '#/adjust' }[v]; if (plain) return plain; if (!['results', 'detail'].includes(v) || !S.to) return '#/';
  const u = new URLSearchParams({ to: ll(S.to), tn: S.to.name }), one = v === 'detail' && S.it, from = S.from && !S.from.here ? S.from : one ? { ...S.it.legs[0].from, name: '' } : null;
  if (from) { u.set('from', ll(from)); if (from.name) u.set('fn', from.name); }
  if (one) { u.set('at', C.T(S.it.startTime)); u.set('id', C.shortKey(S.it)); } else { if (S.mode !== 'all') u.set('mode', S.mode); if (S.when.type !== 'now') u.set(S.when.type, S.when.t); }
  return `#/${one ? 'route' : 'routes'}?${u}`;
}
// What is on screen is kept for this tab, so a refresh comes back to the same place.
const slim = it => ({ ...it, legs: it.legs.map(l => ({ ...l, live: null, delay: 0, checking: undefined, failed: false })) });
function snap() {
  const i = S.list.indexOf(S.it), { view, to, from, mode, when, sort, error, adj } = S;
  try { sessionStorage.nav = JSON.stringify({ stk, S: { view, to, from, mode, when, sort, error, adj, list: S.list.map(slim) }, i, it: i < 0 && S.it ? slim(S.it) : null }); } catch { try { sessionStorage.removeItem('nav'); } catch {} }
}
addEventListener('pagehide', snap);
let wantKey = null; // the journey a shared link asks for
function boot() {
  if (!store.get('v2')) { store.set('recentOld', store.get('recent', [])); store.set('recent', []); store.set('v2', 1); } // older versions mixed starting points in here
  const st = history.state; let saved; try { saved = JSON.parse(sessionStorage.nav); } catch {}
  if (st && saved?.stk.length === st.d + 1) {
    hd = st.d; stk.splice(0, stk.length, ...saved.stk); Object.assign(S, saved.S); S.it = saved.it || S.list[saved.i] || null; const e = cur();
    if (e.v === 'nav') { if (trip()) return resume(); stk.length = 1; goHome(); return sync(); }
    if (e.v === 'done') { stk.length = 1; goHome(); return sync(); } if (e.v === 'adjust') { stk.pop(); S.view = 'results'; }
    attach(); render(); if (S.it) fit(S.it.legs.flatMap(l => l.line)); if (e.v === 'search') { showSearch(e); if (e.state === 'load') geocode(e); } else if (e.v === 'board') board(e.s);
    if (S.to && !S.list.length && !S.error && ['results', 'adjust'].includes(e.v)) plan(); else live(); return sync();
  }
  const link = !st && readLink(); history.replaceState(st || { d: 0 }, '', st ? undefined : '#/'); if (st?.d > 0) { hd = st.d; moving = true; history.go(-hd); }
  if (link) { Object.assign(S, link.S); wantKey = link.key; stk.push({ v: 'results' }); S.view = 'results'; sync(); return plan(); }
  render(); if (trip()?.open) { resume(); toast('ממשיכים את הנסיעה מאיפה שהפסקנו'); }
}
function readLink() {
  const m = location.hash.match(/^#\/(routes?)\?(.+)$/); if (!m) return null; const u = new URLSearchParams(m[2]);
  const at = (k, n, d) => { const [lat, lon] = (u.get(k) || '').split(',').map(Number); return lat > 29 && lat < 33.6 && lon > 34 && lon < 36 ? { name: (u.get(n) || d).slice(0, 80), lat, lon } : null; };
  const to = at('to', 'tn', 'היעד'), num = k => +u.get(k) > 1e12 ? +u.get(k) : null, type = num('at') ? 'dep' : num('dep') ? 'dep' : num('arr') ? 'arr' : 'now'; if (!to) return null;
  return { key: m[1] === 'route' && num('at') ? u.get('id') : null, S: { to, from: at('from', 'fn', 'נקודת המוצא') || HERE, mode: ['rail', 'bus'].includes(u.get('mode')) ? u.get('mode') : 'all', when: type === 'now' ? { type } : { type, t: num('at') || num(type) } } };
}
function enter(v, extra) {
  if (v === 'search' || v === 'board') { if (cur().v === v) stk.pop(); stk.push({ v, ...extra }); }
  else { const i = stk.findIndex(e => e.v === v); if (i < 0) stk.push({ v }); else stk.length = i + 1; closeOver(); if (S.view !== v) $('#sheet').scrollTop = 0; S.view = v; }
  sync();
}
function closeOver() { clearTimeout(stimer); sctl?.abort(); boardStop = null; $('#search').hidden = true; }
function leaveTo(depth) {
  if ($('#ask').open) $('#ask').close(); const was = cur().v; if (was === 'nav') endNav(); stk.length = depth + 1; if (was === 'nav') keep(); const e = cur(); closeOver();
  if (e.v === 'search') return showSearch(e); if (e.v === 'board') return board(e.s);
  mark('aim', null); if (e.v === 'home') return goHome(); S.view = e.v; render(); drawRoute(); if (S.it) fit(S.it.legs.flatMap(l => l.line));
}
function back() { if (stk.length < 2) return false; leaveTo(stk.length - 2); sync(); return true; }
addEventListener('popstate', e => {
  if (!e.state && !moving && location.hash.length > 2) return location.reload(); // a link pasted over the app
  const d = e.state?.d ?? 0; if (moving) { moving = false; hd = d; return sync(); }
  hd = d; if (d < stk.length - 1) leaveTo(d); else sync();
});

let stimer, sctl;
const openSearch = (f = 'to', as = null) => { enter('search', { f, as, q: '', found: [], state: '' }); showSearch(cur()); $('#q').focus(); };
function showSearch(e) {
  const el = $('#search'), title = e.as ? `כתובת ${e.as === 'home' ? 'הבית' : 'העבודה'}` : e.f === 'from' ? 'מאיפה יוצאים?' : 'לאן נוסעים?'; el.hidden = false; el.scrollTop = 0;
  el.innerHTML = `<div class="fields"><button class="icon" data-a="back" aria-label="חזרה">${I('back')}</button><div><label for="q">${title}</label><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="תחנה, רחוב ועיר או שם מקום"></div></div><div id="res" aria-live="polite"></div>`;
  $('#q').value = e.q; $('#q').oninput = typed; showFound(e);
}
// Distances are from the person or, when the location is unknown, from the other end of the journey. The text says which.
function refPos() {
  if (S.pos) return { at: S.pos, text: 'מהמיקום שלך' }; const from = cur().v === 'search' && cur().f === 'from', o = from ? S.to : S.from;
  return o?.lat && !cur().as ? { at: [o.lat, o.lon], text: from ? 'מהיעד' : 'מהמוצא' } : null;
}
const row = (p, i, icon = 'pin', a = 'pick') => { const r = p.lat && refPos(); return `<button class="row" data-a="${a}" data-i="${i}">${I(icon)}<span><b class="cut">${esc(p.name)}</b>${p.sub ? `<small class="cut">${esc(p.sub)}</small>` : ''}</span>${r ? `<em class="far">${C.fmtDist(C.dist(r.at, [p.lat, p.lon]))}<small>${r.text}</small></em>` : ''}</button>`; };
// Recent destinations and recent starting points are two separate lists.
const TITLE = { recent: 'יעדים אחרונים', recentFrom: 'נקודות מוצא אחרונות', favs: 'מועדפים' };
const recents = (key, max, a) => { const l = store.get(key, []); return l.length ? `<div class="hrow"><h2>${TITLE[key]}</h2><button data-a="wipe" data-k="${key}">ניקוי הכול</button></div>${l.slice(0, max).map((p, i) => `<div class="pair">${row(p, i, key === 'favs' ? 'star' : 'clock', a)}<button class="icon" data-a="forget" data-k="${key}" data-i="${i}" aria-label="מחיקת ${esc(p.name)} מהרשימה">${I('x')}</button></div>`).join('')}` : ''; };
const skeleton = '<div class="sk" role="status"><span class="spin"></span>מחפשים…</div>' + '<div class="skrow"><i></i><span></span></div>'.repeat(5);
function showFound(e = cur()) {
  const res = $('#res'); if (!res || e !== cur()) return; const from = e.f === 'from' && !e.as;
  paint(res, !e.q.trim() ? (from ? row(HERE, 0, 'loc', 'here') : '') + recents('favs', 20, 'pickFav') + recents(from ? 'recentFrom' : 'recent', 8, from ? 'recentFrom' : 'pickRecent')
    : e.state === 'short' ? '<p class="empty">יש להקליד לפחות שתי אותיות.</p>' : e.state === 'load' ? skeleton
    : e.state === 'fail' ? '<div class="empty"><b>החיפוש לא זמין כרגע</b>כדאי לבדוק את החיבור לאינטרנט.<button class="go" data-a="research">ניסיון נוסף</button></div>'
    : e.found.length ? (e.near ? '<p class="src">הכתובת המדויקת לא נמצאה. אלה התוצאות הקרובות ביותר:</p>' : '') + e.found.map((p, i) => row(p, i, p.kind || 'pin')).join('')
    : `<div class="empty"><b>לא נמצאו תוצאות עבור ״${esc(e.q.trim())}״</b>כדאי לבדוק את האיות, או לחפש רחוב ועיר, למשל ״הרצל 10 חיפה״. אפשר גם ללחוץ לחיצה ארוכה על המפה.</div>`);
}
function typed() {
  const e = cur(), q = $('#q').value.trim(); if (q === e.q.trim() && e.state !== 'fail') { e.q = $('#q').value; return; }
  e.q = $('#q').value; clearTimeout(stimer); sctl?.abort(); e.found = []; e.state = !q ? '' : q.length < 2 ? 'short' : 'load'; showFound(e);
  if (e.state === 'load') stimer = setTimeout(() => geocode(e), 280);
}
// Be'er Sheva publishes every house number in the city, far more than the map knows.
async function beerSheva(h, signal) {
  if (!/באר[\s-]?שבע/.test(h.street)) return []; const road = h.street.replace(/באר[\s-]?שבע/, '').replace(/[^\p{L}\s]/gu, ' ').trim(); if (!road) return [];
  const r = await getJSON('https://data.gov.il/api/3/action/datastore_search?' + new URLSearchParams({ resource_id: '66755b06-bf71-4e4e-989b-e6ee98cffb68', q: road, filters: JSON.stringify({ HouseNuber: h.n }), limit: 10 }), 8000, signal);
  return r.result.records.map(x => ({ type: 'ADDRESS', name: `${x.streetName} ${x.HouseNuber}${(x.letter || '').trim()}`, street: x.streetName, houseNumber: String(x.HouseNuber), lat: +x.lat, lon: +x.lon, areas: [{ name: 'באר שבע', default: true }] }));
}
// Esri's address service knows most house numbers in Israel. Its results may be used but not kept, so a saved
// address keeps only its text and is looked up again when chosen.
async function esri(q, signal) {
  const r = await getJSON('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?' + new URLSearchParams({ f: 'json', singleLine: q, countryCode: 'ISR', langCode: 'HEB', outFields: 'Addr_type,StName,AddNum,City', maxLocations: 6 }), 8000, signal);
  if (!r.candidates) throw Error(r.error?.message || 'esri');
  return r.candidates.filter(c => c.score >= 80 && /^(PointAddress|Subaddress|StreetAddress|StreetAddressExt|StreetName)$/.test(c.attributes.Addr_type) && c.attributes.StName).map(({ attributes: a, location: l }) => ({ type: 'ADDRESS', name: `${a.StName} ${a.AddNum || ''}`.trim(), street: a.StName, houseNumber: a.AddNum || '', lat: l.y, lon: l.x, areas: a.City ? [{ name: a.City, default: true }] : [], src: 'esri' }));
}
const toPlaces = list => list.filter(m => m.lat > 29 && m.lat < 33.6 && m.lon > 34 && m.lon < 36).map(m => {
  const areas = m.areas || [], city = C.fullTown((areas.find(a => a.default) || areas.find(a => a.adminLevel === 8) || areas.at(-1))?.name), addr = [m.street, m.houseNumber].filter(Boolean).join(' '), stop = m.type === 'STOP', kind = stop ? stopKind(m) : 'pin', street = m.type === 'ADDRESS', nm = m.name || addr;
  return { name: street && city ? `${nm}, ${city}` : nm, sub: street ? (m.houseNumber ? 'כתובת' : 'רחוב') : [stop ? (kind === 'rail' ? 'תחנת רכבת' : /מוניות/.test(m.name) ? 'תחנת מוניות' : 'תחנה') : m.name !== addr ? addr : '', city].filter(Boolean).join(', '), lat: m.lat, lon: m.lon, stop, kind, city, street, road: m.street || m.name, house: m.houseNumber, modes: m.modes, category: m.category, importance: m.importance, src: m.src };
});
const savable = p => p.src ? { name: p.name, sub: p.sub, src: p.src, approx: p.approx } : p;
// Runs `then` with the place, first looking up a saved address that has no coordinates.
async function use(p, then) {
  if (!p) return; if (p.here || p.lat) return then(p); const at = cur(); toast('מאתרים את הכתובת…');
  try { const hit = C.rankPlaces(C.placeHouse(toPlaces(await esri(p.name)), p.name), p.name)[0]; if (!hit) throw Error('none'); if (cur() === at) { $('#toast').hidden = true; then({ ...hit, name: p.name, sub: p.sub }); } }
  catch { toast('לא הצלחנו לאתר את הכתובת. כדאי לבדוק את החיבור לאינטרנט.'); }
}
async function geocode(e) {
  const q = e.q.trim(), ctl = sctl = new AbortController(); // starting a newer search aborts this one
  const one = (text, more = {}) => { const u = new URLSearchParams({ text, language: 'he', ...more }); if (S.pos) { u.set('place', S.pos.map(x => x.toFixed(3)).join()); u.set('placeBias', '2'); } return getJSON(`${API}/v1/geocode?${u}`, 12000, ctl.signal); };
  const alt = C.altQuery(q), house = C.splitHouse(q);
  const got = await Promise.allSettled([one(q), ...(alt ? [one(alt)] : []), ...(house ? [one(house.street, { type: 'ADDRESS' }), beerSheva(house, ctl.signal), esri(q, ctl.signal)] : [])]);
  // Unknown house number: look at the houses beside it.
  if (!house && !ctl.signal.aborted && q.includes(' ') && !C.covers(toPlaces(got.flatMap(g => g.value || [])), q)) got.push(...await Promise.allSettled([esri(q, ctl.signal)]));
  if (house && !ctl.signal.aborted && !got.some(g => g.value?.some(m => parseInt(m.houseNumber) === house.n))) got.push(...await Promise.allSettled([house.n - 2, house.n + 2].filter(k => k > 0).map(k => one(house.at(k), { type: 'ADDRESS' }))));
  if (ctl.signal.aborted || e !== cur()) return;
  if (got.every(g => g.status === 'rejected')) { e.state = 'fail'; return showFound(e); }
  // Written the other way round ("town street number") and not found: try the usual order.
  let ask = q; if (house && !ctl.signal.aborted && !C.covers(toPlaces(got.flatMap(g => g.value || [])), q)) for (const f of C.flipHouse(q).slice(0, 3)) {
    const r = await esri(f, ctl.signal).catch(() => []); if (ctl.signal.aborted) return; if (C.covers(toPlaces(r), f)) { got.push({ status: 'fulfilled', value: r }); ask = f; break; }
  }
  if (ctl.signal.aborted || e !== cur()) return;
  const seen = new Set(), all = toPlaces(got.flatMap(g => g.value || [])).filter(p => { const k = p.name + p.sub; return !seen.has(k) && seen.add(k); });
  e.found = C.rankPlaces(C.sameTown(C.placeHouse(all, ask), ask), ask, refPos()?.at).slice(0, 12); e.near = !!house && e.found.length > 0 && !C.covers(e.found, ask); e.state = 'done'; showFound(e);
}
function pick(p) {
  const { f, as } = cur(); p = p.here ? HERE : { name: p.name, sub: p.sub, lat: p.lat, lon: p.lon, stop: p.stop, approx: p.approx, src: p.src };
  if (as) { store.set(as, savable(p)); toast('הכתובת נשמרה'); return back(); }
  const key = f === 'from' ? 'recentFrom' : 'recent'; if (!p.here) store.set(key, [savable(p), ...store.get(key, []).filter(x => x.name !== p.name || x.sub !== p.sub)].slice(0, 8));
  if (f === 'from' && S.to) { S.from = p; enter('results'); plan(); } else setDest(p);
}
function setDest(p) { S.to = p; S.from ||= HERE; store.set('intro', 1); enter('results'); watch(); plan(); }

// ---------- routing
let planN = 0;
const hasRail = i => i.legs.some(l => C.kind(l) === 'rail');
let stationsP; const stations = () => stationsP ||= getJSON(`${API}/v1/map/stops?` + new URLSearchParams({ min: '29.4,35.7', max: '33.4,34.2', modes: 'REGIONAL_RAIL', grouped: true, language: 'he' })).catch(e => { stationsP = null; throw e; });
const planUrl = (a, b, extra = {}) => `${API}/v5/plan?` + new URLSearchParams({ fromPlace: a.join(), toPlace: b.join(), time: new Date().toISOString(), numItineraries: 8, maxPreTransitTime: 1500, maxPostTransitTime: 1500, language: 'he', ...extra });
async function query(a, b, extra, signal) {
  const r = await getJSON(planUrl(a, b, extra), 15000, signal), now = Date.now();
  return [...(r.direct || []).filter(d => d.duration < 5400), ...(r.itineraries || [])].filter(i => i.legs?.length).map(C.prep).filter(i => !i.legs.some(C.isCancelled) && (!i.legs.some(C.isRide) || wantKey || C.retime(i, now).leaveAt > now - 60e3));
}
const nearRail = async (p, n) => [...await stations()].map(s => ({ ...s, d: C.dist(p, [s.lat, s.lon]) })).sort((x, y) => x.d - y.d).slice(0, n);
// The router keeps only a few journeys, so the search is run several ways and merged: anything goes, buses only,
// and through the railway stations nearest each end (which finds bus + train combinations).
// The router misses some walks between a bus stop and a railway station, and with them whole journeys. So plan each
// half ourselves: trains onward from the nearby stations, then the latest way to be on the platform in time.
async function viaStations(a, b, when, signal) {
  const near = (await nearRail(a, 4)).filter(s => s.d < 12000 && s.d < C.dist(a, b) / 2), arrive = when.type === 'arr', now = Date.now();
  const time = when.type === 'now' ? {} : { time: new Date(when.t).toISOString(), arriveBy: arrive };
  const onward = (await Promise.allSettled(near.map(async s => (await query([s.stopId], b, time, signal)).filter(i => C.kind(i.legs.find(C.isRide) || i.legs[0]) === 'rail').map(it => ({ s, it, start: C.dep(it.legs.find(C.isRide)), eta: C.T(it.endTime) }))))).flatMap(r => r.value || []);
  // One look per train: the same train can be caught at several stations, so keep them all but only for the best few arrivals.
  onward.sort((x, y) => arrive ? y.start - x.start : x.eta - y.eta || y.start - x.start);
  const reachable = onward.filter(o => arrive || o.start - Math.max(now, when.t || 0) > o.s.d / 8000 * 3600e3 / 3);
  return (await Promise.allSettled(reachable.slice(0, 8).map(async o => {
    const to = await query(a, [o.s.lat, o.s.lon], { time: new Date(o.start - 120e3).toISOString(), arriveBy: true, numItineraries: 3 }, signal);
    return C.join(to.filter(i => C.retime(i, now).leaveAt > now - 60e3), o.it, o.s.name);
  }))).map(r => r.value).filter(Boolean);
}
const LIMIT = 20e3, SLOW = 7e3, FIRST = 2500; // the longest a search may take, when to say it is slow, and when to show what is already found
async function fetchPlans(a, b, when = { type: 'now' }, signal, onPart) {
  const mode = S.mode, jobs = [], t = when.type === 'now' ? {} : { time: new Date(when.t).toISOString(), arriveBy: when.type === 'arr' };
  // Twice: as is, and with spare time at every change, since the plain search favours changes too tight to make.
  if (mode !== 'bus') jobs.push(query(a, b, t, signal), query(a, b, { ...t, additionalTransferTime: 3 }, signal));
  if (mode !== 'rail') jobs.push(query(a, b, { ...t, additionalTransferTime: mode === 'bus' ? 0 : 2, transitModes: 'BUS,COACH,TRAM,SUBWAY,FUNICULAR' }, signal));
  if (mode === 'rail' || mode === 'all' && C.dist(a, b) > 5000) jobs.push((async () => {
    const [last] = await nearRail(b, 1), [thru, joined] = await Promise.allSettled([query(a, b, { ...t, via: last.stopId }, signal), viaStations(a, b, when, signal)]);
    if (thru.status === 'rejected' && !joined.value?.length) throw thru.reason; // so that a failed search is not taken for an empty one
    return [...thru.value || [], ...joined.value || []];
  })());
  const got = [], build = () => {
    const { best, rest } = C.merge(got.flatMap(g => g.value || []).filter(i => mode !== 'rail' || hasRail(i)), Date.now(), when.type === 'arr'), top = best.slice(0, 8);
    // Always leave one train and one bus-only journey in view to compare, when they exist.
    for (const want of [hasRail, i => !hasRail(i)]) { const x = [...best, ...rest].find(want); if (x && !top.includes(x)) top.push(x); }
    return { top, rest: [...best, ...rest].filter(i => !top.includes(i)) };
  };
  // Whatever has arrived is passed on at once, and one slow search never holds back the others for long.
  await Promise.race([Promise.all(jobs.map(j => j.then(value => { got.push({ value }); onPart?.(build()); }, bad => got.push({ bad })))), new Promise(r => setTimeout(r, LIMIT))]);
  const r = build(), bad = got.find(g => g.bad)?.bad;
  if (!r.top.length && (bad || got.length < jobs.length)) throw !bad || got.some(g => g.bad?.name === 'AbortError') ? Error('slow') : bad;
  return r;
}
// "More": first what was already found but held back, then later departures.
async function more() {
  if (S.busy) return; const n = planN;
  if (!S.pool.length) {
    S.busy = true; render(); const last = Math.max(...S.list.map(i => C.retime(i, Date.now()).leaveAt)), early = Math.min(...S.list.map(i => C.retime(i, Date.now()).eta));
    try { const r = await fetchPlans(origin(), [S.to.lat, S.to.lon], S.when.type === 'arr' ? { type: 'arr', t: early - 60e3 } : { type: 'dep', t: Math.max(Date.now(), last) + 60e3 }); if (n !== planN) return;
      const have = new Set(S.list.map(C.keyOf)); S.pool = [...r.top, ...r.rest].filter(i => !have.has(C.keyOf(i))); if (!S.pool.length) toast('לא נמצאו עוד מסלולים');
    } catch { toast('לא הצלחנו לטעון עוד מסלולים'); } finally { S.busy = false; }
  }
  S.list.push(...S.pool.splice(0, 6)); sortList(); render(); snap(); live();
}

let planCtl;
async function plan() {
  S.going = null; S.needPos = false; if (cur().v === 'results') sync(); planCtl?.abort(); const ctl = planCtl = new AbortController();
  const n = ++planN, t0 = Date.now(); S.list = []; S.pool = []; S.busy = S.searching = S.slow = S.reordered = false; S.it = null; S.error = ''; S.loading = true; mark('veh', null); render();
  // The map goes to the chosen place right away, before there is a route or even a starting point.
  drawRoute(); fit([[S.to.lat, S.to.lon], ...(origin() ? [origin()] : [])], 15);
  if (!origin()) { S.needPos = true; watch(); if (S.denied) { S.error = 'loc'; S.loading = false; render(); } return; }
  const put = r => { // keeps the journeys already on screen, with what is known about them
    const have = new Map([...S.list, ...S.pool, ...(S.it ? [S.it] : [])].map(i => [C.keyOf(i), i])), same = i => have.get(C.keyOf(i)) || i;
    S.list = r.top.map(same); S.pool = r.rest.map(same); S.loading = false; sortList(); if (['detail', 'nav'].includes(S.view)) return;
    if (S.it !== S.list[0]) { S.it = S.list[0] || null; drawRoute(); if (S.it) fit(S.it.legs.flatMap(x => x.line)); }
  };
  let early, last; const slow = setTimeout(() => { if (n === planN && S.loading) { S.slow = true; render(); } }, SLOW);
  const part = r => { if (n !== planN || wantKey || !r.top.length) return; last = r; early ||= setTimeout(() => { early = null; if (n !== planN) return; S.searching = true; put(last); render(); }, Math.max(0, t0 + FIRST - Date.now())); };
  try {
    const r = await fetchPlans(origin(), [S.to.lat, S.to.lon], S.when, ctl.signal, part); clearTimeout(early); if (n !== planN) return;
    const was = S.list[0]; put(r); if (!S.list.length) S.error = 'none'; if (was && S.view === 'results' && S.list[0] !== was) toast('נמצא מסלול מתאים יותר, והוא עכשיו ראשון');
  } catch (e) { clearTimeout(early); if (n !== planN) return; console.warn(e); if (!S.list.length) S.error = e.message === 'slow' ? 'slow' : 'net'; }
  finally { clearTimeout(slow); ctl.abort(); if (n === planN) S.loading = S.searching = false; }
  if (wantKey) {
    const hit = [...S.list, ...S.pool].find(i => C.shortKey(i) === wantKey), over = !hit && S.when.t < Date.now(); wantKey = null;
    if (hit) { if (!S.list.includes(hit)) S.list.unshift(hit); S.it = hit; attach(); enter('detail'); }
    else { toast('המסלול מהקישור כבר לא זמין. אלה האפשרויות הקרובות.'); if (over) { S.when = { type: 'now' }; return plan(); } }
  }
  render(); if (!['detail', 'nav'].includes(S.view)) { drawRoute(); if (S.it) fit(S.it.legs.flatMap(x => x.line)); } snap(); live();
}
const mins = ms => Math.round(ms / 60e3);
// Times are compared as shown, in minutes. Equal ones: the later departure first, then fewer changes.
function sortList() {
  const now = Date.now(), T = new Map(S.list.map(i => [i, C.retime(i, now)])), eta = i => mins(T.get(i).eta), out = i => mins(T.get(i).leaveAt), rides = i => i.legs.filter(C.isRide).length;
  const key = { fast: S.when.type === 'arr' ? i => -out(i) : eta, short: i => eta(i) - out(i), walk: C.walkMeters, change: rides }[S.sort];
  // A journey whose connection breaks goes last, whatever the sort.
  S.list.sort((a, b) => (T.get(a).missed >= 0) - (T.get(b).missed >= 0) || key(a) - key(b) || eta(a) - eta(b) || out(b) - out(a) || rides(a) - rides(b));
}
// After live data: if the order changes, the list says so.
function resort() { if (S.view !== 'results') return; const was = S.list.slice(); sortList(); if (S.list.some((x, i) => x !== was[i])) S.reordered = true; }

// ---------- nearby stops
let nearAt = null, nearList = [], boardStop = null;
async function loadNear() {
  if (!S.pos || nearAt && C.dist(nearAt, S.pos) < 150) return; const p = nearAt = S.pos;
  try {
    const dy = .0072, dx = .0085, [r, rail] = await Promise.all([getJSON(`${API}/v1/map/stops?` + new URLSearchParams({ min: `${p[0] - dy},${p[1] + dx}`, max: `${p[0] + dy},${p[1] - dx}`, grouped: true, language: 'he' })), nearRail(p, 1).catch(() => [])]);
    const st = r.filter(s => !s.modes?.every(m => m === 'REGIONAL_RAIL')).map(s => ({ ...s, d: C.dist(p, [s.lat, s.lon]) })).sort((a, b) => a.d - b.d).slice(0, 4);
    nearList = [...st, ...rail.filter(s => s.d < 15000)]; if (S.view === 'home') render();
  } catch (e) { nearAt = null; console.warn('near', e.message); }
}
const stopKind = s => ['rail', 'tram', 'bus'].find(k => s.modes?.some(m => C.kind({ mode: m }) === k)) || 'bus';
const stopRow = (s, i) => `<button class="row" data-a="board" data-i="${i}"><span class="badge ${stopKind(s)}">${I(stopKind(s))}</span><span><b class="cut">${esc(s.name)}</b><small>${stopKind(s) === 'rail' ? 'תחנת רכבת' : s.stopCode ? 'תחנה ' + esc(s.stopCode) : 'תחנה'}</small></span><em>${C.fmtDist(s.d)}</em></button>`;
async function board(s) {
  const el = $('#search'), first = boardStop !== s || el.hidden; if (cur().s !== s) enter('board', { s }); boardStop = s;
  if (first) { el.hidden = false; el.scrollTop = 0; el.innerHTML = `<div class="fields"><button class="icon" data-a="back" aria-label="חזרה">${I('back')}</button><div><b class="cut">${esc(s.name)}</b><small>${C.fmtDist(s.d)} ממך</small></div><button class="go ghost" data-a="toStop">ניווט</button></div><div id="brd"><div class="load"></div><div class="load"></div></div>`; }
  try {
    const now = Date.now(), r = await getJSON(`${API}/v5/stoptimes?` + new URLSearchParams({ stopId: s.stopId, n: 25, time: new Date(now).toISOString(), language: 'he' }), 15000); if (boardStop !== s) return;
    const list = r.stopTimes.map(x => ({ ...x, t: C.T(x.place.departure || x.place.scheduledDeparture) })).filter(x => x.t > now - 30e3 && x.place.pickupType !== 'NOT_ALLOWED' && x.tripTo?.stopId !== x.place.stopId);
    $('#brd').innerHTML = list.length ? list.map(x => `<div class="row">${chip(x)}<span><b class="cut">${esc(toward(x))}</b>${C.kind(x) === 'rail' ? `<small>רכבת ${esc(x.headsign)}${x.place.track ? `, רציף ${esc(x.place.track)}` : ''}</small>` : ''}${x.cancelled || x.tripCancelled ? '<span class="live late">בוטל</span>' : ''}</span><em><b>${C.fmtMin(x.t - now)}</b> ${C.clock(x.t)}</em></div>`).join('') + '<p class="empty"><small>זמני היציאה לפי לוח הזמנים</small></p>' : '<p class="empty">אין יציאות קרובות מהתחנה הזו.</p>';
  } catch { if (boardStop === s && first) $('#brd').innerHTML = '<p class="empty">זמני היציאה לא זמינים כרגע.</p>'; }
}
setInterval(() => { if (boardStop && !document.hidden) board(boardStop); }, 30000);

// ---------- live vehicles
const trips = new Map(); let liveBusy = null; // the check now running; a new search replaces it
async function tripOf(id) {
  if (!trips.has(id)) trips.set(id, getJSON(`${API}/v5/trip?` + new URLSearchParams({ tripId: id, language: 'he' })).then(C.prepTrip).catch(() => { trips.delete(id); return null; }));
  return trips.get(id);
}
async function live() {
  if (document.hidden || !['results', 'detail', 'nav'].includes(S.view) || liveBusy?.plan === planN) return; liveBusy?.abort();
  const run = liveBusy = new AbortController(); run.plan = planN;
  try {
    const now = Date.now(), its = S.view === 'results' ? S.list : [S.it], legs = its.flatMap(i => i?.legs || []).filter(l => C.isRide(l) && l.tripId && C.dep(l) < now + 60 * 60e3 && C.arr(l) > now - 5 * 60e3);
    // Buses are looked up by route, trains by train number (which the timetable gives as the headsign).
    legs.sort((a, b) => C.dep(a) - C.dep(b));
    const groups = {}; for (const l of legs) {
      const q = C.kind(l) === 'rail' && /^\d+$/.test(l.headsign || '') ? `siri_routes__operator_ref=2&siri_ride__vehicle_ref=${l.headsign}` : C.routeRef(l.routeId) && `siri_routes__line_ref=${C.routeRef(l.routeId)}`;
      if (q) (groups[q] ||= []).push(l);
    }
    for (const ls of Object.values(groups).slice(0, 8)) for (const l of ls) l.checking ??= Date.now(); // said once per ride; later checks are quiet
    render(); setTimeout(() => ['results', 'detail', 'nav'].includes(S.view) && render(), CHECK + 100); const jobs = Object.entries(groups).slice(0, 8), work = async ([ref, ls]) => {
      try {
        const rows = await getJSON(`${STRIDE}/siri_vehicle_locations/list?` + ref + '&' + new URLSearchParams({ recorded_at_time_from: new Date(now - C.MAX_AGE).toISOString(), recorded_at_time_to: new Date(now + 60e3).toISOString(), order_by: 'recorded_at_time desc', limit: 200 }), 40000, run.signal);
        for (const l of ls) {
          const trip = await tripOf(l.tripId); if (!trip) continue;
          const v = C.pickVehicle(rows, trip.stops[0].t), d = v && C.vehicleDelay(trip, v);
          if (!d) { if (l.live && Date.now() - l.live.at > C.MAX_AGE) { l.live = null; l.delay = 0; } continue; }
          const b = C.project([l.from.lat, l.from.lon], trip.line, trip.cum).along;
          l.delay = d.delay; l.live = { ...d, trip, board: b }; render();
        }
      for (const l of ls) l.failed = false;
      } catch (e) { if (run.signal.aborted) return; console.warn('live', ref, e.message); for (const l of ls) l.failed = true; }
      for (const l of ls) l.checking = 0; render();
    };
    // Three at a time: the public server is slow and shared.
    await Promise.all([0, 1, 2].map(async () => { while (jobs.length && !run.signal.aborted) await work(jobs.shift()); }));
  } finally { if (liveBusy === run) liveBusy = null; }
  if (run.signal.aborted) return;
  resort(); render();
}
// While travelling: is there now a faster way from here?
async function recheck(force) {
  if (S.view !== 'nav' || !S.to || document.hidden) return; const now = Date.now(), r = timing();
  if (!force && (S.onboard || r.missed < 0) && now - (S.checked || 0) < 120e3) return;
  if (S.onboard) return; // cannot change vehicles mid-ride
  const a = livePos(); if (!a) return; S.checked = now;
  try { const it = S.it, { top: l } = await fetchPlans(a, [S.to.lat, S.to.lon]); if (S.it !== it || S.view !== 'nav') return;
    const best = l.filter(i => C.retime(i, now).missed < 0).sort((x, y) => C.retime(x, now).eta - C.retime(y, now).eta)[0];
    S.better = best && (timing().missed >= 0 || C.retime(best, now).eta < timing().eta - 3 * 60e3) ? best : null; renderNav();
  } catch {}
}

// ---------- journey progress
const leg = () => S.it.legs[S.idx];
function timing(it = S.it) { const l = leg(), p = !C.isRide(l) && livePos() ? C.progress(l, livePos()) : null; return C.retime(it, Date.now(), S.idx, p && p.off < 500 ? p.left : (S.view === 'nav' && !C.isRide(l) ? l.meters : null), S.onboard); }
function step() {
  const l = leg(); if (C.isRide(l) && !S.onboard) S.onboard = true;
  else if (S.idx < S.it.legs.length - 1) { S.idx++; S.onboard = false; } else return arrive();
  S.better = null; keep(); if (S.view === 'nav') { renderNav(); focusLeg(); }
}
function advance() {
  const pos = livePos(); if (!pos) return; const l = leg(), p = C.progress(l, pos), last = S.idx === S.it.legs.length - 1;
  if (!C.isRide(l)) { if (p.toEnd < 35) step(); return; }
  if (!S.onboard) { if (Date.now() > C.dep(l) - 120e3 && p.along > 250 && p.off < 60) step(); return; }
  const n = C.stopsLeft(l, pos), key = S.idx + ':' + n;
  if (n === 1 && S.warned !== key) { S.warned = key; navigator.vibrate?.([300, 150, 300]); chime(); toast('יורדים בתחנה הבאה'); }
  if (p.toEnd < 60) { if (last) arrive(); else step(); }
}
// iPhone has no web vibration, so the alert also chimes. Audio must be unlocked by a tap, which start() is.
let audio;
function unlockAudio() { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} }
function chime() {
  if (!audio) return; audio.resume?.();
  [880, 1175, 880, 1175].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .22; o.frequency.value = f; g.gain.setValueAtTime(.35, t); g.gain.exponentialRampToValueAtTime(.001, t + .2); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .21); });
}
function arrive() { endNav(); drop(); stk.length = 1; enter('done'); render(); }
// Phones close a page that sits in the background, so the journey is kept and picked up again on return.
// "open" tells whether the person was on the journey screen or had gone elsewhere in the app.
const keep = () => { if (S.going) store.set('trip', { it: slim(S.going), to: S.to, from: S.from, idx: S.idx, onboard: S.onboard, open: cur().v === 'nav' }); };
const drop = () => { S.going = null; store.set('trip', null); };
function trip() { const t = store.get('trip'); if (!t?.it?.legs?.[t.idx]) return null; if (C.T(t.it.legs.at(-1).endTime) < Date.now() - 40 * 60e3) { store.set('trip', null); return null; } return t; }
const isTrip = (t, it, to) => t && it && C.keyOf(t.it) === C.keyOf(it) && samePlace(t.to, to);
// If the journey on screen is the one under way, take up its progress.
function attach() { const t = trip(); if (isTrip(t, S.it, S.to)) { S.going = S.it; S.idx = t.idx; S.onboard = t.onboard; } }
function resume() {
  const t = trip(); if (!t) return render();
  Object.assign(S, { it: t.it, going: t.it, list: [t.it], pool: [], error: '', loading: false, to: t.to, from: t.from, idx: t.idx, onboard: t.onboard, better: null, warned: '', checked: 0 }); planN++;
  stk.length = 1; stk.push({ v: 'results' }, { v: 'detail' }); start(); drawRoute();
}
addEventListener('pointerdown', () => { if (S.going) unlockAudio(); });
const native = (f, ...a) => { try { window.Android?.[f](...a); } catch {} };
let lock; async function start() {
  unlockAudio();
  // Going back to the details keeps the journey, so it can be picked up where it was left.
  if (S.going !== S.it) { S.going = S.it; S.idx = 0; S.onboard = false; S.better = null; S.warned = ''; S.checked = Date.now(); }  enter('nav'); keep(); watch(); watch(); native('keepOn', true);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {} render(); focusLeg(); live();
}
function focusLeg() { const l = leg(); fit([...l.line, ...(livePos() ? [livePos()] : [])]); }

// ---------- views
const name = p => p.name === 'START' ? (S.from?.name || 'נקודת המוצא') : p.name === 'END' ? S.to.name : p.name;
const label = l => l.routeShortName || (C.kind(l) === 'rail' ? 'רכבת' : C.kind(l) === 'tram' ? 'רק״ל' : 'קו');
const toward = l => (C.kind(l) === 'rail' && l.tripTo?.name) || (l.headsign || '').replace(/_/g, ', ');
const near = l => { if (!C.isFresh(l)) return null; const e = C.estimate(l.live.trip, l.live); return { pos: e.pos, left: l.live.board - e.along, stops: l.live.trip.stops.filter(s => s.along > e.along + 30 && s.along <= l.live.board + 30).length }; };
const ageText = l => { const a = Math.max(0, Math.round((Date.now() - l.live.at) / 60e3)); return `לפי GPS ${a < 1 ? 'מהדקה האחרונה' : a === 1 ? 'מלפני דקה' : `מלפני ${a} דק׳`}`; };
const chip = l => `<span class="chip ${C.kind(l)}">${I(C.kind(l))}<bdi class="cut">${esc(label(l))}</bdi></span>`;
// A check may take this long; after that the timetable is shown and the check goes on quietly.
const CHECK = 5e3, checking = l => l.checking && Date.now() - l.checking < CHECK;
function status(l) {
  if (l.cancelled) return '<span class="live late">הנסיעה בוטלה</span>';
  const plan = '<span class="live plan">לפי לוח זמנים</span>';
  if (!l.live && !l.realTime) return checking(l) ? '<span class="live plan">בדיקת מידע חי…</span>' : plan;
  if (l.live && !C.isFresh(l) && !l.realTime) return plan;
  const d = Math.round((C.dep(l) - C.T(l.scheduledStartTime)) / 60e3);
  return `<span class="live on ${d > 1 ? 'late' : ''}">${d > 1 ? `באיחור ${d} דק׳` : d < -1 ? `בהקדמה של ${-d} דק׳` : 'בזמן'}</span>`;
}
const approxNote = () => ['to', 'from'].filter(k => S[k]?.approx && map).map(k => `<div class="note"><span>${k === 'to' ? 'מיקום היעד' : 'מיקום נקודת המוצא'} משוער: מספר הבית לא מופיע במפה.</span><button data-a="adjust" data-k="${k}">דיוק על המפה</button></div>`).join('');
function liveNote(its) {
  const legs = its.flatMap(i => i?.legs || []).filter(C.isRide), bad = legs.filter(l => !l.live && l.failed); if (!bad.length) return '';
  return `<div class="note"><span>${legs.some(l => l.live) ? 'לחלק מהנסיעות לא התקבל מידע חי.' : 'לא הצלחנו לבדוק מידע חי.'} הזמנים לפי לוח זמנים.</span><button data-a="relive">ניסיון נוסף</button></div>`;
}
const walkMs = legs => legs.filter(l => !C.isRide(l)).reduce((s, l) => s + l.duration * 1000, 0);
const walkText = it => `${C.fmtMin(Math.max(60e3, walkMs(it.legs)))} (${C.fmtDist(C.walkMeters(it))})`;
const strip = it => `<div class="legs">${it.legs.filter(l => C.isRide(l) || l.meters > 60).map(l => C.isRide(l) ? chip(l) : `<span class="w">${I('walk')}${Math.max(1, Math.round(l.duration / 60))} דק׳</span>`).join('<i>·</i>')}</div>`;
function render() {
  if (['when', 'whenT', 'sort'].includes(document.activeElement?.id)) return; // a native picker is open
  $('#panel').className = S.view;
  const top = $('#top'), sh = $('#sheet'); let html;
  if (S.view === 'nav') renderNav();
  else if (S.view === 'home') {
    paint(top, `<button class="ask" data-a="search">${I('search')}לאן נוסעים?</button>`);
    const q = (k, t) => { const p = store.get(k); return `<button data-a="quick" data-k="${k}">${I(k)}<span><b>${t}</b><small class="two-l">${p ? esc(p.name) : 'הוספת כתובת'}</small></span></button>`; };
    const intro = !store.get('intro') && !store.get('recent', []).length;
    const tip = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && !store.get('tip');
    const t = trip(); html = (t ? `<button class="going" data-a="resume"><span class="badge">${I('loc')}</span><span><b>מסע פעיל</b><small class="two-l">אל ${esc(t.to.name)} · הגעה ${C.clock(C.T(t.it.legs.at(-1).endTime))}</small></span><b>חזרה למסע</b></button>` : '') + (intro ? `<div class="tip intro"><span><b>הדרך המהירה באוטובוס וברכבת</b><small>מחפשים יעד, בוחרים מסלול ומקבלים ליווי עד ההגעה: מתי לצאת, כמה הליכה יש, איפה מחליפים וכמה זמן נשאר.</small></span><button class="icon" data-a="intro" aria-label="סגירת ההסבר">${I('x')}</button></div>` : '') + (tip ? `<div class="tip"><span><b>הוספה למסך הבית</b><small>ב־Safari לוחצים על כפתור השיתוף ובוחרים ״הוסף למסך הבית״</small></span><button class="icon" data-a="tip" aria-label="סגירה">${I('x')}</button></div>` : '') + `<div class="quick">${q('home', 'בית')}${q('work', 'עבודה')}</div>` + recents('favs', 5, 'favTo') + recents('recent', 5, 'recent') + (nearList.length ? `<h2>תחנות קרובות</h2>${nearList.map(stopRow).join('')}` : '') + '<p class="src">הזמנים מלוח הזמנים הרשמי. ביטולים ושינויים של הרגע האחרון לא תמיד מופיעים, ולכן בנסיעה חשובה כדאי לבדוק גם בשילוט בתחנה.<br>מקורות: <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a>, <a href="https://www.esri.com" target="_blank" rel="noopener">Powered by Esri</a> (כתובות), <a href="https://open-bus-map-search.hasadna.org.il/" target="_blank" rel="noopener">הסדנא לידע ציבורי</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></p>'; loadNear();
  } else {
    paint(top, `<div class="trip"><button data-a="back" aria-label="חזרה">${I('back')}</button><div class="pts"><button data-a="editFrom"><i></i><span class="cut">${esc((S.from || HERE).name)}</span></button><button data-a="search"><i class="end"></i><b class="cut">${esc(S.to?.name)}</b></button></div><button data-a="swap" aria-label="החלפת כיוון">${I('swap')}</button></div>`);
    if (S.view === 'adjust') html = `<b>איפה זה בדיוק?</b><p class="wk">מזיזים את המפה עד שהסיכה נמצאת על ${esc(S[S.adj].name)}.</p><button class="go" data-a="adjusted">זה המקום</button>`;
    else if (S.view === 'done') html = `<div class="empty"><b>הגעת ליעד</b>${esc(S.to.name)}<button class="go" data-a="home">סיום</button></div>`;
    else if (S.view === 'detail') html = detail();
    else if (S.loading) html = `${modes()}<b>${origin() ? 'מחפשים את הדרך המהירה' : 'מאתרים את המיקום שלך'}</b>${S.slow ? '<p class="wk" role="status">החיפוש לוקח יותר מהרגיל. ממשיכים לנסות עוד כמה שניות.</p>' : ''}<div class="load"></div><div class="load"></div>`;
    else if (S.error) { const [a, b, c, d] = { loc: ['אין גישה למיקום', 'אפשר לאשר מיקום בהגדרות הטלפון, או לבחור נקודת יציאה.', 'editFrom', 'בחירת נקודת יציאה'], net: ['לא הצלחנו לחשב מסלול', 'כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.', 'retry', 'ניסיון נוסף'], slow: ['החיפוש נמשך יותר מדי זמן', 'ייתכן ששירות המסלולים עמוס או שהחיבור איטי.', 'retry', 'ניסיון נוסף'], none: ['לא נמצאה דרך עכשיו', 'ייתכן שאין תחבורה ציבורית בשעה הזו. אפשר לבחור שעה אחרת.', 'retry', 'ניסיון נוסף'] }[S.error === 'none' && S.mode !== 'all' ? 'mode' : S.error] || [S.mode === 'rail' ? 'לא נמצאה נסיעה ברכבת' : 'לא נמצאה נסיעה באוטובוס', 'אפשר לבדוק דרכים אחרות להגיע.', 'anyMode', 'הצגת כל הדרכים']; html = `${S.error === 'loc' ? '' : modes()}<div class="empty"><b>${a}</b>${b}<button class="go" data-a="${c}">${d}</button></div>`; }
    else html = modes() + (S.searching ? '<div class="sk more" role="status"><span class="spin"></span>ממשיכים לחפש דרכים נוספות…</div>' : '') + approxNote() + liveNote(S.list) + (S.reordered ? '<p class="live moved order" role="status">סדר המסלולים עודכן לפי מידע חי</p>' : '') + S.list.map(card).join('') + (S.searching ? '' : `<button class="go ghost" data-a="more" ${S.busy ? 'disabled' : ''}>${S.busy ? 'מחפשים…' : 'עוד מסלולים'}</button>`);
  }
  if (html != null) paint(sh, html); size();
}
const opts = (list, cur) => list.map(([k, t]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${t}</option>`).join('');
const localInput = t => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); };
const modes = () => `<div class="seg mode">${[['all', 'הכול'], ['rail', 'רכבת'], ['bus', 'אוטובוס']].map(([k, t]) => `<button data-a="mode" data-k="${k}" aria-pressed="${S.mode === k}">${k === 'all' ? '' : I(k)}${t}</button>`).join('')}</div>
<div class="opts"><select id="when" aria-label="מתי נוסעים">${opts([['now', 'עכשיו'], ['dep', 'לצאת בשעה…'], ['arr', 'להגיע עד…']], S.when.type)}</select>${S.when.type === 'now' ? '' : `<input id="whenT" type="datetime-local" aria-label="תאריך ושעה" value="${localInput(S.when.t)}">`}<select id="sort" aria-label="סדר התוצאות">${opts([['fast', S.when.type === 'arr' ? 'יציאה מאוחרת' : 'הגעה מוקדמת'], ['short', 'נסיעה קצרה'], ['walk', 'פחות הליכה'], ['change', 'פחות החלפות']], S.sort)}</select></div>`;
document.addEventListener('change', e => {
  const { id, value } = e.target; if (!['when', 'whenT', 'sort'].includes(id)) return; e.target.blur();
  if (id === 'sort') { S.sort = value; S.reordered = false; sortList(); return render(); }
  if (id === 'when') S.when = value === 'now' ? { type: 'now' } : { type: value, t: value === 'arr' ? Math.max(Date.now(), ...S.list.slice(0, 1).map(i => C.retime(i, Date.now()).eta)) + 3600e3 : S.when.t || Date.now() + 1800e3 };
  else if (value) S.when.t = new Date(value).getTime(); plan();
});
const size = () => { const st = document.documentElement.style; st.setProperty('--t', $('#top').offsetHeight + 'px'); st.setProperty('--h', $('#panel').offsetHeight + 'px'); };
const day = t => { const f = x => new Date(x).toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'Asia/Jerusalem' }); return f(t) === f(Date.now()) && t - Date.now() < 864e5 ? '' : f(t); };
// Two different "bests", each named for what it is and given to one journey only. Equal arrivals: the one that leaves last.
function tagsOf(it, now) {
  const all = S.list.map(i => ({ i, r: C.retime(i, now) })).filter(x => x.r.missed < 0).map(x => ({ i: x.i, eta: mins(x.r.eta), out: mins(x.r.leaveAt), n: x.i.legs.filter(C.isRide).length })); if (all.length < 2) return [];
  const first = (...by) => all.slice().sort((a, b) => by.reduce((s, f) => s || f(a) - f(b), 0))[0].i, tags = [];
  if (S.when.type !== 'arr' && first(x => x.eta, x => -x.out, x => x.n) === it) tags.push('הגעה ראשונה'); if (first(x => x.eta - x.out, x => x.eta, x => x.n) === it) tags.push('נסיעה הכי קצרה'); return tags;
}
function card(it, i) {
  const now = Date.now(), r = C.retime(it, now), f = it.legs.find(C.isRide), wait = r.leaveAt - now, bad = r.missed >= 0, n = it.legs.filter(C.isRide).length;
  const tags = tagsOf(it, now), best = i === 0 && tags.length;
  return `<button class="card ${best ? 'best' : ''}" data-a="open" data-i="${i}"><span class="head"><span class="big">${C.clock(r.leaveAt)}<i></i>${C.clock(r.eta)}</span><b class="dur">${C.fmtMin(r.eta - r.leaveAt)}</b></span>
  <span class="when">${tags.map(x => `<b class="tag">${x}</b>`).join('')}${day(r.leaveAt) ? `יום ${day(r.leaveAt).replace('יום ', '')}` : wait < 45e3 ? 'לצאת עכשיו' : `לצאת בעוד ${C.fmtMin(wait)}`}</span>${strip(it)}
  <span class="wk">${I('walk')}הליכה ${walkText(it)}</span>
  ${f ? `<small>עולים ב${esc(name(f.from))} ב־${C.clock(C.dep(f))}</small>` : ''}
  ${it.legs.some(access) ? accessNote(it) : ''}
  ${movedNote(it, now)}
  ${bad ? '' : tightNote(it)}
  <span class="head">${bad ? '<span class="live late">ההחלפה צפויה להתפספס</span>' : f ? status(f) : '<span class="live plan">הליכה בלבד</span>'}<small>${n > 1 ? (n === 2 ? 'החלפה אחת' : n - 1 + ' החלפות') : f ? 'ללא החלפות' : ''}</small></span></button>`;
}
// Says so when live data has moved the times away from the timetable, and when they went back to it.
const planned = it => ({ ...it, legs: it.legs.map(l => ({ ...l, live: null, delay: 0, realTime: false })) });
function movedNote(it, now, nav) {
  const a = nav ? timing(it) : C.retime(it, now), b = nav ? timing(planned(it)) : C.retime(planned(it), now), diff = (x, y) => C.clock(x) !== C.clock(y);
  const was = [!nav && diff(a.leaveAt, b.leaveAt) && `יציאה ${C.clock(b.leaveAt)}`, diff(a.eta, b.eta) && `הגעה ${C.clock(b.eta)}`].filter(Boolean);
  if (was.length) { it.moved = true; return `<span class="live moved">עודכן לפי מידע חי (במקור ${was.join(', ')})</span>`; }
  return it.moved && !it.legs.some(l => l.realTime || C.isFresh(l, now)) ? '<span class="live plan moved">אין כרגע מידע חי עדכני, והזמנים חזרו ללוח הזמנים</span>' : '';
}
const tightNote = it => { const m = Math.floor(C.spare(it, Date.now()) / 60e3); return m < 2 ? `<span class="live late">החלפה צמודה: ${m < 1 ? 'פחות מדקה פנויה' : 'דקה אחת פנויה'}</span>` : ''; };
// With a broken connection these are the planned times; the warning beside them says why they may not hold.
const stats = (ms, m, eta, walk) => `<div class="stats"><div><b>${C.fmtMin(ms)}</b><small>זמן שנותר</small></div><div><b>${C.fmtDist(m)}</b><small>מרחק שנותר</small></div><div><b>${C.clock(eta)}</b><small>שעת הגעה</small></div></div>${walk >= 30e3 ? `<p class="wk">${I('walk')}מתוך זה ${C.fmtMin(Math.max(60e3, walk))} הליכה</p>` : ''}`;
function timeline(r, from = 0) {
  const li = S.it.legs.map((l, i) => {
    const t = r.times[i], past = i < from, st = t ? C.clock(t.start) : '', n = (l.intermediateStops || []).length + 1;
    if (!C.isRide(l)) return l.meters < 30 ? '' : `<li class="walk ${past ? 'past' : ''}"><span>${st}</span><i></i><div><b>${esc(name(l.from))}</b><small>הליכה ${C.fmtDist(l.meters)} · ${C.fmtMin(Math.max(60, l.duration) * 1000)}</small></div></li>`;
    return `<li class="${C.kind(l)} ${past ? 'past' : ''}"><span>${st}</span><i></i><div><b>${esc(name(l.from))}${l.from.track ? ` · רציף ${esc(l.from.track)}` : ''}</b>${chip(l)}${toward(l) ? `<small>${C.kind(l) === 'rail' && l.headsign ? `רכבת ${esc(l.headsign)} ` : ''}לכיוון ${esc(toward(l))}</small>` : ''}${past ? '' : `<span>${status(l)}${C.isFresh(l) ? ` <small>· ${ageText(l)}</small>` : ''}</span>`}
    <details><summary>${n === 1 ? 'תחנה אחת' : n + ' תחנות'} · ${C.fmtDist(l.meters)} · ${C.fmtMin(C.arr(l) - C.dep(l))}</summary>${(l.intermediateStops || []).map(s => `<p>${esc(s.name)}</p>`).join('')}<p><b>${esc(name(l.to))}</b></p></details></div></li>`;
  }).join('');
  return `<ol class="tl">${li}<li><span>${C.clock(r.eta)}</span><i></i><div><b>${esc(S.to.name)}</b></div></li></ol>`;
}
// Says which ride is at risk and shows the two times being compared, the same ones as on screen.
function missText(r) {
  const l = S.it.legs[r.missed], rail = C.kind(l) === 'rail', line = rail ? 'הרכבת' : `קו ${esc(label(l))}`;
  if (l.cancelled) return `הנסיעה בוטלה: ${line}`; if (r.missed === S.idx && S.view === 'nav') return `שעת היציאה של ${line} כבר עברה (${C.clock(r.miss.dep)})`;
  return `ההחלפה ${rail ? 'לרכבת' : 'ל' + line} ב${esc(name(l.from))} צפויה להתפספס: הגעה לתחנה ב־${C.clock(r.miss.at)}, יציאה ב־${C.clock(r.miss.dep)}`;
}
const access = l => l.wheelchairAccessible === 'ACCESSIBLE';
const accessNote = it => { const rides = it.legs.filter(C.isRide), ok = rides.filter(access); return !rides.length ? '' : `<span class="wk">${I('chair')}${ok.length === rides.length ? (ok.length > 1 ? 'כל הקווים נגישים' : 'הקו נגיש') : ok.length ? `נגיש: ${ok.map(l => 'קו ' + esc(label(l))).join(', ')}. על השאר אין מידע` : 'אין מידע על נגישות'}</span>`; };
const extras = () => { const fav = store.get('favs', []).some(p => samePlace(p, S.to)); return `<div class="two extra"><button class="go ghost" data-a="share">${I('share')}שיתוף המסלול</button><button class="go ghost" data-a="fav" aria-pressed="${fav}">${I('star')}${fav ? 'הסרה מהמועדפים' : 'למועדפים'}</button></div>`; };
const samePlace = (a, b) => a && b && (!a.lat || !b.lat) ? a.name === b.name : a && b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;
function detail() {
  const now = Date.now(), on = S.going === S.it, from = on ? S.idx : 0, r = on ? timing() : C.retime(S.it, now), rest = S.it.legs.slice(from);
  return `${r.missed >= 0 ? `<div class="alert"><span>${missText(r)}</span></div>` : tightNote(S.it) ? `<div class="alert">${tightNote(S.it)}</div>` : ''}${strip(S.it)}${stats(r.eta - now, rest.reduce((s, l) => s + l.meters, 0), r.eta, walkMs(rest))}<button class="go" data-a="start">${on ? 'המשך הליווי' : 'יוצאים לדרך'}</button>${extras()}${movedNote(S.it, now)}${liveNote([S.it])}${accessNote(S.it)}${timeline(r, from)}<p class="src">מחיר הנסיעה לא מופיע כאן, כי הוא לא זמין במקור הנתונים. מידע על נגישות מוצג רק כשהוא מדווח.</p>`;
}
function renderNav() {
  if (S.view !== 'nav') return; const now = Date.now(), l = leg(), r = timing(), pos = livePos(), p = pos && C.progress(l, pos), sh = $('#sheet');
  const next = S.it.legs[S.idx + 1], left = (p && p.off < 500 && (S.onboard || !C.isRide(l)) ? p.left : l.meters) + S.it.legs.slice(S.idx + 1).reduce((s, x) => s + x.meters, 0);
  let h, sub, badge, btn;
  if (!C.isRide(l)) {
    const wm = p && p.off < 500 ? p.left : l.meters; badge = I('walk'); h = `${C.fmtMin(Math.max(60e3, l.duration * 1000 * Math.min(1, wm / Math.max(1, l.meters))))} הליכה (${C.fmtDist(wm)}) עד ${esc(name(l.to))}`; btn = next ? 'הגעתי לתחנה' : 'הגעתי';
    sub = next && C.isRide(next) ? `${chip(next)} ${C.dep(next) > now ? 'יציאה בעוד ' + C.fmtMin(C.dep(next) - now) : 'יציאה עכשיו'}` : 'הליכה';
  } else if (!S.onboard) {
    badge = `<bdi>${esc(label(l)).slice(0, 5)}</bdi>`; h = C.dep(l) - now < 45e3 ? 'הגעה לתחנה עכשיו' : `הגעה לתחנה בעוד ${C.fmtMin(C.dep(l) - now)}`; btn = 'עליתי';
    const v = near(l); sub = v && v.left > 0 ? `במרחק משוער של ${C.fmtDist(v.left)}${v.stops > 0 ? `, ${v.stops === 1 ? 'תחנה אחת' : v.stops + ' תחנות'} ממך` : ''}` : `${esc(name(l.from))}${toward(l) ? ' · לכיוון ' + esc(toward(l)) : ''}`;
  } else {
    const n = C.stopsLeft(l, pos); badge = `<bdi>${esc(label(l)).slice(0, 5)}</bdi>`; btn = 'ירדתי';
    h = pos ? (n === 1 ? 'יורדים בתחנה הבאה' : `יורדים בעוד ${n} תחנות`) : `ירידה ב־${C.clock(C.arr(l))}`; sub = `${esc(name(l.to))} · ${C.fmtMin(C.arr(l) - now)}`;
  }
  paint($('#top'), '');
  paint(sh, `${S.better ? `<div class="alert"><span>${r.missed >= 0 ? 'יש מסלול חלופי' : 'יש דרך מהירה יותר'}, הגעה ${C.clock(C.retime(S.better, now).eta)}</span><button data-a="switch">מעבר</button></div>` : r.missed >= 0 ? `<div class="alert"><span>${missText(r)}</span><button data-a="replan">מסלול חדש</button></div>` : ''}
  <div class="now ${C.kind(l)}"><span class="badge">${badge}</span><div><h1>${h}</h1><small>${sub}</small></div></div>
  ${stats(r.eta - now, left, r.eta, walkMs(S.it.legs.slice(S.idx + 1)) + (C.isRide(l) ? 0 : l.duration * 1000 * (p && p.off < 500 ? Math.min(1, p.left / Math.max(1, l.meters)) : 1)))}
  <div class="two"><button class="go" data-a="step">${btn}</button><button class="go ghost" data-a="stop" style="flex:.5">סיום</button></div>
  ${C.isRide(l) ? `<p style="margin-top:12px">${status(l)}${C.isFresh(l) ? ` <small>· ${ageText(l)}</small>` : ''}</p>` : ''}${movedNote(S.it, now, true)}${liveNote([S.it])}<button class="go ghost sharebtn" data-a="share">${I('share')}שיתוף המסלול</button>${timeline(r, S.idx)}`); size();
  const vl = C.isRide(l) ? l : next && C.isRide(next) ? next : null; mark('veh', null); if (vl && near(vl)) mark('veh', near(vl).pos, 'veh ' + C.kind(vl), I(C.kind(vl)) + `<bdi>${esc(label(vl))}</bdi>`);
}

async function copy(s) {
  try { await Promise.race([navigator.clipboard.writeText(s), new Promise((_, no) => setTimeout(() => no(Error('slow')), 1200))]); return true; } catch {}
  const a = document.createElement('textarea'); a.value = s; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); try { return document.execCommand('copy'); } catch { return false; } finally { a.remove(); }
}
// ---------- actions
const goHome = () => { S.view = 'home'; S.going = null; wantKey = null; S.needPos = false; S.loading = false; fitted = null; S.it = null; S.to = null; S.from = null; S.list = []; S.mode = 'all'; S.when = { type: 'now' }; S.pool = []; planN++; planCtl?.abort(); S.searching = false; mark('veh', null); drawRoute(); render(); homeMap(400); };
const endNav = () => { native('keepOn', false); lock?.release?.(); lock = null; mark('veh', null); };
const A = {
  tip: () => { store.set('tip', 1); render(); },
  intro: () => { store.set('intro', 1); render(); }, back, here: () => pick(HERE), pickRecent: d => use(store.get('recent', [])[d.i], pick), recentFrom: d => use(store.get('recentFrom', [])[d.i], pick), research: () => { const e = cur(); e.state = 'load'; showFound(e); geocode(e); }, relive: () => { for (const l of (S.view === 'results' ? S.list : [S.it]).flatMap(i => i?.legs || [])) if (l.failed) { l.failed = false; l.checking = Date.now(); } render(); live(); },
  forget: d => { store.set(d.k, store.get(d.k, []).filter((_, i) => i !== +d.i)); S.view === 'home' && cur().v === 'home' ? render() : showFound(); toast('נמחק מהרשימה'); },
  wipe: async d => { if (!await ask('לנקות את הרשימה?', `הפריטים ברשימת ״${TITLE[d.k]}״ יימחקו. הבית והעבודה יישארו.`, 'ניקוי הכול', 'ביטול')) return; store.set(d.k, []); cur().v === 'home' ? render() : showFound(); },
  adjust: d => { S.adj = d.k; const p = S[d.k]; enter('adjust'); render(); fitted = null; map.jumpTo({ center: [p.lon, p.lat], zoom: 17, padding: { top: 0, bottom: 0, left: 0, right: 0 } }); mark('aim', [p.lat, p.lon], 'aim', I('pin')); },
  adjusted: () => { const k = S.adj, c = map.getCenter(), old = S[k], key = k === 'to' ? 'recent' : 'recentFrom', p = { name: old.name, sub: 'מיקום שנבחר במפה', lat: c.lat, lon: c.lng };
    S[k] = p; store.set(key, store.get(key, []).map(x => x.name === old.name && x.sub === old.sub ? p : x)); for (const h of ['home', 'work']) { const x = store.get(h); if (x && x.name === old.name && x.sub === old.sub) store.set(h, p); } mark('aim', null); enter('results'); plan(); },
  search: () => openSearch('to'), editFrom: () => openSearch('from'), board: d => board(nearList[d.i]), toStop: () => { const s = boardStop; setDest({ name: s.name, sub: 'תחנה', lat: s.lat, lon: s.lon, stop: true }); }, pick: d => pick(cur().found[d.i]),
  recent: d => use(store.get('recent', [])[d.i], setDest), quick: d => { const p = store.get(d.k); p ? use(p, setDest) : openSearch('to', d.k); },
  home: () => { leaveTo(0); sync(); }, retry: () => { S.denied = false; plan(); },
  swap: () => { const f = S.from || HERE, here = f.here && S.pos ? { name: 'המיקום שיצאתי ממנו', lat: S.pos[0], lon: S.pos[1] } : f; if (here.here) return toast('עוד לא נמצא המיקום שלך'); [S.from, S.to] = [S.to, here]; enter('results'); plan(); },
  more, mode: d => { if (S.mode !== d.k) { S.mode = d.k; plan(); } }, anyMode: () => { S.mode = 'all'; plan(); },
  sort: d => { S.sort = d.k; sortList(); render(); }, open: d => { S.it = S.list[d.i]; attach(); enter('detail'); document.documentElement.style.removeProperty('--mh'); render(); drawRoute(); fit(S.it.legs.flatMap(l => l.line)); live(); },
  start: async () => { const t = trip(); if (t && S.going !== S.it && !await ask('להתחיל מסע חדש?', `המסע הפעיל אל ${esc(t.to.name)} יסתיים.`, 'מסע חדש', 'ביטול')) return; start(); },
  resume, favTo: d => use(store.get('favs', [])[d.i], setDest), pickFav: d => use(store.get('favs', [])[d.i], pick),
  fav: () => { const l = store.get('favs', []), had = l.some(p => samePlace(p, S.to)); store.set('favs', had ? l.filter(p => !samePlace(p, S.to)) : [savable({ name: S.to.name, sub: S.to.sub, lat: S.to.lat, lon: S.to.lon, src: S.to.src }), ...l].slice(0, 20)); toast(had ? 'היעד הוסר מהמועדפים' : 'היעד נוסף למועדפים'); render(); },
  share: async () => {
    const r = S.view === 'nav' ? timing() : C.retime(S.it, Date.now()), url = location.origin + location.pathname + hashOf('detail'), lines = S.it.legs.filter(C.isRide).map(l => C.kind(l) === 'rail' ? 'רכבת' : 'קו ' + label(l)).join(', ');
    const text = `${S.view === 'nav' ? 'בדרך' : 'מסלול'} אל ${S.to.name}, הגעה ${C.clock(r.eta)}${lines ? ` (${lines})` : ''}`;
    // Phones open their own share sheet; elsewhere, or if it does not open, the link is copied. Either way something is seen.
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { return await navigator.share({ title: 'דרך', text, url }); } catch (e) { if (e.name === 'AbortError') return; } }
    if (await copy(text + '\n' + url)) return toast('הקישור הועתק');
    ask('קישור למסלול', `<input readonly aria-label="קישור" value="${esc(url)}">`, 'סגירה', 'ביטול'); $('#ask input').select();
  },
  step, stop: async () => { if (await ask('לסיים את הליווי?', 'ההתראות והעדכונים על הנסיעה ייפסקו.', 'סיום', 'המשך נסיעה') && S.view === 'nav') { drop(); back(); store.set('trip', null); } }, switch: () => { S.it = S.better; S.from = HERE; drawRoute(); start(); }, replan: () => { endNav(); drop(); S.from = HERE; enter('results'); plan(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset); });
$('#locate').innerHTML = I('loc'); $('#locate').onclick = () => { S.denied = false; watch(); if (S.pos) map?.easeTo({ center: [S.pos[1], S.pos[0]], zoom: 15.5 }); else toast('מאתרים את המיקום שלך'); };
// Android back button: true = handled here
window.onBack = () => { if ($('#ask').open) { $('#ask').close(); return true; } return back(); };
// Drag the handle to resize the panel; a tap toggles between half and full.
{ const g = $('#grab'), root = document.documentElement, set = p => { root.style.setProperty('--mh', p + 'dvh'); size(); }; let y0 = null, h0, moved;
  g.onpointerdown = e => { y0 = e.clientY; h0 = $('#panel').offsetHeight; moved = false; g.setPointerCapture(e.pointerId); $('#panel').style.transition = 'none'; };
  g.onpointermove = e => { if (y0 == null) return; if (Math.abs(e.clientY - y0) > 6) moved = true; if (moved) set(Math.max(20, Math.min(88, (h0 + y0 - e.clientY) / innerHeight * 100))); };
  g.onpointerup = g.onpointercancel = () => { if (y0 == null) return; y0 = null; $('#panel').style.transition = ''; const now = parseFloat(root.style.getPropertyValue('--mh')) || 60;
    set(moved ? [26, 60, 86].sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] : now > 70 ? 60 : 86); setTimeout(size, 260); };
}
let refit; addEventListener('resize', () => { size(); clearTimeout(refit); refit = setTimeout(() => fit(), 250); }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (S.view === 'nav') navigator.wakeLock?.request('screen').then(l => lock = l).catch(() => {}); live(); recheck(); } });
setInterval(live, 45000); setInterval(() => recheck(), 30000); setInterval(() => {
  if (S.view === 'nav') return renderNav(); if (!['results', 'detail'].includes(S.view) || S.loading) return;
  if (S.view === 'results' && S.list.length) { // departures that have already left drop off the list
    const now = Date.now(); S.list = S.list.filter(i => !i.legs.some(C.isRide) || C.retime(i, now).leaveAt > now - 60e3); if (!S.list.some(i => i.legs.some(C.isRide))) return plan();
  } render();
}, 10000);
if (!window.Android && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot(); initMap(); watch();
