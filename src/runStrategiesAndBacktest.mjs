import path from 'path'
import each from 'lodash-es/each.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isarr1 from 'wsemi/src/isarr1.mjs'
import WDataTdprovide from 'w-data-tdprovide/src/WDataTdprovide.mjs'
import runStrategies from './runStrategies.mjs'
import { genReportHtml } from './genReportCore.mjs'
import { chkFdRead, getStrategyKeys } from './readSource.mjs'
import { writeText, toJson, chkFdTest } from './writeOutput.mjs'


/**
 * 執行多策略回測並輸出訂單、摘要與報告檔案
 *
 * 以w-data-tdprovide讀取fdOhlc與fdParam資料夾內各策略所用之數據檔(各策略之keyOhlc與各條件之key)，建立timeStart至timeEnd範圍之序列查詢函數後執行runStrategies
 * timeStart與timeEnd須落在K線與各策略所用數據檔之共同範圍：timeStart早於K線之起始(訊息為`invalid timeStart: must be >= timeStartData`，錯誤帶timeStartData)或timeEnd晚於任一所用數據檔之結束(訊息為`invalid timeEnd: must be <= timeEndData`，錯誤帶timeEndData)時reject；資料夾內未使用之數據檔不讀取，其起訖較短或內容無效皆不影響
 * fdOhlc與fdParam只供讀取，可為指向資料夾之連結(符號連結、junction)
 * 合併結果命名為'全部策略'，並輸出orders.json、summary.json、report.html至fdTest資料夾
 * fdOhlc或fdParam非資料夾、strategies非有效陣列、fdTest無效時reject，且先於讀取數據、任何策略之執行與寫檔
 * fdTest為寫入目標，須為有效路徑字串(wsemi chkPath，不可純空白)，無效即reject而不改用其他位置(即使三個write選項皆為false)；為相對路徑者於呼叫時即依當時之工作目錄解析；任一檔案寫出失敗時reject，訊息為`invalid fdTest: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * 所要寫出之orders.json、summary.json、report.html任一即為數據檔(fdOhlc與fdParam第1層之全部json檔，不只所用到之序列)時，於讀取數據與寫檔之前reject而不寫出任何檔案，訊息為`invalid fdTest: must be a folder where orders.json is a file other than the data files in fdOhlc`(檔名為該輸出檔，資料夾為fdOhlc或fdParam)，以檔案身分判斷(相對路徑、大小寫、硬連結等同一檔之他種寫法亦然)；write選項為false而不寫出之檔不檢
 * 於Windows上，目標檔正被其他程式開啟時亦視為寫出失敗；此時回測已算完但結果不會回傳，先寫出之檔案保留，關閉該程式後重新執行即可
 * strategies之sid無法序列化為JSON(BigInt、循環參考、toJSON拋錯等)時reject而不寫出任何檔案，訊息為`invalid strategies: must be serializable to JSON`；三個write選項皆為false時不序列化，不因此reject
 * 個別策略執行失敗時略過而不reject，略過者列於回傳之skipped(見runStrategies)；skipped不寫入各輸出檔；全部策略皆執行失敗時reject而不寫出任何檔案，各策略之失敗原因設於錯誤之skipped
 * opt.writeOrders、opt.writeSummary、opt.writeReport非布林者用預設true
 * strategies各元素之settings可含unit(依基礎單位定每單名義，見runStrategies與calcBaseUnitQuantity)，unit給了而無效時先於任何策略之執行即reject
 * strategies各元素之settings可含intervalSec與timeBasis(每根時長與時間口徑，見runStrategy與runStrategies)，各策略須相同，給了而無效或各策略不同時先於任何策略之執行與寫檔即reject
 * strategies各元素之settings之數值欄(uIni、uTrade、rTakeProfit、rStopLoss、rFee)收數字或數字字串並轉為Number，給了而無效或uIni以外之欄未給(settings整個未給者除外，見runStrategies)時同樣先於任何策略之執行與寫檔即reject；mode給了而非'long'或'short'、conds之sym非'>'或'<'、conds之th非有效數字、conds之opr非'and'或'or'者亦同；本函數先讀取數據(建立序列查詢函數)再檢測，不寫檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Function} ott 輸入時區時間函數，傳入時間字串回傳dayjs時間物件(可用src/ott.mjs或自行以dayjs包裝)
 * @param {String} fdOhlc 輸入儲存K線(ohlc)序列資料夾字串，各序列以`${key}.json`儲存
 * @param {String} fdParam 輸入儲存指標參數序列資料夾字串
 * @param {Array} strategies 輸入策略陣列，各元素需含sid與runStrategy之strategy欄位
 * @param {String} timeStart 輸入回測起始秒時間字串
 * @param {String} timeEnd 輸入回測結束秒時間字串
 * @param {String} fdTest 輸入輸出結果資料夾字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.writeOrders=true] 輸入是否輸出orders.json布林值，預設true
 * @param {Boolean} [opt.writeSummary=true] 輸入是否輸出summary.json布林值，預設true
 * @param {Boolean} [opt.writeReport=true] 輸入是否輸出report.html布林值，預設true
 * @returns {Promise} 回傳Promise，resolve為{name,orders,summary,skipped}物件，另於fdTest輸出結果檔案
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
 * let arrSig = [
 *     { time: '2020-01-01T00:00:00', param: 1 },
 *     { time: '2020-01-01T04:00:00', param: 0 },
 *     { time: '2020-01-01T08:00:00', param: 1 },
 *     { time: '2020-01-01T12:00:00', param: 0 },
 *     { time: '2020-01-01T16:00:00', param: 0 },
 *     { time: '2020-01-01T20:00:00', param: 0 },
 * ]
 *
 * //建立數據資料夾, fdOhlc放K線序列, fdParam放指標參數序列
 * fs.mkdirSync('./data-ohlc', { recursive: true })
 * fs.mkdirSync('./data-param', { recursive: true })
 * fs.writeFileSync('./data-ohlc/btc.json', JSON.stringify(arrOhlc), 'utf8')
 * fs.writeFileSync('./data-param/sig.json', JSON.stringify(arrSig), 'utf8')
 *
 * let settings = { uIni: 1000, uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 }
 * let strategies = [
 *     { sid: 's1', mode: 'long', keyOhlc: 'btc', conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }], settings },
 *     { sid: 's2', mode: 'short', keyOhlc: 'btc', conds: [{ key: 'sig', sym: '<', th: 0.5, opr: 'and' }], settings },
 * ]
 *
 * let r = await runStrategiesAndBacktest(ott, './data-ohlc', './data-param', strategies, '2020-01-01T00:00:00', '2020-01-01T20:00:00', './result')
 * console.log(r.name, r.summary.uIni, r.summary.numTrade, r.summary.rWin)
 * // => 全部策略 2000 6 40.00%
 * console.log(fs.readdirSync('./result'))
 * // => [ 'orders.json', 'report.html', 'summary.json' ]
 *
 */
let runStrategiesAndBacktest = async (ott, fdOhlc, fdParam, strategies, timeStart, timeEnd, fdTest, opt = {}) => {

    //check, 只供讀取故指向資料夾之連結亦可
    chkFdRead(fdOhlc, 'fdOhlc')
    chkFdRead(fdParam, 'fdParam')

    //check
    if (!isarr1(strategies)) { //不以isearr判斷(單一空元素如[{}]亦回false), 無效之策略由runStrategies列為略過
        throw new Error(`invalid strategies: must be a non-empty array`)
    }

    //fdTest, 寫入目標, 無效即拒絕(先於讀取數據與任何策略之執行)
    let msgPath = chkPath(fdTest, 'fdTest', { nonBlank: true })
    if (msgPath) {
        throw new Error(msgPath)
    }
    fdTest = path.resolve(fdTest) //於此解析為絕對路徑, 其後之檢查與寫入皆用之(執行中工作目錄改變不影響)

    //writeOrders, writeSummary, writeReport
    let rd = getOptReader('w-trade-backtest runStrategiesAndBacktest', opt)
    let writeOrders = rd('writeOrders', true, isbol, 'a boolean', 'true')
    let writeSummary = rd('writeSummary', true, isbol, 'a boolean', 'true')
    let writeReport = rd('writeReport', true, isbol, 'a boolean', 'true')

    //check, 輸出檔即為數據檔時會覆寫數據, 故於讀取數據與寫檔之前拒絕
    chkFdTest(fdTest, { writeOrders, writeSummary, writeReport }, { fdOhlc, fdParam })

    //wdp
    let wdp = WDataTdprovide(fdOhlc, fdParam)

    //funGetSeries, 只讀取各策略所用之數據檔, 夾內其他檔之起訖較短或內容無效皆不影響; 查無數據檔之鍵於此略過, 其後以該鍵查詢時reject, 只有用到該鍵之策略列為略過
    let funGetSeries = await wdp.buildGetTimeSeriesByTimeRange(timeStart, timeEnd, { keys: getStrategyKeys(strategies), skipMissing: true })

    //runStrategies
    let r = await runStrategies(ott, strategies, funGetSeries, {})
    r.name = `全部策略`

    //files, 各輸出檔之檔名與內容, 先全部產生完成才開始寫檔: sid無法序列化為JSON時不寫出任何檔案
    let files = []
    if (writeOrders) {
        files.push({ fn: 'orders.json', text: toJson(r.orders, 'strategies', true) })
    }
    if (writeSummary) {
        files.push({ fn: 'summary.json', text: toJson({ name: r.name, summary: r.summary }, 'strategies', true) })
    }
    if (writeReport) {
        files.push({ fn: 'report.html', text: genReportHtml(r, { orders: 'strategies', summary: 'strategies' }) })
    }

    //writeText
    each(files, (f) => {
        writeText(path.resolve(fdTest, f.fn), f.text, 'fdTest')
    })

    return r
}


export default runStrategiesAndBacktest
