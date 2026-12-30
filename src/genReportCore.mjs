import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import some from 'lodash-es/some.js'
import chkPath from 'wsemi/src/chkPath.mjs'
import htmlEncode from 'wsemi/src/htmlEncode.mjs'
import { isSameBarTime, sortByBarTime } from './barTime.mjs'
import { writeText, toJson, isSameFile } from './writeOutput.mjs'


//模板資產(tmp.html, render*.js)與本模組同資料夾, 以模組位置解析, 不依賴 cwd
let fd = path.dirname(fileURLToPath(import.meta.url))


//isTemplateFile, 是否為模板資產, 其於每次產生報告時讀取, 故不可作為報告之寫入目標
let isTemplateFile = (fp) => some(['tmp.html', 'renderProfitPlot.js', 'renderOrdersTable.js', 'renderOrdersTimeline.js', 'renderSummary.js'], (fn) => isSameFile(fp, path.resolve(fd, fn)))


//RE_PH, 模板之佔位符; 以單趟代入, 使代入之值內含其他佔位符或'$&'等取代樣式時原樣保留
let RE_PH = /\{(renderProfitPlot|renderOrdersTable|renderOrdersTimeline|renderSummary|name|orders|summary|indsEquity)\}/g


//toScriptJson, 轉為可內嵌於script標籤之JSON: '<'寫為跳脫碼(JSON解析後之值不變), 使值內之'</script>'與'<!--'不影響標籤之界線; 無法序列化時throw(見toJson); 未給(undefined)者內嵌為undefined
let toScriptJson = (v, name) => v === undefined ? 'undefined' : String(toJson(v, name)).replace(/</g, '\\u003c')


//getEquityInds, 收益圖各點所取之訂單索引: 依進場時刻由早至晚, 同一時刻只取最後一筆(以時刻比較, 訂單之時差寫法可不同); 於此算出後內嵌於報告, 報告頁內不比較時間
let getEquityInds = (orders) => {
    let rs = sortByBarTime(map(orders, (o, i) => ({ i, timeStart: get(o, 'timeStart') })), 'timeStart')
    let inds = []
    each(rs, (r, k) => {
        if (k > 0 && isSameBarTime(rs[k - 1].timeStart, r.timeStart)) {
            inds.pop()
        }
        inds.push(r.i)
    })
    return inds
}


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
        indsEquity: JSON.stringify(getEquityInds(r.orders)),
    }

    return read('tmp.html').replace(RE_PH, (m, k) => kp[k])
}


/**
 * 產出html回測報告
 *
 * 讀取與本模組同資料夾之模板資產(tmp.html與render*.js)，單趟置換{name}、{orders}、{summary}後寫出html
 * 報告內含權益曲線(各點依進場時刻排列，同一時刻只取最後一筆)、訂單表格、時間軸與摘要
 * 時間軸以瀏覽器之時區顯示：不帶時差之時間(含日字串)為本地時間，帶時差者換算為本地時間；未平倉者以開啟報告之時刻為訖
 * r.name以純文字顯示(HTML特殊字元轉為實體)；r.orders與r.summary內嵌為JSON，其中之'<'寫為跳脫碼，瀏覽器解析後之值不變
 * fpOut為寫入目標，非有效檔案路徑(wsemi chkPath)時throw；即為上述模板資產之一時亦throw而不寫檔，訊息為`invalid fpOut: must be a file other than the template files of w-trade-backtest`；上層資料夾不存在時自動建立；寫出失敗時throw，訊息為`invalid fpOut: must allow writing files`(不含路徑，系統錯誤碼設於錯誤之code)
 * fpOut為相對路徑者於呼叫時即依當時之工作目錄解析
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
    fpOut = path.resolve(fpOut) //於此解析為絕對路徑, 其後之檢查與寫入皆用之(執行中工作目錄改變不影響)

    //check, 寫入目標即為模板時會覆寫模板, 其後之報告皆無法產生, 故拒絕
    if (isTemplateFile(fpOut)) {
        throw new Error(`invalid fpOut: must be a file other than the template files of w-trade-backtest`)
    }

    //writeText
    writeText(fpOut, genReportHtml(r), 'fpOut')

}


export { genReportHtml, isTemplateFile }
export default genReportCore
