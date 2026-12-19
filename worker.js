// 台日航班模擬器的即時資料轉接站（Cloudflare Workers）
// 資料：adsb.lol 公開 API（ODbL 1.0）。只處理這 20 個航班。
// 開網頁時回傳即時位置（共用 15 秒）；另外約每 2 分鐘記錄一次位置，供網頁畫出先前的航跡。
// 記錄由排程和網頁查詢共同觸發；有 KV 就存 KV，沒有就暫存在 Cloudflare 的快取。
const POINTS = [[25.3, 122], [28.5, 127], [31.5, 131.5], [34, 136], [35.6, 140]];
const WANT = /^(ANA0*85[1-4]|JAL0*9[6-9]|CAL0*22[0-3]|EVA0*(189|19[0-2])|APJ0*(859|860)|TTW0*21[67])\s*$/;
const HEAD = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
const KEEP = 7 * 3600; // 航跡保留秒數
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { ...HEAD, ...h } });

async function near([lat, lon]) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/250`, {
        headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(8000) });
      if (r.ok) return (await r.json()).ac || [];
    } catch {}
    if (!i) await new Promise(ok => setTimeout(ok, 700));
  }
  return null;
}

// 全部查詢都失敗時回傳 null
async function live() {
  const list = [];
  for (const p of POINTS) list.push(await near(p));
  if (list.every(x => x === null)) return null;
  const out = new Map();
  for (const x of list.flatMap(x => x || [])) {
    if (!WANT.test(x.flight || '') || x.lat == null) continue;
    const age = x.seen_pos ?? 0, old = out.get(x.hex);
    if (old && old.age <= age) continue;
    out.set(x.hex, { h: x.hex, f: x.flight.trim(), r: x.r || '', t: x.t || '', lat: x.lat, lon: x.lon, alt: x.alt_baro ?? 0,
      gs: x.gs ?? 0, trk: x.track ?? x.true_heading, vr: x.baro_rate ?? x.geom_rate ?? 0, age });
  }
  return [...out.values()];
}

const EMPTY = () => ({ t: 0, ac: [], trail: {} });
const CKEY = new Request('https://flight-live.store/trail');
async function read(env) {
  try {
    if (env.KV) return (await env.KV.get('trail', 'json')) || EMPTY();
    const r = await caches.default.match(CKEY);
    return r ? await r.json() : EMPTY();
  } catch { return EMPTY(); }
}
async function record(env, ac, by) {
  const s = await read(env), now = Date.now() / 1000;
  if (now - s.t < 100) return; // 約 2 分鐘一次，一天最多 800 多次，在免費額度內
  const had = Object.keys(s.trail).length;
  for (const x of ac) {
    const a = s.trail[x.h] ||= [], t = Math.round(now - x.age), z = a[a.length - 1];
    if (!z || t > z[0] + 5) a.push([t, +x.lat.toFixed(4), +x.lon.toFixed(4), x.alt, Math.round(x.gs), 0, 0, 0, { flight: x.f }]);
  }
  for (const h in s.trail) {
    s.trail[h] = s.trail[h].filter(p => now - p[0] < KEEP);
    if (!s.trail[h].length) delete s.trail[h];
  }
  if (!ac.length && !had) return; // 沒有航班時不寫入
  const body = JSON.stringify({ t: now, by, ac, trail: s.trail });
  if (env.KV) await env.KV.put('trail', body);
  else await caches.default.put(CKEY, new Response(body, { headers: { 'cache-control': 'public, max-age=25200' } }));
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
    const q = new URL(request.url).searchParams, hex = q.get('trace');
    if (q.has('status')) { // 診斷用
      const s = await read(env);
      return json({ version: 3, storage: env.KV ? 'kv' : 'cache', lastRecordSecondsAgo: s.t ? Math.round(Date.now() / 1000 - s.t) : null, by: s.by || null,
        points: Object.fromEntries(Object.entries(s.trail).map(([h, a]) => [h, a.length])) });
    }
    if (hex !== null) {
      if (!/^[0-9a-f]{6}$/.test(hex)) return json({ error: 'bad request' }, 400);
      return json({ timestamp: 0, trace: (await read(env)).trail[hex] || [] });
    }
    const cache = caches.default, key = new Request(new URL('/live', request.url));
    const hit = await cache.match(key);
    if (hit) return hit;
    let ac = await live();
    if (!ac) { // 來源暫時沒有回應：改用最近 10 分鐘內的紀錄
      const s = await read(env), old = Date.now() / 1000 - s.t;
      if (old > 600) return json({ error: 'adsb.lol unavailable' }, 502);
      return json({ ac: s.ac.map(x => ({ ...x, age: x.age + old })) });
    }
    const res = json({ ac }, 200, { 'cache-control': 'public, max-age=15' });
    ctx.waitUntil(Promise.all([cache.put(key, res.clone()), record(env, ac, 'page').catch(e => console.log('record', e))]));
    return res;
  },

  async scheduled(event, env, ctx) {
    const ac = await live();
    if (ac) await record(env, ac, 'cron');
  }
};
