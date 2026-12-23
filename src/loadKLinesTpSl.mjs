import path from 'path'
import get from 'lodash-es/get.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import istime from 'wsemi/src/istime.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import settleOrderPnl from './settleOrderPnl.mjs'
import buildBaseUnitNotional from './buildBaseUnitNotional.mjs'
import { parseMode } from './parseCond.mjs'
import { parseNumReq, readNumOpt } from './parseSettings.mjs'


/**
 * 載入止盈止損先觸結果快取檔並提供訂單重建
 *
 * 讀取buildKLinesTpSl產出之快取json，提供ordersFromBars依指定mode與tpsl組合與進場時間陣列重建訂單陣列
 * 重建訂單之盈虧與累計欄位公式逐欄對齊calcOrders，可直接餵入calcOrdersSummary或calcOrdersSummarySimple
 * fpJson非有效路徑或非檔案時throw(訊息為`invalid fpJson: must be an existing file`)；內容非有效JSON、或根、meta、bars任一不是物件時throw(訊息為`invalid fpJson: must be a cache file written by buildKLinesTpSl`)
 * ordersFromBars之各輸入給了而無效時throw且先於任何訂單建立，訊息不含輸入值：mode須為'long'或'short'、tpsl須為正數、opt.uIni與opt.uTrade須為正數、opt.rFee須為非負數(以上數值收數字或數字字串並轉為Number，其後只用轉換值)、opt.maxExitTime須為秒時間字串'YYYY-MM-DDTHH:mm:ss'(wsemi istime)、opt.unit見下；opt各鍵未給(undefined或null)用預設；opt.unit給了時不使用opt.uTrade，不檢；opt.skipSort非布林者用預設
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {String} fpJson 輸入buildKLinesTpSl產出之快取json檔案路徑字串
 * @returns {Object} 回傳物件，內含meta(快取設定物件)、bars(以進場時間為key之結果物件)與ordersFromBars(mode, tpsl, entryTimes, opt)訂單重建函數，函數之opt可給uTrade(每單金額正數，預設1)、uIni(初始資金正數，預設1000)、rFee(手續費率非負數，預設0.0005)、maxExitTime(秒時間字串，出場時間大於等於此值之單視為未平倉，預設null)、skipSort(呼叫端保證entryTimes已升序時可省排序，預設false)與unit(依基礎單位定每單名義之選項{rule,buffer,units}，見calcBaseUnitQuantity；給時各單uTrade為units×q0(進場價)×進場價而不使用opt.uTrade、uFee為rFee×該單uTrade；未給(undefined或null)即不使用；給了而無效即throw且先於任何訂單建立，不是物件、rule之stepSize與minQty與minNotional非正數、buffer非非負數、units非正整數皆為無效，數字字串視同數字；預設null)，回傳訂單陣列，快取內查無之進場時間會被濾除，未結單各盈虧欄位留空
 * @example
 *
 * //fpJson為buildKLinesTpSl產出之快取檔
 * let r = loadKLinesTpSl('./cache/kltpsl.json')
 * console.log(r.meta.nBars)
 * // => 6
 *
 * let orders = r.ordersFromBars('long', 5, ['2020-01-01T00:00:00', '2020-01-01T12:00:00'], { uTrade: 100, uIni: 1000 })
 * console.log(orders.map((o) => `${o.timeStart} ${o.timeEnd || 'unsettled'} ${o.modeResult || '-'}`))
 * // => [
 * //   '2020-01-01T00:00:00 2020-01-01T04:00:00 profit',
 * //   '2020-01-01T12:00:00 unsettled -'
 * // ]
 * console.log(orders[0].priceStart, orders[0].priceEnd, orders[0].uProfitOrLoss, orders[0].uEquity)
 * // => 100 105 4.9 1004.9
 *
 */
let loadKLinesTpSl = (fpJson) => {

    //check
    let msgPath = chkPath(fpJson, 'fpJson')
    if (msgPath) {
        throw new Error(msgPath)
    }
    if (!fsIsFile(fpJson)) {
        throw new Error(`invalid fpJson: must be an existing file`)
    }

    //obj, fsReadJson回傳{success}或{error}, 讀取或解析失敗時取不到success; 根、meta與bars皆須為物件
    let obj = get(fsReadJson(path.resolve(fpJson)), 'success', null)
    if (!isPlainObj(obj) || !isPlainObj(obj.meta) || !isPlainObj(obj.bars)) {
        throw new Error(`invalid fpJson: must be a cache file written by buildKLinesTpSl`)
    }
    let meta = obj.meta
    let bars = obj.bars

    //kpBu, 各基礎單位選項之名義函數(同key跨次重用其價格快取)
    let kpBu = new Map()

    let ordersFromBars = (mode, tpsl, entryTimes, opt = {}) => {

        //mode, tpsl, 方向誤打時若當作'short'計價, 會得到反向之止盈止損價且全部訂單查無結果
        mode = parseMode(mode, 'mode')
        tpsl = parseNumReq(tpsl, 'p', 'tpsl')

        //rd
        let rd = getOptReader('w-trade-backtest ordersFromBars', opt)

        //unit, 未給(undefined或null)為null
        let unit = rd.strict('unit', null, () => true)

        //uIni, uTrade, rFee, 給了而無效於此throw, 數字字串轉為Number(以原字串累加時為字串相接); 給opt.unit時uTrade不使用故不檢
        let uIni = readNumOpt(rd, 'uIni', 1000, 'p')
        let uTrade = unit !== null ? 1 : readNumOpt(rd, 'uTrade', 1, 'p')
        let rFee = readNumOpt(rd, 'rFee', 0.0005, 'n')

        //maxExitTime, 與快取之timeEnd以字串比較, 故只收同一格式之秒時間字串
        let maxExitTime = rd.strict('maxExitTime', null, istime, `a time string 'YYYY-MM-DDTHH:mm:ss'`)

        //skipSort
        let skipSort = rd('skipSort', false, isbol, 'a boolean', 'false')

        let k = `${mode}_${tpsl}`
        let tpr = tpsl / 100
        let uFee = rFee * uTrade

        //bu, 依基礎單位定每單名義(opt.unit), 未給為null, 給了而無效於此throw(先於任何訂單建立)
        let bu = unit !== null ? buildBaseUnitNotional(unit, 'opt.unit') : null
        if (bu !== null) {
            if (kpBu.has(bu.key)) {
                bu = kpBu.get(bu.key)
            }
            else {
                kpBu.set(bu.key, bu)
            }
        }

        //先建全部 order 物件(未結者欄位留空, 對齊 calcOrders 對未平倉單的處理)。
        //  skipSort: 呼叫端保證 entryTimes 已升序時省 [...].sort()(熱路徑省數千筆複製+排序); 預設 false 維持原行為。
        let ets = skipSort ? entryTimes : [...entryTimes].sort()
        //  進場時間為外部值, 只認bars之自有鍵('constructor'等原型鏈上之名稱視為查無)
        let orders = ets.filter((t) => Object.hasOwn(bars, t) && bars[t]).map((t) => {
            let c0 = bars[t].close
            let uTradeI = bu !== null ? bu.getNotional(c0) : uTrade
            return {
                mode,
                timeStart: t,
                priceStart: c0,
                uTrade: uTradeI,
                rTakeProfit: tpr,
                priceTakeProfit: mode === 'long' ? (1 + tpr) * c0 : (1 - tpr) * c0,
                rStopLoss: tpr,
                priceStopLoss: mode === 'long' ? (1 - tpr) * c0 : (1 + tpr) * c0,
                timeEnd: '',
                priceEnd: '',
                modeResult: '',
                rFee,
                uFee: bu !== null ? rFee * uTradeI : uFee,
                uProfitOrLoss: '',
                rProfitOrLoss: '',
                uCumuProfitOrLoss: '',
                rCumuProfitOrLoss: '',
                uEquity: '',
                uTradeAll: '',
                rTradeAll: '',
            }
        })

        //填已結單(公式對齊 d04 calcOrders)
        let uEquity = uIni
        let uCumu = 0
        for (let o of orders) {
            let r = bars[o.timeStart][k]
            if (!r || r.win < 0 || !r.timeEnd) {
                continue //未結 → 留空(計入 numTrade, 不計入已結績效)
            }
            if (maxExitTime !== null && r.timeEnd >= maxExitTime) {
                continue //區段內尚未觸 → 留未平倉
            }
            o.timeEnd = r.timeEnd
            o.priceEnd = r.win === 1 ? o.priceTakeProfit : o.priceStopLoss
            o.uProfitOrLoss = settleOrderPnl(o.mode, o.uTrade, o.priceStart, o.priceEnd, o.uFee)
            o.rProfitOrLoss = o.uProfitOrLoss / o.uTrade
            uCumu += o.uProfitOrLoss
            o.uCumuProfitOrLoss = uCumu
            o.rCumuProfitOrLoss = dig((o.uCumuProfitOrLoss / uIni) * 100, 2) + '%'
            uEquity += o.uProfitOrLoss
            o.uEquity = uEquity
            o.modeResult = o.uProfitOrLoss < 0 ? 'loss' : 'profit'
        }

        return orders
    }

    return { meta, bars, ordersFromBars }
}


export default loadKLinesTpSl
