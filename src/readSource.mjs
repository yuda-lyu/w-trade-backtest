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


/**
 * 建立指定時間範圍之序列查詢函數(內部用, 不入聚合入口與文件)
 *
 * 只讀取keys所列之數據檔，起訖時間亦只由這些檔判斷：夾內未使用之檔不讀取，其起訖較短或內容無效皆不影響
 * keys內查無數據檔者(含不可作為檔名者)略過，其後以該鍵查詢時由回傳之函數reject：多策略回測時只有用到該鍵之策略列為略過，不使全部策略失敗；數據檔存在而內容無效，或起訖時間超出所用各檔之範圍者照舊reject
 *
 * @function
 * @param {Object} wdp 輸入w-data-tdprovide之數據提供器物件
 * @param {Array} keys 輸入鍵字串陣列
 * @param {String} timeStart 輸入起始秒時間字串
 * @param {String} timeEnd 輸入結束秒時間字串
 * @returns {Promise} 回傳Promise，resolve為依鍵查詢序列之async函數
 * @example
 *
 * let funGetSeries = await buildGetSeries(WDataTdprovide('./data-ohlc', './data-param'), ['btc', 'sig'], '2020-01-01T00:00:00', '2020-01-01T20:00:00')
 *
 */
let buildGetSeries = async (wdp, keys, timeStart, timeEnd) => {
    let ks = []
    for (let key of keys) {
        try {
            await wdp.getTimeSeries(key)
            ks.push(key)
        }
        catch (err) {
            if (!isErrKey(err)) {
                throw err
            }
        }
    }
    return wdp.buildGetTimeSeriesByTimeRange(timeStart, timeEnd, { keys: ks })
}


//isErrKey, 是否為查無數據檔或鍵不可作為檔名之錯誤(訊息為w-data-tdprovide所定之固定詞彙; 內部用, 不入文件)
let isErrKey = (err) => String(get(err, 'message', '')).startsWith('invalid key: ')


export { chkFdRead, getStrategyKeys, buildGetSeries }
export default buildGetSeries
