import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { chkOhlcTime, cmpBarTime, sortByBarTime } from './barTime.mjs'
import { parseMode } from './parseCond.mjs'
import { readNumOpt } from './parseSettings.mjs'
import toNum from './toNum.mjs'


/**
 * 檢測各訂單之方向與進場價(內部用, 不入聚合入口與文件)
 *
 * 供calcOrders與closeAndSummaryOrders(先於讀取數據)共用；mode非'long'或'short'時throw，訊息為`invalid ${name}[索引].mode: must be one of 'long', 'short'`：其餘值若當作做空結算，會得到反向之損益而不報錯
 * priceStart有值而非正數時throw，訊息為`invalid ${name}[索引].priceStart: must be a positive number`：其為損益之分母，0得NaN或Infinity，負數得反向之損益；缺值者(見toNum)不在此列，該單不結算而維持未平倉
 *
 * @function
 * @param {Array} orders 輸入下單陣列
 * @param {String} name 輸入錯誤訊息所用之名稱字串，索引為該單於orders之位置
 * @returns {undefined} 無回傳，無效時throw
 * @example
 *
 * chkOrders([{ mode: 'long', priceStart: 100 }], 'orders')
 *
 */
let chkOrders = (orders, name) => {
    each(orders, (o, i) => {
        parseMode(get(o, 'mode'), `${name}[${i}].mode`)
        if (toNum(get(o, 'priceStart')) <= 0) {
            throw new Error(`invalid ${name}[${i}].priceStart: must be a positive number`)
        }
    })
}


//KEYS_SETTLE, 結算所設之欄位, 未平倉者皆為空字串; KEYS_RATIO, 已平倉者另由calcOrdersRatio加上之欄位, 未平倉者不含(內部用)
let KEYS_SETTLE = ['timeEnd', 'priceEnd', 'modeResult', 'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity']
let KEYS_RATIO = ['dayHold', 'rProfitOrLossDay']

//resetSettled, 清除先前結算之結果(內部用): 已有之結算欄改為空字串; 先前未平倉者不變, 不新增任何欄位
let resetSettled = (o) => {
    if (!isestr(o.modeResult) && !isestr(o.timeEnd)) {
        return
    }
    each(KEYS_SETTLE, (k) => {
        if (haskey(o, k)) {
            o[k] = ''
        }
    })
    each(KEYS_RATIO, (k) => {
        delete o[k]
    })
}


/**
 * 結算訂單，依K線序列判斷各下單之止盈止損觸發並計算盈虧
 *
 * 各單僅檢查time晚於timeStart之K棒(以時刻比較，兩者之時差寫法可不同；一帶一不帶時差者無從得知時刻，依字串比較；任一非字串者不略過該根)，long以Low<=priceStopLoss先判止損、High>=priceTakeProfit判止盈，short以High>=priceStopLoss先判止損、Low<=priceTakeProfit判止盈
 * High或Low為缺值(null、undefined、空字串與其他不能轉為有限數者；數字字串不是缺值，轉為Number後比較)之K棒，用到該值之判定視為未觸發，另一側照常；priceStopLoss或priceTakeProfit為缺值者該側不觸發；priceStart為缺值之單不結算而維持未平倉
 * long盈虧為uTrade*(priceEnd/priceStart)-uTrade-2*uFee，short盈虧為(priceStart-priceEnd)*(uTrade/priceStart)-2*uFee
 * 依timeStart之時刻排序(同一時刻者依所給次序)逐單累計uCumuProfitOrLoss與uEquity(自uIni起算)，modeResult為盈虧<0時'loss'否則'profit'，未觸發止盈止損者維持原單(未平倉)
 * 結果只依所給之K線：以先前已結算之訂單改以其他K線重算時，本次未觸發者(含priceStart為缺值者)為未平倉，其先前之出場、盈虧與權益等結算欄改為空字串，並移除calcOrdersRatio所加之dayHold與rProfitOrLossDay
 * opt.uIni須為正數，收數字或數字字串並轉為Number(其後只用轉換值)；未給(undefined或null)為1000；給了而無效時reject且先於改寫任何訂單，訊息為`invalid opt.uIni: must be a positive number`
 * 任一單之mode非'long'或'short'、priceStart有值而非正數(訊息為`invalid orders[索引].mode: must be one of 'long', 'short'`、`invalid orders[索引].priceStart: must be a positive number`，索引為該單於orders之位置)、或arrOhlc之time重複或倒序(訊息為`invalid arrOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid arrOhlc: times must be all with or all without a time offset`)時reject，且先於改寫任何訂單
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Array} arrOhlc 輸入K線陣列，各元素需含time、High、Low欄位，且依時間由小至大排序而不重複
 * @param {Array} orders 輸入下單陣列，各元素需含mode('long'或'short')、timeStart、priceStart(正數)、uTrade、priceTakeProfit、priceStopLoss、uFee欄位
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number|String} [opt.uIni=1000] 輸入初始資金正數或數字字串，預設1000
 * @returns {Promise} 回傳Promise，resolve為結算後訂單陣列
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
 * let orders = [{
 *     mode: 'long',
 *     timeStart: '2020-01-01T00:00:00',
 *     priceStart: 100,
 *     uTrade: 100,
 *     priceTakeProfit: 105,
 *     priceStopLoss: 97,
 *     timeEnd: '',
 *     priceEnd: '',
 *     modeResult: '',
 *     uFee: 0.05,
 * }]
 *
 * calcOrders(arrOhlc, orders, { uIni: 1000 })
 *     .then((rs) => {
 *         console.log(rs[0])
 *         // => {
 *         //   mode: 'long',
 *         //   timeStart: '2020-01-01T00:00:00',
 *         //   priceStart: 100,
 *         //   uTrade: 100,
 *         //   priceTakeProfit: 105,
 *         //   priceStopLoss: 97,
 *         //   timeEnd: '2020-01-01T04:00:00',
 *         //   priceEnd: 105,
 *         //   modeResult: 'profit',
 *         //   uFee: 0.05,
 *         //   uProfitOrLoss: 4.9,
 *         //   rProfitOrLoss: 0.049,
 *         //   uCumuProfitOrLoss: 4.9,
 *         //   rCumuProfitOrLoss: '0.49%',
 *         //   uEquity: 1004.9
 *         // }
 *     })
 *
 */
let calcOrders = async(arrOhlc, orders, opt = {}) => {

    //uIni, 給了而無效於此throw(先於改寫任何訂單), 數字字串轉為Number(以原字串累加時為字串相接)
    let uIni = readNumOpt(getOptReader('w-trade-backtest calcOrders', opt), 'uIni', 1000, 'p')

    //check, 各單之方向與進場價, 及K線時間之次序, 皆先於改寫任何訂單
    chkOrders(orders, 'orders')
    chkOhlcTime(arrOhlc, 'arrOhlc')

    //sortByBarTime, 已或未平倉訂單一定有timeStart欄位; 依時刻排序, 次一單方可略過前一單已略過之K線
    orders = sortByBarTime(orders, 'timeStart')

    //kpOhlc, 只取判定所用之時間、最高與最低價, 後兩者為缺值(null、空字串等不能轉為有限數者)時為NaN, 用到該值之判定不成立(直接比較時null與空字串會被當成0)
    let kpOhlc = {}
    each(arrOhlc, (v) => {
        // console.log('v', v)
        //   time: '2025-10-31T12:00:00',
        //   Open: 3829.16,
        //   High: 3873.68,
        //   Low: 3821.67,
        //   Close: 3831.49,
        //   Volumn: 56050.6433,
        //   CloseTime: '2025-10-31T15:59:59',
        //   QuoteAssetVolume: 215591315.444694,
        //   NumberOfTrades: 634069,
        //   TakerBuyBaseAssetVolume: 28908.4413,
        //   TakerBuyQuoteAssetVolume: 111187066.78764
        kpOhlc[v['time']] = { time: v['time'], High: toNum(v['High']), Low: toNum(v['Low']) }
    })
    // console.log('kpOhlc', kpOhlc)

    //rows, 依序之各根; 不晚於某單下單時間者, 對其後之訂單亦不晚於, 故設為null而不再判定; iHead為其後之首根, 各單由此起判定
    let rows = Object.values(kpOhlc)
    let iHead = 0

    //kpOrders
    let kpOrders = {}
    let uEquity = uIni
    let uCumuProfitOrLoss = 0
    each(orders, (o, ko) => {

        //check, 進場價為缺值者無成交價, 不結算(維持未平倉)
        if (Number.isNaN(toNum(o.priceStart))) {
            return true //跳出換下一個
        }

        //priceStopLoss, priceTakeProfit, 判定用之止損與止盈價, 缺值者為NaN而該側不觸發(出場價不會是缺值)
        let priceStopLoss = toNum(o.priceStopLoss)
        let priceTakeProfit = toNum(o.priceTakeProfit)

        for (let i = iHead; i < rows.length; i++) {
            let g = rows[i]

            //check, 已略過者
            if (g === null) {
                continue
            }

            //check, 小於等於下單時間不計算, 以時刻比較(訂單與K線之時差寫法可不同); 任一非字串者無從比較, 不略過
            if (typeof g['time'] === 'string' && typeof o.timeStart === 'string' && cmpBarTime(g['time'], o.timeStart) <= 0) {
                rows[i] = null
                if (i === iHead) {
                    iHead++
                }
                continue
            }

            if (o.mode === 'long') {

                if (g.Low <= priceStopLoss) { //先偵測出現止損
                    //止損
                    o.timeEnd = g['time']
                    o.priceEnd = o.priceStopLoss
                    o.uProfitOrLoss = (o.uTrade * (o.priceEnd / o.priceStart)) - o.uTrade - 2 * o.uFee //須扣除手續費
                    o.rProfitOrLoss = o.uProfitOrLoss / o.uTrade
                    uCumuProfitOrLoss += o.uProfitOrLoss
                    o.uCumuProfitOrLoss = uCumuProfitOrLoss
                    o.rCumuProfitOrLoss = dig((o.uCumuProfitOrLoss / uIni) * 100, 2) + '%' //單位為%
                    uEquity += o.uProfitOrLoss
                    o.uEquity = uEquity
                    o.modeResult = o.uProfitOrLoss < 0 ? 'loss' : 'profit'
                    kpOrders[ko] = o
                    break //跳出
                }
                if (g.High >= priceTakeProfit) { //後偵測出現止盈
                    //止盈
                    o.timeEnd = g['time']
                    o.priceEnd = o.priceTakeProfit
                    o.uProfitOrLoss = (o.uTrade * (o.priceEnd / o.priceStart)) - o.uTrade - 2 * o.uFee //須扣除手續費
                    o.rProfitOrLoss = o.uProfitOrLoss / o.uTrade
                    uCumuProfitOrLoss += o.uProfitOrLoss
                    o.uCumuProfitOrLoss = uCumuProfitOrLoss
                    o.rCumuProfitOrLoss = dig((o.uCumuProfitOrLoss / uIni) * 100, 2) + '%' //單位為%
                    uEquity += o.uProfitOrLoss
                    o.uEquity = uEquity
                    o.modeResult = o.uProfitOrLoss < 0 ? 'loss' : 'profit'
                    kpOrders[ko] = o
                    break //跳出
                }

            }
            else { //short

                if (g.High >= priceStopLoss) { //先偵測出現止損
                    //止損
                    o.timeEnd = g['time']
                    o.priceEnd = o.priceStopLoss
                    o.uProfitOrLoss = (o.priceStart - o.priceEnd) * (o.uTrade / o.priceStart) - 2 * o.uFee //須扣除手續費
                    o.rProfitOrLoss = o.uProfitOrLoss / o.uTrade
                    uCumuProfitOrLoss += o.uProfitOrLoss
                    o.uCumuProfitOrLoss = uCumuProfitOrLoss
                    o.rCumuProfitOrLoss = dig((o.uCumuProfitOrLoss / uIni) * 100, 2) + '%' //單位為%
                    uEquity += o.uProfitOrLoss
                    o.uEquity = uEquity
                    o.modeResult = o.uProfitOrLoss < 0 ? 'loss' : 'profit'
                    kpOrders[ko] = o
                    break //跳出
                }
                if (g.Low <= priceTakeProfit) { //後偵測出現止盈
                    //止盈
                    o.timeEnd = g['time']
                    o.priceEnd = o.priceTakeProfit
                    o.uProfitOrLoss = (o.priceStart - o.priceEnd) * (o.uTrade / o.priceStart) - 2 * o.uFee //須扣除手續費
                    o.rProfitOrLoss = o.uProfitOrLoss / o.uTrade
                    uCumuProfitOrLoss += o.uProfitOrLoss
                    o.uCumuProfitOrLoss = uCumuProfitOrLoss
                    o.rCumuProfitOrLoss = dig((o.uCumuProfitOrLoss / uIni) * 100, 2) + '%' //單位為%
                    uEquity += o.uProfitOrLoss
                    o.uEquity = uEquity
                    o.modeResult = o.uProfitOrLoss < 0 ? 'loss' : 'profit'
                    kpOrders[ko] = o
                    break //跳出
                }

            }

        }

    })
    // console.log('kpOrders', kpOrders)

    if (true) {
        let _orders = []
        each(orders, (o, ko) => {
            // console.log('o', o)
            let oo = null
            if (haskey(kpOrders, ko)) {
                oo = kpOrders[ko]
            }
            else {
                resetSettled(o) //本次未觸發者不可留有先前結算之結果
                oo = o
            }
            // console.log('oo', oo)
            _orders.push(oo)
        })
        orders = _orders
    }

    return orders
}


export { chkOrders }
export default calcOrders
