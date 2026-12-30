# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.規則帳本(`sgud/rule/rulebook.md`)為藍圖,本檔為現況,兩者比對即知尚未做到者.只記現況,不寫過程(過程寫入 `sgud/exp/experience.md`).

## 最近一次驗證(bt1894,2026-12-30;晚於 1.1.92)

- 範圍:兩件外審之發現與先前待辦之併入項(R-FAST-03、R-DATA-01、R-KL-04 ~ 07、R-ORD、R-DATE-06、R-SUM-02、03、R-OUT-09,與 R-BAR-01、R-COND-01、R-MISS-02、R-BU-01、02、R-OUT-01、05 之增補).
- 全套 32 檔 429 案通過、0 失敗、0 略過;新增與改寫之斷言對改前之 `src` 有 42 案轉紅,逐點改回 47 項皆轉紅;改動行之機械變異抽樣 200 項,191 項轉紅,其餘 9 項等價;改前之測試 381 案對現行 `src` 有 10 案不符,皆為刻意改變之行為.
- 有效輸入對改前逐位相同(R-SUM-02 之摘要欄除外):`cmpOutputs` 150 案 21,000 項,訂單結算 20,000 組,先觸結果 126,920 組,`fuzzFastSession` 三組共 75,624 次評估(含縮小快取上限使淘汰頻繁者),公開範例(JSDoc、README、`g.mjs`)之輸出與所寫出之檔案.
- 耗時:`evaluate` 為改前之 0.97 ~ 1.03 倍;2 萬根 K 線皆未觸及時之先觸計算 438 → 13.5 ms;2 萬根 5 千單很快出場時之結算 5,474 → 22 ms.
- 發布前複驗(2026-12-30):另寫之獨立推算程式以隨機資料 400 輪對照先觸結果、快速評估與完整流程、未平倉者之權益、結算與以另一份 K 線重算、合併起訖,皆相符;以同一程式跑改前之 `src`,只於三類刻意改變之行為不符.複驗中另修三處:沒有任何訂單者之權益與年化欄(R-SUM-02),`strategies` 與 `opt.arrOhlc` 只有一個空元素者之訊息(R-COND-01);改回舊寫法 6 項皆轉紅.
- 報告頁以真瀏覽器(無頭)於台北、紐約兩時區開啟:部分平倉、沒有訂單、皆未平倉、日字串時間共 8 頁,皆無錯誤;日字串之訂單落在當日刻度.
- 下游以本版試跑全套:w-trade-solve 460 案、w-trade-adaptivess 2171 案通過;w-trade-strategy 有 1 案比對舊訊息 `invalid price` 而轉紅,須改為 README〈Breaking changes〉所載之新訊息,其餘通過.
- 其後改用 w-data-tdprovide 1.0.96 之 `opt.skipMissing`(晚於 1.1.93,行為不變):全套 429 案通過.
- 未做:以真的檔案連結驗證(本機不能建立,以硬連結加替身;指向資料夾之連結已實測).

- 較早之驗證紀錄已移至 `sgud/state/state_rounds_20261226.md`(只搬移、未改寫;需要某輪之細節時以關鍵字 Grep 該檔).

## 快速評估之評估期加速(R-FAST-02、03)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `evaluate` 之觸發遮罩(全 `'and'`;每 session 至多 32 MiB,以遮罩資料位元組加每個遮罩固定開銷 300 位元組累計)與 `settings.unit` 之數值鍵,輸出逐位不變 | R-FAST-02 | 已做 | `unit-fastSessionCache.test.mjs`(14 案中之 10 案);`test/tools/maskHeapRunner.mjs`、`test/tools/cmpOutputs.mjs`、`test/tools/fuzzFastSession.mjs` | 含 `'or'` 之條件組仍逐棒判斷;上限與固定開銷為模組常數(未開放選項;固定開銷取自 Node 24 實測,他版本之實際占用可能略異);`settings.unit` 之欄為存取子或 Proxy 且某欄非 number 時,該欄及其以前之欄多讀一次(已知差異,記於規則帳本) |
| 各(止盈, 止損)先觸結果之快取:只存 `win`、`hold`,每 session 至多 64 MiB(每表為根數 × 5 位元組加固定開銷 600 位元組),滿時淘汰最久未用者,再用到時重建而結果不變 | R-FAST-03 | 已做(晚於 1.1.92) | `unit-fastSessionCache.test.mjs`(其餘 4 案);`test/tools/ftHeapRunner.mjs`、`test/tools/fuzzFastSession.mjs`(`--ftcap`) | 上限與固定開銷為模組常數(未開放選項);相異組合多於上限而循環使用者,每次評估皆重建(1 萬根約 1,300 組、10 萬根約 130 組) |

## 日期處理(R-DATE)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `'open'` 持倉天數以 wsemi `getDayDiff + 1` 計(O(1)) | R-DATE-01 | 已做 | `unit-calcOrdersRatio.test.mjs`、`unit-parseBarTime.test.mjs` | 耗時不隨持倉長度(實測 2000 單:持倉 0~29 日 84.5 ms → 126.7 ms、0~399 日 286.1 ms → 123.3 ms;短持倉較慢係 `ott(字串)` 每次約 27.7 µs,改前 11.8 µs) |
| `nowTpeStr`、`nowTpeStrp` 用 wsemi `genClockTZ` | R-DATE-02 | 已做 | `unit-ott.test.mjs` | 無 |
| 時間標籤之差(`calcBtDays`、`'span'` 之 `dayHold`、`closeAndSummaryOrders` 區間檢查)用 wsemi `getTimeDiff` | R-DATE-03 | 已做;台北午夜不存在之 20 日(1937-10-01 與 1946~1961、1974、1975、1979 之日光節約起始)偏 1 日或少 1 小時之缺陷修正;不經 `ott` | `unit-parseBarTime.test.mjs`、`unit-timeBasis.test.mjs` | 無(不用之 `ott` 參數已移除,見 R-SIG-01) |
| 回測起訖時間之檢測(五站:`calcSummary`、`calcOrdersSummary`、`runStrategies`、`genReport`、`closeAndSummaryOrders`) | R-DATE-04 | 已做(晚於 1.1.89):無效或一帶一不帶時差即拒收,先於改寫訂單與讀寫檔;`runStrategies` 逐一檢各策略者 | `unit-calcSummary.test.mjs`、`unit-calcOrdersSummary.test.mjs`、`unit-genReport.test.mjs`、`unit-runStrategies.test.mjs`、`unit-runStrategy.test.mjs`、`unit-timeBasis.test.mjs` | 起訖顛倒者不檢(`btDays` 為負);`calcOrdersSummarySimple` 之無效時間仍得 `NaN` |
| 時間之先後、相同與否與對應依時刻判斷(`cmpBarTime` 與其上之四個內部函數) | R-DATE-05 | 已做(晚於 1.1.89):訂單排序、K 線之略過、持倉累計、因子序列與進場時間對應 K 線、`maxExitTime`、盈虧圖、推得之起訖 | `unit-timeForm.test.mjs` 11 案、`unit-parseBarTime.test.mjs` 22 案、`unit-genReport.test.mjs`、`unit-renderHtml.test.mjs` | 一方帶時差而另一方不帶者無從得知時刻:對應時視為不同,先後依字串(K 線陣列自身混用者拒收);讀取數據之套件以字串比較不帶時差之起訖與檔內之時間,檔內帶時差者之起訖兩端可差若干根 |
| 合併摘要之起訖為各策略 K 線之起始最早者與結束最晚者(`runStrategies`) | R-DATE-06 | 已做(晚於 1.1.92) | `unit-runStrategies.test.mjs` | 無 |
| K 線之時間須嚴格遞增,且全部帶或全部不帶時差(`chkOhlcTime`,五站) | R-BAR-01 | 已做(晚於 1.1.89):重複、倒序或混用即拒收,其間夾有無效時間者不因此漏檢;`runStrategy` 與快速評估另拒收任一根之無效 `time`(晚於 1.1.92);`buildKLinesTpSl` 於 `opt.tps`、`opt.modes` 為空陣列時亦檢 | `unit-parseBarTime.test.mjs`、`unit-timeForm.test.mjs`、`unit-buildKLinesTpSl.test.mjs`、`unit-calcOrders.test.mjs`、`unit-genKLinesTpSl.test.mjs`、`unit-buildStrategyFastSession.test.mjs`、`unit-runStrategy.test.mjs` | `calcOrders`、`genKLinesTpSl`、`buildKLinesTpSl` 不檢無效之 `time`,只使其不參與兩者之判定(刻意;三者皆依位置掃描,結果一致);快取檔只於建立時檢,載入時不檢(以先前版本對混用之 K 線所建者須重建) |

## 移除不用之 ott 參數(R-SIG,bt866b)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `calcOrdersSummary`、`calcOrdersSummarySimple`、`buildStrategyFastSession`、`calcBtDays`、`calcDayHoldSpan` 移除 `ott` 參數,舊呼叫以固定訊息 throw | R-SIG-01 | 已做(晚於 1.1.89) | `unit-calcOrdersSummary.test.mjs`、`unit-calcOrdersSummarySimple.test.mjs`、`unit-buildStrategyFastSession.test.mjs`、`unit-parseBarTime.test.mjs`;對拍工具 | 下游之呼叫站(策略套件之快速評估與掃描、求解套件之測試)改簽章由主控下一波派;`uIni` 之判準見 R-NUM-06;內部 `calcBtDays`、`calcDayHoldSpan` 只拒舊簽章,新簽章之其他無效值回 `NaN`(與裁示文字「其他不合型別者亦拒」之衝突列需裁示) |

## 時區時間函數 ott(R-OTT,第 855 項)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| 輸入之解讀與主機時區無關(帶時差依其時刻、不帶為台北牆鐘、其餘無效) | R-OTT-01 | 已做 | `unit-ott.test.mjs`(7 個主機時區) | 不收 `'YYYY-MM-DD HH:mm:ss'` 等寫法(依 wsemi 時間判斷函數) |
| 回傳之 dayjs 物件之 `format`、`valueOf`、`toDate`、`utc` 與兩個 `ott` 物件之間之 `diff`(含月、年)不受主機時區影響 | R-OTT-02 | 已做(含主機之空窗、整日跳過、倫敦一類主機、地方平時含秒;外審後不再固定 `$localOffset`) | 同上;新舊對拍;9 主機時區之跨主機比較 | 其後之 `add`、`subtract`、`startOf`、`clone` 依 dayjs:沿用原物件之偏移(1979 年以前跨台北切換者不符);跨主機切換之時、分、秒加減與落入主機空窗者偏移(隨機 4000 案中各 DST 主機 1~28 案);月、季、年之 `diff` 錨點落入主機空窗者偏;`diff` 之對象 utc 模式不同時依主機時區;00xx 年之月年加減、`set`、`startOf` 對映 19xx;`offsetName()` 為主機時區之名稱(UTC 主機與改前不同;主控裁示維持並已寫明) |
| 唯一實作(收斂) | R-OTT-03 | 本套件已做;下游之求解、交易所串接套件之同碼複本改引用本檔待次波 | — | 策略套件之 `makeOtt`、binance 資料下載套件之各檔本地 `ott` 改用 `buildOtt` 由主控下一波派 |
| 指定時區之工廠 `buildOtt(timeZone)`(`ott` 即 `buildOtt('Asia/Taipei')`) | R-OTT-04 | 已做(晚於 1.1.89);時區無效即 throw;偏移 0 回 UTC 模式物件 | `unit-ott.test.mjs`〈buildOtt〉23 案(紐約、倫敦、Lord Howe × 7 主機) | 非台北目標之衍生運算限制(沿用原偏移、月之 `diff` 錨點、UTC 模式與偏移模式之間之 `diff` 隨主機)已寫於 JSDoc、README;`offsetName()` 為主機時區之名稱 |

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
| 計算摘要所需之欄不可未給 | R-NUM-07 | 已做(晚於 1.1.89):`settings` 有給而缺 `uTrade`、`rTakeProfit`、`rStopLoss`、`rFee` 者於計算摘要前拒收(`runStrategy` 另含 `uIni`);不計算摘要者不檢,不結算訂單者只須 `uIni`、`uTrade` | `unit-parseSettings.test.mjs` | `withSummary` 為 `false` 時未給之欄仍以 `undefined` 運算,訂單之對應欄為 `undefined` 或 `NaN` |
| 函數層之數字參數(17 站) | R-NUM-06 | 已做(晚於 1.1.89):與 `settings` 同一判準,數字字串轉為 Number,無效(含 `Infinity`)即拒收 | `unit-parseNumArgs.test.mjs` 8 案 | 無 |

## 方向、條件、布林選項、寫入目標與報告(R-COND、R-BOOL、R-OUT)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `mode`、`sym`、`th`、`opr`、條件之 `key` 之檢測(`src/parseCond.mjs`,不入聚合入口) | R-COND-01 | 已做(晚於 1.1.89):各入口一致(快速評估之 `key` 亦須為非空字串),含 `calcOrders`、`closeAndSummaryOrders` 之訂單 `mode`;`runStrategies` 於執行任何策略之前先檢;`conds` 長度大於 0 即逐元素檢測,含單一空元素(晚於 1.1.92) | `unit-parseCond.test.mjs` 15 案、`unit-calcOrders.test.mjs`、`unit-closeAndSummaryOrders.test.mjs` | 無 |
| 執行失敗而略過之策略列於回傳之 `skipped` | R-COND-04 | 已做(晚於 1.1.89):`runStrategies` 與 `runStrategiesAndBacktest`;`message` 為固定訊息 | `unit-runStrategies.test.mjs` 10 案、`unit-runStrategiesAndBacktest.test.mjs` 6 案 | 原始錯誤須以 `runStrategy` 單獨執行取得(如 K 線倒序、`Close` 非正數者只見 `can not run strategy`) |
| 外部值作鍵之查表只認自有鍵 | R-COND-02 | 已做(晚於 1.1.89) | 同上 | 選項之自有鍵見 R-OPT-03 |
| `ordersFromBars` 之 `maxExitTime` 與快取檔之形狀 | R-COND-03 | 已做(晚於 1.1.89) | `unit-loadKLinesTpSl.test.mjs` | 無(快取未建之組合見 R-KL-02) |
| 布林選項只認布林(14 站) | R-BOOL-01 | 已做(晚於 1.1.89) | `unit-optBool.test.mjs` 14 案 | `opt` 為類別實例時六個入口之布林選項靜默用預設(`write*` 會寫出檔案;已載明於 README) |
| 寫入目標之檢查與寫檔失敗之回報(`src/writeOutput.mjs`,不入聚合入口);寫入目標即為本次讀入之檔(數據檔、`fpOrders`、報告模板)者拒收 | R-OUT-01、02 | 已做(晚於 1.1.89):全部寫檔入口,以解析後之絕對路徑與檔案身分判斷(檔案尚不存在者以上層資料夾之身分與檔名);輸出路徑於檢查時解析一次,檢查與寫入用同一份;唯讀之路徑(`fdOhlc`、`fdParam`、`fpOrders`、`loadKLinesTpSl` 之 `fpJson`)可為連結,寫入目標維持拒收(晚於 1.1.92) | `unit-writeOutput.test.mjs` 21 案;`unit-readSource.test.mjs` 之連結各案(檔案之連結以硬連結加 `lstat` 替身);`unit-genReport.test.mjs`;`unit-closeAndSummaryOrders.test.mjs`、`unit-buildKLinesTpSl.test.mjs` 之先後案 | 訂單、摘要、報告三檔依序寫出,其一寫檔失敗時先寫出者不移除;Windows 上目標檔被其他程式開啟時視為失敗,已算出之結果不回傳;寫入與清除暫存檔皆失敗者可能留下暫存檔;檔案系統不提供檔案身分者只憑路徑判斷;`fdOhlc`、`fdParam` 為相對路徑者,讀取數據時仍依當時之工作目錄;`fdTest` 即為數據資料夾而其內沒有同名之檔者照常寫出,寫出之 `orders.json`、`summary.json` 於下次執行時會被當作數據檔(屆時拒收);`buildKLinesTpSl` 之 `fpJson` 為數據資料夾內本次未讀之他檔者不拒 |
| 報告範本單趟代入與跳脫 | R-OUT-03 | 已做(晚於 1.1.89) | `unit-genReportCore.test.mjs` 4 案 | 無 |
| 輸出內容無法序列化時以固定訊息拒收且不寫出任何檔案 | R-OUT-04 | 已做(晚於 1.1.89) | `unit-writeOutput.test.mjs` | 無 |
| 報告頁之訂單表、績效卡片與時間軸提示文字內,文字以純文字顯示;訂單表之欄名只認自有鍵(晚於 1.1.92) | R-OUT-05 | 已做(晚於 1.1.89) | `unit-renderHtml.test.mjs` 19 案(不開瀏覽器) | 欄名不解讀為巢狀路徑,須先展開或以 `formatters` 取值(README 已載) |
| 零筆訂單之報告可完整呈現(盈虧圖顯示「沒有訂單」、訂單表只有表頭、時間軸為空);沒有已結算訂單者最終資金顯示初始資金、淨盈虧顯示 0,報酬率、年化、最大回撤率、勝率與夏普值顯示「無」;日報酬之標準差為 0 者之夏普值亦顯示「無」 | R-OUT-08 | 已做(晚於 1.1.89) | 同上;零筆、未平倉與一般訂單之報告曾於較早一輪以無頭瀏覽器開啟驗過(圖表套件為相近版本,非範本所指定者),其後之顯示改動只以替身執行內嵌腳本 | `genReport` 所讀之 `orders.json` 仍須為非空陣列;摘要物件與 `summary.json` 之值不變(沒有已結算訂單時,`rWin` 為 `'%'`;零筆訂單之 `uEquityFinal` 為空字串,見 R-SUM-02) |
| 時間軸之位置與提示文字一致:不帶時差者(含日字串)為瀏覽器之本地時間,帶時差者依其時刻 | R-OUT-09 | 已做(晚於 1.1.92) | `unit-renderHtml.test.mjs`(三個時區以子行程執行 `test/tools/timelineRunner.mjs`) | 未以真瀏覽器開啟 |
| 訂單表之 `opt.columns` 以所給者為準 | R-OUT-06 | 已做(晚於 1.1.89) | 同上 | 無 |
| 報告頁之第三方套件指定版本 | R-OUT-07 | 已做(晚於 1.1.89):套件庫網址皆寫到修訂版號 | 同上 | `cdn.tailwindcss.com` 未指定版本(指定版本之網址尚未以網路驗證);自有套件之網址依慣例不指定 |

## 缺值、止盈止損快取與選項之讀取(R-MISS、R-KL、R-OPT-03)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| 指標值為缺值者該條件不成立;`runStrategy` 與快速評估一致 | R-MISS-01 | 已做(晚於 1.1.89):單一取值函數 `src/toNum.mjs`(不入聚合入口) | `unit-missingValues.test.mjs` 15 案;對拍工具(有效資料 0 處不同) | 布林、`Infinity` 與非十進位寫法之字串亦為缺值(先前可使條件成立),README〈Breaking changes〉已載;同一條件序列有重複時間點者,兩入口皆只計一次並取最後一筆 |
| K 線之缺值不產生成交;進場價為 0 或負值者拒收 | R-MISS-02 | 已做(晚於 1.1.89):`Close`、`High`、`Low` 與訂單之三個價格欄;`calcOrders`(含經 `runStrategy`、`closeAndSummaryOrders`)與快速評估以同一訊息拒收非正數之 `priceStart`;`ordersFromBars` 對快取之 `close` 為 0 或負值者維持為未結,給 `opt.unit` 者無從計算名義而以同一訊息拒收(晚於 1.1.92) | 同上;`unit-calcOrders.test.mjs`、`unit-buildStrategyFastSession.test.mjs`、`unit-loadKLinesTpSl.test.mjs` | 訂單之 `uProfitOrLoss`、`uEquity`、`uTrade` 等金額欄為缺值或數字字串時不檢,摘要可失真(如 `calcSummary` 對字串之 `uProfitOrLoss` 以字串相接累計);`runStrategy` 對 `Close` 為數字字串之 K 線,訂單之 `priceStart` 仍為原字串(快速評估為數字),損益相同 |
| 快取之起點晚於終點者拒收 | R-KL-01 | 已做(晚於 1.1.89) | `unit-buildKLinesTpSl.test.mjs` 10 案 | 無 |
| 快取沒有之方向與止盈止損組合者拒收 | R-KL-02 | 已做(晚於 1.1.89);README 已註明候選須限於 `meta.modes` 與 `meta.tps` | `unit-loadKLinesTpSl.test.mjs` 17 案 | 以先前版本對含缺值之 K 線所建之快取,其內容仍含假觸發,須重建 |
| 快取之 `win` 不為 1、0、-1 者拒收 | R-KL-03 | 已做(晚於 1.1.89) | 同上 | 只檢所取用之進場時間與組合,不整檔檢測 |
| `genReport`、`buildStrategyFastSession` 之選項只認自有鍵 | R-OPT-03 | 已做(晚於 1.1.89) | `unit-genReport.test.mjs`、`unit-buildStrategyFastSession.test.mjs` | 其他入口之 `parseBarTime`、`parseSettingsNum` 與 `calcBaseUnitQuantity`、`buildBaseUnitNotional` 仍會讀到繼承之鍵 |

## 讀取之數據檔、先觸結果、訂單結算與摘要(R-DATA、R-KL-04 起、R-ORD、R-SUM-02、03)

| 功能 | 規則 | 現況 | 測試 | 已知缺口與待辦 |
|---|---|---|---|---|
| `runStrategiesAndBacktest`、`closeAndSummaryOrders` 只讀實際用到之數據檔,起訖只須落在這些檔之共同範圍;查無用到之檔者只略過用到它之策略 | R-DATA-01 | 已做(晚於 1.1.92) | `unit-readSource.test.mjs` 18 案 | 「查無」由 w-data-tdprovide 1.0.96 之 `opt.skipMissing` 略過;同一鍵於兩資料夾皆有檔者,K 線起始晚於 `timeStart` 時上游不拒絕(回饋 #35) |
| `loadKLinesTpSl` 之 `fpJson` 收檔案路徑、檔案內容(`Uint8Array`)或已解析之物件 | R-KL-04 | 已做(晚於 1.1.92) | `unit-loadKLinesTpSl.test.mjs` | 無 |
| `buildKLinesTpSl` 之 `opt.tps`、`opt.modes` 為空陣列者取預設 | R-KL-05 | 已做(晚於 1.1.92) | `unit-buildKLinesTpSl.test.mjs` | 無 |
| `genKLinesTpSl` 之 `opt.tp`、`opt.sl` 其一可為 `null`(不設該側) | R-KL-06 | 已做(晚於 1.1.92) | `unit-buildFirstTouch.test.mjs`、`unit-parseNumArgs.test.mjs` | 其他入口不收 `null`(刻意) |
| 先觸結果之單一實作(`src/buildFirstTouch.mjs`,不入聚合入口),整段跳過而結果同逐根比較 | R-KL-07 | 已做(晚於 1.1.92) | `unit-buildFirstTouch.test.mjs` 5 案 | 無 |
| 重算已結算之訂單時,未觸發者改為未平倉 | R-ORD-01 | 已做(晚於 1.1.92) | `unit-calcOrders.test.mjs` 13 案 | 無 |
| 各單只走訪其持倉期間之 K 線 | R-ORD-02 | 已做(晚於 1.1.92) | 同上 | 未出場之單走至末根(刻意;2 萬根 5 千單皆不出場約 0.6 秒) |
| 沒有已平倉單者(皆未平倉,或沒有任何訂單),最終資金為初始資金,累計盈虧、年化與等效年化為 0 | R-SUM-02 | 已做(晚於 1.1.92) | `unit-calcOrdersSummary.test.mjs` 12 案、`unit-calcOrdersSummarySimple.test.mjs` 3 案、`unit-buildStrategyFastSession.test.mjs` | 無 |
| 日報酬皆相同者之夏普值為 0 | R-SUM-03 | 已做(晚於 1.1.92) | `unit-calcOrdersSummary.test.mjs`、`unit-timeBasis.test.mjs` | 無 |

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
