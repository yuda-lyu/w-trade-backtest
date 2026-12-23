import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import chkPath from 'wsemi/src/chkPath.mjs'
import htmlEncode from 'wsemi/src/htmlEncode.mjs'
import { writeText, toJson } from './writeOutput.mjs'


//模板資產(tmp.html, render*.js)與本模組同資料夾, 以模組位置解析, 不依賴 cwd
let fd = path.dirname(fileURLToPath(import.meta.url))


//RE_PH, 模板之佔位符; 以單趟代入, 使代入之值內含其他佔位符或'$&'等取代樣式時原樣保留
let RE_PH = /\{(renderProfitPlot|renderOrdersTable|renderOrdersTimeline|renderSummary|name|orders|summary)\}/g


//toScriptJson, 轉為可內嵌於script標籤之JSON: '<'寫為跳脫碼(JSON解析後之值不變), 使值內之'</script>'與'<!--'不影響標籤之界線; 無法序列化時throw(見toJson); 未給(undefined)者內嵌為undefined
let toScriptJson = (v, name) => v === undefined ? 'undefined' : String(toJson(v, name)).replace(/</g, '\\u003c')


/**
 * 組成html回測報告之內容(內部用, 不入聚合入口與文件)
 *
 * 供genReportCore、genReport、runStrategiesAndBacktest與closeAndSummaryOrders共用，各自以其決定寫入位置之參數名回報寫檔失敗
 * r.orders或r.summary無法序列化為JSON時throw，訊息為`invalid ${名稱}: must be serializable to JSON`，名稱由names指定(各呼叫端給該值之來源參數名)
 *
 * @function
 * @param {Object} r 輸入報告物件，見genReportCore
 * @param {Object} [names={ orders: 'r.orders', summary: 'r.summary' }] 輸入錯誤訊息所用之名稱物件，含orders與summary欄位，預設為genReportCore之欄位名
 * @returns {String} 回傳html字串
 * @example
 *
 * let h = genReportHtml({ name: '示範策略', orders: rr.orders, summary: rr.summary })
 *
 */
let genReportHtml = (r, names = { orders: 'r.orders', summary: 'r.summary' }) => {

    let read = (fn) => fs.readFileSync(path.resolve(fd, fn), 'utf8')

    //kp, 各佔位符之值
    let kp = {
        renderProfitPlot: read('renderProfitPlot.js'),
        renderOrdersTable: read('renderOrdersTable.js'),
        renderOrdersTimeline: read('renderOrdersTimeline.js'),
        renderSummary: read('renderSummary.js'),
        name: htmlEncode(String(r.name), { onlySymbols: true }),
        orders: toScriptJson(r.orders, names.orders),
        summary: toScriptJson(r.summary, names.summary),
    }

    return read('tmp.html').replace(RE_PH, (m, k) => kp[k])
}


/**
 * 產出html回測報告
 *
 * 讀取與本模組同資料夾之模板資產(tmp.html與render*.js)，單趟置換{name}、{orders}、{summary}後寫出html
 * 報告內含權益曲線、訂單表格、時間軸與摘要
 * r.name以純文字顯示(HTML特殊字元轉為實體)；r.orders與r.summary內嵌為JSON，其中之'<'寫為跳脫碼，瀏覽器解析後之值不變
 * fpOut為寫入目標，非有效檔案路徑(wsemi chkPath)時throw；上層資料夾不存在時自動建立；寫出失敗時throw，訊息為`invalid fpOut: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * r.orders或r.summary無法序列化為JSON(含BigInt、循環參考、toJSON拋錯等)時throw而不寫檔，訊息為`invalid r.orders: must be serializable to JSON`或`invalid r.summary: …`
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Object} r 輸入報告物件，需含name(報告名稱字串)、orders(訂單陣列)、summary(摘要物件)欄位
 * @param {String} fpOut 輸入輸出html檔案路徑字串
 * @returns {undefined} 無回傳，於fpOut寫出html報告
 * @example
 *
 * //rr為runStrategies範例之回傳{orders,summary}
 * genReportCore({ name: '示範策略', orders: rr.orders, summary: rr.summary }, './report.html')
 * // => 於'./report.html'寫出html報告
 *
 */
let genReportCore = (r, fpOut) => {

    //fpOut, 寫入目標, 無效即拒絕
    let msgPath = chkPath(fpOut, 'fpOut', { nonBlank: true, file: true })
    if (msgPath) {
        throw new Error(msgPath)
    }

    //writeText
    writeText(fpOut, genReportHtml(r), 'fpOut')

}


export { genReportHtml }
export default genReportCore
