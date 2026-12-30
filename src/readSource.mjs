import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'


/**
 * 檢測讀取之資料夾(內部用, 不入聚合入口與文件)
 *
 * 供runStrategiesAndBacktest、closeAndSummaryOrders與buildKLinesTpSl共用；須為既存之資料夾，否則throw，訊息為`invalid ${name}: must be an existing folder`，不含輸入值
 * 只供讀取，故指向資料夾之連結(符號連結、junction)可用，指向不存在處之連結視同不存在；寫入目標不用本函數(維持不經連結寫出)
 *
 * @function
 * @param {*} fd 輸入資料夾路徑
 * @param {String} name 輸入錯誤訊息所用之名稱字串
 * @returns {undefined} 無回傳，無效時throw
 * @example
 *
 * chkFdRead('./data-ohlc', 'fdOhlc')
 *
 */
let chkFdRead = (fd, name) => {
    if (!fsIsFolder(fd, { followLink: true })) {
        throw new Error(`invalid ${name}: must be an existing folder`)
    }
}


/**
 * 取得各策略所用之數據檔之鍵(內部用, 不入聚合入口與文件)
 *
 * 為各策略之keyOhlc與各條件之key，重複者只列一次；策略之形狀於此不檢測(由runStrategies檢測，無效者列於其skipped)，非有效字串之鍵不列
 *
 * @function
 * @param {Array} strategies 輸入策略陣列
 * @returns {Array} 回傳鍵字串陣列
 * @example
 *
 * console.log(getStrategyKeys([{ keyOhlc: 'btc', conds: [{ key: 'sig' }, { key: 'ma' }] }, { keyOhlc: 'btc', conds: [{ key: 'sig' }] }]))
 * // => [ 'btc', 'sig', 'ma' ]
 *
 */
let getStrategyKeys = (strategies) => {
    let keys = new Set()
    let add = (v) => {
        if (isestr(v)) {
            keys.add(v)
        }
    }
    each(strategies, (strategy) => {
        add(get(strategy, 'keyOhlc'))
        let conds = get(strategy, 'conds')
        if (isarr(conds)) {
            each(conds, (cond) => {
                add(get(cond, 'key'))
            })
        }
    })
    return [...keys]
}


export { chkFdRead, getStrategyKeys }
export default chkFdRead
