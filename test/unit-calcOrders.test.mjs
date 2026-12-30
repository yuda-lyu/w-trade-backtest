import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcSummary from '../src/calcSummary.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t04, t08, t12, buildArrOhlc, buildOrder, buildOrders, buildTimes } from './unit-setup.mjs'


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

    it('以已結算之訂單改用其他K線重算: 本次未觸發者為未平倉而不留先前之出場、盈虧與權益, 結果與摘要同以未結算之訂單計算者', async function() {
        //規格: 規則帳本R-ORD-01
        let KEYS = ['timeEnd', 'priceEnd', 'modeResult', 'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity']
        let full = buildArrOhlc()
        let sum = async (os, arr) => {
            let { timeTest, ...s } = await calcSummary(ott, 1000, os, t00, arr[arr.length - 1].time)
            assert.ok(timeTest)
            return s
        }
        let nBack = 0
        for (let len of [1, 2, 3, 4, 6]) {
            let arr = full.slice(0, len)
            for (let withRatio of [false, true]) {
                let ref = await calcOrders(arr, buildOrders(), { uIni: 1000 })
                //以全部K線結算後, 同一批物件改以較短者重算
                let os = await calcOrders(full, buildOrders(), { uIni: 1000 })
                if (withRatio) {
                    os = calcOrdersRatio(ott, os)
                    assert.ok(os[0].dayHold !== undefined && os[0].rProfitOrLossDay !== undefined, '鑑別前提')
                }
                let nFin0 = os.filter((o) => o.modeResult !== '').length
                assert.strictEqual(nFin0, 3)
                let rs = await calcOrders(arr, os, { uIni: 1000 })
                rs.forEach((o, i) => {
                    let e = ref[i]
                    if (e.modeResult === '') {
                        nBack += i < 3 ? 1 : 0
                        //結算欄皆為空字串(原未平倉之D單沒有盈虧欄者不新增)
                        assert.deepStrictEqual(KEYS.map((k) => o[k]), i < 3 ? KEYS.map(() => '') : KEYS.map((k) => e[k]), `${len} ${i}`)
                        assert.deepStrictEqual(['dayHold', 'rProfitOrLossDay'].filter((k) => k in o), [], `${len} ${i}`)
                    }
                    else {
                        assert.deepStrictEqual(KEYS.map((k) => o[k]), KEYS.map((k) => e[k]), `${len} ${i}`)
                    }
                    for (let k of ['mode', 'timeStart', 'priceStart', 'uTrade', 'priceTakeProfit', 'priceStopLoss', 'uFee']) {
                        assert.strictEqual(o[k], e[k])
                    }
                })
                assert.deepStrictEqual(await sum(rs, arr), await sum(ref, arr), `${len}`)
            }
        }
        assert.strictEqual(nBack, (3 + 2 + 2) * 2) //只有1根者A、B、C皆退回, 2根與3根者B、C退回, 4根以上者皆同
    })

    it('重算時priceStart改為缺值之已結算訂單亦為未平倉; 原未平倉之訂單不新增、不改動任何欄位', async function() {
        //規格: 規則帳本R-ORD-01、R-MISS-02
        for (let v of [null, undefined, '']) {
            let os = await calcOrders(buildArrOhlc(), [buildOrder('long', t00, 100, 105, 97)], { uIni: 1000 })
            assert.strictEqual(os[0].modeResult, 'profit')
            os[0].priceStart = v
            let [o] = await calcOrders(buildArrOhlc(), os, { uIni: 1000 })
            assert.deepStrictEqual([o.timeEnd, o.priceEnd, o.modeResult, o.uProfitOrLoss, o.uEquity], ['', '', '', '', ''])
        }
        //只留有結果或只留有出場時間者, 亦為先前結算之殘留
        for (let part of [{ modeResult: 'profit', timeEnd: '' }, { modeResult: '', timeEnd: t04 }]) {
            let [o] = await calcOrders(buildArrOhlc(), [{ ...buildOrder('long', t00, 100, 200, 50), ...part, priceEnd: 105, uProfitOrLoss: 4.9, uEquity: 1004.9, dayHold: 1 }], { uIni: 1000 })
            assert.deepStrictEqual([o.timeEnd, o.priceEnd, o.modeResult, o.uProfitOrLoss, o.uEquity, 'dayHold' in o], ['', '', '', '', '', false], JSON.stringify(part))
        }
        let extra = { ...buildOrder('long', t00, 100, 200, 50), memo: 'x', dayHold: 5, uEquity: null }
        let [o] = await calcOrders(buildArrOhlc(), [{ ...extra }], { uIni: 1000 })
        assert.deepStrictEqual(o, extra)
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

    it('首根K線之時間非字串者, 其後各單皆仍判定該根: 結果同單獨給該單者', async function() {
        //規格: 規則帳本R-ORD-02; 只有不晚於下單時間之根對其後之訂單不再判定
        let rows = [null, t00, t04, t08].map((time) => ({ time, High: time === null ? 101 : 100.1, Low: 99.9, Close: 100 }))
        let mk = () => [buildOrder('long', t04, 100, 105, 97), buildOrder('long', t04, 100, 100.5, 97)]
        let run = async (orders) => (await calcOrders(rows, orders, { uIni: 1000 })).map((o) => [o.modeResult, o.priceEnd])
        assert.deepStrictEqual(await run(mk().slice(1)), [['profit', 100.5]])
        assert.deepStrictEqual(await run(mk()), [['', ''], ['profit', 100.5]])
    })

    it('各單皆自其下單時間之次根起判定: 同時刻之多單、相隔數根之各單與亂序給者皆不因他單已略過之K線而漏判', async function() {
        //規格: 規則帳本R-ORD-02
        let times = buildTimes(10)
        let arr = times.map((time) => ({ time, Open: 100, High: 106, Low: 99, Close: 100 })) //每根皆觸及止盈105
        for (let ks of [[0, 0], [0, 0, 1], [1, 1, 1], [2, 2, 5, 5], [0, 3, 3, 8], [8, 3, 0, 3], [9, 9], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]) {
            let rs = await calcOrders(arr, ks.map((k) => buildOrder('long', times[k], 100, 105, 97)), { uIni: 1000 })
            let sorted = ks.slice().sort((a, b) => a - b)
            assert.deepStrictEqual(rs.map((o) => [o.timeStart, o.timeEnd]), sorted.map((k) => [times[k], times[k + 1] ?? '']), JSON.stringify(ks))
        }
    })

    it('耗時: 2千單各於次根出場者(2萬根K線), 不到同一行程內只有1單者之二十倍', async function() {
        //規格: 規則帳本R-ORD-02; 各單只走訪其持倉期間之K線, 不隨全部根數增加. 逐單重走全部K線者約兩百倍; 各取3次之最小值而比其比值, 不比絕對時間
        this.timeout(120000)
        let n = 20000
        let arr = buildTimes(n).map((time) => ({ time, Open: 100, High: 106, Low: 99, Close: 100 }))
        let ms = async (m) => {
            let r = Infinity
            for (let i = 0; i < 3; i++) {
                let os = Array.from({ length: m }, (v, j) => buildOrder('long', arr[j * (n / m)].time, 100, 105, 97))
                let t = performance.now()
                let rs = await calcOrders(arr, os, { uIni: 1000 })
                r = Math.min(r, performance.now() - t)
                assert.ok(rs.every((o, j) => o.timeEnd === arr[j * (n / m) + 1].time), `${m}單之出場時間`)
            }
            return r
        }
        let one = await ms(1)
        let many = await ms(2000)
        assert.ok(many < one * 20, `1單${one.toFixed(1)}ms, 2000單${many.toFixed(1)}ms`)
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
