import assert from 'assert'
import { isBarTime, parseBarTime, cmpBarTime, isSameBarTime, sortByBarTime, accumByBarTime, buildAlignBarTime, chkOhlcTime, calcBtDays, calcDayHoldSpan, calcDayHoldOpen } from '../src/barTime.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import ott from '../src/ott.mjs'
import { mulberry32 } from './unit-setup.mjs'


//規格來源: 規則帳本R-BT-01(選項與檢測)、R-BT-03(span之持倉天數)、R-BT-04(span之回測天數); src/barTime.mjs(內部用, 不入聚合入口)
//  parseBarTime(obj, name): intervalSec為有效整數(iseint)、60之倍數且介於60與31536000(365日)之間, 數字或整數字串通過即轉為Number; undefined或null為未給(null)
//    timeBasis為'open'或'span', undefined或null視同'open'; 'span'須同時給intervalSec; 無效即throw, 訊息不含輸入值, 不改寫obj
let DESC = 'a positive integer multiple of 60 up to 31536000'


describe('parseBarTime', function() {

    it('未給(obj為undefined、null、{}、兩欄為undefined或null)時回傳{intervalSec:null,timeBasis:open}', function() {
        //R-BT-01: undefined或null為未給
        for (let obj of [undefined, null, {}, { intervalSec: undefined, timeBasis: undefined }, { intervalSec: null, timeBasis: null }]) {
            assert.deepStrictEqual(parseBarTime(obj, 'opt'), { intervalSec: null, timeBasis: 'open' })
        }
    })

    it('intervalSec為60之倍數之有效整數(含整數字串)且不大於31536000時轉為Number, timeBasis原樣', function() {
        //R-BT-01: 數字或整數字串(同本套件units之慣例), 通過即cint轉型; 範圍含兩端60與31536000
        let goods = [
            [14400, 14400], ['86400', 86400], [' 3600 ', 3600], [60, 60], [120, 120], ['3600.0', 3600],
            ['+86400', 86400], ['0086400', 86400], [604800, 604800], [31536000, 31536000], ['31536000', 31536000],
        ]
        for (let [v, n] of goods) {
            assert.deepStrictEqual(parseBarTime({ intervalSec: v }), { intervalSec: n, timeBasis: 'open' }, `intervalSec=${String(v)}`)
        }
        assert.deepStrictEqual(parseBarTime({ intervalSec: '86400', timeBasis: 'span' }), { intervalSec: 86400, timeBasis: 'span' })
        assert.deepStrictEqual(parseBarTime({ intervalSec: ' 3600 ', timeBasis: 'open' }), { intervalSec: 3600, timeBasis: 'open' })
    })

    it('intervalSec無效時throw, 訊息為invalid <name>.intervalSec: must be a positive integer multiple of 60 up to 31536000(不含輸入值)', function() {
        //R-BT-01: 給了而無效即throw, 不改用預設; 非60之倍數、小於60、大於365日(極大值會使span之摘要變成NaN)皆無效
        let bads = [
            0, -1, -60, 1, 59, 61, 90, 3599, 3601, 1.5, '1.5', '1', '1.0', '1e3', 3600.4, '3600.4', '0', '-3600', '', ' ', 'abc', '0x10', 'Infinity',
            31536001, 31536060, '31536060', 1e13, 9e12, 2 ** 52, 2 ** 60,
            NaN, Infinity, -Infinity, true, false, 10n, 3600n, Object(14400), {}, [], [14400], () => 1,
        ]
        for (let v of bads) {
            assert.throws(() => parseBarTime({ intervalSec: v }, 'settings'), (err) => err.message === `invalid settings.intervalSec: must be ${DESC}`, `intervalSec=${typeof v === 'bigint' ? 'bigint' : String(v)}`)
        }
        assert.throws(() => parseBarTime({ intervalSec: 0 }), { message: `invalid opt.intervalSec: must be ${DESC}` })
    })

    it('timeBasis非open或span時throw, 訊息為invalid <name>.timeBasis: must be one of \'open\', \'span\'', function() {
        //R-BT-01: 字串全等, 大小寫與前後空白皆不接受
        let bads = ['', 'OPEN', 'Span', ' span', 'close', 1, 0, true, {}, [], Object('span')]
        for (let v of bads) {
            assert.throws(() => parseBarTime({ intervalSec: 14400, timeBasis: v }, 'opt'), (err) => err.message === `invalid opt.timeBasis: must be one of 'open', 'span'`, `timeBasis=${String(typeof v)}`)
        }
    })

    it('timeBasis為span而未給intervalSec時throw', function() {
        //R-BT-01: span須同時給intervalSec
        for (let obj of [{ timeBasis: 'span' }, { timeBasis: 'span', intervalSec: null }, { timeBasis: 'span', intervalSec: undefined }]) {
            assert.throws(() => parseBarTime(obj, 'strategies[2].settings'), { message: `invalid strategies[2].settings.intervalSec: must be ${DESC} when strategies[2].settings.timeBasis is 'span'` })
        }
        //intervalSec無效者先報intervalSec本身
        assert.throws(() => parseBarTime({ timeBasis: 'span', intervalSec: -1 }, 'opt'), { message: `invalid opt.intervalSec: must be ${DESC}` })
    })

    it('不改寫呼叫端之物件, 各欄只讀取一次', function() {
        //R-BT-01: 不改寫呼叫端之物件
        let obj = { intervalSec: '86400', timeBasis: 'span', other: 1 }
        let snap = JSON.stringify(obj)
        parseBarTime(obj, 'opt')
        assert.strictEqual(JSON.stringify(obj), snap)
        let nRead = 0
        let objGetter = {
            get intervalSec() {
                nRead++
                return 86400
            },
            timeBasis: 'span',
        }
        assert.deepStrictEqual(parseBarTime(objGetter), { intervalSec: 86400, timeBasis: 'span' })
        assert.strictEqual(nRead, 1)
    })

})


describe('cmpBarTime, chkOhlcTime', function() {

    it('cmpBarTime: 依時刻比較(時差、精度不同者亦然), 早為-1、晚為1、同一時刻為0; 無從得知時刻差者比原值', function() {
        //規格: 規則帳本R-DATE-05
        let cs = [
            ['2020-01-01T00:00:00', '2020-01-01T04:00:00', -1],
            ['2020-01-01T00:00:00.000', '2020-01-01T00:00:00.001', -1],
            ['2020-01-03T00:00:00+08:00', '2020-01-03T00:00:01+08:00', -1],
            ['2020-01-03T02:00:00+14:00', '2020-01-03T00:00:00+00:00', -1], //字串次序相反
            ['2020-01-03T02:00:00+14:00', '2020-01-03T00:00:00Z', -1],
            ['2020-01-02T20:00:00-08:00', '2020-01-03T03:00:00Z', 1], //字串次序相反(時刻為04:00Z)
            ['2020-01-01T05:00:00+08:00', '2020-01-01T01:00:00-08:00', -1], //只差時差之正負號, 字串次序相反
            ['2020-01-03T00:00:00Z', '2020-01-03T08:00:00+08:00', 0], //同一時刻之兩種寫法
            ['2020-01-01', '2020-01-01T00:00:00', 0],
            ['2020-01-01', '2020-01-01T00:00:00.001', -1],
            ['2020-01-01T00:00:00', '2020-01-01T00:00:00', 0],
        ]
        for (let [a, b, r] of cs) {
            assert.strictEqual(cmpBarTime(a, b), r, `${a} ${b}`)
            assert.strictEqual(cmpBarTime(b, a), r === 0 ? 0 : -r, `${b} ${a}`)
        }
        //一帶一不帶時差、無效字串、非字串
        assert.strictEqual(cmpBarTime('2020-01-01T00:00:00', '2020-01-02T00:00:00Z'), -1)
        assert.strictEqual(cmpBarTime('abc', 'abd'), -1)
        assert.strictEqual(cmpBarTime(2, 1), 1)
        assert.strictEqual(cmpBarTime(undefined, undefined), 0)
        assert.strictEqual(cmpBarTime('2020-01-01T00:00:00', undefined), 0)
    })

    it('chkOhlcTime: 重複或倒序即throw(訊息含名稱); 剔除無效時間後仍遞增者不由此判定', function() {
        //規格: 規則帳本R-BAR-01
        let msg = { message: 'invalid opt.arrOhlc: must be in strictly increasing order of time' }
        let mk = (ts) => ts.map((time) => ({ time }))
        let chk = (ts) => chkOhlcTime(mk(ts), 'opt.arrOhlc')
        let [a, b, c] = ['2020-01-01T00:00:00', '2020-01-01T04:00:00', '2020-01-01T08:00:00']
        for (let ts of [[a, b, c], [a], [], ['2020-01-01', '2020-01-02'], [undefined, b, c], [a, 'abc', b], [a, b, ''], [undefined, undefined]]) {
            assert.strictEqual(chk(ts), undefined, String(ts))
        }
        for (let ts of [[b, a], [a, a], [a, b, b], [a, c, b], [a, b, a], [b, undefined, a], [a, 'abc', a]]) {
            assert.throws(() => chk(ts), msg, String(ts))
        }
        //夾有無效時間而逐根之字串次序皆遞增者, 仍以有效時間判定
        for (let ts of [
            ['2020-01-01T00:00:00Z', '2020-01-01T01:00:00+24:00', '2020-01-01T08:00:00+08:00'], //首末為同一時刻
            ['2020-01-01T04:00:00Z', '2020-01-01T05:00:00+24:00', '2020-01-01T08:00:00+08:00'], //末根較早
            ['2020-01-01', '2020-01-01 00:00:00', '2020-01-01T00:00:00'],
        ]) {
            assert.ok(ts.every((t, i) => i === 0 || ts[i - 1] < t)) //前提: 字串遞增
            assert.throws(() => chk(ts), msg, String(ts))
        }
        //無效時間本身之次序不影響有效者
        for (let ts of [['2020-02-28T00:00:00Z', '2020-02-30T00:00:00Z', '2020-02-29T00:00:00Z'], ['2020-01-01T00:00:00Z', '2020-01-01T09:00:00+24:00', '2020-01-01T09:00:00+08:00']]) {
            assert.strictEqual(chk(ts), undefined, String(ts))
        }
    })

    it('chkOhlcTime: 有效時間帶與不帶時差混用即throw(訊息含名稱), 先於次序之判定; 無效時間不計', function() {
        //規格: 規則帳本R-BAR-01
        let msg = { message: 'invalid opt.arrOhlc: times must be all with or all without a time offset' }
        let chk = (ts) => chkOhlcTime(ts.map((time) => ({ time })), 'opt.arrOhlc')
        let [a, b, c] = ['2020-01-01T00:00:00', '2020-01-01T04:00:00', '2020-01-01T08:00:00']
        for (let ts of [
            [a, `${b}Z`], [`${a}Z`, b], [a, b, `${c}+08:00`], [`${a}Z`, b, `${c}Z`], ['2020-01-01', `${b}.000Z`],
            [`${a}Z`, b, '2020-01-01T02:00:00+08:00', `${c}Z`], //另有倒序
            [b, `${a}Z`], [`${a}Z`, 'abc', b], [`${a}Z`, undefined, b, 'abc'], //倒序, 夾有無效時間
        ]) {
            assert.throws(() => chk(ts), msg, String(ts))
        }
        //全部帶(時差可不同)、全部不帶(精度可不同)者可用; 無效時間不論其寫法
        for (let ts of [[`${a}Z`, `${c}+08:00`.replace('08:00:00+', '12:00:00+'), `${c}.000Z`], ['2020-01-01', b, `${c}.000`], [a, '2020-01-01T01:00:00+24:00', b], [`${a}Z`, '2020-01-01 02:00:00', `${b}Z`]]) {
            assert.strictEqual(chk(ts), undefined, String(ts))
        }
    })

    it('耗時: chkOhlcTime另檢各根之time是否有效者(5萬根同一寫法), 不到同一行程內逐根以isBarTime判定者之五分之三', function() {
        //規格: 規則帳本R-BAR-01; 與前一有效時間同一寫法且同一日者只檢其時分秒. 各取3次之最小值而比其比值, 不比絕對時間
        this.timeout(60000)
        let rows = Array.from({ length: 50000 }, (_, i) => ({ time: new Date(Date.UTC(2015, 0, 1) + i * 3600000).toISOString().slice(0, 19) }))
        let cost = (fn) => Math.min(...[1, 2, 3].map(() => {
            let t = performance.now()
            fn()
            return performance.now() - t
        }))
        let r = 0
        for (let k = 0; k < 3; k++) { //比值受其他行程干擾時重量, 三次皆不符才為紅
            r = cost(() => chkOhlcTime(rows, 'arrOhlc', 'all')) / cost(() => rows.forEach((v) => isBarTime(v.time)))
            if (r < 0.6) {
                break
            }
        }
        assert.ok(r < 0.6, `比值 ${r}`)
    })

    it('chkOhlcTime: 隨機序列(各種寫法、重複、倒序、混用、無效)之判定同逐項推得者', function() {
        //參考解: 由產生時所記之時刻與種類判定, 不經被測之比較
        let rng = mulberry32(20261226)
        let pick = (vs) => vs[Math.floor(rng() * vs.length)]
        let n = { ok: 0, order: 0, mixed: 0 }
        for (let i = 0; i < 4000; i++) {
            let pMix = pick([0, 0, 0.1])
            let pBad = pick([0, 0.1, 0.4])
            let base = pick(['with', 'without'])
            let ms = Date.UTC(2020, 0, 1)
            let rows = Array.from({ length: 1 + Math.floor(rng() * 7) }, () => {
                if (rng() < pBad) {
                    return { time: pick(['abc', '', undefined, null, '2020-02-30T00:00:00Z', '2020-01-01 04:00:00', '2020-01-01T01:00:00+24:00', '~']) }
                }
                ms += pick([3600000, 14400000, 86400000, 14400500, 3600000, 86400000, 14400000, rng() < 0.3 ? 0 : 3600000, rng() < 0.3 ? -7200000 : 3600000])
                let kind = rng() < pMix ? (base === 'with' ? 'without' : 'with') : base
                let off = kind === 'with' ? pick([0, 480, -480, 840]) : 0
                let s = new Date(ms + off * 60000).toISOString().slice(0, ms % 1000 === 0 && rng() < 0.8 ? 19 : 23)
                let p = (v) => `${v}`.padStart(2, '0')
                let a = Math.abs(off)
                return { time: kind === 'without' ? s : `${s}${off < 0 ? '-' : '+'}${p(a / 60)}:${p(a % 60)}`, ms, kind }
            })
            let vs = rows.filter((v) => v.kind)
            let r = vs.some((v) => v.kind !== vs[0].kind) ? 'mixed' : (vs.some((v, j) => j > 0 && v.ms <= vs[j - 1].ms) ? 'order' : 'ok')
            n[r]++
            let msg = ''
            try {
                chkOhlcTime(rows, 'x')
            }
            catch (err) {
                msg = err.message
            }
            assert.strictEqual(msg, { ok: '', order: 'invalid x: must be in strictly increasing order of time', mixed: 'invalid x: times must be all with or all without a time offset' }[r], JSON.stringify(rows))
        }
        assert.ok(n.ok > 500 && n.order > 500 && n.mixed > 300, JSON.stringify(n))
    })

})


describe('isSameBarTime, sortByBarTime, accumByBarTime, buildAlignBarTime', function() {
    //規格: 規則帳本R-DATE-05(時間之先後與相同與否以時刻判定)

    it('isSameBarTime: 同一時刻之不同寫法為相同; 非字串者與一帶一不帶時差者只認相等', function() {
        for (let [a, b, r] of [
            ['2020-01-03T00:00:00Z', '2020-01-03T08:00:00+08:00', true], ['2020-01-01', '2020-01-01T00:00:00', true], ['2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z', true],
            ['2020-01-03T00:00:00Z', '2020-01-03T00:00:00+08:00', false], ['2020-01-03T00:00:00', '2020-01-03T00:00:00Z', false],
            ['abc', 'abc', true], ['abc', 'abd', false], [undefined, undefined, true], [undefined, '2020-01-01', false], [null, undefined, false], [5, 5, true], [5, '5', false],
        ]) {
            assert.strictEqual(isSameBarTime(a, b), r, `${a} ${b}`)
            assert.strictEqual(isSameBarTime(b, a), r, `${b} ${a}`)
        }
    })

    it('sortByBarTime: 依時刻由早至晚, 同一時刻者維持所給次序, 不改寫所給陣列; 時間非字串者排於其後', function() {
        let ts = (rows) => rows.map((v) => v.k)
        let rows = [
            { k: 1, t: '2020-01-03T04:00:00Z' }, { k: 2, t: '2020-01-03T14:00:00+14:00' }, { k: 3, t: '2020-01-02T20:00:00-08:00' }, { k: 4, t: '2020-01-03T12:00:00.000+08:00' }, { k: 5, t: '2020-01-03T03:59:59Z' },
        ]
        let snap = structuredClone(rows)
        assert.deepStrictEqual(ts(sortByBarTime(rows, 't')), [2, 5, 1, 3, 4]) //2為00:00Z, 1、3、4皆為04:00Z
        assert.deepStrictEqual(ts(sortByBarTime([...rows].reverse(), 't')), [2, 5, 4, 3, 1])
        assert.deepStrictEqual(rows, snap)
        assert.deepStrictEqual(ts(sortByBarTime([{ k: 1 }, { k: 2, t: null }, { k: 3, t: '2020-01-02' }, { k: 4, t: '2020-01-01' }, { k: 5, t: undefined }], 't')), [4, 3, 2, 1, 5]) //同lodash sortBy
        assert.deepStrictEqual(sortByBarTime([], 't'), [])
        assert.deepStrictEqual(sortByBarTime(undefined, 't'), [])
    })

    it('accumByBarTime: 依時刻累計, 同一時刻之各寫法得同一累計值(該時刻全部變化量併計後)', function() {
        let [a, b, b2, b3, c] = ['2020-01-01T14:00:00+14:00', '2020-01-01T04:00:00Z', '2020-01-01T12:00:00+08:00', '2019-12-31T20:00:00-08:00', '2020-01-01T00:00:00-08:00']
        let r = accumByBarTime(new Map([[c, 1000], [b, 10], [a, 1], [b2, -1], [b3, 100]]))
        assert.deepStrictEqual(new Map([[a, 1], [b, 110], [b2, 110], [b3, 110], [c, 1110]]), r)
        //同一寫法者; 無時間者
        assert.deepStrictEqual([...accumByBarTime(new Map([['2020-01-02', 2], ['2020-01-01', 1], ['2020-01-03', 3]]))], [['2020-01-01', 1], ['2020-01-02', 3], ['2020-01-03', 6]])
        assert.deepStrictEqual(accumByBarTime(new Map()), new Map())
        //非字串之鍵不與他者併計
        assert.deepStrictEqual([...accumByBarTime(new Map([[undefined, 5], ['2020-01-01', 1]]))], [['2020-01-01', 1], [undefined, 6]])
    })

    it('accumByBarTime: 變化量依所給次序逐筆給入(同一時間可多筆), 換寫法後逐位相同', function() {
        let [a, b, b2, b3] = ['2020-01-01T00:00:00Z', '2020-01-01T04:00:00Z', '2020-01-01T04:00:00+00:00', '2020-01-01T12:00:00+08:00']
        //同一時刻先併計再累加: 0.1 + (0.2 - 0.1), 不是(0.1 + 0.2) - 0.1
        assert.strictEqual(accumByBarTime([[a, 0.1], [b, -0.1], [b2, 0.2]]).get(b2), 0.2)
        //同一時刻之各筆依所給次序併計, 不依寫法分組: (0.1 - 0.2) + 0.3, 不是(0.1 + 0.3) - 0.2
        assert.notStrictEqual(0.1 - 0.2 + 0.3, 0.1 + 0.3 - 0.2) //前提
        for (let ts of [[b, b, b], [b, b2, b], [b2, b3, b], [b, b, b3]]) {
            let r = accumByBarTime([[ts[0], 0.1], [ts[1], -0.2], [ts[2], 0.3]])
            for (let t of ts) {
                assert.strictEqual(r.get(t), 0.1 - 0.2 + 0.3, String(ts))
            }
        }
    })

    it('buildAlignBarTime: 同一時刻者回傳K線之寫法, 其餘原樣回傳; 與查找之次序無關', function() {
        let bars = Array.from({ length: 50 }, (v, i) => `${new Date(Date.UTC(2020, 0, 1, i * 4)).toISOString().slice(0, 19)}Z`)
        let to8 = (t) => `${new Date(Date.parse(t) + 8 * 3600000).toISOString().slice(0, 19)}+08:00`
        let orders = { 順序: bars, 倒序: [...bars].reverse(), 跳躍: [bars[49], bars[0], bars[25], bars[25], bars[1], bars[48], bars[3]] }
        for (let [k, ts] of Object.entries(orders)) {
            let align = buildAlignBarTime(bars)
            assert.deepStrictEqual(ts.map((t) => align(to8(t))), ts, k)
        }
        let align = buildAlignBarTime(bars)
        for (let t of [bars[7], '2020-01-01T09:00:00+08:00', '2019-12-31T00:00:00+08:00', '2021-01-01T00:00:00+08:00', '2020-01-01T00:00:00', '2020-01-01T01:00:00Z', 'abc', '', undefined, null, 5]) {
            assert.strictEqual(align(t), t)
        }
        //K線含無效時間與不同時差者
        let mixed = ['2020-01-01T01:00:00+01:00', 'abc', '2020-01-01T04:00:00Z', undefined, '2020-01-01T08:00:00+00:00']
        let align2 = buildAlignBarTime(mixed)
        assert.deepStrictEqual(['2020-01-01T00:00:00Z', '2020-01-01T12:00:00+08:00', '2020-01-01T08:00:00Z'].map((t) => align2(t)), [mixed[0], mixed[2], mixed[4]])
        assert.strictEqual(buildAlignBarTime([])('2020-01-01'), '2020-01-01')
    })

})


describe('calcDayHoldSpan, calcDayHoldOpen, calcBtDays', function() {

    it('calcDayHoldSpan: 進場棒收盤至出場棒收盤之時長(日), 無條件進位, 至少1日', function() {
        //R-BT-03: 為經過之時長而非根數(日線無缺根時持k根即k日, 有缺根時為經過之日數); 日內以經過時長計, 與午夜位置無關
        let cs = [
            ['2022-07-01T00:00:00', '2022-07-02T00:00:00', 1], //日線次根
            ['2022-07-01T00:00:00', '2022-07-08T00:00:00', 7], //日線持7根
            ['2022-07-01T08:00:00', '2022-07-02T08:00:00', 1], //日線開盤不在0點
            ['2022-07-01T00:00:00', '2022-07-03T00:00:00', 2], //日線07-02缺根: 持1根而經過2日, 取經過之日數
            ['2022-07-01T00:00:00', '2022-07-04T00:00:00', 3], //3日線1根
            ['2024-01-01T00:00:00', '2024-01-15T00:00:00', 14], //週線持2根
            ['2022-07-01T20:00:00', '2022-07-02T00:00:00', 1], //4hr當日最後一根進場、次根出場(現行為2)
            ['2022-07-01T08:00:00', '2022-07-02T04:00:00', 1], //4hr 20小時
            ['2022-07-01T08:00:00', '2022-07-02T08:00:00', 1], //4hr 24小時
            ['2022-07-01T08:00:00', '2022-07-02T12:00:00', 2], //4hr 28小時
            ['2022-07-01T23:00:00', '2022-07-02T00:00:00', 1], //1hr跨午夜
            ['2024-02-29T23:59:00', '2024-03-01T00:00:00', 1], //1分線跨午夜(跨閏日)
            ['2024-02-29T00:00:00', '2024-02-29T23:59:00', 1], //1分線差1分不足1日
            ['2024-02-29T00:00:00', '2024-03-01T00:00:00', 1], //恰1日
            ['2024-02-29T00:00:00', '2024-03-01T00:01:00', 2], //1日又1分(進位)
            ['2024-02-29T00:00:00', '2024-03-01T00:14:00', 2], //1日又14分(進位之邊界: 不可四捨五入)
            ['2024-02-29T00:00:00', '2024-03-02T23:59:00', 3], //2日23時59分
            ['2022-07-01T00:00:00', '2022-07-01T00:00:00', 1], //同時刻(至少1日)
        ]
        for (let [ts, te, d] of cs) {
            assert.strictEqual(calcDayHoldSpan(ts, te), d, `${ts} -> ${te}`)
        }
    })

    it('calcDayHoldOpen: 起日至訖日之日數(頭尾皆含), 日字串取自ott; 年份0000~9999以日曆欄位計, 超出或無效回NaN', function() {
        //R-DATE-01; ottRaw直接以輸入字串為日字串, 隔離ott之解析, 只測日數之計算
        let ottRaw = (t) => ({ format: () => t })
        let cs = [
            ['2020-03-05', '2020-03-05', 1], //同日
            ['2020-01-31', '2020-02-01', 2], //跨月
            ['2019-12-31', '2020-01-01', 2], //跨年
            ['2020-02-28', '2020-03-01', 3], //閏年
            ['2021-02-28', '2021-03-01', 2], //平年
            ['2100-02-28', '2100-03-01', 2], //世紀非閏年
            ['2000-02-28', '2000-03-01', 3], //400年閏年
            ['0000-02-28', '0000-03-01', 3], //年0000為閏年
            ['0099-12-31', '0100-01-01', 2], //年份0~99不對映為1900~1999
            ['9999-12-31', '9999-12-31', 1], //年份上界
            ['2000-01-01', '2030-01-01', 10959], //長區間
            ['2020-01-02', '2020-01-01', 0], //訖日早於起日
            ['2020-03-02', '2020-02-27', -3],
        ]
        for (let [ds, de, d] of cs) {
            assert.strictEqual(calcDayHoldOpen(ottRaw, ds, de), d, `${ds} -> ${de}`)
        }
        let bad = [
            ['Invalid Date', '2020-01-01'],
            ['2020-01-01', 'Invalid Date'],
            ['Invalid Date', 'Invalid Date'],
            ['2021-02-29', '2021-03-01'], //不存在之日
            ['2021-02-29', '2021-02-29'], //同一不存在之日(起訖字串相同亦不得計為1日)
            ['10000-01-01', '10000-01-02'], //年份超出0000~9999
            ['2020-1-1', '2020-01-02'], //非YYYY-MM-DD之寫法
        ]
        for (let [ds, de] of bad) {
            assert.ok(Number.isNaN(calcDayHoldOpen(ottRaw, ds, de)), `${ds} -> ${de}`)
        }
    })

    it('calcBtDays: open為兩標籤之日差(截斷), span計至末根收盤', function() {
        //R-BT-04
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: null, timeBasis: 'open' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 86400, timeBasis: 'open' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 86400, timeBasis: 'span' }), 1013)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 14400, timeBasis: 'span' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-02T20:00:00', { intervalSec: 14400, timeBasis: 'open' }), 1)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-02T20:00:00', { intervalSec: 14400, timeBasis: 'span' }), 2)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-01T23:00:00', { intervalSec: 3600, timeBasis: 'span' }), 1)
        //1分線: 首根23:30、末根次日23:29, span恰1日, open為0
        assert.strictEqual(calcBtDays('2024-02-29T23:30:00', '2024-03-01T23:29:00', { intervalSec: 60, timeBasis: 'open' }), 0)
        assert.strictEqual(calcBtDays('2024-02-29T23:30:00', '2024-03-01T23:29:00', { intervalSec: 60, timeBasis: 'span' }), 1)
        //不足1日之窗為0
        assert.strictEqual(calcBtDays('2024-02-29T00:00:00', '2024-02-29T22:00:00', { intervalSec: 3600, timeBasis: 'span' }), 0)
        //週線12根: open 77日, span 84日
        assert.strictEqual(calcBtDays('2024-01-01T00:00:00', '2024-03-18T00:00:00', { intervalSec: 604800, timeBasis: 'open' }), 77)
        assert.strictEqual(calcBtDays('2024-01-01T00:00:00', '2024-03-18T00:00:00', { intervalSec: 604800, timeBasis: 'span' }), 84)
        //每根時長與資料間距不符時不檢查: 日線之窗給14400則只加4小時(截斷後與open同), 給604800則多算6日
        assert.strictEqual(calcBtDays('2023-01-01T00:00:00', '2023-01-07T00:00:00', { intervalSec: 14400, timeBasis: 'span' }), 6)
        assert.strictEqual(calcBtDays('2023-01-01T00:00:00', '2023-01-07T00:00:00', { intervalSec: 604800, timeBasis: 'span' }), 13)
    })

    //R-DATE-03: calcBtDays、calcDayHoldSpan之兩標籤之差以wsemi getTimeDiff計, 不帶時差者為牆鐘差(每日固定86400秒, 不受時區之日光節約影響), 帶時差者為時刻差, 任一無效或一帶一不帶回NaN
    //  DAYS0, 台北午夜不存在之日(1937年改用+09:00與1946~1961、1974、1975、1979之日光節約起始), 以Intl逐30分掃描1896~1989之牆鐘取得
    let DAYS0 = ['1937-10-01', '1946-05-15', '1947-04-15', '1948-05-01', '1949-05-01', '1950-05-01', '1951-05-01', '1952-03-01', '1953-04-01', '1954-04-01', '1955-04-01', '1956-04-01', '1957-04-01', '1958-04-01', '1959-04-01', '1960-06-01', '1961-06-01', '1974-04-01', '1975-04-01', '1979-07-01']
    let addD = (s, n) => new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)) + n)).toISOString().slice(0, 10)

    it('calcBtDays、calcDayHoldSpan: 台北午夜不存在之20日以牆鐘差計(修前少1日或多1日)', function() {
        //前提: 各日之午夜(以+08:00換算之時刻)於台北顯示為01:00, 即該午夜不存在(以Intl判定, 不經被測物)
        let fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        for (let D of DAYS0) {
            let t = Date.parse(`${D}T00:00:00+08:00`)
            assert.strictEqual(fmt.format(new Date(t)), '01:00', `前提: ${D}之午夜不存在`)
        }
        assert.strictEqual(DAYS0.length, 20)

        let open = { intervalSec: null, timeBasis: 'open' }
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        let span4 = { intervalSec: 14400, timeBasis: 'span' }
        for (let D of DAYS0) {
            let D0 = addD(D, -1)
            let D1 = addD(D, 1)
            //open: 自不存在之午夜起1日之窗為1日(修前0日), 至不存在之午夜止亦為1日
            assert.strictEqual(calcBtDays(`${D}T00:00:00`, `${D1}T00:00:00`, open), 1, `open ${D} -> ${D1}`)
            assert.strictEqual(calcBtDays(`${D0}T00:00:00`, `${D}T00:00:00`, open), 1, `open ${D0} -> ${D}`)
            //span: 日線2根(首根開盤至末根收盤)為2日; 4hr自前日20:00至當日20:00為1日又4小時, 截斷為1日
            assert.strictEqual(calcBtDays(`${D0}T00:00:00`, `${D}T00:00:00`, spanD), 2, `span ${D0} -> ${D}`)
            assert.strictEqual(calcBtDays(`${D}T00:00:00`, `${D1}T00:00:00`, spanD), 2, `span ${D} -> ${D1}`)
            assert.strictEqual(calcBtDays(`${D0}T20:00:00`, `${D}T20:00:00`, span4), 1, `span4 ${D0} -> ${D}`)
            //calcDayHoldSpan: 日線次根出場為1日(修前跨入不存在之午夜者為2日), 4hr之20:00至次日04:00為8小時, 進位為1日
            assert.strictEqual(calcDayHoldSpan(`${D0}T00:00:00`, `${D}T00:00:00`), 1, `hold ${D0} -> ${D}`)
            assert.strictEqual(calcDayHoldSpan(`${D}T00:00:00`, `${D1}T00:00:00`), 1, `hold ${D} -> ${D1}`)
            assert.strictEqual(calcDayHoldSpan(`${D0}T20:00:00`, `${D}T04:00:00`), 1, `hold4 ${D0} -> ${D}`)
            assert.strictEqual(calcDayHoldSpan(`${D0}T00:00:00`, `${D1}T00:00:00`), 2, `hold2 ${D0} -> ${D1}`)
        }
    })

    it('calcBtDays、calcDayHoldSpan: 帶時差之標籤為時刻差; 年份0000~0099與地方平時之界不偏; 一帶一不帶或無效回NaN', function() {
        let open = { intervalSec: null, timeBasis: 'open' }
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        //帶時差: 2020-01-01T00:00:00+08:00至2020-01-02T00:00:00Z為32小時
        assert.strictEqual(calcBtDays('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z', open), 1)
        assert.strictEqual(calcBtDays('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z', spanD), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z'), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00+08:00', '2019-12-31T16:00:00Z'), 1) //同一時刻, 至少1日
        //年份0099為平年(不對映1999), 0100為平年, 0096為閏年
        assert.strictEqual(calcBtDays('0099-01-01T00:00:00', '0100-01-01T00:00:00', open), 365)
        assert.strictEqual(calcBtDays('0096-01-01T00:00:00', '0097-01-01T00:00:00', open), 366)
        assert.strictEqual(calcBtDays('0099-12-31T00:00:00', '0100-01-01T00:00:00', spanD), 2)
        assert.strictEqual(calcDayHoldSpan('0099-12-31T00:00:00', '0100-01-01T00:00:00'), 1)
        //台北之地方平時(+08:06)與+08:00之界(1896-01-01), 牆鐘差為1日(時刻差少6分)
        assert.strictEqual(calcBtDays('1895-12-31T00:00:00', '1896-01-01T00:00:00', open), 1)
        assert.strictEqual(calcDayHoldSpan('1895-12-31T00:00:00', '1896-01-01T00:00:00'), 1)
        //訖早於起: 截斷向0, 不出現-0(open與span皆然)
        assert.ok(Object.is(calcBtDays('2020-01-02T00:00:00', '2020-01-01T12:00:00', open), 0))
        assert.strictEqual(calcBtDays('2020-01-03T00:00:00', '2020-01-01T12:00:00', open), -1)
        assert.ok(Object.is(calcBtDays('2020-01-03T00:00:00', '2020-01-02T00:00:00', { intervalSec: 3600, timeBasis: 'span' }), 0))
        assert.ok(Object.is(calcBtDays('2020-01-03T00:00:00', '2020-01-02T00:00:00', spanD), 0))
        //calcDayHoldSpan: 訖早於起為至少1日; 多1毫秒即進位
        assert.strictEqual(calcDayHoldSpan('2020-01-03T00:00:00', '2020-01-01T00:00:00'), 1)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00', '2020-01-02T00:00:00.001'), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00', '2020-01-02T00:00:00.000'), 1)
        //舊簽章(第一參數為ott)即throw, 不靜默錯位為NaN(第866/855項續: 移除ott參數)
        assert.throws(() => calcBtDays(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00', spanD), { message: 'invalid timeOhlcStart: must be a time string' })
        assert.throws(() => calcBtDays(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00', open), { message: 'invalid timeOhlcStart: must be a time string' })
        assert.throws(() => calcDayHoldSpan(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00'), { message: 'invalid timeStart: must be a time string' })
        //一帶一不帶、無效、不存在之日期: NaN
        let bad = [
            ['2020-01-01T00:00:00', '2020-01-02T00:00:00Z'],
            ['2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00'],
            ['2020-02-30T00:00:00', '2020-03-02T00:00:00'],
            ['2020-01-01T00:00:00', 'Invalid Date'],
            ['2020-01-01 00:00:00', '2020-01-02 00:00:00'],
            ['', '2020-01-02T00:00:00'],
        ]
        for (let [ts, te] of bad) {
            assert.ok(Number.isNaN(calcBtDays(ts, te, open)), `open ${ts} -> ${te}`)
            assert.ok(Number.isNaN(calcBtDays(ts, te, spanD)), `span ${ts} -> ${te}`)
            assert.ok(Number.isNaN(calcDayHoldSpan(ts, te)), `hold ${ts} -> ${te}`)
        }
    })

    it('calcBtDays、calcDayHoldSpan: 只拒舊簽章; 新簽章之第一參數為函數者同其他無效時間回NaN, 呼叫端之無效時間契約不變', async function() {
        //規格: 舊簽章為第一參數為函數且多給1個實參(calcBtDays 4個、calcDayHoldSpan 3個)即throw; 新簽章之第一參數為函數者同其他非時間字串回NaN
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        let fn = () => '2020-01-01T00:00:00'
        assert.ok(Number.isNaN(calcBtDays(fn, '2020-01-03T00:00:00', spanD)))
        assert.ok(Number.isNaN(calcDayHoldSpan(fn, '2020-01-03T00:00:00')))
        assert.throws(() => calcDayHoldSpan(fn, '2020-01-01T00:00:00', undefined), { message: 'invalid timeStart: must be a time string' }) //舊簽章之實參數(明給undefined亦算)
        //calcOrdersRatio之span: 已平倉單之timeStart無效(含函數)時dayHold與rProfitOrLossDay為NaN, 不拋錯、不中止其餘訂單
        let os = calcOrdersRatio(ott, [
            { modeResult: 'profit', timeStart: fn, timeEnd: '2020-01-03T00:00:00', rProfitOrLoss: 0.1 },
            { modeResult: 'profit', timeStart: '2020-01-01T00:00:00', timeEnd: '2020-01-03T00:00:00', rProfitOrLoss: 0.21 },
        ], spanD)
        assert.ok(Number.isNaN(os[0].dayHold) && Number.isNaN(os[0].rProfitOrLossDay))
        assert.strictEqual(os[1].dayHold, 2)
        //calcOrdersSummarySimple(不先檢查時間字串): timeOhlcStart無效(含函數)時btDays為NaN, 不拋錯
        let sm = calcOrdersSummarySimple(1000, [], fn, '2020-01-03T00:00:00', spanD)
        assert.ok(Number.isNaN(sm.btDays))
    })

})
