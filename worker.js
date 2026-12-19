// 台日航班模擬器的即時資料轉接站（Cloudflare Workers）
// 資料：adsb.lol（ODbL 1.0）。只回傳這 20 個航班，結果共用 15 秒，避免過度查詢。
const POINTS = [[25.3, 122], [28.5, 127], [31.5, 131.5], [34, 136], [35.6, 140]];
const WANT = /^(ANA0*85[1-4]|JAL0*9[6-9]|CAL0*22[0-3]|EVA0*(189|19[0-2])|APJ0*(859|860)|TTW0*21[67])\s*$/;
const HEAD = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return new Response('GET only', { status: 405, headers: HEAD });
    // 單一飛機先前的航跡：原樣轉送
    const u = new URL(request.url), hex = u.searchParams.get('trace'), kind = u.searchParams.get('k');
    if (hex !== null) {
      if (!/^[0-9a-f]{6}$/.test(hex) || !/^(full|recent)$/.test(kind || '')) return new Response('{"error":"bad request"}', { status: 400, headers: HEAD });
      const r = await fetch(`https://adsb.lol/data/traces/${hex.slice(-2)}/trace_${kind}_${hex}.json`, {
        headers: { 'user-agent': 'flight-simulator (personal, non-commercial)', referer: 'https://adsb.lol/' }, cf: { cacheTtl: 30 } });
      return new Response(r.ok ? r.body : '{"error":"unavailable"}', { status: r.ok ? 200 : 502, headers: HEAD });
    }
    const cache = caches.default, key = new Request(new URL('/live', request.url));
    const hit = await cache.match(key);
    if (hit) return hit;
    const list = await Promise.all(POINTS.map(async ([lat, lon]) => {
      try {
        const r = await fetch(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/250`, {
          headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(12000) });
        return r.ok ? (await r.json()).ac || [] : null;
      } catch { return null; }
    }));
    if (list.every(x => x === null)) return new Response('{"error":"adsb.lol unavailable"}', { status: 502, headers: HEAD });
    const out = new Map();
    for (const x of list.flatMap(x => x || [])) {
      if (!WANT.test(x.flight || '') || x.lat == null) continue;
      const age = x.seen_pos ?? 0, old = out.get(x.hex);
      if (old && old.age <= age) continue;
      out.set(x.hex, { h: x.hex, f: x.flight.trim(), r: x.r || '', t: x.t || '', lat: x.lat, lon: x.lon, alt: x.alt_baro ?? 0,
        gs: x.gs ?? 0, trk: x.track ?? x.true_heading, vr: x.baro_rate ?? x.geom_rate ?? 0, age });
    }
    const res = new Response(JSON.stringify({ ac: [...out.values()] }), { headers: { ...HEAD, 'cache-control': 'public, max-age=15' } });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  }
};
