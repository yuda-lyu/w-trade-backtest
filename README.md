# w-trade-backtest
A tool for trade backtest.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-trade-backtest.svg?style=flat)](https://npmjs.org/package/w-trade-backtest) 
[![license](https://img.shields.io/npm/l/w-trade-backtest.svg?style=flat)](https://npmjs.org/package/w-trade-backtest) 
[![npm download](https://img.shields.io/npm/dt/w-trade-backtest.svg)](https://npmjs.org/package/w-trade-backtest) 
[![npm download](https://img.shields.io/npm/dm/w-trade-backtest.svg)](https://npmjs.org/package/w-trade-backtest) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-trade-backtest.svg)](https://www.jsdelivr.com/package/npm/w-trade-backtest)

## 定位
交易策略之回測、訂單結算與績效摘要工具

## 何時用 / 不適用
- 適用:給定 K 線與因子序列,以進場條件(`sym`、`th`、`and`/`or`)與止盈止損回測單一或多個策略,取得訂單與績效摘要(勝率、最大回撤、夏普值、等效年化)
- 適用:已有下單清單(各筆含 `mode`、`timeStart`、`priceStart`、`uTrade`、`uFee`、`priceTakeProfit`、`priceStopLoss`),依 K 線結算止盈止損與盈虧後重算摘要(`calcOrders`、`calcSummary`)
- 適用:輸出 HTML 回測報告(權益曲線、訂單表、時間軸;開啟報告時由 CDN 載入圖表函式庫,需網路)
- 適用:求解時重複評估同一段 K 線之多組條件(`buildStrategyFastSession`,回傳精簡摘要,不含最大回撤與夏普值),或依交易所規則算下單之基礎單位(`calcBaseUnitQuantity`)
- 不適用:門檻與止盈止損之最佳化求解請用 w-trade-solve;自抓行情到建置策略庫之整套流程請用 w-trade-strategy
- 不適用:因子與技術指標之計算請用 w-data-trade;本套件只依給定之 K 線模擬結算,不連交易所、不送實際訂單

## API 一覽
<!-- wpt:api:start files=WTradeBacktest.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WTradeBacktest.runStrategy | ott, strategy, funGetSeries, [opt], [opt.withCalcOrderProfitOrLoss], [opt.withSummary] | 執行單一策略回測 |
| WTradeBacktest.runStrategies | ott, strategies, funGetSeries, [opt], [opt.withCalcOrderProfitOrLoss], [opt.withSummary] | 執行多策略回測 |
| WTradeBacktest.runStrategiesAndBacktest | ott, fdOhlc, fdParam, strategies, timeStart, timeEnd, fdTest, [opt], [opt.writeOrders], [opt.writeSummary], [opt.writeReport] | 執行多策略回測並輸出訂單、摘要與報告檔案 |
| WTradeBacktest.calcOrders | arrOhlc, orders, [opt], [opt.uIni] | 結算訂單，依K線序列判斷各下單之止盈止損觸發並計算盈虧 |
| WTradeBacktest.calcOrdersRatio | ott, orders, [opt], [opt.intervalSec], [opt.timeBasis] | 計算各已平倉訂單之持倉天數與等效日盈虧比例 |
| WTradeBacktest.calcOrdersSummary | uIni, ordersAll, timeOhlcStart, timeOhlcEnd, [opt], [opt.intervalSec], [opt.timeBasis] | 統計全部訂單之回測摘要 |
| WTradeBacktest.calcOrdersSummarySimple | uIni, ordersAll, timeOhlcStart, timeOhlcEnd, [opt], [opt.skipSort], [opt.intervalSec], [opt.timeBasis] | 統計全部訂單之精簡版回測摘要 |
| WTradeBacktest.calcSummary | ott, uIni, orders, timeOhlcStart, timeOhlcEnd, [opt], [opt.intervalSec], [opt.timeBasis] | 基於全部交易單重算累積收益並統計回測摘要 |
| WTradeBacktest.closeAndSummaryOrders | ott, fdOhlc, fdParam, uIni, timeOhlcStart, timeOhlcEnd, keyOhlc, ordersSubmit, fdTest, [opt], [opt.writeOrders], [opt.writeSummary], [opt.writeReport], [opt.intervalSec], [opt.timeBasis] | 結算下單清單並輸出訂單、摘要與報告檔案 |
| WTradeBacktest.genReport | ott, fpOrders, [opt], [opt.fpOut], [opt.name], [opt.uIni], [opt.timeOhlcStart], [opt.timeOhlcEnd], [opt.withWriteSummary], [opt.intervalSec], [opt.timeBasis] | 由orders.json產製績效html報表 |
| WTradeBacktest.genReportCore | r, fpOut | 產出html回測報告 |
| WTradeBacktest.genKLinesTpSl | arrOhlc, [opt], opt.tp, opt.sl, [opt.mode] | 計算各K線進場後之止盈止損先觸結果 |
| WTradeBacktest.buildKLinesTpSl | fdOhlc, fdParam, fpJson, [opt], opt.keyOhlc, opt.ts, opt.te, [opt.tps], [opt.modes] | 建置各K線與各止盈止損組合之先觸結果快取檔 |
| WTradeBacktest.loadKLinesTpSl | fpJson | 載入止盈止損先觸結果快取檔並提供訂單重建 |
| WTradeBacktest.buildStrategyFastSession | opt, opt.arrOhlc, opt.mode, opt.serieses, [opt.tpsls] | 建立策略快速評估session，供求解熱路徑(如RGA/PSO目標函數)重複評估同一K線窗之不同條件組合 |
| WTradeBacktest.calcBaseUnitQuantity | price, rule, [opt], [opt.buffer], [opt.units] | 計算交易所規則下之基礎單位數量(最小可下單數量)與其名義價值 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-trade-backtest
```

## 用法
以 4 根 4hr K 線回測一個做多策略(不讀檔、不連網;`ott` 為時區時間函數,由呼叫端傳入):
```js
import WTradeBacktest from 'w-trade-backtest'
import ott from 'w-trade-backtest/src/ott.mjs'

//K 線與進場訊號序列(實務上由檔案或資料庫取得)
let arrOhlc = [
    { time: '2020-01-01T00:00:00', Open: 100, High: 101, Low: 99, Close: 100 },
    { time: '2020-01-01T04:00:00', Open: 100, High: 106, Low: 100, Close: 105 },
    { time: '2020-01-01T08:00:00', Open: 105, High: 107, Low: 102, Close: 103 },
    { time: '2020-01-01T12:00:00', Open: 103, High: 104, Low: 94, Close: 95 },
]
let arrSig = [
    { time: '2020-01-01T00:00:00', param: 1 },
    { time: '2020-01-01T04:00:00', param: 0 },
    { time: '2020-01-01T08:00:00', param: 1 },
    { time: '2020-01-01T12:00:00', param: 0 },
]
let funGetSeries = async (key) => (key === 'btc' ? arrOhlc : arrSig)

//做多策略: sig > 0.5 時以收盤價進場, 止盈 5%、止損 3%、手續費 0.05%
let strategy = {
    mode: 'long',
    keyOhlc: 'btc',
    conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }],
    settings: { uIni: 1000, uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 },
}

let r = await WTradeBacktest.runStrategy(ott, strategy, funGetSeries)
console.log(r.orders.map((o) => `${o.timeStart} ${o.priceStart}->${o.priceEnd} ${o.modeResult}`))
// => [ '2020-01-01T00:00:00 100->105 profit', '2020-01-01T08:00:00 103->99.91 loss' ]
console.log(r.summary.numTrade, r.summary.rWin, r.summary.uEquityFinal)
// => 2 50.00% 1001.8
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-trade-backtest/blob/master/g.mjs)]
```alias
import WTradeBacktest from 'w-trade-backtest'
import ott from 'w-trade-backtest/src/ott.mjs' //時區時間函數由外部傳入, 可用src/ott.mjs或自行以dayjs包裝


async function test() {

    //arrOhlc, 6根4hr K線
    let arrOhlc = [
        { time: '2020-01-01T00:00:00', Open: 100, High: 101, Low: 99, Close: 100 },
        { time: '2020-01-01T04:00:00', Open: 100, High: 106, Low: 100, Close: 105 },
        { time: '2020-01-01T08:00:00', Open: 105, High: 107, Low: 102, Close: 103 },
        { time: '2020-01-01T12:00:00', Open: 103, High: 104, Low: 94, Close: 95 },
        { time: '2020-01-01T16:00:00', Open: 95, High: 98, Low: 92, Close: 93 },
        { time: '2020-01-01T20:00:00', Open: 93, High: 99, Low: 95, Close: 97 },
    ]

    //arrSig, 進場訊號指標序列, param>0.5代表觸發進場
    let arrSig = [
        { time: '2020-01-01T00:00:00', param: 1 },
        { time: '2020-01-01T04:00:00', param: 0 },
        { time: '2020-01-01T08:00:00', param: 1 },
        { time: '2020-01-01T12:00:00', param: 0 },
        { time: '2020-01-01T16:00:00', param: 0 },
        { time: '2020-01-01T20:00:00', param: 0 },
    ]

    //funGetSeries, 序列查詢函數, 依key回傳時間序列
    let funGetSeries = async (key) => {
        if (key === 'btc') {
            return arrOhlc
        }
        if (key === 'sig') {
            return arrSig
        }
        throw new Error(`invalid key[${key}]`)
    }

    //strategy, 做多策略: sig>0.5時以Close下單, 止盈5%, 止損3%, 手續費0.05%
    let strategy = {
        mode: 'long', //做多
        keyOhlc: 'btc', //K線序列key
        conds: [ //進場條件, 各條件以sym與th判斷, opr為'and'或'or'
            { key: 'sig', sym: '>', th: 0.5, opr: 'and' },
        ],
        settings: {
            uIni: 1000, //初始資金(USDT)
            uTrade: 100, //每次下單金額(USDT)
            rTakeProfit: 0.05, //止盈比例
            rStopLoss: 0.03, //止損比例
            rFee: 0.0005, //手續費比例
        },
    }

    //runStrategy, 執行單一策略回測
    let r = await WTradeBacktest.runStrategy(ott, strategy, funGetSeries)
    console.log('runStrategy orders:', r.orders.map((o) => `${o.timeStart} ${o.mode} ${o.priceStart}->${o.priceEnd} ${o.modeResult}`))
    // => runStrategy orders: [
    //   '2020-01-01T00:00:00 long 100->105 profit',
    //   '2020-01-01T08:00:00 long 103->99.91 loss'
    // ]
    console.log('runStrategy summary:', {
        numTrade: r.summary.numTrade,
        rWin: r.summary.rWin,
        uEquityFinal: r.summary.uEquityFinal,
        rCumuProfitOrLossFinal: r.summary.rCumuProfitOrLossFinal,
    })
    // => runStrategy summary: {
    //   numTrade: 2,
    //   rWin: '50.00%',
    //   uEquityFinal: 1001.8,
    //   rCumuProfitOrLossFinal: '0.18%'
    // }

    //runStrategies, 執行多策略回測(各單附策略sid, 以各策略uIni總和結算)
    let strategies = [
        { sid: 's1', ...strategy },
        { sid: 's2', ...strategy, mode: 'short', conds: [{ key: 'sig', sym: '<', th: 0.5, opr: 'and' }] },
    ]
    let rr = await WTradeBacktest.runStrategies(ott, strategies, funGetSeries)
    console.log('runStrategies orders:', rr.orders.map((o) => `${o.sid} ${o.timeStart} ${o.mode} ${o.modeResult || 'unsettled'}`))
    // => runStrategies orders: [
    //   's1 2020-01-01T00:00:00 long profit',
    //   's2 2020-01-01T04:00:00 short profit',
    //   's1 2020-01-01T08:00:00 long loss',
    //   's2 2020-01-01T12:00:00 short loss',
    //   's2 2020-01-01T16:00:00 short loss',
    //   's2 2020-01-01T20:00:00 short unsettled'
    // ]
    console.log('runStrategies summary:', {
        uIni: rr.summary.uIni,
        numTrade: rr.summary.numTrade,
        numTradeFin: rr.summary.numTradeFin,
        rWin: rr.summary.rWin,
        uEquityFinal: rr.summary.uEquityFinal,
        rSharpe: rr.summary.rSharpe,
    })
    // => runStrategies summary: {
    //   uIni: 2000,
    //   numTrade: 6,
    //   numTradeFin: 5,
    //   rWin: '40.00%',
    //   uEquityFinal: 2000.5000000000005,
    //   rSharpe: 0.36228441865471217
    // }

    //calcOrders, 手工訂單結算: 給定下單清單, 依K線判斷止盈止損並計算盈虧
    let ordersSubmit = [
        {
            mode: 'long',
            timeStart: '2020-01-01T00:00:00',
            priceStart: 100,
            uTrade: 100,
            priceTakeProfit: 105,
            priceStopLoss: 97,
            timeEnd: '',
            priceEnd: '',
            modeResult: '',
            uFee: 0.05,
        },
    ]
    let ordersClose = await WTradeBacktest.calcOrders(arrOhlc, ordersSubmit, { uIni: 1000 })
    console.log('calcOrders:', ordersClose.map((o) => `${o.timeStart}->${o.timeEnd} ${o.modeResult} uProfitOrLoss=${o.uProfitOrLoss}`))
    // => calcOrders: [ '2020-01-01T00:00:00->2020-01-01T04:00:00 profit uProfitOrLoss=4.9' ]

    //calcSummary, 基於全部交易單重算累積收益並統計摘要
    let summary = await WTradeBacktest.calcSummary(ott, 1000, ordersClose, '2020-01-01T00:00:00', '2020-01-01T20:00:00')
    console.log('calcSummary:', {
        numTrade: summary.numTrade,
        rWin: summary.rWin,
        uEquityFinal: summary.uEquityFinal,
    })
    // => calcSummary: { numTrade: 1, rWin: '100.00%', uEquityFinal: 1004.9 }

    //calcBaseUnitQuantity, 交易所規則下之基礎單位(最小可下單數量): 步長之整數倍、不小於最小數量、名義不低於最小名義價值×(1+buffer)之最小者
    //  price、rule各欄、buffer、units皆收數字或數字字串(交易所API之stepSize等常為字串), 通過即轉型; 無效時throw(訊息如`invalid rule.stepSize: must be a positive number`, 不含輸入值); buffer與units給了而無效亦throw, 不改用預設
    let rule = { stepSize: 0.001, minQty: 0.001, minNotional: 20 } //交易規則之例
    console.log('calcBaseUnitQuantity:', WTradeBacktest.calcBaseUnitQuantity(1999, rule))
    // => calcBaseUnitQuantity: {
    //   k: 12,
    //   q0: 0.012,
    //   n0: 23.988,
    //   units: 1,
    //   quantity: 0.012,
    //   notional: 23.988,
    //   quantityStr: '0.012'
    // }

    //settings.unit, 依基礎單位定每單名義: 各單uTrade = units×q0(進場價)×進場價(不使用settings.uTrade); 最大持倉名義是否超過uIni不檢, 由呼叫端以summary.uTradeAllMax自行比較
    let rUnit = await WTradeBacktest.runStrategy(ott, { ...strategy, settings: { ...strategy.settings, uIni: 10000, unit: { rule, buffer: 0.1, units: 1 } } }, funGetSeries)
    console.log('runStrategy(unit) orders:', rUnit.orders.map((o) => `${o.timeStart} uTrade=${o.uTrade} rProfitOrLoss=${o.rProfitOrLoss}`))
    // => runStrategy(unit) orders: [
    //   '2020-01-01T00:00:00 uTrade=22 rProfitOrLoss=0.049000000000000064',
    //   '2020-01-01T08:00:00 uTrade=22.042 rProfitOrLoss=-0.031000000000000097'
    // ]
    console.log('runStrategy(unit) summary:', {
        uTradeAllMax: rUnit.summary.uTradeAllMax,
        uEquityFinal: rUnit.summary.uEquityFinal,
    })
    // => runStrategy(unit) summary: { uTradeAllMax: 22.042, uEquityFinal: 10000.394698 }

    //settings之數值欄(uIni、uTrade、rTakeProfit、rStopLoss為正數, rFee為非負數)收數字或數字字串(去頭尾空白後轉換, 同unit之慣例), 通過即轉為Number後使用, 結果與給數字者逐位相同; 給了而無效時reject(訊息如`invalid settings.uIni: must be a positive number`, 不含輸入值), 且先於任何進場
    let rStr = await WTradeBacktest.runStrategy(ott, { ...strategy, settings: { uIni: '1000', uTrade: ' 100 ', rTakeProfit: '0.05', rStopLoss: '0.03', rFee: '0.0005' } }, funGetSeries)
    console.log('runStrategy(string settings):', rStr.summary.uIni, rStr.summary.uEquityFinal, JSON.stringify(rStr.orders) === JSON.stringify(r.orders))
    // => runStrategy(string settings): 1000 1001.8 true

    //settings.intervalSec與settings.timeBasis, 每根K線之秒數與時間口徑(K線之time為開盤時刻)
    //  intervalSec須為60之倍數之正整數且不大於31536000(數字或整數字串), 無效時throw(訊息如`invalid settings.intervalSec: must be a positive integer multiple of 60 up to 31536000`, 不含輸入值); 只給intervalSec不改變任何績效數字
    //  timeBasis為'span'(須同時給intervalSec)才依實際時點計: dayHold為進場棒收盤至出場棒收盤之經過日數(無條件進位, 至少1日), btDays計至末根收盤(末根開盤+intervalSec)
    let arrOhlcDay = arrOhlc.map((v, i) => ({ ...v, time: `2020-01-0${i + 1}T00:00:00` })) //同上之價格改為6根日線
    let arrSigDay = arrSig.map((v, i) => ({ ...v, time: arrOhlcDay[i].time }))
    let funGetSeriesDay = async (key) => (key === 'btc' ? arrOhlcDay : arrSigDay)
    let rOpen = await WTradeBacktest.runStrategy(ott, { ...strategy, settings: { ...strategy.settings, intervalSec: 86400 } }, funGetSeriesDay)
    console.log('runStrategy(intervalSec):', rOpen.orders.map((o) => `${o.timeStart}->${o.timeEnd} dayHold=${o.dayHold}`), 'btDays:', rOpen.summary.btDays)
    // => runStrategy(intervalSec): [
    //   '2020-01-01T00:00:00->2020-01-02T00:00:00 dayHold=2',
    //   '2020-01-03T00:00:00->2020-01-04T00:00:00 dayHold=2'
    // ] btDays: 5
    let rSpan = await WTradeBacktest.runStrategy(ott, { ...strategy, settings: { ...strategy.settings, intervalSec: 86400, timeBasis: 'span' } }, funGetSeriesDay)
    console.log('runStrategy(span):', rSpan.orders.map((o) => `${o.timeStart}->${o.timeEnd} dayHold=${o.dayHold}`), 'btDays:', rSpan.summary.btDays)
    // => runStrategy(span): [
    //   '2020-01-01T00:00:00->2020-01-02T00:00:00 dayHold=1',
    //   '2020-01-03T00:00:00->2020-01-04T00:00:00 dayHold=1'
    // ] btDays: 6

    //genReportCore, 產出html報告(內含權益曲線, 訂單表格, 時間軸與摘要)
    WTradeBacktest.genReportCore({ name: '示範策略', orders: rr.orders, summary: rr.summary }, './test/tmp-g/report.html')
    console.log('genReportCore: ./test/tmp-g/report.html')
    // => genReportCore: ./test/tmp-g/report.html

}
test()
    .catch((err) => {
        console.log('catch', err)
    })
```

#### 每根時長與時間口徑(intervalSec、timeBasis):
K線之`time`為開盤時刻. `settings.intervalSec`(runStrategy、runStrategies之各策略與快速評估)或`opt.intervalSec`(calcOrdersRatio、calcOrdersSummary、calcOrdersSummarySimple、calcSummary、closeAndSummaryOrders、genReport)為每根K線之秒數: 60之倍數之正整數且不大於31536000(365日), 數字或整數字串(同unit之慣例), 如1hr為3600、4hr為14400、1day為86400; 只給它不改變任何績效數字(任何週期皆然), 只使closeAndSummaryOrders之區間檢查改依每根時長. `timeBasis: 'span'`(須同時給intervalSec)才依實際時點計算: 持倉天數dayHold為進場棒收盤至出場棒收盤之經過時長(日, 無條件進位, 至少1日; 日線無缺根時持k根即k日, 有缺根時為經過之日數), 回測天數btDays計至末根收盤(timeOhlcEnd加intervalSec, 故timeOhlcEnd須為末根K線之開盤時刻; 不足1日之窗為0), rProfitOrLossDay、rSharpe(年化因子仍為sqrt(252))、btYears、年化與等效年化隨之改變(年化與等效年化之相對變化約為-intervalSec÷86400÷btDays, 窗越短越大, 例如7根日線之窗約-14%); 未給或`'open'`時同現行(以開盤時刻標籤計: dayHold為日期差+1, btDays為首末根開盤時刻之日差). 不檢查intervalSec與K線之實際間距(不符時'span'之btDays與closeAndSummaryOrders之區間檢查失真). runStrategies各策略之intervalSec與timeBasis須相同. 給了而無效即throw(訊息如`invalid settings.intervalSec: must be a positive integer multiple of 60 up to 31536000`、`invalid settings.timeBasis: must be one of 'open', 'span'`, 不含輸入值), 且先於任何進場與寫檔(runStrategiesAndBacktest先讀取數據再檢測, 但不寫檔). 摘要不回寫此二選項.
範例見上例之「settings.intervalSec與settings.timeBasis」段(日線6根, 只給intervalSec時次根出場之dayHold為2、btDays為5; timeBasis為'span'時dayHold為1、btDays為6).

#### settings之數值欄(數字字串):
`settings.uIni`、`uTrade`、`rTakeProfit`、`rStopLoss`(正數)與`rFee`(非負數)收數字或數字字串(去頭尾空白後轉換, 同unit之慣例; 設定檔、網頁與交易所API常以字串提供), 通過即轉為Number後使用, 給數字字串與給數字之訂單與摘要逐位相同(先前以原字串運算, 摘要靜默失真). 適用runStrategy、runStrategies之各策略、快速評估(settings之uIni、uTrade、rFee; 另含input.tp、input.sl與opt.tpsls之{tp,sl}, 為正數)與runStrategiesAndBacktest(經runStrategies), 各入口判準相同. 給了(非undefined與null)而無效即throw或reject, 不改用預設(訊息如`invalid settings.uIni: must be a positive number`、`invalid strategies[1].settings.rFee: must be a non-negative number`、`invalid tp: must be a positive number`, 不含輸入值), 且先於任何進場(runStrategiesAndBacktest先讀取數據再檢測, 但不寫檔); settings給unit時不使用uTrade, 不檢. 未給(undefined或null)者: 快速評估取預設(uIni 1000、uTrade 1、rFee 0.0005). runStrategy與runStrategies於settings整個未給(或非物件、空物件)時取預設(uIni 1000、uTrade 1、rTakeProfit 0.05、rStopLoss 0.03、rFee 0.0005); settings有給而缺欄時, 計算摘要(`opt.withSummary`為true)所用之欄不可未給: uTrade(給unit者除外)、rTakeProfit、rStopLoss、rFee未給即reject, 訊息同無效者, 且先於讀取數據; uIni未給時runStrategies以1000計, runStrategy則reject. `opt.withCalcOrderProfitOrLoss`為false時摘要只用uIni與uTrade, 其餘可未給; `opt.withSummary`為false時皆可未給. 另`src/buildBaseUnitNotional.mjs`(內部用, 他套件可經深層路徑取用)回傳之`unit`為轉型後之選項物件.

#### 函數參數之檢測(數字、方向、條件、布林選項與寫入目標):
- 數字參數: calcSummary、calcOrdersSummary、calcOrdersSummarySimple、closeAndSummaryOrders之`uIni`, genReport、calcOrders之`opt.uIni`, loadKLinesTpSl回傳之ordersFromBars之`tpsl`與`opt.uIni`、`opt.uTrade`、`opt.rFee`, genKLinesTpSl之`opt.tp`、`opt.sl`與buildKLinesTpSl之`opt.tps`各元素, 判準同settings之數值欄: 收數字或數字字串並轉為Number, `rFee`為非負數, 其餘為正數, `Infinity`、`NaN`、布林等無效. 選填者未給(undefined或null)取預設, 給了而無效即throw或reject.
- 交易方向: `mode`(策略、buildStrategyFastSession、genKLinesTpSl、ordersFromBars)與buildKLinesTpSl之`opt.modes`各元素只收`'long'`、`'short'`(區分大小寫), 其餘throw或reject(訊息如`invalid opt.mode: must be one of 'long', 'short'`).
- 觸發條件`conds`: `sym`未給為`'>'`, 給了只收`'>'`、`'<'`; `th`未給(undefined或null)為0, 給了須為有效數字(數字字串轉為Number); 無效即throw或reject(訊息如`invalid strategy.conds[0].sym: must be one of '>', '<'`、`invalid strategy.conds[0].th: must be a finite number`), 且先於讀取數據與任何進場. runStrategies先檢測全部策略再執行.
- 布林選項(`withCalcOrderProfitOrLoss`、`withSummary`、`writeOrders`、`writeSummary`、`writeReport`、`withWriteSummary`、`skipSort`、evaluate之`withOrders`)只認布林, 給了而非布林者用預設. runStrategiesAndBacktest、closeAndSummaryOrders、runStrategy、runStrategies、calcOrdersSummarySimple與evaluate之`opt`為類別實例等非一般物件時, 布林選項視為未給而用預設(write選項預設為true, 即會寫出檔案).
- 寫入目標: runStrategiesAndBacktest、closeAndSummaryOrders之`fdTest`, genReport之`opt.fpOut`, genReportCore之`fpOut`與buildKLinesTpSl之`fpJson`, 無效(非字串、空字串、純空白等)時於讀取數據與寫檔之前throw或reject, 不改用預設位置. 檔案先寫入同資料夾之暫存檔再改名; 寫出失敗時throw或reject, 訊息如`invalid fdTest: must allow writing files`(不含路徑), 系統錯誤碼設於錯誤之`code`. 於Windows上, 目標檔正被其他程式開啟時亦視為失敗, 此時已算出之結果不會回傳, 關閉該程式後須重新執行.
- 輸出內容之序列化: 訂單(如`ordersSubmit`之自訂欄位)、策略之`sid`或摘要含無法序列化為JSON之值(BigInt、循環參考、`toJSON`拋錯等)時throw或reject, 訊息指名其來源(closeAndSummaryOrders為`invalid ordersSubmit: must be serializable to JSON`, runStrategiesAndBacktest為`invalid strategies: …`, genReportCore為`invalid r.orders: …`或`invalid r.summary: …`). 各檔先全部序列化成功才開始寫檔, 故此時一個檔都不寫出; 不寫檔時(三個write選項皆為false)不檢.
- 執行失敗之策略: runStrategies與runStrategiesAndBacktest略過執行失敗之個別策略(如取不到序列, 或未給mode、keyOhlc、conds), 其本金與訂單不計入, 並列於回傳之`skipped`, 各元素為`{ sid, index, message }`(index為於strategies之索引; 沒有略過者為空陣列). `message`為固定訊息(如`invalid strategies[1].keyOhlc`、`can not run strategy (Error ENOENT)`), 不含原始錯誤之文字; 要原始錯誤時以runStrategy單獨執行該策略. 全部策略皆失敗時reject, 訊息為`can not run any strategy`, 各策略之失敗原因設於錯誤之`skipped`(形狀相同). `skipped`不寫入orders.json、summary.json與報告.

#### 時區時間函數ott(src/ott.mjs)與時間差:
`src/ott.mjs`之`ott(input)`回傳台北時區(Asia/Taipei)之dayjs時間物件, 輸入之解讀與主機時區無關: 未給(undefined、null)為現在; 帶時差之秒或毫秒時間字串(`'Z'`或`'±HH:mm'`)依其所示之時刻(如`'2020-01-01T20:00:00Z'`為台北`2020-01-02T04:00:00+08:00`); 不帶時差之日、秒或毫秒時間字串為台北之牆鐘時刻(空窗如1937-10-01與日光節約開始之午夜往後推移1小時; 重疊如1895-12-31之地方平時轉+08:00、1945-09-21自+09:00回+08:00、日光節約結束取較早之時刻); 數字為epoch毫秒, Date物件與dayjs物件取其時刻; 其餘(不存在之日期如`'2020-02-30T00:00:00'`、`'2020-01-01 00:00:00'`等其他寫法、無效之偏移、NaN等)回傳無效之dayjs物件(`isValid()`為false). 回傳物件之`format()`(欄位與偏移)、`valueOf()`、`toDate()`、`utc()`與兩個ott物件之間之`diff()`(毫秒至時為時刻差, 日、週為牆鐘差, 月、季、年依dayjs以月份錨點推算: 以兩者中日欄不小於另一者之物件加整月數取錨點, 沿用該物件之偏移)不受主機時區影響(下列限制除外), 年份0000~0099不對映為1900~1999. 限制(dayjs以本機Date承載牆鐘): 其後之`add`、`startOf`、`clone`等產生之新物件沿用原物件之偏移(不依台北之歷史偏移重算, 1979年以前跨切換者不符); 跨主機時區之日光節約切換之時、分、秒加減與落在主機時區之空窗者欄位與valueOf偏移; 台北牆鐘落在主機時區之空窗、或主機時區於該時之偏移含秒(地方平時, 如巴黎1911年前)者, 其新物件之欄位為主機推移後之牆鐘(往後)而`valueOf()`不隨之推移(可差至一個空窗, 如Apia主機之`2011-12-30T12:00:00`加1日之欄位為2012-01-01而`valueOf()`為2011-12-31); 月、季、年之`diff()`其月份錨點落在主機時區之空窗、或主機時區於該時之偏移含秒者偏移(如巴黎主機之`1911-02-15T12:00:00`對`1911-03-15T12:00:00`之月差為0, 他主機為-1); `diff()`之對象與本物件之utc模式不同(Date、字串、`utc()`之物件)時依dayjs改以主機時區計; 年份0000~0099之`startOf`、`endOf`依dayjs對映為1900~1999, `set('month')`與月之加減之月底依1900~1999年判定(`0000-02-29`經`set('month', 1)`得`0000-02-28`), 其餘之加減與`set`不對映; `offsetName()`為主機時區之名稱. `nowTpeStr()`、`nowTpeStrp()`為當下台北時間字串.
回測天數btDays、`'span'`之持倉天數與closeAndSummaryOrders之區間檢查以兩時間標籤之差計(wsemi getTimeDiff; 不帶時差之標籤為牆鐘差, 每日固定86400秒, 不受時區之日光節約影響), 不經ott; `'open'`之持倉天數以ott所給之日字串之曆日差+1計(wsemi getDayDiff). closeAndSummaryOrders之timeOhlcStart、timeOhlcEnd須為不帶時差之秒時間字串(同讀取數據所收之寫法).

#### 指定時區之時間函數buildOtt(src/ott.mjs):
`src/ott.mjs`另匯出`buildOtt(timeZone)`, 以IANA時區名稱(如`'America/New_York'`、`'Europe/London'`、`'UTC'`; 以wsemi datems2strTZ檢測, 即執行環境之Intl所接受者, Intl另收之大小寫不同之名稱與`'+08:00'`等固定偏移亦可用)建立同上規則之時間函數, 目標時區為timeZone(`ott`即`buildOtt('Asia/Taipei')`); timeZone無效(空字串、前後帶空白、不存在之名稱、非字串)即throw(`invalid timeZone: must be an IANA time zone string`, 不含輸入值). 不帶時差之字串為目標時區之牆鐘(空窗往後推移, 如紐約`'2026-03-08T02:30:00'`得`03:30:00-04:00`; 重疊取較早, 如紐約`'2026-11-01T01:30:00'`得`-04:00`), 偏移含秒之地方平時取最接近之整分而欄位依之換算(如紐約`'0099-06-15T12:00:00'`得`12:00:02-04:56`, 倫敦得`12:00:15-00:01`). 偏移為0之時刻(`'UTC'`、倫敦冬令)回傳dayjs之UTC模式之物件(`isUTC()`為true, `format('Z')`為`'+00:00'`、`format()`以`Z`結尾, 同dayjs timezone外掛), 其與偏移非0之物件(倫敦夏令)之間之日、週、月、季、年之`diff()`依dayjs改以主機時區計(如倫敦2026-07-15對2026-01-15之日差在UTC主機為180、紐約主機為181). 限制同上, 另: 其後之運算沿用原物件之偏移, 跨目標時區之日光節約切換者不依實際偏移重算(如紐約1月之物件加6個月仍為-05:00, 須正確之偏移時以其`valueOf()`再經該函數); 月、季、年之`diff()`之錨點沿用所選物件之偏移, 兩者偏移不同而牆鐘相近者可差1(如紐約2026-01-15T12:00:00對2026-07-15T12:00:00之月差為-5); 主機時區與目標時區相同時跨切換之時、分、秒加減亦偏移(如二者皆為紐約時2026-03-07T12:00:00加24小時偏1小時); UTC模式之物件之`startOf`、`endOf`之日以下之單位不對映1900~1999.
```alias
import { buildOtt } from 'w-trade-backtest/src/ott.mjs'
let ottNy = buildOtt('America/New_York')
console.log(ottNy('2026-01-15T12:00:00').format('YYYY-MM-DDTHH:mm:ssZ'))
// => '2026-01-15T12:00:00-05:00'
console.log(ottNy('2026-07-15T12:00:00').valueOf())
// => 1784131200000
```

## Breaking changes
- 晚於1.1.88: 交易方向只收`'long'`、`'short'`. genKLinesTpSl之`opt.mode`(含空字串)、buildKLinesTpSl之`opt.modes`各元素與ordersFromBars之`mode`(含未給)為其他值時改為throw或reject(先前如`'Long'`者一律當作做空計算, 空字串當作`'long'`). runStrategy、runStrategies與buildStrategyFastSession之訊息改為固定文字; runStrategies之策略給了無效之mode時改為reject(先前該策略被靜默略過).
- 晚於1.1.88: 觸發條件之`sym`只收`'>'`、`'<'`(未給為`'>'`), `th`須為有效數字(未給或null為0), 其餘改為throw或reject(先前`'>='`、`'gt'`、null等一律比小於; 門檻`'abc'`、`NaN`永不觸發, 布林與空字串被當作1或0). `th`之數字字串結果不變. 條件之`key`於快速評估只認serieses之自有鍵, 訊息改為`invalid conds[索引].key: must be a key of opt.serieses`.
- 晚於1.1.88: runStrategies之策略未給`settings.uIni`(或未給settings)時以1000計入合併本金與訂單(先前該策略被靜默略過), 同runStrategy於settings整個未給時之預設.
- 晚於1.1.88: settings有給而缺`uTrade`(給unit者除外)、`rTakeProfit`、`rStopLoss`或`rFee`時, runStrategy與runStrategies(含runStrategiesAndBacktest)於計算摘要前reject, 訊息如`invalid settings.rFee: must be a non-negative number`、`invalid strategies[1].settings.uTrade: must be a positive number`(先前以undefined運算, 摘要數值為NaN或漏算而不報錯). runStrategy缺`uIni`時之訊息由`invalid uIni: …`改為`invalid settings.uIni: …`, 並先於讀取數據. 不計算摘要(`withSummary: false`)者不變, 不結算訂單(`withCalcOrderProfitOrLoss: false`)時只須給uIni與uTrade.
- 晚於1.1.88: runStrategies與runStrategiesAndBacktest之回傳增一欄`skipped`, 列出執行失敗而略過之策略(先前無從得知); 對整個回傳物件做相等比較者須配合調整. 全部策略皆失敗時之訊息由`invalid timeOhlcStart`改為`can not run any strategy`, 錯誤另含`skipped`.
- 晚於1.1.88: runStrategies之各策略`settings`為陣列、帶Symbol.toStringTag之物件、欄位皆在原型上之物件等時, 本金亦以1000計(先前本金讀其`uIni`而訂單用預設, 兩者不一致); 與runStrategy同一判準.
- 晚於1.1.88: 函數之數字參數(見上節〈函數參數之檢測〉)收數字字串並轉為Number(先前以原字串運算, 如uIni為`'1000'`時權益為字串相接), `Infinity`與其他無效值改為throw或reject; 其中genReport之`opt.uIni`無效時不再由訂單推回, calcOrders與ordersFromBars之選項不再以無效值運算. calcOrders之`opt.uIni`與ordersFromBars之`opt.uIni`、`uTrade`、`rFee`為null時改取預設.
- 晚於1.1.88: ordersFromBars之`opt.maxExitTime`給了須為秒時間字串(`YYYY-MM-DDTHH:mm:ss`), 數字、Date、日字串與空字串改為throw(先前數字與Date使截斷不生效). 進場時間不在快取內者一律略過(先前`'constructor'`等名稱產生價格為NaN之訂單).
- 晚於1.1.88: loadKLinesTpSl對無法解析或非buildKLinesTpSl所寫之檔案, 改以`invalid fpJson: must be a cache file written by buildKLinesTpSl`throw(先前部分內容可載入而meta為undefined).
- 晚於1.1.88: `fdTest`、`fpOut`、`fpJson`無效時於入口拒收; genReport之`opt.fpOut`給了而無效時改為reject(先前改寫入同資料夾之report.html); runStrategiesAndBacktest與closeAndSummaryOrders之`fdTest`於三個write選項皆為false時亦檢測.
- 晚於1.1.88: 寫檔失敗改為throw或reject(先前orders.json、summary.json與報告寫不出時仍回報成功). 檔案改以暫存檔改名之方式寫出, 目標為連結或資料夾時視為失敗; 於Windows上目標檔正被其他程式開啟時亦視為失敗, 且已算出之結果不會回傳.
- 晚於1.1.88: 輸出內容無法序列化為JSON(BigInt、循環參考、`toJSON`拋錯等)時, 改以`invalid ordersSubmit: must be serializable to JSON`等固定訊息throw或reject, 且一個檔都不寫出(先前為JSON.stringify之原生訊息, 且先寫出之檔案已存在; closeAndSummaryOrders之`writeReport`為false時, 先前仍回報成功而漏寫orders.json).
- 晚於1.1.88: 布林選項給了而非布林者改用預設(先前以真假值判斷, 如`writeOrders: 0`視為false、`skipSort: 1`視為true).
- 晚於1.1.88: 報告之`name`以純文字顯示(先前其中之HTML會被解讀); `name`、訂單與摘要內之`$&`、`{orders}`與`</script>`等文字原樣呈現(先前會被改寫或使報告損壞). 報告頁之訂單表與績效卡片內, 訂單與摘要各欄之文字(如`sid`)亦以純文字顯示(先前其中之HTML會被解讀); 數值之顯示不變.
- 晚於1.1.88: runStrategiesAndBacktest與closeAndSummaryOrders不再以console.log印出摘要.
- 晚於1.1.88: calcBaseUnitQuantity之rule、opt與settings.unit亦收來自其他執行環境(vm、iframe)之一般物件與帶Symbol.toStringTag之一般物件(先前拒收). genKLinesTpSl、calcOrders、genReport與ordersFromBars之`opt`為類別實例等非一般物件時改以`invalid opt: must be a readable object`throw或reject, buildKLinesTpSl則視為未給各欄而以`invalid opt.keyOhlc`reject(先前皆依其欄位執行). runStrategiesAndBacktest、closeAndSummaryOrders、runStrategy、runStrategies、calcOrdersSummarySimple與buildStrategyFastSession之evaluate, 其`opt`為類別實例等非一般物件時布林選項視為未給而用預設(先前依其欄位執行; 例如以類別實例給`writeOrders: false`等而不寫檔者, 改後會寫出檔案).
- 晚於1.1.88: 下列訊息改為不含輸入值之固定文字: 資料夾不存在(`invalid fdOhlc: must be an existing folder`、fdParam同)、檔案不存在(`invalid fpOrders: must be an existing file`、fpJson同)、orders.json內容無效(`invalid fpOrders: must be a JSON file with a non-empty array of orders`)、`invalid strategies: must be a non-empty array`、`invalid keyOhlc: must be a non-empty string`、`invalid ordersSubmit: must be an array`、`invalid uIni: must be a positive number`, 以及calcSummary、calcOrdersSummary之`invalid timeOhlcStart: must be a non-empty string`(timeOhlcEnd同).
- `ott(input)`(src/ott.mjs): 帶時差之字串改依其所示之時刻(先前`'…T20:00:00+08:00'`得台北12:00、`'Z'`與`'+00:00'`視為台北牆鐘); 不存在之日期與wsemi時間判斷函數不收之寫法改回傳無效之dayjs物件(先前進位或寬鬆解析, 如`'2020-02-30T00:00:00'`得03-01); 年份0000~0099不再對映為1900~1999; 台北牆鐘之年份超出0000~9999者回傳無效物件; 重疊時段(1895-12-31T23:54~23:59、1945-09-21T00:00~00:59、1946~1979日光節約結束)取較早之時刻(先前取較晚); 主機時區有日光節約或整日跳過之日時, `format()`、`valueOf()`與兩個ott物件之間之`diff()`改為正確且不隨主機時區(先前偏移, 如倫敦主機之valueOf偏1小時、紐約主機之小數日差隨季節差1小時); 回傳物件不再帶dayjs timezone外掛之時區標記, `offsetName()`改為主機時區之名稱(先前為台北), `startOf`、`endOf`改走dayjs核心而沿用原物件之偏移(先前經timezone外掛依台北重算偏移而隨主機時區; 1979年以前跨台北切換者偏移不同); dayjs物件之`valueOf`拋錯或非數字者改回無效物件(先前拋錯).
- 回測天數btDays(calcOrdersSummary、calcOrdersSummarySimple、calcSummary等)、`timeBasis: 'span'`之持倉天數dayHold與closeAndSummaryOrders之區間檢查改以兩時間標籤之牆鐘差計: 台北午夜不存在之20日(1937-10-01與1946~1961、1974、1975、1979之日光節約起始日)起訖者之btDays、dayHold與區間檢查改為正確(先前差1日或少1小時而拒絕合法區間); 兩標籤一帶時差一不帶、或任一無效時btDays與dayHold為NaN.
- closeAndSummaryOrders: timeOhlcStart或timeOhlcEnd非不帶時差之秒時間字串(wsemi istime, 含不存在之日期、空字串、非字串、日時間、毫秒時間、帶時差者)改於讀取數據之前以`invalid timeOhlcStart: must be a time string 'YYYY-MM-DDTHH:mm:ss'`(或timeOhlcEnd)reject(先前空字串與非字串為含輸入值之`invalid timeOhlcStart[…]`, 不存在之日期進位後通過區間檢查, 其餘於讀取數據時才由w-data-tdprovide拒絕或以區間檢查之訊息拒絕).
- calcOrdersSummary、calcOrdersSummarySimple、buildStrategyFastSession移除ott參數(1.1.70以前保留參數位置而不使用), btDays不經ott; 遷移: 刪去呼叫之第一個實參(ott)即可, 其餘實參與回傳不變. 舊呼叫之第一參數為函數(即ott)者以固定訊息throw, 不靜默錯位計算:

| 函數 | 舊簽章(1.1.70以前) | 新簽章 | 舊呼叫之throw訊息 |
|---|---|---|---|
| calcOrdersSummary | `calcOrdersSummary(ott, uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt)` | `calcOrdersSummary(uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt)` | `invalid uIni: must be a positive number` |
| calcOrdersSummarySimple | `calcOrdersSummarySimple(ott, uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt)` | `calcOrdersSummarySimple(uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt)` | `invalid uIni: must be a positive number` |
| buildStrategyFastSession | `buildStrategyFastSession(ott, opt)` | `buildStrategyFastSession(opt)` | `invalid opt: must be an object` |
| calcBtDays(src/barTime.mjs) | `calcBtDays(ott, timeOhlcStart, timeOhlcEnd, bt)` | `calcBtDays(timeOhlcStart, timeOhlcEnd, bt)` | `invalid timeOhlcStart: must be a time string` |
| calcDayHoldSpan(src/barTime.mjs) | `calcDayHoldSpan(ott, timeStart, timeEnd)` | `calcDayHoldSpan(timeStart, timeEnd)` | `invalid timeStart: must be a time string` |

  另: calcOrdersSummary、calcOrdersSummarySimple之uIni非正數亦以上列訊息throw(calcOrdersSummarySimple新增此檢查; calcOrdersSummary之訊息由含輸入值之`uIni[…] is not a positive number`改為上列); buildStrategyFastSession之opt非一般物件(含null、陣列、函數)以上列訊息throw(先前依其欄位以`invalid opt.mode[…]`等throw). runStrategy、runStrategies、calcOrdersRatio、calcSummary、genReport等仍收ott; calcDayHoldOpen仍收ott.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-trade-backtest/global.html).
