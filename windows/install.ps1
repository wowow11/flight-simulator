# 台日航班模擬器：安裝程式。只寫入目前使用者的資料夾，不需要系統管理員權限。
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
. "$PSScriptRoot\common.ps1"
$src = Split-Path $PSScriptRoot -Parent
$dst = Join-Path $env:LOCALAPPDATA 'FlightSimulator'

function Last-Day($file) {
  if (-not (Test-Path $file)) { return '' }
  $m = [regex]::Matches([IO.File]::ReadAllText($file), '"(\d{4}-\d{2}-\d{2})":')
  if ($m.Count -eq 0) { return '' }
  return ($m | ForEach-Object { $_.Groups[1].Value } | Sort-Object | Select-Object -Last 1)
}
function New-Link($folder, $name, $target, $icon) {
  # 先用英文檔名建立再改名，避免非中文系統寫不出中文檔名
  $tmp = Join-Path $folder 'flightsim-tmp.lnk'
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($tmp)
  $s.TargetPath = $target; $s.WorkingDirectory = $dst; $s.IconLocation = $icon; $s.Save()
  Move-Item $tmp (Join-Path $folder "$name.lnk") -Force
}

try {
  Write-Host ''
  Write-Host '  台日航班模擬器 安裝程式' -ForegroundColor Cyan
  Write-Host "  安裝位置：$dst"
  Write-Host ''

  Write-Host '[1/3] 複製檔案…'
  if ($src -ne $dst) {
    New-Item -ItemType Directory -Force $dst | Out-Null
    $old = Last-Day "$dst\tracks\index.js"; $new = Last-Day "$src\tracks\index.js"
    foreach ($f in Get-ChildItem $src -Force) {
      if ($f.Name -in '.github', 'site.yml.txt', 'install-windows.bat', 'setup-github.bat', 'setup-cloudflare.bat', 'update-mac.command', 'tracks') { continue }
      # 已設定過的轉接站網址不要被空白的蓋掉
      if ($f.Name -eq 'live-url.js' -and (Test-Path "$dst\live-url.js") -and [IO.File]::ReadAllText($f.FullName) -notmatch "LIVE_URL='https") { continue }
      Copy-Item $f.FullName $dst -Recurse -Force
    }
    if ($old -and $old -ge $new) {
      Write-Host "      保留你已更新到 $old 的航跡"
    } else {
      Copy-Item "$src\tracks" $dst -Recurse -Force
    }
    Get-ChildItem $dst -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
  }

  Write-Host '[2/3] 建立捷徑…'
  $icon = "$dst\icon.ico"
  foreach ($d in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
    if (-not $d) { continue }
    New-Link $d '台日航班模擬器' "$dst\index.html" $icon
    New-Link $d '即時航班' "$dst\live-windows.bat" $icon
    New-Link $d '更新航班航跡' "$dst\update-windows.bat" $icon
  }

  Write-Host '[3/3] 檢查 Python（只有更新航跡時才需要）…'
  $py = Find-Python
  if ($py) {
    Write-Host "      已安裝：$py"
  } else {
    Write-Host '      沒有找到 Python 3.9 以上。不裝也能看模擬器，但無法更新航跡。' -ForegroundColor Yellow
    $a = Read-Host '      要現在從微軟 winget 安裝 Python 3.12 嗎？(Y/N)'
    if ($a -match '^[Yy]') {
      if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install -e --id Python.Python.3.12 --source winget --scope user
        if (Find-Python) { Write-Host '      Python 安裝完成' } else { Write-Host '      還是找不到 Python，請重新開機後再試，或到 python.org 手動安裝。' -ForegroundColor Yellow }
      } else {
        Write-Host '      這台電腦沒有 winget，已開啟 Python 官網，請下載安裝。' -ForegroundColor Yellow
        Start-Process 'https://www.python.org/downloads/'
      }
    }
  }

  Write-Host ''
  Write-Host '  安裝完成！桌面有「台日航班模擬器」「即時航班」「更新航班航跡」三個捷徑。' -ForegroundColor Green
  Start-Process "$dst\index.html"
} catch {
  Write-Host ''
  Write-Host "  安裝沒有完成：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  請把這個畫面截圖回報。'
  exit 1
}
