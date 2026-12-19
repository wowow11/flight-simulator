# 尋找可用的 Python 3.9 以上，回傳執行檔路徑；找不到時回傳 $null
function Find-Python {
  $list = @()
  foreach ($n in 'py', 'python', 'python3') {
    $c = Get-Command $n -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { $list += $c.Source }
  }
  foreach ($p in "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe", "$env:ProgramFiles\Python3*\python.exe") {
    $list += @(Get-ChildItem $p -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | ForEach-Object { $_.FullName })
  }
  foreach ($exe in $list) {
    try {
      $v = & $exe -c "import sys;print(int(sys.version_info>=(3,9)))" 2>$null
      if ("$v".Trim() -eq '1') { return $exe }
    } catch { }
  }
  return $null
}
