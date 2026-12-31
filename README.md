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
- 數字參數: calcSummary、calcOrdersSummary、calcOrdersSummarySimple、closeAndSummaryOrders之`uIni`, genReport、calcOrders之`opt.uIni`, loadKLinesTpSl回傳之ordersFromBars之`tpsl`與`opt.uIni`、`opt.uTrade`、`opt.rFee`, genKLinesTpSl之`opt.tp`、`opt.sl`與buildKLinesTpSl之`opt.tps`各元素(未給或空陣列用預設), 判準同settings之數值欄: 收數字或數字字串並轉為Number, `rFee`為非負數, 其餘為正數, `Infinity`、`NaN`、布林等無效. 選填者未給(undefined或null)取預設, 給了而無效即throw或reject. genKLinesTpSl之`opt.tp`、`opt.sl`其一可為null, 表示不設該側(只以另一側判定); 兩者皆為null或未給(undefined)者throw.
- 交易方向: `mode`(策略、buildStrategyFastSession、genKLinesTpSl、ordersFromBars)與buildKLinesTpSl之`opt.modes`各元素只收`'long'`、`'short'`(區分大小寫), 其餘throw或reject(訊息如`invalid opt.mode: must be one of 'long', 'short'`). calcOrders之`orders`與closeAndSummaryOrders之`ordersSubmit`, 其各單之`mode`亦同(訊息如`invalid orders[0].mode: must be one of 'long', 'short'`), 且先於改寫任何訂單.
- 訂單之進場價: 上述各單之`priceStart`有值時須為正數, 為0或負值即reject(訊息如`invalid orders[0].priceStart: must be a positive number`), 且先於改寫任何訂單; 缺值者不結算, 見下節〈資料之缺值〉. runStrategy以觸發棒之`Close`為進場價, 故計算損益時觸發棒之`Close`為0或負值者同樣reject; 快速評估之evaluate以同一訊息throw. 給`unit`時訊息相同, 且ordersFromBars亦以之throw(未給`unit`者維持為未結).
- K線之次序: K線陣列之`time`須嚴格遞增(不可重複或倒序), 否則throw或reject. 適用calcOrders、genKLinesTpSl之`arrOhlc`與buildKLinesTpSl所讀取之K線(訊息為`invalid arrOhlc: must be in strictly increasing order of time`)、buildStrategyFastSession之`opt.arrOhlc`與runStrategy所取得之K線(訊息為`invalid series of strategy.keyOhlc: must be in strictly increasing order of time`). 帶時差之時間依其所示之時刻比較. 各根之`time`須全部帶時差或全部不帶(混用時無從得知先後), 否則以`invalid arrOhlc: times must be all with or all without a time offset`(名稱同上列各入口)throw或reject, 先於次序之判定. 兩者皆只以有效時間判定: `time`非有效時間字串之元素不參與, 其前後之元素仍互相比較. runStrategy與buildStrategyFastSession另拒絕任一根之`time`非有效時間字串者, 訊息如`invalid opt.arrOhlc[2].time: must be a time string`(runStrategy之名稱同上; 其首末兩根於計算摘要時依回測起訖時間之檢測拒絕).
- 時間之寫法: K線、因子序列、訂單與ordersFromBars之進場時間, 其對應、先後與排序一律依所示之時刻判斷, 故各自之時差寫法可不同(如K線為`'2020-01-01T00:00:00Z'`, 訂單為`'2020-01-01T08:00:00+08:00'`). runStrategy、快速評估與ordersFromBars所產生訂單之`timeStart`為K線之寫法. 一方帶時差而另一方不帶時, 無從得知是否為同一時刻, 對應時視為不同時間, 比較先後時依字串; 故同一組資料須皆帶時差或皆不帶(K線陣列自身混用者拒收, 見上項). ordersFromBars之`opt.maxExitTime`只收不帶時差之秒時間字串(`YYYY-MM-DDTHH:mm:ss`), 供時間不帶時差之快取使用.
- 觸發條件`conds`: `key`須為非空字串(訊息如`invalid strategy.conds[0].key: must be a non-empty string`, 快速評估為`invalid conds[0].key: must be a non-empty string`; 快速評估另須為`opt.serieses`之自有鍵, 否則為`invalid conds[0].key: must be a key of opt.serieses`); `sym`未給為`'>'`, 給了只收`'>'`、`'<'`; `th`未給(undefined或null)為0, 給了須為有效數字(數字字串轉為Number); `opr`未給(undefined或null)為`'and'`, 給了只收`'and'`、`'or'`(區分大小寫); 無效即throw或reject(訊息如`invalid strategy.conds[0].sym: must be one of '>', '<'`、`invalid strategy.conds[0].th: must be a finite number`、`invalid strategy.conds[0].opr: must be one of 'and', 'or'`), 且先於讀取數據與任何進場. runStrategies先檢測全部策略再執行.
- 回測起訖時間: calcSummary、calcOrdersSummary之`timeOhlcStart`、`timeOhlcEnd`與genReport之`opt.timeOhlcStart`、`opt.timeOhlcEnd`(未給、null或空字串者由訂單推得)須為有效時間字串(日期須存在; 不帶時差之日、秒、毫秒時間, 或帶時差之秒、毫秒時間), 否則throw或reject(訊息如`invalid timeOhlcStart: must be a time string`), 兩者一帶一不帶時差時亦然. genReport之兩者皆明給時, 上述檢測先於讀取orders.json; 由訂單推得者取時刻最早與最晚者. runStrategies與runStrategiesAndBacktest計算摘要時逐一檢測各策略之K線起訖時間, 任一無效即reject; 合併摘要之起訖為各策略K線之起始最早者與結束最晚者, 各策略之K線須皆帶或皆不帶時差. closeAndSummaryOrders之起訖與buildKLinesTpSl之`opt.ts`、`opt.te`只收不帶時差之秒時間字串; `opt.ts`晚於`opt.te`時以`invalid opt.te: must be >= opt.ts`reject且不寫檔.
- 讀取之數據檔: runStrategiesAndBacktest只讀取各策略之`keyOhlc`與各條件之`key`所對應之檔, closeAndSummaryOrders只讀取`keyOhlc`者, 資料夾內其他檔之起訖與內容不影響. `timeStart`、`timeEnd`須落在K線與各策略所用數據檔之共同範圍: 起始早於K線之起始時以`invalid timeStart: must be >= timeStartData`reject(錯誤之`timeStartData`為該起始), 結束晚於任一所用檔之結束時以`invalid timeEnd: must be <= timeEndData`reject(錯誤之`timeEndData`為該結束). 查無所用之檔者, 只略過用到它之策略(列於`skipped`). 供讀取之`fdOhlc`、`fdParam`、genReport之`fpOrders`與loadKLinesTpSl之`fpJson`可為連結.
- 止盈止損快取: loadKLinesTpSl之`fpJson`可為快取檔之路徑、該檔內容之Uint8Array(含Buffer), 或已解析之物件(如buildKLinesTpSl之回傳值; 不改寫亦不保留其參照), 三者之檢測與結果相同. 其回傳之ordersFromBars, 其`mode`與`tpsl`須為快取建有之組合(列於快取建立時之`opt.modes`與`opt.tps`, 或任一根K線有其結果), 否則throw(訊息為`invalid mode or tpsl: must be a combination built by buildKLinesTpSl with opt.modes and opt.tps`), 不當成未平倉. 以固定之候選清單掃描止盈止損比例者, 候選須限於回傳之`meta.tps`(方向限於`meta.modes`). 所取用之各進場時間, 其結果之`win`須為1、0或-1, 其餘(缺漏或被改寫)以`invalid fpJson: must be a cache file written by buildKLinesTpSl`throw, 不當成止損; 未取用者不檢. 進場價(該根之`close`)為0或負值者, 不論快取所存之結果, 訂單維持為未結(給`opt.unit`者無從計算名義, 改為throw).
- 布林選項(`withCalcOrderProfitOrLoss`、`withSummary`、`writeOrders`、`writeSummary`、`writeReport`、`withWriteSummary`、`skipSort`、evaluate之`withOrders`)只認布林, 給了而非布林者用預設. runStrategiesAndBacktest、closeAndSummaryOrders、runStrategy、runStrategies、calcOrdersSummarySimple與evaluate之`opt`為類別實例等非一般物件時, 布林選項視為未給而用預設(write選項預設為true, 即會寫出檔案).
- 寫入目標: runStrategiesAndBacktest、closeAndSummaryOrders之`fdTest`, genReport之`opt.fpOut`, genReportCore之`fpOut`與buildKLinesTpSl之`fpJson`, 無效(非字串、空字串、純空白等)時於讀取數據與寫檔之前throw或reject, 不改用預設位置. genReport之`opt.withWriteSummary`為true時, 摘要寫入`opt.fpOut`同資料夾之summary.json, 故`opt.fpOut`不可為該檔, 否則以`invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true`reject. genReport之寫入目標亦不可為輸入之`fpOrders`: `opt.fpOut`(含未給時之預設位置report.html)為該檔時以`invalid opt.fpOut: must be a file other than fpOrders`reject, 上述summary.json為該檔時以`invalid opt.withWriteSummary: must be false when fpOrders is the summary.json in the folder of opt.fpOut`reject. 其餘寫入目標亦不可為該次讀入之檔, 皆於讀取與寫檔之前拒絕: runStrategiesAndBacktest、closeAndSummaryOrders視`fdOhlc`與`fdParam`第1層之全部json檔為數據檔(不只所用到之序列), 所要寫出之orders.json、summary.json、report.html任一為其中之一時, 以`invalid fdTest: must be a folder where orders.json is a file other than the data files in fdOhlc`(檔名為該輸出檔, 資料夾為fdOhlc或fdParam)reject; buildKLinesTpSl之`fpJson`為兩資料夾內`opt.keyOhlc`之數據檔(不論是否已存在)時, 以`invalid fpJson: must be a file other than the data file of opt.keyOhlc`reject; genReportCore之`fpOut`與genReport之`opt.fpOut`為本套件之報告模板時, 以`invalid fpOut: must be a file other than the template files of w-trade-backtest`(genReport為`invalid opt.fpOut: …`)throw或reject. `fdTest`宜與數據資料夾分開: 寫入數據資料夾之orders.json與summary.json, 會成為名為orders與summary之數據檔, 下次執行即因上述檢測而reject. 是否為同一檔以檔案身分判斷, 相對路徑、Windows之大小寫、硬連結與讀取端為連結等他種寫法亦視為同一檔. 檔案先寫入同資料夾之暫存檔再改名; 寫出失敗時throw或reject, 訊息如`invalid fdTest: must allow writing files`(不含路徑), 系統錯誤碼設於錯誤之`code`. 於Windows上, 目標檔正被其他程式開啟時亦視為失敗, 此時已算出之結果不會回傳, 關閉該程式後須重新執行.
- 輸出內容之序列化: 訂單(如`ordersSubmit`之自訂欄位)、策略之`sid`或摘要含無法序列化為JSON之值(BigInt、循環參考、`toJSON`拋錯等)時throw或reject, 訊息指名其來源(closeAndSummaryOrders為`invalid ordersSubmit: must be serializable to JSON`, runStrategiesAndBacktest為`invalid strategies: …`, genReportCore為`invalid r.orders: …`或`invalid r.summary: …`). 各檔先全部序列化成功才開始寫檔, 故此時一個檔都不寫出; 不寫檔時(三個write選項皆為false)不檢.
- 執行失敗之策略: runStrategies與runStrategiesAndBacktest略過執行失敗之個別策略(如取不到序列, 未給mode、keyOhlc、conds, 或其K線之次序、時差之有無、觸發棒之`Close`不合上述規定), 其本金與訂單不計入, 並列於回傳之`skipped`, 各元素為`{ sid, index, message }`(index為於strategies之索引; 沒有略過者為空陣列). `message`為固定訊息(如`invalid strategies[1].keyOhlc: must be a non-empty string`、`can not run strategy (Error ENOENT)`), 不含原始錯誤之文字; 要原始錯誤時以runStrategy單獨執行該策略. 全部策略皆失敗時reject, 訊息為`can not run any strategy`, 各策略之失敗原因設於錯誤之`skipped`(形狀相同). `skipped`不寫入orders.json、summary.json與報告.

#### 資料之缺值:
因子序列之`param`與K線之`Close`、`High`、`Low`為`null`、`undefined`、空字串或其他不能轉為有限數者(NaN、Infinity、布林、物件, 以及`'0x10'`等非十進位寫法之字串)為缺值, 不當作0; 數字與數字字串不是缺值. runStrategy(與經其之runStrategies、runStrategiesAndBacktest)、快速評估與止盈止損快取之處置一致. calcOrders對訂單之兩價與K線之`High`、`Low`一律以數值比較; 兩者皆為數字字串時, 1.1.89以前依字元比較(如`'95'`大於`'105'`)而可能誤判止盈止損, 故此情形之結果與先前不同:

| 缺值之處 | 處置 |
|---|---|
| 條件之指標值(時間點存在而`param`為缺值) | 該條件不成立(大於與小於皆同), 其餘條件照常判斷 |
| 條件之指標序列無此時間點 | 該根K線不判斷(僅於全部條件之序列皆有之共同時間點判斷; 同一序列有重複時間者只計一次, 取最後一筆) |
| 進場棒之`Close` | 無成交價, 不進場; 快取之ordersFromBars視同查無該進場時間 |
| 持倉期間某根之`High` | 做多之止盈、做空之止損於該根視為未觸發, 另一側照常 |
| 持倉期間某根之`Low` | 做多之止損、做空之止盈於該根視為未觸發, 另一側照常 |
| 持倉期間某根之`Close`、任一根之`Open` | 不影響(判定與成交價皆不使用; 跳空不另判定, 出場價一律為止盈價或止損價) |
| calcOrders之訂單之`priceStart` | 不結算, 為未平倉(先前已結算者, 其結算欄改為空字串) |
| calcOrders之訂單之`priceStopLoss`、`priceTakeProfit` | 該側不觸發 |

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

#### 各函數之輸出版本outputVersions:
`outputVersions`為凍結之物件, 以函數名為鍵, 值為正整數. 同一輸入與選項之計算結果改變時該函數之值加1: 數值不同(`-0`與`0`視為不同)、多欄或少欄、鍵序不同, 以及由得出結果改為拒絕. 值只增不減. 只改訊息、效能或文件, 新增選項而未給者結果不變, 以及原本拒絕之輸入改為得出結果者, 值不變. 儲存計算結果時一併記下所用函數之值, 讀取時不同者重新計算; 沒有紀錄者來源不明, 亦須重新計算.
```alias
import wtb from 'w-trade-backtest'

let names = ['runStrategies', 'ott'] //所存結果用到之函數
let pickVersions = () => Object.fromEntries(names.map((k) => [k, wtb.outputVersions[k]]))

//儲存
let saved = { versions: pickVersions(), orders: [], summary: {} }

//讀取
let now = pickVersions()
let isUsable = names.every((k) => saved.versions && saved.versions[k] === now[k])
console.log(isUsable)
// => true
```
- 鍵為聚合入口之各函數, 加上須個別匯入之`parseCond`、`ott`、`barTime`、`buildBaseUnitNotional`(前三者之值涵蓋`src`內該檔之全部匯出, 如`buildOtt`). genReport與genReportCore產出供人閱讀之報告頁且內含產製時刻, 不列.
- 只須列直接呼叫之函數: 其內部用到之函數改變而使其結果改變時, 其值亦加1. 由呼叫端傳入者(`ott`)與產生其輸入者(如載入快取之loadKLinesTpSl, 其快取由buildKLinesTpSl寫出)須另列.
- 輸入之K線與因子、選項與使用端自己之函數不在其內, 須自行記錄.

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
- 晚於1.1.89: 資料之缺值(見上節〈資料之缺值〉)不再當作0. 條件之指標值為null或空字串者該條件不成立(先前當作0比較而可能進場); 快速評估對時間點存在而值為undefined、NaN等者只使該條件不成立(先前整根跳過, 與runStrategy不一致); 進場棒之`Close`為缺值者不進場(先前以0成交或產生損益為NaN之訂單); `High`、`Low`為缺值者用到該值之止盈或止損不觸發(先前`Low`為null者立即觸發做多之止損或做空之止盈). calcOrders對`priceStart`為缺值之單不結算, `priceStopLoss`、`priceTakeProfit`為缺值者該側不觸發; K線之`High`、`Low`與訂單之兩價皆為數字字串時以數值比較(先前依字元比較). 以先前版本對含缺值之K線所建之快取檔須重建.
- 晚於1.1.89: 上項之缺值亦包含布林、Infinity、物件與非十進位寫法之字串(如`'0x10'`)等不能轉為有限數者: 以之為條件之指標值者, 先前依JavaScript之型別轉換比較而可使條件成立(如`true`大於0.5), 改後恆不成立. 以布林作訊號之因子序列須改給1與0.
- 晚於1.1.89: 條件之`opr`只收`'and'`、`'or'`(未給或null為`'and'`), 其餘改為throw或reject(先前`'OR'`、`'xor'`等一律當作`'and'`).
- 晚於1.1.89: calcSummary、calcOrdersSummary之起訖時間非有效時間字串, 或一帶一不帶時差時改為throw或reject(先前只檢是否為非空字串, 摘要之btDays為NaN而年化欄位為`'NaN%'`); runStrategy、runStrategies計算摘要時, K線首末兩根之`time`無效者亦然. genReport之`opt.timeOhlcStart`、`opt.timeOhlcEnd`給了而無效時改為reject(先前非字串者改用推得值, 其餘使摘要失真).
- 晚於1.1.89: ordersFromBars對快取沒有之`mode`與`tpsl`組合改為throw(先前全部訂單皆為未平倉而無提示). 以固定之候選清單逐一呼叫者, 候選須限於回傳之`meta.modes`與`meta.tps`, 否則快取只建部分比例時即throw.
- 晚於1.1.89: buildKLinesTpSl之`opt.ts`晚於`opt.te`時改為reject(先前寫出沒有任何K線之快取, 覆寫既有檔案).
- 晚於1.1.89: genReport與buildStrategyFastSession之`opt`各鍵只認自有鍵(先前亦讀繼承之欄位); genReport之`opt.intervalSec`、`opt.timeBasis`亦同.
- 晚於1.1.89: 報告頁之renderOrdersTable之`opt.columns`以所給之陣列為準(先前與預設14欄逐索引合併, 所給者較短時其後仍顯示預設各欄); 非陣列者用預設.
- 晚於1.1.89: 下列訊息補上應有之種類: `invalid strategy.keyOhlc: must be a non-empty string`、`invalid strategy.conds: must be a non-empty array`(runStrategies之`skipped`同)、`invalid funGetSeries: must be a function`、`invalid opt.arrOhlc: must be a non-empty array`、`invalid opt.serieses: must be a non-empty object`、`invalid conds: must be a non-empty array`、`invalid opt.keyOhlc: must be a non-empty string`、`invalid opt.ts: must be a time string 'YYYY-MM-DDTHH:mm:ss'`(opt.te同)、`invalid timeOhlcStart: must be a non-empty string`(runStrategies取不到起訖時間時; timeOhlcEnd同)與calcOrdersSummary之`invalid ordersAll: must be an array of orders with a non-empty timeStart string`(先前為`invalid uTradeAll`等).
- 晚於1.1.89: 下列訊息改為不含輸入值之固定文字: 資料夾不存在(`invalid fdOhlc: must be an existing folder`、fdParam同)、檔案不存在(`invalid fpOrders: must be an existing file`、fpJson同)、orders.json內容無效(`invalid fpOrders: must be a JSON file with a non-empty array of orders`)、`invalid strategies: must be a non-empty array`、`invalid keyOhlc: must be a non-empty string`、`invalid ordersSubmit: must be an array`、`invalid uIni: must be a positive number`, 以及calcSummary、calcOrdersSummary之`invalid timeOhlcStart: must be a time string`(timeOhlcEnd同).
- 晚於1.1.89: calcOrders與closeAndSummaryOrders之各訂單, `mode`須為`'long'`或`'short'`(先前其餘之值如`'Long'`或未給者一律當作做空結算), `priceStart`有值時須為正數(先前為0或負值者損益為NaN、Infinity或方向相反), 否則以`invalid orders[索引].mode: …`、`invalid orders[索引].priceStart: …`(closeAndSummaryOrders為`ordersSubmit`)reject, 且不改寫任何訂單. runStrategy結算之觸發棒`Close`為0或負值者亦然; 經runStrategies者該策略列於`skipped`.
- 晚於1.1.89: K線之`time`須嚴格遞增, 重複或倒序者改為throw或reject(先前照算而先觸結果與出場時間不正確). 適用calcOrders、genKLinesTpSl、buildStrategyFastSession、runStrategy與經其之各入口; 經runStrategies者該策略列於`skipped`.
- 晚於1.1.89: K線陣列內帶與不帶時差之`time`混用者改為throw或reject, 訊息如`invalid arrOhlc: times must be all with or all without a time offset`(先前相鄰兩根一帶一不帶時依字串比較, 時刻重複或倒序者可能未被拒收); 經runStrategies者該策略列於`skipped`, 不再因其首末兩根一帶一不帶而使整體reject. 夾有非有效時間字串之元素時, 其前後元素之重複或倒序亦一律拒收(先前字串次序恰為遞增者未被拒收). buildKLinesTpSl之`opt.tps`或`opt.modes`為空陣列時, K線之次序亦檢.
- 晚於1.1.89: 條件之`key`非非空字串(含未給)時, runStrategy與runStrategies於取得K線序列之前以`invalid strategy.conds[索引].key: must be a non-empty string`(或`invalid strategies[索引].conds[索引].key: …`)reject(先前以`undefined`為鍵取序列, 取得者即以其值判斷而可能進場). 快速評估亦須為非空字串, 訊息為`invalid conds[索引].key: must be a non-empty string`(先前陣列、數字等轉為字串後恰為`opt.serieses`之鍵者可通過).
- 晚於1.1.89: runStrategy之條件序列有重複時間者, 同一時間只計一次並取最後一筆(同快速評估); 先前重複列會補足另一條件序列所缺之時間點, 使該根K線在條件不全時仍進場.
- 晚於1.1.89: ordersFromBars對快取內`win`不為1、0、-1之結果改為throw(先前一律當作止損). 快取由buildKLinesTpSl所寫而未經改寫者不受影響. 進場價(快取之`close`)為0或負值之訂單一律維持為未結(先前依快取所存之結果結算, 損益為NaN或方向相反).
- 晚於1.1.89: runStrategies與runStrategiesAndBacktest計算摘要時, 任一策略之K線起訖時間無效即reject(先前只檢最後一個策略).
- 晚於1.1.89: genReport之`opt.withWriteSummary`為true而`opt.fpOut`為同資料夾之summary.json者改為reject(先前回報成功, 而摘要已被報告覆寫). 兩個起訖時間皆明給而一帶一不帶時差者, 改於讀取orders.json之前拒絕; 未給而由訂單推得者, 帶不同時差之時間改以時刻比較(先前依字串比較, 回測天數可能少算).
- 晚於1.1.89: 沒有任何訂單時, 報告頁可完整呈現: 盈虧圖顯示「沒有訂單」, 訂單表只有表頭, 時間軸為空(先前報告頁之腳本中斷, 其後之表格與時間軸皆不顯示). genReport讀取之orders.json仍須為非空陣列.
- 晚於1.1.89: 快速評估之觸發棒`Close`為0或負值時, evaluate改以`invalid orders[索引].priceStart: must be a positive number`throw, 同runStrategy(先前照樣產生未平倉之訂單並計入交易次數與最大持倉).
- 晚於1.1.89: 時間之對應、先後與排序改依所示之時刻判斷(先前依字串). 只影響同一組資料內時差寫法不同者, 全部時間為同一寫法者之結果不變. 先前之情形: calcOrders可能略過應觸及之K線, 或於進場棒自身即判定出場; calcSummary、calcOrdersSummary、calcOrdersSummarySimple與runStrategies之累計次序與最大持倉可能不正確; runStrategy、快速評估與ordersFromBars略過該時間點而不進場; 報告之盈虧圖各點次序可能不正確.
- 晚於1.1.89: genReport之寫入目標(`opt.fpOut`、其預設位置, 或`opt.withWriteSummary`為true時之summary.json)即為`fpOrders`者改為reject(先前覆寫輸入之訂單而仍回報成功). 與summary.json是否為同一檔, 改以檔案身分判斷, 硬連結等他種寫法亦reject.
- 晚於1.1.89: runStrategiesAndBacktest、closeAndSummaryOrders所要寫出之檔即為本次讀入之數據檔者(如`fdTest`為`fdOhlc`而其內有orders.json), 與buildKLinesTpSl之`fpJson`即為`opt.keyOhlc`之數據檔者, 改為reject(先前覆寫該數據檔而仍回報成功). genReportCore之`fpOut`與genReport之`opt.fpOut`即為本套件之報告模板者亦然. 經連結之資料夾指向尚不存在之數據檔者亦視為同一檔.
- 晚於1.1.89: 各寫檔入口之輸出路徑為相對路徑者, 於呼叫時即依當時之工作目錄解析, 檢查與寫入用同一路徑(先前於寫檔時才解析, 執行中工作目錄改變者寫至他處而未經檢查).
- 晚於1.1.89: 沒有任何已結算訂單時, 報告之績效卡片其最終資金顯示初始資金, 淨盈虧顯示0(先前最終資金為空白, 淨盈虧為負之初始資金); 報酬率、年化報酬率、最大回撤率、勝率與夏普值顯示「無」(先前為空白、只有百分號, 或以最終資金為0計得之負值). 等效最大回撤率亦顯示「無」(先前為0.00%). 只有1筆已結算訂單之夏普值, 與回測天數為0者之年化報酬率, 亦無從計算而顯示「無」(先前為0); 已結算2筆以上而日報酬之標準差為0者(摘要之`rSharpe`為0而`rWin`為0.00%或100.00%)之夏普值亦同(3筆以上而日報酬全部相同者, 所計得之標準差可因浮點誤差而不為0, 摘要之`rSharpe`為上限10或下限-10, 卡片照其值顯示). 沒有回撤者之最大回撤率, 與沒有持倉者之佔本金, 顯示0.00%(先前為空白). 卡片文字「等效最大回徹率」更正為「等效最大回撤率」. 只改報告之顯示, 摘要物件與summary.json之值不變.
- 晚於1.1.89: 報告頁之renderProfitPlot須給`opt.inds`(盈虧圖各點所取之訂單索引), 未給即throw; 本套件各入口所產之報告已自行帶入.
- 晚於1.1.92: runStrategiesAndBacktest與closeAndSummaryOrders只讀取實際用到之數據檔(K線之`keyOhlc`與各策略各條件之`key`), `timeStart`、`timeEnd`(closeAndSummaryOrders為`timeOhlcStart`、`timeOhlcEnd`)只須落在這些檔之共同範圍. 先前資料夾內任一檔之起訖較短或內容無效, 即使未使用亦使整體reject. 用到之檔起訖不足或內容無效者照舊reject. 使用端以此reject確認整個資料夾之完整者, 須自行檢查.
- 晚於1.1.92: `fdOhlc`、`fdParam`為指向資料夾之連結, 或genReport之`fpOrders`、loadKLinesTpSl之`fpJson`為指向檔案之連結時, 改為可讀取(先前reject或throw). 寫入目標為連結者仍視為寫出失敗.
- 晚於1.1.92: runStrategies(與經其之runStrategiesAndBacktest)合併摘要之`timeOhlcStart`、`timeOhlcEnd`改為各策略K線之起始最早者與結束最晚者(先前取最後一個策略者), `btDays`、`btYears`、年化與等效年化隨之改變. 全部策略之K線起訖相同者(如runStrategiesAndBacktest)不變. 各策略K線之時間有帶時差者亦有不帶者時, 計算摘要即reject; 使用端須使各策略之K線皆帶或皆不帶時差.
- 晚於1.1.92: 沒有已平倉單時(皆未平倉, 或沒有任何訂單), calcOrdersSummary、calcOrdersSummarySimple(與經兩者之各入口、快速評估)之`uEquityFinal`改為初始資金(先前為空字串); calcOrdersSummary之`uCumuProfitOrLossFinal`改為0(先前為空字串), `rCumuProfitOrLossFinal`改為`'0.00%'`(先前為空字串). 年化`rCumuProfitOrLossFinalNormYear`與等效年化`rEquivalentCumuProfitOrLossFinalNormYear`(後者calcOrdersSummarySimple亦同)隨之改為`'0.00%'`(先前以權益為0計, 皆未平倉者兩欄、沒有任何訂單者前一欄為極大之負值). 其他欄不變. 以`uEquityFinal`是否為空字串判斷有無已平倉單者, 改以`numTradeFin`是否為0判斷. 以`uEquityFinal`減初始資金是否大於0判斷有無獲利者不受影響(先前為負值, 現為0). 以等效年化排序或設門檻者, 沒有已平倉單者現為0而高於虧損者; 須排除者另以`numTradeFin`判斷.
- 晚於1.1.92: calcOrdersSummary之夏普值`rSharpe`, 於各已平倉單之日盈虧比例皆相同時一律為0(先前3筆以上者因平均值之捨入誤差而可能為10或-10). 日盈虧比例不全相同者不變.
- 晚於1.1.92: calcOrders與closeAndSummaryOrders對先前已結算之訂單重算時, 本次未觸發者為未平倉: 先前之出場時間、出場價、結果、盈虧與權益改為空字串, 並移除`dayHold`與`rProfitOrLossDay`(先前保留舊值, 而被當成已平倉). 每次皆以未結算之訂單呼叫者不變.
- 晚於1.1.92: K線任一根之`time`非有效時間字串時, runStrategy與buildStrategyFastSession皆拒絕, 訊息為`invalid series of strategy.keyOhlc[索引].time: must be a time string`與`invalid opt.arrOhlc[索引].time: must be a time string`(先前中段之無效者照算, 兩入口之出場可能不同; buildStrategyFastSession對首末兩根亦不檢). 經runStrategies者該策略列於`skipped`. 使用端須先補正或剔除該根.
- 晚於1.1.92: buildKLinesTpSl之`opt.tps`或`opt.modes`為空陣列時改用預設(先前寫出沒有任何組合之快取).
- 晚於1.1.92: `conds`只有一個元素而該元素為`{}`、`null`或空字串時, 訊息改為指明該元素, 如`invalid strategy.conds[0].key: must be a non-empty string`(先前為`invalid strategy.conds: must be a non-empty array`); runStrategies之任一策略為此情形時改為整體reject, 同其他無效之條件(先前略過該策略並列於`skipped`). 快速評估之`conds`含空位時一律throw`invalid conds[索引].key: must be a non-empty string`(先前依資料而可能不拋錯, 或拋出不同之訊息). 同理, runStrategiesAndBacktest之`strategies`只有一個空元素者改為`can not run any strategy`(先前為`invalid strategies: must be a non-empty array`; 原因列於錯誤之`skipped`), buildStrategyFastSession之`opt.arrOhlc`只有一個空元素者改為`invalid opt.arrOhlc[0].time: must be a time string`.
- 晚於1.1.92: 進場價為0或負值者, 給`unit`時之訊息改為與未給時相同: `invalid orders[索引].priceStart: must be a positive number`(先前為`invalid price: must be a positive number`). 適用runStrategy、快速評估與ordersFromBars(後者未給`unit`時維持為未結).
- 晚於1.1.92: 報告之時間軸, 不帶時差之日字串(如`'2020-01-02'`)改以瀏覽器之本地時間定位, 同不帶時差之秒時間字串與提示文字(先前以UTC定位, 相差一個時差). 其餘寫法之位置不變.
- 晚於1.1.92: 報告頁之renderOrdersTable, 欄名只認自有鍵(`opt.columns`之各欄於訂單、`opt.columnTranslations`與`opt.formatters`), 儲存格一律以純文字顯示; `formatters`之回傳值為HTML. 先前可取到繼承之欄位, 且欄名含`.`者會被當作巢狀路徑; 須顯示巢狀欄位者, 先於訂單展開為自有欄位, 或以`formatters`由整筆訂單取值.
- `ott(input)`(src/ott.mjs): 帶時差之字串改依其所示之時刻(先前`'…T20:00:00+08:00'`得台北12:00、`'Z'`與`'+00:00'`視為台北牆鐘); 不存在之日期與wsemi時間判斷函數不收之寫法改回傳無效之dayjs物件(先前進位或寬鬆解析, 如`'2020-02-30T00:00:00'`得03-01); 年份0000~0099不再對映為1900~1999; 台北牆鐘之年份超出0000~9999者回傳無效物件; 重疊時段(1895-12-31T23:54~23:59、1945-09-21T00:00~00:59、1946~1979日光節約結束)取較早之時刻(先前取較晚); 主機時區有日光節約或整日跳過之日時, `format()`、`valueOf()`與兩個ott物件之間之`diff()`改為正確且不隨主機時區(先前偏移, 如倫敦主機之valueOf偏1小時、紐約主機之小數日差隨季節差1小時); 回傳物件不再帶dayjs timezone外掛之時區標記, `offsetName()`改為主機時區之名稱(先前為台北), `startOf`、`endOf`改走dayjs核心而沿用原物件之偏移(先前經timezone外掛依台北重算偏移而隨主機時區; 1979年以前跨台北切換者偏移不同); dayjs物件之`valueOf`拋錯或非數字者改回無效物件(先前拋錯).
- 回測天數btDays(calcOrdersSummary、calcOrdersSummarySimple、calcSummary等)、`timeBasis: 'span'`之持倉天數dayHold與closeAndSummaryOrders之區間檢查改以兩時間標籤之牆鐘差計: 台北午夜不存在之20日(1937-10-01與1946~1961、1974、1975、1979之日光節約起始日)起訖者之btDays、dayHold與區間檢查改為正確(先前差1日或少1小時而拒絕合法區間); 兩標籤一帶時差一不帶、或任一無效時, calcOrdersSummarySimple之btDays與dayHold為NaN, calcSummary、calcOrdersSummary與genReport則拒收(見上).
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
