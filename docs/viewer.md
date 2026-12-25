# 看譜器（M4）

位置：`apps/web/src/components/viewer/`。整份看譜器只靠和弦譜文件與 `@chordflow/music-theory` 在瀏覽器端運算，
不需要資料庫、worker 或 GPU。

## 元件

| 檔案                  | 用途                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `chart-viewer.tsx`    | Client component：持有 ViewerState、計算 `transposeChartDisplay`、處理快捷鍵                                  |
| `viewer-controls.tsx` | 移調、移調夾、記譜（和弦／羅馬級數／Nashville）、字級；「進階設定」內有移調夾模式、顯示按法或實際音、全部重設 |
| `chord-sheet.tsx`     | 依段落、行渲染譜面                                                                                            |
| `chord-label.tsx`     | 單一和弦；級數模式的 suffix 以上標呈現；無法解析的和弦原樣顯示並加虛線底線與說明                              |
| `chart-summary.tsx`   | 譜面上方的摘要：原調、capo、指法調、拍號、拍速                                                                |
| `bar-grid.ts`         | 讀取 `x-chordflow.grid`（小節起點）排小節；音訊產生的譜以建議 capo 開啟（有單元測試）                         |
| `line-layout.ts`      | 純函式：把一行拆成可渲染單位（有單元測試）                                                                    |
| `viewer-state.ts`     | ViewerState reducer（有單元測試）                                                                             |

頁面順序：調性摘要 → 設定 → 播放列 → 影片（個人匯入的譜）→ **譜** → 指法圖。指法圖放在譜後面，避免和弦多時把譜擠到畫面外。

## 排版模型

- 每個和弦與它所對應的歌詞段落組成一個 **inline-block**：和弦在上、歌詞在下，寬度取兩者較大者。
  和弦名稱比歌詞段寬時，後面的段落會被推開，不會重疊。
- inline-block 的 baseline 是最後一行文字，所以有和弦與沒有和弦的歌詞會在同一條基線上。
- 區塊 `max-width: 100%`，過長的段落會在區塊內換行，不會造成水平捲動。
- 和弦落在英文單字中間時（`swe[C]et`），只把那個單字的片段黏在一起（不換行），其餘文字照常換行。
  中文字之間不黏合，可在任何字之間換行。
- 只有和弦的行（間奏）以一列和弦呈現；空行保留為間距。
- 音訊產生的譜帶有小節起點（文件擴充欄位 `x-chordflow.grid`：`{"version": 1, "barStarts": [和弦 id]}`），每行排成
  等寬的 4 個小節（480px 以下 2 個）並畫小節線；沒有這項資訊的行照一般方式排。
- 不使用空白字元或等寬字型對齊。和弦標籤設為 `user-select: none`，複製時只會複製歌詞。

## ViewerState 與不變條件

移調、移調夾、記譜方式、顯示目標、字級都只存在 ViewerState，**不會**修改和弦譜或 RecordingSync。
移調範圍 −11…+11；UI 移調夾 0–7（理論層支援 0–12）。移調夾模式必須明確選擇：

- **保持音高**：聲音不變，按法跟著移調夾改變（預設）。
- **保持按法**：按法不變，聲音跟著移調夾改變。

調性未知時級數按鈕停用，並顯示說明文字。登入的讀者（個人模式就是擁有者）在曲庫譜頁（`/charts/[id]`）的 ViewerState 會儲存為
UserChartPreference v1（`viewer-preferences.ts`），下次開啟時還原；demo 頁與未登入時不保存。

## 快捷鍵

`+`／`=` 升半音、`-` 降半音、`0` 回原調。焦點在輸入欄位或下拉選單時不作用；按住 Ctrl／⌘／Alt 時也不作用。

## 同步播放（`components/playback/`）

個人匯入的譜（ADR-004）可以在譜頁播放原影片，並標出目前唱到的和弦：

- **資料**：`getChartPlayback`（`server/catalog/timing.ts`）在確認讀者看得到這份譜之後，取出影片 ID 與 RecordingSync
  的和弦時間。編輯過的修訂沿 `parentRevisionId` 找到原本的時間，只保留還存在的和弦；新加的和弦沒有時間。
- **播放器**：YouTube 官方嵌入播放器（`youtube-nocookie.com`），按下播放才載入，播放時一直看得見。
  `lib/youtube-embed.ts` 以 `postMessage` 溝通，不載入第三方 script；播放器約每 0.25 秒回報一次，中間依播放速度推算。
- **操作**：點和弦跳到該處；「畫面跟著和弦捲動」可關閉，手動捲動後暫停 5 秒，並尊重「減少動態」。
  分頁模式只標示和弦，不會自動翻頁。寬螢幕的影片在譜旁邊，手機則固定在上方。
- 譜上有歌詞時（`docs/lyrics.md`），唱到的那一行會加上底色。
- 時間是程式推估的拍點，沒有經過人工校正。影片擁有者不允許嵌入時會說明，譜照常可用。

## 測試

- `apps/web/e2e-db/url-import.spec.ts` 用假播放器（`fake-player.ts`，攔截請求，不連 YouTube）檢查標示、跳轉與錯誤訊息；
  單元測試：`timeline.test.ts`、`youtube-embed.test.ts`。
- 單元測試：`line-layout.test.ts`、`viewer-state.test.ts`。
- Playwright（`apps/web/e2e/viewer.spec.ts`）：移調斜線和弦、移調夾、切換實際音／級數、重設與重新載入後原譜不變、
  保持按法模式、快捷鍵、鍵盤操作、字級。
- **排版幾何測試**：320px 直向（中文、英文、〈送別〉）、手機、平板橫向、桌機與深色模式，各自在預設字級、
  最大字級與羅馬級數下檢查：頁面沒有水平溢出、任兩個和弦標籤不重疊、每個和弦都在它的歌詞起點正上方
  （誤差 ≤ 1px）且沒有被裁切、同一視覺列的歌詞共用基線。每個案例的截圖會附在測試報告中。

### ADR-001（已接受，擁有者 2026-10-24 確認）：以幾何驗證取代像素比對的視覺回歸

SPEC §8 要求「visual regression」。像素截圖比對會受字型版本、抗鋸齒與作業系統影響，在雲端沙盒與 GitHub Actions
之間容易誤報，而且不會說明「哪裡錯了」。本專案改以上述幾何斷言驗證 SPEC 真正關心的性質（對齊、不重疊、不溢出、
基線一致），並把截圖附在報告中供人工檢視。若日後改用固定版本的 Playwright Docker 映像執行 CI，可再加上
`toHaveScreenshot` 基準圖。

## 和弦譜編輯器（管理員）

`/admin/arrangements/[id]/edit`（`apps/web/src/components/editor/`）以最新修訂為基礎：點和弦選取，再點歌詞中的字，
和弦就移到那個字前；也可新增、改名（名稱必須能被樂理引擎解析）、刪除和弦，以及修改段落類型與名稱，並即時預覽。
儲存會先驗證，再建立**新的修訂**（帶 `parentRevisionId` 與樂觀鎖），之後可直接發布。`editor-state.ts` 是純 reducer，
有單元測試保證和弦依位置排序、id 不重複、每次結果都是合法的譜，無效輸入不會改變譜。
