# 高速公路路況與路線建議（GitHub Pages + PWA 版）

國道與快速公路車速、跨交流道最快路徑查詢、雪隧左右線建議。
可以裝到手機主畫面，像 App 一樣點開使用（PWA），不用上架、不用安裝檔。

## 功能

- **即時總覽**：雪隧左右線車速、壅塞路段數、資料時間
- **跨交流道查詢**：任一國道（國1平面/高架、國2、國3、國3甲、國4、國5、國6、國8、國10）
  或快速公路（台61/62/64/65/66/68/72/74/76/78/82/84/86/88）交流道到另一交流道，
  經系統交流道自動接路，依目前車速算最快路徑、總時間/距離、轉接次數、壅塞路段
- **我的常用**：跨交流道與旅程都可存常用，存在自己裝置的瀏覽器，點一下就查詢
- **旅程規劃**：比較國1平面／國1高架／國3／台61西濱預估時間
- **雪隧專區**：南下/北上切換、左右線車速與建議車道、車道動畫、
  國5雪隧 vs 台9北宜 vs 台2濱海比較（北宜/濱海為參考時間，非即時）
- **目前最塞路段、各路段車速（國道/快速公路分頁）、路況事件、警廣路況**

## 資料更新方式（重要，先看這裡）

GitHub Pages 只能放靜態網頁，所以路況是這樣更新的：

1. GitHub Actions 每 **10 分鐘**自動執行 `scripts/fetch_traffic.py`
2. 腳本抓最新路況，寫進 `data/traffic.json` 並自動提交
3. 網頁打開時讀 `data/traffic.json` 顯示

**哪些是即時更新、哪些是快照：**

| 資料 | 狀態 |
|---|---|
| 國1、國3 分段車速 | ✅ 每10分鐘更新 |
| 雪山隧道左右線（含各偵測器） | ✅ 每10分鐘更新 |
| 壅塞排行、路況事件、警廣路況 | ✅ 每10分鐘更新 |
| 國2/3甲/4/5/6/8/10、台61、快速公路分段車速 | ⚠️ 快照參考（頁面逐路標示時間與「快照」） |
| 服務區停車位 | ⚠️ 快照參考 |
| CCTV 即時影像 | ❌ 本版未提供（可點頁面下方連結看官方） |

快照道路的車速是建置當下的數值，時間久了會不準，頁面會顯示資料時間提醒。
想讓更多道路即時更新：到 [TDX 運輸資料流通服務平臺](https://tdx.transportdata.tw/)
註冊申請 API 金鑰，把 `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` 加到 repo 的
**Settings → Secrets and variables → Actions**，腳本會自動嘗試用官方 API 更新更多路段。
金鑰只放在 GitHub Secrets，不要寫進程式碼。

資料來源：[高速公路資訊網 1968services.tw](https://www.1968services.tw/)
（民間彙整政府開放資料，本專案標示來源引用）、交通部高速公路局「交通資料庫」、
警察廣播電臺。路況僅供行前規劃參考，請以現場與官方公告為準，駕駛中請勿操作手機。

---

## 上傳到 GitHub（一步一步）

### 第 1 步：建立儲存庫（repo）

1. 登入 GitHub，右上角按 **+** → **New repository**
2. Repository name 填一個英文名字，例如 `highway-traffic`
3. 選 **Public**（公開；GitHub Pages 免費版需要公開 repo）
4. 不要勾選「Add a README file」（我們自己有）
5. 按 **Create repository**

### 第 2 步：上傳檔案

方法 A（網頁上傳，最簡單）：

1. 在新 repo 頁面按 **uploading an existing file** 連結
2. 把這個資料夾裡的**所有檔案與資料夾**拖進去
   （包含 `.github`、`data`、`icons`、`scripts` 資料夾，缺一不可）
3. 按 **Commit changes**

> 注意：`.github/workflows/update-traffic.yml` 是自動更新路況的關鍵，
> 如果拖曳時 `.github` 資料夾沒被選到，請另外用「Add file → Create new file」
> 手動建立，檔名填 `.github/workflows/update-traffic.yml`，內容貼上該檔內容。

方法 B（用 git 指令）：

```bash
cd highway-traffic-pwa
git init
git add .
git commit -m "高速公路路況 PWA"
git branch -M main
git remote add origin https://github.com/你的帳號/highway-traffic.git
git push -u origin main
```

### 第 3 步：開啟 GitHub Pages

1. 進 repo 的 **Settings** → 左邊 **Pages**
2. Source 選 **Deploy from a branch**
3. Branch 選 **main**、資料夾選 **/ (root)**，按 **Save**
4. 等 1–2 分鐘，頁面上方會出現網址：
   `https://你的帳號.github.io/highway-traffic/`
5. 打開網址確認頁面正常顯示路況

### 第 4 步：確認自動更新有在跑

1. 進 repo 的 **Actions** 分頁
2. 左邊點 **更新路況資料**，按 **Run workflow** 手動跑一次
3. 跑完出現綠色勾勾，代表抓取成功；之後每 10 分鐘會自動跑
4. 若失敗，點進去看錯誤訊息（通常是來源網站暫時連不上，下一次排程會再試）

> GitHub 排程有時會延遲幾分鐘；repo 若 60 天沒活動，排程會被自動停用，
> 到 Actions 分頁重新啟用即可。

---

## 裝到手機主畫面（像 App 一樣）

### Android（Chrome）

1. 用 Chrome 打開 Pages 網址
2. 右上角 **⋮** → **加入主畫面**（或「安裝應用程式」）
3. 主畫面會出現「國道路況」圖示，點開就是全螢幕 App 畫面

### iPhone（Safari）

1. 用 Safari 打開 Pages 網址
2. 按下方 **分享** 按鈕 → **加入主畫面**
3. 主畫面會出現圖示，點開使用

常用旅程存在手機瀏覽器本機，換手機或清除瀏覽器資料會不見，這是正常現象。

## 本機預覽（電腦上先看）

```bash
cd highway-traffic-pwa
python3 -m http.server 8000
# 瀏覽器開 http://localhost:8000
```

手動更新一次路況：`python3 scripts/fetch_traffic.py`
