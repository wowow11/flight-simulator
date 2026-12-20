// 台日航班模擬器的即時資料轉接站（Cloudflare Workers）
// 資料：adsb.lol 公開 API（ODbL 1.0）。只處理台灣與日本之間的航班（清單由 tools/make_worker.py 產生）。
// 開網頁時回傳即時位置（共用 15 秒）；另外約每 2 分鐘記錄一次位置，供網頁畫出先前的航跡。
// 記錄由排程和網頁查詢共同觸發；有 KV 就存 KV，沒有就暫存在 Cloudflare 的快取。
const POINTS = [[25.3, 122], [28.5, 127], [31.5, 131.5], [34, 136], [35.6, 140], [42.3, 141]];
// <calls>
const CALLS = new Set('AIQ230 AIQ231 AIQ234 AIQ235 AIQ242 AIQ243 ANA851 ANA852 ANA853 ANA854 APJ23 APJ24 APJ25 APJ26 APJ27 APJ28 APJ31 APJ32 APJ620 APJ621 APJ623 APJ626 APJ627 APJ628 APJ723 APJ724 APJ859 APJ860 APJ921 APJ922 APJ925 APJ926 APJ929 APJ930 AXM1510 AXM1511 AXM170 AXM171 AXM176 AXM177 AXM178 AXM179 CAL100 CAL101 CAL102 CAL103 CAL104 CAL105 CAL106 CAL107 CAL108 CAL109 CAL110 CAL111 CAL112 CAL113 CAL116 CAL117 CAL118 CAL119 CAL120 CAL121 CAL122 CAL123 CAL126 CAL127 CAL128 CAL129 CAL130 CAL131 CAL132 CAL133 CAL138 CAL139 CAL150 CAL151 CAL152 CAL153 CAL154 CAL155 CAL156 CAL157 CAL166 CAL167 CAL170 CAL171 CAL172 CAL173 CAL176 CAL177 CAL178 CAL179 CAL194 CAL195 CAL198 CAL199 CAL2130 CAL2131 CAL220 CAL221 CAL222 CAL223 CAL278 CAL279 CAL310 CAL370 CAL371 CAL394 CAL395 CPA450 CPA451 CPA530 CPA531 CPA532 CPA564 CPA565 EVA101 EVA102 EVA103 EVA104 EVA105 EVA106 EVA107 EVA108 EVA112 EVA113 EVA115 EVA116 EVA117 EVA118 EVA119 EVA120 EVA121 EVA122 EVA129 EVA130 EVA131 EVA132 EVA133 EVA134 EVA147 EVA148 EVA157 EVA158 EVA165 EVA166 EVA175 EVA176 EVA177 EVA178 EVA181 EVA182 EVA183 EVA184 EVA185 EVA186 EVA189 EVA190 EVA191 EVA192 EVA195 EVA196 EVA197 EVA198 JAL802 JAL809 JAL96 JAL97 JAL98 JAL99 JJP11 JJP12 JJP13 JJP14 JJP17 JJP18 JJP50 JJP54 JJP55 JJP57 JJP97 JJP98 JTA301 JTA302 JTA307 JTA308 SJX1834 SJX1835 SJX300 SJX302 SJX306 SJX307 SJX312 SJX314 SJX316 SJX318 SJX320 SJX800 SJX801 SJX802 SJX803 SJX804 SJX805 SJX820 SJX821 SJX822 SJX823 SJX834 SJX835 SJX838 SJX839 SJX840 SJX841 SJX842 SJX843 SJX846 SJX847 SJX850 SJX851 SJX860 SJX861 SJX862 SJX863 SJX870 SJX871 TGW866 TGW867 TGW874 TGW875 TGW892 TGW893 TLM380 TLM381 TLM390 TLM391 TLM392 TLM393 TLM394 TLM395 TLM396 TLM397 TTW200 TTW201 TTW202 TTW203 TTW206 TTW207 TTW209 TTW210 TTW211 TTW212 TTW213 TTW214 TTW215 TTW216 TTW217 TTW228 TTW229 TTW230 TTW231 TTW232 TTW233 TTW234 TTW235 TTW236 TTW237 TTW240 TTW241 TTW246 TTW247 TTW252 TTW253 TTW254 TTW255 TTW260 TTW261 TTW262 TTW263 TTW268 TTW269 TTW270 TTW271 TTW280 TTW281 TTW284 TTW285 TTW288 TTW289 TTW294 TTW295 TTW706 TTW707 TTW714 TTW715 TTW720 TTW721 TTW724 TTW725 TTW728 TTW729 TTW742 TTW743 TTW766 TTW767 TTW772 TTW773 TTW778 TTW779 TTW792 TTW794 TTW795 TTW796 TTW797 TVJ566 TVJ567 TVJ568 TVJ569 TVJ570 TVJ571'.split(' '));
// </calls>
const want = c => CALLS.has(c.trim().replace(/^([A-Z]{3})0+/, '$1'));
// 公務機：只回傳機型與位置，不含機號、呼號，也不寫入航跡紀錄；停在地面的不列
// 軍機（資料庫標示 military 且自行廣播位置者）：呼號、機型與位置，同樣不寫入紀錄；直升機不列
const JETS = new Set('GLF4 GLF5 GLF6 GA5C GA6C GA7C GA8C G280 GLEX GL5T GL7T CL30 CL35 CL60 FA7X FA8X FA6X F900 F2TH C25A C25B C25C C25M C510 C525 C56X C560 C680 C68A C700 C750 E50P E55P E545 E550 E35L LJ45 LJ60 LJ75 H25B HDJT PC24 BE40'.split(' '));
const HEAD = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
const KEEP = 6.5 * 3600; // 航跡保留秒數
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
  const out = new Map(), biz = new Map(), mil = new Map();
  for (const x of list.flatMap(x => x || [])) {
    if (x.lat == null) continue;
    if ((x.dbFlags || 0) & 1) {
      const age = x.seen_pos ?? 0, old = mil.get(x.hex), g = x.alt_baro === 'ground';
      if (x.category !== 'A7' && age < 60 && !(old && old.age <= age)) mil.set(x.hex, { f: JETS.has(x.t) ? '' : (x.flight || '').trim(), t: x.t || '', lat: +x.lat.toFixed(3), lon: +x.lon.toFixed(3),
        alt: g ? 'ground' : x.alt_baro ?? 0, gs: Math.round(x.gs ?? 0), trk: Math.round(x.track ?? x.true_heading ?? 0), vr: x.baro_rate ?? x.geom_rate ?? 0, age });
      continue;
    }
    if (JETS.has(x.t)) {
      const age = x.seen_pos ?? 0, old = biz.get(x.hex);
      if (x.alt_baro !== 'ground' && age < 60 && !(old && old.age <= age)) biz.set(x.hex, { t: x.t, lat: +x.lat.toFixed(3), lon: +x.lon.toFixed(3),
        alt: x.alt_baro ?? 0, gs: Math.round(x.gs ?? 0), trk: Math.round(x.track ?? x.true_heading ?? 0), vr: x.baro_rate ?? x.geom_rate ?? 0, age });
      continue;
    }
    if (!want(x.flight || '')) continue;
    const age = x.seen_pos ?? 0, old = out.get(x.hex);
    if (old && old.age <= age) continue;
    out.set(x.hex, { h: x.hex, f: x.flight.trim(), r: x.r || '', t: x.t || '', lat: x.lat, lon: x.lon, alt: x.alt_baro ?? 0,
      gs: x.gs ?? 0, trk: x.track ?? x.true_heading, vr: x.baro_rate ?? x.geom_rate ?? 0, age });
  }
  const ac = [...out.values()];
  ac.mil = [...mil.values()];
  ac.biz = [...biz.values()]; // 只放進即時回應，JSON 化 ac 時不會帶到，所以不會被存下來
  return ac;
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
  // 每架飛機 { f 呼號, p: [[時間, 緯度, 經度, 高度（地面為 -1）, 地速]] }；高空每 4 分鐘留一點就夠
  for (const h in s.trail) if (!s.trail[h].p) delete s.trail[h]; // 舊版格式
  for (const x of ac) {
    let a = s.trail[x.h];
    if (!a || a.f !== x.f) a = s.trail[x.h] = { f: x.f, p: [] };
    const t = Math.round(now - x.age), g = x.alt === 'ground', alt = g ? -1 : Math.max(0, x.alt), n = a.p.length, z = a.p[n - 1], y = a.p[n - 2];
    const q = [t, +x.lat.toFixed(3), +x.lon.toFixed(3), alt, Math.round(x.gs)];
    if (z && t <= z[0] + 5) continue;
    if (z && y && alt > 20000 && y[3] > 20000 && z[0] - y[0] < 235) a.p[n - 1] = q;
    else if (z && g && z[3] < 0 && y && y[3] < 0) a.p[n - 1] = q; // 停在地面時只更新最後一點
    else a.p.push(q);
  }
  for (const h in s.trail) if (now - s.trail[h].p[s.trail[h].p.length - 1][0] > KEEP) delete s.trail[h];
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
      return json({ version: 5, flights: CALLS.size, storage: env.KV ? 'kv' : 'cache', lastRecordSecondsAgo: s.t ? Math.round(Date.now() / 1000 - s.t) : null, by: s.by || null,
        points: Object.fromEntries(Object.entries(s.trail).map(([h, a]) => [a.f || h, (a.p || a).length])) });
    }
    if (hex !== null) {
      if (!/^[0-9a-f]{6}$/.test(hex)) return json({ error: 'bad request' }, 400);
      const a = (await read(env)).trail[hex];
      return json({ timestamp: 0, trace: a && a.p ? a.p.map(p => [p[0], p[1], p[2], p[3] < 0 ? 'ground' : p[3], p[4], 0, 0, 0, { flight: a.f }]) : [] });
    }
    if (q.has('trails')) { // 一次給全部航跡；有 KV 時直接轉送，不用解析
      const body = env.KV ? await env.KV.get('trail', 'text') : JSON.stringify(await read(env));
      return new Response(body || '{"trail":{}}', { headers: { ...HEAD, 'cache-control': 'public, max-age=60' } });
    }
    const cache = caches.default, key = new Request(new URL('/live', request.url));
    const hit = await cache.match(key);
    if (hit) return hit;
    let ac = await live();
    if (!ac) { // 來源暫時沒有回應：改用最近 10 分鐘內的紀錄
      const s = await read(env), old = Date.now() / 1000 - s.t;
      if (old > 600) return json({ error: 'adsb.lol unavailable' }, 502);
      return json({ v: 5, ac: s.ac.map(x => ({ ...x, age: x.age + old })) });
    }
    const res = json({ v: 5, ac, biz: ac.biz, mil: ac.mil }, 200, { 'cache-control': 'public, max-age=15' });
    ctx.waitUntil(Promise.all([cache.put(key, res.clone()), record(env, ac, 'page').catch(e => console.log('record', e))]));
    return res;
  },

  async scheduled(event, env, ctx) {
    const ac = await live();
    if (ac) await record(env, ac, 'cron');
  }
};
