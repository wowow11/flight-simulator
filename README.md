# 台日航班模擬器（獨立網站版）

台灣⇄日本航班的 3D 模擬器，預設顯示台北（松山、桃園）⇄ 東京羽田，可切換成全部台日航班或單一機場。不需要 Claude 就能執行。

## 先在電腦上看
解壓縮後，直接用瀏覽器打開 `index.html`。不必安裝任何東西，但這種開法不會自動更新。

## Windows 安裝
1. 先把 ZIP **整個解壓縮**（按右鍵 →「解壓縮全部」），不要在壓縮檔裡直接執行。
2. 雙擊 `install-windows.bat`。如果出現「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」。
3. 桌面會出現「台日航班模擬器」和「更新航班航跡」兩個捷徑。

程式裝在 `%LOCALAPPDATA%\FlightSimulator`，不需要系統管理員權限。要移除時，刪掉這個資料夾和捷徑即可。

## 放上網並每天自動更新（免費）
需要一個 GitHub 帳號。

### Windows 一鍵設定
在**解壓縮後的資料夾**雙擊 `setup-github.bat`，照畫面在瀏覽器登入 GitHub 並輸入代碼，其餘會自動完成，最後顯示網址。之後換新版程式時再執行一次即可，網站上累積的航跡會保留。

### 手動設定
1. 在 GitHub 建立新的儲存庫（New repository），選 **Public**，主分支名稱用 `main`。
2. 在儲存庫按 **Settings → Pages**，把 **Source** 設成 **GitHub Actions**。
3. 回到儲存庫首頁，按 **Add file → Upload files**，把這個資料夾**裡面**的所有內容拖進去，按 **Commit changes**。
4. 確認 `.github/workflows/site.yml` 有上傳成功。有些電腦會隱藏 `.github` 資料夾：
   - Mac：在 Finder 按 `Cmd + Shift + .` 顯示隱藏檔。
   - 如果還是沒傳上去：按 **Add file → Create new file**，檔名輸入 `.github/workflows/site.yml`，貼上 `site.yml.txt` 的內容。
5. 按上方的 **Actions**，等「更新航跡並發布網站」出現綠色勾勾。網址會是 `https://你的帳號.github.io/儲存庫名稱/`。

之後每天會自動執行兩次：下載新的 ADS-B 紀錄、挑出台灣⇄日本的客運航班（每天約 200 到 260 班）、重新發布網站。想立刻更新，可以到 **Actions → 更新航跡並發布網站 → Run workflow**。

## 裝到手機或電腦
打開網址後，用瀏覽器選單的「加入主畫面」或「安裝應用程式」。有網路時會自動使用最新版；沒網路時使用上次存下來的內容，沒打開過的日期無法離線觀看。

## 更新程式
把新版檔案上傳並覆蓋舊檔，網站就會重新發布。手動上傳時**不要覆蓋 `tracks/` 資料夾**，否則會蓋掉自動累積的日期清單；用 `setup-github.bat` 更新則會自動合併。

## 即時位置
瀏覽器不允許網頁直接連到 adsb.lol，所以需要一個轉接站。兩種方式擇一或都用。

**A. 在 Windows 電腦上看**：雙擊 `live-windows.bat`（安裝後是桌面的「即時航班」）。需要 Python。使用期間不要關閉黑色視窗，上方選單選「即時位置（ADS-B）」。黑色視窗開著時，從其他捷徑打開的模擬器也會自動連上。

**B. 在手機或網站上看**：用免費的 Cloudflare Workers 當轉接站。

Windows 可以雙擊 `setup-cloudflare.bat` 一鍵完成：登入 Cloudflare、建立轉接站，並自動更新 GitHub 網站，手機不必貼網址。以下是手動步驟：

1. 到 https://dash.cloudflare.com 註冊並登入。
2. 進入 Workers（選單名稱可能是 Compute 或 Workers & Pages），建立一個新的 Worker，選 Hello World 範本，按 Deploy。
3. 按 Edit code，刪掉原本的內容，貼上本資料夾 `worker.js` 的全部內容，再按 Deploy。
4. 複製網址（`https://名稱.帳號.workers.dev`），用瀏覽器打開，應該看到 `{"ac":[...]}`。
5. 在模擬器選「即時位置（ADS-B）」，貼上網址，按「連線」。每台裝置要貼一次。想讓所有裝置直接可用，把網址填進 `live-url.js` 的引號裡再上傳，但知道網站的人也會用到你的轉接站。

離岸的海域收不到訊號，飛機會標示「推算」，或在一開始就沒有出現。資料只供個人參考，不可用於飛航或接機等重要判斷。

即時位置能辨識的航班，來自 `tracks/flights.js`（近三週飛過的台日航班）。換季或有新航線後，重新執行一次 `setup-cloudflare.bat` 就會更新轉接站的清單。

### 公務機與軍機
即時模式下可用「公務機」「軍機」按鈕開關，範圍是轉接站涵蓋的台灣到日本一帶，不限台日航線。
- 公務機：只顯示機型與位置。轉接站不送出機號、呼號，也不保存紀錄。
- 軍機：只有自行公開廣播位置的飛機，顯示呼號與機型（小型噴射機常載送要員，不顯示呼號），不含直升機，同樣不保存紀錄。

### 地球儀（globe.html）
按「地球儀」進入。
- 3D：預設為立體，按「3D」可切回平面圖示。拉近時鏡頭自動傾斜。左鍵（單指）拖曳移動，往任何方向都會接續，可以繞地球一圈或越過極點；右鍵（雙指）拖曳改變傾斜與方向；⌂ 回到原位、北方朝上。指北針的紅針永遠指向北方，按一下轉回北方朝上，位置與遠近不變（台日地圖也有）。
- 山脈高度放大約 5～14 倍，飛機高度放大約 4～12 倍（越近放大越少），飛機大小也不是實際比例。
- 拉近時會從 NASA GIBS 下載較清晰的衛星圖（約 500 公尺一格），需要網路；讀不到時使用內附的底圖。
- 國際航班：台灣、日本、韓國、美國、加拿大互飛的航班（美國⇄加拿大班次太多，不收）。「歷史航跡」是當天的 ADS-B 紀錄，資料在 `tracks/w/`，每天約 1.4 MB，保留 90 天。「現在」依近三週的平常時刻推估，經過轉接站查詢範圍（台灣到日本）時改用即時位置。海上收不到訊號的部分以虛線推估。
- 軍機：每 30 秒向轉接站查詢一次 adsb.lol 的軍機清單，只有自行公開廣播位置的飛機，因此不完整。不送出識別碼與機號，載送要員的飛機不顯示呼號，也不保存紀錄。

影像：NASA Blue Marble、Black Marble（公有領域，檔案取自 three-globe，MIT），高解析部分來自 NASA GIBS。地形：ITU-R P.1511 全球高程資料。海岸線與國界：Natural Earth（公有領域）。

## 準點統計怎麼算
- 只有台北⇄羽田這 20 班有官方班表，所以只有它們計算早晚幾分鐘。
- 抵達時間 = ADS-B 落地時間 + 估計滑行時間（羽田 9 分、桃園 8 分、松山 5 分），不是航空公司公布的數字。
- 取消、或沒收到訊號的班次不會計入。

## 手動更新航跡
兩種方式擇一。

**A. 在自己的電腦更新**（不需要 GitHub）
1. 安裝 Python 3.9 以上（Windows 安裝檔可以代為安裝）：https://www.python.org/downloads/ 。Windows 安裝時勾選「Add python.exe to PATH」。
2. Windows 雙擊桌面的「更新航班航跡」，或資料夾裡的 `update-windows.bat`；Mac 在 `update-mac.command` 上按右鍵選「打開」。
3. 完成後重新整理 `index.html`。

程式會從最後一天接著補，最多往前 31 天。每天的原始資料約 3.6 GB，邊下載邊篩選，不會存到硬碟，但會用到網路流量，請避免用手機熱點。

**B. 在 GitHub 上手動執行**（不用自己的流量）
1. 打開 `.github/workflows/site.yml`，刪掉 `schedule:` 和下一行 `- cron: ...`，就不會自動執行。
2. 想更新時，到 **Actions → 更新航跡並發布網站 → Run workflow**。

要重新產生某一天：`python3 tools/update_tracks.py 2026-12-17`。

## 注意
- 資料通常晚一到兩天，不是即時位置。
- 2027 年起會改讀 `globe_history_2027`。如果資料庫改名或停止更新，網站仍可使用，只是不再有新日期。
- 台北⇄羽田的班表寫在 `index.html` 裡，不會自動更新。其他航班的時刻由近三週紀錄推得，會跟著航跡更新。
- 航跡保留 150 天，更舊的會自動刪除。

## 資料來源與授權
- 航跡：[adsb.lol](https://www.adsb.lol) 與其貢獻者，[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。`tracks/` 內的衍生資料同樣以 ODbL 1.0 提供。
- 機場影像：[Sentinel-2 cloudless - https://s2maps.eu](https://s2maps.eu) by EOX IT Services GmbH（Contains modified Copernicus Sentinel data 2016 & 2017），CC BY 4.0，經裁切與調整。
- 衛星底圖：NASA Blue Marble。海岸線：Natural Earth。跑道：[OurAirports](https://ourairports.com/data/)（公有領域）。地形：ITU-R P.1511。
- 3D 程式庫：three.js r128，MIT 授權（見 `three.LICENSE.txt`）。
