import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t20, buildArrOhlc, buildOrders, BAD_TIMES, TIME_PAIRS, TIME_MIXED } from './unit-setup.mjs'


//規格來源: src/calcOrdersSummary.mjs
//  calcOrdersSummary(uIni, ordersAll, timeOhlcStart, timeOhlcEnd): 統計交易次數/勝率/最大回撤/最大持倉/夏普值/最終權益等


describe('calcOrdersSummary', function() {

    let buildSummary = async () => {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        orders = calcOrdersRatio(ott, orders)
        return calcOrdersSummary(1000, orders, t00, t20)
    }

    it('交易次數與勝率: 4筆共3筆已平倉, 2勝1敗, rWin=66.67%', async function() {
        let sm = await buildSummary()
        assert.strictEqual(sm.numTrade, 4)
        assert.strictEqual(sm.numTradeFin, 3)
        assert.strictEqual(sm.numTradeUnsettled, 1)
        assert.strictEqual(sm.rWin, '66.67%')
    })

    it('最大回撤: uEquity自1004.9降至1001.8, uDrawdownMax=3.1, rDrawdownMax=3.1/1004.9=0.31%', async function() {
        let sm = await buildSummary()
        assert.ok(approx(sm.uDrawdownMax, 3.1), `uDrawdownMax=${sm.uDrawdownMax}`)
        assert.strictEqual(sm.rDrawdownMax, '0.31%')
        //等效最大回撤 = 3.1/(1004.9-1000+200) = 1.51%
        assert.strictEqual(sm.rEquivalentDrawdownMax, '1.51%')
    })

    it('最大持倉: t08時A已平倉而B/C在倉共200, rTradeAllMax=20.00%, numTradeAllMax=2', async function() {
        let sm = await buildSummary()
        assert.strictEqual(sm.uTradeAllMax, 200)
        assert.strictEqual(sm.rTradeAllMax, '20.00%')
        assert.strictEqual(sm.numTradeAllMax, 2)
    })

    it('最終權益與盈虧: uEquityFinal=1006.7, uCumuProfitOrLossFinal=6.7, 等效盈虧=6.7/200=3.35%', async function() {
        let sm = await buildSummary()
        assert.ok(approx(sm.uEquityFinal, 1006.7), `uEquityFinal=${sm.uEquityFinal}`)
        assert.ok(approx(sm.uCumuProfitOrLossFinal, 6.7), `uCumuProfitOrLossFinal=${sm.uCumuProfitOrLossFinal}`)
        assert.strictEqual(sm.rCumuProfitOrLossFinal, '0.67%')
        assert.strictEqual(sm.rEquivalentCumuProfitOrLossFinal, '3.35%')
    })

    it('夏普值: 日報酬{0.049,-0.031,0.049}加權計算, rSharpe=(0.0223/0.0462)*sqrt(252)=7.676', async function() {
        let sm = await buildSummary()
        assert.ok(approx(sm.rSharpe, 7.6758, 0.01), `rSharpe=${sm.rSharpe}`)
    })

    it('回測時長: 同日內btDays=0, btYears=0.0, 年化與等效年化為0.00%', async function() {
        let sm = await buildSummary()
        assert.strictEqual(sm.btDays, 0)
        assert.strictEqual(sm.btYears, '0.0')
        assert.strictEqual(sm.rCumuProfitOrLossFinalNormYear, '0.00%')
        assert.strictEqual(sm.rEquivalentCumuProfitOrLossFinalNormYear, '0.00%')
    })

    it('uIni非正數時throw', function() {
        //規格: uIni非正數即throw, 訊息依V19且不含輸入值
        assert.throws(() => {
            calcOrdersSummary(0, [], t00, t20)
        }, { message: `invalid uIni: must be a positive number` })
    })

    it('timeOhlcStart、timeOhlcEnd非有效時間字串或一帶一不帶時差時throw, 訊息不含輸入值, 不產出值為NaN之摘要', function() {
        //規格: 規則帳本R-DATE-04
        for (let v of [...BAD_TIMES, '', undefined, null]) {
            assert.throws(() => calcOrdersSummary(1000, [], v, t20), { message: 'invalid timeOhlcStart: must be a time string' })
            assert.throws(() => calcOrdersSummary(1000, [], t00, v), { message: 'invalid timeOhlcEnd: must be a time string' })
        }
        for (let [ts, te] of TIME_MIXED) {
            assert.throws(() => calcOrdersSummary(1000, [], ts, te), { message: 'invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one' })
        }
        //對照: 有效之各種寫法照常計算
        for (let [ts, te, days] of TIME_PAIRS) {
            assert.strictEqual(calcOrdersSummary(1000, [], ts, te).btDays, days)
        }
    })

    it('ordersAll內有訂單未給timeStart時throw, 訊息不含輸入值', function() {
        let msg = { message: 'invalid ordersAll: must be an array of orders with a non-empty timeStart string' }
        for (let timeStart of [undefined, null, '', 5]) {
            assert.throws(() => calcOrdersSummary(1000, [{ timeStart, uTrade: 100, modeResult: '' }], t00, t20), msg)
        }
    })

    it('沒有已平倉單(皆未平倉, 或沒有任何訂單): 最終權益為初始資金, 累計盈虧與年化、等效年化為0; 其他欄不因此改變', async function() {
        //規格: 規則帳本R-SUM-02
        let unsettled = () => buildOrders().map((o) => ({ ...o, priceTakeProfit: o.mode === 'long' ? 1e6 : 0.001, priceStopLoss: o.mode === 'long' ? 0.001 : 1e6 }))
        for (let uIni of [1000, 2500]) {
            for (let n of [1, 4]) {
                let orders = calcOrdersRatio(ott, await calcOrders(buildArrOhlc(), unsettled().slice(0, n), { uIni }))
                assert.ok(orders.every((o) => o.modeResult === ''), '鑑別前提')
                let sm = calcOrdersSummary(uIni, orders, '2020-01-01T00:00:00', '2021-01-01T00:00:00')
                assert.deepStrictEqual([sm.numTrade, sm.numTradeFin, sm.numTradeUnsettled], [n, 0, n])
                assert.deepStrictEqual([sm.uEquityFinal, sm.uCumuProfitOrLossFinal, sm.rCumuProfitOrLossFinal], [uIni, 0, '0.00%'])
                assert.deepStrictEqual([sm.rCumuProfitOrLossFinalNormYear, sm.rEquivalentCumuProfitOrLossFinal, sm.rEquivalentCumuProfitOrLossFinalNormYear], ['0.00%', '0.00%', '0.00%'])
                assert.deepStrictEqual([sm.rWin, sm.rSharpe, sm.uDrawdownMax, sm.rDrawdownMax, sm.uTradeAllMax], ['%', 0, 0, '', n === 1 ? 100 : 400])
            }
        }
        //零筆訂單
        for (let uIni of [1000, 2500]) {
            let s0 = calcOrdersSummary(uIni, [], '2020-01-01T00:00:00', '2021-01-01T00:00:00')
            assert.deepStrictEqual([s0.numTrade, s0.numTradeFin, s0.numTradeUnsettled], [0, 0, 0])
            assert.deepStrictEqual([s0.uEquityFinal, s0.uCumuProfitOrLossFinal, s0.rCumuProfitOrLossFinal], [uIni, 0, '0.00%'])
            assert.deepStrictEqual([s0.rCumuProfitOrLossFinalNormYear, s0.rEquivalentCumuProfitOrLossFinal, s0.rEquivalentCumuProfitOrLossFinalNormYear], ['0.00%', '0.00%', '0.00%'])
            assert.deepStrictEqual([s0.rWin, s0.rSharpe, s0.uDrawdownMax, s0.rDrawdownMax, s0.uTradeAllMax, s0.rTradeAllMax], ['%', 0, 0, '', 0, ''])
        }
        //有一筆已平倉者照該筆之值
        let orders = calcOrdersRatio(ott, await calcOrders(buildArrOhlc(), [buildOrders()[0], unsettled()[1]], { uIni: 1000 }))
        let s1 = calcOrdersSummary(1000, orders, t00, t20)
        assert.ok(s1.numTradeFin === 1 && approx(s1.uEquityFinal, 1004.9) && s1.rCumuProfitOrLossFinal === '0.49%')
    })

    it('夏普值: 各單之日盈虧比例皆相同者沒有波動, 為0而不因平均值之捨入誤差成為上下限; 有極小差異者照常計算', function() {
        //規格: 規則帳本R-SUM-03
        let mk = (rs, d = 1) => rs.map((r, i) => {
            let day = `${i + 1}`.padStart(2, '0')
            return { mode: 'long', timeStart: `2020-01-${day}T00:00:00`, timeEnd: `2020-01-${day}T20:00:00`, uTrade: 100, modeResult: r < 0 ? 'loss' : 'profit', uProfitOrLoss: 100 * r, rProfitOrLoss: r, uEquity: 1000, uCumuProfitOrLoss: 0, rCumuProfitOrLoss: '0.00%', dayHold: d, rProfitOrLossDay: r }
        })
        let sharpe = (rs, d) => calcOrdersSummary(1000, mk(rs, d), '2020-01-01T00:00:00', '2020-02-01T00:00:00').rSharpe
        let nRaw = 0
        for (let r of [0.049, -0.031, 0.1, 1 / 3, 1e-5, -0.7, 2.3]) {
            for (let n of [2, 3, 7, 10, 28]) {
                for (let d of [1, 3, 0.25]) {
                    assert.strictEqual(sharpe(new Array(n).fill(r), d), 0, `${r} ${n} ${d}`)
                    //鑑別前提: 平均值以加權和計算時確有捨入誤差者
                    let avg = new Array(n).fill(r * d).reduce((a, b) => a + b, 0) / new Array(n).fill(d).reduce((a, b) => a + b, 0)
                    nRaw += avg === r ? 0 : 1
                }
            }
        }
        assert.ok(nRaw > 20, `${nRaw}`)
        assert.strictEqual(sharpe([0, 0, 0]), 0)
        //對照: 日盈虧比例有差異者(含差異極小而夏普值達上下限者)不變
        assert.ok(approx(sharpe([0.049, -0.031, 0.049]), 7.6758, 0.01))
        assert.deepStrictEqual([sharpe([0.05, 0.05, 0.05 + 1e-9]), sharpe([-0.05, -0.05, -0.05 - 1e-9])], [10, -10])
        //界線: 三筆日數各1而為a與a±s者, 標準差恰為s; 恰等於容許值者為0, 稍大者照常計算(a取2的次方使各步皆無捨入)
        let a = 2 ** -50
        let s = 1e-12 * (1 + a)
        assert.deepStrictEqual([a + s - a, a - s - a], [s, -s])
        assert.strictEqual(sharpe([a, a + s, a - s]), 0)
        assert.ok(approx(sharpe([a, a + 2 * s, a - 2 * s]), a / (2 * s) * Math.sqrt(252), 1e-6))
    })

    it('舊簽章(第一參數為ott函數)與其他非正數之第一參數皆throw, 不錯位計算', async function() {
        //規格: 1.1.70以前之簽章為(ott, uIni, …), 其後移除ott參數而為(uIni, ordersAll, timeOhlcStart, timeOhlcEnd, opt); 第一參數非正數(含舊呼叫之ott函數)即throw, 訊息固定(V19)且不含輸入值(V20)
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        orders = calcOrdersRatio(ott, orders)
        let msg = { message: `invalid uIni: must be a positive number` }
        assert.throws(() => calcOrdersSummary(ott, 1000, orders, t00, t20), msg)
        //R-NUM-06: 判準同settings.uIni(有效數字且大於0), Infinity不是有效數字
        for (let v of [() => 1000, '-1', 'abc', -1, NaN, Infinity, -Infinity, null, undefined, {}, [], true]) {
            assert.throws(() => calcOrdersSummary(v, orders, t00, t20), msg, typeof v)
        }
        //正向對照: 正數與正數之數字字串不被入口檢測拒絕, 且數字字串之摘要與數字逐位相同
        let ref = calcOrdersSummary(1000, orders, t00, t20)
        assert.strictEqual(ref.numTrade, 4)
        for (let v of ['1000', ' 1000 ', '1e3']) {
            assert.deepStrictEqual(calcOrdersSummary(v, orders, t00, t20), ref, v)
        }
    })

})
