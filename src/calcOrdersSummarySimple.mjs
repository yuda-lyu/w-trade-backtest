//精簡版 calcOrdersSummary — 只算「選股熱路徑」需要的欄位, 純迴圈無 lodash、不需先跑 calcOrdersRatio。
//
//用途: walk-forward 選股每組合每日各算一次摘要(數百萬次), 原 calcOrdersRatio+calcOrdersSummary 走 lodash 多趟、配大量物件, 太慢。
//  本版直接從 orders 一趟算出排序所需的 {numTrade, rWin, 等效年化}(+ 幾個便宜欄), 不算 drawdown/Sharpe/累計曲線。
//
//輸入 ordersAll: 已含 timeStart/timeEnd/uTrade/uProfitOrLoss/uEquity/modeResult 的訂單(由 calcOrders/calcOrdersFast/ordersFromBars 設定)。
//  與原 calcOrdersSummary 的對應欄位 bit-exact:
//    numTrade / numTradeFin / rWin / uTradeAllMax / rTradeAllMax / uEquityFinal / btDays / btYears /
//    rEquivalentCumuProfitOrLossFinalNormYear
//  (演算法與原版一致: 最大同時持倉 = 各單 [timeStart,timeEnd] 佔 uTrade 的最大同時總和, 以「各訂單 timeStart 時刻累計持倉」取 max;
//   等效年化 = (uEquityFinal - uIni) / uTradeAllMax / 年數。)
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { parseBarTime, calcBtDays } from './barTime.mjs'
import { parseNumReq } from './parseSettings.mjs'

/**
 * 統計全部訂單之精簡版回測摘要
 *
 * 為calcOrdersSummary之精簡版，只算選股熱路徑所需欄位，純迴圈實作且不需先跑calcOrdersRatio
 * 對應欄位與完整版bit-exact: numTrade、numTradeFin、rWin、uTradeAllMax、rTradeAllMax、uEquityFinal、btDays、btYears、rEquivalentCumuProfitOrLossFinalNormYear(給相同之opt.intervalSec與opt.timeBasis時亦然)
 * opt.timeBasis為'span'(須同時給opt.intervalSec)時btDays計至末根收盤(timeOhlcEnd加opt.intervalSec秒)，btYears與等效年化隨之改變(timeOhlcEnd須為末根K線之開盤時刻，傳入窗之結束時刻會多算一根；不檢查opt.intervalSec與K線之實際間距，不符時btDays失真)；未給或'open'時不變，只給opt.intervalSec亦不變
 * uIni收數字或數字字串並轉為Number(其後只用轉換值，同完整版)，非正數(含Infinity)時throw(訊息為`invalid uIni: must be a positive number`；1.1.70以前之簽章為calcOrdersSummarySimple(ott, uIni, …)，舊呼叫之第一參數為函數亦以此訊息throw，不靜默錯位)
 * opt.intervalSec非60之倍數之正整數或大於31536000(數字或整數字串)、opt.timeBasis非'open'或'span'、或為'span'而未給opt.intervalSec時throw
 * btDays以兩標籤之差計(同完整版，見calcOrdersSummary)
 * 不算drawdown、夏普值與累計曲線
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Number|String} uIni 輸入初始資金正數或數字字串
 * @param {Array} ordersAll 輸入已結算訂單陣列(經calcOrders設定timeStart、timeEnd、uTrade、uEquity、modeResult)
 * @param {String} timeOhlcStart 輸入回測起始秒時間字串
 * @param {String} timeOhlcEnd 輸入回測結束秒時間字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.skipSort=false] 輸入呼叫端保證ordersAll已依timeStart升序時可跳過排序布林值，非布林者用預設，預設false
 * @param {Number|String} [opt.intervalSec=null] 輸入每根K線之秒數，60之倍數之正整數且不大於31536000(如4hr為14400、1day為86400)，預設null(未給)
 * @param {String} [opt.timeBasis='open'] 輸入時間口徑字串，'open'為以K線開盤時刻標籤計，'span'為計入每根K線之時距(須給opt.intervalSec)，預設'open'
 * @returns {Object} 回傳精簡版回測摘要物件
 * @example
 *
 * let arrOhlc = [
 *     { time: '2020-01-01T00:00:00', Open: 100, High: 101, Low: 99, Close: 100 },
 *     { time: '2020-01-01T04:00:00', Open: 100, High: 106, Low: 100, Close: 105 },
 *     { time: '2020-01-01T08:00:00', Open: 105, High: 107, Low: 102, Close: 103 },
 *     { time: '2020-01-01T12:00:00', Open: 103, High: 104, Low: 94, Close: 95 },
 *     { time: '2020-01-01T16:00:00', Open: 95, High: 98, Low: 92, Close: 93 },
 *     { time: '2020-01-01T20:00:00', Open: 93, High: 99, Low: 95, Close: 97 },
 * ]
 *
 * //ordersSubmit, 4張下單: 前3張分別於後續K棒觸發止盈或止損, 第4張未觸發(未平倉)
 * let kpDef = { uTrade: 100, timeEnd: '', priceEnd: '', modeResult: '', uFee: 0.05 }
 * let ordersSubmit = [
 *     { mode: 'long', timeStart: '2020-01-01T00:00:00', priceStart: 100, priceTakeProfit: 105, priceStopLoss: 97, ...kpDef },
 *     { mode: 'long', timeStart: '2020-01-01T04:00:00', priceStart: 105, priceTakeProfit: 110.25, priceStopLoss: 101.85, ...kpDef },
 *     { mode: 'short', timeStart: '2020-01-01T08:00:00', priceStart: 103, priceTakeProfit: 97.85, priceStopLoss: 106.09, ...kpDef },
 *     { mode: 'long', timeStart: '2020-01-01T16:00:00', priceStart: 93, priceTakeProfit: 105, priceStopLoss: 85, ...kpDef },
 * ]
 *
 * let orders = await calcOrders(arrOhlc, ordersSubmit, { uIni: 1000 })
 * let summary = calcOrdersSummarySimple(1000, orders, '2020-01-01T00:00:00', '2020-01-01T20:00:00')
 * console.log(summary)
 * // => {
 * //   numTrade: 4,
 * //   numTradeFin: 3,
 * //   rWin: '66.67%',
 * //   uTradeAllMax: 200,
 * //   rTradeAllMax: '20.00%',
 * //   uEquityFinal: 1006.6999999999999,
 * //   btDays: 0,
 * //   btYears: '0.0',
 * //   rEquivalentCumuProfitOrLossFinalNormYear: '0.00%',
 * //   timeOhlcStart: '2020-01-01T00:00:00',
 * //   timeOhlcEnd: '2020-01-01T20:00:00'
 * // }
 *
 */
let calcOrdersSummarySimple = (uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt = {}) => {

    //uIni, 數字字串轉為Number; 舊簽章之第一參數ott(函數)亦於此拒絕
    uIni = parseNumReq(uIni, 'p', 'uIni')

    //bt, 每根時長與時間口徑, 給了而無效於此throw
    let bt = parseBarTime(opt, 'opt')

    //依 timeStart 排序(與原版一致; uEquity 是 calcOrdersFast 依此序的累計)。
    //  opt.skipSort: 呼叫端保證 ordersAll 已依 timeStart 升序時可跳過 slice+sort(熱路徑省數千筆排序); 預設 false 維持原行為。
    let skipSort = getOptReader('w-trade-backtest calcOrdersSummarySimple', opt)('skipSort', false, isbol, 'a boolean', 'false')
    if (!skipSort) {
        ordersAll = ordersAll.slice().sort((a, b) => a.timeStart < b.timeStart ? -1 : (a.timeStart > b.timeStart ? 1 : 0))
    }

    let numTrade = ordersAll.length
    let numTradeFin = 0
    let nWin = 0
    let uEquityFinal = '' //無已平倉時 '' (對齊原版 _.get 預設)

    //持倉變化事件: 下單 +uTrade, 平倉 -uTrade (long/short 皆 +1, 都佔用倉位)
    let delta = new Map()
    for (let o of ordersAll) {
        if (isestr(o.modeResult)) {
            numTradeFin++
            if (o.modeResult === 'profit') nWin++
            uEquityFinal = o.uEquity //依 timeStart 序, 最後一筆已平倉者勝出 = 原版 ordersFin[last].uEquity
        }
        delta.set(o.timeStart, (delta.get(o.timeStart) || 0) + o.uTrade)
        if (isestr(o.timeEnd)) delta.set(o.timeEnd, (delta.get(o.timeEnd) || 0) - o.uTrade)
    }

    //累計持倉(各時刻) → 各訂單 timeStart 時刻取 max abs = 最大同時持倉
    let times = [...delta.keys()].sort()
    let cum = 0
    let cumAt = new Map()
    for (let t of times) {
        cum += delta.get(t); cumAt.set(t, cum)
    }
    let uTradeAllMax = 0
    let rTradeAllMax = '' //無訂單(峰值從未更新)時維持'' (對齊原版初始值語義, 原版僅於uTradeAllMax被更新時賦值)
    for (let o of ordersAll) {
        let v = Math.abs(cumAt.get(o.timeStart))
        if (v > uTradeAllMax) {
            uTradeAllMax = v
            rTradeAllMax = dig(uTradeAllMax / uIni * 100, 2) + '%'
        }
    }

    let rWin = dig(nWin / numTradeFin * 100, 2) + '%'

    let btDays = calcBtDays(timeOhlcStart, timeOhlcEnd, bt) //timeBasis為'span'時計至末根收盤(與完整版共用)
    let btYears = btDays / 365

    let rEquivalentCumuProfitOrLossFinalNormYear
    {
        let v = (uTradeAllMax === 0 || btYears === 0) ? 0 : (uEquityFinal - uIni) / uTradeAllMax / btYears
        rEquivalentCumuProfitOrLossFinalNormYear = `${dig(v * 100, 2)}%`
    }

    return {
        numTrade,
        numTradeFin,
        rWin,
        uTradeAllMax,
        rTradeAllMax,
        uEquityFinal,
        btDays,
        btYears: dig(btYears, 1),
        rEquivalentCumuProfitOrLossFinalNormYear,
        timeOhlcStart, //回傳區間起訖(echo 傳入參數, 對齊完整版 calcSummary:53-54; deterministic, 不破壞 bit-exact)
        timeOhlcEnd,
    }
}

export default calcOrdersSummarySimple
