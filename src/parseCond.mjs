import get from 'lodash-es/get.js'
import isenum from 'wsemi/src/isenum.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'


/**
 * 檢測交易方向(內部用, 不入聚合入口與文件)
 *
 * 只收'long'與'short'(區分大小寫)，其餘(含undefined、null與空字串)throw，訊息為`invalid ${name}: must be one of 'long', 'short'`，不含輸入值
 * 有預設值之選項於未給時由呼叫端先取預設；方向若以「非'long'即當作'short'」處理，誤打之方向會得到反向之結果而不報錯
 *
 * @function
 * @param {*} v 輸入值
 * @param {String} name 輸入錯誤訊息所用之名稱字串
 * @returns {String} 回傳'long'或'short'
 * @example
 *
 * console.log(parseMode('short', 'opt.mode'))
 * // => short
 *
 */
let parseMode = (v, name) => {
    let msg = chkMode(v, name)
    if (msg) {
        throw new Error(msg)
    }
    return v
}


//chkMode, 檢測持倉方向, 回傳錯誤訊息字串(無誤為空字串; 內部用, 不入文件)
let chkMode = (v, name) => (v !== 'long' && v !== 'short') ? `invalid ${name}: must be one of 'long', 'short'` : ''


/**
 * 解析並檢測單一觸發條件之比較方向、門檻與組合方式(內部用, 不入聚合入口與文件)
 *
 * 供runStrategy、runStrategies(先於任何策略之執行)與buildStrategyFastSession之evaluate共用，使各入口之判準一致
 * sym未給(undefined)為'>'，給了須為'>'或'<'，其餘(含null、'>='、'<=')throw；null不視為未給：以往null為比小於，改取預設'>'會使方向靜默反轉
 * th未給(undefined或null)為0，給了須為有效數字(wsemi isenum，有限數字或數字字串)，數字原樣回傳(含-0)，數字字串以cdbl轉為Number；其餘(NaN、Infinity、布林、物件等)throw
 * opr未給(undefined或null)為'and'，給了須為'and'或'or'(區分大小寫)，其餘throw；'or'誤打(如'OR')若當作'and'，會改變觸發而不報錯
 * 訊息為`invalid ${name}[${i}].sym: must be one of '>', '<'`、`invalid ${name}[${i}].th: must be a finite number`與`invalid ${name}[${i}].opr: must be one of 'and', 'or'`，不含輸入值，於throw時才組合(快速評估之熱路徑)
 *
 * @function
 * @param {Object} cond 輸入條件物件，可含sym、th、opr欄位
 * @param {String} name 輸入錯誤訊息所用之條件陣列名稱字串
 * @param {Number} i 輸入條件於陣列內之索引數字
 * @returns {Object} 回傳物件，內含gt(是否比大於布林值)、th(門檻數字)與isOr(是否為'or'組布林值)
 * @example
 *
 * console.log(parseCond({ key: 'sig', sym: '<', th: '0.5' }, 'strategy.conds', 0))
 * // => { gt: false, th: 0.5, isOr: false }
 *
 */
let parseCond = (cond, name, i) => {

    //sym
    let sym = get(cond, 'sym', '>')
    if (sym !== '>' && sym !== '<') {
        throw new Error(`invalid ${name}[${i}].sym: must be one of '>', '<'`)
    }

    //th
    let th = get(cond, 'th', 0)
    if (th === null) {
        th = 0
    }
    if (!Number.isFinite(th)) {
        if (!isenum(th)) {
            throw new Error(`invalid ${name}[${i}].th: must be a finite number`)
        }
        th = cdbl(th)
    }

    //opr
    let opr = get(cond, 'opr', null)
    if (opr !== null && opr !== 'and' && opr !== 'or') {
        throw new Error(`invalid ${name}[${i}].opr: must be one of 'and', 'or'`)
    }

    return { gt: sym === '>', th, isOr: opr === 'or' }
}


/**
 * 解析並檢測單一觸發條件，另檢測其key(內部用, 不入聚合入口與文件)
 *
 * 供以key向資料回呼取序列之runStrategy與runStrategies(先於任何策略之執行)共用；key須為有效字串，否則throw，訊息為`invalid ${name}[${i}].key: must be a non-empty string`，不含輸入值：缺key者會以undefined呼叫資料回呼，回呼若不因此拋錯即以不相干之序列進場
 * 快速評估不呼叫資料回呼，其key由其自行檢測(同為非空字串，另須為serieses之自有鍵)
 *
 * @function
 * @param {Object} cond 輸入條件物件，需含key，可含sym、th、opr欄位
 * @param {String} name 輸入錯誤訊息所用之條件陣列名稱字串
 * @param {Number} i 輸入條件於陣列內之索引數字
 * @returns {Object} 回傳物件，同parseCond
 * @example
 *
 * console.log(parseKeyCond({ key: 'sig', sym: '<', th: '0.5' }, 'strategy.conds', 0))
 * // => { gt: false, th: 0.5, isOr: false }
 *
 */
let parseKeyCond = (cond, name, i) => {
    let r = parseCond(cond, name, i)
    if (!isestr(get(cond, 'key'))) {
        throw new Error(`invalid ${name}[${i}].key: must be a non-empty string`)
    }
    return r
}


export { parseMode, chkMode, parseCond, parseKeyCond }
export default parseCond
