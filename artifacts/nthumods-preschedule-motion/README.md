# NTHUMods 下學期課表，現在先排

`NTHUMods-Preschedule-115-2-zh-TW-1080x1920.mp4`

15 秒 · 繁體中文 · 1080 × 1920 · 9:16 · 60 fps · H.264 / AAC · 原創 128 BPM 配樂

115-2 學期預排課表的動態短片。延續 `nthumods-motion` 與 `nthumods-laundry-motion` 的色票、字體、HUD 與節拍剪接，每個轉場與重點動作都落在配樂的拍點上。

| 時間             | 段落                   | 動態手法                                                                                                                                                                                                         |
| ---------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–2.8125 秒      | 下學期課表，現在先排   | 從翻牌顯示器的特寫開場，最後一格在第 1 拍由 1 翻成 2，鏡頭拉遠露出整本行事曆，課程色塊依拍點落入格子並擠壓回彈，最後鏡頭推進格子、以格子當作轉場                                                                 |
| 2.8125–6.5625 秒 | 搜尋課程，一鍵加入     | 逐字輸入「資料結構」，結果列彈入，點「＋」後色塊沿弧線飛入小課表；之後三門課以倍速加入，搜尋欄與結果列像拉霸滾輪一起捲動，學分以里程表方式累加                                                                   |
| 6.5625–11.25 秒  | 會不會衝堂，一排就知道 | 小課表直接放大成完整課表；第 16 拍「機率」落下並與「資料結構」衝堂，重疊的節次出現警示斜紋、卡片震動、狀態標籤翻面；第 18 拍色塊浮起沿弧線移往另一個班次，第 20 拍落定並噴出粒子，底線上的圓點收合成四個選課日期 |
| 11.25–15 秒      | 課先排好，選課不慌     | 狀態標籤展開成紫色畫面，課程色塊環繞收合成 NTHUMods 標誌，字標掠光，鏡頭緩慢推近                                                                                                                                 |

## 資料依據

片中的課程與日期都是 115-2 的真實資料，於 2026-12-21 從 NTHUMods 公開 API 讀取，寫在 `prepare.py` 裡：

- 課程（課號、課名、教師、節次、教室、學分）來自 `api.nthumods.com/search`，以 `semester:11520` 篩選。搜尋「資料結構」在 115-2 的結果正好是片中的兩個班次。
- 衝堂是真的：機率（高榮駿，W3W4F3F4）與資料結構（黃錫瑜，W3W4F4）重疊於週三第 3、4 節與週五第 4 節；機率（謝欣霖，T5T6R5R6）則與課表上其他課都不重疊。`prepare.py` 會檢查這些關係，課表異動時會中止。
- 四個選課日期（第一次選課 12/28、第二次選課 1/11、第三次選課 1/19、加退選 2/12）來自 `api.nthumods.com/acacalendar` 的 `courseSelectionPeriod`。
- 介面文字（時間衝堂、與「…」衝堂、{count} 學分、選課階段名稱）取自 `apps/web/src/dictionaries/zh.json`。
- 節次列（1–4、n、5–9）依照 `packages/shared/src/constants/timetable.ts`。

學生與這份課表是示意，片中有標註。畫面是依現有功能製作的動態示意，不是逐像素的產品錄影。片尾說明正式選課仍在校務資訊系統進行。

`python prepare.py --verify-live` 會重新讀取 API 並比對，資料有變動時中止。

## 預覽與輸出

在專案根目錄執行：

```powershell
python -m http.server 5191 --bind 127.0.0.1 --directory artifacts/nthumods-preschedule-motion
```

開啟 `http://127.0.0.1:5191`，按「播放影片與配樂」。

```powershell
python artifacts/nthumods-preschedule-motion/prepare.py
python artifacts/nthumods-preschedule-motion/sound.py
node artifacts/nthumods-preschedule-motion/render.cjs
python artifacts/nthumods-preschedule-motion/verify.py
```

需要 NumPy、Pillow、FontTools，並沿用前幾支影片使用的專案內 FFmpeg（`.tmp/motion-python`）與本機 Chromium。`render.cjs --stills` 只輸出檢查畫面，`render.cjs --at=2.7,6.3` 可輸出指定時間點的畫面。`window.renderFrame(seconds)` 可定位任一時間點。

`motion.js` 是動畫原始檔，`sound.py` 是配樂與音效原始檔。配樂為 A 小調轉 C 大調，包含開場翻牌的機械聲與落定聲、色塊落入行事曆的音階、打字與點擊聲、每門課落入課表時的鈴聲、衝堂時相差半音的警示音、色塊移動時漸快的小鼓與上升音、第 20 拍落定時的和弦，以及標誌落下時的和弦。全部由程式合成，沒有使用任何音樂取樣。

`storyboard.jpg`、`poster.jpg` 由最終 MP4 擷取。`verification.json` 記錄完整解碼、900 幀、15 秒，以及黑畫面、靜止畫面與靜音的檢查結果。逐張 PNG 檢查圖不納入 Git。

NTHUMods 字標與 Inter 字體來自本專案。Noto Sans TC 依 SIL Open Font License 使用，保留字型內嵌授權文字於 `assets/NotoSansTC-license.txt`。
