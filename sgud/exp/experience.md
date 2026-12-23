# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-12-24 序列化失敗、摘要所需之欄、略過策略之告知與報告頁之文字(R-OUT-04、05、R-NUM-07、R-COND-04)

- **`JSON.stringify` 只對物件與 BigInt 呼叫 `toJSON`**:以 `Boolean.prototype.toJSON` 模擬序列化失敗無效;須以 `Object.prototype.toJSON`(`Object.defineProperty`、`configurable`、測後刪除)依物件特徵拋錯.
- **固定種子之隨機案可能一張單都沒有**:`genRandomCase` 之條件為隨機,實測 42 個相連之種子有 5 個 0 張單,「未給某欄仍可執行」一類之斷言於 0 張單時空泛成立.以隨機案驗證運算者須先斷言訂單數下限.
- **摘要所用之欄依選項而異**:不結算訂單(`withCalcOrderProfitOrLoss: false`)時各單皆未平倉,摘要只用 `uIni` 與 `uTrade`;一律要求五欄會使原本有效之呼叫失敗.
- **報告頁之四個腳本共用同一全域範圍**:以一般 `script` 內嵌,兩檔於頂層以 `let` 宣告同名函數時,後載入者整段無法執行;共用之小函數須定義於各函數內,並以「依序載入同一頁面」之案驗證.
- **`renderOrdersTable` 之選項以 lodash `merge` 合併**:陣列逐索引合併,`columns` 短於預設時其後仍為預設各欄;測試取前 N 欄比對.
- **Windows 上以改名取代之寫檔,目標檔只要被開啟(含允許共用刪除者)即失敗**(`EPERM`,約 0.3 秒重試後),原檔不變;以 `fs.openSync(fp, 'r')` 持有即可重現.

## 2026-12-06 快速評估之兩項快取(R-FAST-02,Gitea #310)

- **「跳過重複檢測」之快取,讀取順序要跟原式「停在哪裡」一起比**:稿版以欄之型別(number)決定走數值鍵,卻在某欄為 number 而**無效**(`-1`、`0`、`NaN`)時繼續讀後段欄;原式(`parseBaseUnitRule`)於無效欄即 throw.後段欄為會 throw 之存取子時 throw 訊息改變.修法:每讀一欄即以原式之同一判定檢查,無效即停讀、以已讀者組快照交給原式取得同一訊息.同類:`unit` 之一般物件判型原式做兩次(rule 之前、buffer 之前),快取路徑也要兩次,否則有狀態之判型陷阱次數不同.
- **`Array.prototype.every` 跳過洞,`for…of` 不跳**:把「逐棒迴圈中走到才 throw」之條件組改為先判資格再走快路徑時,`every` 對稀疏陣列為真,洞於建遮罩時即 throw;原式只有走到洞(前面之條件皆有值)才 throw.資格判斷一律以索引讀取並把 `undefined` 視為不合格,空條件組亦走原式.
- **快取上限只計資料位元組,不等於實際記憶體**:每個 `Uint32Array` 遮罩另有約 260～290 位元組之物件與 Map 條目開銷(Node 24);K 線 40 根(遮罩 8 位元組)時實際占用約為所計之數十倍.上限若是記憶體之安全界限,累計時每項另加固定開銷(本套件取 300,主控裁示).
- **加固定開銷後,以小上限值強迫走退回路徑之作法要跟著改**:累計值小於開銷之上限(原先 8、64 位元組)一個都不快取,測不到「部分快取」;改用數百至數萬.
- **上限比較之 `>`／`>=` 要挑「上限恰為整數個項目」之尺寸才分得出**:每項 512 位元組(53 個字之遮罩 212 + 300)時 32 MiB 恰 65536 個;一般尺寸兩者結果相同,變異存活.
- **heap 量測可以當穩定斷言之條件**:獨立子行程、`--expose-gc` 量測前後各回收兩次、取 `heapUsed + arrayBuffers` 之差,三次差異不到 1 KB;在 mocha 行程內不回收直接量則隨其他配置起伏.
- **以記憶體量測驗上限抓不到「少計末字」**:65536 根下少計末字只多 2 個遮罩(0.016 MiB).改以暫時換掉全域 `Uint32Array` 計數配置次數(本套件只有遮罩配置它),累計位元組可驗到一個遮罩之精度,且不受 GC 影響;同法可驗「重用」「不建遮罩之路徑」.
- **對大結構之失敗斷言會使 mocha 行程記憶體耗盡**:65536 根之訂單陣列以 `deepStrictEqual` 失敗時組差異字串,行程 abort(無任何摘要),變異批次把它判成「未判定」.改 `assert.ok(isDeepStrictEqual(a, b), 固定訊息)`.
- **隨機對拍要先拿已知有差之版本驗產生器**:同一產生器對稿版只抓到存取次序差,稀疏 `conds` 之結果差(洞前為全缺值條件)出現機率太低;產生器加入「洞前放全缺值條件」後 6,000 個 session 即抓到.差異分「結果／轉型次數／存取序列」三類輸出,才看得出抓到的是哪一種.
- **`npm install --offline` 對自本套件打包之 tarball 常失敗**(`ENOTCACHED`:傳遞相依之 packument 不在快取,鎖檔亦無 `resolved`):以本機 `node_modules` 逐一 `npm pack` 組一份 `resolved` 指向本地檔、帶 `integrity` 之鎖檔,再 `npm ci --offline`,全程不連網(本次 52 個 production 相依);另掛解析守門並以正例確認會擋.

## 2026-12-04 第 866/855 項續 bt866b:移除不用之 ott 參數、指定時區之工廠 buildOtt(R-SIG-01、R-OTT-04)

- **dayjs utc 外掛之 `utcOffset(input)` 把絕對值 ≤ 16 之數值當作小時**(字串輸入經解析後亦同):以分為單位直接傳偏移時,地方平時之小偏移(倫敦 `-00:01`、巴黎 `+00:09`)被放大 60 倍(倫敦 0099 年得 `-01:00`).台北之偏移皆 > 16 分故上一輪看不出;改以目標時區建構時須直設 `$offset`(分)與 `$u = false`(同 keepLocalTime 分支).
- **偏移為 0 之目標時刻須回 UTC 模式物件**(同 dayjs timezone 外掛):偏移模式之 `$offset` 為 0 時,`toDate('s')` 以 `$offset` 之真假取牆鐘而退回瞬時,`startOf` 隨主機錯.代價:UTC 模式與偏移模式之物件間之日、週、月、季、年之 `diff` 依主機時區(utc 外掛之 `diff` 以 `$u` 是否相同判斷);倫敦冬令對夏令之月差在 Asia/Taipei、UTC、Lord Howe、Apia 主機為 -5、在紐約、倫敦、Azores 主機為 -6.
- **非台北目標之衍生運算限制以 7 主機逐項探測後才寫入 JSDoc**:跨目標時區切換之月之 `diff` 因錨點(`this.add(月數)`)沿用本物件之偏移而少 1(紐約 1 月 15 日 12 時對 7 月 15 日 12 時得 -5,與主機無關);主機與目標同為紐約時 `add(24,'hour')` 跨切換偏 1 小時、重疊內 `add(1,'hour')` 時刻不變;目標空窗日之 `startOf('day')` 落在主機空窗者隨主機(Azores 主機之倫敦 2026-03-29 得 01:00).只在台北目標上量過之限制敘述不能直接套到有日光節約之目標.
- **時區名稱之檢測以 wsemi `datems2strTZ(0, tz) === ''` 為準**(同 `genClockTZ`、`time2msTZ`):Node 24 之 Intl 另收 `'utc'`、`'asia/taipei'`、`'+08:00'`、`'EST'`、`'Etc/GMT-8'`,拒 `'Z'`、`'Local'`、前後帶空白者;JSDoc 須寫「依執行環境之 Intl」,不寫死「只收 IANA」.
- **移除參數之入口檢測只檢第一參數之型別,不擴大判準**:公開函數以既有之 `ispnum`、新增之 `isPlainObj` 拒舊呼叫之函數;`ispnum` 收正數之數字字串與 `Infinity`(既有契約),測試之拒絕清單不得列入(初稿列入而紅 2 案).內部 `calcBtDays`、`calcDayHoldSpan` 只拒函數,其餘非字串維持回 `NaN`,以免改變 `calcOrdersRatio` 等之無關公開行為.
- **對拍工具以函數之 `length` 辨識舊簽章**:`(ott, uIni, …, opt = {})` 之 `length` 為 5、`(uIni, …, opt = {})` 為 4(預設值參數之前之個數),舊版包成 `(...args) => f(ott, ...args)` 再比對;新舊皆可比且 0 差即證包裝正確(包錯則舊版以 `uIni` 為 `ott` 而崩潰).
- **對拍含「現在」之輸入須固定現在**:新舊兩版取值相隔數毫秒,`ott()`、`ott(null)` 之 `format`、`valueOf` 必不同;於子行程替換 `Date`(無參數建構與 `now()`)後 0 差.工具之三種變異(改一個數字、多一個欄位、少一個欄位)須於固定現在之後再驗,否則「每主機都有差」會掩蓋變異是否被抓到.
- **移除參數時之舊簽章偵測要看「實參個數」,不只看第一參數之型別**(外審 sol [01]):內部函數之第一參數改為時間字串後,若「第一參數為函數即拒」,則不先檢時間字串之公開呼叫端(`calcOrdersSummarySimple` 之 `timeOhlcStart`、`calcOrdersRatio` 之 `'span'` 訂單之 `timeStart`)收到函數時由 `NaN` 變為拋錯,改變了無關之公開行為.改為「第一參數為函數且多給 1 個實參」(以剩餘參數 `...rest` 判,不改函數之 `length`)才拒,新簽章下函數同其他無效值回 `NaN`;並以公開入口之回歸案守住.
- **外審補出之 dayjs 限制多屬既有、台北亦然**:主機之地方平時(秒級偏移)亦使同偏移物件之月差隨主機(巴黎主機 1911 年);主機空窗內之物件之衍生物件「欄位推移而 `valueOf` 不推移」可差一整日(Apia);0000~0099 年依方法與單位而異(`startOf`、`endOf` 對映 19xx,UTC 模式之日以下單位除外;`add(1,'month')`、`set('date')` 不對映;`set('month')` 失落 0000 年之閏日).限制敘述要以「方法 × 單位 × 模式(UTC/偏移)× 主機」逐格實測後再寫,不以一句概括.
- **`offsetName` 對無效物件拋 `RangeError`**(timezone 外掛以 `Intl` 格式化 `NaN`):對拍之逐欄取值須各自 `try/catch` 記錯誤名稱,否則一個無效輸入使整個子行程失敗.

## 2026-12-04 第 866 項併第 855 項:ott 收斂與修正、時間標籤之差改 wsemi(R-DATE-03、R-OTT)

- **dayjs 之偏移物件(utc 外掛之 `utcOffset`)以本機 `Date` 之欄位承載目標牆鐘**,`valueOf` 為 `$d − ($offset + ($x.$localOffset || $d.getTimezoneOffset()))` 分:①目標牆鐘落在主機時區之空窗或整日跳過之日時,沒有任何本機 `Date` 之欄位等於它,`format` 必偏;②`$localOffset` 為 0(倫敦冬令、UTC 一類主機)時 `||` 改取 `$d` 之本機偏移,`$d` 跨入夏令即偏 1 小時;③1900 年前之地方平時偏移含秒,`getTimezoneOffset` 只取整分(V8),`valueOf` 偏數秒(紐約 2 秒、倫敦 15 秒、Apia 4 秒).只用公開 API 無法兼顧,本案以「本機 `Date` 之欄位即台北牆鐘 + `utcOffset(偏移, true)`」建構,再核對欄位與 `valueOf`,不符時改寫 dayjs 之欄位,`$d` 取被推移之本機 `Date`、`$localOffset` 取使 `valueOf` 即時刻之值(`src/ott.mjs`);其後之 `add`、`startOf` 仍依 dayjs.
- **`$x.$localOffset` 設與不設之取捨**(外審 neon F1;9 主機時區 × 4000 案實測):設之(dayjs 經 `utcOffset(off)` 之作法)則新物件之 `valueOf` 依「時刻 + 加量」,時、分、秒加減之 `valueOf` 對而欄位偏,但日、月加減、`startOf` 之 `valueOf` 與月、年之 `diff` 跨主機切換即偏 1 小時(紐約 4000 案中月加法 660 案);不設則新物件之 `valueOf` 與其欄位一致,日曆類全對,只剩跨切換之時、分、秒加減(欄位與 `valueOf` 同偏).本案取不設.`$localOffset` 為 0 時 utc 外掛以 `||` 改取本機偏移,要固定為 0 須以 `Number.MIN_VALUE`(加於整數之 `$offset` 時被吸收).
- **dayjs timezone 外掛之時區標記(`$x.$timezone`)會接管 `startOf`**(外掛以 `format` 字串再經 `tz(…, true)` 依主機時區重算),`endOf`、月之加減(經 `daysInMonth` → `endOf`)與月之 `diff` 隨之依主機時區;補回標記以求 `offsetName()` 與改前一致時,紐約主機 6000 案中 `startOf('day')` 33 案、月之 `diff` 54 案偏(外審 sol 第二輪 F4 之取捨實測).兩需求衝突時取「與主機無關」,`offsetName` 之差列需裁示.
- **以標記判定 dayjs 物件(`dayjs.isDayjs`)者,其 `valueOf` 可拋錯或回非數字**(一般物件帶 `$isDayjsObject` 即過):取值須 `try` 並驗為數字,否則以無效處理(外審 sol N5).
- **`clone`、`add` 自 dayjs 物件之 `$d` 以本機 getter 重建欄位**:手動改寫欄位(`$y`…`$ms`)而 `$d` 不合者,`clone()` 即變回 `$d` 之牆鐘;回推 `$d` 時取「被推移之本機 Date」才與 dayjs 原生行為一致(往後推移),另取任意值會倒退(Apia 之 2011-12-30 曾退為 12-29;外審 F3).
- **dayjs 之 `diff` 於兩物件之 `$u` 一為 `false`、一為 `undefined` 時改走本機時區**(utc 外掛之 `diff` 以 `this.$u === input.$u` 判斷):舊 `ott` 經 `dayjs.tz(字串)` 者 `$u` 為 `undefined`、經 `dayjs.tz(dayjs物件)` 者為 `false`,兩者相減之小數日隨主機時區之日光節約差 1 小時(紐約主機 6000 案中 1411 案).新 `ott` 一律經 `utcOffset(…, true)`,`$u` 皆為 `false`.
- **Git Bash 之 `TZ=區/城 node …` 不傳給原生程式**(子行程仍為主機時區,`$localOffset` 為 -480 即可看出);多時區探測一律以 `spawnSync(…, { env: { ...process.env, TZ } })` 起子行程,並斷言 `getTimezoneOffset()` 已生效.主機時區之軸須含「其後之偏移為 0 之空窗」(Atlantic/Azores 之 2025-03-30)才殺得掉 `|| 1` 之變異.
- **台北午夜不存在之日共 20 日**(1937-10-01 改用 +09:00、1946~1961、1974、1975、1979 之日光節約起始);先前所記之 19 日未含 1937-10-01.以 Intl 逐 30 分掃描牆鐘時,1896 年前之地方平時(+08:06)使整點全不出現,須自 1896 起掃(本案探測未限範圍而印出兩千餘列,探測輸出須先加上限).
- **以 `getTimeDiff` 取代 dayjs 之 `diff` 須保留截斷向 0 且無 `-0`**(dayjs 以 `n < 0 ? Math.ceil(n) || 0 : Math.floor(n)`):`Math.trunc(x) + 0`;無效輸入(`null`)須明確轉 `NaN` 或 reject,`null % n` 為 0、`Math.max(1, Math.ceil(null))` 為 1,會靜默通過.
- **對拍新舊 `ott` 時 Taipei、UTC 主機須 0 差,DST 主機之差異須逐欄分類**:本案新版之直接欄位(`format`、`valueOf`、`diff`、`utc`)於 7 個主機時區逐位相同,只剩 `add`、`startOf` 之衍生欄因 dayjs 而異.

## 2026-12-04 日期處理改用 wsemi(R-DATE)

- **dayjs 之 `diff(…,'day')` 不是曆日差**:起日之午夜不存在(日光節約起始,如 Asia/Taipei 1974-04-01)時物件被推到 01:00,差 23 小時截斷成 0,持倉天數少 1.以「隨機日期與獨立之曆日差對拍」抓不到(罕見日),要先以逐日掃描找出受影響之起算日(探測:對 1945~1981 逐日以次日為訖,得 19 個),測試直接用那些日子.
- **dayjs timezone 外掛之時區物件以本機時間之 `Date` 承載牆鐘時刻**:主機時區之空窗內,`format()` 偏移(紐約 02:30 台北變 03:30;Apia 整日跳過之日連日期偏移),但 `valueOf()` 與 `diff` 仍對.只在 Taipei 或 UTC 主機上看不出;須以 node 子行程之 `env.TZ` 指定主機時區並斷言 `getTimezoneOffset()`,「現在」類另以子行程內替換 `Date`(無參數建構與 `now()`)固定瞬時.「現在」字串改用 wsemi `genClockTZ`(欄位取自 `Intl`).
- **`ott` 對帶時差字串之解讀**:`ot.tz('…T20:00:00+08:00', 'Asia/Taipei')` 得台北 12:00(先換 UTC 再當台北牆鐘時刻);寫測試時不可假設它換成正確之台北時間.要驗「日字串取自 `ott`」用後移固定小時之 `ott`(`(t) => ott(t).add(8,'hour')`),且起訖兩端各給一組能分出差別之案(只測起日時,「訖日取原字串」之變異存活).
- **`getTimeBetween(起, 訖, 'days').length` 為頭尾皆含之日數**,但須 wsemi ≥ 1.9.97(舊版起訖相同回 `[]`);起大於訖回 `[]`,要保留負向日差須自行反向呼叫;無效輸入亦回 `[]`,須轉為 `NaN`(不可讓 0 流入 `1 / dayHold`).
- **`npm i <套件>@latest` 會把 CRLF 之 `package.json` 改寫成 LF 並加尾端換行**:要最小差異時以改前副本還原後只改版本字串;`package-lock.json` 之 `version` 會同步為 `package.json` 之值.

## 2026-11-18 依基礎單位定每單名義(Gitea #171)

- **`runStrategies` 之逐策略 `try/catch` 會吞下一切錯誤**(不只「時間點無參數無法下單」):新增之設定若在 `runStrategy` 內 throw,經 `runStrategies` 時該策略被靜默略過(全部略過則以誤導之 `invalid timeOhlcStart` 失敗).凡新增「給了而無效即拒絕」之設定鍵,須在 `runStrategies` 之迴圈前預檢(R-BU-05),並以「有效策略與無效策略並存」之案驗證(只測全部無效會被另一個錯誤訊息掩蓋).
- **輸入檢測落地順序**(跨套件規格 §7.2、Q3-c):以 `isenum`(正數另加 `{ gt: 0 }`、非負加 `{ min: 0 }`)或 `iseint(…, { min: 1 })` 判定,通過才 `cdbl`/`cint` 轉型,其後只用轉換值;不用 `isnum`、`Number()`、`cdbl` 之結果判斷.wsemi `isobj` 收類別實例(原型非 `Object.prototype`),與規格 O1(原型為 `Object.prototype` 或 `null`)不同:本案以 `isobj` 加原型檢查之 `isPlainObject`(`src/calcBaseUnitQuantity.mjs`,內部用)落實 O1,wsemi 側之調整列回饋.
- **十進位定點之結果轉回 Number 可能為 `Infinity`**:格數 `k` 在安全整數內不保證 `k × stepSize`、`× price`、`× units` 在雙精度範圍內(例:`stepSize` 1e308、`minQty` 1.5e308 時 `k` 為 2 而 `q0` 為 `Infinity`).對外回傳之數量與名義須 `Number.isFinite`,否則 throw(外審之第一個屬實發現,自己之輸入空間表漏了「結果超出值域」一軸).
- **字串輸入之精度**:十進位轉換經 `cdbl` 轉 Number 後以 `String(Number)` 之最短表示為準,字串須 15 位有效數字內才與原字串之十進位值相同;測試之隨機案以 `String(v)`、`' ' + String(v) + ' '`、`v.toExponential()`、`'+' + String(v)` 四種寫法驗證結果與數字輸入逐位相同.
- **快速評估耗時之比較須防雜訊**:同機有他任務並行時,中位數之誤差可達 ±6% 且正負號會翻(同一密集進場設定下,修改版對前一版之中位數差在 -2.1% 至 +6.9% 間,最小值之差在 +1.7% 至 +13.8% 間,後者亦受長時間執行之漂移影響);以多輪交替執行(兩種先後順序各一次)、以 `process.cpuUsage()` 之 CPU 時間計(比牆鐘受搶佔影響小)並同時看最小值(最不受干擾之估計)判斷,單次或單向之執行不足以下結論(本案以 CPU 時間、25 輪,中位數差為 -0.2% 與 +4.7%、最小值差為 +3.2% 與 +0.2%,兩種順序之正負號不一致,視為雜訊內).密集進場(約半數棒觸發)比稀疏進場更易顯出逐單額外判斷之成本,比較時兩種都要量.
- **`git archive` 於 `core.autocrlf=true` 環境輸出 CRLF 文字**,即使索引為 LF.以其為基準版做字串比對或變異時須先把換行正規化為 LF,否則 `find` 不到而變異未套用.
- **變異測試之做法**:於 `./tmp/` 之副本(src 與 test)內逐項「改壞 → 跑新測試 → 還原」,每項之 `find` 須恰出現一次(或指定第幾次),全部跑完核對副本與 repo 之 src 逐位相同;存活者先判斷是測試缺口還是等價變異(本案之 `X03`「預檢對 falsy 之 `unit` 略過」存活,補 `false`、`0`、`''` 案後轉紅).
- **測試不用 `new Number(…)`/`new String(…)` 造包裝物件**(lint `no-new-wrappers`):以 `Object(1)`、`Object('x')` 取得同樣之包裝物件.
- **對拍工具** `test/tools/cmpOutputs.mjs`:未給新選項時,以前一版 src 為基準比對全部輸出(R-OPT-01);工具本身以「在副本內微幅改動未給選項之路徑」驗證有鑑別力(三處各改一處皆報出差異).前一版 src 取得:`npm pack w-trade-backtest@<版本>` 解出 `package/src`,或 `git archive <commit> src` 解出.
- 暫存資料夾慣例:本套件測試用 `buildFdTmp(name)` 產出之 `./test/tmp-unit-<名>`(測試結束整夾刪除);`g.mjs` 會建 `./test/tmp-g/`,跑完須手動刪除(未被 `.gitignore` 排除).

## 2026-11-18 每根時長與時間口徑(R-BT)

- **修正「以開盤標籤計」之偏差在 4hr 也會改變數字**:持倉天數(日期差 + 1)與回測天數(首末根開盤之日差)之偏差於日線最明顯(次根出場 2 日、少計末根 1 日),但依實際時點重算時 4hr 之跨午夜短單與末根 20:00 之窗亦變.找不到「4hr 恰等於現行、日線正確」之有原則算式,故分成兩個選項:`intervalSec` 只宣告每根時長(不改任何數字),`timeBasis: 'span'` 才改口徑(R-BT-02 ~ 04).
- **摘要不可增欄**:使用端之忠實重放以摘要逐欄比對且把「新摘要獨有之欄」算作差異;新選項若回寫進摘要,即使數字全同也會被判不一致.口徑記在策略檔之 `settings`(策略檔隨檔落地 `settings`,檔名不含之).
- **`calcOrdersSummary` 會就地於訂單上加 `uTradeAll`、`rTradeAll`、`numTradeAll`**,`calcSummary` 會就地重算 `uEquity` 等:對拍時同一份訂單先後餵給摘要與再比訂單本身,會出現「假差異」(本案擴充對拍工具時踩到,改為兩邊各自重建訂單).
- **dayjs 之 `diff(…, 'day', true)` 以時差補償之小數日**:跨日光節約切換日之日線仍為 1 日;`add(n, 'second')` 保留原物件之時差(跨切換點後之當地時刻差 1 小時).
- **以發布版 src 對拍時,副本須放在能解析到同一份相依之位置**(副本置於可解析到同一份相依之專案內,使 `wsemi`、`lodash-es`、`dayjs` 皆解析到同一 `node_modules`),否則會向上解析到不相干之 `node_modules`.
- **`'span'` 改變年化之幅度與窗長成反比**:相對變化約為 `−intervalSec ÷ 86400 ÷ btDays`,長窗(約千日)約 −0.1%,7 根日線之窗約 −14%;只以長窗之實測寫幅度會低估短窗之影響.
- **每根時長之上限**:`intervalSec` 若只要求安全整數,極大值(如 `1e13`)會使 `'span'` 之 `btDays` 經 dayjs 變成 `NaN` 而不拋;故加上 365 日之上限與 60 之倍數.
- **上限之入口級測試須用 60 之倍數之極大值(如 `9e12`)**:`1e13` 不是 60 之倍數,會先被「60 之倍數」之檢查擋下,拿掉上限時入口案仍綠(實測:入口案用 `1e13` 時,拿掉 `max` 之變異存活;改用 `9e12` 後 4 個入口案轉紅,`calcBtDays` 於 `9e12`、`1e13` 皆得 `NaN`).上限、倍數兩個判準各須有只被自己擋下之值.

## 2026-11-18 settings 數值欄收數字字串並轉型(Gitea #181 之追加項,R-NUM、R-BU-06)

- **現況之失真形狀**(1.1.42 實測):`settings.uIni` 為數字字串時 `calcOrders` 之權益以字串串接(`'1000' + 4.9 …`),摘要之等效年化為 `'%'`;`rTakeProfit` 為字串時止盈價 `(1 + '0.05')` 為 `'10.05'`;`runStrategies` 之 `uIni` 為數字字串者被逐策略 `try/catch` 靜默略過,合併本金 0 而 reject `uIni[0]…`;`evaluate` 之 `input.tp` 為字串時 `uEquityFinal` 為 12717 對數字之 1017(同一隨機案);`ispnum(Infinity)` 為真,`uIni: Infinity` 通過後摘要為 `null`.
- **JS 型別強制使部分「用原值」之變異為等價變異**:`1 - '0.03'`、`'0.0005' * 100`、`uMaxMax - '1000'`、比較式皆將數字字串轉為數字,只有 `+`(串接)與以原值存入訂單欄位(`rTakeProfit: st.rTakeProfit`)才顯出差異.故變異「止損價(long)用原值」「止盈價(short)用原值」「`uFee` 之 `rFee` 用原值」「`calcOrdersSummary` 之 `uIni` 用原值」存活,經對拍工具確認 0 處不同後判為等價(非測試缺口);測試以「訂單與摘要之型別皆為 Number」與逐位相等斷言,已涵蓋會顯出差異之站點.
- **值域之判斷**:`uIni`、`uTrade`、`rTakeProfit`、`rStopLoss` 為正數,`rFee` 為非負數(0 為有效).數值之 0 與負數原先靜默產生失真摘要(實測:`uTrade: 0` 使 `uTradeAllMax` 為 0、`rWin` 為 `100.00%`;`rTakeProfit: -1` 使 `uEquityFinal` 為 -1029.9),與 `calcOrdersSummary` 既有之 `uIni` 正數判準、`genKLinesTpSl` 既有之 `tp`、`sl` 正數判準同向;屬「給了而無效即拒絕」之範圍(#181 已定).
- **快取鍵之污染**:快速評估之 `getFirstTouch(tp, sl)` 以 `` `${tp}_${sl}` `` 為鍵,`'0.05'` 與 `0.05` 同鍵;若 `opt.tpsls` 預建以字串建表,其後給數字者亦取到依字串建置之失真表.故轉型須在作鍵與建表之前.
- **`null` 與 `undefined`**:`lodash get(obj, key, 預設)` 只對 `undefined` 取預設,`null` 原樣回傳;快速評估之 `settings.uIni: null` 於舊版以 0 參與運算.統一以 `isGiven`(非 `undefined` 與 `null`)判斷未給.
- **`settings.unit` 給了時 `uTrade` 不使用**:不檢測(無效值不拒),以免拒絕一個不影響結果之欄位;`unit` 為 `null` 視同未給,`uTrade` 仍檢測.
- **修前紅之做法(不經 git stash/checkout)**:`git archive HEAD src` 解到 `./tmp/…/base/src` 為基準版;另建 `red/` 副本(基準版 src 加一個只存在於副本之 `parseSettings.mjs` 樁,使新測試檔可載入)與當前 `test/` 之複本,以 `npx mocha --no-parallel <副本內測試檔>` 跑,各案依 1.1.42 之行為各自失敗(新檔 `unit-parseSettings` 18 敗 3 過、`unit-timeBasis` 25 敗 6 過、`unit-buildBaseUnitNotional` 3 敗;`unit-parseBarTime` 因無 `src/barTime.mjs` 無法載入).
- **變異執行器之階段**:新測試四檔(約 5 秒/項)判生死,存活者再跑對拍工具(約 30 秒/項;數字字串案與「只給 `intervalSec` 不變」由它殺死)判等價與否;一次持鎖不超過 15 分鐘,分批跑.`find` 於 CRLF 檔(`genReport.mjs`、`runStrategiesAndBacktest.mjs`、`README.md`、`g.mjs`、`test/unit-setup.mjs`、`test/unit-buildBaseUnitNotional.test.mjs`)含 `\n` 者會找不到,單行 `find` 不受影響.
- **Edit 工具於 CRLF 檔**:新增之多行文字會依檔案換行寫成 CRLF(實測 `unit-buildBaseUnitNotional.test.mjs` 673 行皆有 CR),不必另轉換行.
- **熱路徑(快速評估)之固定成本**:每次 `evaluate` 新增之檢測(`parseSettingsNum` 三欄、`parseBarTime`、`tp`/`sl` 之 `parseNum`)初版為「逐次配置選項物件、逐欄組合名稱字串、數字亦經 `isenum`」,整體 A/B 單次量測之最小值差為 +6.8%(密集)與 +8.0%(稀疏);改寫後同法再量三次,最小值差落在 -11.7% ~ +16.5%(雜訊大於訊號,無法據以下結論);故改為模組層常數選項、名稱於 throw 時才組合、數字以直接比較先行(與 `isenum` 對數字之判準相同,以 2000 個隨機值與邊界值驗證)後,獨立量測(`process.cpuUsage()`、各 200 萬次)為 `parseSettingsNum` 約 0.14 µs、`parseBarTime` 約 0.01 µs、`parseNum` 兩次約 0.02 µs,合計約 0.2 µs,約為 `evaluate` 單次(約 55 µs,47 根 K 線)之 0.3%.整體 A/B 比較在多任務並行之機器上無法分辨此量級,應以固定成本之獨立量測為準.
- **獨立複審(sonnet,唯讀,只給契約與新舊碼)之收穫**:指出 `runStrategiesAndBacktest` 先讀取數據再檢測(提案已載明,維持)、數值之 0 與 `Infinity` 被收緊(已於 JSDoc 明寫)、三處 JSDoc 與行為不符(已修)、函數層同形缺陷(列入狀態檔「發現」).
