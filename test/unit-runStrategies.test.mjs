import assert from 'assert'
import ott from '../src/ott.mjs'
import runStrategies from '../src/runStrategies.mjs'
import runStrategy from '../src/runStrategy.mjs'
import { buildStrategy, buildFunGetSeries } from './unit-setup.mjs'


//規格來源: src/runStrategies.mjs
//  runStrategies(ott, strategies, funGetSeries, opt): 逐策略執行(withSummary:false), 合併orders附sid, 以uIni總和跑calcSummary
//    執行失敗之策略略過, 列於回傳之skipped({sid,index,message}), message為固定訊息, 不含原始錯誤之文字; 全部失敗時reject, 失敗原因設於錯誤之skipped
//    settings為非物件或空物件(wsemi iseobj為false)者視同整個未給, 本金與訂單皆用預設(與runStrategy同一判準)


describe('runStrategies', function() {

    let funGetSeries = buildFunGetSeries()

    it('合併多策略訂單附sid, 以uIni總和2000計算summary', async function() {
        let strategies = [
            { sid: 's1', ...buildStrategy('long', '>', 0.5) },
            { sid: 's2', ...buildStrategy('short', '<', 0.5) },
        ]
        let rr = await runStrategies(ott, strategies, funGetSeries)
        //s1: t00/t08下單2筆; s2: sig<0.5於t04/t12/t16/t20下單4筆(t20單其後無K棒未平倉)
        assert.strictEqual(rr.orders.length, 6)
        assert.deepStrictEqual(rr.orders.map((o) => o.sid), ['s1', 's2', 's1', 's2', 's2', 's2']) //依timeStart排序
        assert.strictEqual(rr.summary.uIni, 2000)
        assert.strictEqual(rr.summary.numTrade, 6)
        assert.strictEqual(rr.summary.numTradeFin, 5)
        assert.strictEqual(rr.summary.rWin, '40.00%') //s1一勝一敗, s2一勝二敗一未平
        assert.deepStrictEqual(Object.keys(rr), ['orders', 'summary', 'skipped'])
        assert.deepStrictEqual(rr.skipped, []) //無略過者為空陣列
    })

    it('settings.uIni未給(undefined、null、無此欄)之策略以1000計入本金, 不被靜默略過; 結果同明給1000者', async function() {
        //規格: 策略之settings或settings.uIni未給時以1000計(同runStrategy於settings整個未給時之預設)
        let omitTime = (r) => {
            delete r.summary.timeTest
            return r
        }
        let mk = (patch) => {
            let s2 = buildStrategy('short', '<', 0.5)
            delete s2.settings.uIni
            Object.assign(s2.settings, patch)
            return [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }, { sid: 's2', ...s2 }]
        }
        let ref = omitTime(await runStrategies(ott, mk({ uIni: 1000 }), funGetSeries))
        assert.strictEqual(ref.orders.length, 6)
        for (let patch of [{}, { uIni: undefined }, { uIni: null }]) {
            assert.deepStrictEqual(omitTime(await runStrategies(ott, mk(patch), funGetSeries)), ref)
        }
        //全部策略皆未給: 本金為1000×策略數, 不因本金為0而reject
        let ss = mk({}).map((s) => ({ ...s, settings: { uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 } }))
        assert.deepStrictEqual(omitTime(await runStrategies(ott, ss, funGetSeries)), ref)
    })

    it('settings未給之策略用runStrategy之預設並以1000計入本金', async function() {
        let ss = [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }, { sid: 's2', ...buildStrategy('long', '>', 0.5), settings: undefined }]
        let rr = await runStrategies(ott, ss, funGetSeries)
        assert.deepStrictEqual(rr.orders.map((o) => `${o.sid}:${o.uTrade}`).sort(), ['s1:100', 's1:100', 's2:1', 's2:1']) //預設uTrade為1
        assert.strictEqual(rr.summary.uIni, 2000)
    })

    it('settings為非物件或空物件之各種形狀: 本金與訂單皆用預設, 與runStrategy單獨執行者一致', async function() {
        let base = () => ({ uIni: 5000, uTrade: 100, rTakeProfit: 0.05, rStopLoss: 0.03, rFee: 0.0005 })
        class Getter {
            get uIni() {
                return 5000
            }
        }
        //shapes, wsemi iseobj為false者; 其上之uIni(5000)不得只被合併本金採用
        let shapes = {
            tagged: Object.assign(base(), { [Symbol.toStringTag]: 'Settings' }),
            proto: Object.create(base()),
            getter: new Getter(),
            array: Object.assign([1], base()),
            string: 'x',
            empty: {},
        }
        for (let [k, settings] of Object.entries(shapes)) {
            let s = { sid: 's1', ...buildStrategy('long', '>', 0.5), settings }
            let one = await runStrategy(ott, s, funGetSeries)
            assert.strictEqual(one.summary.uIni, 1000, k)
            let rr = await runStrategies(ott, [s], funGetSeries)
            assert.strictEqual(rr.summary.uIni, 1000, k)
            assert.strictEqual(rr.summary.uEquityFinal, one.summary.uEquityFinal, k)
            assert.deepStrictEqual(rr.orders.map((o) => o.uTrade), one.orders.map((o) => o.uTrade), k)
        }
        //對照: 一般物件之各欄皆採用
        let rr = await runStrategies(ott, [{ sid: 's1', ...buildStrategy('long', '>', 0.5), settings: base() }], funGetSeries)
        assert.strictEqual(rr.summary.uIni, 5000)
        assert.strictEqual(rr.orders[0].uTrade, 100)
    })

    it('個別策略執行失敗(如序列取得失敗)時仍略過該策略, 其本金不計入', async function() {
        let bad = buildStrategy('long', '>', 0.5)
        bad.conds[0].key = 'none'
        let rr = await runStrategies(ott, [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }, { sid: 's2', ...bad }], funGetSeries)
        assert.deepStrictEqual(rr.orders.map((o) => o.sid), ['s1', 's1'])
        assert.strictEqual(rr.summary.uIni, 1000)
        assert.deepStrictEqual(rr.skipped, [{ sid: 's2', index: 1, message: 'can not run strategy (Error)' }])
    })

    it('無任何策略或K線無資料而取不到起訖時間時reject, 訊息為固定詞彙', async function() {
        let msg = { message: 'invalid timeOhlcStart: must be a non-empty string' }
        await assert.rejects(runStrategies(ott, [], funGetSeries), msg)
        await assert.rejects(runStrategies(ott, [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }], async (key) => (key === 'btc' ? [] : funGetSeries(key)), { withSummary: false }), msg)
    })

    it('任一策略之K線起訖時間無效時reject, 與該策略之次序無關; withSummary為false時只檢測是否為有效字串; K線混用帶與不帶時差之策略列於skipped', async function() {
        //規格: 規則帳本R-DATE-04(摘要逐一檢核每個策略之區間時間)、R-BAR-01(混用者於執行該策略時即拒收, 依R-COND-04列於skipped)
        let bar = (time) => ({ time, Open: 100, High: 101, Low: 99, Close: 100 })
        let kpOhlc = {
            good: [bar('2020-01-01T00:00:00'), bar('2020-01-02T00:00:00')],
            badStart: [bar('abc'), bar('2020-01-02T00:00:00')],
            badEnd: [bar('2020-01-01T00:00:00'), bar('2020-02-30T00:00:00')],
            mixed: [bar('2020-01-01T00:00:00'), bar('2020-01-02T00:00:00Z')],
            none: [bar(undefined), bar('2020-01-02T00:00:00')],
            noneEnd: [bar('2020-01-01T00:00:00'), bar(undefined)],
        }
        let fgs = async (key) => kpOhlc[key] || kpOhlc.good.map((v) => ({ time: v.time, param: 0 }))
        let mk = (keyOhlc) => ({ sid: keyOhlc, ...buildStrategy('long', '>', 0.5), keyOhlc })
        let cases = [
            ['badStart', 'invalid timeOhlcStart: must be a time string'],
            ['badEnd', 'invalid timeOhlcEnd: must be a time string'],
        ]
        for (let [k, message] of cases) {
            for (let ss of [[mk(k), mk('good')], [mk('good'), mk(k), mk('good')], [mk('good'), mk(k)]]) {
                await assert.rejects(runStrategies(ott, ss, fgs), { message }, `${k} ${ss.length}`)
                assert.strictEqual((await runStrategies(ott, ss, fgs, { withSummary: false })).skipped.length, 0)
            }
        }
        for (let withSummary of [true, false]) {
            await assert.rejects(runStrategies(ott, [mk('none'), mk('good')], fgs, { withSummary }), { message: 'invalid timeOhlcStart: must be a non-empty string' })
            await assert.rejects(runStrategies(ott, [mk('noneEnd'), mk('good')], fgs, { withSummary }), { message: 'invalid timeOhlcEnd: must be a non-empty string' })
        }
        //混用者: 與該策略之次序、是否計算摘要皆無關, 其餘策略之結果同未給該策略者; 只有該策略時reject
        let skip = (index) => [{ sid: 'mixed', index, message: 'can not run strategy (Error)' }]
        for (let withSummary of [true, false]) {
            let ref = await runStrategies(ott, [mk('good'), mk('good')], fgs, { withSummary })
            for (let index of [0, 1, 2]) {
                let ss = [mk('good'), mk('good')]
                ss.splice(index, 0, mk('mixed'))
                let rr = await runStrategies(ott, ss, fgs, { withSummary })
                assert.deepStrictEqual(rr.skipped, skip(index))
                assert.deepStrictEqual(rr.orders, ref.orders)
                assert.deepStrictEqual({ ...rr.summary, timeTest: '' }, { ...ref.summary, timeTest: '' })
            }
            await assert.rejects(runStrategies(ott, [mk('mixed')], fgs, { withSummary }), { message: 'can not run any strategy', skipped: skip(0) })
        }
        //對照: 皆有效者可用
        let { summary } = await runStrategies(ott, [mk('good'), mk('good')], fgs)
        assert.deepStrictEqual([summary.timeOhlcStart, summary.timeOhlcEnd, summary.btDays], ['2020-01-01T00:00:00', '2020-01-02T00:00:00', 1])
    })

    it('合併摘要之起訖為未略過之各策略K線之最早起始與最晚結束, 與策略之次序無關; 帶與不帶時差者並存時無從比較, 計算摘要時reject', async function() {
        //規格: 規則帳本R-DATE-06
        let bar = (time) => ({ time, Open: 100, High: 101, Low: 99, Close: 100 })
        let d = (k) => `2020-01-${`${k}`.padStart(2, '0')}T00:00:00`
        let kpOhlc = {
            early: [1, 2, 3].map((k) => bar(d(k))),
            late: [5, 6, 11].map((k) => bar(d(k))),
            long: [1, 4, 11].map((k) => bar(d(k))),
            inner: [2, 3].map((k) => bar(d(k))),
            tz: [1, 2].map((k) => bar(`${d(k)}Z`)),
            tz8: [bar('2020-01-01T08:00:00+08:00'), bar('2020-01-03T08:00:00+08:00')], //起始與tz為同一時刻
            tzLong: [1, 3].map((k) => bar(`${d(k)}Z`)), //起訖皆與tz8為同一時刻
            tzIn: [bar('2020-01-01T12:00:00Z'), bar('2020-01-02T00:00:00Z')], //起訖皆在tz8之內
        }
        let fgs = async (key) => {
            if (key === 'fail') {
                throw new Error('x')
            }
            return kpOhlc[key] ?? kpOhlc.long.map((v) => ({ time: v.time, param: 0 }))
        }
        let mk = (keyOhlc, i) => ({ sid: `s${i}`, ...buildStrategy('long', '>', 0.5), keyOhlc })
        let run = async (...ks) => {
            let { summary: s } = await runStrategies(ott, ks.map(mk), fgs)
            return [s.timeOhlcStart, s.timeOhlcEnd, s.btDays]
        }
        for (let [ks, exp] of [
            [['early'], [d(1), d(3), 2]],
            [['early', 'late'], [d(1), d(11), 10]],
            [['late', 'early'], [d(1), d(11), 10]],
            [['long', 'inner'], [d(1), d(11), 10]],
            [['inner', 'long'], [d(1), d(11), 10]],
            [['inner', 'late', 'early'], [d(1), d(11), 10]],
            [['late', 'inner'], [d(2), d(11), 9]],
            [['inner', 'fail'], [d(2), d(3), 1]], //略過者不計
            [['tz', 'tz8'], ['2020-01-01T08:00:00+08:00', '2020-01-03T08:00:00+08:00', 2]], //同一時刻之寫法取最後者
            [['tz8', 'tz'], [`${d(1)}Z`, '2020-01-03T08:00:00+08:00', 2]],
            [['tz8', 'tzLong'], [`${d(1)}Z`, `${d(3)}Z`, 2]],
            [['tz8', 'tzLong', 'tzIn'], ['2020-01-01T08:00:00+08:00', '2020-01-03T08:00:00+08:00', 2]], //最後者不在其中時取先給者
            [['tzLong', 'tz8', 'tzIn'], [`${d(1)}Z`, `${d(3)}Z`, 2]],
        ]) {
            assert.deepStrictEqual(await run(...ks), exp, ks.join())
        }
        for (let ks of [['early', 'tz'], ['tz', 'early'], ['tz', 'early', 'tz8'], ['early', 'tz', 'late']]) {
            await assert.rejects(run(...ks), { message: 'invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one' }, ks.join())
            let r = await runStrategies(ott, ks.map(mk), fgs, { withSummary: false })
            assert.strictEqual(r.skipped.length, 0)
        }
    })

    it('conds之元素無效(含空物件、null與空位)之策略: 先於執行任何策略即reject, 不列為略過; 空陣列與未給者列為略過', async function() {
        //規格: 規則帳本R-COND-01、R-COND-04
        let good = { sid: 's1', ...buildStrategy('long', '>', 0.5) }
        let holed = new Array(2)
        holed[0] = good.conds[0]
        for (let [conds, ind] of [[[{}], 0], [[null], 0], [[undefined], 0], [[''], 0], [[[]], 0], [new Array(1), 0], [holed, 1], [[good.conds[0], {}], 1]]) {
            let n = 0
            let fgs = async (key) => {
                n++
                return funGetSeries(key)
            }
            await assert.rejects(runStrategies(ott, [good, { ...good, sid: 's2', conds }], fgs), { message: `invalid strategies[1].conds[${ind}].key: must be a non-empty string` })
            assert.strictEqual(n, 0)
        }
        for (let conds of [[], null, undefined, {}, 'x']) {
            let rr = await runStrategies(ott, [good, { ...good, sid: 's2', conds }], funGetSeries)
            assert.deepStrictEqual(rr.skipped, [{ sid: 's2', index: 1, message: 'invalid strategies[1].conds: must be a non-empty array' }])
        }
    })

    it('略過之策略列於skipped: sid為原值, index為其於strategies之索引, message為固定訊息而不含原始錯誤之文字; 其餘策略之結果同未給該策略者', async function() {
        let good = (sid) => ({ sid, ...buildStrategy('long', '>', 0.5) })
        let omit = (s, k) => {
            let o = { ...s }
            delete o[k]
            return o
        }
        //fgs, 依key以各種方式失敗之序列查詢函數
        let fgs = async (key) => {
            if (key === 'plain') {
                throw new Error('SECRET')
            }
            if (key === 'coded') {
                throw Object.assign(new Error('SECRET'), { code: 'ENOENT' })
            }
            if (key === 'text') {
                throw 'SECRET' // eslint-disable-line no-throw-literal
            }
            return funGetSeries(key)
        }
        let onKey = (key) => ({ ...good('SID-1'), conds: [{ key, sym: '>', th: 0.5, opr: 'and' }] })
        //cases, [策略, 預期之skipped之message]
        let cases = [
            [onKey('plain'), 'can not run strategy (Error)'],
            [onKey('coded'), 'can not run strategy (Error ENOENT)'],
            [onKey('text'), 'can not run strategy (string)'],
            [omit(good('SID-1'), 'mode'), `invalid strategies[1].mode: must be one of 'long', 'short'`],
            [omit(good('SID-1'), 'keyOhlc'), 'invalid strategies[1].keyOhlc: must be a non-empty string'],
            [{ ...good('SID-1'), keyOhlc: 5 }, 'invalid strategies[1].keyOhlc: must be a non-empty string'],
            [omit(good('SID-1'), 'conds'), 'invalid strategies[1].conds: must be a non-empty array'],
            [{ ...good('SID-1'), conds: {} }, 'invalid strategies[1].conds: must be a non-empty array'],
        ]
        let omitTime = (r) => {
            let o = { ...r, summary: { ...r.summary } }
            delete o.summary.timeTest
            delete o.skipped
            return o
        }
        let ref = omitTime(await runStrategies(ott, [good('s1'), good('s3')], funGetSeries))
        assert.strictEqual(ref.orders.length, 4)
        for (let [bad, message] of cases) {
            let rr = await runStrategies(ott, [good('s1'), bad, good('s3')], fgs)
            assert.deepStrictEqual(rr.skipped, [{ sid: 'SID-1', index: 1, message }])
            assert.deepStrictEqual(omitTime(rr), ref, message)
        }
        //多個略過者依序列出; 未給sid與非物件之策略其sid為undefined
        let rr = await runStrategies(ott, [omit(onKey('plain'), 'sid'), good('s1'), null, good('s3'), onKey('coded')], fgs)
        assert.deepStrictEqual(rr.skipped, [
            { sid: undefined, index: 0, message: 'can not run strategy (Error)' },
            { sid: undefined, index: 2, message: `invalid strategies[2].mode: must be one of 'long', 'short'` },
            { sid: 'SID-1', index: 4, message: 'can not run strategy (Error ENOENT)' },
        ])
        assert.deepStrictEqual(omitTime(rr), ref)
        //withSummary為false時亦列出
        assert.strictEqual((await runStrategies(ott, [good('s1'), onKey('plain')], fgs, { withSummary: false })).skipped.length, 1)
        //全部失敗時reject, 各策略之失敗原因設於錯誤之skipped; 錯誤不含原始錯誤之文字
        for (let withSummary of [true, false]) {
            await assert.rejects(runStrategies(ott, [onKey('plain'), omit(good('SID-2'), 'keyOhlc'), onKey('coded')], fgs, { withSummary }), (err) => {
                assert.strictEqual(err.message, 'can not run any strategy')
                assert.deepStrictEqual(err.skipped, [
                    { sid: 'SID-1', index: 0, message: 'can not run strategy (Error)' },
                    { sid: 'SID-2', index: 1, message: 'invalid strategies[1].keyOhlc: must be a non-empty string' },
                    { sid: 'SID-1', index: 2, message: 'can not run strategy (Error ENOENT)' },
                ])
                assert.ok(!`${err.stack}${JSON.stringify(err)}`.includes('SECRET'))
                return true
            })
        }
    })

})
