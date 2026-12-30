import path from 'path'
import each from 'lodash-es/each.js'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsIsSameFile from 'wsemi/src/fsIsSameFile.mjs'
import fsRealPath from 'wsemi/src/fsRealPath.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import getFileNameExt from 'wsemi/src/getFileNameExt.mjs'
import o2j from 'wsemi/src/o2j.mjs'


/**
 * 寫出文字檔, 失敗即throw(內部用, 不入聚合入口與文件)
 *
 * 以wsemi fsWriteTextAtomic寫檔(先寫入同資料夾之暫存檔再改名，故失敗時不留寫到一半之檔案；上層資料夾不存在時自動建立)，回傳之結果經chkFsResult檢查
 * 失敗時throw，訊息為`invalid ${name}: must allow writing files`，不含路徑，系統錯誤碼設於錯誤之code
 *
 * @function
 * @param {String} fp 輸入檔案路徑字串
 * @param {String} text 輸入文字字串
 * @param {String} name 輸入錯誤訊息所用之名稱字串，為決定寫入位置之參數名
 * @returns {undefined} 無回傳
 * @example
 *
 * writeText('./result/a.txt', 'abc', 'fdTest')
 *
 */
let writeText = (fp, text, name) => {
    chkFsResult(fsWriteTextAtomic(fp, text), `invalid ${name}: must allow writing files`)
}


/**
 * 序列化為JSON文字, 失敗即throw(內部用, 不入聚合入口與文件)
 *
 * 以wsemi o2j序列化；無法序列化(含BigInt、循環參考、toJSON拋錯等)時throw，訊息為`invalid ${name}: must be serializable to JSON`，不含輸入值與原生錯誤之文字(原生訊息帶屬性名，toJSON所拋之文字可為任意內容)
 * 輸出多檔之函數須先以本函數取得全部內容再開始寫檔，使無法序列化時不寫出任何檔案
 *
 * @function
 * @param {*} v 輸入值，不可為undefined
 * @param {String} name 輸入錯誤訊息所用之名稱字串，為該值之來源參數名或欄位名
 * @param {Boolean} [bFormat=false] 輸入是否縮排2格布林值，預設false
 * @returns {String} 回傳JSON文字
 * @example
 *
 * console.log(toJson({ a: 1 }, 'ordersSubmit'))
 * // => {"a":1}
 *
 */
let toJson = (v, name, bFormat = false) => {
    let r = o2j(v, bFormat, { returnWithStateAndMsg: true })
    if (r.state === 'error') {
        throw new Error(`invalid ${name}: must be serializable to JSON`)
    }
    return r.msg
}


/**
 * 判斷兩路徑是否為同一檔(內部用, 不入聚合入口與文件)
 *
 * 各寫檔入口用以判斷寫入目標是否為本次讀入之檔：以解析後之絕對路徑(與寫檔所用者同一字串)比對，路徑相同(path.relative於Windows不分大小寫，尚不存在之檔亦可判斷)、檔案身分相同(硬連結、8.3短名、經連結之資料夾等他種寫法)，或上層資料夾為同一資料夾且檔名相同(其一尚不存在而經連結之資料夾給定者)皆為同一檔
 * 不以原字串比對：經連結之資料夾再接'..'時，系統依連結之目標取上層，與解析後之路徑可能不是同一檔
 * 檔案系統不提供檔案身分者，只憑路徑判斷
 *
 * @function
 * @param {String} fpA 輸入檔案路徑字串
 * @param {String} fpB 輸入另一檔案路徑字串
 * @returns {Boolean} 回傳是否為同一檔布林值
 * @example
 *
 * console.log(isSameFile('./result/a.txt', './result/x/../a.txt'))
 * // => true
 *
 */
let isSameFile = (fpA, fpB) => {
    let a = path.resolve(fpA)
    let b = path.resolve(fpB)
    if (path.relative(a, b) === '' || fsIsSameFile(a, b)) {
        return true
    }

    //檔名相同(大小寫之判準同路徑)且上層為同一資料夾者, 其一尚不存在時亦為同一檔
    let fd = path.dirname(a)
    return path.relative(a, path.join(fd, path.basename(b))) === '' && fsIsSameFile(fd, path.dirname(b))
}


/**
 * 檢查輸出資料夾內所要寫出之檔皆不是數據檔, 否則throw(內部用, 不入聚合入口與文件)
 *
 * 供以w-data-tdprovide讀取數據之入口，於讀取數據與寫檔之前呼叫；fdOhlc與fdParam第1層之全部json檔皆為數據檔(不只本次所用到之序列)，輸出檔為其中之一時會覆寫該數據而無從回復
 * fdOhlc或fdParam為連結者以其所指之資料夾列舉(fsTreeFolder不列舉本身為連結之資料夾)，檔案身分之比對亦跟進連結
 * 訊息為`invalid fdTest: must be a folder where orders.json is a file other than the data files in fdOhlc`(檔名為該輸出檔，資料夾為fdOhlc或fdParam)，不含路徑
 *
 * @function
 * @param {String} fdTest 輸入輸出結果資料夾字串
 * @param {Object} writes 輸入各輸出檔是否寫出之物件，鍵為writeOrders、writeSummary、writeReport，值為布林值
 * @param {Object} fds 輸入數據資料夾物件，鍵為fdOhlc、fdParam，值為資料夾字串
 * @returns {undefined} 無回傳
 * @example
 *
 * chkFdTest('./result', { writeOrders: true, writeSummary: true, writeReport: true }, { fdOhlc: './data-ohlc', fdParam: './data-param' })
 *
 */
let chkFdTest = (fdTest, writes, fds) => {

    //fns, 本次所要寫出之檔名
    let fns = []
    each({ writeOrders: 'orders.json', writeSummary: 'summary.json', writeReport: 'report.html' }, (fn, k) => {
        if (writes[k]) {
            fns.push(fn)
        }
    })

    each(fds, (fd, name) => {
        each(fsTreeFolder(fsRealPath(fd) ?? fd, { levelLimit: 1 }), (v) => {
            if (v.isFolder || getFileNameExt(v.name) !== 'json') { //判準同w-data-tdprovide之列舉
                return
            }
            each(fns, (fn) => {
                if (isSameFile(path.resolve(fdTest, fn), path.resolve(fd, v.name))) {
                    throw new Error(`invalid fdTest: must be a folder where ${fn} is a file other than the data files in ${name}`)
                }
            })
        })
    })

}


export { writeText, toJson, isSameFile, chkFdTest }
export default writeText
