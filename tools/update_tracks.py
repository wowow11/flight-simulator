#!/usr/bin/env python3
"""從 adsb.lol 的公開 ADS-B 紀錄（ODbL 1.0）更新 tracks/。只用 Python 標準函式庫。

用法：python3 tools/update_tracks.py            補齊最近幾天缺少的日期
      python3 tools/update_tracks.py 2026-12-17 重新產生指定日期（台灣時間）
"""
import gzip, http.client, io, json, math, os, re, sys, tarfile, time, urllib.error, urllib.request
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tracks')
LOOKBACK = 6  # 每次至少往前檢查幾天；資料庫偶爾會晚一兩天上傳
MAXDAYS = 31  # 很久沒更新時，最多往前補幾天
PREFIX = {'ANA': 'NH', 'JAL': 'JL', 'CAL': 'CI', 'EVA': 'BR', 'APJ': 'MM', 'TTW': 'IT'}
AIRPORT = {'TSA': (121.552, 25.07), 'TPE': (121.233, 25.08), 'HND': (139.781, 35.549)}
# 航班：起、迄、表定起飛（台灣時間，分鐘；同一天有兩班同名時用來挑選）
ROUTE = {}
for names, a, b in (('NH851:500 NH853:705 JL97:460 JL99:1030 CI221:795 CI223:415 BR189:565 BR191:675', 'HND', 'TSA'),
                    ('NH852:810 NH854:1010 JL96:550 JL98:935 CI220:540 CI222:1105 BR190:990 BR192:435', 'TSA', 'HND'),
                    ('MM859:285 IT217:240', 'HND', 'TPE'), ('MM860:1255 IT216:10', 'TPE', 'HND')):
    for x in names.split():
        n, m = x.split(':')
        ROUTE[n] = (a, b, int(m))
TYPES = {'B788': '788', 'B789': '789', 'B78X': '781', 'A333': '333', 'A320': '320', 'A20N': '32N', 'A321': '321', 'A21N': '21N',
         'A359': '359', 'A35K': '35K', 'B77W': '77W', 'B772': '772', 'B763': '763', 'B738': '738', 'A339': '339'}


def name(c):
    m = re.match(r'([A-Z]{3})0*(\d+)\s*$', c)
    return PREFIX.get(m[1], '?') + m[2] if m else 'x'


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
        files = []
        try:
            with tarfile.open(fileobj=io.BufferedReader(Parts(base), 1 << 20), mode='r|') as t:
                for m in t:
                    if m.isfile() and re.search(r'trace_full_(8[4-7]|899)', m.name):
                        files.append(t.extractfile(m).read())
        except urllib.error.HTTPError as e:
            if e.code != 404:
                print('  下載失敗：', e)
        except (OSError, tarfile.TarError, http.client.HTTPException) as e:
            print('  下載失敗：', e)
            files = []  # 只下載到一半的資料不使用
        if len(files) > 300:
            return parse(files)
    return None


def parse(files):
    out = {}
    for raw in files:
        try:
            j = json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)
        except (OSError, ValueError):
            continue
        pts, hit, cs = [], False, None
        for p in j['trace']:
            x = p[8] if len(p) > 8 else None
            if isinstance(x, dict) and x.get('flight'):
                cs = name(x['flight'])
                hit = hit or cs in ROUTE
            pts.append((j['timestamp'] + p[0], p[2], p[1], p[3], p[4] or 0, cs))
        if hit:
            out[j['icao']] = (j.get('r'), j.get('t'), pts)
    return out


def km(a, b):
    return math.hypot((a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1]) * 111.2


def legs(P, A, B):
    """在一架飛機、同一航班號的點裡找出 A→B 的航段（含地面滑行）。"""
    i = 0
    while i < len(P):
        while i < len(P) and not (not P[i][5] and km(P[i][1:3], AIRPORT[A]) < 12 and (P[i][3] or 0) < 4000):
            i += 1
        if i >= len(P):
            return
        e = None
        for k in range(i + 1, len(P)):
            if P[k][0] - P[i][0] > 6.5 * 3600:
                break
            alt = P[k][3] if P[k][3] is not None else 9e9
            if P[k][0] - P[i][0] > 4000 and km(P[k][1:3], AIRPORT[B]) < 9 and (
                    P[k][5] or (alt < 900 and (k + 1 == len(P) or P[k + 1][0] - P[k][0] > 240))):
                e = k
                break
        if e is None:
            i += 1
            continue
        s, land = i, e
        while s > 0 and P[s - 1][5] and P[s][0] - P[s - 1][0] < 600 and P[i][0] - P[s - 1][0] < 2400:
            s -= 1
        while e + 1 < len(P) and P[e + 1][5] and P[e + 1][0] - P[e][0] < 300 and P[e + 1][0] - P[land][0] < 1500:
            e += 1
        yield P[i][0], P[s:e + 1]
        i = land + 1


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
    """產生台灣時間某一天起飛的所有航班；需要前一個與當天兩個 UTC 日。"""
    x, y = load(day - timedelta(1)), load(day)
    if x is None or y is None:
        return None
    base = datetime(day.year, day.month, day.day, tzinfo=timezone(timedelta(hours=8))).timestamp()
    out = {}
    for n, (A, B, sch) in ROUTE.items():
        best = None
        for h in x.keys() | y.keys():
            pts = (x[h][2] if h in x else []) + (y[h][2] if h in y else [])
            reg, typ = (y.get(h) or x.get(h))[:2]
            P = sorted({p[0]: (p[0], p[1], p[2], 0 if p[3] == 'ground' else p[3], p[4], p[3] == 'ground')
                        for p in pts if p[5] == n}.values(), key=lambda p: p[0])
            for off, L in legs(P, A, B):
                m = (off - base) / 60
                if 0 <= m < 1440 and (best is None or abs(m - sch) < best[0]):
                    best = (abs(m - sch), reg, typ, L)
        if best:
            p = simplify(best[3], A, B, base)
            if p:
                out[n] = {'a': A, 'b': B, 'ty': TYPES.get(best[2], best[2] or '?'), 'reg': best[1] or '', 'p': p}
    return out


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
    ix, cache = read_index(), {}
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
        if not v or len(v) < 3:
            print(d, '資料還沒上傳或不完整，下次再試')
            continue
        f = d.isoformat()
        open(os.path.join(ROOT, f + '.js'), 'w', encoding='utf-8').write(dump([(f, v)]))
        ix[f] = f
        write_index(ix)
        print(d, '完成，', len(v), '班')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('已中止。')
