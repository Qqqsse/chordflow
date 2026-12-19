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
   - 每次匯入都要勾選個人模式聲明（新的聲明版本 `personal-url-import-v1`，見下方），和上傳聲明分開記錄；
   - 只接受單一 YouTube 影片網址；不接受播放清單、直播、會員限定或需要登入的影片；
   - 長度上限沿用 `AUDIO_MAX_DURATION_SECONDS`（15 分鐘），下載前先查長度；
   - 播放仍然使用 YouTube 官方嵌入播放器，不從下載的音訊提供播放；
   - 個人匯入產生的譜**不可發布到公開目錄**，只能留在個人譜庫（實作時加檢查與測試）。

## 個人模式聲明 v1（`personal-url-import-v1`）

> 我確認這份音訊只供我自己在本機分析、產生個人使用的和弦譜草稿，不會公開或分享音訊與產生的譜。
> 我了解影片可以公開觀看不代表我有權下載或使用其中的音訊，相關責任由我自行承擔。

之後改措辭只能新增版本，不修改既有版本（和上傳聲明相同規則）。

## 架構

```text
瀏覽器（管理員）
  │ 貼上連結 + 勾選聲明
  ▼
web（Next.js，公開 repo）── POST /v1/imports（Bearer 金鑰）──▶ 匯入器（私有 repo）
  │                                                           │ yt-dlp 下載音訊
  │ ◀──────────── WAV（單聲道 22.05 kHz 16-bit）＋資訊 ─────── │ ffmpeg 轉檔，刪除暫存
  ▼
沿用 createUpload：存到 artifact store、記錄聲明、建立 SourceReference
  ▼
「用這份音訊產生草稿」→ worker（GET /worker/jobs/{id}/audio，和上傳相同）
```

- 匯入器輸出單聲道 22.05 kHz 16-bit WAV：每分鐘約 2.6 MB，15 分鐘約 40 MB，在 50 MB 上限內；
  worker 目前只解碼 WAV，因此不需要等 ffmpeg 解碼器就能使用。
- 匯入器在 Docker Compose 裡是另一個服務，只在內部網路上，不對外開 port；由私有 repo 提供
  `compose.personal.yaml` 疊加在公開 repo 的 compose 上。

## 匯入器介面 v1

公開 repo 的用戶端與私有 repo 的服務都以這份介面為準，介面變更要提高版本號並同時更新兩邊。

`GET /healthz` → `200 {"status": "ok", "interfaceVersion": "1.0.0"}`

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

## 公開 repo 的設定（實作時新增）

| 環境變數             | 說明                                                      |
| -------------------- | --------------------------------------------------------- |
| `URL_IMPORTER_URL`   | 匯入器位址，例如 `http://url-importer:8090`；沒設定就關閉 |
| `URL_IMPORTER_TOKEN` | 和匯入器共用的金鑰（至少 32 字元，只放在 `.env`）         |

## 實作階段

1. **私有 repo 匯入器**：服務、測試（不連網，用 ffmpeg 合成的音訊測試轉檔）、Dockerfile、`compose.personal.yaml`。
2. **公開 repo 用戶端**：設定、管理員限定的 `/uploads`「從連結匯入（個人模式）」、新增 `personal-url-import-v1` 聲明版本、
   呼叫匯入器並沿用 `createUpload`、保存來源連結以便之後嵌入播放、禁止發布的檢查；API 次版本號 +1。
3. **看譜時嵌入播放**：用保存的影片 ID 顯示 YouTube 官方嵌入播放器，和弦跟著播放時間走（M9 同步時間軸）。
