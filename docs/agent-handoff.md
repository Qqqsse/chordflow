# Agent 交接文件

給下一個 session 的持久上下文（SPEC §17）。每個任務結束時更新。
接手前請先讀 `docs/agent-onboarding.md`（全貌、怎麼跑、踩過的坑、下一步）。

## 進行中的工作（每項開始前更新；接手時先看這裡）

> 規則：每開始一項工作，先在這裡把狀態改成「進行中」並寫下計畫，commit 並推送到
> session 使用的功能分支（雲端時期是 `claude/beautiful-maxwell-h4wqaz`），再寫程式。完成並合併到 `main` 後改成「完成」。
> 若 session 中斷：切到該分支，`git log origin/main..HEAD` 看已提交的部分，依下表「接手方式」繼續。
>
> **目前狀態（2026-11-02）：雲端額度已用完，之後全部在擁有者的本機開發**（Windows 11、RTX 5090、Docker Desktop；
> Python／Node 使用專屬 conda 環境 `chordflow`，不使用 base，見 `docs/agent-onboarding.md` §6）。
> 擁有者已接受 ADR-002、ADR-003，並決定音訊上傳規則（`docs/audio-sources.md`「擁有者決定」）。
> 本機基準品質閘門已通過（PR #8）。M8-1 音訊上傳已合併（PR #9）。
> **2026-11-18 起 repo 公開於 `Qqqsse/chordflow`**：以改寫後的歷史重新建立（舊 merge commit 的個人信箱換成 GitHub noreply，雲端 session 的 commit 簽章因改寫而移除，所以所有 hash 都變了；文件中的 hash 已全部換成新的）。PR #1～#10、Actions 紀錄與舊分支在私人封存 repo `Qqqsse/chordflow-archive`（本機遠端名稱 `archive`）。
> M8-2 已合併（PR #10）。**個人模式階段 2 與 M8-3 第二步已寫完，等 PR #3 合併**（見下表第 10 項）。

| #   | 工作                                         | 狀態                                                                                    | 計畫與接手方式                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | M7 補完：使用者重試失敗任務、worker 狀態面板 | **完成**（PR #3 已合併，`90ae68c`）                                                     | 重試＝新任務（`retry_of_job_id`，migration 0005），原任務不變；`POST /generation-jobs/{id}/retry`、`GET /workers`；API 1.2.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2   | M9：審查差異比對                             | **完成**（PR #4 已合併，`2c44926`）                                                     | `diffCharts`（`packages/chart-schema/src/chart-diff.ts`）依 id 或內容（LCS）對齊段落與行，和弦依位置再依名稱比對；`/admin/jobs/[id]` 顯示最新衍生修訂與草稿的差異（`review-diff.tsx`、`diff-labels.ts`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3   | M9：權利稽核紀錄                             | **完成**（PR #5 已合併，`7d15dbc`）                                                     | `arrangement_audit_events`（migration 0006，觸發器禁止修改／刪除，只允許刪帳號時把操作者設為 NULL）；`editor.ts` 三個寫入函式在同一交易記錄並明確帶入操作者；`GET /arrangements/{id}/audit`、`/admin/arrangements/[id]/audit`；API 1.3.0。另：`AUTH_SIGN_IN_PER_MINUTE`（預設 10）讓 e2e 可調高登入限速                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 4   | M9：和弦位置／段落編輯器                     | **完成**（PR #6 已合併，`25fecaf`）                                                     | `apps/web/src/components/editor/`：純 reducer `editor-state.ts`（移動／新增／改名／刪除和弦、段落類型與名稱；無效輸入不改變譜）與 `chart-editor.tsx`；`/admin/arrangements/[id]/edit`；儲存為新修訂並可發布                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 5   | M8 雲端準備                                  | **完成**（PR #6 已合併，`25fecaf`）                                                     | 設計文件 `docs/audio-sources.md`（ADR-003，擁有者 2026-11-02 接受）：SourceProvider、使用者上傳與權利聲明、檔案檢查、worker 以 `GET /worker/jobs/{id}/audio` 取得音訊、保留與刪除                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 6   | 本機環境與基準品質閘門（Windows）            | **完成**（PR #8 已合併，`8716a0f`）                                                     | conda 環境 `chordflow`（Python 3.12、Node 22、corepack 的 pnpm 10.28）；`pnpm install --frozen-lockfile` 後依 AGENTS.md 跑品質閘門，Windows 特有的問題記在 onboarding §7                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 7   | M8-1：音訊上傳 API、權利聲明、檔案儲存       | **完成**（PR #9 已合併，`5301cca`）                                                     | migration 0007：`audio_uploads`、只能新增的 `audio_rights_declarations`、`audio_upload_blocks`；`/api/v1/audio-uploads`（GET、multipart POST、DELETE）與管理員的 `/audio-upload-blocks/{id}`；依檔頭判斷格式、串流寫入並算 SHA-256、配額與限速；撤回或到期時撤銷來源、取消還需要它的任務（`SOURCE_NOT_AUTHORIZED`）並刪檔；web 啟動時與每 6 小時清理；`/uploads`、`/terms`；API 1.4.0。細節見 `docs/audio-sources.md`「實作（M8-1）」                                                                                                                                                                                                                                                                                                                                        |
| 8   | M8-2：worker 取得上傳的音訊                  | **完成**（PR #10 已合併，`088f095`）                                                    | 契約 1.1.0／API 1.5.0：`GET /worker/jobs/{id}/audio`（持租約才能下載，附 SHA-256、格式、長度上限）；worker 下載到暫存並驗證摘要、WAV 以標準庫檢查長度，用完即刪；CPU mock 取得音訊後誠實回報 `MODEL_UNAVAILABLE`。「用這份音訊產生草稿」按鈕延到 M8-3。細節見 `docs/audio-sources.md`「實作（M8-2）」                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 9   | M8-3：GPU worker                             | **進行中**（`claude/m8-3-gpu-baseline`）                                                | 第一步完成（本分支）：Docker 容器與 `chordflow-gpu`（torch 2.11+cu128）都用得到 RTX 5090；`chordflow_worker.baseline`（只用 numpy 的 chromagram＋三和弦模板＋Viterbi，不輸出信心值）與 `evaluate`（合成訊號、accuracy 與分界 F1），見 `docs/chord-recognition.md`。下一步：擁有者自錄的評估集、接上生成任務、學習式模型授權表、`compose.gpu-nvidia.yaml`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 10  | 個人模式：貼 YouTube 連結匯入（ADR-004）     | **階段 1、2 完成，PR #3 待合併**（`claude/personal-url-import-client`，已含 PR #1、#2） | 階段 1：私有 repo `Qqqsse/chordflow-personal` 的匯入器與啟動腳本（`start.ps1`、`create-admin.ps1`、`stop.ps1`）。階段 2（`990f744`）：`baseline` 處理器接上生成任務、`POST /audio-imports`、`/uploads` 貼連結表單、migration 0008；API 1.6.0、worker 契約 1.2.0。真實 YouTube 連結已由擁有者實測成功（2026-12-20）。擁有者回報「貼連結沒反應」：當時沒有任何帳號，且首頁搜尋框只查曲庫；已改為免登入（ADR-005）並把匯入表單放到首頁。階段 3：看譜時用官方嵌入播放器同步。設計見 `docs/personal-url-import.md`                                                                                                                                                                                                                                                                |
| 11  | 匯入流程簡化與和弦辨識改善                   | **完成，PR #3 待合併**（同分支）                                                        | `275588b`：`chordflow_worker.chords`（調音校正、拍點、調性、拍號、低音）；`fc6de20`：`suggestCapo`；`77304c7`：個人匯入完成後直接開譜、首頁「我的歌」、譜頁顯示原調／capo／拍號／拍速與小節線（ADR-006，與 SPEC §10 不同，擁有者 2026-12-23 接受）。以擁有者匯入的真實歌曲在本機服務實測：約 5.5 秒開譜，得到 Bb、capo 3（G 指法）、4/4、92；與網路上的參考譜逐小節相同 88.6%（舊版逐拍 55.7%；只有一首歌，且參數曾以同一首挑選）。檢查（2026-12-23）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 878（含 PostgreSQL）、Playwright 61、pytest 143。未做：以新流程重新下載 YouTube（匯入器沒有改動）、歌詞、七和弦等。改版前就在「待審查」的草稿會被去重沿用，仍會打開舊草稿；片名含「Official…」的會重新分析                             |
| 12  | 升級 Next.js 修補已知漏洞                    | **完成，PR #3 待合併**（同分支）                                                        | `6745ce2`：`next` 與 `eslint-config-next` 16.4.3 → 16.4.6，Next.js 的 7 項公告全部消失，`pnpm build` 不再因安全公告先失敗一次。檢查（2026-12-23）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 878、Playwright 61、pytest 143。`pnpm audit` 剩 9 項（原 16），都不是 Next.js 本身：vite 8.3.5（critical，需 8.3.7）、cross-spawn 7.0.6（1 critical、2 high，需 7.1.1）、esbuild、minimatch、semver（見第 13 項）                                                                                                                                                                                                                                                                                                                          |
| 13  | 修補其餘套件的已知漏洞                       | **完成，PR #3 待合併**（同分支）                                                        | `57bd6fd`：`pnpm audit` 由 9 項（加上當天新公布的 better-auth 一項）降為 0。cross-spawn 7.1.2、semver 6.3.2／7.8.6 更新 lockfile；typescript-eslint 8.72 → 8.77（帶來 minimatch 11）；better-auth 1.7.12 → 1.7.16（通報的手機號碼外掛本專案沒有使用）；vite 8.3.8 列為根目錄開發相依（它是 Vitest 自動安裝的 peer，`pnpm update` 更新不到）；`@esbuild-kit/core-utils` 的 esbuild 以 `overrides` 指定 0.25（`pnpm-workspace.yaml`，drizzle-kit 不再依賴它後可移除，已確認 `db:generate` 正常）。新規則要求的寫法一併修正：`Database` 型別改為連線與交易的共同父類別，另有 `DatabaseConnection`。檢查（2026-12-23）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 878、Playwright 61、pytest 143。ESLint 9 已停止支援，升到新主版本尚未處理 |
| 14  | 看譜時同步播放（ADR-004 階段 3）             | **完成，PR #3 待合併**（同分支）                                                        | worker 契約 1.3.0／API 1.7.0：完成回報可附 `draft.timing`；個人匯入完成時同一交易寫入 `recordings`、`arrangement_recordings`（`exact_audio_match`）與 `recording_syncs`，時間不進和弦譜（SPEC §4）。譜頁嵌入 YouTube 官方播放器、標出目前和弦、點和弦跳轉、可跟隨捲動（`docs/viewer.md`「同步播放」）；CSP 只多開放 `frame-src https://www.youtube-nocookie.com`。首頁「我的歌」加上產生時間以分辨同名的譜。檢查（2026-12-23）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 898（含 PostgreSQL）、Playwright 62、pytest 146。本機服務以擁有者的歌與真正的 YouTube 播放器實測：標示、跳轉、跟隨捲動、手機版面正常；沒有以人耳核對時間準不準。限制：舊譜要重新產生才有時間；分頁模式不自動翻頁。當時發現的歌名外洩見第 15 項                |
| 15  | 修正私人作品的歌名外洩                       | **完成，PR #3 待合併**（同分支）                                                        | `a9986ac`：一份編曲都看不到的作品，對該讀者視為不存在（管理員除外）。搜尋在資料庫查詢時就過濾，筆數與分頁也不透露；`/works/[id]`、`/recordings/[id]` 回 404，來源網址查詢不透露已知來源。沒有任何編曲的作品只有管理員看得到。SQL 與 `canViewArrangement` 以所有可見性×權利×身分的組合互相核對。本機服務實測：外人搜尋不到、作品與錄音 404，擁有者正常。檢查（2026-12-23）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 900（含 PostgreSQL）、Playwright 64、pytest 146                                                                                                                                                                                                                                                                    |
| 16  | 暫時隱藏登入功能                             | **完成，PR #3 待合併**（同分支）                                                        | 擁有者 2026-12-23 要求：現階段只有自己使用，不需要登入功能。個人模式（`LOCAL_OWNER_MODE=true`）不再出現登入、登出、邀請與帳號字樣；`/login`、`/invite` 回首頁，用別的位址開需要擁有者的頁面會導向 `APP_BASE_URL`（`server/auth/page-access.ts`）。登入程式、API、測試與伺服器端權限檢查都保留，設為 `false` 即可恢復；`LOCAL_OWNER_MODE` 的預設值沒有改，私有 repo 的啟動腳本本來就會開啟。已修改 SPEC §1、§2、§12 等、AGENTS 硬性規則、ADR-005 與相關文件。檢查（2026-12-23）：format、lint、typecheck、build、licenses、compose config 通過；Vitest 898、Playwright 63、pytest 146                                                                                                                                                                                         |
| 17  | 在譜上加歌詞（ADR-007）                      | **完成，PR #3 待合併**（同分支）                                                        | 擁有者 2026-12-25 要求。`0800c83` 契約（RecordingSync 1.1.0、worker 1.4.0、API 1.8.0）與 worker 人聲活動；`e8c93da` 讀取、對齊、排版（純函式）；`bd0c05e` 伺服器、API、譜頁；`fc96328` 落字改用人聲活動與句尾長音。私有匯入器介面 1.1.0（`POST /v1/lyrics`，LRCLIB）。做法、實測數字與限制見 `docs/lyrics.md`。檢查（2026-12-25）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 926（含 PostgreSQL）、Playwright 65、worker pytest 150、私有 repo pytest 73。本機服務以擁有者的兩首歌實測：自動找到歌詞、對齊、播放時標出唱到的行。沒有以人耳核對時間；自行貼上與邊聽邊點只以合成歌詞在 Playwright 測過。限制：舊譜要重新產生才會自動對齊；整首只移動固定秒數。下一步（待擁有者同意）：和弦辨識加入七和弦、sus、低音、小節線中途修正       |
| 18  | 和弦辨識：七和弦、sus、低音、小節線          | **完成，PR #3 待合併**（同分支）                                                        | 擁有者 2026-12-28 同意。`32adb99`：只改 `services/ai-worker`（契約不變）。和弦、低音、小節位置一起解碼；加入 7、maj7、m7、m7b5、sus4；重複段落互相補強；拍點嚴格維持速度；不規則小節之後能恢復。以擁有者的兩首歌對照參考譜（新舊同一把尺）：根音 88.3→95.6%、58.7→85.4%，小節起點 100→100%、57.5→100%；數字偏樂觀，見 `docs/chord-recognition.md`。檢查（2026-12-28）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 926（第一次有一項因電腦忙碌逾時，重跑全過）、Playwright 65、pytest 158。本機服務已重建並以一首歌實測。舊譜不會自動更新，要重新產生。未做：add9、dim、轉調、真實錄音評估集                                                                                                                                              |
| 19  | 補上斜線和弦的指法圖                         | **完成，PR #3 待合併**（同分支）                                                        | 擁有者 2026-12-28 要求。`281f923`：盤點出 62 個斜線和弦沒有指法，用常用開放指法與可移動樣板補齊，另加低把位 maj7 樣板；驗證規則不變，`B7/D#` 仍刻意保留為沒有指法的示範。測試保證辨識器會寫出的和弦在 12 個根音都有指法。檢查（2026-12-28）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 976、Playwright 65、pytest 158。本機服務已重建，實測一首歌的 23 個和弦都有圖                                                                                                                                                                                                                                                                                                                                                                     |
| 20  | 小節切分：同一和弦被切成兩個小節             | **完成，PR #3 待合併**（同分支）                                                        | 擁有者 2026-12-28 回報。`b0cc764`：主因是該譜由舊版辨識產生（同和弦被小節線切開，四首合計舊版 38 處、第 18 項之後 5 處），重新產生即可；另在歌詞行畫出小節線，並把安靜後提早進來的短小節併入下一小節。檢查（2026-12-28）：format、lint、typecheck、build、licenses、secrets、compose config 通過；Vitest 976、Playwright 65、pytest 159。本機服務已重建並重新產生該譜確認。未做：和弦落在句尾哪個字仍是推估                                                                                                                                                                                                                                                                                                                                                                  |
| 21  | 和弦辨識：add9、沒有貝斯的段落、A/C# 與音名  | **進行中**（同分支）                                                                    | 擁有者 2026-12-31 以第三首歌的參考譜回報。逐拍比對：同根音 85.5%，錯誤集中在沒有貝斯的第一段主歌（Cadd9 誤為 D）。做法：`chords.py` 加入 add9、貝斯安靜時改看較高的低音、減少把第一轉位誤認為 m7b5；`packages/music-theory` 依指法調拼寫移調後的音名（A/C# 不寫成 A/Db）。三首有參考譜的歌與合成案例都不能變差才採用                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 進度（2026-11-02）

| Milestone                       | 狀態                                       | 說明                                                                                                         |
| ------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| M0 基礎建設                     | **完成**                                   | Monorepo、工具鏈、Docker 基礎、CI 綠燈                                                                       |
| M1 和弦譜 schema 與領域模型     | **完成、已凍結**（擁有者 2026-10-24 確認） | 變更需版本號、fixtures、測試                                                                                 |
| M2 樂理                         | **完成**                                   | `packages/music-theory`，見 `docs/music-theory.md`                                                           |
| M3 ChordPro                     | **完成**                                   | `packages/chordpro`，見 `docs/chordpro.md`；API 路由待 M6（需身分驗證）                                      |
| M4 看譜器                       | **完成**                                   | 見 `docs/viewer.md`（含 ADR-001，已接受）                                                                    |
| M5 指法／播放模式／PWA          | **完成**                                   | 見 `docs/offline-and-voicings.md`                                                                            |
| M6 PostgreSQL／搜尋／帳號／修訂 | **完成**（含個人譜庫與 CSP）               | 見 `docs/api-contract.md`、`docs/security-and-rights.md`                                                     |
| M7 生成任務與 CPU mock worker   | **完成**                                   | 見 `docs/generation-jobs.md`                                                                                 |
| M8 本機 GPU 推論                | **M8-1、M8-2 完成**；M8-3 進行中           | 全部在擁有者本機進行；見 `docs/audio-sources.md`                                                             |
| M9 審查與發布改進               | **部分完成**                               | 已完成：審查差異比對、權利稽核紀錄、和弦／段落編輯器。尚餘：同步時間軸看譜、LLM 結構化建議、指法轉換排序改進 |

## 目前已有的內容

- **Workspace：** pnpm 10、Node ≥ 22.12、TypeScript 6.0 strict（`noUncheckedIndexedAccess`）、ESLint 9
  含型別檢查（`strictTypeChecked`）、Prettier、Vitest 5 projects（`apps/*`、`packages/*`）、Playwright 1.63
  （鎖定為雲端 session 預裝 Chromium 對應的版本）。
- **apps/web：** Next.js 16.4 App Router、React 19.3、Tailwind 4、`lang="zh-TW"`。
  路由：`/`、`/demo`（列表）、`/demo/[arrangementId]`（SSG，使用驗證後的 fixtures）、`GET /api/v1/health`。
  `src/lib/api/envelope.ts` = 唯一的 `/api/v1` envelope。`src/server/catalog/*` = `CatalogRepository`
  介面 + 經驗證的記憶體實作（`getDemoCatalog()`）。
- **packages/chart-schema：** v1 契約——見 `docs/schema-decisions.md`。JSON Schema 在 `json-schema/`
  （用 `pnpm --filter @chordflow/chart-schema generate:json-schema` 重新產生；有測試偵測不一致）。
- **packages/music-theory：** 和弦 parser（型別化錯誤）、依調拼寫、移調、移調夾、羅馬數字／Nashville、
  `transposeChartDisplay` 整譜顯示轉換、`changeCapo` 兩種模式。無執行期相依（未使用 Tonal.js）。
- **packages/chordpro：** ChordPro 子集匯入（預覽、行號錯誤、保留未知指令、capo 解讀必須明確選擇）與匯出
  （明確段落標記、跳脫、刻意遺失的資訊已列出）。
- **看譜器（apps/web `components/viewer`）：** 和弦區塊排版、移調／移調夾（兩種模式）／按法或實際音／
  羅馬級數與 Nashville／字級、快捷鍵；`/demo/[arrangementId]` 使用。
- **packages/guitar-voicings：** 指法驗證、精選與可移動指法庫、推薦排序、選擇順序、指法圖幾何。
- **播放模式與離線：** 連續自動捲動（尊重減少動態）、分頁模式、IndexedDB 離線儲存、`/offline` 譜庫、service worker、manifest。
- **資料庫與 API（M6）：** Drizzle schema／migrations（含不可變修訂等觸發器）、PostgreSQL repository 與搜尋、
  `/api/v1` 讀取與寫入路由、OpenAPI、伺服器端存取規則、better-auth 邀請制帳號（Argon2id）、
  ChordPro 匯入與交易式發布、`/search`、`/charts/[id]`、`/login`、`/invite`、`/admin`、`/admin/import`。
- **fixtures：** 新增公有領域歌曲〈送別〉與〈Amazing Grace〉（和弦自編），來源與權利見 `fixtures/README.md`。
- **生成任務（M7）：** migration `0003`（任務、轉換紀錄、artifact manifest、worker 在線狀態；觸發器照抄 TS 狀態機）、
  `src/server/jobs/*` 協調器（權利檢查、冪等 key、相同請求去重、配額、租約、退避重試、交易式完成、審查）、
  `/api/v1/generation-jobs*` 與 `/api/v1/worker/jobs/*`（`WORKER_TOKEN` bearer，可輪替）、
  `/admin/generate`（送出與即時狀態）與 `/admin/jobs/[id]`（草稿審查：標記、建議、修改後發布、退回）。
- **services/ai-worker：** Pydantic 契約（與 OpenAPI／fixtures 比對）、stdlib HTTP client、工作迴圈
  （`run`／`--once`／`--drain`）、八階段 CPU mock 流程、測試用假審查器、本機 artifact store。只依賴 pydantic。
- **Docker：** `compose.yaml`（postgres:17-alpine 含 volume、web 只綁 loopback、profile `worker`），
  `deploy/compose.public.yaml`（接入既有代理網路），web（standalone、非 root、healthcheck）與 worker 的
  Dockerfile。`compose.gpu-nvidia.yaml` 刻意延到 M8。
- **CI**（`.github/workflows/ci.yml`）：web（格式、lint、型別檢查、單元測試、建置、Playwright）、worker pytest、
  compose 設定 + 映像建置、gitleaks 歷史掃描 + `pnpm licenses:check`。

## Commits

| Hash    | 訊息                                                                       |
| ------- | -------------------------------------------------------------------------- |
| fddeddf | docs: add SPEC and kickoff brief with standard folder layout               |
| f8f9581 | chore: bootstrap monorepo                                                  |
| 40749fc | chore: add docker base                                                     |
| 2182b07 | ci: establish quality gates                                                |
| 68f5355 | feat(schema): chart v1                                                     |
| 228f305 | test(schema): exhaustive fixture validation                                |
| db0c59e | feat(web): in-memory catalog repository and validated demo charts          |
| 496dbf9 | docs: architecture overview and agent handoff for M0–M1                    |
| 98638b1 | docs(handoff): record green CI for M0–M1                                   |
| 74e8080 | docs: switch project docs to Traditional Chinese                           |
| 7e91602 | test(fixtures): add public-domain songs 送別 and Amazing Grace             |
| 9d1922c | feat(theory): spelled pitches, keys and chord parser                       |
| 542bd10 | feat(theory): key-aware transposition and capo semantics                   |
| 3d533e7 | feat(theory): roman numeral and nashville number rendering                 |
| cc04320 | feat(theory): pure chart display transformation and capo modes             |
| 168359e | docs(handoff): record M2 completion and M1 freeze                          |
| c364c81 | feat(chordpro): bounded ChordPro importer                                  |
| 93d5a1a | feat(chordpro): readable exporter with semantic round trip                 |
| d18a663 | docs(chordpro): supported subset, capo choice and export losses            |
| 5cedd7e | test(chordpro): keep the CRLF fixture byte-exact                           |
| a5babe9 | docs(handoff): record M3 completion                                        |
| e24e7b8 | feat(viewer): chord sheet layout core and viewer controls                  |
| f44528c | test(viewer): interaction and layout geometry e2e                          |
| c9a1222 | docs(handoff): record M4 completion                                        |
| 6a92d59 | feat(voicings): validated guitar voicings and deterministic recommendation |
| 100f7dc | feat(voicings): pure chord diagram geometry                                |
| 1fa7aec | feat(viewer): SVG chord diagrams with a per-viewer voicing chooser         |
| 7582439 | feat(viewer): continuous autoscroll and paged reading mode                 |
| e60dfc8 | feat(pwa): explicit offline save with IndexedDB and a service worker       |
| 9ea0596 | docs(handoff): record M5 completion                                        |
| 24a91ff | feat(db): PostgreSQL catalog schema, migrations and repository adapter     |
| 241f498 | feat(api): catalog read API with OpenAPI contract and access rules         |
| af56217 | feat(search): search page, catalog chart pages and home search             |
| 0b61331 | feat(auth): invitation-only accounts with better-auth and Argon2id         |
| a5d2d09 | test(e2e): database-mode account flows                                     |
| ac98ca1 | feat(revisions): draft revisions, transactional publish and write API      |
| 98a284d | feat(admin): ChordPro import, preview and publish UI                       |
| fb53f5b | docs(handoff): record M6 completion; fix CI postgres health check          |
| ef24f86 | feat(contracts): generation job and worker API contract v1                 |
| d096d90 | feat(jobs): durable generation jobs, leases and worker API                 |
| 4b8fd61 | feat(worker): Python worker client, mock processor chain and fake reviewer |
| 81c4988 | fix(auth): allow normal browsing under the auth rate limit                 |
| c854206 | feat(admin): generate demo chart, live job status and draft review UI      |
| 312c3a0 | ci(security): allowlist synthetic worker lease tokens for gitleaks         |
| 708d2a0 | docs: generation jobs and worker guide; record M7 in handoff               |
| 043721f | docs: agent onboarding guide; add local secret scan to the quality gate    |
| de2f0f3 | chore: set copyright holder, accept ADR-001, document main branch flow     |
| 12e8839 | Merge pull request #1（`main` 首次合併）                                   |
| 9838a43 | feat(library): favorites, recent charts and saved viewer preferences API   |
| 44645a3 | feat(library): favorite toggle, saved viewer settings and library page     |
| 3cec8a1 | feat(security): same-origin Content-Security-Policy                        |

## 驗證結果（2026-12-19，免登入與首頁匯入）

- lint、typecheck 通過；Vitest 857、Playwright 61 全過；build 重跑後通過（第一次同樣停在 Next.js 安全公告）。
- 已重建並啟動本機 Compose：`localhost` 免登入、偽造 `Host` 為未登入、跨站寫入 403。

## 驗證結果（2026-12-19，個人模式階段 2，Windows 本機）

- format、lint、typecheck、licenses、secrets、compose config 通過；Vitest 842（含 PostgreSQL 整合）、pytest 128、Playwright 59 全過。
- CI（手動 workflow_dispatch，`990f744`）：success。新 repo 的 push／PR 事件仍不觸發 CI，所以 PR #1～#3 被分支保護擋住。
- `pnpm build`：第一次因 Next.js 的安全公告檢查失敗，重跑通過。`pnpm audit --prod` 有 11 項（1 critical 在開發用的 vite，
  其餘 moderate；Next.js 16.4.3 需升到 16.4.5）。已於 2026-12-23 升到 16.4.6（第 12 項）。
- 用 `chordflow-personal/start.ps1` 實際啟動 Docker Compose：web、db、匯入器、`baseline` worker 都正常，web 能以金鑰呼叫匯入器。
  過程中修正 web 映像漏掉 `public/`（`sw.js` 與圖示 404，Docker 下離線功能無效）。
- **未做**：真實 YouTube 連結；在 Compose 環境登入後的完整流程（帳號由擁有者自行建立；同一流程在 e2e 以合成音訊通過）。

## 驗證結果（2026-11-18，M8-3 GPU 環境）

| 項目                                                                                         | 結果                                                            |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Docker Desktop 容器內 `nvidia-smi`（`nvidia/cuda:12.8.1-base-ubuntu24.04`）                  | RTX 5090、驅動 617.42、32 GB、compute capability 12.0           |
| `chordflow-gpu`（conda-forge Python 3.12）＋ `torch 2.11.0+cu128`、`torchaudio 2.11.0+cu128` | `torch.cuda.is_available()` 為真，GPU 上 4096×4096 矩陣乘法正常 |

## 驗證結果（2026-11-02，M8-2 worker 取得音訊，Windows 本機）

| 指令                                                                 | 結果                                                                                                        |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm build`     | 通過                                                                                                        |
| `TEST_DATABASE_URL=… pnpm test`                                      | 46 個檔案、817 個測試通過（新增下載授權整合測試與路由契約）                                                 |
| `TEST_DATABASE_URL=… WORKER_PYTHON=… CI=1 pnpm exec playwright test` | 57 個通過（新增走真實 HTTP 的下載驗證）。第一次執行因殘留的排隊任務與 serial 重試而失敗，已讓測試對兩者穩健 |
| `python -m pytest`（`services/ai-worker`）                           | 101 個通過（新增 6 個）                                                                                     |

## 驗證結果（2026-11-02，M8-1 音訊上傳，Windows 本機）

| 指令                                                                  | 結果                                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`、`pnpm lint`、`pnpm typecheck`                    | 通過，lint 0 個警告                                                                                            |
| `TEST_DATABASE_URL=… pnpm test`                                       | 46 個檔案、815 個測試通過（新增：上傳契約、設定、檔頭判斷、保留期限、標籤，以及 8 個 PostgreSQL 上傳整合測試） |
| `pnpm build`                                                          | 通過，沒有警告（曾因動態 `path.resolve` 觸發「追蹤整個專案」警告，已移除）                                     |
| `TEST_DATABASE_URL=… WORKER_PYTHON=… CI=1 pnpm exec playwright test`  | 56 個通過（demo 38、資料庫模式 18，新增 3 個上傳流程）                                                         |
| `python -m pytest`（`services/ai-worker`）                            | 95 個通過（worker 未改動）                                                                                     |
| `pnpm licenses:check`                                                 | 通過                                                                                                           |
| `docker compose … config -q`（預設、worker＋tools profile、公開疊加） | 通過（web 新增 `audio-uploads` volume 與上傳設定）                                                             |
| web Docker 映像建置                                                   | 本機未執行；PR #9 的 CI compose job 建置通過                                                                   |

## 驗證結果（2026-11-02，擁有者的 Windows 本機基準）

環境：conda 環境 `chordflow`（Python 3.12.16、Node 22.23.4、corepack 的 pnpm 10.28.0）、Docker Desktop 29.9.2。

| 指令                                                                  | 結果                                                                                         |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                      | 通過                                                                                         |
| `pnpm format:check`、`pnpm lint`、`pnpm typecheck`                    | 通過，lint 0 個警告                                                                          |
| `TEST_DATABASE_URL=… pnpm test`                                       | 41 個檔案、763 個測試通過（含 57 個 PostgreSQL 整合測試）；修正 migration 路徑前整合測試失敗 |
| `pnpm build`                                                          | 通過                                                                                         |
| `TEST_DATABASE_URL=… WORKER_PYTHON=… CI=1 pnpm exec playwright test`  | 53 個通過（demo 38、資料庫模式 15，其中一個啟動真正的 Python worker）                        |
| `python -m pytest`（`services/ai-worker`）                            | 95 個通過                                                                                    |
| `pnpm licenses:check`                                                 | 402 個套件通過（修正 pnpm 呼叫方式，並新增 Windows 版 sharp 的已審查例外）                   |
| `pnpm secrets:check`                                                  | 63 個 commit 無洩漏                                                                          |
| `docker compose … config -q`（預設、worker＋tools profile、公開疊加） | 通過（公開疊加需設定 `PROXY_NETWORK`）                                                       |

## 驗證結果（雲端 session，M7 後）

| 指令                                                                              | 結果                                                                                                                                          |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                                  | 通過                                                                                                                                          |
| `pnpm format:check`                                                               | 通過                                                                                                                                          |
| `pnpm lint`                                                                       | 通過，0 個警告                                                                                                                                |
| `pnpm typecheck`                                                                  | 通過                                                                                                                                          |
| `TEST_DATABASE_URL=… pnpm test`                                                   | 37 個檔案、730 個測試通過（含 53 個 PostgreSQL 整合測試；個人譜庫與 CSP 後）                                                                  |
| `pnpm build`                                                                      | 通過（/、/demo、3 個 SSG 示範譜、/api/v1/health）                                                                                             |
| `TEST_DATABASE_URL=… CI=1 pnpm exec playwright test`                              | 50 個通過（demo 38 + 資料庫模式 12，其中一個啟動真正的 Python worker）                                                                        |
| `(cd services/ai-worker && .venv/bin/python -m pytest)`                           | 95 個通過（M7 後）                                                                                                                            |
| `pnpm licenses:check`                                                             | 通過（已審查例外：LGPL 的 `@img/sharp-libvips-*`，由 sharp 動態載入）                                                                         |
| `docker compose --env-file .env.example config -q`（含 worker profile、公開疊加） | 通過                                                                                                                                          |
| gitleaks v8.28.0 掃描 git 歷史（含 `.gitleaks.toml`）                             | 44 個 commit 無洩漏；另以刻意放入的假金鑰確認 allowlist 不會放過其他秘密                                                                      |
| Docker 映像建置 + `docker compose up --wait`                                      | 通過：db 與 web healthy、`/api/v1/health` 200、`/demo` 正常；DB volume 經 `down`／`up` 後資料仍在；worker `check` 通過                        |
| M7 Docker smoke（獨立 compose project、資料庫模式、migrate、admin、worker 容器）  | 通過：送出 → worker 容器處理 → `needs_review`（4 個 artifact、信心值 null）→ 發布；停掉 worker 時顯示 `waiting_for_worker`，重啟後 5 秒內完成 |

雲端沙盒中的 Docker 注意事項：daemon 預設沒有啟動（手動執行 `dockerd`）；建置時改用信任出口代理 CA 的
沙盒專用基底映像（透過 `NODE_IMAGE`／`PYTHON_IMAGE` build arg 傳入——repo 內的 Dockerfile 未修改）；
Docker Hub 回傳 429，因此 `postgres:17-alpine` 改從 `mirror.gcr.io` 拉取。CI 不需要這些變通即可建置映像。

## CI

- **新公開 repo（2026-11-18）：push 與 pull_request 事件目前不會自動觸發 CI**（workflow 已註冊、Actions 已啟用、
  沒有限制動作來源，原因待查）。在查明前，推送後請手動執行 `gh workflow run CI --repo Qqqsse/chordflow --ref <分支>`；
  手動執行的 check 名稱與分支保護要求的四個 job 相同，PR 上會正常顯示。

- Run 18–20（`d096d90`、`4b8fd61`、`c854206`）：web、worker、compose 三個 job 通過，**security job 失敗**——
  gitleaks 的 generic-api-key 規則把 worker fixtures 中合成的 `lease_<32 hex>` 判成金鑰（10 筆，全是誤判）。
  `312c3a0` 加入只針對租約 token 格式的 `.gitleaks.toml`；**Run 21（`708d2a0`）四個 job 全部通過**。
  根本原因是推送前沒在本機跑 secret 掃描；已新增 `pnpm secrets:check`（與 CI 相同的 gitleaks 掃描）並列入品質閘門。

- Run 14（`af56217`）因 `apps/web/e2e/search.spec.ts` 未格式化而在 `format:check` 失敗；下一個 commit 已修正，Run 15 綠燈。
  教訓：提交前一定跑 `pnpm format:check`，且不要用 `pnpm -s` 檢查 typecheck（會吞掉子專案錯誤輸出；請看 exit code）。

- Run 3（`496dbf9`，https://github.com/Qqqsse/chordflow-archive/actions/runs/40014177668）：4 個 job 全部通過
  （web、worker、compose build、security）。
- `playwright install --with-deps chromium` 早期佔了 web job 約 12 分鐘；近期 run（例如 run 21）只需約 25 秒，
  因此不再加快取。

## 值得知道的決策

- 只有在 `NEXT_OUTPUT_STANDALONE=1`（Dockerfile 中設定）時才使用 `output: 'standalone'`，
  讓本機與 Playwright 能直接用 `next start`。
- 示範 fixtures 透過靜態 JSON import 打包（`demo-catalog.ts`）——執行時不讀檔案系統。
- 同一份譜中 section／line／chord 的 id 共用一個命名空間（簡化 sync 與覆寫的引用）。
- 和弦名稱在音樂上是否合法**不**由 schema 判斷；由 M2 的 parser 負責（schema 只擋掉不可能的文字）。
- 任務狀態 `needs_review → cancelled` 代表草稿被退回；草稿修訂版本本身保留為 `rejected`。
- AI 草稿修訂直接以 `needs_review` 狀態建立（`createRevision` 的 `initialStatus`）；人工修訂仍從 `draft` 開始。
- 審查時可發布草稿本身或由它衍生（`parentRevisionId` 鏈）的修訂；衍生修訂發布後，AI 草稿保留為 `needs_review` 歷史。
- Python 標準庫沒有 UAX #29 字形切分；worker 只在整行每個字形群集都是單一碼位時才放行中和弦，
  其他情況只放行首並標記 `unaligned`（伺服器端仍會以 `Intl.Segmenter` 完整驗證）。
- better-auth 一般端點限速由每分鐘 20 次調為 300 次（每次瀏覽都會讀 session，原設定會讓使用者看起來被登出）；
  密碼登入維持每分鐘 10 次。
- LICENSE：MIT，「Copyright (c) 2026 Chen-Wei, Liu」（擁有者 2026-10-24 指定）。
- ADR-001 已由擁有者接受（2026-10-24）。
- `main` 於 2026-10-24 由 `043721f` 建立為穩定分支；之後經 PR 合併（PR #1 已合併，`12e8839`）。
  免費方案不強制分支保護，規則寫在 `AGENTS.md`。
- 個人譜庫：看譜設定只在登入時於瀏覽器端讀寫（伺服器渲染的 HTML 不含個人資料）；載入完成前讀者已調整的設定不會被覆蓋；
  儲存的資料不符合契約時忽略（回到預設），不猜測。
- CSP 允許 inline script／style，理由與緩解見 ADR-002（擁有者 2026-11-02 接受，`docs/security-and-rights.md`）。
- 文件以繁體中文為主（擁有者要求）；`SPEC.md` 與 `docs/claude-code-kickoff.md` 為擁有者提供的原始文件，
  保持原樣，只在擁有者決定時修改（2026-12-23：SPEC 註明現階段隱藏登入）。程式碼註解、識別字、JSON key 與 API 路徑維持英文。
- **擁有者決定（2026-11-02）**：
  - 接受 ADR-002（CSP）與 ADR-003（授權音訊來源）。
  - 音訊上傳預設只有管理員，開放會員的配套同時做好；50 MB、15 分鐘、每人 1 GB、保留 30 天；
    權利聲明採兩層（逐次聲明＋使用條款），措辭見 `docs/audio-sources.md` 的權利聲明 v1（2026-11-18 定稿）。
  - 雲端額度用完，之後全部在本機開發；Python 不用 conda base，改用專屬環境。
  - 短期只有擁有者自己使用，服務要用時才啟動、不常駐。因此到期刪除等維護工作不能只靠外部排程，
    web 啟動時也要補做。
- GitHub 預設分支已是 `main`。私人 repo 在免費方案無法開啟分支保護（API 回 403），仍依 `AGENTS.md` 自律。

## 待擁有者決定（不阻擋進度）

1. ~~權利聲明 v1 措辭~~：擁有者 2026-11-18 確認 v1 定稿。
2. 是否把 repo 設為公開。公開後免費方案就能開分支保護；7 個 merge commit 的作者 email 是擁有者的個人信箱，公開前要先決定怎麼處理。
3. ~~LLM 審查器~~：擁有者 2026-11-18 決定維持 `disabled`，等 M8-3 有實際量測再決定 provider 與預算。
4. M8 候選模型：逐一記錄程式碼與權重的授權後，由擁有者核可。

## 下一個最有價值的工作（全部在本機）

1. 完成 Windows 本機的基準品質閘門（含 PostgreSQL 整合測試、Playwright、`pnpm secrets:check`），修掉或記錄 Windows 特有的問題。
2. **M8-1**：音訊上傳 API、權利聲明、檔案儲存、配額與保留期限（**完成**）。
3. **M8-2**：`GET /worker/jobs/{id}/audio` 與 worker 端下載、驗證（**完成**）。
4. **M8-3**：驗證 Docker Desktop 的 GPU、`compose.gpu-nvidia.yaml`、評估 harness（先用合成訊號，再用擁有者自錄的音訊）、模型轉接器。
5. M7／M9 餘項：web 端 artifact 位元組驗證、多程序限速共用儲存、同步時間軸看譜、指法轉換排序改進、離線頁套用帳號看譜設定。
