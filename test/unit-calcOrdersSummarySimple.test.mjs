import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t20, buildArrOhlc, buildOrder, buildOrders } from './unit-setup.mjs'


//規格來源: src/calcOrdersSummarySimple.mjs
//  calcOrdersSummarySimple: 精簡版, 只算選股熱路徑欄位, 與完整版對應欄位一致


describe('calcOrdersSummarySimple', function() {

    it('對應欄位與完整版一致(numTrade/rWin/uTradeAllMax/uEquityFinal/btDays等)', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let sm = calcOrdersSummarySimple(1000, orders, t00, t20)
        assert.strictEqual(sm.numTrade, 4)
        assert.strictEqual(sm.numTradeFin, 3)
        assert.strictEqual(sm.rWin, '66.67%')
        assert.strictEqual(sm.uTradeAllMax, 200)
        assert.strictEqual(sm.rTradeAllMax, '20.00%')
        assert.ok(approx(sm.uEquityFinal, 1006.7), `uEquityFinal=${sm.uEquityFinal}`)
        assert.strictEqual(sm.btDays, 0)
        assert.strictEqual(sm.btYears, '0.0')
        assert.strictEqual(sm.rEquivalentCumuProfitOrLossFinalNormYear, '0.00%')
        assert.strictEqual(sm.timeOhlcStart, t00)
        assert.strictEqual(sm.timeOhlcEnd, t20)
    })

    it('沒有已平倉單(皆未平倉, 或沒有任何訂單): 最終權益為初始資金, 等效年化為0; 皆同完整版', async function() {
        //規格: 規則帳本R-SUM-02
        for (let uIni of [1000, 2500]) {
            for (let n of [0, 1, 2]) {
                let orders = calcOrdersRatio(ott, await calcOrders(buildArrOhlc(), Array.from({ length: n }, () => buildOrder('long', t00, 100, 1e6, 0.001)), { uIni }))
                let sm = calcOrdersSummarySimple(uIni, orders, '2020-01-01T00:00:00', '2021-01-01T00:00:00')
                assert.deepStrictEqual([sm.numTrade, sm.numTradeFin, sm.uEquityFinal, sm.rEquivalentCumuProfitOrLossFinalNormYear], [n, 0, uIni, '0.00%'])
                let full = calcOrdersSummary(uIni, orders, '2020-01-01T00:00:00', '2021-01-01T00:00:00')
                for (let k of ['numTrade', 'numTradeFin', 'rWin', 'uTradeAllMax', 'rTradeAllMax', 'uEquityFinal', 'btDays', 'btYears', 'rEquivalentCumuProfitOrLossFinalNormYear']) {
                    assert.deepStrictEqual(sm[k], full[k], k)
                }
            }
        }
    })

    it('舊簽章(第一參數為ott函數)與其他非正數之第一參數皆throw, 不錯位計算', async function() {
        //規格: 1.1.70以前之簽章為(ott, uIni, …), 其後移除ott參數而為(uIni, ordersAll, ts, te, opt); 第一參數非正數(含舊呼叫之ott函數)即throw, 訊息固定(V19)且不含輸入值(V20)
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let msg = { message: `invalid uIni: must be a positive number` }
        assert.throws(() => calcOrdersSummarySimple(ott, 1000, orders, t00, t20), msg)
        //R-NUM-06: 判準同settings.uIni(有效數字且大於0), Infinity不是有效數字
        for (let v of [() => 1000, '-1', 'abc', 0, -1, NaN, Infinity, -Infinity, null, undefined, {}, [], true]) {
            assert.throws(() => calcOrdersSummarySimple(v, orders, t00, t20), msg, typeof v)
        }
        //正向對照: 正數與正數之數字字串不被入口檢測拒絕, 且數字字串之摘要與數字逐位相同
        let ref = calcOrdersSummarySimple(1000, orders, t00, t20)
        assert.strictEqual(ref.numTrade, 4)
        for (let v of ['1000', ' 1000 ', '1e3']) {
            assert.deepStrictEqual(calcOrdersSummarySimple(v, orders, t00, t20), ref, v)
        }
    })

})
