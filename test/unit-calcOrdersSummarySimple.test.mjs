import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t20, buildArrOhlc, buildOrders } from './unit-setup.mjs'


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

    it('舊簽章(第一參數為ott函數)與其他非正數之第一參數皆throw, 不錯位計算', async function() {
        //規格: 1.1.70以前之簽章為(ott, uIni, …), 其後移除ott參數而為(uIni, ordersAll, ts, te, opt); 第一參數非正數(含舊呼叫之ott函數)即throw, 訊息固定(V19)且不含輸入值(V20)
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let msg = { message: `invalid uIni: must be a positive number` }
        assert.throws(() => calcOrdersSummarySimple(ott, 1000, orders, t00, t20), msg)
        //正數之數字字串與Infinity依wsemi ispnum為正數(同完整版), 不列入
        for (let v of [() => 1000, '-1', 'abc', 0, -1, NaN, -Infinity, null, undefined, {}, [], true]) {
            assert.throws(() => calcOrdersSummarySimple(v, orders, t00, t20), msg, typeof v)
        }
        //正向對照: wsemi ispnum所收者(正數、正數之數字字串、Infinity)不被入口檢測拒絕
        for (let v of [1000, '1000', Infinity]) {
            assert.strictEqual(calcOrdersSummarySimple(v, orders, t00, t20).numTrade, 4, String(v))
        }
    })

})
