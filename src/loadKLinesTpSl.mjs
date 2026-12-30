import path from 'path'
import get from 'lodash-es/get.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import istime from 'wsemi/src/istime.mjs'
import isu8arr from 'wsemi/src/isu8arr.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import settleOrderPnl from './settleOrderPnl.mjs'
import buildBaseUnitNotional from './buildBaseUnitNotional.mjs'
import { cmpBarTime, buildAlignBarTime } from './barTime.mjs'
import { parseMode } from './parseCond.mjs'
import { parseNumReq, readNumOpt } from './parseSettings.mjs'
import toNum from './toNum.mjs'


//MSG_COMBO, 快取沒有所要之方向與止盈止損組合時之訊息
let MSG_COMBO = 'invalid mode or tpsl: must be a combination built by buildKLinesTpSl with opt.modes and opt.tps'

//MSG_CACHE, 檔案內容不是buildKLinesTpSl所寫者時之訊息
let MSG_CACHE = 'invalid fpJson: must be a cache file written by buildKLinesTpSl'

//WINS, buildKLinesTpSl所寫之win值: 1為止盈, 0為止損, -1為未結
let WINS = [1, 0, -1]

//readCache, 取得快取內容(內部用), 無法解析者為null; 位元組與物件之結果皆與寫成檔案後讀取者相同: 位元組以UTF-8解碼(略過檔首之BOM), 物件經序列化後解析, 故不改寫亦不保留呼叫端之物件
let readCache = (fpJson) => {

    if (isu8arr(fpJson) || isPlainObj(fpJson)) {
        try {
            return JSON.parse(isu8arr(fpJson) ? new TextDecoder('utf-8').decode(fpJson) : JSON.stringify(fpJson))
        }
        catch (err) {
            return null
        }
    }

    //check
    let msgPath = chkPath(fpJson, 'fpJson')
    if (msgPath) {
        throw new Error(msgPath)
    }
    if (!fsIsFile(fpJson, { followLink: true })) { //只供讀取, 故指向檔案之連結亦可
        throw new Error(`invalid fpJson: must be an existing file`)
    }

    //fsReadJson回傳{success}或{error}, 讀取或解析失敗時取不到success
    return get(fsReadJson(path.resolve(fpJson)), 'success', null)
}


/**
 * 載入止盈止損先觸結果快取檔並提供訂單重建
 *
 * 讀取buildKLinesTpSl產出之快取(檔案、其位元組或已解析之物件)，提供ordersFromBars依指定mode與tpsl組合與進場時間陣列重建訂單陣列
 * 重建訂單之盈虧與累計欄位公式逐欄對齊calcOrders，可直接餵入calcOrdersSummary或calcOrdersSummarySimple
 * fpJson為字串者為檔案路徑，可為指向檔案之連結；為Uint8Array(含Buffer)者為檔案之內容(UTF-8)；為一般物件者為已解析之內容(如buildKLinesTpSl之回傳值)，不改寫亦不保留其參照。三者之檢核與結果相同(物件等同寫成檔案後讀取)
 * fpJson非有效路徑或非檔案時throw(訊息為`invalid fpJson: must be an existing file`)；內容非有效JSON、或根、meta、bars任一不是物件時throw(訊息為`invalid fpJson: must be a cache file written by buildKLinesTpSl`)
 * ordersFromBars之各輸入給了而無效時throw且先於任何訂單建立，訊息不含輸入值：mode須為'long'或'short'、tpsl須為正數、opt.uIni與opt.uTrade須為正數、opt.rFee須為非負數(以上數值收數字或數字字串並轉為Number，其後只用轉換值)、opt.maxExitTime須為秒時間字串'YYYY-MM-DDTHH:mm:ss'(wsemi istime)、opt.unit見下；opt各鍵未給(undefined或null)用預設；opt.unit給了時不使用opt.uTrade，不檢；opt.skipSort非布林者用預設
 * 快取沒有所給之mode與tpsl組合(未列於建立時之opt.modes與opt.tps，且沒有任一根K線有其結果)，或進場時間之K線缺少該組合之結果時throw，不當成未平倉，訊息為`invalid mode or tpsl: must be a combination built by buildKLinesTpSl with opt.modes and opt.tps`；close為缺值(null等)之K線無成交價，視同查無該進場時間；進場時間之K線其結果之win不是1、0、-1者(含缺漏)throw且先於任何訂單建立，不當成止損，訊息為`invalid fpJson: must be a cache file written by buildKLinesTpSl`；close為0或負值之K線，其訂單維持為未結，不論快取所存之結果；惟給opt.unit時無從計算該單名義，throw且不回傳任何訂單，訊息為`invalid orders[索引].priceStart: must be a positive number`(索引為該單於訂單陣列之位置)
 * entryTimes為可迭代之時間字串集合，與快取之K線以時刻對應(時差寫法可不同，訂單之timeStart為快取之寫法)，依時刻排序；一帶一不帶時差者無從得知時刻，進場時間視為查無；opt.maxExitTime只收不帶時差者，快取之時間亦不帶時差時以時刻與出場時間比較，否則依字串比較
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {String|Uint8Array|Object} fpJson 輸入buildKLinesTpSl產出之快取json檔案路徑字串、該檔內容之Uint8Array、或已解析之快取物件
 * @returns {Object} 回傳物件，內含meta(快取設定物件)、bars(以進場時間為key之結果物件)與ordersFromBars(mode, tpsl, entryTimes, opt)訂單重建函數，函數之opt可給uTrade(每單金額正數，預設1)、uIni(初始資金正數，預設1000)、rFee(手續費率非負數，預設0.0005)、maxExitTime(秒時間字串，出場時間大於等於此值之單視為未平倉，預設null)、skipSort(呼叫端保證entryTimes已升序時可省排序，預設false)與unit(依基礎單位定每單名義之選項{rule,buffer,units}，見calcBaseUnitQuantity；給時各單uTrade為units×q0(進場價)×進場價而不使用opt.uTrade、uFee為rFee×該單uTrade；未給(undefined或null)即不使用；給了而無效即throw且先於任何訂單建立，不是物件、rule之stepSize與minQty與minNotional非正數、buffer非非負數、units非正整數皆為無效，數字字串視同數字；預設null)，回傳訂單陣列，快取內查無或close為缺值之進場時間會被濾除，未結單各盈虧欄位留空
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

    //obj, 根、meta與bars皆須為物件
    let obj = readCache(fpJson)
    if (!isPlainObj(obj) || !isPlainObj(obj.meta) || !isPlainObj(obj.bars)) {
        throw new Error(MSG_CACHE)
    }
    let meta = obj.meta
    let bars = obj.bars

    //alignTime, 將進場時間對位至快取之K線
    let alignTime = buildAlignBarTime(Object.keys(bars))

    //kpBu, 各基礎單位選項之名義函數(同key跨次重用其價格快取)
    let kpBu = new Map()

    //hasCombo, 快取是否建有指定之方向與止盈止損組合(k為`${mode}_${tpsl}`): 列於meta.modes與meta.tps, 或任一根K線有其結果; 結果存於kpCombo, 每個組合只查一次
    let kpCombo = new Map()
    let hasCombo = (mode, tpsl, k) => {
        if (!kpCombo.has(k)) {
            let b = isarr(meta.modes) && isarr(meta.tps) && meta.modes.includes(mode) && meta.tps.includes(tpsl)
            kpCombo.set(k, b || Object.values(bars).some((v) => !!get(v, [k])))
        }
        return kpCombo.get(k)
    }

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

        //maxExitTime, 只收不帶時差之秒時間字串(同快取起訖之opt.ts、opt.te)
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

        //check, 快取沒有所要之組合時無從得知是否觸發, 不可當成未平倉
        if (!hasCombo(mode, tpsl, k)) {
            throw new Error(MSG_COMBO)
        }

        //ets, 進場時間為外部值, 只認bars之自有鍵('constructor'等原型鏈上之名稱視為查無); 該根close為缺值者無成交價, 視同查無
        //  與快取之K線為同一時刻而時差寫法不同者改為K線之寫法; 濾除後皆為bars之鍵, 才依時刻排序
        //  skipSort: 呼叫端保證 entryTimes 已升序時省排序(熱路徑省數千筆排序); 預設 false 維持原行為。
        let ets = [...entryTimes].map((t) => alignTime(t)).filter((t) => Object.hasOwn(bars, t) && bars[t] && !Number.isNaN(toNum(bars[t].close)))
        if (!skipSort) {
            ets.sort(cmpBarTime)
        }

        //check, 個別K線缺少該組合之結果(快取內容不完整)者亦不可當成未平倉
        if (ets.some((t) => !bars[t][k])) {
            throw new Error(MSG_COMBO)
        }

        //check, 各結果之win須為1(止盈)、0(止損)或-1(未結), 其餘無從得知觸發何者, 不可當成止損
        if (ets.some((t) => !WINS.includes(toNum(bars[t][k].win)))) {
            throw new Error(MSG_CACHE)
        }

        //先建全部 order 物件(未結者欄位留空, 對齊 calcOrders 對未平倉單的處理)。
        let orders = ets.map((t, i) => {
            let c0 = bars[t].close

            //check, 進場價非正數者無從計算名義, 與calcOrders、runStrategy及快速評估之拒收同一訊息與索引; 未給unit者維持未結
            if (bu !== null && toNum(c0) <= 0) {
                throw new Error(`invalid orders[${i}].priceStart: must be a positive number`)
            }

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
            let win = toNum(r.win)
            if (win < 0 || !r.timeEnd || !(toNum(o.priceStart) > 0)) {
                continue //未結, 或進場價為0或負值而無從計算盈虧(同genKLinesTpSl維持為未結) → 留空(計入 numTrade, 不計入已結績效)
            }
            if (maxExitTime !== null && cmpBarTime(r.timeEnd, maxExitTime) >= 0) {
                continue //區段內尚未觸 → 留未平倉
            }
            o.timeEnd = r.timeEnd
            o.priceEnd = win === 1 ? o.priceTakeProfit : o.priceStopLoss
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
