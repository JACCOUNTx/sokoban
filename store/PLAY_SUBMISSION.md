# Play Console 上架指引（萌寵推龍 · 倉庫番）

> 送審與帳戶操作必須由你本人喺 Play Console 完成。以下步驟、答案草稿同檢查清單已備妥，照住做即可。
> ⚠️ 本檔案唔可以包含 keystore 密碼；密碼只保存喺你私人備份。

## 關卡內容的遠端更新（免送審調關卡）

App 會喺啟動時讀取 `https://sokoban.marllee.com/levels.json`（`src/config.js` → `levels.url`），
呢個檔案只包含關卡資料（地圖、關卡名、標準步數、示範解法），唔含任何程式碼，符合 Play / App Store 的更新政策。

- 產生／更新：`npm run levels:json`（結構驗證）或 `npm run levels:json:full`（再用 Solver 逐關精確驗算，約 10 分鐘）
- `npm run build:web` 會自動先重建 `levels.json`，所以推送 `main` 後網站即為最新版
- App 端行為（`src/services/levelService.js`）：
  1. 啟動時**同步**套用上次快取的遠端關卡（無網路亦可用）
  2. 背景檢查新版本；`setId` 有變才下載，失敗／格式不合法一律沿用內建 `src/levels.js`
  3. 若玩家正停在關卡起點（0 步、未過關）會即時重載生效，否則下次開啟生效
- 關卡內容換版（`setId` 改變）時，只會清掉**題目已變更**那幾關的星級／最佳步數
  （逐關以地圖＋標準步數產生簽章比對），其餘關卡與已解鎖進度全部保留
- 因此**新增關卡不需要更新 App**：只要在 `src/levels.js` 追加新關（`id` 必須連續）、
  驗算後重新產生 `levels.json` 並推送即可。上限為 300 關（`levelService.js` 的 `MAX_LEVELS`）；
  新階梯可自帶 `tierName`（例如 `"21階 · 擴充"`），不必改 App 文案
- 注意：改動推箱規則、UI、廣告流程或加入新功能（例如音樂）仍屬程式變更，需要重新送審

改動 `src/levels.js` 後的最小流程：

```powershell
node scripts/verify-levels.mjs      # 100/100 必須通過
node scripts/add-solutions.mjs      # 補上示範解法（若關卡有變）
npm run levels:json                 # 產生 levels.json
npm run build:web                   # 同步 www/（給 Capacitor 用）
```

## 現況（2026-12-08）

| 項目 | 狀態 |
|---|---|
| 關卡 | 1–100 全部重製（20 階、1–4 龍），Solver 精確驗算 100/100 通過 |
| 遠端關卡 | `levels.json` 已產生（`setId 273c45a4`），推送後生效；日後新增關卡（≤300 關）免送審 |
| 背景音樂 | 程式即時合成（Web Audio），可於畫面下方開關；廣告期間自動靜音；無第三方音樂檔 |
| 程式碼版本 | Android `versionCode 5` / `versionName 2.0.0`；iOS CI `MARKETING_VERSION=2.0` |
| 原生打包內容 | 已同步（2026-12-08）：`npm run cap:sync` / `cap:sync:ios` 完成，Android／iOS 的 web 資產與 `src/` 一致（含 `levels.json`、`audioService.js`） |
| iOS | **已上架**（版本 1.0 / build 8，ASC 狀態 `READY_FOR_SALE`，`AFTER_APPROVAL` 自動發佈已完成；內容為舊關卡） |
| Android AAB | **已建置 2.0.0（versionCode 5）**：`android/app/build/outputs/bundle/release/app-release.aab`，10.1 MB，`CN=Sokoban Release` 簽章、`useTestAds: false`；已核對 AAB 內 `levels.js`／`index.html`／`levels.json`／`services/*` 與原始碼雜湊一致 |
| Web / 遠端關卡 | 已部署（commit `d466629`）：`https://sokoban.marllee.com/` 與 `/levels.json`（`setId 273c45a4`、100 關）上線，Pages build #24 success |
| iOS 2.0 | **已提交 App Review**（2026-12-08 11:49，build 9；版本 2.0 已建立、build 9 已附上、出口合規答「None of the algorithms」、自動發佈＋立即全面更新）。App Store 描述與推廣文字已由「54 個關卡」更新為「100 個關卡，20 個難度階梯」，並加入背景音樂與持續新增關卡說明 |
| Play 應用程式記錄 | 已建立（帳戶 `Marllee`，開發人員 ID `6629344236226362278`，App ID `4972745828390002399`） |
| Play 正式版 | **5 (2.0.0) 已送審，狀態「審查中」**（商店頁「新功能」與更新日期 2026-12-08 已同步顯示，但 APK 版本要待 Google 審查通過後才會由 1.0.3 換成 2.0.0）（2026-12-08 11:24 提交；送出時系統取消並重啟原 12-04 的 1.0.3 審查）。推出比例 100%、177 個國家/地區、版本資訊 zh-TW 已填。前一版 4 (1.0.3) 已被取代 |
| Play 政策問題 | `誤導性聲稱政策：違反《誤導性聲稱政策》`（12-03 拒絕 1.0.0）。證據：`HI_RES_ICON-5627.png`（商店圖示）＋`IN_APP_EXPERIENCE-7951.png`（裝置上仍是 Capacitor 預設圖示）。**已在 1.0.3 修正**：`mipmap-*/ic_launcher*.png` 於 12-04 15:50 由商店圖示重新產生，AAB（15:53）已包含全部密度＋adaptive icon；已核對 AAB 內 `xxxhdpi` 圖示與 `store/play-store-icon-512.png` 一致；`strings.xml` 的 `app_name` = 商店名稱 |
| Play 商店資訊 | 2026-12-04 已更新（zh-TW 預設）：簡短說明與完整說明為「100 個關卡 / 20 個難度階梯」，與 1.0.3 同批審查（狀態：審核中） |
| Play 應用程式內容 | 已完成：內容分級、目標對象 13+、私隱政策、廣告聲明、資料安全、健康聲明、交易商身分、類別（益智） |

**待辦**：等 1.0.3 審查結果。通過後「政策狀態」會自動清空，商店頁同時更新為 100 關文案。若再被拒而自評已符合政策，可用 Play Console → 政策狀態 → 「提出上訴」（等候 5–8 日），毋須先改動版本。
審查結束後再上傳 2.0.0（新關卡）：`npm run android:bundle` → Play Console 上傳 AAB；iOS 用 GitHub Actions 的 `iOS Release` 手動觸發（已改 `MARKETING_VERSION=2.0`）。
關卡日後若只是微調（地圖／標準步數），只需更新 `levels.json` 並推送，毋須重新送審。

圖示一致性（2026-12-02 退件修正）：桌面圖示曾為 Capacitor 預設圖，與商店圖示不符。現由 `store/play-store-icon-512.png` 產生全套 launcher 圖示：

```powershell
python scripts\generate-launcher-icons.py
```

會覆寫 `res/mipmap-*/ic_launcher.png`、`ic_launcher_round.png`、`ic_launcher_foreground.png`，並把 Adaptive Icon 背景色寫入 `res/values/ic_launcher_background.xml`（取自圖示邊緣色）。改動商店圖示後必須重跑並重新打包。

Play API 自動化（可選）：現有服務帳號 `bubblepop-status@bubblepop-play-api.iam.gserviceaccount.com` 只獲授權 `com.marlleegroup.bubblepop`。若在 Play Console → 設定 → **API 存取權** 加入 `com.marlleegroup.sokoban` 的權限，即可執行：

```powershell
node C:\Users\user\asc-tools\play-status-sokoban.mjs    # 檢查
node C:\Users\user\asc-tools\play-upload-sokoban.mjs    # 上傳 AAB + 建立版本
```

## 0. 前置條件

- [ ] Google Play 開發者帳號（一次性 US$25，需身份驗證）
- [ ] 已簽署 AAB：`android/app/build/outputs/bundle/release/app-release.aab`
- [ ] 上傳金鑰（upload key）：`android/sokoban-release.jks`，alias `sokoban-release`
      SHA-256：`75:B1:D0:EE:53:02:18:59:07:E5:68:0D:E2:08:83:F0:76:1F:96:80:57:CB:34:57:F1:D3:48:98:4E:7B:62:C7`
- [ ] 私隱政策可公開瀏覽：https://sokoban.marllee.com/privacy.html
- [ ] 商店素材：`store/play-store-icon-512.png`、`store/feature-graphic-1024x500.png`、`store/screenshots/*.png`

## 1. 重新建置 AAB（每次改動後）

```powershell
$env:JAVA_HOME='C:\Users\user\jdk21'
cd 'K:\My Drive\ai-system\ai-games\Sokoban'
npm run cap:sync
cd android
.\gradlew bundleRelease
```

驗證簽章：

```powershell
C:\Users\user\jdk21\bin\jarsigner.exe -verify -verbose -certs `
  app\build\outputs\bundle\release\app-release.aab | Select-String 'CN='
```

應該只見到 `CN=Sokoban Release`，唔應該出現 `CN=Android Debug`。

## 2. Play Console 流程

1. **建立應用程式**：Play Console → 所有應用程式 → 建立應用程式
   - 名稱：`萌寵推龍 · 倉庫番`
   - 預設語言：繁體中文（zh-TW）
   - 類型：應用程式 → 遊戲 → 免費
   - 接受開發者計畫政策
2. **設定 → 應用程式完整性**：首次上傳時選擇啟用 **Play App Signing**（建議）；
   我們持有的是 upload key，Google 會保管 app signing key。
3. **測試 → 內部測試**：
   - 建立新版本 → 上傳 `app-release.aab`
   - 版本名稱：`1.0.3 (4)`；發行說明用 `STORE_LISTING.zh-TW.md` 內文案
   - 加入測試人員電郵 → 儲存 → 開始推出
   - 用測試連結安裝，確認：關卡可玩、廣告正常、`隱私政策` 連結可開
4. **商店設定 → 主要商店資訊**：貼上 `STORE_LISTING.zh-TW.md` 內容，上傳圖示、Feature graphic、4 張截圖
5. **政策 → 應用程式內容**，逐項填寫：
   - 私隱權政策：`https://sokoban.marllee.com/privacy.html`
   - 應用程式存取權：所有功能無需登入（無帳號）
   - 廣告：**是，含有廣告**
   - 內容評分：見第 3 節草稿
   - 目標客群：建議 **13 歲以上**（見第 4 節）
   - 新聞應用程式：否
   - 資料安全：見第 5 節草稿
   - 政府應用程式：否
   - 金融功能：否
   - 健康應用程式：否
6. **設定 → 商店設定**：類別「休閒」、聯絡電郵 `info@marlleegroup.com`、外部行銷「否」
7. **發佈 → 正式版**：建立版本 → 上傳同一個 AAB → 版本說明 → 100% 推出 → 送審
8. 審核一般 1–7 個工作天；首次上架通常較久。

## 3. 內容評分問卷草稿（IARC）

| 問題 | 答案 |
|---|---|
| 類別 | 遊戲 → 益智 |
| 暴力／血腥 | 無 |
| 恐怖／驚嚇 | 無 |
| 性／裸露 | 無 |
| 粗言穢語 | 無 |
| 受管制物質（煙酒毒） | 無 |
| 賭博（含模擬賭博） | 無 |
| 使用者互動／分享個人資料 | 無（無聊天、無帳號、無社交功能） |
| 分享位置 | 無 |
| 數位購買 | 無 |
| 廣告 | 有 |

預期結果：適合所有年齡（3+ / Everyone）。

## 4. 目標客群建議

- 建議選 **13 歲以上**（避免 Google Families 政策對兒童導向 App 的額外廣告限制與審核要求）。
- 若你堅持以兒童為目標客群，必須：
  - 於 AdMob 將應用程式標記為兒童導向（child-directed），只可放非個人化廣告；
  - 符合 Families 廣告政策，並確認私隱政策內容一致；
  - 審核時間會明顯較長。

## 5. 資料安全表草稿（Data safety）

| 資料類型 | 收集 | 分享 | 用途 | 來源 |
|---|---|---|---|---|
| 裝置或其他 ID（廣告 ID） | 是 | 是 | 廣告或行銷 | Google AdMob |
| 大約位置（由 IP 推估） | 是 | 是 | 廣告或行銷 | Google AdMob |
| 應用程式活動（廣告互動） | 是 | 是 | 廣告或行銷、分析 | Google AdMob |
| 應用程式資訊與效能（診斷） | 是 | 是 | 分析 | Google AdMob |
| 姓名、電郵、電話、精確位置、檔案、訊息、健康、財務 | 否 | – | – | 遊戲本體不收集 |

- 傳輸中加密：**是**
- 資料刪除請求：**是**（可電郵 `info@marlleegroup.com`；遊戲無帳號資料）
- 必須與 `https://sokoban.marllee.com/privacy.html` 第 3 節描述一致。
- 如日後加入分析 SDK，須同步更新此表。

## 6. 版本遞增（每次重新上傳）

`android/app/build.gradle`：

```gradle
versionCode 2          // 每次上傳 +1，不可重複
versionName "1.0.1"    // 對外顯示版本
```

## 7. 送審前自我檢查

- [ ] AAB 只帶 `CN=Sokoban Release` 簽章（非 debug）
- [ ] `versionCode` 大於 Play 上已存在版本
- [ ] 圖示 512×512、Feature graphic 1024×500（32-bit PNG）
- [ ] 至少 2 張手機截圖（現有 4 張 1080×1920）
- [ ] 私隱政策 URL 可開啟且提及 AdMob
- [ ] 資料安全表與私隱政策一致
- [ ] 廣告聲明為「有」
- [ ] 內部測試已實際安裝並玩過至少一關
- [ ] `android/sokoban-release.jks` 及密碼已離線備份（遺失即無法更新同一 App）


