#!/usr/bin/env python3
"""在自己的電腦開啟模擬器，並轉接 adsb.lol 的即時位置。只用 Python 標準函式庫，只有這台電腦連得到。"""
import functools, gzip, http.server, json, os, re, sys, threading, time, urllib.error, urllib.request, webbrowser

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PORT = 8765
TTL = 14  # 秒；不管開幾個分頁，最多這麼久才向 adsb.lol 查一次
POINTS = [(25.3, 122), (28.5, 127), (31.5, 131.5), (34, 136), (35.6, 140), (42.3, 141)]  # 沿航線的查詢圓心，半徑 250 海里
PRE = {'ANA': 'NH', 'JAL': 'JL', 'CAL': 'CI', 'EVA': 'BR', 'APJ': 'MM', 'TTW': 'IT', 'SJX': 'JX', 'JJP': 'GK', 'JTA': 'NU', 'TGW': 'TR',
       'CPA': 'CX', 'AXM': 'AK', 'XAX': 'D7', 'AIQ': 'FD', 'TVJ': 'VZ', 'TLM': 'SL', 'UIA': 'B7', 'MDA': 'AE'}
CORE = 'NH851 NH852 NH853 NH854 JL96 JL97 JL98 JL99 CI220 CI221 CI222 CI223 BR189 BR190 BR191 BR192 MM859 MM860 IT216 IT217'.split()


def known():
    try:  # 近三週飛過的台日航班
        t = open(os.path.join(ROOT, 'tracks', 'flights.js'), encoding='utf-8').read()
        return set(CORE) | set(re.findall(r'^\["([A-Z0-9]{2}\d+)"', t, re.M))
    except OSError:
        return set(CORE)


KNOWN = known()
FARP = {'UAL': 'UA', 'DAL': 'DL', 'ACA': 'AC', 'KAL': 'KE', 'AAR': 'OZ', 'JNA': 'LJ', 'JJA': '7C', 'TWB': 'TW', 'ABL': 'BX', 'ASV': 'RS', 'ESR': 'ZE', 'APZ': 'YP', 'EOK': 'RF',
        'AAL': 'AA', 'HAL': 'HA', 'ASA': 'AS', 'WJA': 'WS', 'TZP': 'ZG', 'AJX': 'NQ', 'SIA': 'SQ'}


def far():
    try:  # 台日韓美加互飛的航班（地球儀用）
        back = {v: k for k, v in {**PRE, **FARP}.items()}
        t = open(os.path.join(ROOT, 'tracks', 'w', 'flights.js'), encoding='utf-8').read()
        return {back[n[:2]] + n[2:] for n in re.findall(r'^\["([A-Z0-9]{2}\d+)"', t, re.M) if n[:2] in back and n not in KNOWN}
    except OSError:
        return set()


FAR = far()


def want(c):
    m = re.match(r'([A-Z]{3})0*(\d+)\s*$', c or '')
    return bool(m) and PRE.get(m[1], '?') + m[2] in KNOWN


lock, cache = threading.Lock(), {'t': 0, 'body': b''}


# 公務機：只取機型與位置，不含機號、呼號；停在地面的不列。軍機：呼號、機型與位置，直升機不列
JETS = set('GLF4 GLF5 GLF6 GA5C GA6C GA7C GA8C G280 GLEX GL5T GL7T CL30 CL35 CL60 FA7X FA8X FA6X F900 F2TH C25A C25B C25C C25M C510 C525 C56X C560 C680 C68A C700 C750 E50P E55P E545 E550 E35L LJ45 LJ60 LJ75 H25B HDJT PC24 BE40'.split())


AIRLINE = re.compile(r'^[A-Z]{3}\d[A-Z0-9]{0,3}$')
BIG = set('A19N A20N A21N A318 A319 A320 A321 A306 A310 A332 A333 A338 A339 A343 A346 A359 A35K A388 B712 B734 B737 B738 B739 B37M B38M B39M B3XM B744 B748 B752 B753 B762 B763 B764 B772 B773 B77L B77W B788 B789 B78X BCS1 BCS3 E170 E175 E75L E75S E190 E195 E290 E295 AT72 AT75 AT76 DH8C DH8D CRJ7 CRJ9 CRJX MD11 C919 AJ27 SU95'.split())
EMS = {'7700': 'general', '7600': 'nordo', '7500': 'unlawful'}


def em_of(x):
    """飛機自己送出的緊急狀態，沒有時為空字串。"""
    e = x.get('emergency')
    return e if e and e != 'none' else EMS.get(str(x.get('squawk', '')), '')


def query(p):
    q = urllib.request.Request('https://api.adsb.lol/v2/lat/%s/lon/%s/dist/250' % p,
                               headers={'User-Agent': 'flight-simulator (personal, non-commercial)'})
    with urllib.request.urlopen(q, timeout=12) as r:
        return json.load(r).get('ac') or []


def live():
    with lock:
        if time.time() - cache['t'] > TTL:
            out, biz, mil, lh, ot, pv, fail, src = {}, {}, {}, {}, {}, {}, 0, {}
            for p in POINTS:
                try:
                    for x in query(p):
                        src[x.get('hex')] = x
                        if x.get('dbFlags', 0) & 1 and x.get('lat') is not None:
                            age = x.get('seen_pos', 0)
                            if x.get('category') != 'A7' and age < 60 and (x['hex'] not in mil or age < mil[x['hex']]['age']):
                                mil[x['hex']] = {'f': '' if x.get('t') in JETS else x.get('flight', '').strip(), 't': x.get('t', ''), 'lat': round(x['lat'], 3), 'lon': round(x['lon'], 3), 'alt': x.get('alt_baro', 0),
                                                 'gs': round(x.get('gs', 0)), 'trk': round(x.get('track', x.get('true_heading', 0))), 'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': age}
                        elif x.get('t') in JETS and x.get('lat') is not None:
                            age = x.get('seen_pos', 0)
                            if x.get('alt_baro') != 'ground' and age < 60 and (x['hex'] not in biz or age < biz[x['hex']]['age']):
                                biz[x['hex']] = {'t': x['t'], 'lat': round(x['lat'], 3), 'lon': round(x['lon'], 3), 'alt': x.get('alt_baro', 0), 'gs': round(x.get('gs', 0)),
                                                 'trk': round(x.get('track', x.get('true_heading', 0))), 'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': age}
                        elif want(x.get('flight')) and x.get('lat') is not None:
                            age = x.get('seen_pos', 0)
                            if x['hex'] not in out or age < out[x['hex']]['age']:
                                out[x['hex']] = {'h': x['hex'], 'f': x['flight'].strip(), 'r': x.get('r', ''), 't': x.get('t', ''), 'lat': x['lat'], 'lon': x['lon'],
                                                 'alt': x.get('alt_baro', 0), 'gs': x.get('gs', 0), 'trk': x.get('track', x.get('true_heading')),
                                                 'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': age}
                        elif x.get('lat') is not None and re.sub(r'^([A-Z]{3})0+', r'\1', (x.get('flight') or '').strip()) in FAR:
                            lh[x['hex']] = {'f': x['flight'].strip(), 'lat': x['lat'], 'lon': x['lon'], 'alt': x.get('alt_baro', 0), 'gs': x.get('gs', 0), 'trk': x.get('track', x.get('true_heading', 0)), 'age': x.get('seen_pos', 0)}
                        elif x.get('lat') is not None and x.get('alt_baro') not in (None, 'ground') and x.get('seen_pos', 0) < 60:
                            # 其他客機：呼號、機號、機型與位置；私人飛機只有機型與位置。都不記錄
                            age, f = x.get('seen_pos', 0), (x.get('flight') or '').strip()
                            p = {'t': x.get('t', ''), 'lat': round(x['lat'], 3), 'lon': round(x['lon'], 3), 'alt': x['alt_baro'], 'gs': round(x.get('gs', 0)),
                                 'trk': round(x.get('track', x.get('true_heading', 0)) or 0), 'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': age}
                            big = not AIRLINE.match(f) and (x.get('t') in BIG or re.match(r'^A[345]$', x.get('category') or ''))
                            d = ot if AIRLINE.match(f) or big else pv
                            if x['hex'] not in d or age < d[x['hex']]['age']:
                                d[x['hex']] = {**p, 'f': '' if big else f, 'r': x.get('r', ''), **({'h': x['hex']} if big else {})} if d is ot else p
                except Exception as e:
                    fail += 1
                    print('查詢失敗：', e)
            if fail == len(POINTS):
                return None
            for d in (out, biz, mil, lh, ot, pv):
                for k, v in d.items():
                    e = em_of(src.get(k, {}))
                    if e:
                        v['em'] = e
            cache.update(t=time.time(), body=json.dumps({'v': 7, 'ac': list(out.values()), 'biz': list(biz.values()), 'mil': list(mil.values()), 'lh': list(lh.values()), 'ot': list(ot.values()), 'pv': list(pv.values())}).encode())
        return cache['body']


# 全球軍機：一次查詢全部，只留呼號、機型、登記國與位置；載送要員的飛機不顯示呼號
HEXC = [(c, int(a, 16), int(b, 16)) for c, a, b in (x.split() for x in 'US A00000 AFFFFF,CA C00000 C3FFFF,GB 400000 43FFFF,FR 380000 3BFFFF,DE 3C0000 3FFFFF,IT 300000 33FFFF,ES 340000 37FFFF,NL 480000 487FFF,BE 448000 44FFFF,DK 458000 45FFFF,NO 478000 47FFFF,SE 4A8000 4AFFFF,FI 460000 467FFF,PL 488000 48FFFF,CZ 498000 49FFFF,HU 470000 477FFF,RO 4A0000 4A7FFF,GR 468000 46FFFF,PT 490000 497FFF,CH 4B0000 4B7FFF,AT 440000 447FFF,BG 450000 457FFF,RS 4C0000 4C7FFF,LU 4D0000 4D03FF,TR 4B8000 4BFFFF,IE 4CA000 4CAFFF,SK 505C00 505FFF,SI 506C00 506FFF,HR 501C00 501FFF,LT 503C00 503FFF,UA 508000 50FFFF,RU 100000 1FFFFF,JP 840000 87FFFF,KR 718000 71FFFF,TW 899000 8993FF,CN 780000 7BFFFF,IN 800000 83FFFF,SG 768000 76FFFF,MY 750000 757FFF,TH 880000 887FFF,VN 888000 88FFFF,ID 8A0000 8A7FFF,PH 758000 75FFFF,AU 7C0000 7FFFFF,NZ C80000 C87FFF,BR E40000 E7FFFF,AR E00000 E3FFFF,CL E80000 E80FFF,CO 0AC000 0ACFFF,MX 0D0000 0D7FFF,IL 738000 73FFFF,SA 710000 717FFF,AE 896000 896FFF,QA 06A000 06A3FF,KW 706000 706FFF,EG 010000 017FFF,ZA 008000 00FFFF,PK 760000 767FFF,OM 70C000 70C3FF,JO 740000 747FFF,MA 020000 027FFF,DZ 0A0000 0A7FFF'.split(','))]
VIP = re.compile(r'(SAM|SPAR|EXEC|VENUS|AF[12]$|NAVY[12]$|MARINE)')
world_cache = {'t': 0, 'body': None}


def world():
    with lock:
        if time.time() - max(world_cache['t'], world_cache.get('try', 0)) > 60:
            world_cache['try'] = time.time()
            try:
                world_fetch()
            except Exception as e:
                print('軍機清單查詢失敗：', e)
        old = time.time() - world_cache['t']
        if not world_cache['body'] or old > 1800:  # 查不到時沿用最近一次的清單，最多 30 分鐘
            return None
        gm, n = world_cache['body']
        return json.dumps({'gm': [{**x, 'age': round(x['age'] + old)} for x in gm], 'n': n, 'old': round(old)}).encode()


def world_fetch():
    q = urllib.request.Request('https://api.adsb.lol/v2/mil', headers={'User-Agent': 'flight-simulator (personal, non-commercial)', 'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(q, timeout=20) as r:
        b = r.read()
    a = json.loads(gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b).get('ac') or []
    gm = []
    for x in a:
        p, ty, e = x if x.get('lat') is not None else x.get('lastPosition') or {}, x.get('t') or '', x.get('category') or ''
        if p.get('lat') is None or ty in ('TWR', 'GND', 'SERV') or e.startswith('C') or p.get('seen_pos', 0) > 1800:
            continue
        n, f = int(x['hex'].strip('~'), 16), (x.get('flight') or '').strip()
        gm.append({'f': '' if ty in JETS or VIP.match(f) else f, 't': ty, 'e': e, 'c': next((h[0] for h in HEXC if h[1] <= n <= h[2]), ''), 'lat': round(p['lat'], 3), 'lon': round(p['lon'], 3),
                   'alt': x.get('alt_baro', x.get('alt_geom', 0)), 'gs': round(x.get('gs', 0)), 'trk': round(x.get('track', x.get('true_heading', 0))),
                   'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': round(p.get('seen_pos', 0))})
    world_cache.update(t=time.time(), body=(gm, len(a)))


def trace(hexid, kind):
    q = urllib.request.Request(f'https://adsb.lol/data/traces/{hexid[-2:]}/trace_{kind}_{hexid}.json',
                               headers={'User-Agent': 'flight-simulator (personal, non-commercial)', 'Accept-Encoding': 'gzip', 'Referer': 'https://adsb.lol/'})
    with urllib.request.urlopen(q, timeout=20) as r:
        b = r.read()
    return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


photos = {}


def photo(reg):
    """客機照片的縮圖網址（Airport-Data.com 公開介面），每個機號只查一次。"""
    if reg not in photos:
        q = urllib.request.Request('https://airport-data.com/api/ac_thumb.json?n=1&r=' + reg, headers={'User-Agent': 'flight-simulator (personal, non-commercial)'})
        try:
            with urllib.request.urlopen(q, timeout=10) as r:
                d = (json.loads(r.read()).get('data') or [None])[0]
        except urllib.error.HTTPError as e:
            if e.code != 404:
                return b'{"busy":1}'
            d = None
        except (OSError, ValueError):
            return b'{"busy":1}'
        ok = d and all(str(d.get(k, '')).startswith('https://airport-data.com/') for k in ('image', 'link'))
        photos[reg] = json.dumps({'img': d['image'], 'link': d['link'], 'by': str(d.get('photographer') or '')[:80]} if ok else {}).encode()
    return photos[reg]


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?')[0] != '/live.json':
            return super().do_GET()
        m = re.search(r'[?&]trace=([0-9a-f]{6})&k=(full|recent)$', self.path)
        try:
            ph = re.search(r'[?&]photo=([A-Za-z0-9-]{4,8})$', self.path)
            b = photo(ph[1].upper()) if ph else trace(*m.groups()) if m else world() if self.path.endswith('?mil=1') else live()
        except Exception as e:
            print('航跡查詢失敗：', e)
            b = None
        self.send_response(200 if b else 502)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')  # 只有公開航班資料，讓直接開啟的網頁也能使用
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()
        self.wfile.write(b or b'{"error":"adsb.lol unavailable"}')

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()

    def end_headers(self):
        if self.path.split('?')[0] != '/live.json':
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    url = f'http://localhost:{PORT}/'
    try:
        s = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Handler, directory=ROOT))
    except OSError:
        print('模擬器已經在執行，直接打開網頁。')
        webbrowser.open(url)
        sys.exit()
    print('模擬器已啟動：' + url)
    print('使用期間請不要關閉這個視窗。要結束時按 Ctrl+C 或直接關閉。')
    if '--no-open' not in sys.argv:
        webbrowser.open(url)
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
