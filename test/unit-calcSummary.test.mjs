import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcSummary from '../src/calcSummary.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t20, buildArrOhlc, buildOrders, BAD_TIMES, TIME_PAIRS, TIME_MIXED } from './unit-setup.mjs'


//規格來源: src/calcSummary.mjs
//  calcSummary(ott, uIni, orders, timeOhlcStart, timeOhlcEnd): 重算累積收益後執行ratio+summary, 另附timeTest/timeOhlcStart/timeOhlcEnd/uIni


describe('calcSummary', function() {

    it('重算累積收益後回傳完整摘要, 附timeTest/timeOhlcStart/timeOhlcEnd/uIni', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let sm = await calcSummary(ott, 1000, orders, t00, t20)
        assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(sm.timeTest), `timeTest=${sm.timeTest}`)
        assert.strictEqual(sm.timeOhlcStart, t00)
        assert.strictEqual(sm.timeOhlcEnd, t20)
        assert.strictEqual(sm.uIni, 1000)
        assert.strictEqual(sm.numTrade, 4)
        assert.strictEqual(sm.rWin, '66.67%')
        assert.ok(approx(sm.uEquityFinal, 1006.7), `uEquityFinal=${sm.uEquityFinal}`)
    })

    it('timeOhlcStart、timeOhlcEnd非有效時間字串或一帶一不帶時差時reject且先於改寫任何訂單, 訊息不含輸入值', async function() {
        //規格: 規則帳本R-DATE-04
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let before = JSON.stringify(orders)
        for (let v of [...BAD_TIMES, '', undefined, null]) {
            await assert.rejects(calcSummary(ott, 5000, orders, v, t20), { message: 'invalid timeOhlcStart: must be a time string' })
            await assert.rejects(calcSummary(ott, 5000, orders, t00, v), { message: 'invalid timeOhlcEnd: must be a time string' })
        }
        for (let [ts, te] of TIME_MIXED) {
            await assert.rejects(calcSummary(ott, 5000, orders, ts, te), { message: 'invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one' })
        }
        assert.strictEqual(JSON.stringify(orders), before)
        //對照: 有效之各種寫法照常計算
        for (let [ts, te, days] of TIME_PAIRS) {
            assert.strictEqual((await calcSummary(ott, 1000, [], ts, te)).btDays, days)
        }
    })

})
