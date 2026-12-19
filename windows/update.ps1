# 更新航跡：從上次的日期接著補
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
. "$PSScriptRoot\common.ps1"
$root = Split-Path $PSScriptRoot -Parent
$py = Find-Python
if (-not $py) {
  Write-Host '找不到 Python 3.9 以上。請再執行一次安裝檔並選 Y，或到 https://www.python.org/downloads/ 安裝。' -ForegroundColor Yellow
  exit 1
}
$env:PYTHONUTF8 = '1'
& $py "$root\tools\update_tracks.py"
if ($LASTEXITCODE -eq 0) { Write-Host '更新結束。請重新整理模擬器的頁面。' -ForegroundColor Green }
else { Write-Host '更新沒有完成，請把這個畫面截圖回報。' -ForegroundColor Red }
