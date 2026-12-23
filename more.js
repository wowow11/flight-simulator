// 兩頁共用：「更多」選單、資料狀態、分享連結
(() => {
  const css = document.createElement('style');
  css.textContent = `#mr{position:fixed;z-index:30;background:#fff;color:#10272f;border-radius:10px;box-shadow:0 6px 24px #0007;padding:6px;min-width:230px;max-height:80vh;overflow:auto;color-scheme:light}#mr[hidden]{display:none}
#mr button,#mr a{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 12px;border:0;border-radius:6px;background:none;color:inherit;font:700 16px/1.35 Barlow,"Noto Sans TC",sans-serif;text-align:start;text-decoration:none;cursor:pointer}#mr button:hover,#mr a:hover{background:#e9f1f2}#mr small{display:block;font-weight:400;font-size:13px;color:#50666e}#mr span{flex:1}#mr em{font-style:normal;font-size:13px;padding:2px 8px;border-radius:10px;background:#dde6e8;color:#33484f}#mr [aria-checked=true] em{background:#c2185b;color:#fff}
#dg{border:0;border-radius:12px;padding:18px 20px;width:min(440px,calc(100vw - 24px));max-height:86vh;overflow:auto;color:#10272f;background:#fff;color-scheme:light;font:16px/1.5 Barlow,"Noto Sans TC",sans-serif}#dg::backdrop{background:#000a}#dg h2{margin:0 0 8px;font-size:20px}#dg table{width:100%;border-collapse:collapse}#dg th,#dg td{text-align:start;padding:6px 0;border-bottom:1px solid #dde6e8;vertical-align:top;font-weight:400}#dg td:last-child{font-weight:700;text-align:end}#dg .bad{color:#b3261e}#dg p{margin:10px 0;font-size:15px}#dg button{height:44px;padding:0 18px;border:0;border-radius:6px;background:#c2185b;color:#fff;font-weight:700;font-size:16px;margin-top:8px;cursor:pointer}
.acp{display:flex;gap:12px;align-items:center;margin:8px 0;font:14px/1.5 Barlow,"Noto Sans TC",sans-serif;color:#50666e}.acp img{display:block;width:120px;height:80px;object-fit:cover;border-radius:6px;background:#dde6e8}.acp a{color:#c2185b;font-weight:700}.acp a.j{display:inline-block;padding:4px 0}.acp:has(img)+svg{display:none!important}
.atc{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;font:14px/1.5 Barlow,"Noto Sans TC",sans-serif}.atc>div{flex:1;display:flex;flex-wrap:wrap;gap:0 12px}.atc>div{min-width:0}.atc button,#dg .atc button{flex:none;height:40px;padding:0 12px;margin:0;border:0;border-radius:6px;background:#c2185b;color:#fff;font-weight:700;font-size:15px;cursor:pointer}#dg .lk{color:#c2185b;font-weight:700}.atc>nav{display:flex;flex-wrap:wrap;gap:6px}.atc .yb{background:#b00020}.atc .yv{flex-basis:100%;display:grid;gap:4px;font-size:13px}.atc .yv iframe{width:100%;aspect-ratio:16/9;border:0;border-radius:6px;background:#000}.atc .yv a{color:inherit}
#ts{position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top));transform:translateX(-50%);z-index:40;background:#10272f;color:#fff;padding:10px 16px;border-radius:8px;font:500 15px/1.4 Barlow,"Noto Sans TC",sans-serif;box-shadow:0 4px 16px #0008;max-width:calc(100vw - 32px);width:max-content}#ts[hidden]{display:none}#ts button{margin-inline-start:12px;border:0;border-radius:6px;background:#fff;color:#10272f;font-weight:700;min-height:36px;padding:0 12px;cursor:pointer}`;
  document.head.append(css);
  const el = (t, i) => { const e = document.createElement(t); e.id = i; e.hidden = t !== 'dialog'; document.body.append(e); return e; };
  let menu, dlg, ts, timer;
  const ago = s => s == null ? '沒有資料' : s < 90 ? s + ' 秒前' : s < 5400 ? Math.round(s / 60) + ' 分鐘前' : Math.round(s / 3600) + ' 小時前';
  const ERR = e => e === 429 ? '被限流' : e === 403 ? '被拒絕' : e === 'timeout' ? '逾時' : e ? '錯誤 ' + e : '';
  const toast = (t, btn, fn, keep) => { ts ??= el('div', 'ts'); ts.setAttribute('role', 'status'); clearTimeout(timer); ts.textContent = t; if (btn) { const b = document.createElement('button'); b.textContent = btn; b.onclick = fn; ts.append(b); } ts.hidden = false; if (!keep) timer = setTimeout(() => { ts.hidden = true; }, 3500); };
  const close = () => { if (menu) menu.hidden = true; };
  // items：[文字, 說明, 動作（函式或網址）, 開關狀態（可省略）]
  const open = (btn, items) => {
    menu ??= el('div', 'mr'); if (!menu.hidden) return close();
    menu.replaceChildren(...items.filter(Boolean).map(([t, d, act, on]) => {
      const e = document.createElement(typeof act === 'string' ? 'a' : 'button');
      if (typeof act === 'string') e.href = act; else e.onclick = () => { close(); act(); };
      if (on != null) { e.setAttribute('role', 'menuitemcheckbox'); e.setAttribute('aria-checked', !!on); }
      const s = document.createElement('span'); s.textContent = t; if (d) { const m = document.createElement('small'); m.textContent = d; s.append(m); } e.append(s);
      if (on != null) { const m = document.createElement('em'); m.textContent = on ? '開' : '關'; e.append(m); }
      return e;
    }));
    menu.hidden = false; const r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(innerWidth - m.width - 8, r.right - m.width)) + 'px';
    menu.style.top = Math.max(8, r.bottom + 6 + m.height < innerHeight ? r.bottom + 6 : Math.min(innerHeight - m.height - 8, Math.max(8, r.top - m.height - 6))) + 'px';
    menu.firstChild.focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', e => { if (menu && !menu.hidden && !e.target.closest('#mr,[data-more]')) close(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const share = async url => {
    if (matchMedia('(pointer:coarse)').matches && navigator.share) { try { await navigator.share({ title: document.title, url }); } catch {} return; }
    try { await navigator.clipboard.writeText(url); toast('已複製連結，貼給別人就能看到同一個畫面。'); } catch { prompt('複製這個連結：', url); }
  };
  // 資料狀態：只讀轉接站的暫存狀況，不會增加對資料來源的查詢
  const status = async (url, days, extra) => {
    dlg ??= el('dialog', 'dg');
    const row = (a, b, bad) => { const r = document.createElement('tr'), x = document.createElement('th'), y = document.createElement('td'); x.textContent = a; y.textContent = b; if (bad) y.className = 'bad'; r.append(x, y); return r; };
    const h = document.createElement('h2'), p = document.createElement('p'), t = document.createElement('table'), b = document.createElement('button');
    h.textContent = '資料狀態'; p.textContent = '讀取中…'; b.textContent = '關閉'; b.onclick = () => dlg.close();
    dlg.replaceChildren(h, p, t, b); if (!dlg.open) dlg.showModal();
    const rest = () => { if (days?.length) t.append(row('歷史航跡', '到 ' + days[days.length - 1].replaceAll('-', '/'))); for (const x of extra || []) t.append(row(...x)); };
    if (!url) { p.textContent = '這個頁面沒有設定轉接站，所以沒有即時資料。'; return rest(); }
    try {
      const r = await fetch(url + '?info=1', { cache: 'no-store', signal: AbortSignal.timeout(15000) }), j = await r.json();
      if (!j.version) { p.textContent = '轉接站還是舊版，請執行新版的 setup-cloudflare.bat，才看得到詳細狀態。'; return rest(); }
      const ok = j.src.filter(x => x[0] != null && x[0] < 180).length;
      p.textContent = j.limit ? `資料來源正在限制查詢次數，約 ${Math.max(1, Math.round(j.limit / 60))} 分鐘後自動再試。這段時間顯示最後收到的位置。` : ok === 6 ? '一切正常。' : ok ? '部分區域暫時沒有新資料，會自動補上。' : '目前沒有新的即時資料。可能是還沒有人開網頁查詢，關閉後等約 30 秒再看一次。';
      ['台灣', '沖繩', '九州', '關西', '關東', '北海道'].forEach((n, i) => { const [a, e] = j.src[i], old = a == null || a > 180; t.append(row(n, (old && e ? ERR(e) + '，' : '') + ago(a), old)); });
      t.append(row('全球軍機清單', j.mil ? `${ago(j.mil[0])}，${j.mil[1]} 架` : '沒有資料', !j.mil), row('航跡記錄', ago(j.trail), j.trail == null || j.trail > 900));
    } catch { p.textContent = navigator.onLine === false ? '目前沒有網路。' : '連不上轉接站，請稍後再試。'; }
    rest();
  };
  // 客機照片：縮圖直接由 Airport-Data.com 顯示並註明攝影者；JetPhotos 只放連結，不取用照片
  const pics = new Map();
  const photo = (box, reg, url) => {
    if (!box || !/^[A-Z0-9][A-Z0-9-]{3,7}$/.test(reg || '')) return;
    const A = (t, h, c) => { const a = document.createElement('a'); a.href = h; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t; if (c) a.className = c; return a; };
    const draw = d => {
      box.className = 'acp'; const t = document.createElement('div');
      if (d && d.img) {
        const a = A('', d.link), i = new Image(); i.alt = reg + ' 的照片'; i.referrerPolicy = 'no-referrer-when-downgrade'; i.onerror = () => a.remove(); i.src = d.img; a.append(i); box.replaceChildren(a, t);
        t.append('攝影：' + (d.by || '未註明'), document.createElement('br'), A('Airport-Data.com', d.link), document.createElement('br'));
      } else box.replaceChildren(t);
      t.append(A('在 JetPhotos 看 ↗', 'https://www.jetphotos.com/registration/' + encodeURIComponent(reg), 'j'));
    };
    const c = pics.get(reg); draw(c); if (c || !url) return;
    fetch(url + '?photo=' + encodeURIComponent(reg), { signal: AbortSignal.timeout(12000) }).then(r => r.json()).then(d => { if (d.busy || d.error || d.v) return; pics.set(reg, d); if (box.isConnected) draw(d); }).catch(() => {});
  };
  // 塔台：LiveATC 只開啟機場頁（不嵌入、不轉播）；YouTube 用官方嵌入播放器
  // 羽田：「Live 3D Airport ATC + WX」頻道的 24 小時直播（可嵌入，2026-12-23 確認）
  const YT = { HND: ['qZSIqs5I1ic', 'UCHB8-XbfawI0QsLTryrRnUA'] };
  const ytFind = ic => window.open('https://www.youtube.com/results?search_query=' + encodeURIComponent(ic + ' ATC live') + '&sp=EgJAAQ%253D%253D', '_blank', 'noopener');
  const ytPlay = (box, y, b) => {
    const o = box.querySelector('.yv'); if (o) { o.remove(); b.textContent = '▶ 直播'; return; }
    const v = document.createElement('div'), f = document.createElement('iframe'), a = document.createElement('a'), n = document.createElement('span');
    f.src = 'https://www.youtube-nocookie.com/embed/' + y[0] + '?autoplay=1&playsinline=1&rel=0'; f.title = 'YouTube 直播'; f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
    a.href = 'https://www.youtube.com/channel/' + y[1] + '/streams'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '無法播放？到頻道看目前的直播 ↗';
    n.textContent = '個人經營的 YouTube 直播，可能停播或混有其他聲音；畫面不屬於本網站。';
    v.className = 'yv'; v.append(f, n, a); box.append(v); b.textContent = '■ 停止';
  };
  const listen = ic => window.open('https://www.liveatc.net/search/?icao=' + ic, 'liveatc', 'width=520,height=760');
  const atc = (box, k) => {
    const p = window.ATC && ATC[k]; if (!box || !p) return; const f = p[2], t = document.createElement('div'), b = document.createElement('button');
    for (const [n, x] of [['塔台', f.t]]) if (x) { const s = document.createElement('span'), v = document.createElement('b'); v.textContent = x.join('／\u200b'); s.append(n + ' ', v); t.append(s); }
    if (!t.firstChild) t.textContent = '沒有塔台頻率資料';
    b.textContent = 'LiveATC ↗'; b.title = '在小視窗開啟 LiveATC.net 的 ' + p[0] + ' 頁面'; b.onclick = () => listen(p[0]);
    const n = document.createElement('nav'), s = document.createElement('button'), y = YT[k];
    s.textContent = 'YouTube ↗'; s.className = 'yb'; s.title = '在 YouTube 搜尋 ' + p[0] + ' 正在直播的塔台頻道'; s.onclick = () => ytFind(p[0]);
    if (y) { const w = document.createElement('button'); w.textContent = '▶ 直播'; w.className = 'yb'; w.title = '在這裡播放 YouTube 上的塔台直播'; w.onclick = () => ytPlay(box, y, w); n.append(w); } else n.append(s);
    n.append(b); box.className = 'atc'; box.replaceChildren(t, n);
  };
  const airport = k => {
    const p = window.ATC && ATC[k]; if (!p) return; dlg ??= el('dialog', 'dg'); const mk = (t, x) => { const e = document.createElement(t); e.textContent = x; return e; };
    const a = document.createElement('div'), c = mk('button', '關閉'), g = mk('a', '看這個機場的時刻表 →'); g.href = 'globe.html#p=' + k; g.className = 'lk'; c.onclick = () => dlg.close(); atc(a, k);
    dlg.replaceChildren(mk('h2', `${p[1]}機場 ${k}/${p[0]}`), a, mk('p', (YT[k] ? '按「▶ 直播」會在這裡播放 YouTube 上的羽田航空無線電直播。' : '按「YouTube」會搜尋正在直播的塔台頻道，不一定找得到。') + '按「LiveATC」會開啟 LiveATC.net 的機場頁，選名稱有 Tower 或 TWR 的頻道播放。這些來源多半由志願者經營，不是每個機場都有。頻率僅供參考，不可用於飛航。'), g, document.createElement('br'), c); if (!dlg.open) dlg.showModal();
  };
  window.MORE = { photo, atc, airport, open, close, toast, hide: () => { if (ts) ts.hidden = true; }, share, status };
})();
