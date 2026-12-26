import assert from 'assert'
import ott from '../src/ott.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import runStrategy from '../src/runStrategy.mjs'
import { t00, t04, t08, t12, t20, buildArrOhlc, buildStrategy, buildFunGetSeries } from './unit-setup.mjs'


//規格來源: src/runStrategy.mjs
//  runStrategy(ott, strategy, funGetSeries, opt): 依conds(sym/th/opr)於各時間點判斷觸發下單, 以settings計算止盈止損價格, 再走calcOrders+summary


describe('runStrategy', function() {

    let funGetSeries = buildFunGetSeries()

    it('long策略: sig>0.5於t00與t08下單, t00單止盈於t04, t08單止損於t12', async function() {
        let r = await runStrategy(ott, buildStrategy('long', '>', 0.5), funGetSeries)
        assert.strictEqual(r.orders.length, 2)
        let o0 = r.orders[0]
        assert.strictEqual(o0.mode, 'long')
        assert.strictEqual(o0.timeStart, t00)
        assert.strictEqual(o0.priceStart, 100) //下單時Close
        assert.strictEqual(o0.timeEnd, t04)
        assert.strictEqual(o0.priceEnd, 105) //priceTakeProfit=(1+0.05)*100
        assert.strictEqual(o0.modeResult, 'profit')
        let o1 = r.orders[1]
        assert.strictEqual(o1.timeStart, t08)
        assert.strictEqual(o1.priceStart, 103)
        assert.strictEqual(o1.timeEnd, t12)
        assert.strictEqual(o1.priceEnd, 99.91) //priceStopLoss=(1-0.03)*103
        assert.strictEqual(o1.modeResult, 'loss')
    })

    it('summary附timeOhlcStart/timeOhlcEnd/uIni與統計欄位', async function() {
        let r = await runStrategy(ott, buildStrategy('long', '>', 0.5), funGetSeries)
        assert.strictEqual(r.summary.timeOhlcStart, t00)
        assert.strictEqual(r.summary.timeOhlcEnd, t20)
        assert.strictEqual(r.summary.uIni, 1000)
        assert.strictEqual(r.summary.numTrade, 2)
        assert.strictEqual(r.summary.numTradeFin, 2)
        assert.strictEqual(r.summary.rWin, '50.00%')
    })

    it('mode非long或short時reject', async function() {
        await assert.rejects(runStrategy(ott, { mode: 'x' }, funGetSeries), { message: `invalid strategy.mode: must be one of 'long', 'short'` })
    })

    it('keyOhlc、conds、funGetSeries無效時reject, 訊息為固定詞彙', async function() {
        for (let v of [undefined, null, '', 5, {}]) {
            await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), keyOhlc: v }, funGetSeries), { message: 'invalid strategy.keyOhlc: must be a non-empty string' })
        }
        for (let v of [undefined, null, '', 5, {}, []]) {
            await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: v }, funGetSeries), { message: 'invalid strategy.conds: must be a non-empty array' })
            await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), v), { message: 'invalid funGetSeries: must be a function' })
        }
    })

    it('K線之首根或末根時間非有效時間字串時於計算摘要reject, 不產出值為NaN之摘要', async function() {
        //規格: 規則帳本R-DATE-04
        let mk = (i, time) => async (key) => {
            let arr = await funGetSeries(key)
            return key === 'btc' ? arr.map((v, k) => (k === i ? { ...v, time } : v)) : arr
        }
        for (let time of ['2020-01-01 00:00:00', 'abc', '', undefined]) {
            await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), mk(0, time)), { message: 'invalid timeOhlcStart: must be a time string' })
            await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), mk(5, time)), { message: 'invalid timeOhlcEnd: must be a time string' })
        }
    })

    it('共同時間點以各條件之序列是否有該時間判定: 同一序列之重複列不替另一序列充數, 且取最後一筆; 與快速評估一致', async function() {
        //規格: 規則帳本R-MISS-01
        let sigs = {
            dup: [{ time: t00, param: 1 }, { time: t00, param: 1 }, { time: t08, param: 1 }], //t00重複
            other: [{ time: t08, param: 1 }], //沒有t00
            last: [{ time: t00, param: 1 }, { time: t00, param: 0 }, { time: t08, param: 0 }, { time: t08, param: 1 }], //重複而值不同
            dup3: [{ time: t00, param: 1 }, { time: t00, param: 1 }, { time: t00, param: 1 }, { time: t08, param: 1 }],
        }
        let fgs = async (key) => (key === 'btc' ? funGetSeries('btc') : sigs[key])
        let run = async (conds) => {
            let s = { ...buildStrategy('long', '>', 0.5), conds }
            let ts = (await runStrategy(ott, s, fgs)).orders.map((o) => o.timeStart)
            let session = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: sigs })
            let fast = session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: { uIni: 1000, uTrade: 100, rFee: 0.0005 } }, { withOrders: true })
            assert.deepStrictEqual(fast.orders.map((o) => o.timeStart), ts)
            return ts
        }
        let c = (key, p = {}) => ({ key, sym: '>', th: 0.5, opr: 'and', ...p })
        assert.deepStrictEqual(await run([c('dup'), c('other')]), [t08]) //修前t00之2列使計數達2而進場
        assert.deepStrictEqual(await run([c('other'), c('dup')]), [t08])
        assert.deepStrictEqual(await run([c('dup', { opr: 'or' }), c('other', { opr: 'or' })]), [t08])
        assert.deepStrictEqual(await run([c('dup3'), c('other')]), [t08]) //3列對2條件
        assert.deepStrictEqual(await run([c('dup')]), [t00, t08]) //只有自身之序列時, 重複列不使該時間點被排除
        assert.deepStrictEqual(await run([c('dup'), c('dup', { th: 0.6 })]), [t00, t08]) //同一序列用於兩條件
        assert.deepStrictEqual(await run([c('last')]), [t08])
        assert.deepStrictEqual(await run([c('last', { sym: '<' })]), [t00])
    })

    it('任一條件缺key或key非有效字串時reject, 先於呼叫資料回呼', async function() {
        //規格: 規則帳本R-COND-01
        let n = 0
        let fgs = async (key) => {
            n++
            return funGetSeries(key === undefined ? 'sig' : key)
        }
        let good = { key: 'sig', sym: '>', th: 0.5, opr: 'and' }
        for (let bad of [{}, { sym: '>' }, { key: '' }, { key: undefined }, { key: null }, { key: 5 }, { key: ['sig'] }, null, 'sig']) {
            await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: [good, bad] }, fgs), { message: 'invalid strategy.conds[1].key: must be a non-empty string' })
            await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: [bad, good] }, fgs), { message: 'invalid strategy.conds[0].key: must be a non-empty string' })
        }
        assert.strictEqual(n, 0)
        //對照: 有效者確會呼叫
        assert.strictEqual((await runStrategy(ott, buildStrategy('long', '>', 0.5), fgs)).orders.length, 2)
        assert.strictEqual(n, 2)
    })

    it('K線之時間重複或倒序時reject, 先於取條件序列', async function() {
        //規格: 規則帳本R-BAR-01
        let arr = buildArrOhlc()
        for (let bad of [[arr[1], arr[0], ...arr.slice(2)], [...arr, arr[5]], [...arr].reverse()]) {
            let keys = []
            let fgs = async (key) => {
                keys.push(key)
                return key === 'btc' ? bad : funGetSeries(key)
            }
            for (let withSummary of [true, false]) {
                await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), fgs, { withSummary }), { message: 'invalid series of strategy.keyOhlc: must be in strictly increasing order of time' })
            }
            assert.deepStrictEqual(keys, ['btc', 'btc'])
        }
    })

    it('觸發棒之Close為0或負數時reject, 不產出值為NaN或反向之損益', async function() {
        //規格: 規則帳本R-MISS-02; 未觸發之棒不受影響
        for (let Close of [0, -5]) {
            let mk = (i) => async (key) => (key === 'btc' ? buildArrOhlc().map((v, k) => (k === i ? { ...v, Close } : v)) : funGetSeries(key))
            await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), mk(2)), { message: 'invalid orders[1].priceStart: must be a positive number' })
            assert.strictEqual((await runStrategy(ott, buildStrategy('long', '>', 0.5), mk(3))).orders.length, 2)
        }
    })

    it('withSummary:false時summary不含統計欄位', async function() {
        let r = await runStrategy(ott, buildStrategy('long', '>', 0.5), funGetSeries, { withSummary: false })
        assert.strictEqual(r.summary.numTrade, undefined)
        assert.strictEqual(r.summary.timeOhlcStart, t00)
    })

})
