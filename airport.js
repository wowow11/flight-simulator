// 機場夜景監看：道路燈光、跑道、滑行道（OpenStreetMap 資料，經 Overture Maps 整理），即時 ADS-B 飛機、METAR 天氣、到離場看板、起降事件
// 飛機資料來自轉接站（與主頁共用同一份，約 15 秒更新），不另外向來源查詢。
(() => {
'use strict';
const T = THREE, $ = id => document.getElementById(id), R = Math.PI / 180;
const CF = {
  TPE: { n: '桃園', icao: 'RCTP', mv: 4.5, az: 50, el: 14, r: 19000, tx: -4000, tz: 1500 },
  TSA: { n: '台北松山', icao: 'RCSS', mv: 4.5, az: 200, el: 16, r: 14000, tx: 0, tz: 0, note: '松山機場地面的 ADS-B 訊號很少，停在地面的飛機多半不會出現。' },
  HND: { n: '東京羽田', icao: 'RJTT', mv: 7.5, az: 160, el: 15, r: 24000, tx: 0, tz: -2000, tzh: 9 }
};
const ID = CF[(location.hash.slice(1) || '').toUpperCase()] ? location.hash.slice(1).toUpperCase() : (localStorage.getItem('apID') || 'TPE');
const C = CF[ID]; localStorage.setItem('apID', ID); document.title = C.n + '機場夜景監看';
addEventListener('hashchange', () => location.reload());
$('apb').innerHTML = Object.keys(CF).map(k => `<a href="#${k}" ${k === ID ? 'style="border-color:#55d6ff;background:#1f4a66"' : ''}>${CF[k].n}</a>`).join('');
const LIVE = (window.SIM && window.SIM.live) || window.LIVE_URL || '';
const APC = window.APC || { al: {}, city: {}, ty: {}, tyc: {} };
const TYX = { A20N: 'A320neo', A21N: 'A321neo', A319: 'A319', A320: 'A320', A321: 'A321', A332: 'A330-200', A333: 'A330-300', A339: 'A330-900', A359: 'A350-900', A35K: 'A350-1000', A388: 'A380', B738: '737-800', B739: '737-900', B38M: '737 MAX 8', B39M: '737 MAX 9', B744: '747-400', B748: '747-8', B763: '767-300', B772: '777-200', B773: '777-300', B77W: '777-300ER', B77L: '777-200LR', B788: '787-8', B789: '787-9', B78X: '787-10', AT76: 'ATR 72', A21: 'A321', BCS3: 'A220-300', E190: 'E190', DH8D: 'Dash 8' };
const TYC = { '38M': '737 MAX 8', '739': '737-900', '773': '777-300' };
const tyN = t => APC.ty[t] || TYX[t] || t || '機型不明';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 台灣時間
const twNow = () => { const d = new Date(Date.now() + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60; };
const hm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const hms = t => { const d = new Date(t + 8 * 3600e3); return d.toISOString().slice(11, 19); };
// 呼號 → 兩碼班號（CAL101 → CI101）
const iata = cs => { const m = /^([A-Z]{3})0*(\d+[A-Z]?)$/.exec(cs || ''); const p = m && APC.al[m[1]]; return p && p.length === 2 ? p + m[2] : cs; };
const city = k => APC.city[k] || k;

// ---------- 地圖 ----------
const s0 = document.createElement('script'); s0.src = 'ap/' + ID + '.js';
s0.onerror = () => { $('ld').textContent = '地圖資料讀不到，請重新整理。'; };
s0.onload = () => { $('ld').remove(); init(window.APD[ID]); };
document.body.append(s0);

function init(D) {
let lastOk = 0, nAir = 0, err = '', sel = null, dirty = 1;
const O = D.o, KX = 111320 * Math.cos(O[1] * R), KY = 110950, EX = 3;
const P = (o, a, ft = 0) => new T.Vector3((o - O[0]) * KX, ft * .3048 * EX, -(a - O[1]) * KY);
const dec = e => { const o = []; let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x = i ? x + e[i] : e[i]; y = i ? y + e[i + 1] : e[i + 1]; o.push([x * 1e-5 * KX, -y * 1e-5 * KY]); } return o; };
const W = () => innerWidth, H = () => innerHeight;
const rd = new T.WebGLRenderer({ canvas: $('gl'), antialias: true });
rd.setPixelRatio(Math.min(2, devicePixelRatio)); rd.setSize(W(), H(), false); rd.setClearColor('#03050a'); rd.autoClear = false;
const sc = new T.Scene(); sc.fog = new T.FogExp2('#03050a', .000018);
const cam = new T.PerspectiveCamera(42, W() / H(), 20, 300000);
const cam2 = new T.OrthographicCamera(-1, 1, 1, -1, 10, 60000);
sc.add(new T.Mesh(new T.PlaneGeometry(600000, 600000).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#05080d' })));
const PTS = []; let rnd = 1; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647; // 固定亂數：每次燈光位置一樣
function dots(L, step, col, size, op, y = 1) {
  const v = [], c = [], K = new T.Color();
  for (const l of L) for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) { const t = (k + rand()) / n; v.push(ax + (bx - ax) * t, y, az + (bz - az) * t); K.set(col[rand() * col.length | 0]).multiplyScalar(.55 + rand() * .6); c.push(K.r, K.g, K.b); }
  }
  return pts(v, c, size, op);
}
function pts(v, c, size, op) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const m = new T.Points(g, new T.PointsMaterial({ size, vertexColors: true, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); m.userData.sz = size; PTS.push(m); sc.add(m); return m;
}
function lns(L, col, op, y = .5) {
  const v = []; for (const l of L) for (let i = 1; i < l.length; i++) v.push(l[i - 1][0], y, l[i - 1][1], l[i][0], y, l[i][1]);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  sc.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: col, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })));
}
const RDL = []; const road = n => { while (n < sc.children.length) RDL.push(sc.children[n++]); };
const RD = k => (D.rd[k] || []).map(dec), WARM = ['#ffcf7a', '#ffd98f', '#ffb35c', '#fff1c9'];
const rm = RD('m'), rp = RD('p'), rt = RD('t'), rr = RD('r'), rs = RD('s');
const n0 = sc.children.length; lns(rm, '#ff9a3c', .55); lns(rp, '#e8a050', .35); lns([...rt, ...rr], '#b07a3a', .16);
dots(rm, 35, ['#ffb04a', '#ffc870'], 26, .9); dots(rp, 45, WARM, 22, .85); dots([...rt, ...rr], 70, WARM, 18, .7); if (rs.length) dots(rs, 110, WARM, 15, .5); road(n0);
for (const e of D.ap) { const l = dec(e); if (l.length < 3) continue; const s = new T.Shape(l.map(([x, z]) => new T.Vector2(x, -z))); const m = new T.Mesh(new T.ShapeGeometry(s).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#121a22' })); m.position.y = .3; sc.add(m); }
const TW = D.tw.map(dec); lns(TW, '#2c74ff', .35, .7); dots(TW, 28, ['#3d8bff', '#5aa2ff', '#2f6dff'], 18, 1, 1.2);
{ const g = []; for (let i = 0; i < D.gt.length; i += 2) { const [[x, z]] = dec([D.gt[i], D.gt[i + 1]]); g.push(x, 1.5, z); } pts(g, g.map(() => 1).map((_, i) => [1, .88, .54][i % 3]), 26, 1); }
// 跑道：編號依磁方位（真方位加磁偏角）計算，平行跑道依左右加 L／C／R
const RWY = D.rw.map(e => { const [a, b] = dec(e); return { a, b }; });
const ends = [];
for (const w of RWY) {
  const [ax, az] = w.a, [bx, bz] = w.b, dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  w.len = len; w.u = [ux, uz];
  const m = new T.Mesh(new T.PlaneGeometry(len, 60).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#1c2228' }));
  m.position.set((ax + bx) / 2, .6, (az + bz) / 2); m.rotation.y = -Math.atan2(dz, dx); sc.add(m);
  const e = [], c = [], ap = [];
  for (let s = 0; s <= len; s += 60) for (const k of [-30, 30]) { e.push(ax + ux * s - uz * k, 1.4, az + uz * s + ux * k); c.push(1, .97, .9); }
  for (const [p, q] of [[w.a, 1], [w.b, -1]]) for (let s = 60; s <= 900; s += 60) { ap.push(p[0] - ux * s * q, 1.4, p[1] - uz * s * q); }
  pts(e, c, 22, 1); pts(ap, ap.map(() => 1), 30, 1);
  // 從 a 端起飛／降落的方向（a→b）與反方向
  for (const [p, q, s] of [[w.a, w.b, 1], [w.b, w.a, -1]]) { const hd = (Math.atan2(q[0] - p[0], -(q[1] - p[1])) / R + 360) % 360; ends.push({ w, p, q, hd, u: [ux * s, uz * s], n: Math.round(((hd + C.mv) % 360) / 10) || 36 }); }
}
for (const e of ends) { // 同編號的平行跑道：面向跑道方向，左邊的是 L
  const same = ends.filter(f => f.n === e.n); let sfx = '';
  if (same.length > 1) { const off = f => (f.p[0] - e.p[0]) * -e.u[1] + (f.p[1] - e.p[1]) * e.u[0]; const s = same.map(off).sort((a, b) => a - b), i = s.indexOf(off(e)); sfx = same.length === 2 ? (i === 0 ? 'L' : 'R') : (i === 0 ? 'L' : i === s.length - 1 ? 'R' : 'C'); }
  e.name = String(e.n).padStart(2, '0') + sfx;
}
const lb = $('lb'), rwTags = ends.map(e => { const d = document.createElement('div'); d.className = 'rwy'; d.textContent = e.name; lb.append(d); return [d, new T.Vector3(e.p[0] - e.u[0] * 250, 2, e.p[1] - e.u[1] * 250)]; });
// 機場範圍（俯視小窗用）
let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
for (const l of [...TW, ...RWY.map(w => [w.a, w.b])]) for (const [x, z] of l) { if (Math.hypot(x, z) > 8000) continue; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
const AC = [(bx0 + bx1) / 2, (bz0 + bz1) / 2], AH = Math.max(bx1 - bx0, (bz1 - bz0)) / 2 * 1.12;
cam2.position.set(AC[0], 20000, AC[1]); cam2.up.set(0, 0, -1); cam2.lookAt(AC[0], 0, AC[1]);

// ---------- 視角：拖曳旋轉、滾輪或兩指縮放、右鍵或兩指拖曳平移 ----------
const VK = 'apView' + ID, V0 = W() < H() ? { az: C.az, el: C.el + 4, r: C.r * 1.6, tx: 0, tz: 0 } : { az: C.az, el: C.el, r: C.r, tx: C.tx, tz: C.tz };
let V = { ...V0 }; try { const s = JSON.parse(localStorage.getItem(VK)); if (s && isFinite(s.r)) V = s; } catch {}
const setCam = () => {
  V.el = Math.max(3, Math.min(88, V.el)); V.r = Math.max(1200, Math.min(160000, V.r));
  const ce = Math.cos(V.el * R); cam.position.set(V.tx + V.r * ce * Math.sin(V.az * R), V.r * Math.sin(V.el * R), V.tz + V.r * ce * Math.cos(V.az * R));
  cam.lookAt(V.tx, 0, V.tz); dirty = 1;
};
let saveT; const keep = () => { clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem(VK, JSON.stringify(V)), 400); };
const cv = $('gl'), ptr = new Map(); let pinch = 0, pmid = null, moved = 0;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY, e.button]); moved = 0; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); pmid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } });
const pan = (dx, dy) => { const k = V.r / H() * 1.1, s = Math.sin(V.az * R), c = Math.cos(V.az * R); V.tx += (-dx * c - dy * s) * k; V.tz += (dx * s - dy * c) * k; };
cv.addEventListener('pointermove', e => {
  const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
  if (Math.abs(dx) + Math.abs(dy) > 1) moved++;
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (pinch) V.r *= pinch / d; pan(m[0] - pmid[0], m[1] - pmid[1]); pinch = d; pmid = m; }
  else if (p[2] === 2 || e.shiftKey) pan(dx, dy); else { V.az -= dx * .3; V.el += dy * .2; }
  setCam(); keep();
});
const up = e => { ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => { e.preventDefault(); V.r *= Math.exp(e.deltaY * .0012); setCam(); keep(); }, { passive: false });
cv.addEventListener('dblclick', () => { V = { ...V0 }; setCam(); keep(); });
$('rs').onclick = () => { V = { ...V0 }; setCam(); keep(); };
cv.addEventListener('click', () => { if (!moved && sel) { sel = null; card(); } });
// 改變視窗大小時只調整比例，不改視角
addEventListener('resize', () => { rd.setSize(W(), H(), false); cam.aspect = W() / H(); cam.updateProjectionMatrix(); dirty = 1; });
cam.aspect = W() / H(); cam.updateProjectionMatrix();
const ins = $('inset'), IK = 'apInset';
const setIns = on => { ins.hidden = !on; $('ib').setAttribute('aria-pressed', on); localStorage.setItem(IK, on ? 1 : 0); dirty = 1; };
setIns(localStorage.getItem(IK) != null ? localStorage.getItem(IK) === '1' : W() > 760);
$('ib').onclick = () => setIns(ins.hidden);

// ---------- 飛機 ----------
const COL = { arr: '#3dc8ff', dep: '#3dff5a', gnd: '#f2f6f8', ovr: '#ffd43b', oth: '#a7b4be', em: '#ff4d4d' };
const MAT = Object.fromEntries(Object.entries(COL).map(([k, c]) => [k, new T.MeshLambertMaterial({ color: c, emissive: new T.Color(c).multiplyScalar(.38), side: T.DoubleSide })]));
// 飛機用的光：天空光加斜上方的光，讓機身與機翼有明暗（地面、道路是不受光的材質，不會變）
sc.add(new T.HemisphereLight('#dfe8ff', '#30343a', .75)); { const dl = new T.DirectionalLight('#ffffff', .6); dl.position.set(-.4, 1, .3); sc.add(dl); }
const LMAT = Object.fromEntries(Object.entries(COL).map(([k, c]) => [k, new T.LineBasicMaterial({ color: c, transparent: true, opacity: .75 })]));
const shM = new T.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .6, depthWrite: false });
// 飛機外形：以 64 公尺長、翼展 60 公尺的雙發廣體客機為基準（機頭朝 +x、上方 +y），
// 機身（圓頭、尾部上翹）、後掠主翼（上反角、翼尖小翼）、水平尾翼、垂直尾翼、翼下發動機；合併成一個網格，減少繪圖次數
const mergeG = L => { const P = [], N = []; for (let g of L) { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); }
  const m = new T.BufferGeometry(); m.setAttribute('position', new T.Float32BufferAttribute(P, 3)); m.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); return m; };
// 平面外形（x 向前、z 向右）擠出厚度 th，再依上反角 dh（度）向上傾
const slab = (pts, th, dh, side) => { const sh = new T.Shape(); pts.forEach(([x, z], i) => i ? sh.lineTo(x, z * side) : sh.moveTo(x, z * side));
  const g = new T.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }).translate(0, 0, -th / 2).rotateX(Math.PI / 2); g.rotateX(-side * dh * R); return g; };
function airliner(eng) {
  const prof = [[32, 0], [31.6, .9], [30.8, 1.7], [29.4, 2.3], [27.5, 2.7], [24, 2.85], [-17, 2.85], [-22, 2.45], [-27, 1.6], [-31, .7], [-32.6, .25]];
  const fu = new T.LatheGeometry(prof.map(([x, r]) => new T.Vector2(r, x)), 14).rotateZ(-Math.PI / 2);
  const a = fu.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i); if (x < -17) a.setY(i, a.getY(i) + (-17 - x) * .075); }
  const L = [fu];
  for (const sd of [-1, 1]) {
    // 主翼：翼根弦長 10.5、翼尖弦長 2.6、前緣後掠約 30 度；翼根在機身下半部
    L.push(slab([[6, 0], [6, 2.6], [-10.6, 29.2], [-13.2, 29.6], [-4.8, 2.6], [-4.5, 0]], .9, 5, sd).translate(0, -1.2, 0));
    const wl = new T.Shape(); wl.moveTo(-10.6, 0); wl.lineTo(-13.2, 0); wl.lineTo(-14.6, 2.6); wl.lineTo(-13.4, 2.6);
    L.push(new T.ExtrudeGeometry(wl, { depth: .3, bevelEnabled: false }).translate(0, 0, -.15).translate(0, -1.2 + 29.4 * Math.tan(5 * R), 29.4 * sd)); // 小翼
    // 水平尾翼
    L.push(slab([[-23.5, 0], [-24.5, 1], [-30.6, 9.6], [-32.8, 9.6], [-30.2, 1], [-30.4, 0]], .45, 6, sd).translate(0, 1.2, 0));
    // 發動機與掛架
    for (const z of eng === 4 ? [9.8, 18.5] : [10.2]) {
      const sp = z / 29.2, xl = 6 - 16.6 * sp, y = -1.2 + z * Math.tan(5 * R) - 1.9, r = eng === 4 ? 1.25 : 1.55, len = eng === 4 ? 4.8 : 6;
      L.push(new T.CylinderGeometry(r * .92, r, len, 14, 1, true).rotateZ(Math.PI / 2).translate(xl + 1.8, y, z * sd));
      L.push(new T.CylinderGeometry(r * .55, r * .55, .3, 14).rotateZ(Math.PI / 2).translate(xl + 1.8 + len / 2 - .2, y, z * sd)); // 進氣口
      L.push(new T.BoxGeometry(3.2, 1.4, .35).translate(xl + .4, y + 1.2, z * sd)); // 掛架
    }
  }
  // 垂直尾翼
  const fs = new T.Shape(); fs.moveTo(-19.5, 2.2); fs.lineTo(-28.2, 12.6); fs.lineTo(-31.6, 12.6); fs.lineTo(-31.2, 1.4);
  L.push(new T.ExtrudeGeometry(fs, { depth: .55, bevelEnabled: false }).translate(0, 0, -.275));
  return mergeG(L);
}
const GEO = { 2: airliner(2), 4: airliner(4) };
// 影子：主翼與機身的俯視輪廓
const PLAN = (() => { const h = [[32, 0], [29, 1.8], [24, 2.9], [6, 2.9], [-10.6, 29.2], [-13.2, 29.6], [-4.8, 2.9], [-23.5, 2.5], [-30.6, 9.6], [-32.8, 9.6], [-30.4, 1.2], [-32.6, 0]];
  const sh = new T.Shape(); [...h, ...h.slice(1, -1).reverse().map(([x, z]) => [x, -z])].forEach(([x, z], i) => i ? sh.lineTo(x, z) : sh.moveTo(x, z)); return new T.ShapeGeometry(sh).rotateX(Math.PI / 2); })();
// 機身長度（公尺），依 ICAO 機型；查不到用一般窄體客機
const LEN = t => { t = t || ''; const M = { A388: 73, A35K: 74, A359: 67, A339: 64, A333: 64, A332: 59, A321: 44.5, A21N: 44.5, A320: 37.6, A20N: 37.6, A319: 33.8, A318: 31.4, B77W: 74, B773: 74, B77L: 64, B772: 64, B748: 76, B744: 71, B78X: 68, B789: 63, B788: 57, B764: 61, B763: 55, B762: 49, B739: 42, B39M: 42, B738: 39.5, B38M: 39.5, B737: 33.6, BCS3: 38.7, BCS1: 35, E190: 36, E195: 38.7, E170: 29.9, E175: 31.7, AT76: 27.2, AT75: 27.2, AT72: 27.2, DH8D: 32.8, CRJ9: 36.2, CRJ7: 32.5 }; return M[t] || (/^C1\d\d|^PA|^SR2|^DA4/.test(t) ? 9 : /^(GLF|GL|CL|FA|C5|C6|LJ|E5)/.test(t) ? 22 : 40); };
function mkPlane(k, t) { const g = new T.Group(), L = LEN(t) / 64; g.add(new T.Mesh(GEO[/^(A38|B74|A34)/.test(t || '') ? 4 : 2], MAT[k])); g.userData.len = L; const s = new T.Mesh(PLAN, shM); g.userData.sh = s; sc.add(g, s); return g; }
const vlG = new T.BufferGeometry(), vl = new T.LineSegments(vlG, new T.LineBasicMaterial({ color: '#9aa8b4', transparent: true, opacity: .55 })); sc.add(vl);
const FL = new Map(); // 追蹤中的飛機（key：識別碼或呼號；公務機、軍機、私人飛機每次重建，不保留航跡）
const RMAX = 75; // 公里
const km = (o, a) => Math.hypot((o - O[0]) * KX, (a - O[1]) * KY) / 1000;
const FLT = new Map((window.FLT || []).map(f => [f[0], f]));
// 航線資料庫（VRS standing-data，CC0）：主頁也用同一份
const RTB = 'https://raw.githubusercontent.com/vradarserver/standing-data/main/', RTF = {}, RTC = {};
const csvRow = l => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
const rtGet = u => RTF[u] || (RTF[u] = fetch(RTB + u, { signal: AbortSignal.timeout(20000) }).then(r => r.ok ? r.text() : r.status === 404 ? '' : Promise.reject(r.status)).then(t => { const m = new Map(); for (const l of t.replace(/^\uFEFF/, '').split(/\r?\n/).slice(1)) if (l) { const r = csvRow(l); m.set(r[0], r); } return m; }).catch(e => { delete RTF[u]; throw e; }));
async function route(cs) {
  const k = /^([A-Z]{3})0*([0-9][A-Z0-9]*)$/.exec(cs || ''); if (!k) return null; const code = k[1], key = code + k[2];
  let m = await rtGet(`routes/schema-01/${code[0]}/${code}-all.csv`); if (!m.size) m = await rtGet(`routes/schema-01/${code[0]}/${code}-${k[2][0]}.csv`);
  const r = m.get(key); if (!r) return null; return r[4].split('-');
}
const ICAO2 = { RCTP: 'TPE', RCSS: 'TSA', RJTT: 'HND' }, HERE = C.icao;
function rtOf(f) { // [起點, 終點]（三字碼或四字碼）；查不到為 null
  const s = FLT.get(f.no); if (s) return [s[1], s[2], 's'];
  if (!f.cs || f.kind !== 'al') return null;
  let c = RTC[f.cs]; if (!c) { c = RTC[f.cs] = { s: 'p' }; route(f.cs).then(a => { c.s = 'ok'; c.a = a; dirty = 2; }, () => { c.s = 'err'; }); }
  if (c.s !== 'ok' || !c.a || c.a.length < 2) return null;
  const a = c.a, i = a.indexOf(HERE); // 多段航線：取經過本機場的那一段
  if (i > 0 && i < a.length - 1) return f.vr > 200 || f.cls === 'dep' ? [HERE, a[i + 1]] : [a[i - 1], HERE];
  return [a[0], a[a.length - 1]];
}
const isHere = x => x === ID || x === HERE || ICAO2[x] === ID;
const cityOf = x => city(ICAO2[x] || x) || x;
let EVS = []; try { EVS = JSON.parse(localStorage.getItem('apEv' + ID)) || []; } catch {}
const addEv = (k, a, f, rw, extra) => { EVS.push({ t: Date.now(), k, a, no: f.no, ty: tyN(f.t), rw: rw || '', x: extra || '' }); EVS = EVS.filter(e => Date.now() - e.t < 3 * 3600e3).slice(-40); localStorage.setItem('apEv' + ID, JSON.stringify(EVS)); evDraw(); };
// 飛機對準哪一條跑道：距跑道頭 lim 公尺內、偏離中心線 1.2 公里內、航向差 25 度內
function rwyOf(x, z, trk, lim, ahead = 1500) {
  let best = null, bd = 1e9;
  for (const e of ends) { const dx = x - e.p[0], dz = z - e.p[1], along = dx * e.u[0] + dz * e.u[1], lat = Math.abs(-dx * e.u[1] + dz * e.u[0]), dh = Math.abs(((trk - e.hd + 540) % 360) - 180);
    if (dh < 25 && lat < 1200 && along > -lim && along < e.w.len + ahead && Math.abs(along) < bd) { bd = Math.abs(along); best = e; } }
  return best;
}
function ingest(j) {
  const now = Date.now(), seen = new Set(), tmp = [];
  const add = (x, kind) => {
    if (!isFinite(x.lat) || !isFinite(x.lon) || km(x.lon, x.lat) > RMAX) return;
    const cs = (x.f || '').trim(), g = x.alt === 'ground', alt = g ? 0 : Math.max(0, +x.alt || 0);
    const key = kind !== 'al' ? null : x.h ? 'h' + x.h : cs ? 'c' + cs : null;
    const o = { cs, no: kind === 'al' ? iata(cs) : '', t: x.t || '', r: kind === 'al' ? x.r || '' : '', lat: x.lat, lon: x.lon, alt, g: g || (alt < 100 && (+x.gs || 0) < 40 && km(x.lon, x.lat) < 4), gs: +x.gs || 0, trk: +x.trk || 0, vr: +x.vr || 0, em: x.em || '', kind, fix: now - (x.age || 0) * 1000 };
    if (!key) { tmp.push(o); return; }
    if (seen.has(key)) return; seen.add(key);
    let f = FL.get(key);
    if (!f) { f = { key, h: [], ev: {} }; FL.set(key, f); }
    const pg = f.g, pAlt = f.alt, had = f.h.length > 0;
    Object.assign(f, o); f.seen = now;
    const z = f.h[f.h.length - 1]; if (!z || now - z[3] > 8000) f.h.push([o.lon, o.lat, o.g ? 0 : alt, now]); if (f.h.length > 80) f.h.shift();
    // 事件：起飛、降落、最終進場（只看航空公司班機）
    const p = P(o.lon, o.lat), d = km(o.lon, o.lat);
    if (had && d < 7) {
      if (pg && !o.g && alt > 0) { const e = rwyOf(p.x, p.z, o.trk, 4000, 9000); if (!f.ev.to) { f.ev.to = 1; addEv('d', '起飛', f, e && e.name, cityOf((rtOf(f) || [])[1] || '') ? cityOf(rtOf(f)[1]) + '行' : ''); } }
      if (!pg && o.g && pAlt > 0) { const e = rwyOf(p.x, p.z, o.trk, 3000); if (!f.ev.ld) { f.ev.ld = 1; f.ldT = now; addEv('a', '降落', f, e && e.name, cityOf((rtOf(f) || [])[0] || '') ? cityOf(rtOf(f)[0]) + '發' : ''); } }
    }
    if (had && !o.g && alt < 2300 && alt > 200 && (o.vr < -200 || alt < pAlt) && !f.ev.fa) { const e = rwyOf(p.x, p.z, o.trk, 16000); if (e) { const dd = Math.hypot(p.x - e.p[0], p.z - e.p[1]) / 1852; if (dd < 9) { f.ev.fa = 1; addEv('a', '最終進場', f, e.name, `${Math.round(alt / 100) * 100} ft　${dd.toFixed(1)} NM`); } } }
  };
  for (const x of j.ac || []) add(x, 'al');
  for (const x of j.lh || []) add(x, 'al');
  for (const x of j.ot || []) add(x, 'al');
  for (const x of j.gd || []) add(x, 'al');
  for (const x of j.biz || []) add(x, 'biz');
  for (const x of j.mil || []) add(x, 'mil');
  for (const x of j.pv || []) add(x, 'pv');
  for (const [k, f] of FL) if (now - f.seen > 120e3) { drop(f); FL.delete(k); } // 2 分鐘沒訊號就移除
  for (const f of OTH) drop(f); OTH = tmp; OTH.forEach(f => f.tmp = 1);
  nAir = FL.size + OTH.length; lastOk = now; err = ''; dirty = 2;
}
let OTH = [];
function drop(f) { if (f.m) { sc.remove(f.m, f.m.userData.sh); } if (f.tl) { sc.remove(f.tl); f.tl.geometry.dispose(); } if (f.tag) f.tag.remove(); if (sel === f) { sel = null; card(); } }
// 分類：進場、離場、地面、其他（通過）、緊急
function classify(f) {
  if (f.em) return 'em'; if (f.kind !== 'al') return f.g ? 'gnd' : 'oth';
  const r = rtOf(f), d = km(f.lon, f.lat), toH = r && isHere(r[1]), fromH = r && isHere(r[0]);
  f.st = '';
  if (f.g) { f.st = f.ldT && Date.now() - f.ldT < 20 * 60e3 ? '已降落' : f.gs > 5 ? '滑行' : '地面'; f.dir = f.ldT ? 'in' : toH && !fromH ? 'in' : fromH ? 'out' : ''; return 'gnd'; }
  if (f.ev.to && !f.g) { f.st = '爬升'; return 'dep'; }
  if (toH && !fromH) { f.st = d < 15 ? '最終進場' : '進場'; return 'arr'; }
  if (fromH) { f.st = '爬升'; return 'dep'; }
  if (d < 45 && f.alt < 13000) { const h = f.h, a0 = h.length > 2 ? h[Math.max(0, h.length - 5)][2] : f.alt; if (f.vr < -300 || f.alt < a0 - 300) { f.st = '進場'; return 'arr'; } if (f.vr > 300 || f.alt > a0 + 300) { f.st = '爬升'; return 'dep'; } }
  return 'ovr';
}
// 以最後位置、速度、航向推算目前位置（最多 40 秒）
function pos(f, now) {
  const dt = Math.min(40, Math.max(0, (now - f.fix) / 1000)), m = f.g && f.gs < 3 ? 0 : f.gs * .5144 * dt;
  return [f.lon + m * Math.sin(f.trk * R) / KX, f.lat + m * Math.cos(f.trk * R) / KY, f.g ? 0 : Math.max(0, f.alt + f.vr * dt / 60)];
}
function lab(f) {
  const r = rtOf(f), al = f.kind === 'al';
  const top = f.em ? `${esc(f.no || f.cs || tyN(f.t))} 緊急` : al ? esc(f.no || f.cs || '無呼號') : f.kind === 'biz' ? '公務機' : f.kind === 'mil' ? '軍機' + (f.cs ? ' ' + esc(f.cs) : '') : '私人飛機';
  if (f.kind === 'pv' || (f.g && f.cls !== 'em')) return top + (f.kind === 'pv' ? '' : `<small>${esc(tyN(f.t))}${f.st && f.st !== '地面' ? '　' + f.st : ''}</small>`);
  const rt = r ? (isHere(r[1]) && !isHere(r[0]) ? cityOf(r[0]) + '發' : cityOf(r[1]) + '行') : '';
  return `${top}<small>${esc(tyN(f.t))}<br>${rt ? esc(rt) + '　' : ''}${Math.round(f.alt).toLocaleString()} ft</small>`;
}
const all = () => [...FL.values(), ...OTH];
function upd() { // 每次收到資料：重新分類、標籤、航跡
  for (const f of all()) {
    const k = classify(f);
    if (!f.m || f.cls !== k) { if (f.m) sc.remove(f.m, f.m.userData.sh); f.m = mkPlane(k, f.t); f.cls = k; }
    if (!f.tag) { f.tag = document.createElement('div'); f.tag.onclick = e => { e.stopPropagation(); sel = f; card(); }; lb.append(f.tag); }
    f.tag.className = 'tg ' + k + (f.kind === 'pv' || f.kind === 'biz' ? ' s' : '') + (sel === f ? ' sel' : ''); f.tag.innerHTML = lab(f);
    if (f.key && !f.g && f.h.length > 1) { const v = f.h.map(q => P(q[0], q[1], q[2])); if (f.tl) { sc.remove(f.tl); f.tl.geometry.dispose(); } f.tl = new T.Line(new T.BufferGeometry().setFromPoints(v), LMAT[k]); sc.add(f.tl); }
    else if (f.tl && f.g) { sc.remove(f.tl); f.tl.geometry.dispose(); f.tl = null; }
  }
  boards(); card(); stat();
}
// 標籤避免重疊：重要的先放，放不下的只留飛機
const v3 = new T.Vector3(), PRI = { em: 0, arr: 1, dep: 1, gnd: 2, ovr: 3, oth: 4 };
function draw() {
  const now = Date.now(), vv = [];
  rd.setViewport(0, 0, W(), H()); rd.setScissorTest(false); rd.clear();
  const L = all();
  for (const f of L) {
    if (!f.m) continue; const [o, a, h] = pos(f, now), p = P(o, a, h); f.p3 = p;
    f.m.position.copy(p); if (f.g) f.m.position.y = 2; f.m.rotation.set(0, -(f.trk - 90) * R, f.g ? 0 : Math.max(-.25, Math.min(.25, f.vr / 6000)));
    f.m.rotation.order = 'YZX';
    const sh = f.m.userData.sh; sh.visible = !f.g; sh.position.set(p.x, 1.6, p.z); sh.rotation.set(0, f.m.rotation.y, 0);
    if (!f.g) vv.push(p.x, p.y, p.z, p.x, 1, p.z);
  }
  vlG.setAttribute('position', new T.Float32BufferAttribute(vv, 3));
  const scl = c => { const o = c.isOrthographicCamera, ih = o ? ins.getBoundingClientRect().height || 300 : H(), tf = Math.tan(cam.fov * R / 2);
    for (const f of L) if (f.m) { const u = f.m.userData, wpp = o ? (c.top - c.bottom) / ih : 2 * f.m.position.distanceTo(c.position) * tf / ih, px = f.kind === 'pv' ? 14 : o ? 18 : 30;
      const s = Math.max(u.len, px * wpp / 64); f.m.scale.setScalar(s); u.sh.scale.setScalar(s); } };
  scl(cam); rd.render(sc, cam);
  // 標籤
  const placed = [], w = W(), hh = H(), q = L.filter(f => f.p3).sort((a, b) => (sel === a ? -1 : sel === b ? 1 : 0) || PRI[a.cls] - PRI[b.cls] || a.p3.distanceTo(cam.position) - b.p3.distanceTo(cam.position));
  for (const f of q) {
    v3.copy(f.p3).project(cam); const t = f.tag;
    if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { t.style.display = 'none'; continue; }
    const x = (v3.x + 1) / 2 * w, y = (1 - v3.y) / 2 * hh, bw = f.bw || 90, bh = f.bh || 40; let ok = null;
    for (const [dx, dy] of [[10, -bh + 4], [10, 4], [-bw - 10, -bh + 4], [-bw - 10, 4], [10, -bh - 22], [10, 24]]) { const r = [x + dx, y + dy, bw, bh]; if (!placed.some(b => r[0] < b[0] + b[2] && r[0] + r[2] > b[0] && r[1] < b[1] + b[3] && r[1] + r[3] > b[1])) { ok = r; break; } }
    if (!ok && sel !== f) { t.style.display = 'none'; continue; }
    ok = ok || [x + 10, y - bh + 4, bw, bh]; placed.push(ok); t.style.display = ''; t.style.transform = `translate(${ok[0] | 0}px,${ok[1] | 0}px)`;
    if (!f.bw || dirty === 2) { f.bw = t.offsetWidth; f.bh = t.offsetHeight; }
  }
  for (const [d, p] of rwTags) { v3.copy(p).project(cam); if (v3.z > 1 || V.r > 60000) { d.style.display = 'none'; continue; } d.style.display = ''; d.style.transform = `translate(${((v3.x + 1) / 2 * w - 10) | 0}px,${((1 - v3.y) / 2 * hh - 6) | 0}px)`; }
  // 俯視小窗
  if (!ins.hidden) {
    const b = ins.getBoundingClientRect(), y = hh - b.bottom, asp = b.width / b.height;
    cam2.left = -AH * Math.max(1, asp); cam2.right = AH * Math.max(1, asp); cam2.top = AH / Math.min(1, asp); cam2.bottom = -AH / Math.min(1, asp); cam2.updateProjectionMatrix();
    rd.setViewport(b.left, y, b.width, b.height); rd.setScissor(b.left, y, b.width, b.height); rd.setScissorTest(true); rd.clear();
    scl(cam2); vl.visible = false; const fog = sc.fog; sc.fog = null; const k = Math.min(.35, 900 / AH) * Math.min(2, devicePixelRatio) / 2; for (const m of PTS) m.material.size = Math.max(1.5, m.userData.sz * k);
    for (const m of RDL) m.visible = false; rd.render(sc, cam2); for (const m of RDL) m.visible = true; for (const m of PTS) m.material.size = m.userData.sz; sc.fog = fog; vl.visible = true;
  }
  dirty = 0;
}
let lt = 0; const loop = t => { requestAnimationFrame(loop); if (document.hidden) return; if (!dirty && t - lt < 66) return; lt = t; draw(); };
setCam(); requestAnimationFrame(loop);

// ---------- 資料 ----------
async function poll() {
  if (!LIVE) { err = '沒有設定即時資料轉接站'; stat(); return; }
  if (!document.hidden) try {
    const r = await fetch(LIVE + '/live', { signal: AbortSignal.timeout(15000) }); const j = await r.json();
    if (!r.ok || j.error) throw j.limit ? '來源限流中' : '來源暫時沒有回應'; ingest(j); upd();
  } catch (e) { err = typeof e === 'string' ? e : '連線失敗'; stat(); }
  setTimeout(poll, 15000);
}
function stat() {
  const s = lastOk ? Math.round((Date.now() - lastOk) / 1000) : null;
  $('st').innerHTML = `<b>${C.n}</b>　即時 ADS-B ${nAir} 架` + (s != null ? `・${s} 秒前` : '') + (err ? `　<span class="bad">${esc(err)}</span>` : '');
}
setInterval(stat, 5000);
// 天氣
const CLD = { SKC: '晴', CLR: '晴', NSC: '晴', CAVOK: '晴', FEW: '少雲', SCT: '疏雲', BKN: '多雲', OVC: '陰', OVX: '天空不明' };
const WXC = [['TS', '雷雨'], ['FZRA', '凍雨'], ['SHRA', '陣雨'], ['SHSN', '陣雪'], ['RA', '雨'], ['DZ', '毛毛雨'], ['SN', '雪'], ['GR', '冰雹'], ['FG', '霧'], ['BR', '輕霧'], ['HZ', '霾'], ['FU', '煙'], ['DU', '沙塵'], ['SA', '沙']];
let WXJ = null;
function wxText(m) {
  const w = m.wx || ''; for (const [k, n] of WXC) if (w.includes(k)) return (w.includes('-') ? '小' : w.includes('+') ? '大' : '') + n;
  let c = '晴'; for (const [cv] of m.cl || []) if (CLD[cv]) c = CLD[cv]; return c;
}
function rwyUse() { // 最近 40 分鐘的起降用了哪些跑道；沒有就依風向估計
  const r = [...new Set(EVS.filter(e => Date.now() - e.t < 40 * 60e3 && e.rw).map(e => e.rw))];
  if (r.length) return [r.slice(0, 3).join(' / '), '依最近起降'];
  const m = WXJ; if (m && isFinite(+m.wdir) && m.wspd >= 3) { const b = ends.slice().sort((a, b) => Math.abs(((a.hd + C.mv - m.wdir + 540) % 360) - 180) - Math.abs(((b.hd + C.mv - m.wdir + 540) % 360) - 180)), n = b[0].n; return [ends.filter(e => e.n === n).map(e => e.name).join(' / '), '依風向估計']; }
  return ['—', '還沒有起降'];
}
function wxDraw() {
  const m = WXJ, u = rwyUse();
  if (!m) { $('wx').innerHTML = `<div>機場<b>${C.n} ${C.icao}</b></div><div>使用跑道<b>${esc(u[0])}</b>${esc(u[1])}</div><p style="grid-column:3/-1">${esc(wxErr || '天氣讀取中…')}</p>`; return; }
  const vis = m.visib === '10+' || +m.visib >= 6.2 ? '10 km 以上' : isFinite(+m.visib) ? (m.visib * 1.609).toFixed(1).replace(/\.0$/, '') + ' km' : '—';
  const wind = m.wspd === 0 ? '無風' : (m.wdir === 'VRB' ? '風向不定 ' : String(m.wdir).padStart(3, '0') + '° ') + m.wspd + ' kt' + (m.wgst ? ` 陣風 ${m.wgst}` : '');
  const ob = m.ob ? hm(((m.ob * 1000 + 8 * 3600e3) / 60000) % 1440) : '';
  $('wx').innerHTML = [['機場', `${C.n} ${C.icao}`], ['天氣', wxText(m)], ['氣溫', m.temp != null ? Math.round(m.temp) + '°C' : '—'], ['風', wind], ['能見度', vis], ['氣壓', m.altim ? Math.round(m.altim) + ' hPa' : '—'], ['使用跑道', u[0], u[1]], ['觀測', ob ? ob : '—', 'METAR 台灣時間']].map(([a, b, c]) => `<div title="${esc(m.raw)}">${a}<b>${esc(b)}</b>${c ? esc(c) : ''}</div>`).join('').replace(/<\/b>([^<]+)<\/div>/g, '</b><span style="font-size:10px">$1</span></div>');
}
let wxErr = '';
async function wxPoll() {
  if (LIVE) try {
    const r = await fetch(LIVE + '/?metar=1', { signal: AbortSignal.timeout(15000) }), j = await r.json();
    if (j.wx) { WXJ = j.wx[C.icao] || null; wxErr = WXJ ? '' : '這個機場目前沒有天氣報告'; }
    else wxErr = j.error ? '天氣資料暫時讀不到' : '轉接站還是舊版：執行新版的 setup-cloudflare.bat 後才有天氣';
  } catch { wxErr = '天氣資料暫時讀不到'; }
  else wxErr = '沒有設定即時資料轉接站';
  wxDraw(); setTimeout(wxPoll, 10 * 60e3);
}
// 看板：即時飛機 + 台日航班時刻表（近三週的中位數時間）
function boards() {
  const now = twNow(), A = [], Dp = [], used = new Set();
  for (const f of FL.values()) {
    if (f.kind !== 'al' || f.em && !f.no) continue; const r = rtOf(f), d = km(f.lon, f.lat);
    if (f.cls === 'arr' || (f.cls === 'gnd' && f.dir === 'in')) { const eta = f.g ? null : now + d / Math.max(150, f.gs * 1.852) * 60 + (d > 20 ? 4 : 1); A.push([f.no || f.cs, r ? cityOf(r[0]) : '—', f.g ? '—' : '預估 ' + hm(eta), tyN(f.t), f.st, f.g ? now - 30 : eta, 1]); used.add(f.no); }
    else if (f.cls === 'dep' || (f.cls === 'gnd' && f.dir === 'out')) { Dp.push([f.no || f.cs, r ? cityOf(r[1]) : '—', '—', tyN(f.t), f.st, f.g ? now + 1 : now - d, 1]); used.add(f.no); }
  }
  const dow = 1 << ((new Date(Date.now() + 8 * 3600e3).getUTCDay() + 6) % 7);
  for (const s of window.FLT || []) {
    if (used.has(s[0]) || !(s[6] & dow)) continue; const ty = APC.tyc[s[3]] || TYC[s[3]] || s[3];
    if (isHere(s[2])) { const t = s[5] % 1440, dt = ((t - now + 2160) % 1440) - 720; if (dt > -10 && dt < 180) A.push([s[0], cityOf(s[1]), hm(t), ty, dt < 0 ? '應已抵達' : '預定', now + dt, 0]); }
    if (isHere(s[1])) { const t = s[4] % 1440, dt = ((t - now + 2160) % 1440) - 720; if (dt > -10 && dt < 180) Dp.push([s[0], cityOf(s[2]), hm(t), ty, dt < 0 ? '應已起飛' : '預定', now + dt, 0]); }
  }
  const row = x => `<tr class="${x[6] ? 'lv' : ''}">${x.slice(0, 5).map(c => `<td>${esc(c)}</td>`).join('')}</tr>`;
  const tb = (L, none) => L.length ? L.sort((a, b) => a[5] - b[5]).slice(0, 12).map(row).join('') : `<tr><td class="no">${none}</td></tr>`;
  $('ta').innerHTML = tb(A, '目前沒有偵測到進場的飛機');
  $('td').innerHTML = tb(Dp, '目前沒有偵測到離場的飛機');
}
function evDraw() {
  const L = EVS.filter(e => Date.now() - e.t < 2 * 3600e3).slice(-6);
  $('ev').innerHTML = L.length ? L.map(e => `<div class="${e.k}">[${esc(e.a)}]　<i>${hms(e.t)}</i>　${esc(e.no)}　${esc(e.rw)}　${esc(e.ty)}　${esc(e.x)}</div>`).join('') : '<div class="n">開著這個頁面時，偵測到的起飛、降落、最終進場會列在這裡（推測，可能漏掉或延遲）</div>';
}
function card() {
  const f = sel, el = $('cd'); if (!f) { el.hidden = true; return; }
  const r = rtOf(f), al = f.kind === 'al', d = km(f.lon, f.lat);
  el.innerHTML = `<button aria-label="關閉">×</button><h4 class="${f.cls}">${al ? esc(f.no || f.cs || '無呼號') : f.kind === 'biz' ? '公務機' : f.kind === 'mil' ? '軍機' : '私人飛機'}</h4>` +
    `${esc(tyN(f.t))}${al && f.r ? '　' + esc(f.r) : ''}<br>` + (r ? `${esc(cityOf(r[0]))} → ${esc(cityOf(r[1]))}<small>（${r[2] === 's' ? '時刻表' : '航線資料庫'}）</small><br>` : al ? '<small>航線未確認</small><br>' : '') +
    (f.g ? `地面　${Math.round(f.gs)} kt` : `${Math.round(f.alt).toLocaleString()} ft　${Math.round(f.gs)} kt　${f.vr > 300 ? '爬升' : f.vr < -300 ? '下降' : '平飛'}`) + `<br><small>距機場 ${d.toFixed(1)} km${f.st ? '・' + f.st : ''}${f.em ? '・緊急代碼' : ''}</small>`;
  el.firstChild.onclick = () => { sel = null; card(); }; el.hidden = false;
}
$('hp').onclick = () => { const g = $('dg'); g.innerHTML = `<h2>${C.n}機場夜景監看</h2><p>道路燈光是依道路位置畫出的示意，不是真實的衛星夜景。跑道編號依方位計算。高度放大 3 倍顯示。</p>
<p>顏色：<span class="arr">進場</span>、<span class="dep">離場</span>、<span class="gnd">地面</span>、<span class="ovr">其他（通過）</span>、<span class="em">緊急</span>。進場或離場依時刻表、航線資料庫判斷，查不到時依高度變化推測。公務機、軍機、私人飛機只顯示機型與位置，不記錄。</p>
${C.note ? `<p>${C.note}</p>` : ''}<p>操作：拖曳旋轉，滾輪或兩指縮放，右鍵或兩指拖曳平移，點兩下回到預設視角。</p>
<p>資料來源：地圖 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 貢獻者（ODbL），經 <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a> 整理；飛機 <a href="https://adsb.lol" target="_blank" rel="noopener">adsb.lol</a>（ODbL）；天氣 <a href="https://aviationweather.gov" target="_blank" rel="noopener">aviationweather.gov</a> METAR；航線 <a href="https://github.com/vradarserver/standing-data" target="_blank" rel="noopener">VRS standing-data</a>（CC0）。看板與事件是依這些資料推測，僅供參考，不可用於飛航。</p><button>關閉</button>`; g.querySelector('button').onclick = () => g.close(); g.showModal(); };
window.APV = { FL, ends, ingest, upd, get V() { return V; }, cam, draw, EVS: () => EVS, wx: () => WXJ };
evDraw(); boards(); wxDraw(); poll(); wxPoll(); stat();
}
})();
