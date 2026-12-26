import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import { approx, t00, t04, t12, buildArrOhlc, buildOrder, buildOrders } from './unit-setup.mjs'


//規格來源: src/calcOrders.mjs
//  calcOrders(arrOhlc, orders, {uIni}): 依timeStart排序逐單結算, long以Low<=priceStopLoss先判止損, High>=priceTakeProfit判止盈;
//    short以High>=priceStopLoss先判止損, Low<=priceTakeProfit判止盈; 僅檢查time>timeStart之K棒;
//    long盈虧 = uTrade*(priceEnd/priceStart) - uTrade - 2*uFee; short盈虧 = (priceStart-priceEnd)*(uTrade/priceStart) - 2*uFee;
//    並累計uCumuProfitOrLoss/uEquity(自uIni起), modeResult = 盈虧<0 ? 'loss' : 'profit', 未觸發者維持原單(未平倉)


describe('calcOrders', function() {

    it('long止盈: A單於t04以High>=priceTakeProfit結算, 盈虧=100*(105/100)-100-2*0.05=4.9', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let o = orders[0]
        assert.strictEqual(o.timeEnd, t04)
        assert.strictEqual(o.priceEnd, 105)
        assert.strictEqual(o.modeResult, 'profit')
        assert.ok(approx(o.uProfitOrLoss, 4.9), `uProfitOrLoss=${o.uProfitOrLoss}`)
        assert.ok(approx(o.rProfitOrLoss, 0.049), `rProfitOrLoss=${o.rProfitOrLoss}`)
        assert.ok(approx(o.uCumuProfitOrLoss, 4.9), `uCumuProfitOrLoss=${o.uCumuProfitOrLoss}`)
        assert.strictEqual(o.rCumuProfitOrLoss, '0.49%')
        assert.ok(approx(o.uEquity, 1004.9), `uEquity=${o.uEquity}`)
    })

    it('long止損: B單於t12以Low<=priceStopLoss結算, 盈虧=100*(101.85/105)-100-0.1=-3.1', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let o = orders[1]
        assert.strictEqual(o.timeEnd, t12)
        assert.strictEqual(o.priceEnd, 101.85)
        assert.strictEqual(o.modeResult, 'loss')
        assert.ok(approx(o.uProfitOrLoss, -3.1), `uProfitOrLoss=${o.uProfitOrLoss}`)
        assert.ok(approx(o.uCumuProfitOrLoss, 1.8), `uCumuProfitOrLoss=${o.uCumuProfitOrLoss}`)
        assert.strictEqual(o.rCumuProfitOrLoss, '0.18%')
        assert.ok(approx(o.uEquity, 1001.8), `uEquity=${o.uEquity}`)
    })

    it('short止盈: C單於t12以Low<=priceTakeProfit結算, 盈虧=(103-97.85)*(100/103)-0.1=4.9', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let o = orders[2]
        assert.strictEqual(o.timeEnd, t12)
        assert.strictEqual(o.priceEnd, 97.85)
        assert.strictEqual(o.modeResult, 'profit')
        assert.ok(approx(o.uProfitOrLoss, 4.9), `uProfitOrLoss=${o.uProfitOrLoss}`)
        assert.ok(approx(o.uCumuProfitOrLoss, 6.7), `uCumuProfitOrLoss=${o.uCumuProfitOrLoss}`)
        assert.strictEqual(o.rCumuProfitOrLoss, '0.67%')
        assert.ok(approx(o.uEquity, 1006.7), `uEquity=${o.uEquity}`)
    })

    it('未觸發止盈止損: D單維持未平倉(modeResult為空字串)', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let o = orders[3]
        assert.strictEqual(o.timeEnd, '')
        assert.strictEqual(o.priceEnd, '')
        assert.strictEqual(o.modeResult, '')
    })

    it('mode非long或short時reject, 先於改寫任何訂單; 訊息指明為第幾筆且不含輸入值', async function() {
        //規格: 規則帳本R-COND-01(mode給了或未給而非'long'、'short'者拒絕, 不可當成另一方向結算)
        for (let v of ['Long', 'SHORT', 'buy', '', ' long', undefined, null, 1, true, {}, ['long']]) {
            let os = buildOrders()
            os[2].mode = v
            let snap = structuredClone(os)
            await assert.rejects(calcOrders(buildArrOhlc(), os, { uIni: 1000 }), { message: `invalid orders[2].mode: must be one of 'long', 'short'` })
            assert.deepStrictEqual(os, snap) //前兩筆本可結算, 亦未被改寫
        }
        //索引為所給陣列之次序, 不是依timeStart排序後之次序
        let os = buildOrders().reverse()
        os[0].mode = 'x'
        await assert.rejects(calcOrders(buildArrOhlc(), os, { uIni: 1000 }), { message: `invalid orders[0].mode: must be one of 'long', 'short'` })
        //對照: 沒有訂單者不因此reject
        assert.deepStrictEqual(await calcOrders(buildArrOhlc(), [], { uIni: 1000 }), [])
    })

    it('priceStart為0或負數(含數字字串)時reject, 先於改寫任何訂單; 缺值者維持未平倉', async function() {
        //規格: 規則帳本R-MISS-02(進場價不是正數者無從計算盈虧; 缺值為未進場, 維持未平倉)
        for (let v of [0, -0, -1, -1e-9, '0', '-5', ' 0 ']) {
            let os = buildOrders()
            os[1].priceStart = v
            let snap = structuredClone(os)
            await assert.rejects(calcOrders(buildArrOhlc(), os, { uIni: 1000 }), { message: 'invalid orders[1].priceStart: must be a positive number' }, String(v))
            assert.deepStrictEqual(os, snap)
        }
        for (let v of [null, undefined, '', NaN, Infinity]) {
            let os = buildOrders()
            os[1].priceStart = v
            let rs = await calcOrders(buildArrOhlc(), os, { uIni: 1000 })
            assert.strictEqual(rs[1].modeResult, '', String(v))
            assert.strictEqual(rs[0].modeResult, 'profit')
        }
        //對照: 極小之正數照算
        let os = [buildOrder('long', t00, 1e-9, 2e-9, 5e-10)]
        assert.strictEqual((await calcOrders([{ time: t00 }, { time: t04, High: 3e-9, Low: 1e-9, Close: 1e-9 }], os, { uIni: 1000 }))[0].modeResult, 'profit')
    })

    it('訂單或K線之時間非字串者無從比較先後, 不略過任何K線: 訂單自首根起判定', async function() {
        for (let v of [undefined, null]) {
            let [o] = await calcOrders(buildArrOhlc(), [{ ...buildOrder('long', t00, 100, 105, 97), timeStart: v }], { uIni: 1000 })
            assert.strictEqual(o.timeEnd, t04, `${v}`)
        }
        //首根即觸及止盈: 有進場時間者不計該根, 無進場時間者計入
        let run = async (timeStart) => (await calcOrders(buildArrOhlc(), [{ ...buildOrder('long', t00, 100, 100.1, 97), timeStart }], { uIni: 1000 }))[0].timeEnd
        assert.deepStrictEqual([await run(t00), await run(undefined)], [t04, t00])
    })

    it('K線之時間重複或倒序時reject, 先於改寫任何訂單; 時差不同者以時刻判定', async function() {
        //規格: 規則帳本R-BAR-01(K線之時間須嚴格遞增)
        let msg = { message: 'invalid arrOhlc: must be in strictly increasing order of time' }
        let swap = (i, j) => {
            let arr = buildArrOhlc()
            let v = arr[i]
            arr[i] = arr[j]
            arr[j] = v
            return arr
        }
        let bads = {
            swapHead: swap(0, 1),
            swapTail: swap(4, 5),
            reversed: buildArrOhlc().reverse(),
            dupMid: buildArrOhlc().flatMap((v, i) => (i === 2 ? [v, { ...v, High: 200 }] : [v])),
            dupLast: buildArrOhlc().flatMap((v, i) => (i === 5 ? [v, v] : [v])),
        }
        for (let [k, arr] of Object.entries(bads)) {
            let os = buildOrders()
            let snap = structuredClone(os)
            await assert.rejects(calcOrders(arr, os, { uIni: 1000 }), msg, k)
            assert.deepStrictEqual(os, snap, k)
        }
        //時刻遞增而字串次序相反(時差由+14:00改為Z)者可用; 字串遞增而時刻倒序者reject
        let bar = (time) => ({ time, High: 1, Low: 1, Close: 1 })
        assert.deepStrictEqual(await calcOrders([bar('2020-01-03T02:00:00+14:00'), bar('2020-01-03T00:00:00Z')], [], { uIni: 1000 }), [])
        await assert.rejects(calcOrders([bar('2020-01-03T00:00:00Z'), bar('2020-01-03T02:00:00+14:00')], [], { uIni: 1000 }), msg)
        //同一時刻之兩種寫法為重複
        await assert.rejects(calcOrders([bar('2020-01-03T00:00:00Z'), bar('2020-01-03T08:00:00+08:00')], [], { uIni: 1000 }), msg)
        //對照: 單根與沒有K線者不因此reject
        assert.deepStrictEqual(await calcOrders([bar(t00)], [], { uIni: 1000 }), [])
        assert.deepStrictEqual(await calcOrders([], [], { uIni: 1000 }), [])
    })

})
