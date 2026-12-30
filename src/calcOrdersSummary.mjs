import each from 'lodash-es/each.js'
import filter from 'lodash-es/filter.js'
import get from 'lodash-es/get.js'
import isNumber from 'lodash-es/isNumber.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import dig from 'wsemi/src/dig.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { parseBarTime, chkTimeRange, sortByBarTime, accumByBarTime, calcBtDays } from './barTime.mjs'
import { parseNumReq } from './parseSettings.mjs'


//STD_ZERO_REL, 日盈虧比例之標準差視為0之相對容許值(相對於日成長倍率1+|平均|): 各單之日盈虧比例皆相同時, 平均值之捨入誤差使標準差為1e-17等非0之值, 夏普值會成為上下限; 各單之日盈虧比例由成長倍率算得, 其捨入誤差亦以成長倍率為準, 故不只取相對於平均值
let STD_ZERO_REL = 1e-12


/**
 * 統計全部訂單之回測摘要
 *
 * 統計交易次數、勝率、最大回撤、最大持倉、夏普值、最終權益與各盈虧比例等欄位
 * 訂單依timeStart之時刻排序，持倉金額與筆數依時刻累計(各單之時差寫法可不同，同一時刻之進出場併計後才取持倉)
 * 訂單需先經calcOrders結算(含uEquity)與calcOrdersRatio計算(含dayHold與rProfitOrLossDay，夏普值計算所需)
 * btDays為timeOhlcStart至timeOhlcEnd(首根與末根K線之開盤時刻)之日差(截斷為整數；以wsemi getTimeDiff計兩標籤之差，不帶時差者為牆鐘差、不受時區之日光節約影響，皆帶時差者為時刻差；兩者之檢測見下)，btYears為btDays/365，年化與等效年化以btYears換算；夏普值為dayHold加權之日盈虧比例平均除以加權標準差再乘sqrt(252)，截於-10至10；已平倉不足2筆、已平倉之持倉日數合計不大於1，或各單之日盈虧比例皆相同(標準差為0或僅為捨入誤差)者為0
 * 沒有已平倉單者(皆未平倉，或沒有任何訂單)權益未變：uEquityFinal為uIni，uCumuProfitOrLossFinal為0，累計盈虧比例、等效盈虧比例與其年化皆為'0.00%'
 * opt.timeBasis為'span'(須同時給opt.intervalSec)時btDays計至末根收盤(timeOhlcEnd加opt.intervalSec秒)，btYears、年化、等效年化隨之改變；未給或'open'時不變，只給opt.intervalSec亦不變；夏普值之年化因子不隨之改變；'span'時timeOhlcEnd須為末根K線之開盤時刻(傳入窗之結束時刻會多算一根)；不檢查opt.intervalSec與K線之實際間距(不符時btDays失真)
 * uIni收數字或數字字串並轉為Number(其後只用轉換值)，非正數(含Infinity)時throw(訊息為`invalid uIni: must be a positive number`；1.1.70以前之簽章為calcOrdersSummary(ott, uIni, …)，舊呼叫之第一參數為函數亦以此訊息throw，不靜默錯位)；timeOhlcStart、timeOhlcEnd須為有效時間字串(日期須存在；不帶時差之日、秒、毫秒時間，或帶時差之秒、毫秒時間)，否則throw(訊息為`invalid timeOhlcStart: must be a time string`或timeOhlcEnd)，兩者一帶一不帶時差時亦throw(訊息為`invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one`)，不檢兩者之先後；ordersAll內有訂單之timeStart非有效字串時throw(訊息為`invalid ordersAll: must be an array of orders with a non-empty timeStart string`)；opt.intervalSec非60之倍數之正整數或大於31536000(數字或整數字串)、opt.timeBasis非'open'或'span'、或為'span'而未給opt.intervalSec時throw
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Number|String} uIni 輸入初始資金正數或數字字串
 * @param {Array} ordersAll 輸入已結算訂單陣列
 * @param {String} timeOhlcStart 輸入回測起始秒時間字串
 * @param {String} timeOhlcEnd 輸入回測結束秒時間字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number|String} [opt.intervalSec=null] 輸入每根K線之秒數，60之倍數之正整數且不大於31536000(如4hr為14400、1day為86400)，預設null(未給)
 * @param {String} [opt.timeBasis='open'] 輸入時間口徑字串，'open'為以K線開盤時刻標籤計，'span'為計入每根K線之時距(須給opt.intervalSec)，預設'open'
 * @returns {Object} 回傳回測摘要物件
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
 * orders = calcOrdersRatio(ott, orders)
 * let summary = calcOrdersSummary(1000, orders, '2020-01-01T00:00:00', '2020-01-01T20:00:00')
 * console.log(summary)
 * // => {
 * //   btDays: 0,
 * //   btYears: '0.0',
 * //   numTrade: 4,
 * //   numTradeFin: 3,
 * //   numTradeUnsettled: 1,
 * //   uTradeAllMax: 200,
 * //   rTradeAllMax: '20.00%',
 * //   numTradeAllMax: 2,
 * //   uDrawdownMax: 3.1000000000000227,
 * //   rDrawdownMax: '0.31%',
 * //   rEquivalentDrawdownMax: '1.51%',
 * //   rSharpe: 7.675814289051032,
 * //   rWin: '66.67%',
 * //   uEquityFinal: 1006.6999999999999,
 * //   uCumuProfitOrLossFinal: 6.700000000000006,
 * //   rCumuProfitOrLossFinal: '0.67%',
 * //   rCumuProfitOrLossFinalNormYear: '0.00%',
 * //   rEquivalentCumuProfitOrLossFinal: '3.35%',
 * //   rEquivalentCumuProfitOrLossFinalNormYear: '0.00%'
 * // }
 *
 */
let calcOrdersSummary = (uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt = {}) => {

    //uIni, 數字字串轉為Number; 舊簽章之第一參數ott(函數)亦於此拒絕
    uIni = parseNumReq(uIni, 'p', 'uIni')

    //timeOhlcStart, timeOhlcEnd, 無效或一帶一不帶時差即throw(先於改寫任何訂單)
    chkTimeRange(timeOhlcStart, timeOhlcEnd)

    //bt, 每根時長與時間口徑, 給了而無效於此throw
    let bt = parseBarTime(opt, 'opt')

    //sortByBarTime, 已或未平倉訂單一定有timeStart欄位
    ordersAll = sortByBarTime(ordersAll, 'timeStart')

    let ordersFin = []
    let ordersUnsettled = []
    each(ordersAll, (o) => {
        if (isestr(o.modeResult)) {
            ordersFin.push(o)
        }
        else {
            ordersUnsettled.push(o)
        }
    })

    let numTrade = size(ordersAll) //總交易次數
    let numTradeFin = size(ordersFin) //總已完成交易次數
    let numTradeUnsettled = size(ordersUnsettled) //總未完成交易次數
    let rWin = dig(size(filter(ordersAll, { modeResult: 'profit' })) / numTradeFin * 100, 2) + '%' //單位為%
    let uDrawdownMax = 0 //最大回撤金額(USDT)
    let rDrawdownMax = '' //最大回撤比例(%)
    let rEquivalentDrawdownMax = '' //等效最大回撤比例(%)
    let uEquityFinal = 0 //最終權益(USDT)
    let uCumuProfitOrLossFinal = '' //最終盈虧(USDT)
    let rCumuProfitOrLossFinal = '' //最終盈虧比例(%)
    let rEquivalentCumuProfitOrLossFinal = '' //最終等效盈虧比例(%)
    let uTradeAllMax = 0 //最大持倉金額(USDT)
    let rTradeAllMax = '' //最大持倉比例(%)
    let numTradeAllMax = 0 //最大持倉筆數(同時持有的部位數)
    let rSharpe = 0 //夏普值
    let uMax = uIni //最大盈虧(USDT)
    let uMaxMax = uIni //最大回撤時之最大盈虧(USDT)

    //dsTrade(持倉金額變化), dsCount(持倉筆數變化), 各元素為[時間字串, 變化量]
    let dsTrade = []
    let dsCount = []
    each(ordersAll, (o) => {

        //須已平倉單才能計算最大回撤
        if (isestr(o.modeResult)) {

            //uMax
            uMax = Math.max(uMax, o.uEquity)

            //uDrawdownMax, rDrawdownMax
            let uDrawdown = uMax - o.uEquity
            let rDrawdown = dig(uDrawdown / uMax * 100, 2) + '%' //單位為%
            if (uDrawdown > uDrawdownMax) {
                uDrawdownMax = uDrawdown
                uMaxMax = uMax
                rDrawdownMax = rDrawdown
            }

        }

        //已或未平倉皆可計算最大持倉
        if (true) {

            //dir, 持倉方向
            let dir = null
            // dir = o.mode === 'long' ? 1 : -1 //long為正而short為負, 可抵銷
            dir = 1 //long與short皆為1(皆會增加持倉)
            // console.log('o.mode', o.mode, dir)

            //下單就增加持倉
            if (isestr(o.timeStart)) {
                dsTrade.push([o.timeStart, dir * o.uTrade])
                dsCount.push([o.timeStart, 1]) //開倉筆數+1
            }

            //結單就減少持倉
            if (isestr(o.timeEnd)) {
                dsTrade.push([o.timeEnd, -dir * o.uTrade])
                dsCount.push([o.timeEnd, -1]) //平倉筆數-1
            }

        }

    })
    // console.log('dsTrade', dsTrade)

    //check, 持倉金額須為數字(筆數由本函數自行累加, 必為數字)
    if (!dsTrade.every(([, v]) => isNumber(v))) {
        throw new Error(`invalid ordersAll: must be an array of orders with a numeric uTrade`)
    }

    //計算累計持倉金額與筆數
    let kpTrade = accumByBarTime(dsTrade)
    let kpCount = accumByBarTime(dsCount)
    // console.log('kpTrade(累計)', kpTrade)
    // console.log('kpCount(累計)', kpCount)

    //計算當前持倉金額與最大當前持倉金額
    ordersAll = map(ordersAll, (o) => {

        //當前持倉金額(USDT), 以下單時間計算
        let uTradeAll = kpTrade.get(o.timeStart)
        if (!isNumber(uTradeAll)) {
            throw new Error(`invalid ordersAll: must be an array of orders with a non-empty timeStart string`)
        }
        uTradeAll = Math.abs(uTradeAll) //做多或空皆會持有倉位, 負倉位(當前持倉金額)代表多空可抵銷, 故此處一律取絕對值顯示
        o.uTradeAll = uTradeAll

        //當前持倉金額佔比(%), 以下單時間計算
        let rTradeAll = dig(o.uTradeAll / uIni * 100, 2) + '%' //單位為%
        o.rTradeAll = rTradeAll

        //uTradeAllMax, rTradeAllMax
        if (uTradeAllMax < o.uTradeAll) {
            uTradeAllMax = o.uTradeAll
            rTradeAllMax = o.rTradeAll
        }

        //當前持倉筆數(同時持有的部位數), 以下單時間計算
        let numTradeAll = kpCount.get(o.timeStart)
        if (!isNumber(numTradeAll)) {
            throw new Error(`invalid ordersAll: must be an array of orders with a non-empty timeStart string`)
        }
        o.numTradeAll = numTradeAll

        //numTradeAllMax
        if (numTradeAllMax < o.numTradeAll) {
            numTradeAllMax = o.numTradeAll
        }

        return o
    })
    // console.log('ordersAll', ordersAll[size(ordersAll) - 1], size(ordersAll))

    //uEquityFinal, uCumuProfitOrLossFinal, rCumuProfitOrLossFinal
    if (true) {
        let ind = size(ordersFin) - 1
        uEquityFinal = get(ordersFin, `${ind}.uEquity`, '') //最終權益(USDT)
        uCumuProfitOrLossFinal = get(ordersFin, `${ind}.uCumuProfitOrLoss`, '') //最終盈虧(USDT)
        rCumuProfitOrLossFinal = get(ordersFin, `${ind}.rCumuProfitOrLoss`, '') //最終盈虧比例(%)
        if (numTradeFin === 0) { //沒有已平倉單(皆未平倉, 或沒有任何訂單)者權益未變, 同有已平倉單而盈虧為0(若為空字串, 其與uIni之差會被當成虧損全部本金)
            uEquityFinal = uIni
            uCumuProfitOrLossFinal = 0
            rCumuProfitOrLossFinal = '0.00%'
        }
    }

    //rEquivalentDrawdown, 使用最大回撤時之最大盈虧, 扣掉初始資金, 再基於全部交易後才能得知的最大持倉, 換算出等效最大回撤比例
    if (true) {
        let v
        if ((uMaxMax - uIni + uTradeAllMax) > 0) {
            v = uDrawdownMax / (uMaxMax - uIni + uTradeAllMax)
        }
        else {
            v = 0
        }
        rEquivalentDrawdownMax = dig(v * 100, 2) + '%' //單位為%
        // console.log('uDrawdownMax', uDrawdownMax)
        // console.log('uMaxMax', uMaxMax)
        // console.log('uMaxMax - uIni', uMaxMax - uIni)
        // console.log('uMaxMax - uIni + uTradeAllMax', uMaxMax - uIni + uTradeAllMax)
    }

    //rEquivalentCumuProfitOrLossFinal
    if (uTradeAllMax > 0 && isNumber(uCumuProfitOrLossFinal)) {
        rEquivalentCumuProfitOrLossFinal = uCumuProfitOrLossFinal / uTradeAllMax
    }
    else {
        rEquivalentCumuProfitOrLossFinal = 0
    }
    rEquivalentCumuProfitOrLossFinal = dig((rEquivalentCumuProfitOrLossFinal) * 100, 2) + '%' //單位為%

    //rSharpe
    if (true) {

        let rAvgProfitOrLossDay = 0
        let rStdProfitOrLossDay = 0

        //rAvgProfitOrLossDay, 加權平均日盈虧比例(加權日均報酬), 把所有交易攤平成連續的日報酬
        let rrW = 0
        let rrD = 0
        each(ordersFin, (o) => {
            let rW = o.rProfitOrLossDay * o.dayHold
            rrW += rW
            let rD = o.dayHold
            rrD += rD
        })
        if (rrD > 0) {
            rAvgProfitOrLossDay = rrW / rrD
        }

        //rStdProfitOrLossDay, 加權日盈虧比例標準差(加權日標準差)
        let rtW = 0
        each(ordersFin, (o) => {
            let diff = o.rProfitOrLossDay - rAvgProfitOrLossDay
            let rW = o.dayHold * (diff * diff)
            rtW += rW
        })
        if (rrD > 1) {
            rStdProfitOrLossDay = Math.sqrt(rtW / (rrD - 1))
        }

        //rSharpe, 夏普值
        if (rStdProfitOrLossDay > STD_ZERO_REL * (1 + Math.abs(rAvgProfitOrLossDay))) {
            rSharpe = (rAvgProfitOrLossDay / rStdProfitOrLossDay) * Math.sqrt(252)
        }
        if (rSharpe < -10) {
            rSharpe = -10
        }
        if (rSharpe > 10) {
            rSharpe = 10
        }

    }
    // console.log('rSharpe', rSharpe)

    //回測時長日, timeBasis為'span'時計至末根收盤(與calcOrdersSummarySimple共用calcBtDays)
    let btDays = calcBtDays(timeOhlcStart, timeOhlcEnd, bt)

    //回測時長年
    let btYears = btDays / 365

    //年化報酬率
    let rCumuProfitOrLossFinalNormYear = ''
    if (true) {
        let v
        if (uIni === 0 || btYears === 0) {
            v = 0
        }
        else {
            v = (uEquityFinal - uIni) / uIni / btYears
        }
        rCumuProfitOrLossFinalNormYear = `${dig(v * 100, 2)}%`
    }
    // let rCumuProfitOrLossFinalNormYear = `${dig((uEquityFinal - uIni) / uIni / btYears * 100, 2)}%`

    //等效年化報酬率
    let rEquivalentCumuProfitOrLossFinalNormYear = ''
    if (true) {
        let v
        if (uTradeAllMax === 0 || btYears === 0) {
            v = 0
        }
        else {
            v = (uEquityFinal - uIni) / uTradeAllMax / btYears
        }
        rEquivalentCumuProfitOrLossFinalNormYear = `${dig(v * 100, 2)}%`
    }
    // let rEquivalentCumuProfitOrLossFinalNormYear = `${dig((uEquityFinal - uIni) / uTradeAllMax / btYears * 100, 2)}%`

    //summary
    let summary = {
        btDays,
        btYears: dig(btYears, 1),
        numTrade,
        numTradeFin,
        numTradeUnsettled,
        uTradeAllMax,
        rTradeAllMax,
        numTradeAllMax,
        uDrawdownMax,
        rDrawdownMax,
        rEquivalentDrawdownMax,
        rSharpe,
        rWin,
        uEquityFinal,
        uCumuProfitOrLossFinal,
        rCumuProfitOrLossFinal,
        rCumuProfitOrLossFinalNormYear,
        rEquivalentCumuProfitOrLossFinal,
        rEquivalentCumuProfitOrLossFinalNormYear,
    }

    return summary
}


export default calcOrdersSummary
