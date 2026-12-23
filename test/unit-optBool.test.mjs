import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genReport from '../src/genReport.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import runStrategy from '../src/runStrategy.mjs'
import runStrategies from '../src/runStrategies.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import ott from '../src/ott.mjs'
import { t00, t08, t20, buildArrOhlc, buildArrSig, buildOrders, buildStrategy, buildFunGetSeries, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-BOOL-01(跨套件規格〈輸入參數之檢測機制〉K3、V5), 各函數JSDoc之布林選項
//  R-BOOL-01: 布林選項以wsemi getOptReader之rd加isbol讀取, 給了而非布林(真假皆論)者用預設, 不以真假值轉換


let fdTmp = buildFdTmp('optBool')

//NON_BOOL, 非布林之值(含轉換後為真者與為假者)
let NON_BOOL = [0, 1, '', 'false', 'true', 'yes', NaN, null, undefined, {}, [], Object(false), Object(true)]


describe('布林選項之讀取', function() {

    let fdOhlc = path.resolve(fdTmp, 'data-ohlc')
    let fdParam = path.resolve(fdTmp, 'data-param')
    let fpOrders = path.resolve(fdTmp, 'gr', 'orders.json')
    let ordersFromBars = null
    let settled = null

    before(async function() {
        for (let fd of [fdOhlc, fdParam, path.dirname(fpOrders)]) {
            fs.mkdirSync(fd, { recursive: true })
        }
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        fs.writeFileSync(path.resolve(fdParam, 'sig.json'), JSON.stringify(buildArrSig()), 'utf8')
        settled = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        fs.writeFileSync(fpOrders, JSON.stringify(settled), 'utf8')
        let fpJson = path.resolve(fdTmp, 'c.json')
        await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5] })
        ordersFromBars = loadKLinesTpSl(fpJson).ordersFromBars
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //files, 以全新之輸出資料夾執行並回傳寫出之檔名
    let nFd = 0
    let files = async (fn) => {
        let fd = path.resolve(fdTmp, `out-${nFd++}`)
        await fn(fd)
        return fs.existsSync(fd) ? fs.readdirSync(fd).sort() : []
    }

    let strategies = [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }]
    let rsab = (o) => files((fd) => runStrategiesAndBacktest(ott, fdOhlc, fdParam, strategies, t00, t20, fd, { writeReport: false, ...o }))
    let caso = (o) => files((fd) => closeAndSummaryOrders(ott, fdOhlc, fdParam, 1000, t00, t20, 'btc', buildOrders(), fd, { writeReport: false, ...o }))

    //sites, [說明, 選項名, 預設值, 執行函數(回傳可觀察之結果)]
    let sites = [
        ['runStrategy', 'withCalcOrderProfitOrLoss', true, async (o) => (await runStrategy(ott, buildStrategy('long', '>', 0.5), buildFunGetSeries(), { withSummary: false, ...o })).orders.map((v) => v.modeResult)],
        ['runStrategy', 'withSummary', true, async (o) => (await runStrategy(ott, buildStrategy('long', '>', 0.5), buildFunGetSeries(), o)).summary.numTrade],
        ['runStrategies', 'withCalcOrderProfitOrLoss', true, async (o) => (await runStrategies(ott, strategies, buildFunGetSeries(), { withSummary: false, ...o })).orders.map((v) => v.modeResult)],
        ['runStrategies', 'withSummary', true, async (o) => (await runStrategies(ott, strategies, buildFunGetSeries(), o)).summary.numTrade],
        ['runStrategiesAndBacktest', 'writeOrders', true, rsab],
        ['runStrategiesAndBacktest', 'writeSummary', true, rsab],
        ['runStrategiesAndBacktest', 'writeReport', true, rsab],
        ['closeAndSummaryOrders', 'writeOrders', true, caso],
        ['closeAndSummaryOrders', 'writeSummary', true, caso],
        ['closeAndSummaryOrders', 'writeReport', true, caso],
        ['genReport', 'withWriteSummary', false, (o) => files((fd) => genReport(ott, fpOrders, { fpOut: path.resolve(fd, 'r.html'), ...o }))],
        ['calcOrdersSummarySimple', 'skipSort', false, async (o) => calcOrdersSummarySimple(1000, [settled[1], settled[0]], t00, t20, o).uEquityFinal],
        ['ordersFromBars', 'skipSort', false, async (o) => ordersFromBars('long', 5, [t08, t00], o).map((v) => v.timeStart)],
        ['evaluate', 'withOrders', false, async (o) => {
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } })
            return Object.keys(sess.evaluate({ conds: [{ key: 'sig', th: 0.5 }], tp: 0.05, sl: 0.03 }, o))
        }],
    ]

    for (let [where, key, def, fn] of sites) {

        it(`${where}之opt.${key}: 非布林者用預設${def}`, async function() {
            let ref = await fn({ [key]: def })
            assert.notDeepEqual(await fn({ [key]: !def }), ref, '鑑別前提: true與false之結果須不同')
            for (let v of NON_BOOL) {
                assert.deepEqual(await fn({ [key]: v }), ref, `${typeof v}:${String(v)}`)
            }
        })

    }

})
