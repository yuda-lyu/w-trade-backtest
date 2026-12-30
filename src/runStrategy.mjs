import each from 'lodash-es/each.js'
import first from 'lodash-es/first.js'
import get from 'lodash-es/get.js'
import last from 'lodash-es/last.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import arrSort from 'wsemi/src/arrSort.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isarr1 from 'wsemi/src/isarr1.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import calcOrders from './calcOrders.mjs'
import calcOrdersRatio from './calcOrdersRatio.mjs'
import calcOrdersSummary from './calcOrdersSummary.mjs'
import buildBaseUnitNotional from './buildBaseUnitNotional.mjs'
import { parseBarTime, chkOhlcTime, buildAlignBarTime } from './barTime.mjs'
import { chkMode, parseKeyCond } from './parseCond.mjs'
import parseSettingsNum, { getSettingsReqKeys } from './parseSettings.mjs'
import toNum from './toNum.mjs'


/**
 * 讀取並檢測策略之mode、keyOhlc與conds(內部用, 不入聚合入口與文件)
 *
 * 供runStrategy拒收，與runStrategies於略過個別策略時取得固定訊息，使兩處判準一致；conds各元素之key、sym、th與opr另由parseKeyCond檢測
 *
 * @function
 * @param {*} strategy 輸入策略物件
 * @param {String} name 輸入錯誤訊息所用之名稱字串
 * @returns {Object} 回傳物件，內含msg(錯誤訊息字串，不含輸入值，無誤為空字串)、mode、keyOhlc與conds欄位
 * @example
 *
 * console.log(readStrategy({ mode: 'long', conds: [{ key: 'sig' }] }, 'strategy').msg)
 * // => invalid strategy.keyOhlc: must be a non-empty string
 *
 */
let readStrategy = (strategy, name) => {
    let mode = get(strategy, 'mode', '')
    let keyOhlc = get(strategy, 'keyOhlc', '')
    let conds = get(strategy, 'conds', [])
    let msg = chkMode(mode, `${name}.mode`)
    if (!msg && !isestr(keyOhlc)) {
        msg = `invalid ${name}.keyOhlc: must be a non-empty string`
    }
    if (!msg && !isarr1(conds)) { //不以isearr判斷(單一空元素如[{}]亦回false), 各元素另由parseKeyCond逐一檢測
        msg = `invalid ${name}.conds: must be a non-empty array`
    }
    return { msg, mode, keyOhlc, conds }
}


/**
 * 執行單一策略回測
 *
 * 於各時間點以conds判斷觸發下單(各條件以sym與th比較該key序列之param值，opr為'and'須全真、'or'至少一真)
 * conds各元素之sym未給(undefined)為'>'，給了須為'>'或'<'；th未給(undefined或null)為0，給了須為有效數字(數字或數字字串，數字字串轉為Number後比較)；opr未給(undefined或null)為'and'，給了須為'and'或'or'；其餘reject，訊息為`invalid strategy.conds[索引].sym: must be one of '>', '<'`、`invalid strategy.conds[索引].th: must be a finite number`或`invalid strategy.conds[索引].opr: must be one of 'and', 'or'`
 * 觸發時以該K棒Close下單，並依settings計算止盈止損價格，再經calcOrders結算與calcOrdersRatio、calcOrdersSummary統計
 * conds各元素之key須為有效字串，否則reject，訊息為`invalid strategy.conds[索引].key: must be a non-empty string`
 * 僅於全部conds序列皆有之共同時間點判斷觸發；序列與K線之時間以時刻對應(時差寫法可不同；一帶一不帶時差者無從得知時刻，不對應)，訂單之timeStart為K線之寫法；同一序列有重複時間點(含同一時刻之不同寫法)者取最後一筆，且只算該序列有此時間點；時間點存在而param為缺值(null、undefined、空字串與其他不能轉為有限數者；數字字串不是缺值)時該條件不成立(大於與小於皆同)，其餘條件照常判斷
 * 觸發棒之Close為缺值者無成交價，不進場；High或Low為缺值者，用到該值之止盈或止損視為未觸發，另一側照常(見calcOrders)；Open不使用
 * K線之time重複或倒序(訊息為`invalid series of strategy.keyOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid series of strategy.keyOhlc: times must be all with or all without a time offset`)、首末兩根以外任一根之time非有效時間字串(訊息為`invalid series of strategy.keyOhlc[索引].time: must be a time string`)時reject且先於任何進場；觸發棒之Close為0或負數而結算訂單或給settings.unit時reject，訊息為`invalid orders[索引].priceStart: must be a positive number`(索引為該單於訂單陣列之位置)
 * 計算摘要時，K線首末兩根之time須為有效時間字串，否則reject(見calcSummary)
 * settings給unit({rule,buffer,units}，見calcBaseUnitQuantity)時，各單之uTrade改為依基礎單位之名義(units×q0(進場價)×進場價，不使用settings.uTrade)、uFee為rFee×該單uTrade，其餘算式不變；未給(undefined或null)unit時行為與輸出不變
 * settings給intervalSec(每根K線之秒數)與timeBasis(時間口徑)時交給calcOrdersRatio與calcOrdersSummary：timeBasis為'span'(須同時給intervalSec)時dayHold為進場棒收盤至出場棒收盤之時長(日，無條件進位，至少1日)、btDays計至末根收盤，rProfitOrLossDay、rSharpe、btYears、年化與等效年化隨之改變；未給或'open'時行為與輸出不變，只給intervalSec亦不變；摘要不回寫此二選項；不檢查intervalSec與K線之實際間距(不符時'span'之btDays失真)
 * settings之數值欄(uIni、uTrade、rTakeProfit、rStopLoss為正數，rFee為非負數)收數字或數字字串(去頭尾空白後轉換，同unit之慣例)，通過即轉為Number且其後只用轉換值(給數字字串與給數字之訂單與摘要逐位相同，不再以原字串運算而使摘要靜默失真)；給了(非undefined與null)而無效即reject、不改用預設(訊息如`invalid settings.uIni: must be a positive number`，不含輸入值)；數值之0(正數欄)、負數、Infinity與NaN亦為無效(先前不檢而靜默產生失真之摘要)；settings給unit時不使用uTrade，不檢
 * 計算摘要(opt.withSummary為true)時，settings內摘要所用之數值欄皆不可未給(undefined或null)：uIni、uTrade(給unit者除外)、rTakeProfit、rStopLoss與rFee，opt.withCalcOrderProfitOrLoss為false時只有uIni與uTrade；未給即reject，訊息同無效者(如`invalid settings.rFee: must be a non-negative number`)，不再產出數值為NaN之摘要；opt.withSummary為false時不檢，未給之欄以undefined運算；settings整個未給(或非物件、空物件)時各欄取預設(uIni 1000、uTrade 1、rTakeProfit 0.05、rStopLoss 0.03、rFee 0.0005)
 * strategy.mode非'long'或'short'(訊息為`invalid strategy.mode: must be one of 'long', 'short'`)、keyOhlc非有效字串(訊息為`invalid strategy.keyOhlc: must be a non-empty string`)、conds非有效陣列(訊息為`invalid strategy.conds: must be a non-empty array`)或含無效之key、sym、th、opr、funGetSeries非函數(訊息為`invalid funGetSeries: must be a function`)、settings.unit給了而無效(不是物件、rule之stepSize與minQty與minNotional非正數、buffer非非負數、units非正整數，數字字串視同數字)、settings之數值欄給了而無效或計算摘要所需者未給、settings.intervalSec給了而非60之倍數之正整數或大於31536000(數字或整數字串)、settings.timeBasis給了而非'open'或'span'、timeBasis為'span'而未給intervalSec時reject，且先於任何進場與讀取數據；最大持倉名義(uTradeAllMax)是否超過settings.uIni不檢，由呼叫端以summary自行比較
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {Object} strategy 輸入策略物件，需含mode('long'或'short')、keyOhlc(K線序列key字串)、conds(條件陣列，各元素為{key,sym,th,opr}，opr為'and'或'or')、settings({uIni,uTrade,rTakeProfit,rStopLoss,rFee}，可另含unit、intervalSec與timeBasis；整個未給時取預設)欄位
 * @param {Function} funGetSeries 輸入序列查詢async函數，依key回傳時間序列陣列
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.withCalcOrderProfitOrLoss=true] 輸入是否經calcOrders結算訂單布林值，非布林者用預設，預設true
 * @param {Boolean} [opt.withSummary=true] 輸入是否計算統計摘要布林值，非布林者用預設，預設true
 * @returns {Promise} 回傳Promise，resolve為{orders,summary}物件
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
 * let arrSig = [
 *     { time: '2020-01-01T00:00:00', param: 1 },
 *     { time: '2020-01-01T04:00:00', param: 0 },
 *     { time: '2020-01-01T08:00:00', param: 1 },
 *     { time: '2020-01-01T12:00:00', param: 0 },
 *     { time: '2020-01-01T16:00:00', param: 0 },
 *     { time: '2020-01-01T20:00:00', param: 0 },
 * ]
 *
 * let funGetSeries = async (key) => {
 *     if (key === 'btc') {
 *         return arrOhlc
 *     }
 *     if (key === 'sig') {
 *         return arrSig
 *     }
 *     throw new Error(`invalid key[${key}]`)
 * }
 *
 * let strategy = {
 *     mode: 'long',
 *     keyOhlc: 'btc',
 *     conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }],
 *     settings: { uIni: 1000, uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 },
 * }
 *
 * let r = await runStrategy(ott, strategy, funGetSeries)
 * console.log(r.orders.map((o) => `${o.timeStart} ${o.mode} ${o.priceStart}->${o.priceEnd} ${o.modeResult}`))
 * // => [
 * //   '2020-01-01T00:00:00 long 100->105 profit',
 * //   '2020-01-01T08:00:00 long 103->99.91 loss'
 * // ]
 * console.log(r.summary.numTrade, r.summary.rWin, r.summary.uEquityFinal)
 * // => 2 50.00% 1001.8
 *
 */
let runStrategy = async(ott, strategy, funGetSeries, opt = {}) => {

    //mode, keyOhlc, conds
    let { msg, mode, keyOhlc, conds } = readStrategy(strategy, 'strategy')
    if (msg) {
        throw new Error(msg)
    }

    //cs, 各條件之比較方向、門檻與組合方式, 給了而無效或缺key者於此throw(先於讀取數據與任何進場)
    let cs = map(conds, (cond, i) => parseKeyCond(cond, 'strategy.conds', i))

    //nps
    let nps = size(conds)
    // console.log('nps', nps)

    //st
    let st = get(strategy, 'settings', {})
    if (!iseobj(st)) {
        st = {
            uIni: 1000, //初始資金(USDT)
            uTrade: 1, //每次下單金額(USDT)
            rTakeProfit: 0.05, //止盈
            rStopLoss: 0.03, //止損
            rFee: 0.0005, //手續費
        }
    }
    // console.log('st', st)

    //check
    if (!isfun(funGetSeries)) {
        throw new Error(`invalid funGetSeries: must be a function`)
    }

    //bu, 依基礎單位定每單名義(settings.unit), 未給(undefined或null)為null, 給了而無效於此throw(先於任何進場)
    let unit = get(st, 'unit', null)
    let bu = unit !== null ? buildBaseUnitNotional(unit, 'settings.unit') : null

    //bt, 每根時長與時間口徑(settings.intervalSec, settings.timeBasis), 給了而無效於此throw(先於任何進場)
    let bt = parseBarTime(st, 'settings')

    //rd
    let rd = getOptReader('w-trade-backtest runStrategy', opt)

    //withCalcOrderProfitOrLoss
    let withCalcOrderProfitOrLoss = rd('withCalcOrderProfitOrLoss', true, isbol, 'a boolean', 'true')

    //withSummary
    let withSummary = rd('withSummary', true, isbol, 'a boolean', 'true')

    //reqKeys, 計算摘要所用而無預設值之數值欄, 未給即拒收(settings整個未給者已取預設); 不計算摘要時不使用故不檢
    let reqKeys = getSettingsReqKeys(withCalcOrderProfitOrLoss, withSummary)

    //ps, settings之數值欄(uIni, uTrade, rTakeProfit, rStopLoss, rFee)之檢測與轉型, 給了而無效於此throw(先於任何進場), 通過即轉為Number且其後只用轉換值(數字字串與數字結果逐位相同); 未給(undefined或null)而不在reqKeys者維持原值; 給settings.unit時uTrade不使用故不檢
    let ps = parseSettingsNum(st, 'settings', { skipUTrade: bu !== null, reqKeys })

    //arrOhlc
    let arrOhlc = await funGetSeries(keyOhlc)
    // console.log('arrOhlc', arrOhlc, last(arrOhlc))

    //check, K線須依時間嚴格遞增且中段各根之time須有效(先於取各條件序列與任何進場); 首末兩根為回測起訖, 由計算摘要時之起訖檢查拒絕
    chkOhlcTime(arrOhlc, 'series of strategy.keyOhlc', 'mid')

    //alignTime, 將因子序列之時間對位至K線(同一時刻而時差寫法不同者改為K線之寫法), 其後皆以K線之時間為鍵
    let alignTime = buildAlignBarTime(map(arrOhlc, 'time'))

    //因conds需要各時間點都有值才能做交集判斷, 所以須提取各conds所需數據且皆為同起訖時間之長度
    let kpTimeNum = {} //儲存各數據之全部數據時間, 值為有該時間之條件數(同一條件之序列內重複之時間只計1次, 否則重複列會替缺該時間之另一條件充數), 等同於條件數者為全部數據皆有之時間
    let kpArrParams = new Map() //儲存各數據, 鍵為cond.key(外部值, 故用Map: 以物件儲存時'constructor'等原型鏈上之名稱會被視為已有而把數據寫到全域物件上)
    await pmSeries(conds, async (p) => {

        //arr
        let arr = await funGetSeries(p.key)
        // console.log('arr', arr)

        //default
        if (!kpArrParams.has(p.key)) {
            kpArrParams.set(p.key, {})
        }
        let kpParam = kpArrParams.get(p.key)

        //tsSeen, 本條件之序列已計入之時間
        let tsSeen = new Set()

        //save
        each(arr, (v) => {
            //v.time
            //v.param

            //time
            let time = alignTime(v.time)

            //save param, 重複之時間取最後一筆(同快速評估)
            kpParam[time] = v.param

            //check
            if (tsSeen.has(time)) {
                return true //跳出換下一個
            }
            tsSeen.add(time)

            //default
            if (!haskey(kpTimeNum, time)) {
                kpTimeNum[time] = 0
            }

            //add 1
            kpTimeNum[time] += 1

        })
        // console.log('kpArrParams', kpArrParams)
        // console.log('kpTimeNum', kpTimeNum)

    })

    //timeEff, 各數據皆有共同之數據時間, 為有效時間陣列
    let timeEff = []
    if (true) {
        each(kpTimeNum, (n, time) => {
            if (n === nps) {
                timeEff.push(time)
            }
        })
        timeEff = arrSort(timeEff)
        // console.log('timeEff', timeEff)
    }

    //kpTimeEff, 轉為字典物件用於後續判斷
    let kpTimeEff = {}
    if (true) {
        each(timeEff, (time) => {
            kpTimeEff[time] = true
        })
    }

    //timeOhlcStart, timeOhlcEnd
    let timeOhlcStart = get(first(arrOhlc), 'time', '')
    let timeOhlcEnd = get(last(arrOhlc), 'time', '')
    // console.log('timeOhlcStart', timeOhlcStart)
    // console.log('timeOhlcEnd', timeOhlcEnd)

    //orders
    let orders = []
    await pmSeries(arrOhlc, async(v) => {
        // console.log('v', v)

        //time
        let time = get(v, 'time')
        // console.log('time', time)

        //check
        if (!haskey(kpTimeEff, time)) {
            return true //跳出換下一個
        }
        // console.log('time', time)

        //bTrigger
        let bTrigger = true
        if (true) {

            //bs
            let bs = []
            each(conds, (cond, kcond) => {

                //y, 儲存值, 缺值(null、空字串等不能轉為有限數者)為NaN, 其大於與小於皆不成立
                let y = toNum(kpArrParams.get(cond.key)[time])
                // console.log(time, cond.key, 'y', y)

                //gt, th, isOr, 已檢測與轉型
                let { gt, th, isOr } = cs[kcond]
                // console.log(time, cond.key, 'gt', gt, 'th', th, 'isOr', isOr)

                //push
                bs.push({
                    isOr,
                    b: gt ? y > th : y < th,
                })

            })

            //依各 cond 的 opr 分組合成 bTrigger:
            //  'and' 組 → 全部須為 true(必要條件); 'or' 組 → 至少一個 true(選擇條件, 無 or 組則不約束)
            //  bTrigger = (所有 and 條件皆真) AND (任一 or 條件為真 或 根本沒有 or 條件)
            let okAnd = bs.filter((v) => !v.isOr).every((v) => v.b) //空 and 組 → every 回 true(無約束)
            let bsOr = bs.filter((v) => v.isOr)
            let okOr = bsOr.length === 0 || bsOr.some((v) => v.b) //沒有 or 條件 → 不約束; 有則至少一個須真
            bTrigger = okAnd && okOr

        }

        //check, 該棒Close為缺值者無成交價, 不進場(若照算則止盈止損價為0, 會以0成交)
        if (bTrigger && Number.isNaN(toNum(v.Close))) {
            return true //跳出換下一個
        }

        let bLong = false
        let bShort = false
        if (bTrigger) {
            if (mode === 'long') {
                bLong = true
            }
            else { //'short'
                bShort = true
            }
        }

        //uTrade, 下單金額(USDT), 給settings.unit時為該單依基礎單位之名義
        let uTrade = ps.uTrade
        if ((bLong || bShort) && bu !== null) {

            //check, 進場價非正數者無從計算名義, 與calcOrders之拒收同一訊息與索引(未給unit者由其拒收); 先於計算名義(其對此種價格另有訊息)
            if (toNum(v.Close) <= 0) {
                throw new Error(`invalid orders[${orders.length}].priceStart: must be a positive number`)
            }

            uTrade = bu.getNotional(v.Close)
        }

        if (bLong) { //做多
            // console.log('long...', time, v.Close)
            let o = {
                mode: 'long',
                timeStart: time, //下單買入時所屬k棒時間
                priceStart: v.Close, //單買入時Close價格
                uTrade, //下單金額(USDT)
                rTakeProfit: ps.rTakeProfit, //下單設定止盈比例
                priceTakeProfit: (1 + ps.rTakeProfit) * v.Close, //下單設定止盈價格(USDT)
                rStopLoss: ps.rStopLoss, //下單設定止損比例
                priceStopLoss: (1 - ps.rStopLoss) * v.Close, //下單設定止損價格(USDT)
                timeEnd: '', //賣出時所屬k棒時間, 待最後結算更新
                priceEnd: '', //賣出時Close價格, 待最後結算更新
                modeResult: '', //交易結果, 止盈(takeProfit)或止損(stopLoss), 待最後結算更新
                rFee: ps.rFee, //手續費比例
                uFee: ps.rFee * uTrade, //交易手續費(USDT)
                uProfitOrLoss: '', //盈虧金額(USDT), 含手續費, 待最後結算更新
                rProfitOrLoss: '', //盈虧比例, 待最後結算更新
                uCumuProfitOrLoss: '', //累計盈虧金額(USDT), 含手續費, 待最後結算更新
                rCumuProfitOrLoss: '', //累計盈虧比例(%), 待最後結算更新
                uEquity: '', //當前權益金額(USDT), 待最後結算更新
                uTradeAll: '', //當前持倉金額(USDT), 待最後結算更新
                rTradeAll: '', //當前持倉金額佔比(%), 待最後結算更新
            }
            orders.push(o)
        }
        else if (bShort) { //做空
            // console.log('short...', time, v.Close)
            let o = {
                mode: 'short',
                timeStart: time, //賣出時所屬k棒時間
                priceStart: v.Close, //賣出時Close價格
                uTrade, //下單金額(USDT)
                rTakeProfit: ps.rTakeProfit, //止盈
                priceTakeProfit: (1 - ps.rTakeProfit) * v.Close, //止盈價格(USDT)
                rStopLoss: ps.rStopLoss, //止損
                priceStopLoss: (1 + ps.rStopLoss) * v.Close, //止損價格(USDT)
                timeEnd: '', //買入時所屬k棒時間, 待最後結算更新
                priceEnd: '', //買入時Close價格, 待最後結算更新
                modeResult: '', //交易結果, 止盈(takeProfit)或止損(stopLoss), 待最後結算更新
                rFee: ps.rFee, //手續費比例
                uFee: ps.rFee * uTrade, //交易手續費(USDT)
                uProfitOrLoss: '', //盈虧金額(USDT), 含手續費, 待最後結算更新
                rProfitOrLoss: '', //盈虧比例, 待最後結算更新
                uCumuProfitOrLoss: '', //累計盈虧金額(USDT), 含手續費, 待最後結算更新
                rCumuProfitOrLoss: '', //累計盈虧比例(%), 待最後結算更新
                uEquity: '', //當前權益金額(USDT), 待最後結算更新
                uTradeAll: '', //當前持倉金額(USDT), 待最後結算更新
                rTradeAll: '', //當前持倉金額佔比(%), 待最後結算更新
            }
            orders.push(o)
        }

    })
    // console.log('orders', orders)
    // console.log('size(orders)', size(orders))

    //withCalcOrderProfitOrLoss
    if (withCalcOrderProfitOrLoss) {
        orders = await calcOrders(arrOhlc, orders, { uIni: ps.uIni })
        // console.log('orders', orders)
    }

    //summary
    let summary = {
        timeTest: ott().format('YYYY-MM-DDTHH:mm:ssZ'),
        timeOhlcStart,
        timeOhlcEnd,
        uIni: get(ps, 'uIni', ''), //額外提取uIni儲存至summary, 其他參數須依照單策略或多策略自行再添加
    }

    //withSummary
    if (withSummary) {

        //計算各單持倉天數, 等效日盈虧比例
        orders = calcOrdersRatio(ott, orders, bt)

        //評分計算
        let _summary = calcOrdersSummary(ps.uIni, orders, timeOhlcStart, timeOhlcEnd, bt)

        //merge
        summary = {
            ...summary,
            ..._summary,
        }

    }

    //r
    let r = {
        orders,
        summary,
    }
    // console.log('r', r)

    return r
}


export { readStrategy }
export default runStrategy
