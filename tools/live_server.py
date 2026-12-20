#!/usr/bin/env python3
"""在自己的電腦開啟模擬器，並轉接 adsb.lol 的即時位置。只用 Python 標準函式庫，只有這台電腦連得到。"""
import functools, gzip, http.server, json, os, re, sys, threading, time, urllib.request, webbrowser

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


def want(c):
    m = re.match(r'([A-Z]{3})0*(\d+)\s*$', c or '')
    return bool(m) and PRE.get(m[1], '?') + m[2] in KNOWN


lock, cache = threading.Lock(), {'t': 0, 'body': b''}


def query(p):
    q = urllib.request.Request('https://api.adsb.lol/v2/lat/%s/lon/%s/dist/250' % p,
                               headers={'User-Agent': 'flight-simulator (personal, non-commercial)'})
    with urllib.request.urlopen(q, timeout=12) as r:
        return json.load(r).get('ac') or []


def live():
    with lock:
        if time.time() - cache['t'] > TTL:
            out, fail = {}, 0
            for p in POINTS:
                try:
                    for x in query(p):
                        if want(x.get('flight')) and x.get('lat') is not None:
                            age = x.get('seen_pos', 0)
                            if x['hex'] not in out or age < out[x['hex']]['age']:
                                out[x['hex']] = {'h': x['hex'], 'f': x['flight'].strip(), 'r': x.get('r', ''), 't': x.get('t', ''), 'lat': x['lat'], 'lon': x['lon'],
                                                 'alt': x.get('alt_baro', 0), 'gs': x.get('gs', 0), 'trk': x.get('track', x.get('true_heading')),
                                                 'vr': x.get('baro_rate', x.get('geom_rate', 0)), 'age': age}
                except Exception as e:
                    fail += 1
                    print('查詢失敗：', e)
            if fail == len(POINTS):
                return None
            cache.update(t=time.time(), body=json.dumps({'ac': list(out.values())}).encode())
        return cache['body']


def trace(hexid, kind):
    q = urllib.request.Request(f'https://adsb.lol/data/traces/{hexid[-2:]}/trace_{kind}_{hexid}.json',
                               headers={'User-Agent': 'flight-simulator (personal, non-commercial)', 'Accept-Encoding': 'gzip', 'Referer': 'https://adsb.lol/'})
    with urllib.request.urlopen(q, timeout=20) as r:
        b = r.read()
    return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?')[0] != '/live.json':
            return super().do_GET()
        m = re.search(r'[?&]trace=([0-9a-f]{6})&k=(full|recent)$', self.path)
        try:
            b = trace(*m.groups()) if m else live()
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
