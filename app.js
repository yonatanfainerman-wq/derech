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
}; P.tram = P.rail;
const I = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const store = { get: (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch {} } };

const S = { view: 'home', pos: null, from: null, to: null, list: [], sort: 'fast', mode: 'all', it: null, idx: 0, onboard: false, better: null, error: '', loading: false, warned: '' };
const HERE = { name: 'המיקום שלי', here: true };
const origin = () => !S.from || S.from.here ? S.pos : [S.from.lat, S.from.lon];
let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3500); }
async function getJSON(url, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}

// ---------- map
let map, mapReady = false; const marks = {};
const dark = matchMedia('(prefers-color-scheme:dark)');
const styleUrl = () => `https://tiles.openfreemap.org/styles/${dark.matches ? 'dark' : 'positron'}`;
async function initMap() {
  try {
    const src = await (await fetch('vendor/rtl.js')).blob();
    await maplibregl.setRTLTextPlugin(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), false).catch(e => console.warn('rtl', e));
    map = new maplibregl.Map({ container: 'map', style: styleUrl(), center: [34.7818, 32.0853], zoom: 11.5, attributionControl: false, dragRotate: false, pitchWithRotate: false });
    if (S.pos) { mark('me', S.pos, 'me'); if (S.view === 'home') map.jumpTo({ center: [S.pos[1], S.pos[0]], zoom: 14.5 }); }
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('style.load', () => { mapReady = true; hebrewLabels(); drawRoute(); });
    map.once('idle', () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
    map.on('contextmenu', e => pickOnMap(e.lngLat));
    let hold; map.on('touchstart', e => { if (e.points.length > 1) return clearTimeout(hold); hold = setTimeout(() => pickOnMap(e.lngLat), 650); });
    for (const ev of ['touchend', 'touchmove', 'touchcancel', 'movestart']) map.on(ev, () => clearTimeout(hold));
    dark.addEventListener('change', () => map.setStyle(styleUrl()));
  } catch (e) { console.warn('map', e); }
}
function hebrewLabels() {
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && /name/.test(JSON.stringify(l.layout?.['text-field'] || '')))
    map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:he'], ['get', 'name']]);
}
function pickOnMap(ll) { if (S.view === 'nav') return; navigator.vibrate?.(20); setDest({ name: 'נקודה במפה', lat: ll.lat, lon: ll.lng }); }
function mark(id, ll, cls, html = '') {
  if (!map) return; if (!ll) { marks[id]?.remove(); delete marks[id]; return; }
  if (!marks[id]) { const el = document.createElement('div'); el.className = cls; marks[id] = new maplibregl.Marker({ element: el }).setLngLat([ll[1], ll[0]]).addTo(map); }
  const el = marks[id].getElement(); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } marks[id].setLngLat([ll[1], ll[0]]);
}
const color = k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
function drawRoute() {
  if (!mapReady) return; const legs = S.it?.legs || [];
  const data = { type: 'FeatureCollection', features: legs.map(l => ({ type: 'Feature', properties: { k: C.kind(l), c: color(C.kind(l)) }, geometry: { type: 'LineString', coordinates: l.line.map(p => [p[1], p[0]]) } })) };
  if (map.getSource('r')) map.getSource('r').setData(data); else {
    map.addSource('r', { type: 'geojson', data }); const layout = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'r0', type: 'line', source: 'r', filter: ['!=', 'k', 'walk'], layout, paint: { 'line-color': dark.matches ? '#14181d' : '#fff', 'line-width': 10 } });
    map.addLayer({ id: 'r1', type: 'line', source: 'r', filter: ['!=', 'k', 'walk'], layout, paint: { 'line-color': ['get', 'c'], 'line-width': 6 } });
    map.addLayer({ id: 'r2', type: 'line', source: 'r', filter: ['==', 'k', 'walk'], layout, paint: { 'line-color': ['get', 'c'], 'line-width': 5, 'line-dasharray': [0, 1.8] } });
  }
  mark('dest', S.to && S.view !== 'home' ? [S.to.lat, S.to.lon] : null, 'pin');
}
function fit(pts) {
  if (!map || !pts.length) return; const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend([p[1], p[0]]));
  map.fitBounds(b, { padding: { top: 110, bottom: Math.min(innerHeight * .6, $('#sheet').offsetHeight) + 50, left: 45, right: 45 }, maxZoom: 16, duration: 600 });
}

// ---------- location
let watching = false;
function watch() {
  if (watching || !navigator.geolocation) return; watching = true;
  navigator.geolocation.watchPosition(p => {
    const first = !S.pos; S.pos = [p.coords.latitude, p.coords.longitude]; S.acc = p.coords.accuracy; S.posAt = Date.now();
    mark('me', S.pos, 'me');
    if (first && S.view === 'home') map?.jumpTo({ center: [S.pos[1], S.pos[0]], zoom: 14.5 });
    if (first && S.view === 'results' && !S.list.length && !S.loading) plan();
    if (S.view === 'nav') { advance(); renderNav(); } else if (S.view === 'home') loadNear();
  }, e => { if (e.code === 1) { watching = false; S.denied = true; } if (S.view === 'results' && !S.pos) { S.error = 'loc'; S.loading = false; render(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
const livePos = () => S.pos && Date.now() - S.posAt < 60e3 && S.acc < 150 ? S.pos : null;

// ---------- search
let field = 'to', saveAs = null, sq = 0, stimer, found = [];
function openSearch(f = 'to', as = null) {
  field = f; saveAs = as; const el = $('#search'); el.hidden = false; found = [];
  el.innerHTML = `<div class="fields"><button class="icon" data-a="closeSearch" aria-label="חזרה">${I('back')}</button><div><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${as ? `כתובת ל${as === 'home' ? 'בית' : 'עבודה'}` : f === 'from' ? 'מאיפה יוצאים?' : 'לאן נוסעים?'}" aria-label="חיפוש"></div></div><div id="res"></div>`;
  $('#q').oninput = () => { clearTimeout(stimer); stimer = setTimeout(geocode, 280); }; $('#q').focus(); showFound();
}
const row = (p, i, icon = 'pin') => `<button class="row" data-a="pick" data-i="${i}">${I(icon)}<span><b class="cut">${esc(p.name)}</b>${p.sub ? `<small class="cut">${esc(p.sub)}</small>` : ''}</span>${S.pos && p.lat ? `<em>${C.fmtDist(C.dist(S.pos, [p.lat, p.lon]))}</em>` : ''}</button>`;
function showFound(msg) {
  if (msg) return $('#res').innerHTML = `<p class="empty">${msg}</p>`;
  if (!$('#q').value.trim()) { found = [...(field === 'from' ? [HERE] : []), ...store.get('recent', [])]; $('#res').innerHTML = found.map((p, i) => row(p, i, p.here ? 'loc' : 'clock')).join(''); }
  else $('#res').innerHTML = found.map((p, i) => row(p, i, p.stop ? 'bus' : 'pin')).join('');
}
async function geocode() {
  const q = $('#q')?.value.trim(), n = ++sq; if (!q) return showFound(); if (q.length < 2) return;
  try {
    const u = new URLSearchParams({ text: q, language: 'he' }); if (S.pos) { u.set('place', S.pos.map(x => x.toFixed(3)).join()); u.set('placeBias', '2'); }
    const r = await getJSON(`${API}/v1/geocode?${u}`, 12000); if (n !== sq) return;
    const seen = new Set();
    found = r.filter(m => m.lat > 29 && m.lat < 33.6 && m.lon > 34 && m.lon < 36).map(m => {
      const area = (m.areas || []).find(a => a.default) || (m.areas || []).find(a => a.adminLevel === 8), addr = [m.street, m.houseNumber].filter(Boolean).join(' ');
      return { name: m.name || addr, sub: [m.type === 'STOP' ? 'תחנה' : m.name !== addr ? addr : '', area?.name].filter(Boolean).join(', '), lat: m.lat, lon: m.lon, stop: m.type === 'STOP' };
    }).filter(p => { const k = p.name + p.sub; return !seen.has(k) && seen.add(k); }).slice(0, 12);
    showFound(found.length ? '' : 'לא נמצאו תוצאות. אפשר לנסות שם רחוב ועיר.');
  } catch { if (n === sq) showFound('החיפוש לא זמין כרגע. כדאי לבדוק את החיבור לאינטרנט.'); }
}
function pick(p) {
  $('#search').hidden = true;
  if (saveAs) { store.set(saveAs, p); toast('נשמר'); return render(); }
  if (!p.here) store.set('recent', [p, ...store.get('recent', []).filter(x => x.name !== p.name || x.sub !== p.sub)].slice(0, 8));
  if (field === 'from') { S.from = p; if (S.to) { S.view = 'results'; plan(); } else render(); } else setDest(p);
}
function setDest(p) { S.to = p; S.from ||= HERE; S.view = 'results'; watch(); plan(); }

// ---------- routing
let planN = 0;
const hasRail = i => i.legs.some(l => C.kind(l) === 'rail');
let stationsP; const stations = () => stationsP ||= getJSON(`${API}/v1/map/stops?` + new URLSearchParams({ min: '29.4,35.7', max: '33.4,34.2', modes: 'REGIONAL_RAIL', grouped: true, language: 'he' })).catch(e => { stationsP = null; throw e; });
const planUrl = (a, b, extra = {}) => `${API}/v5/plan?` + new URLSearchParams({ fromPlace: a.join(), toPlace: b.join(), time: new Date().toISOString(), numItineraries: 6, maxPreTransitTime: 1500, maxPostTransitTime: 1500, language: 'he', ...extra });
async function query(a, b, extra) {
  const r = await getJSON(planUrl(a, b, extra), 30000), now = Date.now();
  return [...(r.direct || []).filter(d => d.duration < 5400), ...(r.itineraries || [])].filter(i => i.legs?.length).map(C.prep).filter(i => !i.legs.some(l => l.cancelled) && (!i.legs.some(C.isRide) || C.retime(i, now).leaveAt > now - 60e3));
}
const nearRail = async (p, n) => [...await stations()].map(s => ({ ...s, d: C.dist(p, [s.lat, s.lon]) })).sort((x, y) => x.d - y.d).slice(0, n);
// The router keeps only a few journeys, so the search is run several ways and merged: anything goes, buses only,
// and through the railway stations nearest each end (which finds bus + train combinations).
async function fetchPlans(a, b) {
  const mode = S.mode, jobs = [];
  if (mode !== 'bus') jobs.push(query(a, b));
  if (mode !== 'rail') jobs.push(query(a, b, { transitModes: 'BUS,COACH,TRAM,SUBWAY,FUNICULAR' }));
  if (mode === 'rail' || mode === 'all' && C.dist(a, b) > 5000) jobs.push((async () => {
    const wide = mode === 'rail', ids = new Set([...await nearRail(a, wide ? 3 : 2), ...await nearRail(b, wide ? 2 : 1)].map(s => s.stopId));
    return (await Promise.allSettled([...ids].map(via => query(a, b, { via })))).flatMap(g => g.value || []);
  })());
  const got = await Promise.allSettled(jobs); if (got.every(g => g.status === 'rejected')) throw got[0].reason;
  const all = C.merge(got.flatMap(g => g.value || []).filter(i => mode !== 'rail' || hasRail(i)), Date.now()), top = all.slice(0, 7);
  // Always leave one train and one bus-only journey in view to compare, when they exist.
  for (const want of [hasRail, i => !hasRail(i)]) { const x = all.find(want); if (x && !top.includes(x)) top.push(x); }
  return top;
}

async function plan() {
  const n = ++planN; S.list = []; S.it = null; S.error = ''; S.loading = true; mark('veh', null); render();
  if (!origin()) { watch(); if (S.denied) { S.error = 'loc'; S.loading = false; render(); } return; }
  try { const l = await fetchPlans(origin(), [S.to.lat, S.to.lon]); if (n !== planN) return; S.list = l; if (!l.length) S.error = 'none'; }
  catch (e) { console.warn(e); if (n !== planN) return; S.error = 'net'; }
  S.loading = false; sortList(); S.it = S.list[0] || null; render(); drawRoute(); if (S.it) fit(S.it.legs.flatMap(x => x.line)); live();
}
function sortList() {
  const now = Date.now(), key = { fast: i => C.retime(i, now).eta, walk: C.walkMeters, change: i => i.legs.filter(C.isRide).length * 1e9 + C.retime(i, now).eta - now }[S.sort];
  // A journey whose connection breaks goes last, whatever the sort.
  S.list.sort((a, b) => (C.retime(a, now).missed >= 0) - (C.retime(b, now).missed >= 0) || key(a) - key(b));
}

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
  const first = boardStop !== s, el = $('#search'); boardStop = s;
  if (first) { el.hidden = false; el.scrollTop = 0; el.innerHTML = `<div class="fields"><button class="icon" data-a="closeSearch" aria-label="חזרה">${I('back')}</button><div><b class="cut">${esc(s.name)}</b><small>${C.fmtDist(s.d)} ממך</small></div><button class="go ghost" data-a="toStop">ניווט</button></div><div id="brd"><div class="load"></div><div class="load"></div></div>`; }
  try {
    const now = Date.now(), r = await getJSON(`${API}/v5/stoptimes?` + new URLSearchParams({ stopId: s.stopId, n: 25, time: new Date(now).toISOString(), language: 'he' }), 15000); if (boardStop !== s) return;
    const list = r.stopTimes.map(x => ({ ...x, t: C.T(x.place.departure || x.place.scheduledDeparture) })).filter(x => x.t > now - 30e3 && x.place.pickupType !== 'NOT_ALLOWED' && x.tripTo?.stopId !== x.place.stopId);
    $('#brd').innerHTML = list.length ? list.map(x => `<div class="row">${chip(x)}<span><b class="cut">${esc(toward(x))}</b>${C.kind(x) === 'rail' ? `<small>רכבת ${esc(x.headsign)}${x.place.track ? `, רציף ${esc(x.place.track)}` : ''}</small>` : ''}${x.cancelled || x.tripCancelled ? '<span class="live late">בוטל</span>' : ''}</span><em><b>${C.fmtMin(x.t - now)}</b> ${C.clock(x.t)}</em></div>`).join('') + '<p class="empty"><small>זמני היציאה לפי לוח הזמנים</small></p>' : '<p class="empty">אין יציאות קרובות מהתחנה הזו.</p>';
  } catch { if (boardStop === s && first) $('#brd').innerHTML = '<p class="empty">זמני היציאה לא זמינים כרגע.</p>'; }
}
setInterval(() => { if (boardStop && !document.hidden) board(boardStop); }, 30000);

// ---------- live vehicles
const trips = new Map(); let liveBusy = false;
async function tripOf(id) {
  if (!trips.has(id)) trips.set(id, getJSON(`${API}/v5/trip?` + new URLSearchParams({ tripId: id, language: 'he' })).then(C.prepTrip).catch(() => { trips.delete(id); return null; }));
  return trips.get(id);
}
async function live() {
  if (liveBusy || document.hidden || !['results', 'detail', 'nav'].includes(S.view)) return; liveBusy = true;
  try {
    const now = Date.now(), its = S.view === 'results' ? S.list : [S.it], legs = its.flatMap(i => i?.legs || []).filter(l => C.isRide(l) && l.tripId && C.dep(l) < now + 60 * 60e3 && C.arr(l) > now - 5 * 60e3);
    // Buses are looked up by route, trains by train number (which the timetable gives as the headsign).
    legs.sort((a, b) => C.dep(a) - C.dep(b));
    const groups = {}; for (const l of legs) {
      const q = C.kind(l) === 'rail' && /^\d+$/.test(l.headsign || '') ? `siri_routes__operator_ref=2&siri_ride__vehicle_ref=${l.headsign}` : C.routeRef(l.routeId) && `siri_routes__line_ref=${C.routeRef(l.routeId)}`;
      if (q) (groups[q] ||= []).push(l);
    }
    for (const ls of Object.values(groups).slice(0, 8)) for (const l of ls) l.checking = l.checking ?? true;
    render(); const jobs = Object.entries(groups).slice(0, 8), work = async ([ref, ls]) => {
      try {
        const rows = await getJSON(`${STRIDE}/siri_vehicle_locations/list?` + ref + '&' + new URLSearchParams({ recorded_at_time_from: new Date(now - C.MAX_AGE).toISOString(), recorded_at_time_to: new Date(now + 60e3).toISOString(), order_by: 'recorded_at_time desc', limit: 200 }), 55000);
        S.liveOk = Date.now();
        for (const l of ls) {
          const trip = await tripOf(l.tripId); if (!trip) continue;
          const v = C.pickVehicle(rows, trip.stops[0].t), d = v && C.vehicleDelay(trip, v);
          if (!d) { if (l.live && Date.now() - l.live.at > C.MAX_AGE) { l.live = null; l.delay = 0; } continue; }
          const b = C.project([l.from.lat, l.from.lon], trip.line, trip.cum).along;
          l.delay = d.delay; l.live = { ...d, trip, board: b }; if (S.view === 'results') sortList(); render();
        }
      } catch (e) { console.warn('live', ref, e.message); }
      for (const l of ls) l.checking = false; render();
    };
    // Three at a time: the public server is slow and shared.
    await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await work(jobs.shift()); }));
  } finally { liveBusy = false; }
  if (S.view === 'results') sortList(); render();
}
// While travelling: is there now a faster way from here?
async function recheck(force) {
  if (S.view !== 'nav' || !S.to || document.hidden) return; const now = Date.now(), r = timing();
  if (!force && (S.onboard || r.missed < 0) && now - (S.checked || 0) < 120e3) return;
  if (S.onboard) return; // cannot change vehicles mid-ride
  const a = livePos(); if (!a) return; S.checked = now;
  try { const it = S.it, l = await fetchPlans(a, [S.to.lat, S.to.lon]); if (S.it !== it || S.view !== 'nav') return;
    const best = l.filter(i => C.retime(i, now).missed < 0).sort((x, y) => C.retime(x, now).eta - C.retime(y, now).eta)[0];
    S.better = best && (timing().missed >= 0 || C.retime(best, now).eta < timing().eta - 3 * 60e3) ? best : null; renderNav();
  } catch {}
}

// ---------- journey progress
const leg = () => S.it.legs[S.idx];
function timing() { const l = leg(), p = !C.isRide(l) && livePos() ? C.progress(l, livePos()) : null; return C.retime(S.it, Date.now(), S.idx, p && p.off < 500 ? p.left : (S.view === 'nav' && !C.isRide(l) ? l.meters : null), S.onboard); }
function step() {
  const l = leg(); if (C.isRide(l) && !S.onboard) S.onboard = true;
  else if (S.idx < S.it.legs.length - 1) { S.idx++; S.onboard = false; } else return arrive();
  S.better = null; renderNav(); focusLeg();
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
function arrive() { native('keepOn', false); S.view = 'done'; render(); }
const native = (f, ...a) => { try { window.Android?.[f](...a); } catch {} };
let lock; async function start() {
  unlockAudio();
  S.view = 'nav'; S.idx = 0; S.onboard = false; S.better = null; S.warned = ''; S.checked = Date.now(); watch(); native('keepOn', true);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {} render(); focusLeg(); live();
}
function focusLeg() { const l = leg(); fit([...l.line, ...(livePos() ? [livePos()] : [])]); }

// ---------- views
const name = p => p.name === 'START' ? (S.from?.name || 'נקודת המוצא') : p.name === 'END' ? S.to.name : p.name;
const label = l => l.routeShortName || (C.kind(l) === 'rail' ? 'רכבת' : C.kind(l) === 'tram' ? 'רק״ל' : 'קו');
const toward = l => (C.kind(l) === 'rail' && l.tripTo?.name) || (l.headsign || '').replace(/_/g, ', ');
const near = l => { if (!l.live) return null; const e = C.estimate(l.live.trip, l.live); return { pos: e.pos, left: l.live.board - e.along, stops: l.live.trip.stops.filter(s => s.along > e.along + 30 && s.along <= l.live.board + 30).length }; };
const ageText = l => { const a = Math.max(0, Math.round((Date.now() - l.live.at) / 60e3)); return `לפי GPS ${a < 1 ? 'מהדקה האחרונה' : a === 1 ? 'מלפני דקה' : `מלפני ${a} דק׳`}`; };
const chip = l => `<span class="chip ${C.kind(l)}">${I(C.kind(l))}<bdi class="cut">${esc(label(l))}</bdi></span>`;
function status(l) {
  if (l.cancelled) return '<span class="live late">הנסיעה בוטלה</span>';
  if (!l.live && !l.realTime && l.checking) return '<span class="live plan">בודק מידע חי…</span>';
  if (!l.live && !l.realTime) return '<span class="live plan">לפי לוח הזמנים</span>';
  const d = Math.round((C.dep(l) - C.T(l.scheduledStartTime)) / 60e3);
  return `<span class="live on ${d > 1 ? 'late' : ''}">${d > 1 ? `באיחור ${d} דק׳` : d < -1 ? `מקדים ב־${-d} דק׳` : 'בזמן'}</span>`;
}
const strip = it => `<div class="legs">${it.legs.filter(l => C.isRide(l) || l.meters > 60).map(l => C.isRide(l) ? chip(l) : `<span class="w">${I('walk')}${Math.max(1, Math.round(l.duration / 60))}</span>`).join('<i>·</i>')}</div>`;
function render() {
  const top = $('#top'), sh = $('#sheet'), keep = sh.scrollTop, open = [...sh.querySelectorAll('details')].map(d => d.open);
  if (S.view === 'nav') renderNav();
  else if (S.view === 'home') {
    top.innerHTML = `<button class="ask" data-a="search">${I('search')}לאן נוסעים?</button>`;
    const q = (k, t) => { const p = store.get(k); return `<button data-a="quick" data-k="${k}">${I(k)}<span><b>${t}</b><small class="cut">${p ? esc(p.name) : 'הוספת כתובת'}</small></span></button>`; };
    const rec = store.get('recent', []).slice(0, 3);
    const tip = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && !store.get('tip');
    sh.innerHTML = (tip ? `<div class="tip"><span><b>הוספה למסך הבית</b><small>ב־Safari לוחצים על כפתור השיתוף ובוחרים ״הוסף למסך הבית״</small></span><button class="icon" data-a="tip" aria-label="סגירה">${I('x')}</button></div>` : '') + `<div class="quick">${q('home', 'בית')}${q('work', 'עבודה')}</div>` + (rec.length ? `<h2>אחרונים</h2>${rec.map((p, i) => row(p, i, 'clock').replace('"pick"', '"recent"')).join('')}` : '') + (nearList.length ? `<h2>תחנות קרובות</h2>${nearList.map(stopRow).join('')}` : ''); loadNear();
  } else {
    top.innerHTML = `<div class="trip"><button data-a="back" aria-label="חזרה">${I('back')}</button><button class="pts" data-a="editFrom"><small class="cut">מ־${esc((S.from || HERE).name)}</small></button><button class="pts" data-a="search"><b class="cut">${esc(S.to?.name)}</b></button><button data-a="swap" aria-label="החלפת כיוון">${I('swap')}</button></div>`;
    if (S.view === 'done') sh.innerHTML = `<div class="empty"><b>הגעת ליעד</b>${esc(S.to.name)}<button class="go" data-a="home">סיום</button></div>`;
    else if (S.view === 'detail') sh.innerHTML = detail();
    else if (S.loading) sh.innerHTML = `${modes()}<b>${origin() ? 'מחפש את הדרך המהירה' : 'מאתר את המיקום שלך'}</b><div class="load"></div><div class="load"></div>`;
    else if (S.error) { const [a, b, c, d] = { loc: ['אין גישה למיקום', 'אפשר לאשר מיקום בהגדרות הטלפון, או לבחור נקודת יציאה.', 'editFrom', 'בחירת נקודת יציאה'], net: ['לא הצלחנו לחשב מסלול', 'כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.', 'retry', 'ניסיון נוסף'], none: ['לא נמצאה דרך עכשיו', 'ייתכן שאין תחבורה ציבורית בשעה הזו.', 'retry', 'ניסיון נוסף'] }[S.error === 'none' && S.mode !== 'all' ? 'mode' : S.error] || [S.mode === 'rail' ? 'לא נמצאה נסיעה ברכבת' : 'לא נמצאה נסיעה באוטובוס', 'אפשר לבדוק דרכים אחרות להגיע.', 'anyMode', 'הצגת כל הדרכים']; sh.innerHTML = `${S.error === 'loc' ? '' : modes()}<div class="empty"><b>${a}</b>${b}<button class="go" data-a="${c}">${d}</button></div>`; }
    else sh.innerHTML = `${modes()}<div class="seg sort">${[['fast', 'הכי מהיר'], ['walk', 'פחות הליכה'], ['change', 'פחות החלפות']].map(([k, t]) => `<button data-a="sort" data-k="${k}" aria-pressed="${S.sort === k}">${t}</button>`).join('')}</div>` + S.list.map(card).join('');
  }
  sh.querySelectorAll('details').forEach((d, i) => d.open = open[i]); sh.scrollTop = keep; size();
}
const modes = () => `<div class="seg mode">${[['all', 'הכול'], ['rail', 'רכבת'], ['bus', 'אוטובוס']].map(([k, t]) => `<button data-a="mode" data-k="${k}" aria-pressed="${S.mode === k}">${k === 'all' ? '' : I(k)}${t}</button>`).join('')}</div>`;
const size = () => document.documentElement.style.setProperty('--h', $('#sheet').offsetHeight + 'px');
function card(it, i) {
  const now = Date.now(), r = C.retime(it, now), f = it.legs.find(C.isRide), tr = it.legs.find(l => C.kind(l) === 'rail');
  return `<button class="card" data-a="open" data-i="${i}"><span class="head">${r.missed >= 0 ? '<span class="big">לא ודאי</span>' : `<span class="big">${C.fmtMin(r.eta - now)}</span><span>הגעה <b>${C.clock(r.eta)}</b></span>`}</span>${strip(it)}${tr ? `<small>רכבת מתחנת ${esc(name(tr.from))} ב־${C.clock(C.dep(tr))}, ירידה בתחנת ${esc(name(tr.to))}</small>` : ''}
  <span class="head">${r.missed >= 0 ? '<span class="live late">ההחלפה לא תספיק</span>' : f ? status(f) : '<span class="live plan">הליכה בלבד</span>'}<small>${f ? `יציאה ${r.leaveAt - now < 45e3 ? 'עכשיו' : 'בעוד ' + C.fmtMin(r.leaveAt - now)} · ` : ''}${C.fmtDist(C.totalMeters(it))}</small></span></button>`;
}
// A broken connection makes the arrival time meaningless, so none is shown.
const stats = (ms, m, eta, bad) => `<div class="stats"><div><b>${bad ? '–' : C.fmtMin(ms)}</b><small>זמן שנותר</small></div><div><b>${C.fmtDist(m)}</b><small>מרחק שנותר</small></div><div><b>${bad ? '–' : C.clock(eta)}</b><small>שעת הגעה</small></div></div>`;
function timeline(r, from = 0) {
  const li = S.it.legs.map((l, i) => {
    const t = r.times[i], past = i < from, st = t ? C.clock(t.start) : '', n = (l.intermediateStops || []).length + 1;
    if (!C.isRide(l)) return l.meters < 30 ? '' : `<li class="walk ${past ? 'past' : ''}"><span>${st}</span><i></i><div><b>${esc(name(l.from))}</b><small>הליכה ${C.fmtDist(l.meters)} · ${C.fmtMin(Math.max(60, l.duration) * 1000)}</small></div></li>`;
    return `<li class="${C.kind(l)} ${past ? 'past' : ''}"><span>${st}</span><i></i><div><b>${esc(name(l.from))}${l.from.track ? ` · רציף ${esc(l.from.track)}` : ''}</b>${chip(l)}${toward(l) ? `<small>${C.kind(l) === 'rail' && l.headsign ? `רכבת ${esc(l.headsign)} ` : ''}לכיוון ${esc(toward(l))}</small>` : ''}${past ? '' : `<span>${status(l)}${l.live ? ` <small>${ageText(l)}</small>` : ''}</span>`}
    <details><summary>${n === 1 ? 'תחנה אחת' : n + ' תחנות'} · ${C.fmtDist(l.meters)} · ${C.fmtMin(C.arr(l) - C.dep(l))}</summary>${(l.intermediateStops || []).map(s => `<p>${esc(s.name)}</p>`).join('')}<p><b>${esc(name(l.to))}</b></p></details></div></li>`;
  }).join('');
  return `<ol class="tl">${li}<li><span>${r.missed >= 0 ? '' : C.clock(r.eta)}</span><i></i><div><b>${esc(S.to.name)}</b></div></li></ol>`;
}
function detail() {
  const now = Date.now(), r = C.retime(S.it, now);
  return `${r.missed >= 0 ? '<div class="alert"><span>לפי המצב עכשיו לא תספיק את ההחלפה</span></div>' : ''}${strip(S.it)}${stats(r.eta - now, C.totalMeters(S.it), r.eta, r.missed >= 0)}<button class="go" data-a="start">יוצאים לדרך</button>${timeline(r)}`;
}
function renderNav() {
  if (S.view !== 'nav') return; const now = Date.now(), l = leg(), r = timing(), pos = livePos(), p = pos && C.progress(l, pos), sh = $('#sheet'), keep = sh.scrollTop, open = [...sh.querySelectorAll('details')].map(d => d.open);
  const next = S.it.legs[S.idx + 1], left = (p && p.off < 500 && (S.onboard || !C.isRide(l)) ? p.left : l.meters) + S.it.legs.slice(S.idx + 1).reduce((s, x) => s + x.meters, 0);
  let h, sub, badge, btn;
  if (!C.isRide(l)) {
    badge = I('walk'); h = `${C.fmtDist(p && p.off < 500 ? p.left : l.meters)} עד ${esc(name(l.to))}`; btn = next ? 'הגעתי לתחנה' : 'הגעתי';
    sub = next && C.isRide(next) ? `${chip(next)} ${C.dep(next) > now ? 'יוצא בעוד ' + C.fmtMin(C.dep(next) - now) : 'אמור לצאת עכשיו'}` : 'הליכה';
  } else if (!S.onboard) {
    badge = `<bdi>${esc(label(l)).slice(0, 5)}</bdi>`; h = C.dep(l) - now < 45e3 ? 'מגיע עכשיו' : `מגיע בעוד ${C.fmtMin(C.dep(l) - now)}`; btn = 'עליתי';
    const v = near(l); sub = v && v.left > 0 ? `במרחק משוער של ${C.fmtDist(v.left)}${v.stops > 0 ? `, ${v.stops === 1 ? 'תחנה אחת' : v.stops + ' תחנות'} ממך` : ''}` : `${esc(name(l.from))}${toward(l) ? ' · לכיוון ' + esc(toward(l)) : ''}`;
  } else {
    const n = C.stopsLeft(l, pos); badge = `<bdi>${esc(label(l)).slice(0, 5)}</bdi>`; btn = 'ירדתי';
    h = pos ? (n === 1 ? 'יורדים בתחנה הבאה' : `יורדים בעוד ${n} תחנות`) : `ירידה ב־${C.clock(C.arr(l))}`; sub = `${esc(name(l.to))} · ${C.fmtMin(C.arr(l) - now)}`;
  }
  $('#top').innerHTML = '';
  sh.innerHTML = `${S.better ? `<div class="alert"><span>${r.missed >= 0 ? 'יש מסלול חלופי' : 'יש דרך מהירה יותר'}, הגעה ${C.clock(C.retime(S.better, now).eta)}</span><button data-a="switch">מעבר</button></div>` : r.missed >= 0 ? `<div class="alert"><span>${S.it.legs[r.missed].cancelled ? 'הנסיעה בוטלה' : 'לא תספיק את הנסיעה הבאה'}</span><button data-a="replan">מסלול חדש</button></div>` : ''}
  <div class="now ${C.kind(l)}"><span class="badge">${badge}</span><div><h1>${h}</h1><small>${sub}</small></div></div>
  ${stats(r.eta - now, left, r.eta, r.missed >= 0)}
  <div class="two"><button class="go" data-a="step">${btn}</button><button class="go ghost" data-a="stop" style="flex:.5">סיום</button></div>
  ${C.isRide(l) ? `<p style="margin-top:12px">${status(l)}${l.live ? ` <small>${ageText(l)}</small>` : ''}</p>` : ''}${timeline(r, S.idx)}`;
  sh.querySelectorAll('details').forEach((d, i) => d.open = open[i]); sh.scrollTop = keep; size();
  const vl = C.isRide(l) ? l : next && C.isRide(next) ? next : null; mark('veh', null); if (vl?.live) mark('veh', near(vl).pos, 'veh ' + C.kind(vl), I(C.kind(vl)) + `<bdi>${esc(label(vl))}</bdi>`);
}

// ---------- actions
const goHome = () => { S.view = 'home'; S.it = null; S.to = null; S.from = null; S.list = []; S.mode = 'all'; planN++; mark('veh', null); drawRoute(); render(); };
const endNav = () => { native('keepOn', false); lock?.release?.(); lock = null; mark('veh', null); };
const A = {
  tip: () => { store.set('tip', 1); render(); },
  search: () => openSearch('to'), editFrom: () => openSearch('from'), closeSearch: () => { boardStop = null; $('#search').hidden = true; }, board: d => board(nearList[d.i]), toStop: () => { const s = boardStop; A.closeSearch(); setDest({ name: s.name, sub: 'תחנה', lat: s.lat, lon: s.lon, stop: true }); }, pick: d => pick(found[d.i]),
  recent: d => setDest(store.get('recent', [])[d.i]), quick: d => { const p = store.get(d.k); p ? setDest(p) : openSearch('to', d.k); },
  back: () => { if (S.view === 'detail') { S.view = 'results'; render(); } else goHome(); }, home: () => { endNav(); goHome(); }, retry: () => { S.denied = false; plan(); },
  swap: () => { const f = S.from || HERE, here = f.here && S.pos ? { name: 'המיקום שיצאתי ממנו', lat: S.pos[0], lon: S.pos[1] } : f; if (here.here) return toast('עוד לא נמצא המיקום שלך'); [S.from, S.to] = [S.to, here]; S.view = 'results'; plan(); },
  mode: d => { if (S.mode !== d.k) { S.mode = d.k; plan(); } }, anyMode: () => { S.mode = 'all'; plan(); },
  sort: d => { S.sort = d.k; sortList(); render(); }, open: d => { S.it = S.list[d.i]; S.view = 'detail'; $('#sheet').scrollTop = 0; render(); drawRoute(); fit(S.it.legs.flatMap(l => l.line)); live(); },
  start, step, stop: () => { endNav(); S.view = 'detail'; render(); }, switch: () => { S.it = S.better; S.from = HERE; drawRoute(); start(); }, replan: () => { endNav(); S.from = HERE; S.view = 'results'; plan(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset); });
$('#locate').innerHTML = I('loc'); $('#locate').onclick = () => { S.denied = false; watch(); if (S.pos) map?.easeTo({ center: [S.pos[1], S.pos[0]], zoom: 15.5 }); else toast('מאתר את המיקום שלך'); };
// Android back button: true = handled here
window.onBack = () => { if (!$('#search').hidden) { A.closeSearch(); return true; } if (S.view === 'home') return false; if (S.view === 'nav') A.stop(); else if (S.view === 'done') A.home(); else A.back(); return true; };
addEventListener('resize', size); document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (S.view === 'nav') navigator.wakeLock?.request('screen').then(l => lock = l).catch(() => {}); live(); recheck(); } });
setInterval(live, 45000); setInterval(() => recheck(), 30000); setInterval(() => {
  if (S.view === 'nav') return renderNav(); if (!['results', 'detail'].includes(S.view) || S.loading) return;
  if (S.view === 'results' && S.list.length) { // departures that have already left drop off the list
    const now = Date.now(); S.list = S.list.filter(i => !i.legs.some(C.isRide) || C.retime(i, now).leaveAt > now - 60e3); if (!S.list.some(i => i.legs.some(C.isRide))) return plan();
  } render();
}, 10000);
if (!window.Android && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render(); initMap(); watch();
