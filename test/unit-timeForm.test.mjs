import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import calcSummary from '../src/calcSummary.mjs'
import genKLinesTpSl from '../src/genKLinesTpSl.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import runStrategies from '../src/runStrategies.mjs'
import runStrategy from '../src/runStrategy.mjs'
import ott from '../src/ott.mjs'
import { mulberry32, genRandomCase, t00, t04, t08, t12, t16, t20, buildArrOhlc, buildArrSig, buildOrder, buildOrders, buildStrategy, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-DATE-05(時間之先後與相同與否以時刻判定, 不以字串)
//  同一時刻有多種寫法(時差、精度不同): K線、因子序列、訂單、進場時間與截止時間各以何種寫法給定, 不影響觸發、結算、排序、累計與最大持倉
//  對照值取自全部使用同一寫法者; 同一寫法者之結果與修改前逐位相同另以工具對拍(test/tools/cmpOutputs.mjs)


let fdTmp = buildFdTmp('timeForm')

//z, 本檔之基準寫法: 將不帶時差之時間視為UTC
let z = (t) => `${t}Z`

//wr, 將不帶時差之時間(視為UTC)改寫為同一時刻之他種寫法, off為時差之分鐘數(null為毫秒寫法之Z)
let wr = (t, off) => {
    let ms = Date.UTC(...t.split(/\D/).map((v, i) => Number(v) - (i === 1 ? 1 : 0)))
    if (off === null) {
        return new Date(ms).toISOString()
    }
    let a = Math.abs(off)
    let p = (v) => `${v}`.padStart(2, '0')
    return `${new Date(ms + off * 60000).toISOString().slice(0, 19)}${off < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`
}

//OFFS, 各種寫法(+14:00與-12:00使字串次序與時刻次序相反)
let OFFS = [0, 480, -480, 840, -720, 330, null]

//norm, 將物件內之時間字串改為基準寫法, 供比對(不比執行當下時間)
let norm = (v) => {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) {
        return new Date(v).toISOString()
    }
    if (Array.isArray(v)) {
        return v.map(norm)
    }
    if (v !== null && typeof v === 'object') {
        return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'timeTest').map(([k, x]) => [k, norm(x)]))
    }
    return v
}

//reTime, 改寫各元素之指定時間欄(空字串與未給者不動)
let reTime = (rows, keys, fn) => rows.map((v) => {
    let r = { ...v }
    for (let k of keys) {
        if (typeof r[k] === 'string' && r[k] !== '') {
            r[k] = fn(r[k])
        }
    }
    return r
})


describe('時間之寫法不影響結果', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('改寫工具之自驗: 各寫法為同一時刻而字串相異, 且含字串次序與時刻次序相反者', function() {
        assert.deepEqual(OFFS.map((v) => wr(t04, v)), ['2020-01-01T04:00:00+00:00', '2020-01-01T12:00:00+08:00', '2019-12-31T20:00:00-08:00', '2020-01-01T18:00:00+14:00', '2019-12-31T16:00:00-12:00', '2020-01-01T09:30:00+05:30', '2020-01-01T04:00:00.000Z'])
        for (let v of OFFS) {
            assert.equal(new Date(wr(t04, v)).getTime(), new Date(z(t04)).getTime())
        }
        assert.ok(wr(t00, 840) > z(t08))
    })

    it('calcOrders: 訂單之時差寫法異於K線者, 仍自進場時刻之次根起判定出場', async function() {
        let arrOhlc = reTime(buildArrOhlc(), ['time'], z)
        for (let off of OFFS) {
            let os = await calcOrders(arrOhlc, reTime(buildOrders(), ['timeStart'], (t) => wr(t, off)), { uIni: 1000 })
            //A於t04止盈, B於t12止損, C於t12止盈, D未平倉(見unit-calcOrders)
            assert.deepEqual(os.map((o) => [norm(o.timeStart), o.timeEnd, o.modeResult]), [[norm(z(t00)), z(t04), 'profit'], [norm(z(t04)), z(t12), 'loss'], [norm(z(t08)), z(t12), 'profit'], [norm(z(t16)), '', '']], `off=${off}`)
            assert.deepEqual(os.map((o) => o.priceEnd), [105, 101.85, 97.85, ''])
        }
        //K線為-08:00而訂單為Z: 以字串比較時各根皆小於進場時間而永不出場
        let os = await calcOrders(reTime(buildArrOhlc(), ['time'], (t) => wr(t, -480)), reTime(buildOrders(), ['timeStart'], z), { uIni: 1000 })
        assert.deepEqual(os.map((o) => o.modeResult), ['profit', 'loss', 'profit', ''])
    })

    it('calcOrders: 依進場時刻累計損益, 不依字串次序; 同一時刻者依所給次序', async function() {
        let arrOhlc = reTime(buildArrOhlc(), ['time'], z)
        let [a, b, c, d] = buildOrders()
        a.timeStart = wr(t00, 840) //字串最大而時刻最早
        b.timeStart = z(t04)
        c.timeStart = wr(t08, -480) //字串最小
        d.timeStart = z(t16)
        let os = await calcOrders(arrOhlc, [d, c, b, a], { uIni: 1000 })
        assert.deepEqual(os.map((o) => norm(o.timeStart)), [t00, t04, t08, t16].map((t) => norm(z(t))))
        assert.deepEqual(os.map((o) => o.rCumuProfitOrLoss), ['0.49%', '0.18%', '0.67%', undefined])
        //同一時刻之兩種寫法: 依所給次序, 不依寫法
        for (let [t1, t2] of [[z(t00), wr(t00, 840)], [wr(t00, 840), z(t00)]]) {
            let rs = await calcOrders(arrOhlc, [{ ...buildOrder('long', t1, 100, 105, 97), sid: 1 }, { ...buildOrder('long', t2, 100, 105, 97), sid: 2 }], { uIni: 1000 })
            assert.deepEqual(rs.map((o) => [o.sid, o.rCumuProfitOrLoss]), [[1, '0.49%'], [2, '0.98%']])
        }
    })

    it('calcSummary、calcOrdersSummary與精簡版: 最大持倉與最終權益依時刻計, 兩版一致', async function() {
        let base = await calcOrders(reTime(buildArrOhlc(), ['time'], z), reTime(buildOrders(), ['timeStart'], z), { uIni: 1000 })
        let ref = calcOrdersSummary(1000, structuredClone(base), z(t00), z(t20))
        assert.deepEqual([ref.uTradeAllMax, ref.numTradeAllMax, ref.uEquityFinal], [200, 2, 1006.6999999999999]) //t08時A已出場, B與C在倉
        let keys = ['numTrade', 'numTradeFin', 'rWin', 'uTradeAllMax', 'rTradeAllMax', 'uEquityFinal', 'btDays', 'btYears', 'rEquivalentCumuProfitOrLossFinalNormYear']
        let refS = await calcSummary(ott, 1000, structuredClone(base), z(t00), z(t20))
        for (let i = 0; i < OFFS.length; i++) {
            //各單之起訖分別用不同寫法: B之進場與A之出場為同一時刻(t04)而寫法不同
            let k = 0
            let os = reTime(structuredClone(base), ['timeStart', 'timeEnd'], (t) => wr(t.slice(0, 19), OFFS[(i + k++) % OFFS.length]))
            let full = calcOrdersSummary(1000, structuredClone(os), z(t00), z(t20))
            assert.deepEqual(norm(full), norm(ref), `i=${i}`)
            let simple = calcOrdersSummarySimple(1000, os, z(t00), z(t20))
            for (let key of keys) {
                assert.equal(simple[key], ref[key], `i=${i} ${key}`)
            }
            assert.deepEqual(norm(await calcSummary(ott, 1000, structuredClone(os), z(t00), z(t20))), norm(refS), `i=${i}`)
        }
        //同一時刻(t04)一出一進而寫法不同: 該時刻之持倉為抵銷後之淨額, 與寫法無關
        let mk = (timeStart, timeEnd) => ({ timeStart, timeEnd, uTrade: 100, modeResult: 'profit', uProfitOrLoss: 1, uEquity: 1001 })
        for (let [t1, t2] of [[z(t04), wr(t04, 480)], [wr(t04, 480), z(t04)], [z(t04), z(t04)]]) {
            let os = [mk(z(t00), t1), mk(t2, z(t08))]
            assert.equal(calcOrdersSummary(1000, structuredClone(os), z(t00), z(t20)).uTradeAllMax, 100, `${t1} ${t2}`)
            assert.equal(calcOrdersSummary(1000, structuredClone(os), z(t00), z(t20)).numTradeAllMax, 1)
            assert.equal(calcOrdersSummarySimple(1000, os, z(t00), z(t20)).uTradeAllMax, 100, `${t1} ${t2}`)
        }
    })

    it('calcOrdersSummary與精簡版: 每單金額不為整數時, 同一批訂單換寫法後各欄逐位相同(200組)', function() {
        //規格: 規則帳本R-DATE-05(同一時刻之變化量先併計再累加)
        let nDup = 0
        let nNaive = 0 //依寫法分別併計時會得到不同值之組數(鑑別前提)
        for (let i = 0; i < 200; i++) {
            let rng = mulberry32(5000 + i * 7919)
            let any = (t) => (t === '' ? '' : wr(t, OFFS[Math.floor(rng() * OFFS.length)]))
            let tm = (k) => new Date(Date.UTC(2020, 0, 1, k * 4)).toISOString().slice(0, 19)
            let os = Array.from({ length: 12 }, () => {
                let k = Math.floor(rng() * 5)
                let bFin = rng() < 0.85
                return { timeStart: tm(k), timeEnd: bFin ? tm(k + 1 + Math.floor(rng() * 3)) : '', uTrade: (10 + rng() * 90) / 3, modeResult: bFin ? (rng() < 0.5 ? 'profit' : 'loss') : '', uProfitOrLoss: 1, uEquity: 1000 + rng(), uCumuProfitOrLoss: rng(), rCumuProfitOrLoss: '0.10%', rProfitOrLossDay: rng() / 100, dayHold: 1 }
            })
            let uni = reTime(os, ['timeStart', 'timeEnd'], z)
            let mix = reTime(os, ['timeStart', 'timeEnd'], any)
            nDup += new Set(uni.map((o) => o.timeStart)).size < 12 ? 1 : 0
            let ref = calcOrdersSummary(1000, structuredClone(uni), z(t00), z('2020-01-03T00:00:00'))
            assert.deepEqual(calcOrdersSummary(1000, structuredClone(mix), z(t00), z('2020-01-03T00:00:00')), ref, `seed ${i}`)
            let refS = calcOrdersSummarySimple(1000, uni, z(t00), z('2020-01-03T00:00:00'))
            assert.deepEqual(calcOrdersSummarySimple(1000, mix, z(t00), z('2020-01-03T00:00:00')), refS, `seed ${i}`)
            assert.equal(refS.uTradeAllMax, ref.uTradeAllMax)
            //各單之當前持倉亦逐位相同
            let holds = (rows) => {
                let rs = structuredClone(rows)
                calcOrdersSummary(1000, rs, z(t00), z('2020-01-03T00:00:00'))
                return rs.map((o) => o.uTradeAll)
            }
            assert.deepEqual(holds(mix), holds(uni), `seed ${i}`)
            //依各寫法之字串分別併計, 再依時刻累加
            let kp = new Map()
            for (let o of [...mix].sort((a, b) => new Date(a.timeStart) - new Date(b.timeStart))) {
                kp.set(o.timeStart, (kp.get(o.timeStart) || 0) + o.uTrade)
                if (o.timeEnd !== '') {
                    kp.set(o.timeEnd, (kp.get(o.timeEnd) || 0) - o.uTrade)
                }
            }
            let acc = 0
            let kpAcc = new Map()
            for (let [t, v] of [...kp].sort((a, b) => new Date(a[0]) - new Date(b[0]))) {
                acc += v
                kpAcc.set(new Date(t).getTime(), acc)
            }
            nNaive += Math.max(...mix.map((o) => Math.abs(kpAcc.get(new Date(o.timeStart).getTime())))) !== ref.uTradeAllMax ? 1 : 0
        }
        assert.ok(nDup === 200 && nNaive > 20, `${nDup} ${nNaive}`)
    })

    it('K線之時間帶與不帶時差混用, 或夾有無效時間而有效者倒序時, 五個入口皆拒收; 各自一致者照常', async function() {
        //規格: 規則帳本R-BAR-01
        let fds = ['data-ohlc', 'data-param'].map((v) => path.resolve(fdTmp, 'mixed', v))
        fds.forEach((v) => fs.mkdirSync(v, { recursive: true }))
        let conds = [{ key: 'sig', sym: '>', th: 0.5 }]
        let sig = [{ time: z(t00), param: 1 }]
        let entries = {
            'arrOhlc': [
                (arrOhlc) => calcOrders(arrOhlc, [], { uIni: 1000 }),
                async (arrOhlc) => genKLinesTpSl(arrOhlc, { tp: 0.05, sl: 0.05 }),
                async (arrOhlc) => {
                    fs.writeFileSync(path.resolve(fds[0], 'btc.json'), JSON.stringify(arrOhlc), 'utf8')
                    await buildKLinesTpSl(...fds, path.resolve(fdTmp, 'mixed', 'c.json'), { keyOhlc: 'btc', ts: t00, te: '2020-01-02T00:00:00', tps: [5], modes: ['long'] })
                },
            ],
            'opt.arrOhlc': [async (arrOhlc) => buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { sig } })],
            'series of strategy.keyOhlc': [(arrOhlc) => runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds }, async (key) => (key === 'btc' ? arrOhlc : sig))],
        }
        let bar = (time) => ({ time, Open: 100, High: 100, Low: 100, Close: 100 })
        let n = 0
        for (let [name, fns] of Object.entries(entries)) {
            for (let [i, fn] of fns.entries()) {
                let tag = `${name} ${i}`
                //中間一根不帶時差而掩蓋倒序者; 有效者皆遞增而只有一根不帶時差者
                for (let ts of [[z(t00), '2020-01-01T01:00:00', '2020-01-01T02:00:00+08:00', z(t04)], [z(t00), '2020-01-01T01:00:00', z('2020-01-01T02:00:00')]]) {
                    await assert.rejects(fn(ts.map(bar)), { message: `invalid ${name}: times must be all with or all without a time offset` }, tag)
                }
                await assert.rejects(fn([z(t00), '2020-01-01T01:00:00+24:00', '2020-01-01T08:00:00+08:00', z(t12)].map(bar)), { message: `invalid ${name}: must be in strictly increasing order of time` }, tag)
                for (let ts of [[t00, t04], [z(t00), wr(t04, 480)]]) {
                    await fn(ts.map(bar))
                }
                n++
            }
        }
        assert.equal(n, 5)
    })

    it('runStrategy與快速評估: 因子序列之寫法異於K線者仍對位, 訂單之時間取K線之寫法; 同一時刻之兩種寫法視為重複而取最後一筆', async function() {
        let ohlc = buildArrOhlc()
        let sig = buildArrSig()
        let run = async (arrOhlc, serieses, conds) => {
            let fgs = async (key) => (key === 'btc' ? arrOhlc : serieses[key])
            let ro = await runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds }, fgs)
            let session = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
            let rf = session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: { uIni: 1000, uTrade: 100, rFee: 0.0005 } }, { withOrders: true })
            assert.deepEqual(rf.orders.map((o) => [o.timeStart, o.timeEnd, o.modeResult]), ro.orders.map((o) => [o.timeStart, o.timeEnd, o.modeResult]))
            return ro.orders.map((o) => [o.timeStart, o.timeEnd])
        }
        let c = (key, opr = 'and') => ({ key, sym: '>', th: 0.5, opr })
        for (let offK of OFFS) {
            let k = (t) => wr(t, offK)
            let arrOhlc = reTime(ohlc, ['time'], k)
            for (let offS of OFFS) {
                let tag = `${offK} ${offS}`
                let serieses = { sig: reTime(sig, ['time'], (t) => wr(t, offS)), other: reTime(sig, ['time'], k) }
                assert.deepEqual(await run(arrOhlc, serieses, [c('sig')]), [[k(t00), k(t04)], [k(t08), k(t12)]], tag)
                assert.deepEqual(await run(arrOhlc, serieses, [c('sig'), c('other')]), [[k(t00), k(t04)], [k(t08), k(t12)]], tag) //兩序列各用一種寫法
            }
        }
        //序列為倒序、或缺部分時間點者亦對位
        let arrOhlc = reTime(ohlc, ['time'], z)
        assert.deepEqual(await run(arrOhlc, { sig: reTime([...sig].reverse(), ['time'], (t) => wr(t, 480)) }, [c('sig')]), [[z(t00), z(t04)], [z(t08), z(t12)]])
        assert.deepEqual(await run(arrOhlc, { sig: reTime(sig.slice(2, 4), ['time'], (t) => wr(t, 480)) }, [c('sig')]), [[z(t08), z(t12)]])
        //同一序列內同一時刻有兩種寫法: 視為重複, 取最後一筆, 且不替另一序列充數
        let dup = [{ time: z(t00), param: 1 }, { time: wr(t00, 480), param: 0 }, { time: wr(t08, 480), param: 0 }, { time: z(t08), param: 1 }]
        assert.deepEqual(await run(arrOhlc, { dup }, [c('dup')]), [[z(t08), z(t12)]])
        let dup1 = [{ time: z(t00), param: 1 }, { time: wr(t00, 480), param: 1 }, { time: z(t08), param: 1 }]
        assert.deepEqual(await run(arrOhlc, { dup1, other: [{ time: z(t08), param: 1 }] }, [c('dup1'), c('other')]), [[z(t08), z(t12)]])
        //K線各根之時差不同(如日光節約之轉換)者亦對位
        let mixed = ohlc.map((v, i) => ({ ...v, time: wr(v.time, i < 3 ? 60 : 0) }))
        assert.deepEqual(await run(mixed, { sig: reTime(sig, ['time'], z) }, [c('sig')]), [[mixed[0].time, mixed[1].time], [mixed[2].time, mixed[3].time]])
        //精度不同: 日時間之K線與秒時間之序列
        let days = ohlc.map((v, i) => ({ ...v, time: `2020-01-0${i + 1}` }))
        assert.deepEqual(await run(days, { sig: sig.map((v, i) => ({ ...v, time: `2020-01-0${i + 1}T00:00:00` })) }, [c('sig')]), [['2020-01-01', '2020-01-02'], ['2020-01-03', '2020-01-04']])
        //對照: 時刻不同者、無效時間、一帶一不帶時差者(無從得知時刻)不對位
        for (let fn of [(t) => wr(t, 480).replace('+08:00', '+07:00').replace(':00:00', ':30:00'), () => 'abc', (t) => t, () => '', () => undefined]) {
            assert.deepEqual(await run(arrOhlc, { sig: sig.map((v) => ({ ...v, time: fn(v.time) })) }, [c('sig')]), [])
        }
    })

    it('K線任一根之時間無效者: runStrategy與快速評估皆拒收並指明該根, 不論該根是否會觸發; 中段者兩者之判定相同', async function() {
        //規格: 規則帳本R-BAR-01
        let arrOhlc = buildArrOhlc()
        let serieses = { sig: buildArrSig() }
        let bads = ['abc', '', ' ', undefined, null, 1577836800000, '2020-01-01T24:00:01', '2020-13-01T00:00:00', new Date(0)]
        let n = arrOhlc.length
        for (let i = 0; i < n; i++) {
            for (let bad of bads) {
                let arr = arrOhlc.map((v, j) => (j === i ? { ...v, time: bad } : v))
                let tag = `${i} ${String(bad)}`
                assert.throws(() => buildStrategyFastSession({ arrOhlc: arr, mode: 'long', serieses }), { message: `invalid opt.arrOhlc[${i}].time: must be a time string` }, tag)
                if (i > 0 && i < n - 1) {
                    await assert.rejects(runStrategy(ott, buildStrategy('long', '>', 0.5), async (key) => (key === 'btc' ? arr : serieses.sig)), { message: `invalid series of strategy.keyOhlc[${i}].time: must be a time string` }, tag)
                }
            }
        }
        //對照: 原K線兩者皆可用
        buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
        assert.equal((await runStrategy(ott, buildStrategy('long', '>', 0.5), async (key) => (key === 'btc' ? arrOhlc : serieses.sig))).orders.length, 2)
    })

    it('runStrategies: 各策略之K線寫法不同時, 合併後依時刻排序與累計', async function() {
        let run = async (offA, offB) => {
            let fgs = async (key) => {
                let off = key.endsWith('A') ? offA : offB
                return reTime(key.startsWith('btc') ? buildArrOhlc() : buildArrSig(), ['time'], (t) => wr(t, off))
            }
            let mk = (sid, mode, sym) => ({ sid, ...buildStrategy(mode, sym, 0.5), keyOhlc: `btc${sid}`, conds: [{ key: `sig${sid}`, sym, th: 0.5, opr: 'and' }] })
            let rr = await runStrategies(ott, [mk('A', 'long', '>'), mk('B', 'short', '<')], fgs)
            return norm({ orders: rr.orders, summary: rr.summary })
        }
        let ref = await run(0, 0)
        assert.deepEqual(ref.orders.map((o) => o.sid), ['A', 'B', 'A', 'B', 'B', 'B'])
        for (let off of OFFS) {
            assert.deepEqual(await run(0, off), ref, `${off}`)
            assert.deepEqual(await run(off, 0), ref, `${off}`)
        }
        //withSummary為false時訂單之次序亦依時刻
        let fgs = async (key) => reTime(key.startsWith('btc') ? buildArrOhlc() : buildArrSig(), ['time'], (t) => wr(t, key.endsWith('A') ? 0 : 840))
        let rr = await runStrategies(ott, [{ sid: 'A', ...buildStrategy('long', '>', 0.5), keyOhlc: 'btcA', conds: [{ key: 'sigA', th: 0.5 }] }, { sid: 'B', ...buildStrategy('long', '>', 0.5), keyOhlc: 'btcB', conds: [{ key: 'sigB', th: 0.5 }] }], fgs, { withSummary: false })
        assert.deepEqual(rr.orders.map((o) => o.sid), ['A', 'B', 'A', 'B'])
    })

    it('loadKLinesTpSl之ordersFromBars: 進場時間之寫法異於快取者仍取得該根; 排序依時刻; maxExitTime與出場時間以時刻比較', async function() {
        let build = async (fd, arrOhlc, ts, te) => {
            let fds = ['data-ohlc', 'data-param'].map((v) => path.resolve(fdTmp, fd, v))
            fds.forEach((v) => fs.mkdirSync(v, { recursive: true }))
            fs.writeFileSync(path.resolve(fds[0], 'btc.json'), JSON.stringify(arrOhlc), 'utf8')
            let fpJson = path.resolve(fdTmp, fd, 'c.json')
            await buildKLinesTpSl(...fds, fpJson, { keyOhlc: 'btc', ts, te, tps: [5], modes: ['long'] })
            return loadKLinesTpSl(fpJson).ordersFromBars
        }
        let ofb = await build('z', reTime(buildArrOhlc(), ['time'], z), t00, '2020-01-02T00:00:00')
        let opt = { uTrade: 100, uIni: 1000 }
        let ref = ofb('long', 5, [z(t00), z(t04), z(t16)], opt)
        assert.deepEqual(ref.map((o) => [o.timeStart, o.timeEnd]), [[z(t00), z(t04)], [z(t04), z(t12)], [z(t16), z(t20)]])
        let k = 0
        for (let off of OFFS) {
            assert.deepEqual(ofb('long', 5, [t00, t04, t16].map((t) => wr(t, off)), opt), ref, `${off}`)
            assert.deepEqual(ofb('long', 5, [t00, t04, t16].map((t) => wr(t, off)), { ...opt, skipSort: true }), ref, `${off}`)
            assert.deepEqual(ofb('long', 5, [t16, t00, t04].map((t) => wr(t, OFFS[k++ % OFFS.length])), opt), ref, `${off}`) //各筆寫法不同且未排序
        }
        //對照: 時刻不在快取內、無效與一帶一不帶時差者略過
        assert.deepEqual(ofb('long', 5, [wr('2020-01-01T02:00:00', 480), 'abc', '', undefined, null, t04, wr(t00, 480)], opt).map((o) => o.timeStart), [z(t00)])
        //不改寫呼叫端之陣列
        let ets = Object.freeze([wr(t16, 480), z(t00)])
        assert.equal(ofb('long', 5, ets, opt).length, 2)
        //快取自身各根之寫法不同(如日光節約之轉換)者: 進場時間依時刻排序, 不依快取之鍵
        let mixed = buildArrOhlc().map((v, i) => ({ ...v, time: wr(v.time, i === 0 ? 840 : 0) })) //首根之字串大於次根
        assert.ok(mixed[0].time > mixed[1].time)
        let ofbMix = await build('mix', mixed, t00, '2020-01-02T00:00:00')
        assert.deepEqual(ofbMix('long', 5, [z(t04), z(t00)], opt).map((o) => [norm(o.timeStart), o.rCumuProfitOrLoss]), ref.slice(0, 2).map((o) => [norm(o.timeStart), o.rCumuProfitOrLoss]))
        //日時間之快取: 出場於2020-01-02者, 截止時間為2020-01-02T00:00:00即為尚未出場
        let days = buildArrOhlc().map((v, i) => ({ ...v, time: `2020-01-0${i + 1}` }))
        let ofbDay = await build('day', days, '2019-12-31T00:00:00', '2020-01-07T00:00:00')
        let ends = (maxExitTime) => ofbDay('long', 5, ['2020-01-01'], { ...opt, maxExitTime }).map((o) => o.timeEnd)
        assert.deepEqual([ends(null), ends('2020-01-01T23:59:59'), ends('2020-01-02T00:00:00'), ends('2020-01-02T00:00:01')], [['2020-01-02'], [''], [''], ['2020-01-02']])
    })

    it('隨機案: K線、序列與訂單之各時間各取一種寫法, 全鏈之結果同全部使用同一寫法者(60組)', async function() {
        this.timeout(60000)
        let nOrders = 0
        for (let i = 0; i < 60; i++) {
            let rng = mulberry32(97 + i * 7919)
            let cs = genRandomCase(rng)
            let any = (t) => wr(t, OFFS[Math.floor(rng() * OFFS.length)])
            let run = async (fK, fS, fO) => {
                let arrOhlc = reTime(cs.arrOhlc, ['time'], fK)
                let serieses = Object.fromEntries(Object.entries(cs.serieses).map(([k, v]) => [k, reTime(v, ['time'], fS)]))
                let settings = { uIni: 1000, uTrade: 100, rFee: 0.0005 }
                let ro = await runStrategy(ott, { mode: cs.mode, keyOhlc: 'ohlc', conds: cs.conds, settings: { ...settings, rTakeProfit: cs.tp, rStopLoss: cs.sl } }, async (key) => (key === 'ohlc' ? arrOhlc : serieses[key]))
                let fast = buildStrategyFastSession({ arrOhlc, mode: cs.mode, serieses }).evaluate({ conds: cs.conds, tp: cs.tp, sl: cs.sl, settings }, { withOrders: true })
                //以改寫後之訂單重新結算與統計
                let submit = reTime(ro.orders.map(({ mode, timeStart, priceStart, uTrade, priceTakeProfit, priceStopLoss, uFee }) => ({ mode, timeStart, priceStart, uTrade, priceTakeProfit, priceStopLoss, uFee, timeEnd: '', priceEnd: '', modeResult: '' })), ['timeStart'], (t) => fO(new Date(t).toISOString().slice(0, 19)))
                let closed = await calcOrders(arrOhlc, submit, { uIni: 1000 })
                let summary = await calcSummary(ott, 1000, structuredClone(closed), arrOhlc[0].time, arrOhlc.at(-1).time)
                return norm({ ro, fast, closed, summary })
            }
            let ref = await run(z, z, z)
            nOrders += ref.closed.length
            assert.deepEqual(await run(any, any, any), ref, `seed ${i}`)
        }
        assert.ok(nOrders > 300, `nOrders=${nOrders}`)
    })

})
