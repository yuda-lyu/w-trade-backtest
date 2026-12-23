# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.規則帳本(`sgud/rule/rulebook.md`)為藍圖,本檔為現況,兩者比對即知尚未做到者.只記現況,不寫過程(過程寫入 `sgud/exp/experience.md`).

- 最近一次驗證:方向、條件、布林選項、寫入目標、輸出內容之序列化、報告、摘要所需之 `settings` 欄、略過策略之告知與函數層數字參數之檢測(R-COND、R-BOOL、R-OUT、R-NUM-06、07;以 1.1.88 為底,未發布):只跑受影響之測試檔,皆 0 失敗(全套未跑);對 1.1.88 之 src:`cmpOutputs` 150 案、21000 項 0 處不同,`fuzzFastSession --valid` 3 組種子共 8,000 個 session、75,941 次評估 0 不同,寫檔入口之輸出檔逐位元組相同(執行時間欄與報告內嵌之訂單表、績效卡片腳本除外,該兩腳本對一般資料產出之頁面內容相同),`runStrategies` 之回傳除新增之 `skipped` 外相同.前一次:R-FAST-02 快速評估之評估期加速(Gitea #310;以 1.1.73 為底之效能案;含審計後之修正:無效欄停讀、`unit` 兩次判型、`conds` 有洞走逐棒判斷;續輪:快取上限改計每個遮罩之固定開銷),全套 219 通過(1.1.73 之 209 + 新增 10),新測試單獨連跑 10 次皆綠,上限相關變異 6 項全殺,續輪後重跑既有對拍工具 0 處不同、隨機對拍 3 組種子與 4 組上限值各 2,000 個 session 皆 0 不同.以下為前一輪(上限只計資料位元組時)之驗證:新提出之原稿測試於 1.1.73 之 `src` 只有 S5 紅,既有對拍工具 150 案、21000 項 0 處不同,隨機對拍(`test/tools/fuzzFastSession.mjs`)三組種子各 8,000 個 session 及縮小遮罩上限 5 組各 5,000 個 session 皆 0 不同,變異 40 項 37 殺、3 項等價或只影響速度,`npm pack`(複本建置,repo 之 `dist` 未重建)於乾淨目錄 `--offline` 安裝(解析守門)匯出 16 鍵.提出端另回報:使用端之求解輪次以同一亂數種子對照,各輪雜湊與策略檔逐位相同(本套件未重跑).前一次:第 866/855 項續 bt866b(R-SIG-01 移除不用之 `ott` 參數、R-OTT-04 `buildOtt`;與上一輪一併未發布),全套 209 通過(上一輪 182 + 新增 27),變異 28 項 27 殺、1 項等價,台北 `ott` 對上一輪定稿 7 主機 × 3000 輸入 × 22 欄 0 差,對拍工具 150 案 0 處不同,外審 sol 11 條(屬實者已處置或列需裁示),`dist` 已重建、發布包於乾淨目錄(解析守門)驗匯出,未發布.前一次:以 1.1.70 為底之第 866 項併第 855 項(R-DATE-03、R-OTT;wsemi 1.9.98),全套 182 通過(基準 170 + 新增 12;連跑 5 次皆綠;變異 31 項全殺),對拍工具對改前 src 0 處不同(150 案、21000 項),`ott` 新舊對拍 6000 輸入 × 19 欄於 Asia/Taipei 主機 0 差(UTC 主機只差 `offsetName`,待裁示),外審兩輪(neon、sol)之屬實者已處置或記限制,`dist` 已重建、發布包於乾淨目錄(解析守門)驗匯出 16 個,未發布.前一次:以 1.1.69 為底之 R-DATE 一案(wsemi 1.9.97),全套 170 通過.更早(版本序列較早):以 1.1.42 為底之擴充(Gitea #181:每根時長與時間口徑 R-BT;追加:`settings` 數值欄收數字字串並轉型 R-NUM 與 `buildBaseUnitNotional` 回傳 `unit` R-BU-06),全套 157 通過(基準 93 + R-BT 新增 39 + R-NUM 與 R-BU-06 新增 25;wsemi 1.9.66),對拍工具 0 處不同(150 案、21000 項,含「待測版給數字字串 vs 基準版給數字」),未發布(發布由維運端執行).前一次:以 1.1.39 為底之擴充(Gitea #171),全套 93 通過.

## 快速評估之評估期加速(R-FAST-02)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `evaluate` 之觸發遮罩(全 `'and'`;每 session 至多 32 MiB,以遮罩資料位元組加每個遮罩固定開銷 300 位元組累計)與 `settings.unit` 之數值鍵,輸出逐位不變 | R-FAST-02 | 已做 | `unit-fastSessionCache.test.mjs`(10 案);`test/tools/maskHeapRunner.mjs`、`test/tools/cmpOutputs.mjs`、`test/tools/fuzzFastSession.mjs` | 含 `'or'` 之條件組仍逐棒判斷;上限與固定開銷為模組常數(未開放選項;固定開銷取自 Node 24 實測,他版本之實際占用可能略異);`settings.unit` 之欄為存取子或 Proxy 且某欄非 number 時,該欄及其以前之欄多讀一次(已知差異,記於規則帳本) |

## 日期處理(R-DATE)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `'open'` 持倉天數以 wsemi `getDayDiff + 1` 計(O(1)) | R-DATE-01 | 已做 | `unit-calcOrdersRatio.test.mjs`、`unit-parseBarTime.test.mjs` | 耗時不隨持倉長度(實測 2000 單:持倉 0~29 日 84.5 ms → 126.7 ms、0~399 日 286.1 ms → 123.3 ms;短持倉較慢係 `ott(字串)` 每次約 27.7 µs,改前 11.8 µs) |
| `nowTpeStr`、`nowTpeStrp` 用 wsemi `genClockTZ` | R-DATE-02 | 已做 | `unit-ott.test.mjs` | 無 |
| 時間標籤之差(`calcBtDays`、`'span'` 之 `dayHold`、`closeAndSummaryOrders` 區間檢查)用 wsemi `getTimeDiff` | R-DATE-03 | 已做;台北午夜不存在之 20 日(1937-10-01 與 1946~1961、1974、1975、1979 之日光節約起始)偏 1 日或少 1 小時之缺陷修正;不經 `ott` | `unit-parseBarTime.test.mjs`、`unit-timeBasis.test.mjs` | 無(不用之 `ott` 參數已移除,見 R-SIG-01) |

## 移除不用之 ott 參數(R-SIG,bt866b)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `calcOrdersSummary`、`calcOrdersSummarySimple`、`buildStrategyFastSession`、`calcBtDays`、`calcDayHoldSpan` 移除 `ott` 參數,舊呼叫以固定訊息 throw | R-SIG-01 | 已做(未發布) | `unit-calcOrdersSummary.test.mjs`、`unit-calcOrdersSummarySimple.test.mjs`、`unit-buildStrategyFastSession.test.mjs`、`unit-parseBarTime.test.mjs`;對拍工具 | 下游之呼叫站(策略套件之快速評估與掃描、求解套件之測試)改簽章由主控下一波派;`uIni` 之判準見 R-NUM-06;內部 `calcBtDays`、`calcDayHoldSpan` 只拒舊簽章,新簽章之其他無效值回 `NaN`(與裁示文字「其他不合型別者亦拒」之衝突列需裁示) |

## 時區時間函數 ott(R-OTT,第 855 項)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| 輸入之解讀與主機時區無關(帶時差依其時刻、不帶為台北牆鐘、其餘無效) | R-OTT-01 | 已做 | `unit-ott.test.mjs`(7 個主機時區) | 不收 `'YYYY-MM-DD HH:mm:ss'` 等寫法(依 wsemi 時間判斷函數) |
| 回傳之 dayjs 物件之 `format`、`valueOf`、`toDate`、`utc` 與兩個 `ott` 物件之間之 `diff`(含月、年)不受主機時區影響 | R-OTT-02 | 已做(含主機之空窗、整日跳過、倫敦一類主機、地方平時含秒;外審後不再固定 `$localOffset`) | 同上;新舊對拍;9 主機時區之跨主機比較 | 其後之 `add`、`subtract`、`startOf`、`clone` 依 dayjs:沿用原物件之偏移(1979 年以前跨台北切換者不符);跨主機切換之時、分、秒加減與落入主機空窗者偏移(隨機 4000 案中各 DST 主機 1~28 案);月、季、年之 `diff` 錨點落入主機空窗者偏;`diff` 之對象 utc 模式不同時依主機時區;00xx 年之月年加減、`set`、`startOf` 對映 19xx;`offsetName()` 為主機時區之名稱(UTC 主機與改前不同;主控裁示維持並已寫明) |
| 唯一實作(收斂) | R-OTT-03 | 本套件已做;下游之求解、交易所串接套件之同碼複本改引用本檔待次波 | — | 策略套件之 `makeOtt`、binance 資料下載套件之各檔本地 `ott` 改用 `buildOtt` 由主控下一波派 |
| 指定時區之工廠 `buildOtt(timeZone)`(`ott` 即 `buildOtt('Asia/Taipei')`) | R-OTT-04 | 已做(未發布);時區無效即 throw;偏移 0 回 UTC 模式物件 | `unit-ott.test.mjs`〈buildOtt〉23 案(紐約、倫敦、Lord Howe × 7 主機) | 非台北目標之衍生運算限制(沿用原偏移、月之 `diff` 錨點、UTC 模式與偏移模式之間之 `diff` 隨主機)已寫於 JSDoc、README;`offsetName()` 為主機時區之名稱 |

## 每根時長與時間口徑(R-BT)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `intervalSec`、`timeBasis` 之檢測(`src/barTime.mjs`,不入聚合入口) | R-BT-01 | 已做(60 之倍數、上限 31536000) | `unit-parseBarTime.test.mjs` 8 案 | 不檢查 `intervalSec` 與 K 線之實際間距(不符時 `'span'` 之 `btDays` 與區間檢查失真) |
| 未開 `'span'` 時輸出不變(含只給 `intervalSec`) | R-BT-02 | 已做 | `unit-timeBasis.test.mjs`;對拍工具 | 無 |
| `'span'` 之持倉天數、回測天數 | R-BT-03、04 | 已做(兩標籤之牆鐘差,R-DATE-03) | `unit-timeBasis.test.mjs` | 標籤為不帶時差之牆鐘時刻時每日固定 86400 秒(跨日光節約切換之實際時長差 1 小時者亦以牆鐘計) |
| 各入口之傳遞、`runStrategies` 一致性預檢 | R-BT-05 | 已做 | 同上 | 無 |
| `closeAndSummaryOrders` 區間檢查 | R-BT-06 | 已做;兩時刻之差改為標籤之牆鐘差(R-DATE-03);`timeOhlcStart`、`timeOhlcEnd` 須為秒時間(`istime`),否則先於讀取數據 reject | 同上 | 未給 `intervalSec` 時仍以截斷之時數判斷(未對齊之區間如 `00:00 → 04:30` 通過)、不檢查起訖先後(現行,未改) |
| 夏普值年化因子不變 | R-BT-07 | 已做 | 同上 | √252 與年化報酬之 365 口徑不一(既有定義,未改) |

- 同一根 K 線同時觸及止盈與止損時一律先判止損、只用同週期 OHLC(現行,未改;日線之同觸比例較高).
- 結單與報表之產出(`closeAndSummaryOrders`、`genReport`、`runStrategiesAndBacktest` 之 `summary.json` 與報表)不記所用之時間口徑,事後無法分辨(另案).

## settings 數值欄收數字字串並轉型(R-NUM,Gitea #181 之追加項)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| 數值欄之檢測與轉型(`src/parseSettings.mjs`,不入聚合入口):`uIni`、`uTrade`、`rTakeProfit`、`rStopLoss` 正數,`rFee` 非負數 | R-NUM-01 | 已做:給了(非 `undefined`、`null`)須為有效數字(數字或數字字串),通過即轉 Number 且其後只用轉換值;無效即拒絕、不改用預設;訊息 `invalid <名稱>: must be a positive number`/`a non-negative number` | `unit-parseSettings.test.mjs` 27 案 | 無 |
| 各入口一致:`runStrategy`、快速評估 `evaluate`、`runStrategies`、`runStrategiesAndBacktest` | R-NUM-02 | 已做:同一檢測函數;先於讀取數據與任何進場(`runStrategiesAndBacktest` 先讀取數據再檢測,不寫檔);`settings.unit` 給了時 `uTrade` 不檢 | 同上;對拍工具 | `runStrategiesAndBacktest` 之檢測可前置於讀取數據(目前只在 `runStrategies` 內預檢,提案已載明,另案) |
| 快速評估之 `tp`、`sl` 與預設 | R-NUM-03 | 已做:`input.tp`、`input.sl`、`opt.tpsls` 同判準並於作鍵與建表前轉型;`settings.uIni`、`uTrade`、`rFee` 未給(含 `null`)取預設 | 同上 | `evaluate` 不使用 `settings.rTakeProfit`、`rStopLoss`(以 `input.tp`、`sl` 為準),故不檢 |
| `runStrategies` 之本金以轉換值累加 | R-NUM-04 | 已做:`uIni` 為數字字串者不再被靜默略過;未給者以 1000 計入(未發布) | 同上;`unit-runStrategies.test.mjs` | 無(`settings` 之給與未給以 wsemi `iseobj` 判定,與 `runStrategy` 相同) |
| 計算摘要所需之欄不可未給 | R-NUM-07 | 已做(未發布):`settings` 有給而缺 `uTrade`、`rTakeProfit`、`rStopLoss`、`rFee` 者於計算摘要前拒收(`runStrategy` 另含 `uIni`);不計算摘要者不檢,不結算訂單者只須 `uIni`、`uTrade` | `unit-parseSettings.test.mjs` | `withSummary` 為 `false` 時未給之欄仍以 `undefined` 運算,訂單之對應欄為 `undefined` 或 `NaN` |
| 函數層之數字參數(17 站) | R-NUM-06 | 已做(未發布):與 `settings` 同一判準,數字字串轉為 Number,無效(含 `Infinity`)即拒收 | `unit-parseNumArgs.test.mjs` 8 案 | 無 |

## 方向、條件、布林選項、寫入目標與報告(R-COND、R-BOOL、R-OUT)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `mode`、`sym`、`th` 之檢測(`src/parseCond.mjs`,不入聚合入口) | R-COND-01 | 已做(未發布):各入口一致,`runStrategies` 於執行任何策略之前先檢 | `unit-parseCond.test.mjs` 11 案 | `opr` 非 `'and'`、`'or'` 者(如 `'OR'`)仍當作 `'and'` |
| 執行失敗而略過之策略列於回傳之 `skipped` | R-COND-04 | 已做(未發布):`runStrategies` 與 `runStrategiesAndBacktest`;`message` 為固定訊息 | `unit-runStrategies.test.mjs` 6 案、`unit-runStrategiesAndBacktest.test.mjs` 6 案 | 原始錯誤須以 `runStrategy` 單獨執行取得 |
| 外部值作鍵之查表只認自有鍵 | R-COND-02 | 已做(未發布) | 同上 | `parseBarTime` 仍會讀到繼承之 `intervalSec`、`timeBasis` |
| `ordersFromBars` 之 `maxExitTime` 與快取檔之形狀 | R-COND-03 | 已做(未發布) | `unit-loadKLinesTpSl.test.mjs` | `mode`、`tpsl` 有效而快取未建該組合者,訂單全為未平倉而無提示 |
| 布林選項只認布林(14 站) | R-BOOL-01 | 已做(未發布) | `unit-optBool.test.mjs` 14 案 | `opt` 為類別實例時六個入口之布林選項靜默用預設(`write*` 會寫出檔案;已載明於 README) |
| 寫入目標之檢查與寫檔失敗之回報(`src/writeOutput.mjs`,不入聚合入口) | R-OUT-01、02 | 已做(未發布) | `unit-writeOutput.test.mjs` 12 案;`unit-closeAndSummaryOrders.test.mjs`、`unit-buildKLinesTpSl.test.mjs` 之先後案 | 訂單、摘要、報告三檔依序寫出,其一寫檔失敗時先寫出者不移除;Windows 上目標檔被其他程式開啟時視為失敗,已算出之結果不回傳 |
| 報告範本單趟代入與跳脫 | R-OUT-03 | 已做(未發布) | `unit-genReportCore.test.mjs` 4 案 | 無 |
| 輸出內容無法序列化時以固定訊息拒收且不寫出任何檔案 | R-OUT-04 | 已做(未發布) | `unit-writeOutput.test.mjs` | 無 |
| 報告頁之訂單表、績效卡片與時間軸提示文字內,文字以純文字顯示 | R-OUT-05 | 已做(未發布) | `unit-renderHtml.test.mjs` 8 案(不開瀏覽器) | `renderOrdersTable` 之 `opt.columns` 短於預設 14 欄時其後仍顯示預設各欄 |

## 依基礎單位定每單名義(Gitea #171)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `calcBaseUnitQuantity(price, rule, opt)`(聚合入口匯出,鍵數 16) | R-BU-01 | 已做:十進位定點(BigInt);price、rule 三欄、buffer、units 收數字或數字字串並通過即轉型;`buffer`、`units` 給了而無效即 throw;訊息依跨套件規格 V19、V20;`rule`、`opt` 須為一般物件(O1);數量或名義轉回 Number 為 `Infinity` 時 throw | `unit-calcBaseUnitQuantity.test.mjs` 13 案 | 無 |
| `settings.unit`(`runStrategy`、快速評估)、`opt.unit`(`ordersFromBars`) | R-BU-02 | 已做:共用 `src/buildBaseUnitNotional.mjs`(不入聚合入口);給了而無效於任何進場之前 throw;未給或 `null` 逐位不變 | `unit-buildBaseUnitNotional.test.mjs` 20 案(含 R-BU-06 三案) | 無 |
| `buildBaseUnitNotional` 回傳轉型後之 `unit` | R-BU-06 | 已做:`{ rule:{stepSize,minQty,minNotional}, buffer, units }`(Number,預設已填),新物件;JSDoc 寫明可計算性檢測為以價格 1 試算 | 同上 | 下游(求解、策略設定、下單端等取用 `src/buildBaseUnitNotional.mjs` 者)改用另排,本輪不改他套件 |
| 摘要之各單名義不同時之性質 | R-BU-03 | 已做(摘要程式未改,以測試固化) | 同上 | 無 |
| 持倉超過本金套件不檢 | R-BU-04 | 已做 | 同上 | 呼叫端以 `summary.uTradeAllMax` 與自己之 `uIni` 比較(使用端各處之處置不同) |
| `runStrategies` 之 `settings.unit` 預檢 | R-BU-05 | 已做:無效 `unit` 先於任何策略之執行即 reject,不被個別策略失敗之略過吞掉 | 同上 | 無(其餘執行失敗者列於 `skipped`,見 R-COND-04) |

## 本案未涵蓋(使用端已定或另案)

- `runStrategies` 之合併本金為各策略 `uIni` 之和(現行);預設 `uIni` 不改;`calcOrders` 不加 `unit` 選項;訂單不另帶數量欄(可由 `calcBaseUnitQuantity(priceStart, rule, { buffer, units })` 重現);快速評估之精簡訂單無 `rProfitOrLoss`(現行);摘要之百分比字串只到 0.01%(現行);`rProfitOrLoss` 於給與不給選項時差 ≤ 1e-12(相對).
- 「回測與線上同一實作」(下單端深層取用 `src/calcBaseUnitQuantity.mjs`,其匯入限於 `wsemi/src/*` 與同層檔案)待下單端套件之案再定.
- `dist/` 於 R-DATE 一案重建;`docs/` 未重建(發布流程產生).
