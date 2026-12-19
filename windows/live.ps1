# 開啟模擬器並轉接即時位置
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
. "$PSScriptRoot\common.ps1"
$root = Split-Path $PSScriptRoot -Parent
$py = Find-Python
if (-not $py) {
  Write-Host '即時位置需要 Python 3.9 以上。請執行安裝檔並選 Y，或到 https://www.python.org/downloads/ 安裝。' -ForegroundColor Yellow
  exit 1
}
$env:PYTHONUTF8 = '1'
& $py "$root\tools\live_server.py"
