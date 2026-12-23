import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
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


export { writeText, toJson }
export default writeText
