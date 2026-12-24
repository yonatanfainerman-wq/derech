// Pure logic: geometry, live delay estimation, retiming, progress. No DOM here.
const R = 6371000, rad = Math.PI / 180;
export function dist(a, b) {
  const x = (b[1] - a[1]) * rad * Math.cos((a[0] + b[0]) / 2 * rad), y = (b[0] - a[0]) * rad;
  return Math.hypot(x, y) * R;
}
export function decode(str, precision = 6) {
  const f = 10 ** precision, out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, m = 1, b; do { b = str.charCodeAt(i++) - 63; r += (b & 31) * m; m *= 32; } while (b >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < str.length) { lat += next(); lon += next(); out.push([lat / f, lon / f]); }
  return out;
}
export function cumulative(line) { const c = [0]; for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i])); return c; }
// Nearest point on a line: how far along (m), how far off it (m). `min` skips the part already passed.
export function project(p, line, cum, min = 0) {
  let best = { along: 0, off: Infinity };
  if (line.length === 1) return { along: 0, off: dist(p, line[0]) };
  const k = Math.cos(p[0] * rad);
  for (let i = 1; i < line.length; i++) {
    if (cum[i] < min) continue;
    const a = line[i - 1], b = line[i];
    const dx = (b[1] - a[1]) * k, dy = b[0] - a[0], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[1] - a[1]) * k * dx + (p[0] - a[0]) * dy) / l)) : 0;
    const off = dist(p, [a[0] + dy * t, a[1] + (b[1] - a[1]) * t]);
    if (off < best.off - 0.01) best = { along: cum[i - 1] + (cum[i] - cum[i - 1]) * t, off };
  }
  return best;
}
export const T = s => s ? Date.parse(s) : NaN;
export const isRide = l => !['WALK', 'BIKE', 'CAR', 'FOOT'].includes(l.mode);
// The router sometimes flags a walk as cancelled. Only a ride can be.
export const isCancelled = l => !!l.cancelled && isRide(l);
const RAIL = ['RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'SUBURBAN'];
export const kind = l => !isRide(l) ? 'walk' : RAIL.includes(l.mode) ? 'rail' : ['TRAM', 'SUBWAY', 'METRO'].includes(l.mode) ? 'tram' : 'bus';

export function prepLeg(l) {
  const g = l.legGeometry;
  let line = g?.points ? decode(g.points, g.precision ?? 6) : [];
  if (line.length < 2) line = [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
  const cum = cumulative(line);
  const meters = l.distance || cum[cum.length - 1];
  return { ...l, line, cum, meters, delay: 0, live: null };
}
// The feed gives most changes a flat 2 minutes, even across 500 metres. Time them by their real length instead,
// with 2 minutes for a change inside one station, so that a change nobody could walk is recognised as missed.
const PACE = 1.2; // metres per second
export function prep(it) {
  const legs = it.legs.map(prepLeg), rides = legs.map(isRide), first = rides.indexOf(true), last = rides.lastIndexOf(true);
  return { ...it, legs: legs.map((l, i) => rides[i] || i < first || i > last ? l : { ...l, duration: l.meters < 30 ? 120 : Math.max(60, Math.round(l.meters / PACE)) }) };
}

// Place every stop of a full trip along its line. Stops are ordered, so each search starts at the previous one.
export function prepTrip(trip) {
  const legs = trip.legs.filter(isRide).map(prepLeg);
  const line = legs.flatMap(l => l.line), cum = cumulative(line);
  const stops = [];
  legs.forEach((l, i) => { if (i === 0) stops.push(l.from); stops.push(...(l.intermediateStops || []), l.to); });
  let min = 0;
  const out = stops.map(s => {
    // Search a window ahead first, so loops and return streets do not grab a later pass.
    const p = [s.lat, s.lon]; let hit = null;
    for (const w of [3000, 15000, Infinity]) {
      const end = cum.findIndex(c => c > min + w), n = end < 0 ? line.length : end + 1;
      hit = project(p, line.slice(0, n), cum, min); if (hit.off < 120) break;
    }
    if (hit.off < 500) min = Math.max(min, hit.along);
    return { name: s.name, id: s.stopId, lat: s.lat, lon: s.lon, along: min, t: T(s.scheduledDeparture || s.scheduledArrival) };
  });
  return { line, cum, stops: out, leg: legs[0] };
}
// Compare where the vehicle is with where the timetable says it should be.
// The public feed runs about 15 minutes behind, so positions are aged, never treated as current.
export const FRESH = 5 * 60e3;
export const MAX_AGE = 25 * 60e3;
export function vehicleDelay(trip, v) {
  const at = T(v.recorded_at_time);
  const start = trip.stops[0].t, p = [v.lat, v.lon];
  let hit = project(p, trip.line, trip.cum);
  if (hit.off > 400) return null;
  const s = trip.stops;
  // Parked at the first stop before departure time says nothing about the departure.
  if (hit.along <= s[0].along + 150) return at < start ? null : { delay: at - start, along: hit.along, at };
  let i = s.findIndex(x => x.along >= hit.along); if (i < 0) i = s.length - 1; if (i === 0) i = 1;
  const a = s[i - 1], b = s[i], f = b.along > a.along ? Math.min(1, (hit.along - a.along) / (b.along - a.along)) : 1;
  const sched = a.t + (b.t - a.t) * f, delay = at - sched;
  if (Math.abs(delay) > 3 * 3600e3) return null;
  return { delay, along: hit.along, at };
}
export function pickVehicle(rows, startMs, now = Date.now()) {
  return rows.filter(r => Math.abs(T(r.siri_ride__scheduled_start_time) - startMs) < 90e3 && now - T(r.recorded_at_time) < MAX_AGE && T(r.recorded_at_time) < now + 120e3 && r.lat && r.lon)
    .sort((a, b) => T(b.recorded_at_time) - T(a.recorded_at_time))[0] || null;
}
// Where the vehicle should be by now, if it kept the delay it had when last seen.
export function estimate(trip, d, now = Date.now()) {
  const s = trip.stops, t = now - d.delay; let i = s.findIndex(x => x.t >= t);
  if (i < 0) i = s.length - 1; if (i === 0) i = 1;
  const a = s[i - 1], b = s[i], f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
  const along = Math.max(d.along, a.along + (b.along - a.along) * f);
  let k = trip.cum.findIndex(c => c >= along); if (k < 1) k = k < 0 ? trip.cum.length - 1 : 1;
  const p = trip.line[k - 1], q = trip.line[k], g = trip.cum[k] > trip.cum[k - 1] ? (along - trip.cum[k - 1]) / (trip.cum[k] - trip.cum[k - 1]) : 0;
  return { along, pos: [p[0] + (q[0] - p[0]) * g, p[1] + (q[1] - p[1]) * g] };
}
// A sighting older than FRESH says nothing exact any more, so the timetable counts again.
export const isFresh = (l, now = Date.now()) => !!l.live && now - l.live.at <= FRESH;
const late = (l, now) => l.live && !isFresh(l, now) ? 0 : l.delay || 0;
export const dep = (l, now) => l.realTime ? T(l.startTime) : T(l.scheduledStartTime || l.startTime) + late(l, now);
export const arr = (l, now) => l.realTime ? T(l.endTime) : T(l.scheduledEndTime || l.endTime) + late(l, now);

// Clock for the whole journey, from leg `idx` on. walkLeft = metres left in the current walk.
export function retime(it, now, idx = 0, walkLeft = null, onboard = false) {
  const legs = it.legs, times = []; let t = null, missed = -1, miss = null;
  const firstRide = legs.findIndex((l, i) => i >= idx && isRide(l));
  if (firstRide < 0 && idx === 0 && walkLeft == null) t = Math.max(now, T(it.startTime));
  if (idx > 0 || walkLeft != null) t = now;
  if (t == null) { // not started: leave so as to reach the first ride on time
    const w = legs.slice(0, firstRide).reduce((s, l) => s + l.duration * 1000, 0);
    t = dep(legs[firstRide], now) - w;
  }
  const leaveAt = t;
  for (let i = idx; i < legs.length; i++) {
    const l = legs[i];
    if (isRide(l)) {
      const d = dep(l, now), a = arr(l, now);
      const riding = i === idx && onboard;
      if (isCancelled(l) || (!riding && t > d + 60e3)) { if (missed < 0) { missed = i; miss = { at: t, dep: d }; } }
      times[i] = { start: riding ? Math.min(d, now) : Math.max(t, d), end: Math.max(a, now) }; t = times[i].end;
    } else {
      const left = i === idx && walkLeft != null ? l.duration * Math.min(1, walkLeft / Math.max(1, l.meters)) : l.duration;
      times[i] = { start: t, end: t + left * 1000 }; t = times[i].end;
    }
  }
  return { times, eta: t, missed, miss, leaveAt };
}
// The shortest spare time (ms) at any change, after the walk. Infinity when there is nothing to change.
export function spare(it, now) {
  let end = null, walk = 0, min = Infinity;
  for (const l of it.legs) { if (!isRide(l)) { walk += l.duration * 1000; continue; } if (end != null) min = Math.min(min, dep(l, now) - end - walk); end = arr(l, now); walk = 0; }
  return min;
}
export function progress(leg, pos) {
  if (!pos) return null;
  const h = project(pos, leg.line, leg.cum), len = leg.cum[leg.cum.length - 1] || 1;
  return { ...h, left: Math.max(0, (len - h.along) / len * leg.meters), toEnd: dist(pos, leg.line[leg.line.length - 1]) };
}
export function stopsLeft(leg, pos) {
  const all = [...(leg.intermediateStops || []), leg.to]; if (!pos) return all.length;
  const me = project(pos, leg.line, leg.cum).along;
  return Math.max(1, all.filter(s => project([s.lat, s.lon], leg.line, leg.cum).along > me + 30).length);
}
export const walkMeters = it => it.legs.filter(l => !isRide(l)).reduce((s, l) => s + l.meters, 0);
export const totalMeters = it => it.legs.reduce((s, l) => s + l.meters, 0);
// Glue the latest way of reaching a station in time to a journey that starts there.
export function join(ways, onward, station) {
  const k = onward.legs.findIndex(isRide), start = dep(onward.legs[k]);
  const way = ways.filter(w => T(w.endTime) <= start - 120e3 && retime(w, 0).missed < 0).sort((x, y) => T(y.startTime) - T(x.startTime))[0]; if (!way) return null;
  const legs = way.legs.map((l, i) => i === way.legs.length - 1 ? { ...l, to: { ...l.to, name: station } } : l);
  return { ...onward, startTime: way.startTime, legs: [...legs, ...onward.legs.slice(k)] };
}
// Join several searches and drop repeats. best: journeys no other one beats on every count. rest: everything else.
// A short stable name for a journey, for links.
export const shortKey = it => { let h = 2166136261; for (const c of keyOf(it)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h.toString(36); };
export const keyOf = it => it.legs.filter(isRide).map(l => l.tripId + '@' + l.from.name).join('|') || 'walk';
export function merge(list, now, arriveBy = false) {
  const seen = new Set(), x = [];
  for (const it of list) {
    const k = keyOf(it); if (seen.has(k)) continue; seen.add(k);
    const r = retime(it, now); if (r.missed >= 0) continue; x.push({ it, eta: r.eta, leave: r.leaveAt, n: it.legs.filter(isRide).length, walk: walkMeters(it) });
  }
  x.sort(arriveBy ? (a, b) => b.leave - a.leave || a.n - b.n : (a, b) => a.eta - b.eta || a.n - b.n || b.leave - a.leave);
  const beaten = (a, i) => x.some((b, j) => j !== i && b.eta <= a.eta && b.leave >= a.leave && b.n <= a.n && b.walk <= a.walk + 100 &&
    (b.eta < a.eta || b.leave > a.leave || b.n < a.n || j < i));
  // Far slower than the best is noise at first sight, so it waits under "more".
  const quick = Math.min(...x.map(a => a.eta - a.leave)), first = x.length ? Math.min(...x.map(a => a.eta)) : 0, start = Math.min(now, ...x.map(a => a.leave));
  const ok = (a, i) => !beaten(a, i) && (arriveBy ? a.eta - a.leave <= quick * 1.6 + 9e5 : a.eta <= Math.max(now, start) + (first - Math.max(now, start)) * 1.5 + 9e5);
  const best = x.filter(ok); return { best: best.map(a => a.it), rest: x.filter(a => !best.includes(a)).map(a => a.it) };
}
export const fmtDist = m => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} מ׳` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} ק״מ`;
export function fmtMin(ms) {
  const m = Math.max(0, Math.round(ms / 60e3)); if (m < 1) return 'עכשיו'; if (m < 60) return `${m} דק׳`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳`;
}
export const clock = t => new Date(t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
export const routeRef = id => (/(\d+)$/.exec(id || '') || [])[1];

// ---------- search ranking
const SAME = { 'ת': 'תחנה', 'תחנת': 'תחנה', 'שד': 'שדרות', 'סנט': 'סמטת' };
// Spelling that does not change the place: quotes, dashes, a leading "ה", and the word "street" itself.
const words = s => String(s || '').toLowerCase().replace(/["'׳״’]/g, '').replace(/יי/g, 'י').replace(/וו/g, 'ו').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w && w !== 'רחוב' && w !== 'רח').map(w => w.length > 3 && w[0] === 'ה' ? w.slice(1) : w).map(w => SAME[w] || w);
// Towns that were joined together: sources and people often use only one half of the name.
const TOWNS = { 'קדימה־צורן': ['קדימה', 'צורן'], 'תל אביב־יפו': ['תל אביב', 'יפו'], 'מודיעין־מכבים־רעות': ['מודיעין', 'מכבים', 'רעות', 'מכבים רעות'], 'בנימינה־גבעת עדה': ['בנימינה', 'גבעת עדה'], 'יהוד־מונוסון': ['יהוד', 'נווה מונוסון', 'מונוסון'], 'פרדס חנה־כרכור': ['פרדס חנה', 'כרכור'], 'מעלות־תרשיחא': ['מעלות', 'תרשיחא'], 'כוכב יאיר־צור יגאל': ['כוכב יאיר', 'צור יגאל'], 'בית אריה־עופרים': ['בית אריה', 'עופרים'] };
const same = s => words(s).join(' '), FULL = new Map(Object.entries(TOWNS).flatMap(([full, parts]) => [full, ...parts].map(x => [same(x), full])));
export const fullTown = s => FULL.get(same(s)) || String(s || '').replace(/\s*[-–־]\s*/g, '־');
const town = s => words(fullTown(s));
// Is some result a full match for everything that was typed?
// "town street number": the same address the usual way round, one guess for each place the town's name may end.
export const flipHouse = q => { const h = splitHouse(q), w = h && !h.city.trim() ? h.road.replace(/,/g, ' ').split(/\s+/) : []; return w.slice(1).map((_, i) => `${w.slice(i + 1).join(' ')} ${h.n}, ${w.slice(0, i + 1).join(' ')}`).reverse(); };
// With the address itself found, other towns' streets are only noise.
export function sameTown(list, q) {
  const h = splitHouse(q), want = town(h?.city); if (!want.length || !covers(list, q)) return list;
  return list.filter(p => { const c = town(p.city); return !c.length || want.every(w => c.includes(w)) || c.every(w => want.includes(w)); });
}
export const covers = (list, q) => { const w = words(q); return list.some(p => { const all = words(`${p.name} ${p.city}`); return w.every(x => all.includes(x)); }); };
// Stops are written "ת. מרכזית" and railway stations without the word "train", so such searches are run a second way too.
export const altQuery = q => { const a = q.replace(/ה?תחנה\s+ה?מרכזית/, 'ת. מרכזית').replace(/^(תחנת\s+)?ה?רכבת\s+(?=\S)/, ''); return a !== q ? a : null; };
// "הרצל 12 חיפה" -> the number and the same search without it. Many house numbers are missing from the map.
export const splitHouse = q => { const m = q.match(/^(\D*\p{L}\D*?)\s+(\d{1,4})[א-ת]?(?=\s|,|$)(.*)$/u); return m && { n: +m[2], street: (m[1] + m[3]).trim(), road: m[1], city: m[3], at: k => `${m[1]} ${k}${m[3]}` }; };
// When the number itself is unknown: the closest known house on the street, or else the street alone. The text says which.
export function placeHouse(list, q) {
  const h = splitHouse(q); if (!h) return list; const count = (a, b) => a.filter(w => b.includes(w)).length;
  // "street number city": the words before the number name the street, the ones after it the city.
  const fits = p => { if (!p.street) return 0; const road = words(p.road), city = town(p.city), on = count(words(h.road), road); return on && (town(h.city).length ? on + (count(town(h.city), city) === town(h.city).length || count(city, town(h.city)) === city.length ? 10 : 0) : on + count(words(h.road), city)); };
  const top = Math.max(0, ...list.map(p => fits(p) || 0)), good = list.filter(p => top && fits(p) === top);
  if (good.some(p => parseInt(p.house) === h.n) || town(h.city).length && top < 10) return list; // known exactly, or not in that town at all
  const by = new Map(); for (const p of good) { const k = p.road + '|' + p.city, d = p.house ? Math.abs(parseInt(p.house) - h.n) : 12.5, o = by.get(k); if (!o || d < o.d) by.set(k, { p, d }); }
  const near = [...by.values()].map(({ p, d }) => ({ ...p, name: `${p.road} ${h.n}${p.city ? ', ' + p.city : ''}`, approx: true, sub: 'כתובת · ' + (p.house ? (d > 12 ? `המספר הקרוב ביותר שנמצא: ${p.house}` : `מיקום משוער, ליד מספר ${p.house}`) : 'מיקום משוער: הרחוב בלי מספר הבית') }));
  return [...near, ...list.filter(p => !good.includes(p))];
}
const BIG = /bus_station|hospital|university|college|mall|airport|aerodrome|stadium|^place|shop_other|railway/, SMALL = /convenience|artwork|memorial|shelter|post_office|florist|parking|library|helipad|jewish/;
export function rankPlaces(list, q, pos) {
  const want = words(q), num = w => /^\d+$/.test(w), weight = want.reduce((s, w) => s + (num(w) ? .5 : 1), 0) || 1, house = splitHouse(q), before = words(house?.road), after = town(house?.city), taxi = /מוניות/;
  const score = (p, i) => {
    const rail = p.modes?.includes('REGIONAL_RAIL'), name = words(p.name), all = [...name, ...town(p.city), ...(rail ? ['תחנה', 'רכבת'] : [])];
    const split = house && p.street && after.length;
    const hit = want.map(w => split && !num(w) ? +(before.includes(w) && words(p.road).includes(w) || after.includes(w) && town(p.city).includes(w)) : all.includes(w) ? 1 : num(w) ? 0 : all.some(x => x.startsWith(w)) ? .8 : all.some(x => w.length > 2 && x.includes(w)) ? .5 : 0), cover = hit.reduce((a, b, k) => a + b * (num(want[k]) ? .5 : 1), 0) / weight;
    const extra = name.filter(x => !want.some(w => x.startsWith(w))).length;
    let s = cover * 2 - extra * .03 - i * .005 + (cover === 1 && !extra && !p.street ? .3 : 0);
    if (house && p.street) s += .3;
    // The house itself always comes before its street.
    if (house && p.street && parseInt(p.house) === house.n && words(p.road).some(w => before.includes(w)) && (!after.length || after.every(w => town(p.city).includes(w)))) s += 1;
    // Someone who names a town does not want the same street elsewhere.
    if (house && after.length && town(p.city).length && !after.every(w => town(p.city).includes(w)) && !town(p.city).every(w => after.includes(w))) s -= 1.5;
    if (p.stop) s += rail ? .35 : p.modes?.length ? .1 + Math.min(.15, (p.importance || 0) * 300) : -.25;
    if (/הורדה/.test(p.name)) s -= .15;
    if (taxi.test(p.name) && !taxi.test(q)) s -= .6;
    if (BIG.test(p.category || '')) s += .2; else if (SMALL.test(p.category || '')) s -= .15;
    return pos ? s - Math.min(.2, dist(pos, [p.lat, p.lon]) / 1e6) : s;
  };
  return list.map((p, i) => [score(p, i), p]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
}
