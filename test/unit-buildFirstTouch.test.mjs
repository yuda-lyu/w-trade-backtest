import assert from 'assert/strict'
import buildFirstTouch from '../src/buildFirstTouch.mjs'
import genKLinesTpSl from '../src/genKLinesTpSl.mjs'
import { mulberry32, buildTimes, buildArrOhlc } from './unit-setup.mjs'


//規格來源: 規則帳本R-KL-07, src/buildFirstTouch.mjs(內部用, 不入聚合入口)
//  buildFirstTouch(arrOhlc)回傳scan(tp, sl, mode): 各根以Close為進場價自次根起逐根比較, 做多以Low觸下線為止損、High觸上線為止盈, 做空相反, 同一根兩者皆觸及者為止損; 等於該線者為觸及;
//    tp、sl為null者不設該側; 進場價非正數或缺值者、掃至末根未觸及者皆為未結(win為-1、hold為0); High、Low為缺值者用到該值之一側不觸及
//  整段跳過(64根一段)只為加速, 結果同逐根比較


//refScan, 依規格逐根比較之參考計算(不分段)
let refScan = (rows, tp, sl, mode) => {
    let has = (v) => typeof v === 'number' && Number.isFinite(v)
    return rows.map((r, i) => {
        let e = r.Close
        if (!has(e) || e <= 0) {
            return [-1, 0]
        }
        for (let j = i + 1; j < rows.length; j++) {
            let { High, Low } = rows[j]
            let bSl = false
            let bTp = false
            if (mode === 'long') {
                bSl = sl !== null && has(Low) && Low <= e * (1 - sl)
                bTp = tp !== null && has(High) && High >= e * (1 + tp)
            }
            else {
                bSl = sl !== null && has(High) && High >= e * (1 + sl)
                bTp = tp !== null && has(Low) && Low <= e * (1 - tp)
            }
            if (bSl) {
                return [0, j - i]
            }
            if (bTp) {
                return [1, j - i]
            }
        }
        return [-1, 0]
    })
}

//pairs, 將scan之結果轉為[win, hold]陣列
let pairs = ({ win, hold }) => Array.from(win, (w, i) => [w, hold[i]])

//flat, n根平盤之K線(任何線皆不觸及), 供於指定位置放入觸及者
let flat = (n) => Array.from({ length: n }, () => ({ High: 100.1, Low: 99.9, Close: 100 }))


describe('buildFirstTouch', function() {

    it('隨機K線(含缺值、長期未觸及者)、各種止盈止損與其一不設者: 結果同逐根比較', function() {
        let rng = mulberry32(20261230)
        let lvs = [null, 0.001, 0.02, 0.05, 0.3, 0.9999, 1.5]
        let nHit = { 'far': 0, '0': 0, '1': 0, '-1': 0 }
        for (let k = 0; k < 60; k++) {
            let n = [0, 1, 2, 63, 64, 65, 127, 128, 129, 300][k % 10]
            let vol = [0.0005, 0.01, 0.06][k % 3] //波動小者多為長期未觸及
            let pMiss = k % 4 === 0 ? 0.1 : 0
            let c = 100
            let miss = (v) => (rng() < pMiss ? [null, '', 'x', undefined][Math.floor(rng() * 4)] : v)
            let rows = Array.from({ length: n }, () => {
                let o = c
                c = c * (1 + (rng() - 0.5) * vol)
                let High = Math.max(o, c) * (1 + rng() * vol / 2)
                let Low = Math.min(o, c) * (1 - rng() * vol / 2)
                return { High: miss(High), Low: miss(Low), Close: rng() < pMiss / 4 ? 0 : miss(c) }
            })
            let scan = buildFirstTouch(rows)
            for (let tp of lvs) {
                for (let sl of lvs) {
                    for (let mode of ['long', 'short']) {
                        let r = pairs(scan(tp, sl, mode))
                        assert.deepEqual(r, refScan(rows, tp, sl, mode), `k=${k} n=${n} tp=${tp} sl=${sl} ${mode}`)
                        r.forEach(([w, h]) => {
                            nHit[w]++
                            nHit.far += h > 128 ? 1 : 0
                        })
                    }
                }
            }
        }
        assert.ok(Object.values(nHit).every((v) => v > 1000), `鑑別前提: 止盈、止損、未結與跨越兩段以上才觸及者皆須大量出現 ${JSON.stringify(nHit)}`)
    })

    it('段之交界: 觸及之根於各段之首末位置皆判得, 等於該線者為觸及, 差最小單位者不觸及', function() {
        let n = 200
        for (let i of [0, 62, 63, 64, 65]) {
            for (let j of [63, 64, 65, 126, 127, 128, 129, 191, 192, 199]) {
                if (j <= i) {
                    continue
                }
                for (let [key, val, win] of [['High', 105, { long: 1, short: 0 }], ['Low', 95, { long: 0, short: 1 }]]) {
                    let rows = flat(n)
                    rows[j][key] = val
                    let off = flat(n)
                    off[j][key] = key === 'High' ? 104.99999999999999 : 95.00000000000001
                    for (let mode of ['long', 'short']) {
                        assert.deepEqual(pairs(buildFirstTouch(rows)(0.05, 0.05, mode))[i], [win[mode], j - i], `${i} ${j} ${key} ${mode}`)
                        assert.deepEqual(pairs(buildFirstTouch(off)(0.05, 0.05, mode))[i], [-1, 0], `${i} ${j} ${key} ${mode} 未及`)
                    }
                }
            }
        }
    })

    it('同一根兩線皆觸及者為止損; 不設止損者為止盈, 不設止盈者為止損', function() {
        let rows = flat(70)
        rows[66] = { High: 110, Low: 90, Close: 100 }
        let scan = buildFirstTouch(rows)
        for (let mode of ['long', 'short']) {
            assert.deepEqual([[0.05, 0.05], [0.05, null], [null, 0.05], [null, null]].map(([tp, sl]) => pairs(scan(tp, sl, mode))[0]), [[0, 66], [1, 66], [0, 66], [-1, 0]], mode)
        }
    })

    it('genKLinesTpSl: tp或sl為null者不設該側, 結果同以永不觸及之值代替者; 兩者皆null、未給(undefined)者throw', function() {
        //規格: 規則帳本R-KL-06
        let list = (r) => [r.win, r.hold, r.pnl].map((v) => Array.from(v))
        let arr = buildArrOhlc()
        for (let mode of ['long', 'short']) {
            for (let v of [0.03, 0.05]) {
                assert.deepEqual(list(genKLinesTpSl(arr, { tp: v, sl: null, mode })), list(genKLinesTpSl(arr, { tp: v, sl: Number.MAX_VALUE, mode })))
                assert.deepEqual(list(genKLinesTpSl(arr, { tp: null, sl: v, mode })), list(genKLinesTpSl(arr, { tp: Number.MAX_VALUE, sl: v, mode })))
            }
        }
        //手算(long, 5%): 不設止損者t04以Low觸下線處不再出場, t12之後亦無High觸及110.25故未結; 不設止盈者t00之High=106不出場, t12之Low=94觸95
        assert.deepEqual(list(genKLinesTpSl(arr, { tp: 0.05, sl: null })), [[1, -1, -1, -1, 1, -1], [1, NaN, NaN, NaN, 1, NaN], [0.05, NaN, NaN, NaN, 0.05, NaN]])
        assert.deepEqual(list(genKLinesTpSl(arr, { tp: null, sl: 0.05 })), [[0, 0, 0, -1, -1, -1], [3, 2, 1, NaN, NaN, NaN], [-0.05, -0.05, -0.05, NaN, NaN, NaN]])

        for (let o of [{ tp: null, sl: null }, {}, { tp: undefined, sl: 0.05 }, { sl: null }]) {
            assert.throws(() => genKLinesTpSl(arr, o), { message: 'invalid opt.tp: must be a positive number' }, JSON.stringify(o))
        }
        assert.throws(() => genKLinesTpSl(arr, { tp: 0.05 }), { message: 'invalid opt.sl: must be a positive number' })
        assert.throws(() => genKLinesTpSl(arr, { tp: null }), { message: 'invalid opt.sl: must be a positive number' })
    })

    it('耗時: 長期未觸及之K線(2萬根), 不到同一行程內逐根比較者之五分之一', function() {
        //規格: 規則帳本R-KL-07; 逐根比較者為平方, 兩者各取3次之最小值而比其比值, 不比絕對時間
        this.timeout(60000)
        let n = 20000
        let times = buildTimes(n, { stepSec: 60 })
        let rows = flat(n).map((v, i) => ({ time: times[i], ...v }))
        let H = Float64Array.from(rows, (v) => v.High)
        let L = Float64Array.from(rows, (v) => v.Low)
        let naive = () => {
            let nHit = 0
            for (let i = 0; i < n; i++) {
                for (let j = i + 1; j < n; j++) {
                    if (L[j] <= 50 || H[j] >= 150) {
                        nHit++
                        break
                    }
                }
            }
            return nHit
        }
        let cost = (fn) => {
            let ms = Infinity
            for (let k = 0; k < 3; k++) {
                let t = process.hrtime.bigint()
                fn()
                ms = Math.min(ms, Number(process.hrtime.bigint() - t) / 1e6)
            }
            return ms
        }
        assert.equal(naive(), 0)
        assert.equal(genKLinesTpSl(rows, { tp: 0.5, sl: 0.5 }).win.every((v) => v === -1), true)
        let a = cost(naive)
        let b = cost(() => genKLinesTpSl(rows, { tp: 0.5, sl: 0.5 }))
        assert.ok(b < a / 5, `逐根比較${a.toFixed(1)}ms, genKLinesTpSl ${b.toFixed(1)}ms`)
    })

})
