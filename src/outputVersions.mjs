//outputVersions, 各公開函數之輸出版本; 鍵為聚合匯出(WTradeBacktest.mjs)之函數, 加上須由src/<檔名>.mjs個別匯入之parseCond、ott、barTime、buildBaseUnitNotional
//不列者: genReport、genReportCore(產出供人閱讀之報告頁, 內含產製當下之時刻, 同一輸入每次皆不同, 不作為儲存後再取用之計算結果)
//以檔名為鍵者(parseCond、ott、barTime)之值涵蓋該檔之預設匯出與具名匯出(例: buildOtt、parseMode、sortByBarTime)
//何時加1(以同一輸入、同一選項比較新舊兩版之結果; 值只增不減, 不隨套件版號歸零):
//  原本得出結果, 而新版之結果不同(含多欄或少欄、鍵序、-0與0)  -> 加1
//  原本得出結果, 而新版改為拒絕  -> 加1
//  原本拒絕, 而新版改為得出結果  -> 不加
//  只改訊息文字、效能或文件  -> 不加
//  新增選項, 而未給該選項者結果不變  -> 不加
//  只有另一個函數改變, 而本函數以固定輸入所得之結果不變  -> 不加
//改src後之步驟: 執行node test/tools/genOutputSnap.mjs; 列出之函數為刻意改變者於此加1後再執行一次, 非刻意者還原src之改動


/**
 * 各公開函數之輸出版本
 *
 * 鍵為函數名(parseCond、ott、barTime為src內之檔名，值涵蓋該檔之全部匯出)，值為正整數；同一輸入與選項之計算結果改變(含欄位增減、鍵序、-0與0之別，以及由得出結果改為拒絕)時，該函數之值加1，值只增不減
 * 只改錯誤訊息、效能或文件，新增選項而未給者結果不變，以及原本拒絕之輸入改為得出結果者，值不變
 * 用途：儲存計算結果時一併記下所用函數之值，讀取時與現值不同者即須重新計算；沒有紀錄者視為不明，亦須重新計算
 * genReport與genReportCore產出供人閱讀之報告頁且內含產製時刻，不列
 * 物件已凍結，不可改寫
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-outputVersions.test.mjs Github}
 * @constant
 * @type {Object}
 * @example
 *
 * console.log(outputVersions.runStrategy)
 * // => 1
 *
 * console.log(Object.isFrozen(outputVersions))
 * // => true
 *
 * //儲存時記下所用函數之輸出版本, 讀取時不同者(含沒有紀錄者)重新計算
 * let saved = { versions: { runStrategy: outputVersions.runStrategy }, data: [] }
 * let isUsable = (names) => names.every((k) => saved.versions[k] === outputVersions[k])
 * console.log(isUsable(['runStrategy']), isUsable(['runStrategy', 'calcSummary']))
 * // => true false
 *
 */
let outputVersions = Object.freeze({
    runStrategy: 1,
    runStrategies: 1,
    runStrategiesAndBacktest: 1,
    calcOrders: 1,
    calcOrdersRatio: 1,
    calcOrdersSummary: 1,
    calcOrdersSummarySimple: 1,
    calcSummary: 1,
    closeAndSummaryOrders: 1,
    genKLinesTpSl: 1,
    buildKLinesTpSl: 1,
    loadKLinesTpSl: 1,
    buildStrategyFastSession: 1,
    calcBaseUnitQuantity: 1,
    parseCond: 1,
    ott: 1,
    barTime: 1,
    buildBaseUnitNotional: 1,
})


export default outputVersions
