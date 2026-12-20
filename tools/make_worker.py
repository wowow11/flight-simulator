#!/usr/bin/env python3
"""把 tracks/flights.js 的航班清單寫進 worker.js。"""
import os, re
from live_server import KNOWN, PRE, ROOT
back = {v: k for k, v in PRE.items()}
calls = ' '.join(sorted(back[n[:2]] + n[2:] for n in KNOWN if n[:2] in back))
p = os.path.join(ROOT, 'worker.js')
s = open(p, encoding='utf-8').read()
s = re.sub(r"(// <calls>\n).*?(// </calls>)", lambda m: m[1] + "const CALLS = new Set('" + calls + "'.split(' '));\n" + m[2], s, flags=re.S)
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print(len(KNOWN), '個航班')
