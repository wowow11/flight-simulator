# 一鍵設定手機用的即時資料轉接站（Cloudflare Workers 免費方案），並更新 GitHub 網站
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
$root = Split-Path $PSScriptRoot -Parent
$work = Join-Path ([IO.Path]::GetTempPath()) ('flightlive-' + [guid]::NewGuid().ToString('N'))
$script:npx = $null

function Find-Npx {
  # wrangler 需要 Node.js 22 以上
  $dirs = @()
  $c = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { $dirs += Split-Path $c.Source -Parent }
  $dirs += "$env:ProgramFiles\nodejs"
  foreach ($d in $dirs) {
    foreach ($n in 'npx.cmd', 'npx') {
      $x = Join-Path $d $n
      if (-not (Test-Path $x)) { continue }
      $node = if (Test-Path (Join-Path $d 'node.exe')) { Join-Path $d 'node.exe' } else { Join-Path $d 'node' }
      $v = ''; try { $v = (& $node -v) } catch { }
      if ("$v" -match '^v(\d+)' -and [int]$Matches[1] -ge 22) {
        $env:Path = $d + [IO.Path]::PathSeparator + $env:Path
        return $x
      }
    }
  }
  return $null
}
function Wrangler { & $script:npx --yes wrangler@4 @args }
function Wrangler-Text {
  $ErrorActionPreference = 'Continue'
  return ((& $script:npx --yes wrangler@4 @args 2> "$work\err.txt") -join "`n")
}

try {
  Write-Host ''
  Write-Host '  一鍵設定手機即時航班（Cloudflare 轉接站）' -ForegroundColor Cyan
  Write-Host ''
  if (-not (Test-Path "$root\worker.js")) { throw '找不到 worker.js。請從解壓縮後的資料夾執行。' }
  New-Item -ItemType Directory $work | Out-Null

  Write-Host '[1/5] 檢查 Node.js（Cloudflare 官方工具需要）…'
  $script:npx = Find-Npx
  if (-not $script:npx) {
    if ((Read-Host '      需要 Node.js 22 以上。要從微軟 winget 安裝嗎？(Y/N)') -notmatch '^[Yy]') { throw '沒有 Node.js 就無法自動設定。也可以照 README.md 的步驟在網頁上手動貼上 worker.js。' }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Start-Process 'https://nodejs.org/'; throw '這台電腦沒有 winget。已開啟官網，請安裝 Node.js LTS 後再執行一次。' }
    winget install -e --id OpenJS.NodeJS.LTS --source winget
    $script:npx = Find-Npx
    if (-not $script:npx) { throw 'Node.js 沒有安裝成功。請重新開機後再執行一次。' }
  }

  Write-Host '[2/5] 登入 Cloudflare…（第一次會先下載官方工具，約一兩分鐘）'
  $env:WRANGLER_SEND_METRICS = 'false'; $env:WRANGLER_HIDE_BANNER = 'true'
  Copy-Item "$root\worker.js" "$work\worker.js"
  Push-Location $work
  if ((Wrangler-Text whoami) -match 'not authenticated') {
    Write-Host '      接下來會開啟瀏覽器。還沒有帳號的話，先用 Email 免費註冊，並到信箱完成驗證。' -ForegroundColor Yellow
    Write-Host '      登入後按 Allow 允許，再回到這個視窗。密碼只在 Cloudflare 網頁輸入。' -ForegroundColor Yellow
    Wrangler login
    if ((Wrangler-Text whoami) -match 'not authenticated') { throw 'Cloudflare 登入沒有完成。' }
  }
  Write-Host '      已登入'

  Write-Host '[3/5] 建立轉接站…'
  Write-Host '      會在你的 Cloudflare 帳號建立（或更新）一個叫 flight-live 的 Worker。使用免費方案，不需要信用卡。'
  Write-Host '      知道網址的人都能查詢這個範圍的公開航班資料。'
  if ((Read-Host '      要繼續嗎？(Y/N)') -notmatch '^[Yy]') { throw '已取消，沒有建立任何東西。' }
  Write-Host '      如果問「register a workers.dev subdomain」，先按 Y；下一題再輸入英文名稱（只輸入名稱，不要加 y 或空格）。' -ForegroundColor Yellow
  # 航跡儲存空間（KV）：已經有就沿用
  function Kv-Id {
    $t = Wrangler-Text kv namespace list
    $m = [regex]::Match($t, '(?s)\[.*\]')
    if (-not $m.Success) { return '' }
    $hit = @($m.Value | ConvertFrom-Json | ForEach-Object { $_ }) | Where-Object { $_.title -eq 'flight-live-trail' } | Select-Object -First 1
    if ($hit) { return $hit.id } else { return '' }
  }
  $kv = Kv-Id
  if (-not $kv) {
    $made = Wrangler-Text kv namespace create flight-live-trail
    $kv = Kv-Id
    if (-not $kv) { $kv = [regex]::Match($made, '\b[0-9a-f]{32}\b').Value }
  }
  $toml = "name = `"flight-live`"`nmain = `"worker.js`"`ncompatibility_date = `"2025-10-01`"`nworkers_dev = true`n"
  $toml += "`n[triggers]`ncrons = [`"*/2 * * * *`"]`n"
  if ($kv) { $toml += "`n[[kv_namespaces]]`nbinding = `"KV`"`nid = `"$kv`"`n"; Write-Host '      航跡儲存空間：已準備好' }
  else {
    Write-Host '      航跡儲存空間沒有建立成功，改用暫存方式。原因：' -ForegroundColor Yellow
    if (Test-Path "$work\err.txt") { Write-Host ('      ' + ([IO.File]::ReadAllText("$work\err.txt")).Trim()) }
  }
  [IO.File]::WriteAllText("$work\wrangler.toml", $toml)
  $env:WRANGLER_OUTPUT_FILE_PATH = "$work\out.ndjson"
  Wrangler deploy
  if ($LASTEXITCODE -ne 0) { throw '建立失敗。最常見的原因是 Email 還沒驗證，請到信箱點驗證連結後再執行一次。' }
  $url = ''
  if (Test-Path "$work\out.ndjson") { $url = [regex]::Match([IO.File]::ReadAllText("$work\out.ndjson"), 'https://[A-Za-z0-9.-]+\.workers\.dev').Value }
  if (-not $url) {
    $url = (Read-Host '      請貼上剛才畫面顯示的 https://….workers.dev 網址').Trim().TrimEnd('/')
    if ($url -notmatch '^https://[A-Za-z0-9.-]+\.workers\.dev$') { throw '網址格式不對。' }
  }
  Write-Host "      網址：$url"

  Write-Host '[4/5] 測試轉接站…（第一次使用的新網址可能要等 5 到 10 分鐘，請不要關閉）'
  $ok = $false; $why = ''; $down = 0
  for ($i = 0; $i -lt 80; $i++) {
    try {
      $r = Invoke-RestMethod "$url/?t=$i" -TimeoutSec 30
      if ($null -ne $r.ac) { $ok = $true; break }
      $why = '回應內容不正確'
    } catch {
      $why = $_.Exception.Message; $body = "$($_.ErrorDetails.Message)"
      if (-not $body -and $_.Exception.Response) {
        try { $sr = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream()); $body = $sr.ReadToEnd(); $sr.Close() } catch { }
      }
      # 轉接站本身有回應，只是 adsb.lol 暫時沒給資料：試三次後就繼續，不影響安裝
      if ($body -match 'adsb\.lol unavailable') { $down++; $why = $body; if ($down -ge 3) { break } }
    }
    Write-Host '.' -NoNewline; Start-Sleep 8
  }
  Write-Host ''
  if (-not $ok -and $down -ge 3) {
    Write-Host '      轉接站正常，但資料來源 adsb.lol 暫時沒有回應，之後會自動恢復。先繼續更新網站。' -ForegroundColor Yellow
    Write-Host "      （診斷：$why）"
  } elseif (-not $ok) { throw "轉接站已建立，但測試沒有成功（$why）。請過 10 分鐘再執行一次，不用重新登入或取名。" }
  else {
  Write-Host "      成功，目前收到 $(@($r.ac).Count) 班的訊號"
  Write-Host '      檢查航跡記錄…'
  $st = $null
  for ($i = 0; $i -lt 10; $i++) {
    try { $st = Invoke-RestMethod "$url/?status=1&t=$i" -TimeoutSec 30; if ($null -ne $st.lastRecordSecondsAgo) { break } } catch { }
    try { Invoke-RestMethod "$url/?t=s$i" -TimeoutSec 30 | Out-Null } catch { }
    Start-Sleep 10
  }
  if ($st -and $null -ne $st.lastRecordSecondsAgo) { Write-Host "      航跡記錄正常（$($st.storage)）" }
  elseif (@($r.ac).Count -eq 0) { Write-Host '      目前沒有航班訊號，有航班起飛後會自動開始記錄。' }
  else { Write-Host "      航跡還沒開始記錄（$($st | ConvertTo-Json -Compress)）。請把這個畫面截圖回報，即時位置仍可使用。" -ForegroundColor Yellow }
  }

  $js = "// 即時資料轉接站網址；由 setup-cloudflare.bat 自動填入`nwindow.LIVE_URL='$url';`n"
  $utf8 = New-Object Text.UTF8Encoding $false
  [IO.File]::WriteAllText("$root\live-url.js", $js, $utf8)
  $inst = "$env:LOCALAPPDATA\FlightSimulator"
  if ((Test-Path $inst) -and (Test-Path "$inst\live-url.js")) { [IO.File]::WriteAllText("$inst\live-url.js", $js, $utf8) }
  Pop-Location

  Write-Host '[5/5] 更新你的 GitHub 網站，讓手機直接能用…'
  if (Test-Path "$root\.github") {
    & "$PSScriptRoot\github.ps1"
    if ($LASTEXITCODE -ne 0) { throw "轉接站已經好了，但 GitHub 網站沒有更新成功。可以再執行一次 setup-github.bat，或先在手機上貼這個網址：$url" }
    Write-Host ''
    Write-Host '  手機：重新打開網站，選「即時位置（ADS-B）」就會自動連上。' -ForegroundColor Green
  } else {
    Write-Host "  請在手機的模擬器貼上這個網址：$url" -ForegroundColor Green
  }
} catch {
  Write-Host ''
  Write-Host "  沒有完成：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  如果不是你自己取消的，請把這個畫面截圖回報。'
  exit 1
} finally {
  Set-Location $root
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
