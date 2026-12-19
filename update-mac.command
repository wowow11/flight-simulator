#!/bin/bash
cd "$(dirname "$0")"
python3 tools/update_tracks.py
read -n 1 -s -r -p "按任意鍵關閉"
