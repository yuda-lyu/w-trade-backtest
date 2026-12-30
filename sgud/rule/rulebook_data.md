# 規則帳本:讀取之數據檔、先觸結果與訂單結算

本檔為 `rulebook.md` 之分冊(2026-12-30 起新增,非搬移),總說明與〈分冊索引〉見該檔.R-KL-01 ~ 03 在 `rulebook_input.md` §1i.

## 1j. 讀取之數據檔(R-DATA)

| 編號 | 規則 | 實作 | 測試 | 狀態 |
|---|---|---|---|---|
| R-DATA-01 | **只讀取實際用到之數據檔**:`runStrategiesAndBacktest` 為各策略之 `keyOhlc` 與各條件之 `key`(去重),`closeAndSummaryOrders` 為 `keyOhlc`;以 w-data-tdprovide `buildGetTimeSeriesByTimeRange` 之 `opt.keys` 指定.`timeStart`、`timeEnd` 須落在這些檔之共同範圍:起始早於 K 線之起始、結束晚於任一所用檔之結束者照該套件之訊息 reject(`invalid timeStart: must be >= timeStartData`,錯誤帶 `timeStartData`;`invalid timeEnd: must be <= timeEndData`,錯誤帶 `timeEndData`).資料夾內其他檔之起訖較短、內容毀損或為空皆不影響.用到之檔存在而內容無效者整體 reject;**查無用到之檔者只略過用到它之策略**(列於 `skipped`,R-COND-04),不使全部策略失敗:`opt.keys` 任一鍵無效時該套件整批拒絕,故先逐鍵以 `getTimeSeries` 試取,只略過訊息以 `invalid key: ` 起首者,其他錯誤照拋 | `src/readSource.mjs`(`getStrategyKeys`、`buildGetSeries`;內部用)與兩入口 | `test/unit-readSource.test.mjs` | 已做 |

**盤點指令**:`git grep -nE "buildGetSeries\(|getStrategyKeys\(|chkFdRead\(" -- src`(JSDoc 之範例除外:`buildGetSeries(` 2 站〔`runStrategiesAndBacktest`、`closeAndSummaryOrders`〕、`getStrategyKeys(` 1 站、`chkFdRead(` 6 處〔上列兩入口與 `buildKLinesTpSl` 各 2〕);`git grep -n "buildGetTimeSeriesByTimeRange(" -- src`(JSDoc 除外只在 `readSource.mjs` 1 處);`git grep -n "getTimeSeriesByTimeRange(" -- src`(`buildKLinesTpSl` 1 處,本即只取 `opt.keyOhlc`).

## 1k. 先觸結果之計算與快取檔(R-KL-04 起)

| 編號 | 規則 | 實作 | 測試 | 狀態 |
|---|---|---|---|---|
| R-KL-04 | **`loadKLinesTpSl` 之 `fpJson` 收三種輸入**:字串為檔案路徑,`Uint8Array`(含 `Buffer`)為該檔之內容(UTF-8,略過檔首之 BOM),一般物件為已解析之內容(如 `buildKLinesTpSl` 之回傳值).檢核(R-COND-03、R-KL-02、03)與結果三者相同;物件等同寫成檔案後讀取(序列化後解析),故不改寫、不保留呼叫端之參照,不能序列化者同內容無效.其餘種類照非有效路徑拒收 | `src/loadKLinesTpSl.mjs`(`readCache`) | `test/unit-loadKLinesTpSl.test.mjs` | 已做 |
| R-KL-05 | **`buildKLinesTpSl` 之 `opt.tps`、`opt.modes` 為空陣列視為未給**而取預設:照做會寫出沒有任何組合之快取而仍回報成功 | `src/buildKLinesTpSl.mjs`(`TPS`、`MODES`、`orDef`) | `test/unit-buildKLinesTpSl.test.mjs` | 已做 |
| R-KL-06 | **`genKLinesTpSl` 之 `opt.tp`、`opt.sl` 其一為 `null` 為不設該側**(永不觸及,只以另一側判定);兩者皆為 `null`、或未給(`undefined`)者拒收(`invalid opt.tp: must be a positive number` 或 `opt.sl`;兩者皆 `null` 者為 `opt.tp`).只此函數收 `null`:`buildKLinesTpSl` 之 `opt.tps` 為單一比例兩側同用,快速評估與策略設定須與 `runStrategy` 同義,皆不收 | `src/genKLinesTpSl.mjs` | `test/unit-buildFirstTouch.test.mjs`、`test/unit-parseNumArgs.test.mjs` | 已做 |
| R-KL-07 | **先觸結果只由 `buildFirstTouch` 計算**(單一實作;`genKLinesTpSl`、`buildKLinesTpSl`、快速評估共用),結果同逐根比較:做多先判止損(`Low <= 進場價 × (1 - sl)`)後判止盈(`High >= 進場價 × (1 + tp)`),做空相反,同一根兩者皆觸及為止損.每 64 根記最高與最低,兩側皆不可能觸及之整段跳過,故長期未觸及之 K 線其耗時不隨根數平方增加(2 萬根皆未觸及時約為逐根比較之 1/30).界線之算式與比較方向不可改寫(浮點之末位會使恰等於界線者改判) | `src/buildFirstTouch.mjs`(內部用) | `test/unit-buildFirstTouch.test.mjs`(隨機案對逐根比較之參考計算;耗時案比同一行程內兩者之比值) | 已做 |

**盤點指令**:`git grep -n "buildFirstTouch(" -- src`(JSDoc 之範例除外 3 站:`genKLinesTpSl`、`buildKLinesTpSl`、`buildStrategyFastSession` 各 1).

## 1l. 訂單之結算(R-ORD)

| 編號 | 規則 | 實作 | 測試 | 狀態 |
|---|---|---|---|---|
| R-ORD-01 | **結算之結果只依本次所給之 K 線**:以先前已結算之訂單物件改窗重算時,本次未觸發者(含 `priceStart` 為缺值者)為未平倉,其 `timeEnd`、`priceEnd`、`modeResult`、`uProfitOrLoss`、`rProfitOrLoss`、`uCumuProfitOrLoss`、`rCumuProfitOrLoss`、`uEquity` 改為空字串,並移除 `calcOrdersRatio` 所加之 `dayHold`、`rProfitOrLossDay`;原即未平倉者不變,不新增欄位.`calcOrders` 就地改寫訂單之行為不變 | `src/calcOrders.mjs`(`KEYS_SETTLE`、`KEYS_RATIO`、`resetSettled`) | `test/unit-calcOrders.test.mjs` | 已做 |
| R-ORD-02 | **各單只走訪其持倉期間之 K 線**:不晚於某單下單時間者對其後之訂單亦不晚於(訂單已依時刻排序),略過後不再判定,且不得逐單取一次全部 K 線之鍵.耗時與各單持倉根數之和成正比(2 萬根 5 千單且很快出場者由約 5.5 秒減為約 0.02 秒);未出場之單仍走至末根,為刻意之界限(2 萬根 5 千單皆不出場約 0.6 秒) | `src/calcOrders.mjs`(`rows`、`iHead`) | `test/unit-calcOrders.test.mjs`(各單之出場時間;耗時案比同一行程內多單與單筆之比值) | 已做 |

**盤點指令**:`git grep -n "resetSettled(" -- src`(1 站);`git grep -n "iHead" -- src`(5 列:註解、宣告、迴圈起點、比較、遞增,皆在 `calcOrders.mjs`).
