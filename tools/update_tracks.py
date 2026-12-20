#!/usr/bin/env python3
"""從 adsb.lol 的公開 ADS-B 紀錄（ODbL 1.0）更新 tracks/。只用 Python 標準函式庫。

用法：python3 tools/update_tracks.py            補齊最近幾天缺少的日期
      python3 tools/update_tracks.py 2026-12-17 重新產生指定日期（台灣時間）
"""
import gzip, http.client, io, json, math, os, re, sys, tarfile, time, urllib.error, urllib.request
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tracks')
LOOKBACK = 6    # 每次至少往前檢查幾天；資料庫偶爾會晚一兩天上傳
MAXDAYS = 31    # 很久沒更新時，最多往前補幾天
KEEPDAYS = 150  # 網站保留幾天的航跡
# 呼號 → 航空公司代碼（只收客運）
PREFIX = {'ANA': 'NH', 'JAL': 'JL', 'CAL': 'CI', 'EVA': 'BR', 'APJ': 'MM', 'TTW': 'IT', 'SJX': 'JX', 'JJP': 'GK', 'JTA': 'NU', 'TGW': 'TR',
          'CPA': 'CX', 'AXM': 'AK', 'XAX': 'D7', 'AIQ': 'FD', 'TVJ': 'VZ', 'TLM': 'SL', 'UIA': 'B7', 'MDA': 'AE'}
TW = {'TSA': (121.552, 25.07), 'TPE': (121.233, 25.08), 'KHH': (120.35, 22.577), 'RMQ': (120.621, 24.265), 'TNN': (120.206, 22.95), 'HUN': (121.618, 24.023)}
JP = {'HND': (139.781, 35.549), 'NRT': (140.386, 35.765), 'KIX': (135.244, 34.427), 'UKB': (135.224, 34.633), 'NGO': (136.805, 34.858), 'FUK': (130.451, 33.585),
      'OKA': (127.646, 26.196), 'CTS': (141.692, 42.775), 'SDJ': (140.917, 38.14), 'HIJ': (132.919, 34.436), 'OKJ': (133.855, 34.757), 'KMJ': (130.855, 32.837),
      'KOJ': (130.719, 31.803), 'KMI': (131.449, 31.877), 'TAK': (134.016, 34.214), 'MYJ': (132.7, 33.827), 'KCZ': (133.669, 33.546), 'HKD': (140.822, 41.77),
      'AKJ': (142.447, 43.671), 'KMQ': (136.407, 36.395), 'TOY': (137.188, 36.648), 'KIJ': (139.121, 37.956), 'AOJ': (140.691, 40.735), 'HNA': (141.135, 39.429),
      'AXT': (140.219, 39.616), 'GAJ': (140.371, 38.412), 'FSZ': (138.189, 34.796), 'IBR': (140.415, 36.181), 'ISG': (124.245, 24.396), 'SHI': (125.145, 24.827),
      'KKJ': (131.035, 33.846), 'OIT': (131.737, 33.479), 'NGS': (129.914, 32.917), 'HSG': (130.302, 33.15), 'YGJ': (133.236, 35.492), 'TKS': (134.607, 34.133)}
AIRPORT = {**TW, **JP}
TYPES = {'B788': '788', 'B789': '789', 'B78X': '781', 'A333': '333', 'A320': '320', 'A20N': '32N', 'A321': '321', 'A21N': '21N',
         'A359': '359', 'A35K': '35K', 'B77W': '77W', 'B772': '772', 'B763': '763', 'B738': '738', 'A339': '339', 'A332': '332', 'B38M': '38M', 'B773': '773', 'B739': '739'}
FREIGHT = {'B77L', 'B748', 'MD11'}  # 貨機
TWIN = [{'TPE', 'TSA'}, {'KHH', 'TNN'}, {'KIX', 'UKB'}]  # 相鄰機場，訊號中斷時容易誤判
HEX = re.compile(r'trace_full_(8[4-8]|899|7[1568])')  # 日本、台灣、泰國、韓國、馬來西亞、新加坡、香港註冊
ALWAYS = re.compile(r'^(CAL|EVA|SJX|TTW|APJ|JJP|MDA|UIA)\d')


def kind(typ, no):
    """機型代碼；資料庫裡的舊機號偶爾對到已退役的機型，這種情況標成不明。"""
    t = TYPES.get(typ, '?')
    return '?' if t == '773' and no[:2] != 'CX' or t == '739' and no[:2] != 'SL' else t


def name(c):
    m = re.match(r'([A-Z]{3})0*(\d{1,4})$', (c or '').strip())
    if not m or m[1] not in PREFIX or (m[1] in ('CAL', 'EVA') and int(m[2]) >= 5000):  # 5000 以上為貨機
        return None
    k = int(m[2])
    if m[1] in ('ANA', 'JAL') and k >= 6000 or m[1] == 'EVA' and 600 <= k < 700 or m[1] == 'CPA' and k < 100:  # 貨運班號
        return None
    return PREFIX[m[1]] + str(k)


class Parts(io.RawIOBase):
    """把分割的壓縮檔接成一條串流，邊下載邊讀；斷線時從中斷處續傳。"""

    def __init__(self, base):
        self.urls = [f'{base}.{x}' for x in ('aa', 'ab', 'ac', 'ad')]
        self.n, self.pos, self.r, self.size, self.total, self.shown = 0, 0, None, None, 0, 0
        self.open()

    def open(self):
        q = urllib.request.Request(self.urls[self.n], headers={'User-Agent': 'flight-simulator', 'Range': f'bytes={self.pos}-'})
        self.r = urllib.request.urlopen(q, timeout=60)
        if self.pos and self.r.status != 206:
            raise OSError('伺服器不支援續傳')
        self.size = self.pos + int(self.r.headers['Content-Length'])

    def readable(self):
        return True

    def readinto(self, buf):
        tries = 0
        while True:
            try:
                if self.r is None:
                    self.open()
                data = self.r.read(len(buf))
                if not data and self.pos < self.size:
                    raise OSError('連線中斷')
            except urllib.error.HTTPError as e:
                if e.code == 404 and self.n:
                    return 0  # 沒有下一個分割檔
                raise
            except (OSError, http.client.HTTPException):
                tries += 1
                if tries > 5:
                    raise
                self.r = None
                time.sleep(3 * tries)
                continue
            if data:
                buf[:len(data)] = data
                self.pos += len(data)
                self.total += len(data)
                if self.total - self.shown > 5e8:
                    self.shown = self.total
                    print(f'  已讀取 {self.total / 1e9:.1f} GB', flush=True)
                return len(data)
            self.n += 1
            if self.n >= len(self.urls):
                return 0
            self.pos, self.r = 0, None


def fetch(d):
    """下載一個 UTC 日，只留日本與台灣註冊的飛機，回傳飛過指定航班的機身。沒有資料時回傳 None。"""
    s = d.strftime('%Y.%m.%d')
    for kind in ('prod', 'staging'):
        base = (f'https://github.com/adsblol/globe_history_{d.year}/releases/download/'
                f'v{s}-planes-readsb-{kind}-0/v{s}-planes-readsb-{kind}-0.tar')
        n, out, known = 0, {}, known_calls()
        try:
            with tarfile.open(fileobj=io.BufferedReader(Parts(base), 1 << 20), mode='r|') as t:
                for m in t:
                    if m.isfile() and HEX.search(m.name):
                        n += 1
                        r = parse(t.extractfile(m).read(), known)
                        if r:
                            out[r[0]] = r[1]
        except urllib.error.HTTPError as e:
            if e.code != 404:
                print('  下載失敗：', e)
        except (OSError, tarfile.TarError, http.client.HTTPException) as e:
            print('  下載失敗：', e)
            n = 0  # 只下載到一半的資料不使用
        if n > 1500:
            return out
    return None


def known_calls():
    """已知的台日航班呼號（日航、全日空等當天沒飛到台灣上空的那半段也要保留）。"""
    try:
        t = open(os.path.join(ROOT, 'flights.js'), encoding='utf-8').read()
        back = {v: k for k, v in PREFIX.items()}
        return {back[x[0][:2]] + x[0][2:] for x in json.loads(t[t.index('['):t.rindex(']') + 1])}
    except (OSError, ValueError, KeyError):
        return set()


def parse(raw, known):
    try:
        j = json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)
    except (OSError, ValueError):
        return None
    pts, keep, cs, t0 = [], False, None, j['timestamp']
    for p in j['trace']:
        x = p[8] if len(p) > 8 else None
        if isinstance(x, dict) and x.get('flight'):
            cs = x['flight'].strip()
            keep = keep or bool(ALWAYS.match(cs)) or re.sub(r'^([A-Z]{3})0+', r'\1', cs) in known
        o, a = p[2], p[1]
        keep = keep or (119.9 < o < 122.3 and 21.8 < a < 25.6)
        if 115 < o < 150 and 18 < a < 48:
            pts.append((t0 + p[0], o, a, p[3], p[4] or 0, cs))
    return (j['icao'], (j.get('r'), j.get('t'), pts)) if keep and len(pts) > 20 else None


def km(a, b):
    return math.hypot((a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1]) * 111.2


def visits(P):
    """依時間列出飛機低空或在地面出現過的機場：[機場, 起始索引, 結束索引]。"""
    out = []
    for i, p in enumerate(P):
        if not (p[5] or (p[3] is not None and p[3] < 4500)):
            continue
        near = min(AIRPORT, key=lambda k: abs(AIRPORT[k][0] - p[1]) + abs(AIRPORT[k][1] - p[2]))
        if near == 'UKB' and not p[5] and km(p[1:3], AIRPORT['UKB']) > 8:
            near = 'KIX'  # 關西的進場航線會繞過神戶外海
        if km(p[1:3], AIRPORT[near]) > (6 if p[5] else 26 if near == 'KIX' else 15):
            continue
        if out and P[i][0] - P[out[-1][2]][0] < 600 and (out[-1][0] == near or not p[5] and km(p[1:3], AIRPORT[out[-1][0]]) < 15):
            out[-1][2] = i
            if p[5]:
                out[-1][0] = near  # 在地面時才最準
        else:
            out.append([near, i, i])
    # 空中路過隔壁機場（松山/桃園、關西/神戶）：以前後在地面出現的機場為準
    air = lambda v: not any(P[i][5] for i in range(v[1], v[2] + 1))
    k = 0
    while k + 1 < len(out):
        x, y = out[k], out[k + 1]
        if x[0] != y[0] and km(AIRPORT[x[0]], AIRPORT[y[0]]) < 40 and P[y[1]][0] - P[x[2]][0] < 1500 and air(x) != air(y):
            out[k:k + 2] = [[y[0] if air(x) else x[0], x[1], y[2]]]
        else:
            k += 1
    return out


def legs(P):
    """找出台灣與日本之間的航段，回傳 (航班號, 起, 迄, 起飛時間, 點)。"""
    v = visits(P)
    for x, y in zip(v, v[1:]):
        if (x[0] in TW) == (y[0] in TW) or not 2400 < P[y[1]][0] - P[x[2]][0] < 6 * 3600:
            continue
        names = {}
        for p in P[x[2]:y[1] + 1]:
            names[p[6]] = names.get(p[6], 0) + 1
        n = name(max(names, key=names.get))
        if not n:
            continue
        g = [i for i in range(x[1], x[2] + 1) if P[i][5]]
        i = g[-1] if g else x[1]
        s = i
        while s > x[1] and P[s - 1][5] and P[i][0] - P[s - 1][0] < 2400:
            s -= 1
        e = y[1]
        near = AIRPORT[y[0]]
        if e > x[2] + 1 and P[e][0] - P[e - 1][0] > 900 and not P[e - 1][5]:
            # 進場最後一段收不到訊號、之後才在地面出現：由最後位置推算落地
            q, d = P[e - 1], km(P[e - 1][1:3], near)
            if d < 75 and (q[3] or 0) < 12000:
                yield n, x[0], y[0], P[i][0], P[s:e] + [(q[0] + d / 330 * 3600, near[0], near[1], 0, 130, True, q[6])]
                continue
        land = next((i for i in range(y[1], y[2] + 1) if P[i][5]), y[2])
        while e < y[2] and P[e + 1][0] - P[e][0] < 300 and P[e + 1][0] - P[land][0] < 1500 and not (P[e][5] and not P[e + 1][5]):
            e += 1
        Q, a, q = P[s:e + 1], P[s], P[e]
        d = km(q[1:3], near)
        if not q[5] and d > 4:  # 最後一段沒有訊號，推算落地
            Q = Q + [(q[0] + d / 300 * 3600, near[0], near[1], 0, 130, True, q[6])]
        home = AIRPORT[x[0]]
        d = km(a[1:3], home)
        if not a[5] and d > 4:  # 起飛後一段時間才收到訊號，推算起飛
            Q = [(a[0] - d / 330 * 3600, home[0], home[1], 0, 130, True, a[6])] + Q
        yield n, x[0], y[0], Q[0][0] if Q[0] is not a else P[i][0], Q


def simplify(P, A, B, base):
    a = 0
    while a + 1 < len(P) and P[a + 1][5] and km(P[a][1:3], P[a + 1][1:3]) < .015:
        a += 1
    b = len(P) - 1
    while b > a and P[b][5] and P[b - 1][5] and km(P[b][1:3], P[b - 1][1:3]) < .015:
        b -= 1
    Q, last = [], 0
    for p in P[a:b + 1]:
        alt = p[3] if p[3] is not None else last
        if Q and km(p[1:3], Q[-1][1:3]) / max(1, p[0] - Q[-1][0]) * 3600 > 1500:
            continue  # 跳點
        last = alt
        Q.append([p[0], p[1], p[2], max(0, alt), p[4] * 1.852, p[5]])
    if len(Q) < 10:
        return None

    def extend(i, order, sec):  # 地面收不到訊號時，沿航向補上跑道端
        q = next((Q[j] for j in order if km(Q[j][1:3], Q[i][1:3]) > .8), None)
        if q is None:
            return None
        k = 2.2 / km(Q[i][1:3], q[1:3])
        return [Q[i][0] + sec, Q[i][1] + (Q[i][1] - q[1]) * k, Q[i][2] + (Q[i][2] - q[2]) * k, 0, 200, True]
    if not Q[0][5]:
        x = extend(0, range(1, len(Q)), -35)
        Q = [x] + Q if x else Q
    if not Q[-1][5]:
        x = extend(-1, range(len(Q) - 2, -1, -1), 40)
        Q = Q + [x] if x else Q
    keep = {0, len(Q) - 1}
    for i in range(len(Q) - 1):
        if Q[i + 1][0] - Q[i][0] > 300 or Q[i][5] != Q[i + 1][5]:
            keep |= {i, i + 1}
    ks = sorted(keep)
    stack = list(zip(ks, ks[1:]))
    while stack:
        a, b = stack.pop()
        worst, m = 1, None
        for i in range(a + 1, b):
            u = (Q[i][0] - Q[a][0]) / ((Q[b][0] - Q[a][0]) or 1)
            x, y, z = (Q[a][n] + (Q[b][n] - Q[a][n]) * u for n in (1, 2, 3))
            near = min(km(Q[i][1:3], AIRPORT[A]), km(Q[i][1:3], AIRPORT[B]))
            tol = .03 if Q[i][5] else min(.05 + near * .006, .8)
            er = max(km((x, y), Q[i][1:3]) / tol, abs(z - Q[i][3]) / (120 if near < 40 else 300))
            if er > worst:
                worst, m = er, i
        if m is not None:
            keep.add(m)
            stack += [(a, m), (m, b)]
    return [[round((Q[i][0] - base) / 60, 2), round(Q[i][1], 4), round(Q[i][2], 4),
             int(round(Q[i][3] / 25) * 25), int(round(Q[i][4])), int(Q[i][5])] for i in sorted(keep)]


def build(day, load):
    """產生台灣時間某一天起飛的所有台日航班；需要前一個與當天兩個 UTC 日。"""
    x, y = load(day - timedelta(1)), load(day)
    if x is None or y is None:
        return None
    base = datetime(day.year, day.month, day.day, tzinfo=timezone(timedelta(hours=8))).timestamp()
    out = {}
    for h in x.keys() | y.keys():
        pts = [p for p in (x[h][2] if h in x else []) + (y[h][2] if h in y else []) if base - 3600 < p[0] < base + 86400 + 6 * 3600]
        if not pts:
            continue
        reg, typ = (y.get(h) or x.get(h))[:2]
        if typ in FREIGHT:
            continue
        P = sorted({p[0]: (p[0], p[1], p[2], 0 if p[3] == 'ground' else p[3], p[4], p[3] == 'ground', p[5]) for p in pts}.values(), key=lambda p: p[0])
        for n, A, B, off, L in legs(P):
            if not 0 <= (off - base) / 60 < 1440:
                continue
            p = simplify(L, A, B, base)
            if p and (n not in out or len(p) > len(out[n]['p'])):
                out[n] = {'a': A, 'b': B, 'ty': kind(typ, n), 'reg': reg or '', 'p': p}
    return dict(sorted(out.items()))


def summary():
    """由 tracks/ 產生歷史索引 history.js 與航班清單 flights.js。"""
    ix, rows = read_index(), []
    for f in sorted(set(ix.values())):
        for m in re.finditer(r"TRK\['(.+?)'\]=(.*);\n", open(os.path.join(ROOT, f + '.js'), encoding='utf-8').read()):
            if ix.get(m[1]) != f:
                continue
            for n, k in json.loads(m[2]).items():
                air = [p for p in k['p'] if not p[5]]
                if air:
                    rows.append([m[1], n, k['reg'], k['ty'], k['a'], k['b'], round(air[0][0]), round(air[-1][0])])
    # 同一航班偶爾被判到隔壁機場時，改回平常的那一座
    pair = {}
    for r in rows:
        pair.setdefault(r[1], []).append((r[4], r[5]))
    for r in rows:
        v = pair[r[1]]
        top = max(set(v), key=v.count)
        if v.count(top) >= .6 * len(v):
            for i in (0, 1):
                if r[4 + i] != top[i] and any({r[4 + i], top[i]} == t for t in TWIN):
                    r[4 + i] = top[i]
    rows = [r for r in rows if 0 < r[7] - r[6] < 420]
    rows.sort(key=lambda r: (r[0], r[6]))
    open(os.path.join(ROOT, 'history.js'), 'w', encoding='utf-8').write(
        '// [日期, 航班, 機號, 機型, 起, 迄, 起飛, 落地]（台灣時間當日分鐘）；adsb.lol，ODbL 1.0\nwindow.HIST=[\n' +
        ',\n'.join(json.dumps(r, separators=(',', ':')) for r in rows) + '];\n')
    last = max(ix) if ix else ''
    since = (date.fromisoformat(last) - timedelta(20)).isoformat() if last else ''
    by = {}
    for r in rows:
        if r[0] > since:
            by.setdefault(r[1], []).append(r)
    out = []
    for n, v in by.items():
        if len(v) < 2:
            continue
        pair = max({(r[4], r[5]) for r in v}, key=lambda q: sum((r[4], r[5]) == q for r in v))
        v = [r for r in v if (r[4], r[5]) == pair]
        med = lambda i: sorted(r[i] for r in v)[len(v) // 2]
        ty = max({r[3] for r in v}, key=lambda q: (q != '?', sum(r[3] == q for r in v)))
        dow = sum(1 << d for d in {date.fromisoformat(r[0]).weekday() for r in v})
        out.append([n, *pair, ty, med(6), med(7), dow, len(v)])
    out.sort(key=lambda r: (r[0][:2], int(r[0][2:])))
    open(os.path.join(ROOT, 'flights.js'), 'w', encoding='utf-8').write(
        '// 近三週出現過的台日航班：[航班, 起, 迄, 機型, 起飛中位數, 落地中位數（台灣時間分鐘）, 星期（位元，週一起）, 次數]\nwindow.FLT=[\n' +
        ',\n'.join(json.dumps(r, separators=(',', ':')) for r in out) + '];\n')
    return len(rows), len(out)


def prune(ix):
    """刪除太舊的航跡，避免網站越來越大。"""
    if not ix:
        return
    old = (date.fromisoformat(max(ix)) - timedelta(KEEPDAYS)).isoformat()
    for d in [d for d in ix if d < old]:
        f = ix.pop(d)
        if f not in ix.values():
            try:
                os.remove(os.path.join(ROOT, f + '.js'))
            except OSError:
                pass


def dump(days):
    return '// adsb.lol 公開 ADS-B 紀錄，已挑選航班並簡化；以 ODbL 1.0 提供\n' + ''.join(
        f"TRK['{d}']={json.dumps(v, separators=(',', ':'), ensure_ascii=False)};\n" for d, v in days)


def read_index():
    try:
        t = open(os.path.join(ROOT, 'index.js'), encoding='utf-8').read()
        return json.loads(t[t.index('{', t.index('DAYS=')):t.rindex('}') + 1])
    except FileNotFoundError:
        return {}  # 清單存在但讀不懂時讓程式停下，避免蓋掉歷史日期


def write_index(ix):
    body = ',\n'.join(f'"{k}":"{ix[k]}"' for k in sorted(ix))
    open(os.path.join(ROOT, 'index.js'), 'w', encoding='utf-8').write(
        '// 日期（台灣時間）→ 檔名\nwindow.TRK={};window.DAYS={\n' + body + '};\n')


def main():
    os.makedirs(ROOT, exist_ok=True)
    ix, cache, done = read_index(), {}, 0
    if len(sys.argv) > 1:
        want = [date.fromisoformat(a) for a in sys.argv[1:]]
    else:
        today = datetime.now(timezone.utc).date()
        n = LOOKBACK
        if ix:  # 從清單最後一天接著補
            n = min(MAXDAYS, max(n, (today - date.fromisoformat(max(ix))).days))
        want = [today - timedelta(i) for i in range(n, 0, -1)]
        want = [d for d in want if d.isoformat() not in ix]
        if not want:
            print('已經是最新，沒有缺少的日期。')
        else:
            print(f'要檢查 {len(want)} 天。每天約下載 3.6 GB，但不會存到硬碟。按 Ctrl+C 可以中止，已完成的日期會保留。')

    def load(d):
        if d not in cache:
            print('下載', d, flush=True)
            cache[d] = fetch(d)
        return cache[d]
    for d in want:
        v = build(d, load)
        for k in [k for k in cache if k < d]:
            del cache[k]
        if not v or len(v) < 60:
            print(d, '資料還沒上傳或不完整，下次再試')
            continue
        f = d.isoformat()
        open(os.path.join(ROOT, f + '.js'), 'w', encoding='utf-8').write(dump([(f, v)]))
        ix[f] = f
        prune(ix)
        write_index(ix)
        print(d, '完成，', len(v), '班', flush=True)
        done += 1

    for f in os.listdir(ROOT):  # 清掉清單已經不用的航跡檔
        if re.match(r'\d{4}-\d\d-\d\d[\d_-]*\.js$', f) and f[:-3] not in ix.values() and ix:
            os.remove(os.path.join(ROOT, f))
    print('歷史索引：%d 筆，航班清單：%d 個' % summary())


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('已中止。')
