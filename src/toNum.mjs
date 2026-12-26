import isenum from 'wsemi/src/isenum.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'


/**
 * 取資料內單一欄位之數值，缺值回傳NaN(內部用, 不入聚合入口與文件)
 *
 * 供K線之Close、High、Low，因子序列之param與訂單之價格欄共用；數字原樣回傳(含-0)，數字字串(wsemi isenum，去頭尾空白)以cdbl轉為Number
 * 缺值為null、undefined、空字串與其他不能轉為有限數者(含NaN、Infinity、布林、物件)，一律回傳NaN：與任何門檻或價格之大小比較皆不成立，不因null轉為0而成立
 *
 * @function
 * @param {*} v 輸入欄位值
 * @returns {Number} 回傳有限數，缺值時回傳NaN
 * @example
 *
 * console.log(toNum(' 1.5 '), toNum(null), toNum(''))
 * // => 1.5 NaN NaN
 *
 */
let toNum = (v) => {
    if (typeof v === 'number') {
        return Number.isFinite(v) ? v : NaN
    }
    return isenum(v) ? cdbl(v) : NaN
}


export default toNum
