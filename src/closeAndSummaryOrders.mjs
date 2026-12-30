import path from 'path'
import each from 'lodash-es/each.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import istime from 'wsemi/src/istime.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import cint from 'wsemi/src/cint.mjs'
import getTimeDiff from 'wsemi/src/getTimeDiff.mjs'
import WDataTdprovide from 'w-data-tdprovide/src/WDataTdprovide.mjs'
import calcOrders, { chkOrders } from './calcOrders.mjs'
import calcSummary from './calcSummary.mjs'
import { genReportHtml } from './genReportCore.mjs'
import { parseBarTime } from './barTime.mjs'
import { parseNumReq } from './parseSettings.mjs'
import { chkFdRead } from './readSource.mjs'
import { writeText, toJson, chkFdTest } from './writeOutput.mjs'


/**
 * 結算下單清單並輸出訂單、摘要與報告檔案
 *
 * 以w-data-tdprovide讀取fdOhlc與fdParam資料夾內keyOhlc之數據檔，依timeOhlcStart至timeOhlcEnd範圍取K線序列
 * timeOhlcStart與timeOhlcEnd須落在該K線之範圍：timeOhlcStart早於其起始(訊息為`invalid timeStart: must be >= timeStartData`，錯誤帶timeStartData)或timeOhlcEnd晚於其結束(訊息為`invalid timeEnd: must be <= timeEndData`，錯誤帶timeEndData)時reject；資料夾內其他數據檔不讀取，其起訖較短或內容無效皆不影響
 * fdOhlc與fdParam只供讀取，可為指向資料夾之連結(符號連結、junction)
 * 經calcOrders結算ordersSubmit與calcSummary統計後，輸出orders.json、summary.json、report.html至fdTest資料夾
 * timeOhlcStart與timeOhlcEnd須為不帶時差之秒時間字串'YYYY-MM-DDTHH:mm:ss'(wsemi istime，日期須存在；同w-data-tdprovide讀取數據所收之寫法)，否則reject(訊息為`invalid timeOhlcStart: must be a time string 'YYYY-MM-DDTHH:mm:ss'`或timeOhlcEnd)
 * 區間檢查: 兩時刻之差以wsemi getTimeDiff計(牆鐘差，每日固定86400秒、不受時區之日光節約影響)；未給opt.intervalSec時timeOhlcStart至timeOhlcEnd之時數(截斷為整數小時)須為4之倍數；給opt.intervalSec時兩者相差之毫秒數須為opt.intervalSec×1000之整數倍(1小時、日線等任何週期；不檢查與K線資料之實際間距)，不合即reject(訊息為`invalid timeOhlcEnd: must be timeOhlcStart plus a multiple of 4 hours`或`… of opt.intervalSec seconds`)
 * opt.intervalSec與opt.timeBasis另交給calcSummary(timeBasis為'span'時dayHold、btDays及其衍生欄位改依每根時長計，見calcOrdersRatio與calcOrdersSummary；此時timeOhlcEnd須為末根K線之開盤時刻，傳入窗之結束時刻會多算一根)；未給或'open'時摘要不變，只給opt.intervalSec亦不變
 * fdTest為寫入目標，須為有效路徑字串(wsemi chkPath，不可純空白)，無效即reject而不改用其他位置(即使三個write選項皆為false)；為相對路徑者於呼叫時即依當時之工作目錄解析；任一檔案寫出失敗時reject，訊息為`invalid fdTest: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * 所要寫出之orders.json、summary.json、report.html任一即為數據檔(fdOhlc與fdParam第1層之全部json檔，不只所用到之序列)時，於讀取數據與寫檔之前reject而不寫出任何檔案，訊息為`invalid fdTest: must be a folder where orders.json is a file other than the data files in fdOhlc`(檔名為該輸出檔，資料夾為fdOhlc或fdParam)，以檔案身分判斷(相對路徑、大小寫、硬連結等同一檔之他種寫法亦然)；write選項為false而不寫出之檔不檢
 * 於Windows上，目標檔正被其他程式開啟時亦視為寫出失敗；此時結算與摘要已算完但不會回傳，先寫出之檔案保留，關閉該程式後重新執行即可
 * ordersSubmit之訂單含無法序列化為JSON之值(BigInt、循環參考、toJSON拋錯等)時reject而不寫出任何檔案，訊息為`invalid ordersSubmit: must be serializable to JSON`；三個write選項皆為false時不序列化，不因此reject
 * opt.writeOrders、opt.writeSummary、opt.writeReport非布林者用預設true
 * uIni收數字或數字字串並轉為Number(其後只用轉換值)
 * fdOhlc或fdParam非資料夾、uIni非正數(含Infinity)、keyOhlc非有效字串、ordersSubmit非陣列或其任一單之mode非'long'或'short'、priceStart有值而非正數(訊息為`invalid ordersSubmit[索引].mode: must be one of 'long', 'short'`、`invalid ordersSubmit[索引].priceStart: must be a positive number`)、fdTest無效、timeOhlcStart或timeOhlcEnd非秒時間字串或區間檢查不合、opt.intervalSec給了而非60之倍數之正整數或大於31536000(數字或整數字串)、opt.timeBasis給了而非'open'或'span'、timeBasis為'span'而未給opt.intervalSec時reject，且先於讀取數據與寫檔；所讀K線之time重複或倒序(訊息為`invalid arrOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid arrOhlc: times must be all with or all without a time offset`)時reject，且先於寫檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {String} fdOhlc 輸入儲存K線(ohlc)序列資料夾字串，各序列以`${key}.json`儲存
 * @param {String} fdParam 輸入儲存指標參數序列資料夾字串
 * @param {Number|String} uIni 輸入初始資金正數或數字字串
 * @param {String} timeOhlcStart 輸入回測起始秒時間字串
 * @param {String} timeOhlcEnd 輸入回測結束秒時間字串
 * @param {String} keyOhlc 輸入K線序列key字串
 * @param {Array} ordersSubmit 輸入下單陣列(格式同calcOrders之orders)
 * @param {String} fdTest 輸入輸出結果資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.writeOrders=true] 輸入是否輸出orders.json布林值，預設true
 * @param {Boolean} [opt.writeSummary=true] 輸入是否輸出summary.json布林值，預設true
 * @param {Boolean} [opt.writeReport=true] 輸入是否輸出report.html布林值，預設true
 * @param {Number|String} [opt.intervalSec=null] 輸入每根K線之秒數，60之倍數之正整數且不大於31536000(如1hr為3600、4hr為14400、1day為86400)，預設null(未給，區間檢查為4小時之倍數)
 * @param {String} [opt.timeBasis='open'] 輸入時間口徑字串，'open'為以K線開盤時刻標籤計，'span'為計入每根K線之時距(須給opt.intervalSec)，預設'open'
 * @returns {Promise} 回傳Promise，無resolve值，於fdTest輸出結果檔案
 * @example
 *
 * import fs from 'fs'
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
 * //建立數據資料夾, fdOhlc放K線序列, fdParam放指標參數序列
 * fs.mkdirSync('./data-ohlc', { recursive: true })
 * fs.mkdirSync('./data-param', { recursive: true })
 * fs.writeFileSync('./data-ohlc/btc.json', JSON.stringify(arrOhlc), 'utf8')
 *
 * let ordersSubmit = [{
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
 * await closeAndSummaryOrders(ott, './data-ohlc', './data-param', 1000, '2020-01-01T00:00:00', '2020-01-01T20:00:00', 'btc', ordersSubmit, './result')
 * console.log(fs.readdirSync('./result'))
 * // => [ 'orders.json', 'report.html', 'summary.json' ]
 *
 */
let closeAndSummaryOrders = async (ott, fdOhlc, fdParam, uIni, timeOhlcStart, timeOhlcEnd, keyOhlc, ordersSubmit, fdTest, opt = {}) => {

    //check, 只供讀取故指向資料夾之連結亦可
    chkFdRead(fdOhlc, 'fdOhlc')
    chkFdRead(fdParam, 'fdParam')

    //uIni, 數字字串轉為Number
    uIni = parseNumReq(uIni, 'p', 'uIni')

    //timeOhlcStart, timeOhlcEnd, 不帶時差之秒時間(同w-data-tdprovide所收), 檢查之值即區間檢查與讀取數據所用之值
    if (!istime(timeOhlcStart)) {
        throw new Error(`invalid timeOhlcStart: must be a time string 'YYYY-MM-DDTHH:mm:ss'`)
    }
    if (!istime(timeOhlcEnd)) {
        throw new Error(`invalid timeOhlcEnd: must be a time string 'YYYY-MM-DDTHH:mm:ss'`)
    }
    if (!isestr(keyOhlc)) {
        throw new Error(`invalid keyOhlc: must be a non-empty string`)
    }
    if (!isarr(ordersSubmit)) {
        throw new Error(`invalid ordersSubmit: must be an array`)
    }
    chkOrders(ordersSubmit, 'ordersSubmit')

    //fdTest, 寫入目標, 無效即拒絕(先於讀取數據)
    let msgPath = chkPath(fdTest, 'fdTest', { nonBlank: true })
    if (msgPath) {
        throw new Error(msgPath)
    }
    fdTest = path.resolve(fdTest) //於此解析為絕對路徑, 其後之檢查與寫入皆用之(執行中工作目錄改變不影響)

    //bt, 每根時長與時間口徑, 給了而無效於此throw(先於讀取數據與寫檔)
    let bt = parseBarTime(opt, 'opt')

    //writeOrders, writeSummary, writeReport
    let rd = getOptReader('w-trade-backtest closeAndSummaryOrders', opt)
    let writeOrders = rd('writeOrders', true, isbol, 'a boolean', 'true')
    let writeSummary = rd('writeSummary', true, isbol, 'a boolean', 'true')
    let writeReport = rd('writeReport', true, isbol, 'a boolean', 'true')

    let wdp = WDataTdprovide(fdOhlc, fdParam)

    //msDiff, 兩時刻之差(毫秒; 兩者皆為不帶時差之秒時間, 為牆鐘差)
    let msDiff = getTimeDiff(timeOhlcStart, timeOhlcEnd, 'milliseconds')

    //區間檢查, 給intervalSec時兩時刻相差之毫秒數須為每根時長之整數倍, 未給時維持現行(截斷之時數須為4之倍數)
    if (bt.intervalSec !== null) {
        if (msDiff % (bt.intervalSec * 1000) !== 0) {
            throw new Error(`invalid timeOhlcEnd: must be timeOhlcStart plus a multiple of opt.intervalSec seconds`)
        }
    }
    else {

        //td, 時數(截斷為整數小時)
        let td = Math.trunc(msDiff / 3600000)
        // console.log('td', td)

        //m
        let m = td / 4
        if (m !== cint(m)) {
            throw new Error(`invalid timeOhlcEnd: must be timeOhlcStart plus a multiple of 4 hours`)
        }
        // console.log('m', m)

    }

    //check, 輸出檔即為數據檔時會覆寫數據, 故於讀取數據與寫檔之前拒絕
    chkFdTest(fdTest, { writeOrders, writeSummary, writeReport }, { fdOhlc, fdParam })

    //funGetSeries, 只讀取keyOhlc之數據檔, 夾內其他檔之起訖較短或內容無效皆不影響
    let funGetSeries = await wdp.buildGetTimeSeriesByTimeRange(timeOhlcStart, timeOhlcEnd, { keys: [keyOhlc], skipMissing: true })

    //arrOhlc
    let arrOhlc = await funGetSeries(keyOhlc)
    // console.log('arrOhlc', arrOhlc, last(arrOhlc))

    //ordersClose
    let ordersClose = await calcOrders(arrOhlc, ordersSubmit, { uIni })
    // console.log('ordersClose', ordersClose)

    //summary
    let summary = await calcSummary(ott, uIni, ordersClose, timeOhlcStart, timeOhlcEnd, bt)

    //r
    let r = {
        name: `全部策略`,
        orders: ordersClose,
        summary,
    }

    //files, 各輸出檔之檔名與內容, 先全部產生完成才開始寫檔: 訂單含無法序列化為JSON之值時不寫出任何檔案
    let files = []
    if (writeOrders) {
        files.push({ fn: 'orders.json', text: toJson(r.orders, 'ordersSubmit', true) })
    }
    if (writeSummary) {
        files.push({ fn: 'summary.json', text: toJson({ name: r.name, summary: r.summary }, 'ordersSubmit', true) })
    }
    if (writeReport) {
        files.push({ fn: 'report.html', text: genReportHtml(r, { orders: 'ordersSubmit', summary: 'ordersSubmit' }) })
    }

    //writeText
    each(files, (f) => {
        writeText(path.resolve(fdTest, f.fn), f.text, 'fdTest')
    })

}


export default closeAndSummaryOrders
