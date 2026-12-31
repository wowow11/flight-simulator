// 台日航班模擬器的即時資料轉接站（Cloudflare Workers）
// 資料：adsb.lol 公開 API（ODbL 1.0）。台日航班（清單由 tools/make_worker.py 產生）會記錄航跡；其他飛機只轉送目前位置，不記錄。
// 開網頁時回傳即時位置（共用約 15 秒）；另外約每 2 分鐘記錄一次位置，供網頁畫出先前的航跡。
// 記錄由排程和網頁查詢共同觸發；有 KV 就存 KV，沒有就暫存在 Cloudflare 的快取。
const POINTS = [[25.3, 122], [28.5, 127], [31.5, 131.5], [34, 136], [35.6, 140], [42.3, 141]];
// <calls>
const CALLS = new Set('AIQ230 AIQ231 AIQ234 AIQ235 AIQ242 AIQ243 ANA851 ANA852 ANA853 ANA854 APJ23 APJ24 APJ25 APJ26 APJ27 APJ28 APJ31 APJ32 APJ620 APJ621 APJ623 APJ626 APJ627 APJ628 APJ723 APJ724 APJ859 APJ860 APJ921 APJ922 APJ925 APJ926 APJ929 APJ930 AXM1510 AXM1511 AXM170 AXM171 AXM176 AXM177 AXM178 AXM179 CAL100 CAL101 CAL102 CAL103 CAL104 CAL105 CAL106 CAL107 CAL108 CAL109 CAL110 CAL111 CAL112 CAL113 CAL116 CAL117 CAL118 CAL119 CAL120 CAL121 CAL122 CAL123 CAL126 CAL127 CAL128 CAL129 CAL130 CAL131 CAL132 CAL133 CAL138 CAL139 CAL150 CAL151 CAL152 CAL153 CAL154 CAL155 CAL156 CAL157 CAL166 CAL167 CAL170 CAL171 CAL172 CAL173 CAL176 CAL177 CAL178 CAL179 CAL194 CAL195 CAL198 CAL199 CAL2130 CAL2131 CAL220 CAL221 CAL222 CAL223 CAL278 CAL279 CAL310 CAL370 CAL371 CAL394 CAL395 CPA450 CPA451 CPA530 CPA531 CPA532 CPA564 CPA565 EVA101 EVA102 EVA103 EVA104 EVA105 EVA106 EVA107 EVA108 EVA112 EVA113 EVA115 EVA116 EVA117 EVA118 EVA119 EVA120 EVA121 EVA122 EVA129 EVA130 EVA131 EVA132 EVA133 EVA134 EVA147 EVA148 EVA157 EVA158 EVA165 EVA166 EVA175 EVA176 EVA177 EVA178 EVA181 EVA182 EVA183 EVA184 EVA185 EVA186 EVA189 EVA190 EVA191 EVA192 EVA195 EVA196 EVA197 EVA198 JAL802 JAL809 JAL96 JAL97 JAL98 JAL99 JJP11 JJP12 JJP13 JJP14 JJP17 JJP18 JJP50 JJP54 JJP55 JJP57 JJP97 JJP98 JTA301 JTA302 JTA307 JTA308 SJX1834 SJX1835 SJX300 SJX302 SJX306 SJX307 SJX312 SJX314 SJX316 SJX318 SJX320 SJX800 SJX801 SJX802 SJX803 SJX804 SJX805 SJX820 SJX821 SJX822 SJX823 SJX834 SJX835 SJX838 SJX839 SJX840 SJX841 SJX842 SJX843 SJX846 SJX847 SJX850 SJX851 SJX860 SJX861 SJX862 SJX863 SJX870 SJX871 TGW866 TGW867 TGW874 TGW875 TGW892 TGW893 TLM380 TLM381 TLM390 TLM391 TLM392 TLM393 TLM394 TLM395 TLM396 TLM397 TTW200 TTW201 TTW202 TTW203 TTW206 TTW207 TTW209 TTW210 TTW211 TTW212 TTW213 TTW214 TTW215 TTW216 TTW217 TTW228 TTW229 TTW230 TTW231 TTW232 TTW233 TTW234 TTW235 TTW236 TTW237 TTW240 TTW241 TTW246 TTW247 TTW252 TTW253 TTW254 TTW255 TTW260 TTW261 TTW262 TTW263 TTW268 TTW269 TTW270 TTW271 TTW280 TTW281 TTW284 TTW285 TTW288 TTW289 TTW294 TTW295 TTW706 TTW707 TTW714 TTW715 TTW720 TTW721 TTW724 TTW725 TTW728 TTW729 TTW742 TTW743 TTW766 TTW767 TTW772 TTW773 TTW778 TTW779 TTW792 TTW794 TTW795 TTW796 TTW797 TVJ566 TVJ567 TVJ568 TVJ569 TVJ570 TVJ571'.split(' '));
// </calls>
// 地球儀用的台日韓美加互飛航班，經過查詢範圍時才有即時位置；不寫入航跡紀錄
// <far>
const FARC = new Set('AAL167 AAL168 AAL169 AAL170 AAL175 AAL176 AAL26 AAL27 AAL280 AAL281 AAL60 AAR151 AAR152 AAR157 AAR158 ABL223 ABL224 ABL265 ABL266 ABL327 ABL328 ABL331 ABL332 ABL373 ABL374 ABL445 ABL446 ABL453 ABL454 ABL501 ABL502 ABL505 ABL506 ABL509 ABL510 ABL515 ABL516 ABL523 ABL524 ABL571 ABL572 ABL575 ABL576 ABL585 ABL586 ABL593 ABL594 ABL607 ABL608 ABL609 ABL610 ABL617 ABL618 ABL718 ABL9627 ABL9628 ABL9631 ABL9632 ABL9713 ABL9714 ACA10 ACA2 ACA24 ACA4 ACA6 ACA61 ACA62 ACA64 ANA101 ANA102 ANA105 ANA106 ANA107 ANA108 ANA109 ANA11 ANA110 ANA111 ANA112 ANA113 ANA114 ANA116 ANA117 ANA118 ANA12 ANA125 ANA126 ANA159 ANA160 ANA181 ANA182 ANA183 ANA184 ANA185 ANA186 ANA5 ANA6 ANA7 ANA8 ANA862 ANA864 ANA865 ANA867 ANA868 APJ641 APJ642 APJ701 APJ705 APJ706 APJ709 APJ710 APJ711 APJ712 APJ714 APJ735 APJ736 APJ737 APJ738 APJ739 APJ740 APJ743 APJ744 APJ763 APJ764 APJ767 APJ768 APJ808 APJ809 APZ101 APZ102 APZ103 APZ104 APZ111 APZ112 APZ135 APZ136 APZ151 APZ152 APZ732 APZ735 APZ736 APZ751 APZ752 ASA119 ASA120 ASA124 ASA831 ASA832 ASA849 ASA850 ASA863 ASA864 ASV247 ASV248 ASV259 ASV260 ASV267 ASV268 ASV275 ASV276 ASV297 ASV298 ASV301 ASV302 ASV379 ASV380 ASV381 ASV382 ASV433 ASV434 ASV457 ASV458 ASV471 ASV905 ASV906 ASV913 ASV914 CAL11 CAL12 CAL160 CAL161 CAL162 CAL163 CAL164 CAL165 CAL184 CAL185 CAL186 CAL187 CAL188 CAL189 CAL191 CAL21 CAL2163 CAL2164 CAL22 CAL23 CAL24 CAL260 CAL261 CAL3 CAL31 CAL32 CAL35 CAL36 CAL4 CAL7 CAL8 DAL158 DAL159 DAL166 DAL167 DAL188 DAL189 DAL196 DAL198 DAL199 DAL26 DAL27 DAL274 DAL294 DAL295 DAL68 DAL69 DAL7 DAL8 EOK305 EOK306 EOK311 EOK317 EOK318 EOK321 EOK322 EOK323 EOK324 EOK332 EOK341 EOK342 EOK351 EOK352 EOK355 EOK356 EOK373 EOK383 EOK384 EOK386 EOK391 EOK392 EOK393 EOK394 EOK511 EOK512 EOK513 EOK514 ESR601 ESR602 ESR603 ESR604 ESR606 ESR607 ESR608 ESR611 ESR612 ESR613 ESR614 ESR615 ESR616 ESR621 ESR622 ESR623 ESR624 ESR625 ESR626 ESR631 ESR632 ESR645 ESR646 ESR647 ESR648 ESR649 ESR650 ESR651 ESR652 ESR671 ESR672 ESR781 ESR782 ESR881 ESR882 ESR887 ESR888 ESR914 ESR915 ESR916 ESR941 ESR942 ESR943 ESR944 ESR951 ESR952 ESR963 ESR964 ESR967 ESR968 ESR983 ESR984 ESR987 ESR988 EVA10 EVA11 EVA12 EVA145 EVA146 EVA15 EVA155 EVA156 EVA159 EVA16 EVA160 EVA163 EVA164 EVA169 EVA17 EVA170 EVA171 EVA172 EVA18 EVA23 EVA24 EVA25 EVA26 EVA27 EVA28 EVA3 EVA31 EVA35 EVA4 EVA49 EVA5 EVA50 EVA51 EVA52 EVA55 EVA56 EVA6 EVA7 EVA8 EVA9 JAL1 JAL10 JAL11 JAL12 JAL15 JAL16 JAL17 JAL18 JAL2 JAL3 JAL4 JAL5 JAL55 JAL56 JAL58 JAL6 JAL60 JAL61 JAL62 JAL67 JAL68 JAL69 JAL71 JAL72 JAL73 JAL74 JAL785 JAL786 JAL790 JAL797 JAL798 JAL799 JAL9 JAL90 JAL91 JAL92 JAL93 JAL94 JAL941 JAL942 JAL95 JJA1101 JJA1102 JJA1103 JJA1104 JJA1107 JJA1108 JJA1109 JJA1110 JJA1125 JJA1126 JJA1129 JJA1130 JJA1151 JJA1152 JJA1155 JJA1156 JJA1163 JJA1164 JJA1181 JJA1182 JJA1183 JJA1184 JJA1187 JJA1188 JJA1201 JJA1202 JJA1203 JJA1204 JJA1301 JJA1302 JJA1303 JJA1304 JJA1305 JJA1306 JJA1315 JJA1316 JJA1326 JJA1327 JJA1328 JJA1352 JJA1353 JJA1354 JJA1355 JJA1356 JJA1391 JJA1392 JJA1393 JJA1394 JJA1395 JJA1396 JJA1401 JJA1402 JJA1403 JJA1404 JJA1405 JJA1406 JJA1407 JJA1408 JJA1451 JJA1452 JJA1453 JJA1454 JJA1471 JJA1472 JJA1477 JJA1478 JJA1501 JJA1502 JJA1503 JJA1504 JJA1513 JJA1514 JJA1551 JJA1552 JJA1601 JJA1602 JJA1603 JJA1604 JJA1615 JJA1616 JJA1617 JJA1618 JJA1621 JJA1622 JJA1704 JJA1722 JJA1801 JJA1802 JJA1811 JJA1812 JJA1823 JJA1824 JJA6101 JJA6102 JJA6121 JJA6122 JJA6151 JJA6152 JJA6163 JJA6164 JJA6255 JJA6256 JNA171 JNA172 JNA185 JNA186 JNA187 JNA188 JNA203 JNA204 JNA207 JNA208 JNA211 JNA212 JNA235 JNA236 JNA263 JNA264 JNA271 JNA272 JNA281 JNA282 JNA289 JNA290 JNA291 JNA292 JNA293 JNA294 JNA299 JNA300 JNA314 JNA329 JNA330 JNA355 JNA356 JNA367 JNA368 JNA383 JNA384 JNA385 JNA386 JNA391 JNA392 JNA395 JNA396 JNA421 JNA422 JNA447 JNA448 JNA455 JNA456 JNA461 JNA462 JNA467 JNA468 JNA503 JNA504 JNA513 JNA514 JNA517 JNA519 JNA520 JNA527 JNA528 JNA531 JNA532 JNA533 JNA534 JNA577 JNA578 JNA585 JNA586 JNA611 JNA612 JNA615 JNA616 JNA705 JNA706 JNA719 JNA720 JNA721 JNA722 JNA731 JNA732 JNA733 JNA901 JNA902 JNA903 JNA904 JNA907 JNA908 KAL12 KAL15 KAL16 KAL17 KAL18 KAL2025 KAL2026 KAL2027 KAL2028 KAL2029 KAL2030 KAL2031 KAL2032 KAL2085 KAL2086 KAL2101 KAL2102 KAL2103 KAL2104 KAL2105 KAL2106 KAL2107 KAL2108 KAL2109 KAL2110 KAL2111 KAL2115 KAL2117 KAL2118 KAL2119 KAL2120 KAL2121 KAL2122 KAL2129 KAL213 KAL2130 KAL2131 KAL2132 KAL2133 KAL2134 KAL214 KAL2148 KAL2149 KAL2150 KAL2155 KAL2156 KAL2167 KAL2168 KAL2171 KAL2172 KAL2173 KAL2174 KAL2177 KAL2178 KAL2179 KAL2180 KAL2181 KAL2182 KAL2185 KAL2186 KAL2189 KAL2190 KAL2191 KAL2192 KAL2193 KAL2194 KAL2197 KAL2198 KAL23 KAL24 KAL27 KAL31 KAL33 KAL34 KAL35 KAL36 KAL37 KAL38 KAL41 KAL415 KAL416 KAL417 KAL418 KAL42 KAL47 KAL48 KAL5 KAL51 KAL52 KAL53 KAL54 KAL551 KAL552 KAL553 KAL554 KAL6 KAL703 KAL704 KAL705 KAL706 KAL707 KAL708 KAL71 KAL711 KAL712 KAL713 KAL714 KAL715 KAL716 KAL717 KAL72 KAL721 KAL722 KAL723 KAL724 KAL725 KAL726 KAL727 KAL728 KAL733 KAL734 KAL735 KAL737 KAL738 KAL739 KAL740 KAL745 KAL746 KAL747 KAL749 KAL75 KAL750 KAL751 KAL752 KAL755 KAL756 KAL76 KAL761 KAL762 KAL765 KAL766 KAL769 KAL77 KAL770 KAL777 KAL778 KAL779 KAL78 KAL780 KAL781 KAL782 KAL787 KAL788 KAL791 KAL792 KAL81 KAL82 KAL83 KAL85 KAL8551 KAL8552 KAL86 KAL93 KAL9551 KAL9552 SIA11 SIA12 SJX1 SJX10 SJX11 SJX12 SJX2 SJX25 SJX26 SJX303 SJX31 SJX310 SJX311 SJX313 SJX315 SJX317 SJX319 SJX32 SJX9 SJX900 SJX901 SJX902 SJX903 TGW872 TGW873 TTW602 TTW603 TTW606 TTW607 TTW662 TTW663 TTW793 TWB203 TWB204 TWB205 TWB206 TWB207 TWB208 TWB213 TWB214 TWB215 TWB225 TWB226 TWB231 TWB232 TWB235 TWB236 TWB242 TWB243 TWB244 TWB245 TWB246 TWB247 TWB248 TWB249 TWB250 TWB251 TWB252 TWB257 TWB258 TWB263 TWB264 TWB269 TWB270 TWB281 TWB282 TWB285 TWB286 TWB287 TWB288 TWB301 TWB302 TWB303 TWB304 TWB305 TWB306 TWB307 TWB308 TWB311 TWB312 TWB313 TWB314 TWB315 TWB316 TWB319 TWB320 TWB321 TWB322 TWB327 TWB328 TWB509 TWB510 TWB531 TWB532 TWB651 TWB652 TWB663 TWB664 TWB667 TWB668 TWB669 TWB670 TWB671 TWB672 TZP1 TZP15 TZP16 TZP2 TZP21 TZP22 TZP23 TZP24 TZP26 TZP43 TZP44 TZP45 TZP46 TZP685 TZP686 UAL136 UAL137 UAL150 UAL151 UAL165 UAL166 UAL196 UAL197 UAL234 UAL235 UAL33 UAL34 UAL35 UAL38 UAL39 UAL6 UAL7 UAL803 UAL804 UAL805 UAL806 UAL827 UAL828 UAL837 UAL838 UAL848 UAL849 UAL852 UAL853 UAL864 UAL865 UAL867 UAL868 UAL871 UAL872 UAL873 UAL874 UAL876 UAL881 UAL882 UAL892 UAL893 WJA80 WJA81'.split(' '));
// </far>
const want = c => CALLS.has(c.trim().replace(/^([A-Z]{3})0+/, '$1'));
// 公務機：只回傳機型與位置，不含機號、呼號，也不寫入航跡紀錄；停在地面的不列
// 軍機（資料庫標示 military 且自行廣播位置者）：呼號、機型與位置，同樣不寫入紀錄；直升機不列
// 其他客機（航空公司班號）：呼號、機號、機型與位置，不寫入紀錄；私人飛機比照公務機，只送機型與位置。兩者都只列空中的飛機
// 沒有呼號的客機（依機型或尺寸類別判斷）也算客機，附上識別碼供網頁辨認同一架；其餘沒有班號的才算私人飛機
const AIRLINE = /^[A-Z]{3}\d[A-Z0-9]{0,3}$/;
// 機場夜景頁：桃園、松山、羽田機場範圍內停在地面的客機（航空公司班號）另外放在 gd，只送呼號、機號、機型與位置，不寫入紀錄
const GND = [[121.233, 25.077], [121.552, 25.069], [139.781, 35.549]];
const nearAP = x => GND.some(([o, a]) => Math.abs(x.lon - o) < 0.06 && Math.abs(x.lat - a) < 0.05);
const BIG = new Set('A19N A20N A21N A318 A319 A320 A321 A306 A310 A332 A333 A338 A339 A343 A346 A359 A35K A388 B712 B734 B737 B738 B739 B37M B38M B39M B3XM B744 B748 B752 B753 B762 B763 B764 B772 B773 B77L B77W B788 B789 B78X BCS1 BCS3 E170 E175 E75L E75S E190 E195 E290 E295 AT72 AT75 AT76 DH8C DH8D CRJ7 CRJ9 CRJX MD11 C919 AJ27 SU95'.split(' '));
// 緊急狀態：飛機自己送出的緊急代碼（7700 一般緊急、7600 無線電失效、7500 非法干擾）
const EMS = { 7700: 'general', 7600: 'nordo', 7500: 'unlawful' };
const emOf = x => x.emergency && x.emergency !== 'none' ? x.emergency : EMS[x.squawk] || '';
const JETS = new Set('GLF4 GLF5 GLF6 GA5C GA6C GA7C GA8C G280 GLEX GL5T GL7T CL30 CL35 CL60 FA7X FA8X FA6X F900 F2TH C25A C25B C25C C25M C510 C525 C56X C560 C680 C68A C700 C750 E50P E55P E545 E550 E35L LJ45 LJ60 LJ75 H25B HDJT PC24 BE40'.split(' '));
const HEAD = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
const KEEP = 6.5 * 3600; // 航跡保留秒數
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { ...HEAD, ...h } });

// 每個查詢圈各自保留最後一次成功的結果（只放在快取，最多用 3 分鐘）。
// 某一圈查不到時沿用舊的，其他圈不受影響；每次只更新最舊的幾圈，減少對 adsb.lol 的查詢。
const HOLD = 180, MKEEP = 1800, mem = [];
const ckey = i => new Request('https://flight-live.store/circle-' + i);
async function load(i) {
  let c = mem[i] || { t: 0 };
  try { const r = await caches.default.match(ckey(i)); if (r) { const d = await r.json(); if (d.t > c.t || (d.wait || 0) > (c.wait || 0)) c = d; } } catch {}
  return c;
}
async function save(i, c, keep = HOLD) {
  mem[i] = c;
  try { await caches.default.put(ckey(i), new Response(JSON.stringify(c), { headers: { 'cache-control': 'public, max-age=' + keep } })); } catch {}
}

// 限流是針對來源網址計算的，所以所有查詢共用同一個暫停時間：被擋一次就全部先停，
// 連續被擋時等待時間逐次加倍（1、2、4 分鐘），對方有指定時間就照做，最多 10 分鐘。
async function limited() { const c = await load('lim'); return c.wait > Date.now() / 1000 ? c.wait : 0; }
async function hold(r) {
  const c = await load('lim'), t = Date.now() / 1000, n = t - c.t < 1800 ? (c.n || 0) + 1 : 1;
  const wait = t + Math.min(600, Math.max(60 * 2 ** Math.min(2, n - 1), +r.headers.get('retry-after') || 0));
  await save('lim', { t, n, wait }, 1800);
  return wait;
}
async function unhold() { const c = await load('lim'); if (c.n) await save('lim', { t: Date.now() / 1000, n: 0, wait: 0 }, 1800); }

function pick(list) {
  const ac = [], biz = [], mil = [], lh = [], ot = [], pv = [], gd = [];
  for (const x of list) {
    if (x.lat == null) continue;
    const age = x.seen_pos ?? 0, jet = JETS.has(x.t), g = x.alt_baro === 'ground';
    const p = { h: x.hex, t: x.t || '', lat: +x.lat.toFixed(3), lon: +x.lon.toFixed(3), alt: x.alt_baro ?? 0, gs: Math.round(x.gs ?? 0),
      trk: Math.round(x.track ?? x.true_heading ?? 0), vr: x.baro_rate ?? x.geom_rate ?? 0, age };
    const em = emOf(x); if (em) p.em = em;
    if ((x.dbFlags || 0) & 1) { if (x.category !== 'A7' && age < 60) mil.push({ ...p, f: jet ? '' : (x.flight || '').trim() }); }
    else if (jet) { if (!g && age < 60) biz.push(p); }
    else if (want(x.flight || '')) ac.push({ ...p, f: x.flight.trim(), r: x.r || '', lat: x.lat, lon: x.lon, gs: x.gs ?? 0, trk: x.track ?? x.true_heading });
    else if (FARC.has((x.flight || '').trim().replace(/^([A-Z]{3})0+/, '$1'))) lh.push({ ...p, f: x.flight.trim(), r: x.r || '' });
    else if (g && age < 60 && AIRLINE.test((x.flight || '').trim()) && nearAP(x)) gd.push({ ...p, f: x.flight.trim(), r: x.r || '' });
    else if (!g && x.alt_baro != null && age < 60) { const f = (x.flight || '').trim(); if (AIRLINE.test(f)) ot.push({ ...p, f, r: x.r || '' }); else if (BIG.has(x.t) || /^A[345]$/.test(x.category || '')) ot.push({ ...p, f: '', r: x.r || '' }); else pv.push(p); }
  }
  return { ac, biz, mil, lh, ot, pv, gd };
}

async function refresh(i, c) {
  const now = Date.now() / 1000, [lat, lon] = POINTS[i];
  let err, wait = now + 20;
  try {
    const r = await fetch(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/250`, {
      headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(8000) });
    if (r.ok) { c = { t: Date.now() / 1000, ...pick((await r.json()).ac || []) }; await save(i, c); await unhold(); return c; }
    err = r.status;
    if (err === 429 || err === 403) wait = await hold(r); // 對方要求放慢就照做
  } catch (e) { err = e.name === 'TimeoutError' ? 'timeout' : 'network'; }
  c = { ...c, err, wait };
  await save(i, c);
  return c;
}

// n：這次最多更新幾圈。全部都沒有可用資料時回傳 null
async function live(n) {
  const cs = await Promise.all(POINTS.map((_, i) => load(i))), t0 = Date.now() / 1000;
  const todo = cs.map((c, i) => i).filter(i => t0 - cs[i].t > 30 && !(cs[i].wait > t0)).sort((a, b) => cs[a].t - cs[b].t);
  // 平常每次只更新一圈；一分鐘以上沒更新的多時才補兩圈，完全沒有資料時補四圈
  const old = cs.filter(c => t0 - c.t > 60).length, none = cs.every(c => t0 - c.t > HOLD);
  let lim = await limited();
  for (const i of todo.slice(0, Math.max(n, none ? 4 : Math.min(2, old)))) { if (lim) break; cs[i] = await refresh(i, cs[i]); lim = await limited(); }
  const now = Date.now() / 1000, ok = cs.filter(c => c.ac && now - c.t < HOLD);
  const src = cs.map(c => [c.t ? Math.round(now - c.t) : null, c.err || 0]); // 各圈：幾秒前的資料、最近一次的錯誤
  const limit = lim ? Math.ceil(lim - now) : 0; // 限流中：幾秒後才會再查
  if (!ok.length) return { src, limit };
  const merge = k => {
    const m = new Map();
    for (const c of ok) for (const x of c[k] || []) { const age = x.age + now - c.t, o = m.get(x.h); if (!o || age < o.age) m.set(x.h, { ...x, age: Math.round(age * 10) / 10 }); }
    return [...m.values()];
  };
  const anon = ({ h, ...x }) => x; // 公務機與軍機不送出識別碼
  return { ac: merge('ac'), biz: merge('biz').map(anon), mil: merge('mil').map(anon), lh: merge('lh').map(anon), ot: merge('ot').map(x => x.f ? anon(x) : x), pv: merge('pv').map(anon), gd: merge('gd').map(anon), src, limit };
}

// 全球軍機：一次查詢全部。只送出呼號、機型、登記國與位置，不送出識別碼，也不存進航跡紀錄。
// 載送要員的飛機不顯示呼號；塔台、地面車輛不列
const VIP = /^(SAM|SPAR|EXEC|VENUS|AF[12]$|NAVY[12]$|MARINE)/;
const HEXC = 'US A00000 AFFFFF,CA C00000 C3FFFF,GB 400000 43FFFF,FR 380000 3BFFFF,DE 3C0000 3FFFFF,IT 300000 33FFFF,ES 340000 37FFFF,NL 480000 487FFF,BE 448000 44FFFF,DK 458000 45FFFF,NO 478000 47FFFF,SE 4A8000 4AFFFF,FI 460000 467FFF,PL 488000 48FFFF,CZ 498000 49FFFF,HU 470000 477FFF,RO 4A0000 4A7FFF,GR 468000 46FFFF,PT 490000 497FFF,CH 4B0000 4B7FFF,AT 440000 447FFF,BG 450000 457FFF,RS 4C0000 4C7FFF,LU 4D0000 4D03FF,TR 4B8000 4BFFFF,IE 4CA000 4CAFFF,SK 505C00 505FFF,SI 506C00 506FFF,HR 501C00 501FFF,LT 503C00 503FFF,UA 508000 50FFFF,RU 100000 1FFFFF,JP 840000 87FFFF,KR 718000 71FFFF,TW 899000 8993FF,CN 780000 7BFFFF,IN 800000 83FFFF,SG 768000 76FFFF,MY 750000 757FFF,TH 880000 887FFF,VN 888000 88FFFF,ID 8A0000 8A7FFF,PH 758000 75FFFF,AU 7C0000 7FFFFF,NZ C80000 C87FFF,BR E40000 E7FFFF,AR E00000 E3FFFF,CL E80000 E80FFF,CO 0AC000 0ACFFF,MX 0D0000 0D7FFF,IL 738000 73FFFF,SA 710000 717FFF,AE 896000 896FFF,QA 06A000 06A3FF,KW 706000 706FFF,EG 010000 017FFF,ZA 008000 00FFFF,PK 760000 767FFF,OM 70C000 70C3FF,JO 740000 747FFF,MA 020000 027FFF,DZ 0A0000 0A7FFF'.split(',').map(x => { const [c, a, b] = x.split(' '); return [c, parseInt(a, 16), parseInt(b, 16)]; });
// 最近一次成功的清單保留 30 分鐘：快取一份，KV 再存一份（每 10 分鐘覆寫，到期自動刪除），不累積歷史。
async function world(env, every = 60) {
  let c = await load('mil');
  const t = Date.now() / 1000;
  if (env.KV && t - c.t > 120) { try { const k = await env.KV.get('mil', 'json'); if (k && k.t > c.t) c = { ...k, wait: c.wait }; } catch {} }
  if (t - c.t > every && !(c.wait > t) && !await limited()) {
    let err, wait = t + 20;
    try {
      const r = await fetch('https://api.adsb.lol/v2/mil', { headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(12000) });
      if (r.ok) {
        const all = (await r.json()).ac || [], gm = [];
        for (const x of all) {
          const p = x.lat != null ? x : x.lastPosition, ty = x.t || '', e = x.category || '';
          if (!p || p.lat == null || /^(TWR|GND|SERV)$/.test(ty) || /^C/.test(e)) continue;
          const age = p.seen_pos ?? 0, n = parseInt(x.hex, 16), f = (x.flight || '').trim();
          if (age > 1800) continue;
          gm.push({ f: JETS.has(ty) || VIP.test(f) ? '' : f, t: ty, e, c: (HEXC.find(h => n >= h[1] && n <= h[2]) || [''])[0], lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3),
            alt: x.alt_baro === 'ground' ? 'ground' : x.alt_baro ?? x.alt_geom ?? 0, gs: Math.round(x.gs ?? 0), trk: Math.round(x.track ?? x.true_heading ?? 0), vr: x.baro_rate ?? x.geom_rate ?? 0, age });
        }
        const kt = c.kt || 0;
        c = { t: Date.now() / 1000, gm, n: all.length, kt };
        await unhold();
        if (env.KV && c.t - kt > 590) { c.kt = c.t; try { await env.KV.put('mil', JSON.stringify({ t: c.t, kt: c.t, gm, n: c.n }), { expirationTtl: MKEEP }); } catch {} }
      } else { err = r.status; if (err === 429 || err === 403) wait = await hold(r); }
    } catch (x) { err = x.name === 'TimeoutError' ? 'timeout' : 'network'; }
    if (err) c = { ...c, err, wait };
    await save('mil', c, MKEEP);
  }
  const old = Date.now() / 1000 - c.t, lim = await limited(), limit = lim ? Math.ceil(lim - Date.now() / 1000) : 0;
  if (!c.gm || old > MKEEP) return json({ error: 'adsb.lol unavailable', err: c.err || 0, limit }, 502);
  return json({ gm: c.gm.map(x => ({ ...x, age: Math.round(x.age + old) })), n: c.n, old: Math.round(old), err: c.err || 0, limit });
}

// 客機照片：向 Airport-Data.com 公開的縮圖介面查詢，只回傳縮圖網址、照片頁與攝影者，不複製照片。
// 有照片的結果暫存 7 天、沒有的 1 天；對方要求放慢或查不到時先暫停 10 分鐘。
async function photo(reg) {
  if (!/^[A-Z0-9][A-Z0-9-]{3,7}$/.test(reg)) return json({ error: 'bad request' }, 400);
  const key = new Request('https://flight-live.store/photo-' + reg), stop = new Request('https://flight-live.store/photo-stop');
  const put = (k, b, sec) => caches.default.put(k, new Response(b, { headers: { 'cache-control': 'public, max-age=' + sec } })).catch(() => {});
  const send = (b, sec) => new Response(b, { headers: { ...HEAD, 'cache-control': 'public, max-age=' + sec } });
  const hit = await caches.default.match(key);
  if (hit) return send(await hit.text(), 86400);
  if (await caches.default.match(stop)) return json({ busy: 1 });
  try {
    const q = await fetch('https://airport-data.com/api/ac_thumb.json?n=1&r=' + encodeURIComponent(reg), { headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(8000) });
    const j = await q.json().catch(() => null), d = j && Array.isArray(j.data) && j.data[0], ok = u => typeof u === 'string' && u.startsWith('https://airport-data.com/');
    if (d && ok(d.image) && ok(d.link)) { const b = JSON.stringify({ img: d.image, link: d.link, by: String(d.photographer || '').slice(0, 80) }); await put(key, b, 604800); return send(b, 86400); }
    if (j && (j.status === 404 || j.status === 200)) { await put(key, '{}', 86400); return send('{}', 86400); }
  } catch {}
  await put(stop, '1', 600);
  return json({ busy: 1 });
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
  if (now - s.t < 110) return; // 約 2 分鐘一次，一天最多 780 次；加上軍機清單 144 次，在免費額度 1000 次內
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

// 機場天氣（METAR）：美國航空氣象中心 aviationweather.gov 的公開資料，三個機場一次查詢，共用 10 分鐘
const WX = 'RCTP,RCSS,RJTT';
async function metar(ctx) {
  const key = new Request('https://flight-live.store/metar'), hit = await caches.default.match(key);
  if (hit) return hit;
  let out;
  try {
    const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${WX}&format=json`, {
      headers: { 'user-agent': 'flight-simulator (personal, non-commercial)' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return json({ error: 'metar ' + r.status }, 502);
    const a = await r.json();
    out = { t: Math.round(Date.now() / 1000), wx: Object.fromEntries((Array.isArray(a) ? a : []).map(m => [m.icaoId, { ob: m.obsTime, temp: m.temp, dewp: m.dewp, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst,
      visib: m.visib, altim: m.altim, wx: m.wxString || '', cl: (m.clouds || []).map(c => [c.cover, c.base]), raw: m.rawOb || '' }])) };
  } catch (e) { return json({ error: 'metar unavailable' }, 502); }
  const res = json(out, 200, { 'cache-control': 'public, max-age=600' });
  ctx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
    const q = new URL(request.url).searchParams, hex = q.get('trace');
    if (q.has('status')) { // 診斷用
      const s = await read(env);
      return json({ version: 13, flights: CALLS.size, storage: env.KV ? 'kv' : 'cache', lastRecordSecondsAgo: s.t ? Math.round(Date.now() / 1000 - s.t) : null, by: s.by || null, lastError: env.KV ? await env.KV.get('err', 'json') : null,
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
    if (q.has('info')) { // 資料狀態：只看暫存的內容，不會向來源查詢
      const s = await read(env), now = Date.now() / 1000, cs = await Promise.all(POINTS.map((_, i) => load(i))), lim = await limited();
      let m = await load('mil');
      if (env.KV && now - m.t > 120) { const k = await env.KV.get('mil', 'json'); if (k && k.t > m.t) m = k; }
      return json({ version: 13, src: cs.map(c => [c.t ? Math.round(now - c.t) : null, c.err || 0]), limit: lim ? Math.ceil(lim - now) : 0,
        mil: m.gm && now - m.t < MKEEP ? [Math.round(now - m.t), m.gm.length] : null, trail: s.t ? Math.round(now - s.t) : null });
    }
    if (q.has('metar')) return metar(ctx);
    if (q.has('photo')) return photo(q.get('photo').toUpperCase());
    if (q.has('mil')) return world(env);
    const cache = caches.default, key = new Request(new URL('/live', request.url));
    const hit = await cache.match(key);
    if (hit) return hit;
    const L = await live(1), ac = L.ac;
    if (!ac) { // 來源暫時沒有回應：改用最近 10 分鐘內的紀錄
      const s = await read(env), old = Date.now() / 1000 - s.t;
      if (old > 600) return json({ error: 'adsb.lol unavailable', src: L.src, limit: L.limit }, 502);
      return json({ v: 5, ac: s.ac.map(x => ({ ...x, age: x.age + old })), src: L.src, limit: L.limit });
    }
    const res = json({ v: 8, ac, biz: L.biz, mil: L.mil, lh: L.lh, ot: L.ot, pv: L.pv, gd: L.gd, src: L.src, limit: L.limit }, 200, { 'cache-control': 'public, max-age=14' });
    ctx.waitUntil(Promise.all([cache.put(key, res.clone()), record(env, ac, 'page').catch(e => console.log('record', e))]));
    return res;
  },

  async scheduled(event, env, ctx) {
    const L = await live(6);
    if (L.ac) await record(env, L.ac, 'cron');
    // 全部失敗時留下原因（最多 10 分鐘一次），方便用 ?status=1 查
    else if (env.KV) { const e = await env.KV.get('err', 'json'); if (!e || Date.now() / 1000 - e.t > 600) await env.KV.put('err', JSON.stringify({ t: Math.round(Date.now() / 1000), src: L.src })); }
    if (env.KV) await world(env, 590); // 沒人開網頁時也每 10 分鐘更新一次軍機清單
  }
};
