# 安全與內容權利

## 帳號與身分驗證

- 現階段登入與邀請畫面是隱藏的（下方 ADR-005）；以下規則在 `LOCAL_OWNER_MODE=false` 時適用，程式與測試都保留。
- **邀請制**：沒有公開註冊（better-auth 的 sign-up 端點已停用）。第一位管理員只能用本機 CLI
  `pnpm admin:create` 建立一次；之後的會員與管理員都透過 `/admin` 產生的邀請連結。
- **邀請碼**：32 bytes 隨機值，只在建立時顯示一次；資料庫只存 SHA-256 雜湊。7 天有效、只能用一次
  （以單一條件式 UPDATE 認領，不會被重複使用）；email 重複等失敗會釋出邀請讓對方重試。
  連結把 token 放在 URL fragment（`#token=`），不會出現在伺服器紀錄或 Referer。
- **密碼**：Argon2id（19 MiB、t=2、p=1），長度 12–128。
- **Session**：存在資料庫，HTTP-only、SameSite=Lax cookie，`APP_BASE_URL` 為 https 時加上 Secure；14 天到期。
- **CSRF**：better-auth 端點檢查 Origin 是否為信任來源；我們自己的寫入 API（例如建立／接受邀請）
  要求 `Origin` 等於 `APP_BASE_URL`，否則回 `403 CSRF_REJECTED`。
- **速率限制**：better-auth 內建（一般端點每分鐘 300 次，因為每次瀏覽頁面都會讀取 session；密碼登入每分鐘 10 次，可用 `AUTH_SIGN_IN_PER_MINUTE` 調整）；
  接受邀請每 15 分鐘 10 次；提交生成任務每分鐘 20 次。
  只有在 `TRUST_PROXY=true`（反向代理會覆寫 `X-Forwarded-For`）時才依 client IP 計算。單一程序記憶體計數，
  多程序部署需改用共用儲存。
- **授權全在伺服器端**：見 `docs/api-contract.md` 的存取規則表。看不到與不存在都回 404。
- **個人資料不進快取 HTML**：登入狀態由瀏覽器端讀取 `/api/auth/get-session`，伺服器渲染的頁面
  （以及 service worker 快取的離線頁）不含使用者名稱。
- **離線資料隔離**：登入後的離線譜存在 `user:<id>` 命名空間；登出時先刪除該帳號的離線資料再結束 session。
  未登入時使用 `guest` 命名空間。
- **Demo 模式**：沒有帳號功能，只提供合成與公有領域內容。

## 網址與外部內容

- 使用者輸入的網址只做**解析**，永遠不會由伺服器抓取。只辨識 https 的 YouTube 與 Spotify 歌曲連結；
  其他主機、http、內部 IP（含 `169.254.169.254`）、帶帳密或非預設 port 的網址一律拒絕。
- 公開網址不等於可以分析音訊的授權：音訊分析需要 `analysis_permitted` 與 `audio_analysis` 權限。
- 公開 repo 不抓取歌詞；個人模式的歌詞查詢在私有 repo，歌詞只能放進資料庫保證為私人的譜（ADR-007，`docs/lyrics.md`）。
- 公開 repo 不提供 `yt-dlp` 或任何下載路徑。個人模式（ADR-004）的下載器在私有 repo，公開 repo 只有預設關閉、管理員限定的匯入器用戶端。
- 生成任務在排隊前就檢查權利：參考歌詞必須宣告可用的歌詞權利；來源分析必須有明確的分析授權。
  CPU mock worker 不會取得任何音訊。

## Worker 憑證

- worker API 只接受 `Authorization: Bearer <WORKER_TOKEN>`（至少 32 字元，以摘要做常數時間比較），
  不接受使用者 session；未設定時回 503。輪替：把舊 token 放進 `WORKER_TOKEN_PREVIOUS`、重啟 web、
  把 worker 換成新 token，最後清空 `WORKER_TOKEN_PREVIOUS`。
- 每個 worker 回報都必須帶對 worker id 與租約 token；worker 不需要對外 port，只需連到 web。
- worker 回報的錯誤訊息會先移除網址與絕對路徑再存檔與顯示；worker 紀錄不含 token、歌詞或網址。

## 內容權利

- 軟體授權（MIT）與歌曲內容權利無關。權利依素材分開記錄：歌詞、和弦譜、音訊。
- 可見度（private／shared／public）與再散布權利是兩回事；`shared`／`public` 必須歌詞與譜都具備可再散布的權利，
  `unknown` 一律不公開（fail closed）。
- fixtures 只含虛構內容與公有領域歌曲（來源見 `fixtures/README.md`）。
- **權利稽核紀錄**：建立編曲、變更可見度或權利、發布修訂，都會在同一個交易中寫入 `arrangement_audit_events`
  （操作者、時間、變更前後的可見度與權利）。資料庫觸發器禁止修改或刪除紀錄；唯一例外是刪除帳號時把操作者設為空值。
  管理員可在譜頁的「權利紀錄」檢視。
- **使用者上傳的音訊**（`docs/audio-sources.md`）：存在 `AUDIO_UPLOAD_DIR`，不經過任何網址提供，API 也不回傳儲存位置；
  只有上傳者與管理員能列出或分析。每次上傳都要勾選版本化的權利聲明，聲明紀錄只能新增（刪帳號時只匿名化）。
  格式依檔頭判斷，不相信副檔名或 MIME；有大小上限、每人配額、上傳限速，並可由管理員停用個別帳號的上傳權。
  撤回或過了保留期限就刪除檔案並撤銷分析權限，還需要它的任務會被取消。

## 其他

- 錯誤回應不含錯誤訊息細節或 stack；伺服器紀錄只寫 requestId、路徑、錯誤名稱與代碼，不寫請求內容或查詢字串。
- 安全標頭（`apps/web/src/lib/security-headers.ts`）：`Content-Security-Policy`、`X-Content-Type-Options: nosniff`、
  `Referrer-Policy: strict-origin-when-cross-origin`、`X-Frame-Options: DENY`、`Permissions-Policy`。
  CSP 只允許本站來源（`default-src 'self'`、`connect-src 'self'`、`object-src 'none'`、
  `frame-ancestors 'none'`、`base-uri 'self'`、`form-action 'self'`）；開發伺服器另外允許 `unsafe-eval`。
  唯一的外部來源是 `frame-src https://www.youtube-nocookie.com`：個人匯入的譜用 YouTube 官方嵌入播放器播放（ADR-004），
  讀者按下播放才載入；以 `postMessage` 溝通並核對來源，不在本站執行任何第三方 script。
  Playwright 會檢查標頭，並確認看譜、離線儲存與搜尋頁面沒有 CSP 違規。

### ADR-002（已接受，擁有者 2026-11-02）：CSP 允許 inline script／style

Next.js App Router 會把 hydration 資料寫成 inline script，而 SSG 頁面（`/demo/*`）與 service worker 快取的頁面
無法帶每次請求的 nonce。改用 nonce 會讓所有頁面變成動態渲染，失去靜態示範頁與離線快取。因此 `script-src` 與
`style-src` 允許 `'unsafe-inline'`。風險的緩解：所有使用者內容（歌詞、和弦、標題）都經 React 轉義，程式中沒有
`dangerouslySetInnerHTML`，ChordPro 當資料解析而非 HTML；不載入任何第三方來源，且 `connect-src` 限本站，
即使注入成功也無法把資料送到外部網域（以 `fetch`／XHR 而言）。若日後頁面全部改為動態渲染，可改用 nonce 並移除 `'unsafe-inline'`。

- 秘密只從環境變數注入；`.env` 不進版控；CI 以 gitleaks 掃描歷史。

### ADR-005（已接受，擁有者 2026-12-19）：單人本機使用可以免登入

SPEC §12 要求登入。擁有者目前只有自己在同一台電腦上使用，因此加入預設關閉的 `LOCAL_OWNER_MODE=true`：
送到本機位址的請求直接視為擁有者（管理員）。私有 repo 的 `compose.personal.yaml` 會開啟它；公開 repo 的
`compose.yaml` 不含這個設定，維持必須登入。

- **代價**：能使用這台電腦的人或程式都等於管理員，可以看、改、刪所有譜與音訊。
- **只限本機**：`APP_BASE_URL` 不是 `localhost`／`127.0.0.1`／`[::1]`，或 `TRUST_PROXY=true` 時，登入相關請求直接出錯，
  不會默默放行。Compose 的 port 也只綁 `127.0.0.1`。
- **每個請求都檢查**：`Host`（與 `X-Forwarded-Host`）必須等於 `APP_BASE_URL` 的主機，擋下 DNS rebinding 與代理；
  其他網站以子資源方式載入時視為未登入；寫入仍需同源 `Origin`。
- **登入功能暫時隱藏**（擁有者 2026-12-23）：開啟這個模式時，畫面沒有登入、登出與邀請；`/login`、`/invite` 會回首頁，
  `/admin` 不顯示邀請管理；用別的位址（例如 `127.0.0.1`）開需要擁有者的頁面，會導向 `APP_BASE_URL`。
  隱藏只影響畫面：帳號程式、API 與伺服器端權限檢查都保留，不是擁有者的請求仍然會被拒絕。
- **改回登入**：設 `LOCAL_OWNER_MODE=false` 後登入與邀請畫面會重新出現；再執行 `admin:create`，原本的擁有者帳號會加上 email 與密碼，譜都保留。
  開放給手機、區網、Tailscale 或其他人之前必須先這樣做。
- 實作：`apps/web/src/server/auth/local-owner.ts`；測試：`local-owner.test.ts`、`auth.integration.ts`、
  `e2e-db/local-owner.spec.ts`。畫面的隱藏規則集中在 `apps/web/src/server/auth/page-access.ts`。
