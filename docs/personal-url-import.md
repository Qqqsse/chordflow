# 個人模式：貼 YouTube 連結匯入音訊（ADR-004）

> **ADR-004（已接受，擁有者 2026-12-13）**：採用「方案 B：個人本機模式」，下載器放在**私有 repo**
> `Qqqsse/chordflow-personal`，公開 repo 只保留預設關閉的匯入器介面。
> 這份 ADR 修改 SPEC §11「Input permissions and external platform links」與 `AGENTS.md`、
> `docs/audio-sources.md` 中「不使用 `yt-dlp`」的規則，修改範圍只限本文件描述的個人模式。

## 背景

擁有者想要「貼 YouTube 連結就出譜」的使用方式（類似 Chordify），而不是每次先自己準備音檔再上傳。
chordflow 架在擁有者自己的電腦上、不收費、大多只有擁有者自己使用。

SPEC §11 原本規定：公開網址只能用於辨識與官方嵌入播放，不可自動執行 `yt-dlp`，也不可把公開網址當成下載授權。
這個原則對多人服務仍然成立；個人模式是擁有者自己承擔風險的例外，不是一般功能。

評估過的方案：

| 方案                | 說明                                                 | 結果                        |
| ------------------- | ---------------------------------------------------- | --------------------------- |
| A：只能上傳         | 維持現狀                                             | 不符合使用需求              |
| **B：個人本機模式** | 貼連結後由本機的匯入器下載音訊，之後照上傳的音訊處理 | **採用**，下載器放私有 repo |
| C：錄製系統聲音     | 瀏覽器播放時錄下系統輸出                             | 要即時播完整首、音質不穩定  |

已知的風險（擁有者已了解並接受）：

- YouTube 服務條款禁止未經許可下載內容；這是平台條款與著作權上的風險，由擁有者自行承擔。
- 下載器會因為 YouTube 改版而失效，需要跟著更新 `yt-dlp`。

## 決定

1. **公開 repo（`Qqqsse/chordflow`）不包含任何下載媒體的程式碼**，不相依 `yt-dlp`，CI 也不連到 YouTube。
   公開 repo 只有「外部匯入器」的用戶端：設定了匯入器位址與金鑰才會出現，沒設定就完全看不到。
2. **下載器在私有 repo `Qqqsse/chordflow-personal`**：一個獨立的小服務（Python、`yt-dlp`、`ffmpeg`），
   只接受 web 伺服器帶金鑰的呼叫，只回傳轉好的音訊，不保存任何東西。
3. **匯入的音訊照「使用者上傳」處理**：私人保存、只用於產生和弦譜草稿、30 天到期刪除、計入容量配額、可隨時刪除，
   權利稽核紀錄照記（見 `docs/audio-sources.md`）。
4. **安全措施**：
   - 只有管理員能用（不跟著 `AUDIO_UPLOAD_ROLES` 開放給會員）；
   - 每次匯入都記錄個人模式聲明（聲明版本 `personal-url-import-v1`，見下方），和上傳聲明分開記錄；
     按鈕旁顯示聲明全文，按下「產生和弦譜」即表示同意（原本是另外勾選，ADR-006 修改）；
   - 只接受單一 YouTube 影片網址；不接受播放清單、直播、會員限定或需要登入的影片；
   - 長度上限沿用 `AUDIO_MAX_DURATION_SECONDS`（15 分鐘），下載前先查長度；
   - 播放仍然使用 YouTube 官方嵌入播放器，不從下載的音訊提供播放；
   - 個人匯入產生的譜**不可發布到公開目錄**，只能留在個人譜庫（service 檢查加上資料庫條件約束，見「實作（階段 2）」）。

## 個人模式聲明 v1（`personal-url-import-v1`）

> 我確認這份音訊只供我自己在本機分析、產生個人使用的和弦譜草稿，不會公開或分享音訊與產生的譜。
> 我了解影片可以公開觀看不代表我有權下載或使用其中的音訊，相關責任由我自行承擔。

之後改措辭只能新增版本，不修改既有版本（和上傳聲明相同規則）。

## 架構

```text
瀏覽器（管理員）
  │ 貼上連結，按「產生和弦譜」（同時表示同意聲明）
  ▼
web（Next.js，公開 repo）── POST /v1/imports（Bearer 金鑰）──▶ 匯入器（私有 repo）
  │                                                           │ yt-dlp 下載音訊
  │ ◀──────────── WAV（單聲道 22.05 kHz 16-bit）＋資訊 ─────── │ ffmpeg 轉檔，刪除暫存
  ▼
沿用 createUpload：存到 artifact store、記錄聲明、建立 SourceReference
  ▼
自動排入任務 → worker（GET /worker/jobs/{id}/audio，和上傳相同）→ 完成後自動開譜
```

- 匯入器輸出單聲道 22.05 kHz 16-bit WAV：每分鐘約 2.6 MB，15 分鐘約 40 MB，在 50 MB 上限內；
  worker 目前只解碼 WAV，因此不需要等 ffmpeg 解碼器就能使用。
- 匯入器在 Docker Compose 裡是另一個服務，只在內部網路上，不對外開 port；由私有 repo 提供
  `compose.personal.yaml` 疊加在公開 repo 的 compose 上。

## 匯入器介面 v1

1.1.0 新增的 `POST /v1/lyrics`（歌詞）見 `docs/lyrics.md`。

公開 repo 的用戶端與私有 repo 的服務都以這份介面為準，介面變更要提高版本號並同時更新兩邊。

`GET /healthz` → `200 {"status": "ok", "interfaceVersion": "1.1.0"}`

`POST /v1/imports`

- 標頭：`Authorization: Bearer <URL_IMPORTER_TOKEN>`、`Content-Type: application/json`
- 內容：`{"url": "https://www.youtube.com/watch?v=..."}`
- 成功：`200`，內容為 `audio/wav`，標頭：

| 標頭                        | 內容                                       |
| --------------------------- | ------------------------------------------ |
| `x-content-sha256`          | 音訊的 SHA-256（小寫十六進位）             |
| `x-source-provider`         | `youtube`                                  |
| `x-source-id`               | 影片 ID                                    |
| `x-source-title`            | 標題（UTF-8 再做百分比編碼）               |
| `x-source-artist`           | 歌手或頻道名稱（百分比編碼，可能是空字串） |
| `x-source-duration-seconds` | 長度（秒，數字）                           |

- 失敗：JSON `{"error": {"code": "...", "message": "..."}}`

| HTTP | `code`               | 情況                                           |
| ---- | -------------------- | ---------------------------------------------- |
| 401  | `UNAUTHORIZED`       | 金鑰錯誤或缺少                                 |
| 422  | `URL_NOT_SUPPORTED`  | 不是單一 YouTube 影片網址（含播放清單）        |
| 422  | `SOURCE_TOO_LONG`    | 超過長度上限                                   |
| 422  | `SOURCE_UNAVAILABLE` | 私人、會員限定、需要登入、直播或地區限制的影片 |
| 413  | `AUDIO_TOO_LARGE`    | 轉檔後超過大小上限                             |
| 502  | `DOWNLOAD_FAILED`    | 下載或轉檔失敗（通常要更新 `yt-dlp`）          |

## 公開 repo 的設定

| 環境變數             | 說明                                                                            |
| -------------------- | ------------------------------------------------------------------------------- |
| `URL_IMPORTER_URL`   | 匯入器位址，例如 `http://url-importer:8090`；沒設定就關閉，畫面上看不到任何入口 |
| `URL_IMPORTER_TOKEN` | 和匯入器共用的金鑰（至少 32 字元，只放在 `.env`）；只設金鑰不會開啟             |

兩者都由私有 repo 的 `compose.personal.yaml` 傳給 web，公開 repo 的 `compose.yaml` 不含這些設定。

## 實作（階段 2）

- `server/uploads/url-importer.ts`：匯入器用戶端。先用 `source-url.ts` 取出影片 ID，只把重建的網址交給匯入器；
  核對影片 ID 與 SHA-256；標題與歌手正規化成 NFC、去除控制字元。網址與影片 ID 都不寫進日誌。
- `server/uploads/import.ts`、`POST /api/v1/audio-imports`：權限、設定、聲明與網址都在聯絡匯入器**之前**檢查，
  之後沿用 `createUpload`。請求會等到匯入完成才回應，上限約 5 分鐘。
- migration 0008：`audio_uploads.import_provider`／`import_source_id`（不可修改，供階段 3 嵌入播放）；
  `arrangements.personal_only` 與條件約束，個人匯入產生的編曲只能是 `private`，即使改了權利聲明也不行。
  任務完成就直接可看（ADR-006），譜仍只有自己（與管理員）看得到。
- 首頁與 `/uploads`：設定了匯入器的管理員會看到「貼上 YouTube 連結」（個人模式免登入，ADR-005）；在搜尋框貼上曲庫沒有的
  YouTube 連結，也會出現帶入網址的匯入按鈕，匯入後自動送出 `baseline` 任務
  （`docs/chord-recognition.md`），頁面顯示進度並在完成後打開譜；首頁「我的歌」列出匯入過的歌。WAV 上傳也有
  「產生和弦譜」按鈕，完成後仍進審查頁。影片標題的「Official Music Video」等字樣會去掉（`lib/song-title.ts`）。
- 測試不連網：e2e 使用合成音訊的假匯入器（`apps/web/e2e-db/fake-importer.mjs`）。

## ADR-006（已接受，擁有者 2026-12-23）：個人匯入的譜完成後直接打開

**背景**：擁有者實測後回報，匯入完還要看草稿、審查、發布，操作不直覺；畫面也沒有調性與 capo。

**與 SPEC 的差異**：SPEC §10 規定「分析完成不等於自動發布」，本文件原本要求每次勾選聲明。

**做法**：

1. 只有個人匯入（`arrangements.personal_only`）的任務，在完成的同一個交易裡經 `needs_review` 轉為 `published`
   （操作者 `system`、代碼 `PERSONAL_IMPORT`），狀態機本身不變。資料庫條件約束保證這種譜只能是 `private`，
   所以這裡的「發布」只是讓擁有者自己能打開。
2. 其他來源（上傳音訊、歌詞）的草稿照舊要人工審查。
3. 聲明改為按下按鈕即表示同意，聲明全文顯示在按鈕下方，版本照樣記錄。
4. 由音訊產生的譜開啟時套用**建議** capo（`suggestCapo`，比較整首歌的指法難度），畫面註明是建議，不宣稱最佳
   （SPEC §5）；讀者可以改，已儲存的看譜設定優先。
5. 譜頁註明和弦、調性與拍速是程式推估，可以編輯。

## 實作階段

1. **私有 repo 匯入器**：完成（2026-12-13）。
2. **公開 repo 用戶端**：完成（2026-12-19）。
3. **看譜時嵌入播放**：用保存的影片 ID 顯示 YouTube 官方嵌入播放器，和弦跟著播放時間走（M9 同步時間軸）。完成（2026-12-23），
   做法見 `docs/viewer.md`「同步播放」。這個版本之前產生的譜沒有時間資料，要在「我的音訊」重新產生。
