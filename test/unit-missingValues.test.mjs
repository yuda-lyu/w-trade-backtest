import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import toNum from '../src/toNum.mjs'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import calcOrders from '../src/calcOrders.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genKLinesTpSl from '../src/genKLinesTpSl.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import runStrategy from '../src/runStrategy.mjs'
import ott from '../src/ott.mjs'
import { mulberry32, buildTimes, t00, t04, t08, t12, t16, t20, buildArrOhlc, buildOrder, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-MISS-01、R-MISS-02(資料內之缺值), src/toNum.mjs(內部用, 不入聚合入口)
//  缺值為null、undefined、空字串與其他不能轉為有限數者; 數字字串不是缺值, 其結果與給數字者相同
//  R-MISS-01: 因子序列之值為缺值者, 用到該值之條件不成立('>'與'<'皆同); 該時間點不存在者維持整棒跳過; runStrategy與快速評估之結果一致
//  R-MISS-02: K線之High、Low為缺值者, 用到該值之止盈或止損判定不成立, 另一側照常; Close為缺值者該棒不進場;
//    訂單之priceStopLoss、priceTakeProfit為缺值者該側不觸發, priceStart為缺值者不結算; 皆不以0成交


let fdTmp = buildFdTmp('missingValues')

//MISS, 各種缺值(數字字串以外之字串、非有限數、非數字)
let MISS = [null, undefined, '', ' ', 'abc', 'NaN', NaN, Infinity, -Infinity, true, false, {}, []]

let st = { uIni: 1000, uTrade: 100, rFee: 0.0005 }

//runBoth, 以同一輸入執行runStrategy與快速評估(摘要路徑與訂單路徑), 三者須一致, 回傳訂單
let runBoth = async ({ arrOhlc, serieses, conds, tp, sl, mode, settings = st }, tag = '') => {
    let fgs = async (key) => (key === 'ohlc' ? arrOhlc : serieses[key])
    let ro = await runStrategy(ott, { mode, keyOhlc: 'ohlc', conds, settings: { ...settings, rTakeProfit: tp, rStopLoss: sl } }, fgs)
    let ses = buildStrategyFastSession({ arrOhlc, mode, serieses })
    let input = { conds, tp, sl, settings }
    let rf = ses.evaluate(input, { withOrders: true })
    assert.deepEqual(ses.evaluate(input), rf.summary, `${tag} 兩評估路徑之摘要`)
    let keys = ['mode', 'timeStart', 'priceStart', 'uTrade', 'priceTakeProfit', 'priceStopLoss', 'timeEnd', 'priceEnd', 'modeResult', 'uFee', 'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity']
    let pick = (o) => ({ ...Object.fromEntries(keys.map((k) => [k, o[k]])), priceStart: Number(o.priceStart) }) //Close為數字字串時runStrategy之priceStart為原字串, 快速評估為轉換值
    assert.deepEqual(rf.orders.map(pick), ro.orders.map(pick), `${tag} 快速評估之訂單`)
    for (let k of ['numTrade', 'numTradeFin', 'rWin', 'uTradeAllMax', 'uEquityFinal', 'btDays']) {
        assert.deepEqual(rf.summary[k], ro.summary[k], `${tag} summary.${k}`)
    }
    return ro.orders
}

//brief, 訂單之起訖時間與出場價
let brief = (orders) => orders.map((o) => [o.timeStart, o.timeEnd, o.priceEnd])


describe('資料內之缺值', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('toNum: 數字原樣(含-0), 數字字串轉為Number, 缺值為NaN', function() {
        for (let v of [0, -1.5, 1e300, 5e-324]) {
            assert.equal(toNum(v), v)
        }
        assert.ok(Object.is(toNum(-0), -0))
        assert.deepEqual(['0', ' 12.5 ', '-1e-3', '.5'].map(toNum), [0, 12.5, -0.001, 0.5])
        for (let v of [...MISS, 5n, Symbol('x'), () => 1, Object(1), [1], '0x10', '1,000', '1e999', new Date(0)]) {
            assert.ok(Number.isNaN(toNum(v)), typeof v)
        }
    })

    describe('R-MISS-01: 因子序列之值', function() {

        //mkSer, 各時間點之值(undefined可作為值; 'none'為該時間點不存在)
        let mkSer = (vs) => [t00, t04, t08, t12, t16, t20].map((time, i) => ({ time, param: vs[i] })).filter((v) => v.param !== 'none')

        it('缺值之條件不成立, 大於與小於皆同; 數字之0與數字字串照常比較', async function() {
            let base = { arrOhlc: buildArrOhlc(), tp: 0.5, sl: 0.5, mode: 'long' }
            for (let v of MISS) {
                let serieses = { a: mkSer([v, 1, v, -1, 1, -1]) }
                //門檻取於0之兩側: 缺值若當成0, 則'<0.5'與'>-0.5'皆成立
                let lt = await runBoth({ ...base, serieses, conds: [{ key: 'a', sym: '<', th: 0.5 }] }, String(v))
                assert.deepEqual(lt.map((o) => o.timeStart), [t12, t20], String(v))
                let gt = await runBoth({ ...base, serieses, conds: [{ key: 'a', sym: '>', th: -0.5 }] }, String(v))
                assert.deepEqual(gt.map((o) => o.timeStart), [t04, t16], String(v))
            }
            //對照: 0與數字字串不是缺值
            for (let v of [0, -0, '0', ' 0.25 ']) {
                let serieses = { a: mkSer([v, 1, v, -1, 1, -1]) }
                let lt = await runBoth({ ...base, serieses, conds: [{ key: 'a', sym: '<', th: 0.5 }] })
                assert.deepEqual(lt.map((o) => o.timeStart), [t00, t08, t12, t20])
            }
        })

        it('or組中缺值者只該條件不成立, 另一條件為真時仍觸發; 該時間點不存在者整棒跳過', async function() {
            let base = { arrOhlc: buildArrOhlc(), tp: 0.5, sl: 0.5, mode: 'long' }
            let conds = [{ key: 'a', sym: '>', th: 0.5, opr: 'or' }, { key: 'b', sym: '>', th: 0.5, opr: 'or' }]
            let b = mkSer([1, 1, 0, 1, 0, 0])
            for (let v of MISS) {
                //t00: a缺值而b真; t04: a不存在而b真; t08: a缺值而b假; t12: a假而b真; t16: a真而b假
                let orders = await runBoth({ ...base, serieses: { a: mkSer([v, 'none', v, 0, 1, 0]), b }, conds }, String(v))
                assert.deepEqual(orders.map((o) => o.timeStart), [t00, t12, t16], String(v))
                //條件之順序對調亦同
                let orders2 = await runBoth({ ...base, serieses: { a: mkSer([v, 'none', v, 0, 1, 0]), b }, conds: [conds[1], conds[0]] }, String(v))
                assert.deepEqual(orders2.map((o) => o.timeStart), [t00, t12, t16], String(v))
            }
        })

        it('and組中任一條件為缺值即不觸發; and與or混用時缺值之or條件不約束其他or條件', async function() {
            let base = { arrOhlc: buildArrOhlc(), tp: 0.5, sl: 0.5, mode: 'short' }
            let serieses = { a: mkSer([null, 1, 1, 1, 1, 1]), b: mkSer([1, null, 1, 1, null, 1]), c: mkSer([1, 1, null, 0, 1, '']) }
            let and = await runBoth({ ...base, serieses, conds: [{ key: 'a', sym: '>', th: 0.5 }, { key: 'b', sym: '>', th: 0.5 }] })
            assert.deepEqual(and.map((o) => o.timeStart), [t08, t12, t20])
            //a須真, 且(b或c)真: t04由c、t08由b、t12由b、t16由c、t20由b
            let mix = await runBoth({ ...base, serieses, conds: [{ key: 'a', sym: '>', th: 0.5 }, { key: 'b', sym: '>', th: 0.5, opr: 'or' }, { key: 'c', sym: '>', th: 0.5, opr: 'or' }] })
            assert.deepEqual(mix.map((o) => o.timeStart), [t04, t08, t12, t16, t20])
        })

        it('同一時間點重複給值時以後者為準, 後者有效則不為缺值, 後者為缺值則為缺值', async function() {
            let base = { arrOhlc: buildArrOhlc(), tp: 0.5, sl: 0.5, mode: 'long' }
            //單一條件之序列, 該時間點之出現次數不等於條件數時runStrategy視為非共同時間點, 故只驗快速評估
            let ev = (a) => buildStrategyFastSession({ arrOhlc: base.arrOhlc, mode: 'long', serieses: { a, b: mkSer([1, 1, 1, 1, 1, 1]) } }).evaluate({ conds: [{ key: 'a', sym: '>', th: 0.5, opr: 'or' }, { key: 'b', sym: '>', th: 0.5, opr: 'or' }], tp: 0.5, sl: 0.5 }).numTrade
            assert.equal(ev([{ time: t00, param: null }, { time: t00, param: 0 }]), 1)
            assert.equal(ev([{ time: t00, param: 0 }, { time: t00, param: null }]), 1)
            assert.equal(ev([]), 0) //對照: a無任何時間點者整棒跳過
        })

    })

    describe('R-MISS-02: K線之High、Low與Close', function() {

        //mkOhlc, 進場價100, 其後各根之高低價依hls(缺省為不觸發之101與99)
        let mkOhlc = (hls) => {
            let ts = [t00, t04, t08, t12]
            return ts.map((time, i) => ({ time, Open: 100, High: 101, Low: 99, Close: 100, ...(hls[i] || {}) }))
        }
        let serieses = { a: [{ time: t00, param: 1 }] }
        let conds = [{ key: 'a', sym: '>', th: 0.5 }]

        //exitOf, 三種入口(runStrategy與快速評估、genKLinesTpSl)之第1根出場時間與出場價, 三者須一致
        let exitOf = async (arrOhlc, mode, tag) => {
            let orders = await runBoth({ arrOhlc, serieses, conds, tp: 0.05, sl: 0.03, mode }, tag)
            assert.equal(orders.length, 1, tag)
            let r = genKLinesTpSl(arrOhlc, { tp: 0.05, sl: 0.03, mode })
            let timeEnd = r.win[0] < 0 ? '' : arrOhlc[r.hold[0]].time
            assert.equal(timeEnd, orders[0].timeEnd, `${tag} genKLinesTpSl之出場棒`)
            assert.equal(r.win[0], orders[0].timeEnd === '' ? -1 : (orders[0].priceEnd === orders[0].priceTakeProfit ? 1 : 0), `${tag} genKLinesTpSl之結果`)
            return [orders[0].timeEnd, orders[0].priceEnd]
        }

        it('Low為缺值: 做多不判止損、做空不判止盈; 其後之棒照常', async function() {
            for (let v of MISS) {
                let arrOhlc = mkOhlc([null, { Low: v }, { Low: 90, High: 101 }])
                assert.deepEqual(await exitOf(arrOhlc, 'long', `long ${String(v)}`), [t08, 97])
                assert.deepEqual(await exitOf(arrOhlc, 'short', `short ${String(v)}`), [t08, 95])
                //全部棒皆缺Low: 維持未平倉
                assert.deepEqual(await exitOf(mkOhlc([null, { Low: v }, { Low: v }, { Low: v }]), 'long', `long all ${String(v)}`), ['', ''])
            }
        })

        it('High為缺值: 做多不判止盈、做空不判止損; 其後之棒照常', async function() {
            for (let v of MISS) {
                let arrOhlc = mkOhlc([null, { High: v }, { High: 110, Low: 99 }])
                assert.deepEqual(await exitOf(arrOhlc, 'long', `long ${String(v)}`), [t08, 105])
                assert.deepEqual(await exitOf(arrOhlc, 'short', `short ${String(v)}`), [t08, 103])
                assert.deepEqual(await exitOf(mkOhlc([null, { High: v }, { High: v }, { High: v }]), 'short', `short all ${String(v)}`), ['', ''])
            }
        })

        it('同一根之一側為缺值時, 另一側照常判定', async function() {
            for (let v of MISS) {
                assert.deepEqual(await exitOf(mkOhlc([null, { Low: v, High: 110 }]), 'long', String(v)), [t04, 105]) //止盈
                assert.deepEqual(await exitOf(mkOhlc([null, { High: v, Low: 90 }]), 'long', String(v)), [t04, 97]) //止損
                assert.deepEqual(await exitOf(mkOhlc([null, { High: v, Low: 90 }]), 'short', String(v)), [t04, 95]) //止盈
                assert.deepEqual(await exitOf(mkOhlc([null, { Low: v, High: 110 }]), 'short', String(v)), [t04, 103]) //止損
            }
        })

        it('Close為缺值之棒不進場(含給settings.unit者), 其餘各棒不變; genKLinesTpSl該棒為未結', async function() {
            let unit = { rule: { stepSize: 0.001, minQty: 0.001, minNotional: 5 } }
            let ser = { a: [t00, t04, t08, t12].map((time) => ({ time, param: 1 })) }
            for (let v of MISS) {
                let arrOhlc = mkOhlc([null, { Close: v }, { High: 110, Low: 99 }])
                for (let mode of ['long', 'short']) {
                    let orders = await runBoth({ arrOhlc, serieses: ser, conds, tp: 0.05, sl: 0.03, mode }, `${mode} ${String(v)}`)
                    assert.deepEqual(orders.map((o) => [o.timeStart, o.priceStart]), [[t00, 100], [t08, 100], [t12, 100]], String(v))
                    let ordersU = await runBoth({ arrOhlc, serieses: ser, conds, tp: 0.05, sl: 0.03, mode, settings: { uIni: 1000, rFee: 0.0005, unit } }, `${mode} unit ${String(v)}`)
                    assert.deepEqual(ordersU.map((o) => o.timeStart), [t00, t08, t12], String(v))
                    assert.equal(genKLinesTpSl(arrOhlc, { tp: 0.05, sl: 0.03, mode }).win[1], -1)
                }
            }
        })

        it('只有Open為缺值者結果不變(本套件不使用Open)', async function() {
            let ref = await runBoth({ arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' })
            for (let v of MISS) {
                let orders = await runBoth({ arrOhlc: buildArrOhlc().map((o) => ({ ...o, Open: v })), serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' })
                assert.deepEqual(orders, ref)
            }
        })

        it('數字字串之K線與給數字者之出場相同(不以字串之先後比較)', async function() {
            //'99.5'與'101'以字串比較時前者較大
            let ns = [{ time: t00, Open: 100, High: 100, Low: 100, Close: 100 }, { time: t04, Open: 100, High: 99.5, Low: 98.5, Close: 99 }, { time: t08, Open: 99, High: 106, Low: 98.5, Close: 105 }]
            let ss = ns.map((o) => ({ time: o.time, Open: `${o.Open}`, High: ` ${o.High} `, Low: `${o.Low}`, Close: `${o.Close}` }))
            for (let mode of ['long', 'short']) {
                assert.deepEqual(await exitOf(ss, mode, mode), await exitOf(ns, mode, mode))
                let mk = (cv) => [buildOrder(mode, t00, cv(100), cv(mode === 'long' ? 105 : 95), cv(mode === 'long' ? 97 : 103))]
                let on = await calcOrders(ns, mk((v) => v), st)
                let os = await calcOrders(ss, mk(String), st)
                assert.deepEqual([os[0].timeEnd, os[0].uProfitOrLoss, os[0].uEquity], [on[0].timeEnd, on[0].uProfitOrLoss, on[0].uEquity])
                assert.equal(on[0].timeEnd, t08)
            }
        })

    })

    describe('R-MISS-02: 訂單之價格與快取', function() {

        it('calcOrders: priceStopLoss或priceTakeProfit為缺值者該側不觸發, 另一側照常; priceStart為缺值者維持未平倉', async function() {
            let ohlc = [{ time: t00, High: 101, Low: 99 }, { time: t04, High: 110, Low: 90 }]
            for (let v of MISS) {
                let tag = String(v)
                //做多: 止損缺值而止盈105; 止盈缺值而止損97; 皆缺值
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('long', t00, 100, 105, v)], st)), [[t00, t04, 105]], tag)
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('long', t00, 100, v, 97)], st)), [[t00, t04, 97]], tag)
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('long', t00, 100, v, v)], st)), [[t00, '', '']], tag)
                //做空
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('short', t00, 100, 95, v)], st)), [[t00, t04, 95]], tag)
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('short', t00, 100, v, 103)], st)), [[t00, t04, 103]], tag)
                assert.deepEqual(brief(await calcOrders(ohlc, [buildOrder('short', t00, 100, v, v)], st)), [[t00, '', '']], tag)
                //priceStart缺值: 不結算, 其後之單之累計不受影響
                let os = await calcOrders(ohlc, [buildOrder('long', t00, v, 105, 97), buildOrder('long', t00, 100, 105, 80)], st)
                assert.deepEqual(brief(os), [[t00, '', ''], [t00, t04, 105]], tag)
                assert.equal(os[0].modeResult, '')
                assert.equal(os[1].uEquity, 1000 + os[1].uProfitOrLoss)
            }
        })

        it('buildKLinesTpSl與ordersFromBars: 含缺值之K線寫入快取再重建, 訂單同runStrategy; close為缺值之進場時間濾除', async function() {
            let fdOhlc = path.resolve(fdTmp, 'cache', 'data-ohlc')
            let fdParam = path.resolve(fdTmp, 'cache', 'data-param')
            fs.mkdirSync(fdOhlc, { recursive: true })
            fs.mkdirSync(fdParam, { recursive: true })
            //JSON內之缺值為null與空字串
            let arrOhlc = [
                { time: t00, Open: 100, High: 101, Low: 99, Close: 100 },
                { time: t04, Open: 100, High: 101, Low: null, Close: '' },
                { time: t08, Open: 100, High: '', Low: 99, Close: null },
                { time: t12, Open: 100, High: 106, Low: 99, Close: 104 },
                { time: t16, Open: 104, High: 105, Low: '', Close: 103 },
                { time: t20, Open: 103, High: 104, Low: 90, Close: 91 },
            ]
            fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(arrOhlc), 'utf8')
            let fpJson = path.resolve(fdTmp, 'cache', 'c.json')
            await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5] })
            let { ordersFromBars } = loadKLinesTpSl(fpJson)
            let times = arrOhlc.map((v) => v.time)
            let ser = { a: times.map((time) => ({ time, param: 1 })) }
            for (let mode of ['long', 'short']) {
                let orders = ordersFromBars(mode, 5, times, { uIni: 1000, uTrade: 100, rFee: 0.0005 })
                assert.deepEqual(orders.map((o) => o.timeStart), [t00, t12, t16, t20])
                let ro = await runBoth({ arrOhlc, serieses: ser, conds: [{ key: 'a', sym: '>', th: 0.5 }], tp: 0.05, sl: 0.05, mode })
                assert.deepEqual(brief(orders), brief(ro))
                assert.deepEqual(orders.map((o) => o.uEquity), ro.map((o) => o.uEquity))
            }
            //手算(做多, 止盈止損皆5%): t00之105於t12觸發; t12之止損98.8、t16之止損97.85皆於t20觸發
            let long = ordersFromBars('long', 5, times)
            assert.deepEqual(long.map((o) => o.timeEnd), [t12, t20, t20, ''])
            assert.deepEqual(long.map((o) => o.modeResult), ['profit', 'loss', 'loss', ''])
        })

    })

    it('經檔案之兩入口: 數據檔內之null不產生假進場與假止損', async function() {
        let fdOhlc = path.resolve(fdTmp, 'files', 'data-ohlc')
        let fdParam = path.resolve(fdTmp, 'files', 'data-param')
        fs.mkdirSync(fdOhlc, { recursive: true })
        fs.mkdirSync(fdParam, { recursive: true })
        let times = [t00, t04, t08, t12, t16, t20]
        let arrOhlc = times.map((time, i) => ({ time, Open: 100, High: i === 4 ? 106 : 101, Low: i === 2 ? null : 99, Close: 100 }))
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(arrOhlc), 'utf8')
        fs.writeFileSync(path.resolve(fdParam, 'sig.json'), JSON.stringify(times.map((time, i) => ({ time, param: i === 1 ? 10 : (i === 0 ? null : 50) }))), 'utf8')
        //條件'<30'只有t04成立(t00為null); 止損97因t08之Low為null而不判, 於t16止盈
        let strategy = { sid: 's1', mode: 'long', keyOhlc: 'btc', conds: [{ key: 'sig', sym: '<', th: 30 }], settings: { ...st, rTakeProfit: 0.05, rStopLoss: 0.03 } }
        let r = await runStrategiesAndBacktest(ott, fdOhlc, fdParam, [strategy], t00, t20, path.resolve(fdTmp, 'files', 'r1'))
        assert.deepEqual(brief(r.orders), [[t04, t16, 105]])
        let fdTest = path.resolve(fdTmp, 'files', 'r2')
        await closeAndSummaryOrders(ott, fdOhlc, fdParam, 1000, t00, t20, 'btc', [buildOrder('long', t04, 100, 105, 97)], fdTest, { writeReport: false })
        assert.deepEqual(brief(JSON.parse(fs.readFileSync(path.resolve(fdTest, 'orders.json'), 'utf8'))), [[t04, t16, 105]])
    })

    it('隨機案: 因子與K線隨機含缺值時, 兩入口之訂單同依規格逐棒推得之結果', async function() {
        this.timeout(120000)

        //isNum, numOf: 參考解之數值判定(十進位寫法之有限數), 不經src
        let numOf = (v) => {
            if (typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(v)) {
                return Number(v)
            }
            return typeof v === 'number' && Math.abs(v) <= Number.MAX_VALUE ? v : null
        }

        //refRun, 參考解: 依規格逐棒列出[進場時間, 出場時間, 出場價]
        let refRun = ({ arrOhlc, serieses, conds, tp, sl, mode }) => {
            let r = []
            arrOhlc.forEach((bar, i) => {
                let its = conds.map((c) => serieses[c.key].find((v) => v.time === bar.time))
                if (its.some((it) => it === undefined)) {
                    return
                }
                let oks = conds.map((c, k) => {
                    let y = numOf(its[k].param)
                    return y !== null && (c.sym === '<' ? y < c.th : y > c.th)
                })
                let ands = conds.map((c, k) => k).filter((k) => conds[k].opr !== 'or')
                let ors = conds.map((c, k) => k).filter((k) => conds[k].opr === 'or')
                let c0 = numOf(bar.Close)
                if (ands.some((k) => !oks[k]) || (ors.length > 0 && !ors.some((k) => oks[k])) || c0 === null) {
                    return
                }
                let sgn = mode === 'long' ? 1 : -1
                let pTp = (1 + sgn * tp) * c0
                let pSl = (1 - sgn * sl) * c0
                let hit = null
                for (let j = i + 1; j < arrOhlc.length && hit === null; j++) {
                    let hi = numOf(arrOhlc[j].High)
                    let lo = numOf(arrOhlc[j].Low)
                    let bSl = mode === 'long' ? lo !== null && lo <= pSl : hi !== null && hi >= pSl
                    let bTp = mode === 'long' ? hi !== null && hi >= pTp : lo !== null && lo <= pTp
                    if (bSl || bTp) {
                        hit = [arrOhlc[j].time, bSl ? pSl : pTp]
                    }
                }
                r.push([bar.time, ...(hit === null ? ['', ''] : hit)])
            })
            return r
        }

        let stat = { orders: 0, exits: 0, missSer: 0, missHL: 0, missClose: 0, or: 0, zero: 0 }
        for (let s = 0; s < 150; s++) {
            let rng = mulberry32(90000 + s * 7919)
            let n = 20 + Math.floor(rng() * 60)
            let times = buildTimes(n)
            let pick = (arr) => arr[Math.floor(rng() * arr.length)]
            let miss = (v, p, k) => {
                let r = rng()
                if (r < p) {
                    stat[k]++
                    return pick(MISS)
                }
                return r < p + 0.05 ? `${v}` : v //少數為數字字串
            }
            let c = 100
            let arrOhlc = times.map((time) => {
                let c2 = c * (1 + (rng() - 0.5) * 0.06)
                let o = { time, Open: c, High: miss(Math.max(c, c2) * (1 + rng() * 0.02), 0.15, 'missHL'), Low: miss(Math.min(c, c2) * (1 - rng() * 0.02), 0.15, 'missHL'), Close: miss(c2, 0.1, 'missClose') }
                c = c2
                return o
            })
            let mkSer = () => times.filter(() => rng() < 0.85).map((time) => ({ time, param: miss(rng() * 2 - 1, 0.2, 'missSer') }))
            let serieses = { a: mkSer(), b: mkSer(), c: mkSer() }
            let nc = 1 + Math.floor(rng() * 4)
            let conds = Array.from({ length: nc }, () => ({ key: pick(['a', 'b', 'c']), sym: pick(['>', '<']), th: rng() - 0.5, opr: pick(['and', 'or']) }))
            let cs = { arrOhlc, serieses, conds, tp: pick([0.01, 0.03]), sl: pick([0.02, 0.04]), mode: pick(['long', 'short']) }
            let orders = await runBoth(cs, `#${s}`)
            assert.deepEqual(brief(orders), refRun(cs), `#${s}`)
            stat.orders += orders.length
            stat.exits += orders.filter((o) => o.timeEnd !== '').length
            stat.or += conds.some((v) => v.opr === 'or') ? 1 : 0
            stat.zero += orders.length === 0 ? 1 : 0
        }
        //鑑別前提: 各類缺值與結果皆有足量之例
        assert.ok(stat.orders > 800 && stat.exits > 600 && stat.missSer > 1500 && stat.missHL > 1500 && stat.missClose > 500 && stat.or > 80 && stat.zero < 60, JSON.stringify(stat))
    })

})
