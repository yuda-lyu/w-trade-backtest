import each from 'lodash-es/each.js'
import flatten from 'lodash-es/flatten.js'
import get from 'lodash-es/get.js'
import last from 'lodash-es/last.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import getDiagBriefErr from 'wsemi/src/getDiagBriefErr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import runStrategy, { readStrategy } from './runStrategy.mjs'
import calcSummary from './calcSummary.mjs'
import buildBaseUnitNotional from './buildBaseUnitNotional.mjs'
import { parseBarTime, chkTimeRange, cmpBarTime, sortByBarTime } from './barTime.mjs'
import { parseMode, parseKeyCond } from './parseCond.mjs'
import parseSettingsNum, { getSettingsReqKeys, isGiven } from './parseSettings.mjs'


/**
 * 執行多策略回測
 *
 * 逐策略呼叫runStrategy(withSummary:false)，各單附加策略sid後合併並依timeStart之時刻排序(各策略K線之時差寫法可不同)
 * 合併摘要之起訖(timeOhlcStart、timeOhlcEnd)為未略過之各策略K線之起始最早者與結束最晚者，btDays與年化依此計；各策略K線之時間有帶時差者亦有不帶者時無從比較先後，計算摘要時reject，訊息為`invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one`
 * 以各策略settings.uIni總和為初始資金呼叫calcSummary統計合併摘要；策略之settings或settings.uIni未給(undefined或null)時以1000計(同runStrategy於settings整個未給時之預設)
 * 個別策略執行失敗(如取不到序列、mode或keyOhlc或conds未給)時略過該策略，其本金與訂單皆不計入，並列於回傳之skipped，各元素為{sid,index,message}：sid為該策略之sid(原值)，index為其於strategies之索引，message為固定訊息(如`invalid strategies[索引].keyOhlc: must be a non-empty string`)，其他錯誤為`can not run strategy (錯誤類別 錯誤碼)`(如`can not run strategy (Error ENOENT)`)，不含原始錯誤之文字；沒有略過者為空陣列；要原始錯誤時以runStrategy單獨執行該策略
 * 全部策略皆執行失敗時reject，訊息為`can not run any strategy`，各策略之失敗原因設於錯誤之skipped(形狀同回傳之skipped)
 * 各策略settings給unit({rule,buffer,units}，見calcBaseUnitQuantity與runStrategy)時各單名義依基礎單位；unit給了而無效時先於任何策略之執行即reject(不被上述個別策略之略過吞掉，以免無效之下單單位使該策略被靜默略過)，訊息為`invalid strategies[索引].settings.unit…`；未給(undefined或null)時行為不變
 * 各策略settings之數值欄(uIni、uTrade、rTakeProfit、rStopLoss、rFee，判準見runStrategy)收數字或數字字串並轉為Number，與runStrategy同一檢測函數；給了而無效時先於任何策略之執行即reject(訊息為`invalid strategies[索引].settings.uIni: must be a positive number`等)，不被上述個別策略之略過吞掉；uIni為數字字串者以轉換值計入本金
 * 計算摘要(opt.withSummary為true)時，settings內摘要所用之uTrade(給unit者除外)、rTakeProfit、rStopLoss與rFee不可未給(undefined或null)，opt.withCalcOrderProfitOrLoss為false時只有uTrade；未給時同樣先於任何策略之執行即reject，訊息同無效者(如`invalid strategies[索引].settings.rFee: must be a non-negative number`)；uIni未給者以1000計；settings整個未給(或非物件、空物件)時各欄取runStrategy之預設
 * 計算摘要時，每個執行成功之策略其K線首末兩根之time皆須為有效時間字串，任一不合即reject(訊息同calcSummary)；K線之time重複、倒序或混用帶與不帶時差者為執行失敗之策略，依上述略過並列於skipped
 * 各策略之mode給了而非'long'或'short'、conds各元素之key非有效字串(訊息為`invalid strategies[索引].conds[索引].key: must be a non-empty string`)、sym給了而非'>'或'<'、th給了而非有效數字、opr給了而非'and'或'or'時，先於任何策略之執行即reject(訊息為`invalid strategies[索引].mode: must be one of 'long', 'short'`、`invalid strategies[索引].conds[索引].sym: must be one of '>', '<'`、`invalid strategies[索引].conds[索引].th: must be a finite number`、`invalid strategies[索引].conds[索引].opr: must be one of 'and', 'or'`)，不被上述個別策略之略過吞掉
 * 合併摘要之本金為各策略settings.uIni(轉換值)之總和(不因unit改變)，最大持倉名義(uTradeAllMax)是否超過本金不檢，由呼叫端以summary自行比較
 * 各策略settings可給intervalSec(每根K線之秒數)與timeBasis(時間口徑，見runStrategy)，合併摘要依之計算；各策略之intervalSec與timeBasis須相同(未給者視為null與'open')，給了而無效或各策略不同時先於任何策略之執行即reject，訊息為`invalid strategies[索引].settings.intervalSec…`或`invalid strategies[索引].settings.timeBasis…`(不同者為`… must be the same for all strategies`)；皆未給時行為不變
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {Array} strategies 輸入策略陣列，各元素需含sid與runStrategy之strategy欄位
 * @param {Function} funGetSeries 輸入序列查詢async函數，依key回傳時間序列陣列
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.withCalcOrderProfitOrLoss=true] 輸入是否經calcOrders結算訂單布林值，非布林者用預設，預設true
 * @param {Boolean} [opt.withSummary=true] 輸入是否計算統計摘要布林值，非布林者用預設，預設true
 * @returns {Promise} 回傳Promise，resolve為{orders,summary,skipped}物件，skipped為執行失敗而略過之策略陣列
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
 * let settings = { uIni: 1000, uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 }
 * let strategies = [
 *     { sid: 's1', mode: 'long', keyOhlc: 'btc', conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }], settings },
 *     { sid: 's2', mode: 'short', keyOhlc: 'btc', conds: [{ key: 'sig', sym: '<', th: 0.5, opr: 'and' }], settings },
 * ]
 *
 * let rr = await runStrategies(ott, strategies, funGetSeries)
 * console.log(rr.orders.map((o) => `${o.sid} ${o.timeStart} ${o.mode} ${o.modeResult || 'unsettled'}`))
 * // => [
 * //   's1 2020-01-01T00:00:00 long profit',
 * //   's2 2020-01-01T04:00:00 short profit',
 * //   's1 2020-01-01T08:00:00 long loss',
 * //   's2 2020-01-01T12:00:00 short loss',
 * //   's2 2020-01-01T16:00:00 short loss',
 * //   's2 2020-01-01T20:00:00 short unsettled'
 * // ]
 * console.log(rr.summary.uIni, rr.summary.numTrade, rr.summary.rWin)
 * // => 2000 6 40.00%
 * console.log(rr.skipped)
 * // => []
 *
 */
let runStrategies = async (ott, strategies, funGetSeries, opt = {}) => {

    //rd
    let rd = getOptReader('w-trade-backtest runStrategies', opt)

    //withCalcOrderProfitOrLoss
    let withCalcOrderProfitOrLoss = rd('withCalcOrderProfitOrLoss', true, isbol, 'a boolean', 'true')

    //withSummary
    let withSummary = rd('withSummary', true, isbol, 'a boolean', 'true')

    //check mode, conds之key、sym、th與opr, 給了而無效(key缺漏亦同)於此throw(先於任何策略之執行); 理由同下列settings.unit: 誤打之方向或比較式若只由runStrategy拒絕, 會被逐策略之try/catch吞掉而使該策略被靜默略過
    //check settings.unit, 給了而無效於此throw(先於任何策略之執行); 下列逐策略之try/catch會略過失敗之策略, 若不先檢測則無效之unit使該策略被靜默略過
    //check settings.intervalSec, settings.timeBasis, 同上須先檢測, 且各策略須相同(合併摘要只能有一種口徑), bt0為合併摘要所用者
    //check settings之數值欄(uIni, uTrade, rTakeProfit, rStopLoss, rFee), 同上須先檢測(與runStrategy同一檢測函數, 各入口一致), kpUIni儲存各策略uIni之轉換值(數字字串轉為Number), 下列累加本金只用轉換值
    //reqKeys, 計算摘要所用而無預設值之數值欄, 未給即拒絕(同runStrategy); uIni除外, 未給時以1000計; settings整個未給(含非物件與空物件)者由runStrategy取預設故不檢
    let reqKeys = getSettingsReqKeys(withCalcOrderProfitOrLoss, withSummary).filter((v) => v !== 'uIni')
    let bt0 = null
    let kpUIni = {}
    each(strategies, (strategy, k) => {
        let mode = get(strategy, 'mode', null)
        if (isGiven(mode)) {
            parseMode(mode, `strategies[${k}].mode`)
        }
        let conds = get(strategy, 'conds', null)
        if (isarr(conds)) { //空陣列與未給者由readStrategy列為略過
            each(conds, (cond, i) => {
                parseKeyCond(cond, `strategies[${k}].conds`, i)
            })
        }
        let st = get(strategy, 'settings', null)
        if (!iseobj(st)) {
            st = null //非物件或空物件視同整個未給, 與runStrategy同一判準; 否則本金讀到其uIni而訂單用預設
        }
        let name = `strategies[${k}].settings`
        let unit = get(st, 'unit', null)
        if (unit !== null) {
            buildBaseUnitNotional(unit, `${name}.unit`)
        }
        let bt = parseBarTime(st, name)
        if (bt0 === null) {
            bt0 = bt
        }
        else if (bt.intervalSec !== bt0.intervalSec) {
            throw new Error(`invalid ${name}.intervalSec: must be the same for all strategies`)
        }
        else if (bt.timeBasis !== bt0.timeBasis) {
            throw new Error(`invalid ${name}.timeBasis: must be the same for all strategies`)
        }
        let uIni = parseSettingsNum(st, name, { skipUTrade: unit !== null, reqKeys: st !== null ? reqKeys : [] }).uIni
        kpUIni[k] = isGiven(uIni) ? uIni : 1000 //未給時以1000計, 同runStrategy於settings整個未給時之預設
    })

    //uIniAll, ordersAll, skipped
    let uIniAll = 0
    let ordersAll = []
    let skipped = []
    let ranges = [] //各策略之K線起訖時間
    await pmSeries(strategies, async(strategy, k) => {

        //sid
        let sid

        //有些策略因為時間點無參數故無法計算, 代表無法下單, 故略過並記入skipped
        try {
            sid = get(strategy, 'sid')

            //check mode, keyOhlc, conds, 先於執行檢測以取得固定訊息
            let { msg } = readStrategy(strategy, `strategies[${k}]`)
            if (msg) {
                skipped.push({ sid, index: k, message: msg })
                return
            }

            //runStrategy
            let r = await runStrategy(ott, strategy, funGetSeries, { withCalcOrderProfitOrLoss, withSummary: false })

            //累加初始金額(本金)
            uIniAll += kpUIni[k]

            //push
            ranges.push({ timeOhlcStart: get(r, 'summary.timeOhlcStart', ''), timeOhlcEnd: get(r, 'summary.timeOhlcEnd', '') })

            //add sid, push
            if (size(r.orders) >= 1) {

                //各單額外儲存策略sid
                r.orders = map(r.orders, (o) => {
                    o.sid = sid
                    return o
                })

                //push
                ordersAll.push(r.orders)

            }

        }
        catch (err) {
            //原始錯誤之文字可含使用端之值(如funGetSeries所拋之訊息), 只取錯誤類別與錯誤碼
            skipped.push({ sid, index: k, message: `can not run strategy ${getDiagBriefErr(err, { format: 'text' })}` })
        }

    })
    ordersAll = flatten(ordersAll)
    // console.log('ordersAll', ordersAll)

    //sortByBarTime
    if (size(ordersAll) >= 2) {
        ordersAll = sortByBarTime(ordersAll, 'timeStart')
    }
    // console.log('size(ordersAll)', size(ordersAll))

    //check, 全部策略皆失敗時無任何結果可合併, 附上各策略之失敗原因供呼叫端查看
    if (size(skipped) > 0 && size(skipped) === size(strategies)) {
        throw Object.assign(new Error('can not run any strategy'), { skipped })
    }

    //check, 逐一檢測各策略之起訖時間: 只檢最後一個時, 其他策略之無效時間會併入摘要而不報錯; 沒有任何策略者以未給計
    each(size(ranges) > 0 ? ranges : [{}], (v) => {
        if (!isestr(v.timeOhlcStart)) {
            throw new Error(`invalid timeOhlcStart: must be a non-empty string`)
        }
        if (!isestr(v.timeOhlcEnd)) {
            throw new Error(`invalid timeOhlcEnd: must be a non-empty string`)
        }
        if (withSummary) {
            chkTimeRange(v.timeOhlcStart, v.timeOhlcEnd)
        }
    })

    //timeOhlcStart, timeOhlcEnd, 各策略K線之起始最早者與結束最晚者(只取其一時, 其他策略之訂單會落在合併摘要之起訖之外而使回測天數與年化失真); 時刻相同而寫法不同者取最後一個策略之寫法, 最後一個策略不在其中時取先給者
    let { timeOhlcStart, timeOhlcEnd } = last(ranges)
    each(ranges, (v) => {
        if (withSummary) {
            chkTimeRange(timeOhlcStart, v.timeOhlcEnd) //各策略之K線有帶時差者亦有不帶者時無從比較先後
        }
        if (cmpBarTime(v.timeOhlcStart, timeOhlcStart) < 0) {
            timeOhlcStart = v.timeOhlcStart
        }
        if (cmpBarTime(v.timeOhlcEnd, timeOhlcEnd) > 0) {
            timeOhlcEnd = v.timeOhlcEnd
        }
    })

    //summary
    let summary = {
        timeTest: ott().format('YYYY-MM-DDTHH:mm:ssZ'),
        timeOhlcStart,
        timeOhlcEnd,
    }

    //withSummary
    if (withSummary) {
        summary = await calcSummary(ott, uIniAll, ordersAll, timeOhlcStart, timeOhlcEnd, bt0 !== null ? bt0 : {})
    }

    //rr
    let rr = {
        orders: ordersAll,
        summary,
        skipped,
    }

    return rr
}

export default runStrategies

