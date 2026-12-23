import path from 'path'
import each from 'lodash-es/each.js'
import find from 'lodash-es/find.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import max from 'lodash-es/max.js'
import min from 'lodash-es/min.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import calcSummary from './calcSummary.mjs'
import { genReportHtml } from './genReportCore.mjs'
import { parseBarTime } from './barTime.mjs'
import { isGiven, readNumOpt } from './parseSettings.mjs'
import { writeText, toJson } from './writeOutput.mjs'


/**
 * 由orders.json產製績效html報表
 *
 * 讀取orders.json(已結算訂單陣列)後，經calcSummary統計摘要，再以genReportCore之同一模板產出html報表
 * 訂單須為已結算形(含uProfitOrLoss、uEquity等欄位)，未結算單(timeEnd為空)仍可計算，計入summary.numTradeUnsettled
 * opt.intervalSec與opt.timeBasis原樣交給calcSummary(timeBasis為'span'時dayHold、btDays及其衍生欄位改依每根時長計；btDays計至timeOhlcEnd加opt.intervalSec，未給opt.timeOhlcEnd時其推得值為最晚出場棒之開盤時刻，未平倉單取其進場棒之開盤時刻)；未給或'open'時不變，只給opt.intervalSec亦不變
 * opt.fpOut為寫入目標，未給(undefined或null)為與orders.json同資料夾之report.html；給了而非有效檔案路徑(wsemi chkPath，含空字串與純空白)時reject而不改用預設，且先於讀取orders.json與寫檔；任一檔案寫出失敗時reject，訊息為`invalid opt.fpOut: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * opt.uIni須為正數，收數字或數字字串並轉為Number(其後只用轉換值)；未給由訂單推回；給了而無效時reject而不改用推回值，訊息為`invalid opt.uIni: must be a positive number`
 * fpOrders非有效路徑或非檔案時reject(訊息為`invalid fpOrders: must be an existing file`)、內容非有效陣列時reject(訊息為`invalid fpOrders: must be a JSON file with a non-empty array of orders`)；opt.intervalSec給了而非60之倍數之正整數或大於31536000(數字或整數字串)、opt.timeBasis給了而非'open'或'span'、timeBasis為'span'而未給opt.intervalSec時reject，且先於讀取orders.json與寫檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {String} fpOrders 輸入orders.json檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.fpOut=null] 輸入輸出html檔案路徑字串，預設為與orders.json同資料夾之report.html
 * @param {String} [opt.name=''] 輸入報表標題字串，預設為orders.json所在資料夾名
 * @param {Number|String} [opt.uIni=null] 輸入初始資金正數或數字字串，預設由首筆已結算單推回(uEquity - uCumuProfitOrLoss)，推不出則為1000
 * @param {String} [opt.timeOhlcStart=''] 輸入摘要統計起始秒時間字串，影響btDays與年化，預設由訂單最早timeStart推得，注意訂單起訖僅為「有單的範圍」，若實際回測窗較寬(頭尾無單)年化會被高估，建議明給
 * @param {String} [opt.timeOhlcEnd=''] 輸入摘要統計結束秒時間字串，預設由訂單最晚timeEnd(未平倉單取timeStart)推得
 * @param {Boolean} [opt.withWriteSummary=false] 輸入是否同時輸出summary.json(與fpOut同資料夾)布林值，非布林者用預設，預設false
 * @param {Number|String} [opt.intervalSec=null] 輸入每根K線之秒數，60之倍數之正整數且不大於31536000(如4hr為14400、1day為86400)，預設null(未給)
 * @param {String} [opt.timeBasis='open'] 輸入時間口徑字串，'open'為以K線開盤時刻標籤計，'span'為計入每根K線之時距(須給opt.intervalSec)，預設'open'
 * @returns {Promise} 回傳Promise，resolve為物件，內含orders(訂單陣列)、summary(摘要物件)、fpOut(輸出html路徑)欄位
 * @example
 *
 * import fs from 'fs'
 *
 * //orders為已結算訂單陣列(如runStrategy、runStrategies或closeAndSummaryOrders產出)
 * let orders = [{
 *     mode: 'long',
 *     timeStart: '2020-01-01T00:00:00',
 *     priceStart: 100,
 *     uTrade: 100,
 *     priceTakeProfit: 105,
 *     priceStopLoss: 97,
 *     timeEnd: '2020-01-01T04:00:00',
 *     priceEnd: 105,
 *     modeResult: 'profit',
 *     uFee: 0.05,
 *     uProfitOrLoss: 4.9,
 *     rProfitOrLoss: 0.049,
 *     uCumuProfitOrLoss: 4.9,
 *     uEquity: 1004.9,
 * }]
 *
 * fs.mkdirSync('./result', { recursive: true })
 * fs.writeFileSync('./result/orders.json', JSON.stringify(orders), 'utf8')
 *
 * let r = await genReport(ott, './result/orders.json', { name: '示範策略', uIni: 1000 })
 * console.log(r.summary.numTrade, r.summary.rWin, r.summary.uEquityFinal)
 * // => 1 100.00% 1004.9
 * console.log(fs.readdirSync('./result'))
 * // => [ 'orders.json', 'report.html' ]
 *
 */
let genReport = async (ott, fpOrders, opt = {}) => {

    //check
    let msgPath = chkPath(fpOrders, 'fpOrders')
    if (msgPath) {
        throw new Error(msgPath)
    }
    if (!fsIsFile(fpOrders)) {
        throw new Error(`invalid fpOrders: must be an existing file`)
    }

    //bt, 每根時長與時間口徑, 給了而無效於此throw(先於讀取orders.json與寫檔)
    let bt = parseBarTime(opt, 'opt')

    //rd
    let rd = getOptReader('w-trade-backtest genReport', opt)

    //fpOut, 寫入目標, 給了而無效即拒絕, 不改用預設(先於讀取orders.json與寫檔)
    let fpOut = rd.strictPath('fpOut', null, { nonBlank: true, file: true })
    if (fpOut === null) {
        fpOut = path.resolve(path.dirname(fpOrders), 'report.html')
    }

    //uIni, 給了而無效即拒絕, 數字字串轉為Number(以原字串累加時為字串相接)
    let uIni = readNumOpt(rd, 'uIni', null, 'p')

    //withWriteSummary
    let withWriteSummary = rd('withWriteSummary', false, isbol, 'a boolean', 'false')

    //orders, fsReadJson回傳{success}或{error}, 讀取或解析失敗時取不到success
    let orders = get(fsReadJson(fpOrders), 'success', null)
    if (!isearr(orders)) {
        throw new Error(`invalid fpOrders: must be a JSON file with a non-empty array of orders`)
    }

    //name
    let name = get(opt, 'name', '')
    if (!isestr(name)) {
        name = path.basename(path.dirname(path.resolve(fpOrders)))
    }

    //uIni, 未給則由首筆已結算單推回(calcOrders 定義 uEquity = uIni + uCumuProfitOrLoss)
    if (!isGiven(uIni)) {
        let o = find(orders, (o) => isnum(o.uEquity) && isnum(o.uCumuProfitOrLoss))
        uIni = o ? o.uEquity - o.uCumuProfitOrLoss : 1000
    }

    //timeOhlcStart, timeOhlcEnd, 未給則由訂單起訖推得
    let timeOhlcStart = get(opt, 'timeOhlcStart', '')
    if (!isestr(timeOhlcStart)) {
        timeOhlcStart = min(map(orders, 'timeStart'))
    }
    let timeOhlcEnd = get(opt, 'timeOhlcEnd', '')
    if (!isestr(timeOhlcEnd)) {
        timeOhlcEnd = max(map(orders, (o) => isestr(o.timeEnd) ? o.timeEnd : o.timeStart))
    }

    //calcSummary
    let summary = await calcSummary(ott, uIni, orders, timeOhlcStart, timeOhlcEnd, bt)

    //files, 各輸出檔之路徑與內容, 先全部產生完成(含序列化)才開始寫檔
    let files = []
    if (withWriteSummary) {
        files.push({ fp: path.resolve(path.dirname(fpOut), 'summary.json'), text: toJson({ name, summary }, 'fpOrders', true) })
    }
    files.push({ fp: fpOut, text: genReportHtml({ name, orders, summary }, { orders: 'fpOrders', summary: 'fpOrders' }) })

    //writeText
    each(files, (f) => {
        writeText(f.fp, f.text, 'opt.fpOut')
    })

    return { orders, summary, fpOut }
}


export default genReport
