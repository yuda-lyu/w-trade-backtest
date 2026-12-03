import assert from 'assert'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, buildArrOhlc, buildOrders, mulberry32 } from './unit-setup.mjs'


//規格來源: src/calcOrdersRatio.mjs
//  calcOrdersRatio(ott, orders): 各已平倉單計算dayHold(以日期差+1)與rProfitOrLossDay = (1+rProfitOrLoss)^(1/dayHold)-1


describe('calcOrdersRatio', function() {

    it('同日結算單dayHold=1, rProfitOrLossDay=(1+rProfitOrLoss)^(1/1)-1', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        orders = calcOrdersRatio(ott, orders)
        assert.strictEqual(orders[0].dayHold, 1)
        assert.ok(approx(orders[0].rProfitOrLossDay, 0.049), `rProfitOrLossDay=${orders[0].rProfitOrLossDay}`)
        assert.strictEqual(orders[1].dayHold, 1)
        assert.ok(approx(orders[1].rProfitOrLossDay, -0.031), `rProfitOrLossDay=${orders[1].rProfitOrLossDay}`)
    })

    it('跨日單dayHold以日期差+1, rProfitOrLossDay=(1.331)^(1/3)-1=0.1', function() {
        let orders = calcOrdersRatio(ott, [{
            modeResult: 'profit',
            timeStart: '2020-01-01T20:00:00',
            timeEnd: '2020-01-03T04:00:00',
            rProfitOrLoss: 0.331,
        }])
        assert.strictEqual(orders[0].dayHold, 3)
        assert.ok(approx(orders[0].rProfitOrLossDay, 0.1), `rProfitOrLossDay=${orders[0].rProfitOrLossDay}`)
    })

    it('未平倉單不計算(無dayHold欄位)', function() {
        let orders = calcOrdersRatio(ott, [{ modeResult: '', timeStart: t00 }])
        assert.strictEqual(orders[0].dayHold, undefined)
    })

})


//規格來源: src/calcOrdersRatio.mjs、規則帳本R-DATE-01
//  'open'之dayHold = 起日至訖日之日數(頭尾皆含), 起訖日取ott之時區日字串, 日數以日曆欄位計(不受日光節約影響)
//  訖日早於起日時為負向之日差+1; 任一時刻取不到日字串時dayHold為NaN(rProfitOrLossDay隨之為NaN, 惟1+rProfitOrLoss小於0者維持0)
describe('calcOrdersRatio之open持倉天數(曆日)', function() {

    let run = (timeStart, timeEnd, opt) => calcOrdersRatio(ott, [{ modeResult: 'profit', timeStart, timeEnd, rProfitOrLoss: 0.2 }], opt)[0]

    it('台北日光節約起始日(1946-05-15、1974-04-01、1975-04-01、1979-07-01)起算之跨日單, 日數不少算', function() {
        let rows = [
            ['1946-05-15T00:00:00', '1946-05-16T00:00:00', 2],
            ['1946-05-15T00:00:00', '1946-06-14T00:00:00', 31],
            ['1974-04-01T00:00:00', '1974-04-02T00:00:00', 2],
            ['1974-04-01T13:00:00', '1974-04-02T09:00:00', 2],
            ['1975-04-01T00:00:00', '1975-04-05T00:00:00', 5],
            ['1979-07-01T00:00:00', '1979-07-02T00:00:00', 2],
        ]
        for (let [ts, te, d] of rows) {
            let o = run(ts, te)
            assert.strictEqual(o.dayHold, d, `${ts}->${te}`)
            assert.strictEqual(o.rProfitOrLossDay, Math.pow(1.2, 1 / d) - 1, `${ts}->${te}`)
        }
    })

    it('起訖同日、閏年與平年之2/28跨3/1、跨月、跨年、長區間', function() {
        let rows = [
            ['2020-03-05T00:00:00', '2020-03-05T00:00:00', 1],
            ['2020-03-05T00:00:00', '2020-03-05T23:59:59', 1],
            ['2020-02-28T20:00:00', '2020-03-01T04:00:00', 3],
            ['2021-02-28T20:00:00', '2021-03-01T04:00:00', 2],
            ['1900-02-28T00:00:00', '1900-03-01T00:00:00', 2],
            ['2000-02-28T00:00:00', '2000-03-01T00:00:00', 3],
            ['2022-01-31T23:00:00', '2022-02-01T00:00:00', 2],
            ['2019-12-31T23:59:59', '2020-01-01T00:00:00', 2],
            ['2000-01-01T00:00:00', '2020-01-01T00:00:00', 7306],
        ]
        for (let [ts, te, d] of rows) {
            assert.strictEqual(run(ts, te).dayHold, d, `${ts}->${te}`)
        }
    })

    it('訖日早於起日: 為負向之日差+1(日差-1得0日, -4得-3日)', function() {
        let o1 = run('2020-01-02T00:00:00', '2020-01-01T00:00:00')
        assert.strictEqual(o1.dayHold, 0)
        assert.strictEqual(o1.rProfitOrLossDay, Math.pow(1.2, 1 / 0) - 1)
        let o2 = run('2020-03-02T00:00:00', '2020-02-27T00:00:00') //2020為閏年: 02-27至03-02為4日
        assert.strictEqual(o2.dayHold, -3)
        assert.strictEqual(o2.rProfitOrLossDay, Math.pow(1.2, 1 / -3) - 1)
    })

    it('任一時刻取不到日字串: dayHold與rProfitOrLossDay為NaN', function() {
        let rows = [
            ['xx', '2020-01-01T00:00:00'],
            ['2020-01-01T00:00:00', 'xx'],
            ['', ''],
            ['2020-01-01T00:00:00', ''],
        ]
        for (let [ts, te] of rows) {
            let o = run(ts, te)
            assert.ok(Number.isNaN(o.dayHold), `${ts}->${te}: ${o.dayHold}`)
            assert.ok(Number.isNaN(o.rProfitOrLossDay), `${ts}->${te}: ${o.rProfitOrLossDay}`)
        }
        //1+rProfitOrLoss小於0者rProfitOrLossDay維持0(不套用次方)
        let o = calcOrdersRatio(ott, [{ modeResult: 'loss', timeStart: 'xx', timeEnd: '2020-01-01T00:00:00', rProfitOrLoss: -1.1 }])[0]
        assert.ok(Number.isNaN(o.dayHold))
        assert.strictEqual(o.rProfitOrLossDay, 0)
    })

    it('起訖日取呼叫端ott所給時間物件之日字串, 不取原字串之日期部分', function() {
        //ott8為把時刻後移8小時之ott: 2020-01-01T20:00與2020-01-02T00:00皆落在2020-01-02, 原字串之日期部分則差1日
        let ott8 = (t) => ott(t).add(8, 'hour')
        let o = calcOrdersRatio(ott8, [{ modeResult: 'profit', timeStart: '2020-01-01T20:00:00', timeEnd: '2020-01-02T00:00:00', rProfitOrLoss: 0.2 }])[0]
        assert.strictEqual(o.dayHold, 1)
        assert.strictEqual(run('2020-01-01T20:00:00', '2020-01-02T00:00:00').dayHold, 2)
        //訖日亦同: 2020-01-02T20:00後移後為2020-01-03, 原字串之日期部分仍為2020-01-02
        let o2 = calcOrdersRatio(ott8, [{ modeResult: 'profit', timeStart: '2020-01-02T00:00:00', timeEnd: '2020-01-02T20:00:00', rProfitOrLoss: 0.2 }])[0]
        assert.strictEqual(o2.dayHold, 2)
        assert.strictEqual(run('2020-01-02T00:00:00', '2020-01-02T20:00:00').dayHold, 1)
    })

    it('隨機600組起訖(1970~2040年, 日差-5~400): 同獨立之曆日差', function() {
        let rng = mulberry32(846)
        let dayStr = (n) => new Date(n * 86400000).toISOString().slice(0, 10)
        let numRev = 0
        for (let i = 0; i < 600; i++) {
            let d0 = Math.floor(rng() * 25567) //1970-01-01起之日序
            let diff = Math.floor(rng() * 406) - 5
            let h0 = String(Math.floor(rng() * 24)).padStart(2, '0')
            let h1 = String(Math.floor(rng() * 24)).padStart(2, '0')
            let o = run(`${dayStr(d0)}T${h0}:00:00`, `${dayStr(d0 + diff)}T${h1}:00:00`)
            assert.strictEqual(o.dayHold, diff + 1, `${dayStr(d0)}T${h0} diff ${diff}`)
            if (diff < 0) {
                numRev++
            }
        }
        assert.ok(numRev >= 3, `鑑別前提: 反向案例須存在, 實得${numRev}`)
    })

})
