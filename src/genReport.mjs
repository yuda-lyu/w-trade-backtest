import path from 'path'
import each from 'lodash-es/each.js'
import filter from 'lodash-es/filter.js'
import find from 'lodash-es/find.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import reduce from 'lodash-es/reduce.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import calcSummary from './calcSummary.mjs'
import { genReportHtml, isTemplateFile } from './genReportCore.mjs'
import { parseBarTime, isBarTime, chkTimeRange, cmpBarTime } from './barTime.mjs'
import { isGiven, readNumOpt } from './parseSettings.mjs'
import { writeText, toJson, isSameFile } from './writeOutput.mjs'


//pickTime, 取時間陣列中最早(sign為-1)或最晚(sign為1)者, 略過非有效字串者; 皆無時回傳undefined
let pickTime = (ts, sign) => {
    return reduce(filter(ts, isestr), (r, t) => (r === undefined || cmpBarTime(t, r) === sign ? t : r), undefined)
}


/**
 * 由orders.json產製績效html報表
 *
 * 讀取orders.json(已結算訂單陣列)後，經calcSummary統計摘要，再以genReportCore之同一模板產出html報表
 * 訂單須為已結算形(含uProfitOrLoss、uEquity等欄位)，未結算單(timeEnd為空)仍可計算，計入summary.numTradeUnsettled
 * opt.timeOhlcStart、opt.timeOhlcEnd給了須為有效時間字串(判準同calcSummary)，否則reject且先於讀取orders.json與寫檔、不改用推得值，訊息為`invalid opt.timeOhlcStart: must be a time string`或opt.timeOhlcEnd；未給(undefined、null或空字串)由訂單推得(以時刻比較取最早與最晚者)；兩者一帶一不帶時差時依calcSummary之訊息reject，兩者皆明給者先於讀取orders.json
 * opt.intervalSec與opt.timeBasis原樣交給calcSummary(timeBasis為'span'時dayHold、btDays及其衍生欄位改依每根時長計；btDays計至timeOhlcEnd加opt.intervalSec，未給opt.timeOhlcEnd時其推得值為最晚出場棒之開盤時刻，未平倉單取其進場棒之開盤時刻)；未給或'open'時不變，只給opt.intervalSec亦不變
 * opt.fpOut為寫入目標，未給(undefined或null)為與orders.json同資料夾之report.html；給了而非有效檔案路徑(wsemi chkPath，含空字串與純空白)時reject而不改用預設，且先於讀取orders.json與寫檔；寫入目標不得覆寫輸入之fpOrders，亦不得互相覆寫，以檔案身分判斷(相對路徑、大小寫、硬連結等同一檔之他種寫法亦然)，否則同樣於讀取與寫檔之前reject：opt.fpOut(含未給時之預設位置)即為fpOrders者訊息為`invalid opt.fpOut: must be a file other than fpOrders`，opt.fpOut即為本套件之報告模板者訊息為`invalid opt.fpOut: must be a file other than the template files of w-trade-backtest`，opt.withWriteSummary為true而opt.fpOut即為同時輸出之summary.json者訊息為`invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true`，該summary.json即為fpOrders者訊息為`invalid opt.withWriteSummary: must be false when fpOrders is the summary.json in the folder of opt.fpOut`；任一檔案寫出失敗時reject，訊息為`invalid opt.fpOut: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * opt.fpOut為相對路徑者於呼叫時即依當時之工作目錄解析，回傳之fpOut為所給之寫法
 * opt.uIni須為正數，收數字或數字字串並轉為Number(其後只用轉換值)；未給由訂單推回；給了而無效時reject而不改用推回值，訊息為`invalid opt.uIni: must be a positive number`
 * fpOrders只供讀取，可為指向檔案之連結；opt.fpOut未給時之預設位置為所給路徑之資料夾(非所指檔案之資料夾)
 * 報告之時間軸以瀏覽器之時區顯示：不帶時差之時間(含日字串)為本地時間，帶時差者換算為本地時間；未平倉者以開啟報告之時刻為訖
 * fpOrders非有效路徑或非檔案時reject(訊息為`invalid fpOrders: must be an existing file`)、內容非有效陣列時reject(訊息為`invalid fpOrders: must be a JSON file with a non-empty array of orders`)；opt.intervalSec給了而非60之倍數之正整數或大於31536000(數字或整數字串)、opt.timeBasis給了而非'open'或'span'、timeBasis為'span'而未給opt.intervalSec時reject，且先於讀取orders.json與寫檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {String} fpOrders 輸入orders.json檔案路徑字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.fpOut=null] 輸入輸出html檔案路徑字串，預設為與orders.json同資料夾之report.html
 * @param {String} [opt.name=''] 輸入報表標題字串，非有效字串者用預設，預設為orders.json所在資料夾名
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
    if (!fsIsFile(fpOrders, { followLink: true })) { //只供讀取, 故指向檔案之連結亦可
        throw new Error(`invalid fpOrders: must be an existing file`)
    }

    //rd
    let rd = getOptReader('w-trade-backtest genReport', opt)

    //bt, 每根時長與時間口徑, 給了而無效於此throw(先於讀取orders.json與寫檔), 判準與訊息由parseBarTime統一
    let bt = parseBarTime({ intervalSec: rd.strict('intervalSec', null, () => true), timeBasis: rd.strict('timeBasis', null, () => true) }, 'opt')

    //timeOhlcStart, timeOhlcEnd, 決定統計口徑, 給了而無效即拒絕, 不改用推得值(先於讀取orders.json與寫檔); 空字串為預設, 視為未給
    let isTimeOpt = (v) => v === '' || isBarTime(v)
    let timeOhlcStart = rd.strict('timeOhlcStart', '', isTimeOpt, 'a time string')
    let timeOhlcEnd = rd.strict('timeOhlcEnd', '', isTimeOpt, 'a time string')
    if (timeOhlcStart !== '' && timeOhlcEnd !== '') {
        chkTimeRange(timeOhlcStart, timeOhlcEnd) //兩者皆明給者, 時差之搭配亦先檢; 其一由訂單推得者由calcSummary檢
    }

    //fpOut, 寫入目標, 給了而無效即拒絕, 不改用預設(先於讀取orders.json與寫檔)
    let fpOut = rd.strictPath('fpOut', null, { nonBlank: true, file: true })
    if (fpOut === null) {
        fpOut = path.resolve(path.dirname(fpOrders), 'report.html')
    }

    //fpHtml, fpOut之絕對路徑, 於此解析為絕對路徑, 其後之檢查與寫入皆用之(執行中工作目錄改變不影響); 回傳之fpOut為所給之寫法
    let fpHtml = path.resolve(fpOut)

    //uIni, 給了而無效即拒絕, 數字字串轉為Number(以原字串累加時為字串相接)
    let uIni = readNumOpt(rd, 'uIni', null, 'p')

    //withWriteSummary
    let withWriteSummary = rd('withWriteSummary', false, isbol, 'a boolean', 'false')

    //check, 寫入目標(含預設者)為輸入檔時會覆寫訂單而無從回復, 故於寫檔之前拒絕
    if (isSameFile(fpHtml, fpOrders)) {
        throw new Error(`invalid opt.fpOut: must be a file other than fpOrders`)
    }

    //check, 寫入目標為報告模板時會覆寫模板, 其後之報告皆無法產生, 故拒絕
    if (isTemplateFile(fpHtml)) {
        throw new Error(`invalid opt.fpOut: must be a file other than the template files of w-trade-backtest`)
    }

    //fpSummary, 與fpHtml為同一檔時後寫者會蓋掉先寫者, 為輸入檔時會覆寫訂單, 故於寫檔之前拒絕
    let fpSummary = path.resolve(path.dirname(fpHtml), 'summary.json')
    if (withWriteSummary && isSameFile(fpSummary, fpHtml)) {
        throw new Error(`invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true`)
    }
    if (withWriteSummary && isSameFile(fpSummary, fpOrders)) {
        throw new Error(`invalid opt.withWriteSummary: must be false when fpOrders is the summary.json in the folder of opt.fpOut`)
    }

    //orders, fsReadJson回傳{success}或{error}, 讀取或解析失敗時取不到success
    let orders = get(fsReadJson(fpOrders), 'success', null)
    if (!isearr(orders)) {
        throw new Error(`invalid fpOrders: must be a JSON file with a non-empty array of orders`)
    }

    //name
    let name = rd('name', path.basename(path.dirname(path.resolve(fpOrders))), isestr, 'a non-empty string', 'the folder name of fpOrders')

    //uIni, 未給則由首筆已結算單推回(calcOrders 定義 uEquity = uIni + uCumuProfitOrLoss)
    if (!isGiven(uIni)) {
        let o = find(orders, (o) => isnum(o.uEquity) && isnum(o.uCumuProfitOrLoss))
        uIni = o ? o.uEquity - o.uCumuProfitOrLoss : 1000
    }

    //timeOhlcStart, timeOhlcEnd, 未給則由訂單起訖推得, 以時刻比較(訂單之時差不同時, 字串次序與時刻次序可能相反)
    if (timeOhlcStart === '') {
        timeOhlcStart = pickTime(map(orders, 'timeStart'), -1)
    }
    if (timeOhlcEnd === '') {
        timeOhlcEnd = pickTime(map(orders, (o) => isestr(o.timeEnd) ? o.timeEnd : o.timeStart), 1)
    }

    //calcSummary
    let summary = await calcSummary(ott, uIni, orders, timeOhlcStart, timeOhlcEnd, bt)

    //files, 各輸出檔之路徑與內容, 先全部產生完成(含序列化)才開始寫檔
    let files = []
    if (withWriteSummary) {
        files.push({ fp: fpSummary, text: toJson({ name, summary }, 'fpOrders', true) })
    }
    files.push({ fp: fpHtml, text: genReportHtml({ name, orders, summary }, { orders: 'fpOrders', summary: 'fpOrders' }) })

    //writeText
    each(files, (f) => {
        writeText(f.fp, f.text, 'opt.fpOut')
    })

    return { orders, summary, fpOut }
}


export default genReport
