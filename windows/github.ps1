# 一鍵設定 GitHub 網站：建立儲存庫、開啟 Pages、上傳檔案、等待發布
# 重複執行時只更新程式，保留網站上自動累積的航跡
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$root = Split-Path $PSScriptRoot -Parent
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('flightsim-' + [guid]::NewGuid().ToString('N') + '.json')
$script:gh = $null

function Find-Gh {
  $c = Get-Command gh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  foreach ($p in "$env:ProgramFiles\GitHub CLI\gh.exe", "$env:LOCALAPPDATA\Programs\GitHub CLI\gh.exe") { if (Test-Path $p) { return $p } }
  return $null
}
# 執行 gh；回傳物件 ok / text
function Gh {
  $ErrorActionPreference = 'Continue'
  $err = "$tmp.err"
  $o = & $script:gh @args 2> $err
  $ok = $LASTEXITCODE -eq 0
  $e = ''; if (Test-Path $err) { $e = [IO.File]::ReadAllText($err) }
  return [pscustomobject]@{ ok = $ok; text = ($o -join "`n"); err = $e.Trim() }
}
function Api($method, $path, $body) {
  if ($null -ne $body) {
    [IO.File]::WriteAllText($tmp, (ConvertTo-Json $body -Depth 6 -Compress), (New-Object Text.UTF8Encoding $false))
    $r = Gh api -X $method $path --input $tmp
  } else { $r = Gh api -X $method $path }
  if (-not $r.ok) { throw "GitHub 回應錯誤（$method $path）：$($r.err) $($r.text)" }
  if ($r.text) { return ($r.text | ConvertFrom-Json) }
}

try {
  Write-Host ''
  Write-Host '  台日航班模擬器：一鍵設定 GitHub 網站' -ForegroundColor Cyan
  Write-Host ''
  if (-not (Test-Path (Join-Path $root '.github'))) { throw '找不到 .github 資料夾。請從解壓縮後的原始資料夾執行，不要從安裝後的資料夾執行。' }

  Write-Host '[1/5] 檢查 GitHub 官方工具（GitHub CLI）…'
  $script:gh = Find-Gh
  if (-not $script:gh) {
    if ((Read-Host '      這台電腦還沒有。要從微軟 winget 安裝嗎？(Y/N)') -notmatch '^[Yy]') { throw '沒有 GitHub CLI 就無法自動設定。' }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Start-Process 'https://cli.github.com/'; throw '這台電腦沒有 winget。已開啟官網，請安裝 GitHub CLI 後再執行一次。' }
    winget install -e --id GitHub.cli --source winget
    $script:gh = Find-Gh
    if (-not $script:gh) { throw 'GitHub CLI 沒有安裝成功。請重新開機後再執行一次。' }
  }

  Write-Host '[2/5] 登入 GitHub…'
  $s = Gh auth status --hostname github.com
  if (-not $s.ok) {
    Write-Host '      接下來會顯示一組 8 碼代碼，並開啟瀏覽器。' -ForegroundColor Yellow
    Write-Host '      請在瀏覽器登入你的 GitHub，輸入那組代碼，再按 Authorize。' -ForegroundColor Yellow
    Write-Host '      密碼只在 GitHub 網頁輸入，這個程式不會看到。'
    & $script:gh auth login --hostname github.com --git-protocol https --web --scopes workflow --skip-ssh-key
    if ($LASTEXITCODE -ne 0) { throw '登入沒有完成。' }
  } elseif (($s.text + $s.err) -notmatch 'workflow') {
    Write-Host '      需要多授權一項「workflow」，才能上傳自動更新的設定。請照畫面在瀏覽器確認。' -ForegroundColor Yellow
    & $script:gh auth refresh --hostname github.com --scopes workflow
    if ($LASTEXITCODE -ne 0) { throw '授權沒有完成。' }
  }
  $user = (Api GET 'user').login
  Write-Host "      已登入：$user"

  $name = (Read-Host '      儲存庫名稱（直接按 Enter 使用 flight-simulator）').Trim()
  if (-not $name) { $name = 'flight-simulator' }
  if ($name -notmatch '^[A-Za-z0-9._-]+$') { throw '名稱只能用英文、數字、點、底線和減號。' }
  $repo = "$user/$name"
  $exists = (Gh api "repos/$repo").ok
  if ($exists) {
    if (-not (Gh api "repos/$repo/contents/tools/update_tracks.py").ok) {
      $n = @((Gh api "repos/$repo/contents").text | ConvertFrom-Json | ForEach-Object { $_ }).Count
      if ($n -gt 1) { throw "你已經有一個叫 $name 的儲存庫，裡面是別的內容。為了不動到它，請再執行一次並換個名稱。" }
    }
    $msg = "      要把程式更新到現有的 $repo 嗎？(Y/N)"
  } else { $msg = "      要建立公開的儲存庫 $repo 並發布成網站嗎？任何人都能看到。(Y/N)" }
  if ((Read-Host $msg) -notmatch '^[Yy]') { throw '已取消，沒有變更任何東西。' }

  Write-Host '[3/5] 準備儲存庫與網站功能…'
  if (-not $exists) {
    Api POST 'user/repos' @{ name = $name; private = $false; auto_init = $true; description = '台日航班模擬器' } | Out-Null
    Start-Sleep 3
  }
  $info = Api GET "repos/$repo"
  if ($info.private) { throw "$repo 是私人儲存庫，免費帳號無法發布網站。請改成公開，或換個名稱。" }
  if ($info.default_branch -ne 'main') { Api POST "repos/$repo/branches/$($info.default_branch)/rename" @{ new_name = 'main' } | Out-Null; Start-Sleep 2 }
  if ((Gh api "repos/$repo/pages").ok) { Api PUT "repos/$repo/pages" @{ build_type = 'workflow' } | Out-Null }
  else { Api POST "repos/$repo/pages" @{ build_type = 'workflow' } | Out-Null }

  # 網站上已有的航跡日期：這個資料夾有的用新檔，其餘保留網站上的
  $remoteIx = Gh api "repos/$repo/contents/tracks/index.js" -H 'Accept: application/vnd.github.raw'
  $keep = $remoteIx.ok
  $newer = $false; $redo = $false; $merged = $null
  if ($keep) {
    $days = @{}
    $newer = (Gh api "repos/$repo/contents/tracks/flights.js").ok
    $localTxt = [IO.File]::ReadAllText((Join-Path $root 'tracks/index.js'))
    $pat = '"(\d{4}-\d\d-\d\d)"\s*:\s*"([^"]+)"'
    $local = @{}; foreach ($m in [regex]::Matches($localTxt, $pat)) { $local[$m.Groups[1].Value] = $m.Groups[2].Value }
    $last = ($local.Keys | Sort-Object | Select-Object -Last 1)
    foreach ($m in [regex]::Matches($remoteIx.text, $pat)) {
      $d = $m.Groups[1].Value
      # 舊版網站的航跡只有 20 班；比這個資料夾新的日期交給自動更新重抓完整的
      if (-not $newer -and $d -gt $last) { $redo = $true; continue }
      $days[$d] = $m.Groups[2].Value
    }
    foreach ($d in $local.Keys) { $days[$d] = $local[$d] }
    $merged = "// 日期（台灣時間）→ 檔名`nwindow.TRK={};window.DAYS={`n" + ((@($days.Keys | Sort-Object) | ForEach-Object { "`"$_`":`"$($days[$_])`"" }) -join ",`n") + "};`n"
  }
  $blank = [IO.File]::ReadAllText((Join-Path $root 'live-url.js')) -notmatch "LIVE_URL='https"
  $keepUrl = $blank -and (Gh api "repos/$repo/contents/live-url.js").ok
  # 呼號分類表由網站每天累積；網站上已經有就保留
  $keepKinds = (Gh api "repos/$repo/contents/tracks/kinds.json").ok
  $files = @(Get-ChildItem $root -Recurse -File -Force | ForEach-Object {
      [pscustomobject]@{ full = $_.FullName; path = $_.FullName.Substring($root.Length).TrimStart('\', '/').Replace('\', '/') } } |
    Where-Object { $_.path -notmatch '__pycache__|^\.git/|^site\.yml\.txt$' -and -not ($newer -and $_.path -match '^tracks/(history|flights)\.js$') -and -not ($keepUrl -and $_.path -eq 'live-url.js') -and -not ($keepKinds -and $_.path -match '^tracks/kinds\.(js|json)$') })
  if ($keep) { Write-Host '      保留網站上已累積的航跡' }
  Write-Host "[4/5] 上傳 $($files.Count) 個檔案…"
  $head = (Api GET "repos/$repo/git/ref/heads/main").object.sha
  $base = (Api GET "repos/$repo/git/commits/$head").tree.sha
  $tree = @(); $i = 0
  foreach ($f in $files) {
    $i++; Write-Host ("`r      {0}/{1}  " -f $i, $files.Count) -NoNewline
    $bytes = [IO.File]::ReadAllBytes($f.full)
    if ($merged -and $f.path -eq 'tracks/index.js') { $bytes = (New-Object Text.UTF8Encoding $false).GetBytes($merged) }
    $b = Api POST "repos/$repo/git/blobs" @{ content = [Convert]::ToBase64String($bytes); encoding = 'base64' }
    $tree += @{ path = $f.path; mode = '100644'; type = 'blob'; sha = $b.sha }
  }
  Write-Host ''
  $t = Api POST "repos/$repo/git/trees" @{ base_tree = $base; tree = $tree }
  if ($t.sha -eq $base) {
    Write-Host '      內容沒有變更，改為手動觸發一次更新'
    Api POST "repos/$repo/actions/workflows/site.yml/dispatches" @{ ref = 'main' } | Out-Null
    $sha = $null
  } else {
    $c = Api POST "repos/$repo/git/commits" @{ message = '發布台日航班模擬器'; tree = $t.sha; parents = @($head) }
    Api PATCH "repos/$repo/git/refs/heads/main" @{ sha = $c.sha } | Out-Null
    $sha = $c.sha
  }

  $url = "https://$($user.ToLower()).github.io/$name/"
  Write-Host '[5/5] 等待 GitHub 發布網站（通常 1 到 3 分鐘）…'
  $run = $null
  for ($k = 0; $k -lt 60; $k++) {
    Start-Sleep 5; Write-Host '.' -NoNewline
    $r = Gh api "repos/$repo/actions/runs?per_page=5"
    if (-not $r.ok) { continue }
    $run = ($r.text | ConvertFrom-Json).workflow_runs | Where-Object { -not $sha -or $_.head_sha -eq $sha } | Select-Object -First 1
    if ($run -and $run.status -eq 'completed') { break }
  }
  Write-Host ''
  if ($run -and $run.status -eq 'completed' -and $run.conclusion -eq 'success') {
    if ($redo -or $newer) { Gh api -X POST "repos/$repo/actions/workflows/site.yml/dispatches" -f ref=main | Out-Null }
    Write-Host ''
    Write-Host "  完成！網址：$url" -ForegroundColor Green
    Write-Host '  用手機打開這個網址，再選「加入主畫面」就能像 App 一樣使用。'
    Write-Host '  之後每天會自動檢查並加入新的航跡。'
    try { Set-Clipboard $url; Write-Host '  網址已複製，可以直接貼給自己的手機。' } catch { }
    Start-Process $url
  } elseif ($run -and $run.status -eq 'completed') {
    Write-Host "  檔案已上傳，但發布失敗（$($run.conclusion)）。請把這個頁面截圖回報：$($run.html_url)" -ForegroundColor Red
    Start-Process $run.html_url
  } else {
    Write-Host "  檔案已上傳，GitHub 還在處理。請過幾分鐘再打開：$url" -ForegroundColor Yellow
    Write-Host "  進度：https://github.com/$repo/actions"
  }
} catch {
  Write-Host ''
  Write-Host "  沒有完成：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  如果不是你自己取消的，請把這個畫面截圖回報。'
  exit 1
} finally {
  Remove-Item $tmp, "$tmp.err" -Force -ErrorAction SilentlyContinue
}
