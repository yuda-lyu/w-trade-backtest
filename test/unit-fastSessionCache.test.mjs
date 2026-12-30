import assert from 'assert'
import { isDeepStrictEqual } from 'util'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import runStrategy from '../src/runStrategy.mjs'
import buildBaseUnitNotional from '../src/buildBaseUnitNotional.mjs'
import ott from '../src/ott.mjs'
import { mulberry32, buildTimes } from './unit-setup.mjs'


//規格來源: src/buildStrategyFastSession.mjs 之JSDoc「評估期之加速(輸出與逐棒判斷逐位相同)」與規則帳本 R-FAST-02(S1~S11)、R-FAST-03(S12~S15)
//  S1 同一session先後評估不同條件組(遮罩與名義函數跨次重用), 每次之摘要與訂單須與「全新session之首次評估」逐位相同(快取不得串味), 亦與官方全鏈(runStrategy)對應欄位嚴格相等
//  S2 遮罩路徑(conds全為'and')之觸發同逐棒判斷: 嚴格比較(等於門檻不觸發)、sym為'>'比大於'<'比小於(其餘拒收, 見R-COND-01)、任一cond缺值整棒跳過; 首棒、末棒、32位元字界(第31、32、63、64棒)皆同
//  S3 有'or'條件者逐棒判斷(原式), 結果同官方; th為數字字串者轉為Number後評估, 結果與給數字者逐位相同
//  S4 settings.unit之數值鍵快取: 同一session內unit有無、不同值、數字字串、null交錯, 每單名義同官方; 同一組數值而unit或rule非一般物件時仍throw(不因已快取而略過檢測); 無效者每次皆throw
//  S5 遮罩快取上限(每個session 32 MiB, 以各遮罩之資料位元組加固定開銷300位元組累計): 累計恰至上限, 其後不再配置, 所占記憶體不再增加, 且結果不變
//  S6 讀取與轉型之次數: th為物件(含有valueOf者)於入口即拒收而不轉型(R-COND-01); settings.unit之各欄(數值路徑)每次評估只讀一次並以所讀之值計算
//  S7 settings.unit之讀取與判型之次序、次數與throw同原式(buildBaseUnitNotional): rule之欄為數值而無效時其後之欄不讀(其後為會throw之存取子亦同訊息), unit或rule非一般物件亦同
//  S8 conds之各元素皆於任何進場之前以索引檢測: 有空位(稀疏陣列)者不論其前之條件是否成立皆throw, 訊息同該元素沒有key; 陣列之自有方法被改寫者不影響結果
//  S9 遮罩之建立與重用(以Uint32Array配置次數觀察): 每組(序列, 方向, th)首見建一次、跨次重用(th依SameValueZero, 數字字串以轉換值計); 含'or'者與被拒收者(含conds有空位)不建
//  S10 小根數(40根)時固定開銷使上限接近實際記憶體: 遮罩數恰為floor(32 MiB/(8+300)), 快取之記憶體增量與上限同量級(獨立行程量測, test/tools/maskHeapRunner.mjs)
//  S11 累計恰等於上限之遮罩仍快取(上限為「至多32 MiB」)
//  S12 先觸結果(first-touch表)之建立與重用(以Int32Array配置次數觀察): 每組(tp, sl)首見建一次、跨次重用(數字字串以轉換值計), opt.tpsls預建者同樣重用
//  S13 先觸結果快取上限(每個session 64 MiB, 以各表之資料位元組〔每根5位元組〕加固定開銷600位元組累計): 達上限後淘汰最久未用者(取用即更新), opt.tpsls預建者計入, 淘汰後再用到時重建而結果不變
//  S14 小根數(40根)時固定開銷計入上限: 可留之表數恰為floor(64 MiB/(200+600))
//  S15 每表只存評估所讀之兩欄: 40根時超過上限之評估後, 記憶體增量與上限同量級(獨立行程量測, test/tools/ftHeapRunner.mjs)


//MASK_CAP_BYTES, MASK_OVERHEAD_BYTES, 遮罩快取之上限與每個遮罩累計時另加之固定開銷(位元組), 規格見規則帳本R-FAST-02
let MASK_CAP_BYTES = 32 * 1024 * 1024
let MASK_OVERHEAD_BYTES = 300

//FT_CAP_BYTES, FT_OVERHEAD_BYTES, 先觸結果快取之上限與每個表累計時另加之固定開銷(位元組), 規格見規則帳本R-FAST-03
let FT_CAP_BYTES = 64 * 1024 * 1024
let FT_OVERHEAD_BYTES = 600

//fpHeapRunner, 小根數時遮罩快取實際占用之量測行程
let fpHeapRunner = fileURLToPath(new URL('./tools/maskHeapRunner.mjs', import.meta.url))

//fpFtHeapRunner, 小根數時先觸結果快取實際占用之量測行程
let fpFtHeapRunner = fileURLToPath(new URL('./tools/ftHeapRunner.mjs', import.meta.url))

//keysSummary, 快速評估摘要與官方摘要須嚴格相等之欄位(同unit-buildStrategyFastSession)
let keysSummary = [
    'numTrade', 'numTradeFin', 'rWin', 'uTradeAllMax', 'rTradeAllMax', 'uEquityFinal',
    'btDays', 'btYears', 'rEquivalentCumuProfitOrLossFinalNormYear', 'timeOhlcStart', 'timeOhlcEnd',
]

//keysOrder, withOrders訂單與官方訂單須嚴格相等之欄位
let keysOrder = [
    'mode', 'timeStart', 'priceStart', 'uTrade', 'rTakeProfit', 'priceTakeProfit',
    'rStopLoss', 'priceStopLoss', 'timeEnd', 'priceEnd', 'modeResult', 'rFee', 'uFee',
    'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity',
]

//GRID, 因子值與門檻共用之格點(使因子值恰等於門檻之棒大量出現, 供等號之鑑別)
let GRID = [-0.5, -0, 0, 0.25, 0.5, 0.75, 1]

//genOhlcSer, 隨機K線(收盤價逐根相異)與因子序列(含缺值、格點值與連續值); nBars取32位元字界附近之根數
let genOhlcSer = (rng, nBars) => {
    let times = buildTimes(nBars)
    let arrOhlc = []
    let c = 100 + rng() * 50
    for (let i = 0; i < nBars; i++) {
        let c2 = c * (1 + (rng() - 0.5) * 0.08)
        let hi = Math.max(c, c2) * (1 + rng() * 0.03)
        let lo = Math.min(c, c2) * (1 - rng() * 0.03)
        arrOhlc.push({ time: times[i], Open: c, High: hi, Low: lo, Close: c2 })
        c = c2
    }
    let keys = ['k0', 'k1', 'k2']
    let serieses = {}
    for (let [j, key] of keys.entries()) {
        let pMiss = [0.05, 0.2, 0.4][j]
        let arr = []
        for (let i = 0; i < nBars; i++) {
            if (rng() < pMiss) {
                continue //缺值(該時間點不存在)
            }
            let v = rng() < 0.6 ? GRID[Math.floor(rng() * GRID.length)] : (rng() * 2 - 0.75)
            arr.push({ time: times[i], param: v })
        }
        serieses[key] = arr
    }
    return { arrOhlc, serieses, keys }
}

//genCond, 隨機條件: th多取自格點(與因子值相等之棒多), sym為'>'、'<'或未給, opr依kind
let genCond = (rng, keys, kind) => {
    let key = keys[Math.floor(rng() * keys.length)]
    let r = rng()
    let cond = { key }
    if (r < 0.42) {
        cond.sym = '>'
    }
    else if (r < 0.95) {
        cond.sym = '<'
    }
    //否則不給sym(預設'>')
    let rt = rng()
    if (rt < 0.75) {
        cond.th = GRID[Math.floor(rng() * GRID.length)]
    }
    else if (rt < 0.95) {
        cond.th = rng() * 2 - 0.75
    }
    //否則不給th(預設0)
    if (kind === 'and') {
        cond.opr = rng() < 0.8 ? 'and' : (rng() < 0.5 ? undefined : null) //未給(undefined或null)為'and'
    }
    else {
        cond.opr = rng() < 0.5 ? 'or' : 'and'
    }
    return cond
}

//runOfficial, 官方全鏈
let runOfficial = async (cs, conds, tp, sl, mode, settings) => {
    let funGetSeries = async (key) => {
        if (key === 'ohlc') {
            return cs.arrOhlc
        }
        return cs.serieses[key]
    }
    let strategy = { mode, keyOhlc: 'ohlc', conds, settings: { ...settings, rTakeProfit: tp, rStopLoss: sl } }
    return runStrategy(ott, strategy, funGetSeries)
}

//assertSameAsOfficial, 快速評估(withOrders)與官方之摘要與訂單逐欄嚴格相等
let assertSameAsOfficial = (rf, ro, tag) => {
    for (let k of keysSummary) {
        assert.ok(Object.is(rf.summary[k], ro.summary[k]), `${tag} summary.${k}: fast=${rf.summary[k]} official=${ro.summary[k]}`)
    }
    assert.strictEqual(rf.orders.length, ro.orders.length, `${tag} orders.length`)
    for (let i = 0; i < rf.orders.length; i++) {
        for (let k of keysOrder) {
            assert.ok(Object.is(rf.orders[i][k], ro.orders[i][k]), `${tag} orders[${i}].${k}: fast=${rf.orders[i][k]} official=${ro.orders[i][k]}`)
        }
    }
}

//errMsgOf, 執行並回傳throw之訊息(未throw回null)
let errMsgOf = (fn) => {
    try {
        fn()
    }
    catch (err) {
        return String(err.message)
    }
    return null
}

//indOfTime, K線時間→index
let indOfTimeOf = (arrOhlc) => new Map(arrOhlc.map((v, i) => [v.time, i]))

//countMaskAlloc, 執行fn期間計數長度為nw之Uint32Array配置次數(本套件只有觸發遮罩配置Uint32Array), 結束即還原全域
let countMaskAlloc = (nw, fn) => {
    let U32 = globalThis.Uint32Array
    let count = 0
    globalThis.Uint32Array = class extends U32 {
        constructor(...args) {
            super(...args)
            if (this.length === nw) {
                count++
            }
        }
    }
    try {
        fn()
    }
    finally {
        globalThis.Uint32Array = U32
    }
    return count
}


//countFtAlloc, 執行fn期間計數長度為n之Int32Array配置次數(本套件只有先觸結果之出場位移配置Int32Array, 每建一表一次), 結束即還原全域
let countFtAlloc = (n, fn) => {
    let I32 = globalThis.Int32Array
    let count = 0
    globalThis.Int32Array = class extends I32 {
        constructor(...args) {
            super(...args)
            if (this.length === n) {
                count++
            }
        }
    }
    try {
        fn()
    }
    finally {
        globalThis.Int32Array = I32
    }
    return count
}


describe('buildStrategyFastSession 評估期之加速(遮罩與名義函數之快取)', function() {

    it('S5 遮罩快取上限: 達上限後遮罩所占記憶體不再增加, 且結果同全新session(65536根 × 8192個相異門檻)', function() {
        this.timeout(120000)
        //K線與因子: 65536根(遮罩每個8 KiB另加固定開銷, 32 MiB上限約3951個), 時間以UTC毫秒推算(只需為有效且遞增之秒時間字串)
        let n = 65536
        let t0 = Date.UTC(2020, 0, 1)
        let rng = mulberry32(20261206)
        let arrOhlc = []
        let ser = []
        let c = 1000
        for (let i = 0; i < n; i++) {
            let time = new Date(t0 + i * 4 * 3600 * 1000).toISOString().slice(0, 19)
            let c2 = c * (1 + (rng() - 0.5) * 0.06)
            arrOhlc.push({ time, Open: c, High: Math.max(c, c2) * 1.01, Low: Math.min(c, c2) * 0.99, Close: c2 })
            c = c2
            ser.push({ time, param: (i % 1000) / 1000 })
        }
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: ser } })
        let st = { uIni: 1000, uTrade: 100, rFee: 0.0005 }
        let ev = (s, th, sym = '>') => s.evaluate({ conds: [{ key: 'k', sym, th, opr: 'and' }], tp: 0.02, sl: 0.02, settings: st })
        let nw = Math.ceil(n / 32) //遮罩之32位元字數
        let nMask = countMaskAlloc(nw, () => ev(sess, 0.9985)) //預熱(建first-touch表與一個遮罩)
        assert.strictEqual(nMask, 1, '鑑別前提: 首次評估配置一個遮罩')
        let ab0 = process.memoryUsage().arrayBuffers
        //8192個相異門檻(皆大於全部因子值, 不進場): 無上限時遮罩共64 MiB
        nMask += countMaskAlloc(nw, () => {
            for (let j = 0; j < 8192; j++) {
                let sm = ev(sess, 2 + j * 1e-6)
                assert.strictEqual(sm.numTrade, 0)
            }
        })
        let grow = process.memoryUsage().arrayBuffers - ab0
        let capMiB = 32
        //累計值 = 各遮罩之(資料位元組 + 固定開銷)之和, 恰至上限(再多一個即超過), 達上限後不再配置(含不快取之臨時遮罩)
        let nbMask = nw * 4 + MASK_OVERHEAD_BYTES
        assert.strictEqual(nMask, Math.floor(MASK_CAP_BYTES / nbMask), `遮罩配置${nMask}個 × (${nw * 4}+${MASK_OVERHEAD_BYTES})位元組 = ${nMask * nbMask}, 應恰至上限${capMiB} MiB`)
        assert.strictEqual(countMaskAlloc(nw, () => ev(sess, 3)), 0, '達上限後不配置遮罩')
        assert.ok(grow <= (capMiB + 1) * 1024 * 1024, `遮罩所占記憶體增加${(grow / 1048576).toFixed(1)} MiB, 應不超過上限${capMiB} MiB(+1 MiB)`)
        assert.ok(grow >= 16 * 1024 * 1024, `遮罩所占記憶體增加${(grow / 1048576).toFixed(1)} MiB, 應達16 MiB以上(鑑別前提: 確有快取遮罩; 量測期間回收之他物可使增量略低於上限)`)
        //達上限後: 已快取與未快取之門檻、兩方向、多條件, 結果皆同全新session(全新session走遮罩路徑)
        let checks = [
            [{ key: 'k', sym: '>', th: 0.9985, opr: 'and' }], //已快取
            [{ key: 'k', sym: '>', th: 0.9705, opr: 'and' }], //未快取
            [{ key: 'k', sym: '<', th: 0.0015, opr: 'and' }],
            [{ key: 'k', sym: '>', th: 0.95, opr: 'and' }, { key: 'k', sym: '<', th: 0.953, opr: 'and' }],
        ]
        for (let [ic, conds] of checks.entries()) {
            let input = { conds, tp: 0.02, sl: 0.02, settings: st }
            let a = sess.evaluate(input, { withOrders: true })
            let b = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: ser } }).evaluate(input, { withOrders: true })
            //訂單可達數萬筆, 不以deepStrictEqual比對(失敗時組差異字串會耗盡記憶體而使測試行程中止)
            assert.ok(isDeepStrictEqual(a, b), `達上限後 check[${ic}] 與全新session不同(numTrade ${a.summary.numTrade} 對 ${b.summary.numTrade})`)
            assert.ok(a.summary.numTrade > 0, `check[${ic}] 鑑別前提: 須有進場`)
        }
    })

    it('S1+S2+S3 同一session先後評估多組條件(全為and、含or、th為數字字串或null), 每次同全新session與官方全鏈, 且同給數字者(120個session × 10次)', async function() {
        this.timeout(170000)
        let nBarsList = [1, 2, 31, 32, 33, 63, 64, 65, 96, 97, 130, 161]
        let numOf = (th) => (th === undefined || th === null ? 0 : Number(th))
        let stat = { mask: 0, orPath: 0, nonNum: 0, hit: 0, otherDir: 0, eq: 0, bit31: 0, bit0: 0, last: 0, zero: 0, word2: 0 }
        for (let s = 0; s < 120; s++) {
            let rng = mulberry32(777 + s * 104729)
            let nBars = nBarsList[s % nBarsList.length]
            let cs = genOhlcSer(rng, nBars)
            let mode = s % 2 === 0 ? 'long' : 'short'
            let sess = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode, serieses: cs.serieses })
            let indOfTime = indOfTimeOf(cs.arrOhlc)
            let used = new Set()
            let usedKT = new Set()
            let prev = []
            for (let e = 0; e < 10; e++) {
                //條件組: 新組(全and / 含or / th為數字字串或null)或重用先前之組(同值之新物件)或改其一之門檻
                let r = rng()
                let conds
                if (prev.length > 0 && r < 0.25) {
                    conds = prev[Math.floor(rng() * prev.length)].map((c) => ({ ...c }))
                }
                else if (prev.length > 0 && r < 0.4) {
                    conds = prev[Math.floor(rng() * prev.length)].map((c) => ({ ...c }))
                    let c0 = conds[Math.floor(rng() * conds.length)]
                    c0.sym = c0.sym === '>' ? '<' : '>' //同key同th換方向
                }
                else {
                    let kind = r < 0.75 ? 'and' : 'or'
                    let nc = 1 + Math.floor(rng() * 4)
                    conds = []
                    for (let j = 0; j < nc; j++) {
                        conds.push(genCond(rng, cs.keys, kind))
                    }
                    if (r >= 0.92) {
                        //th非數值而有效(數字字串以轉換值計, null為未給)
                        let alt = ['0.5', null, ' 0.25 ', '1', '-0', '-0.5']
                        conds[0].th = alt[Math.floor(rng() * alt.length)]
                    }
                }
                prev.push(conds)
                let tp = [0.01, 0.02, 0.05][Math.floor(rng() * 3)]
                let sl = [0.01, 0.03][Math.floor(rng() * 2)]
                let settings = { uIni: 1000, uTrade: [1, 7.5, 100][e % 3], rFee: 0.0005 }

                //路徑與鑑別前提之統計(依輸入推得)
                let oprOf = (c) => (c.opr === 'or' ? 'or' : 'and')
                let isMask = conds.every((c) => oprOf(c) === 'and')
                let isNonNum = conds.some((c) => c.th !== undefined && typeof c.th !== 'number')
                if (isNonNum) {
                    stat.nonNum++
                }
                if (isMask) {
                    stat.mask++
                    for (let c of conds) {
                        let gt = (c.sym === undefined ? '>' : c.sym) === '>'
                        let th = numOf(c.th)
                        let k = `${c.key}|${gt}|${th}`
                        if (used.has(k)) {
                            stat.hit++
                        }
                        if (usedKT.has(`${c.key}|${th}`) && !used.has(k)) {
                            stat.otherDir++
                        }
                        used.add(k)
                        usedKT.add(`${c.key}|${th}`)
                        if (cs.serieses[c.key].some((v) => Object.is(v.param, th) || v.param === th)) {
                            stat.eq++
                        }
                    }
                }
                else {
                    stat.orPath++
                }

                let tag = `session[${s}] n=${nBars} eval[${e}]`
                let input = { conds, tp, sl, settings }
                let rf = sess.evaluate(input, { withOrders: true })
                let smf = sess.evaluate(input)
                let rFresh = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode, serieses: cs.serieses }).evaluate(input, { withOrders: true })
                assert.deepStrictEqual(rf, rFresh, `${tag} 同一session與全新session不同`)
                assert.deepStrictEqual(smf, rFresh.summary, `${tag} 摘要(非withOrders)與全新session不同`)
                if (isNonNum) {
                    assert.deepStrictEqual(sess.evaluate({ ...input, conds: conds.map((c) => ({ ...c, th: numOf(c.th) })) }, { withOrders: true }), rf, `${tag} th為數字字串或null者與給數字者不同`)
                }
                let ro = await runOfficial(cs, conds, tp, sl, mode, settings)
                assertSameAsOfficial(rf, ro, tag)

                //進場棒之位置統計
                let inds = rf.orders.map((o) => indOfTime.get(o.timeStart))
                if (inds.length === 0) {
                    stat.zero++
                }
                if (inds.some((i) => i % 32 === 31)) {
                    stat.bit31++
                }
                if (inds.includes(0)) {
                    stat.bit0++
                }
                if (inds.includes(nBars - 1)) {
                    stat.last++
                }
                if (inds.some((i) => i >= 64)) {
                    stat.word2++
                }
            }
        }
        //鑑別前提: 各路徑與邊界皆有足量之例
        let need = { mask: 600, orPath: 150, nonNum: 90, hit: 550, otherDir: 130, eq: 1000, bit31: 150, bit0: 120, last: 110, zero: 250, word2: 200 }
        for (let k of Object.keys(need)) {
            assert.ok(stat[k] >= need[k], `鑑別前提 ${k}=${stat[k]} 應至少${need[k]}(${JSON.stringify(stat)})`)
        }
    })

    it('S2 等於門檻不觸發(嚴格比較), 兩方向與多條件; 首棒、第31、32棒與末棒之觸發', function() {
        let n = 70
        let times = buildTimes(n)
        let arrOhlc = times.map((time, i) => ({ time, Open: 100 + i, High: 102 + i, Low: 99 + i, Close: 101 + i }))
        //a: 只於第0、31、32、69棒為1, 其餘為0.5(等於門檻0.5); b: 全為0.5
        let hot = new Set([0, 31, 32, 69])
        let serieses = {
            a: times.map((time, i) => ({ time, param: hot.has(i) ? 1 : 0.5 })),
            b: times.map((time) => ({ time, param: 0.5 })),
        }
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
        let st = { uIni: 1000, uTrade: 100, rFee: 0.0005 }
        let idx = (conds) => sess.evaluate({ conds, tp: 0.05, sl: 0.05, settings: st }, { withOrders: true }).orders.map((o) => times.indexOf(o.timeStart))
        assert.deepStrictEqual(idx([{ key: 'a', sym: '>', th: 0.5, opr: 'and' }]), [0, 31, 32, 69]) //0.5不大於0.5
        assert.deepStrictEqual(idx([{ key: 'b', sym: '>', th: 0.5, opr: 'and' }]), [])
        assert.deepStrictEqual(idx([{ key: 'b', sym: '<', th: 0.5, opr: 'and' }]), []) //0.5不小於0.5
        assert.deepStrictEqual(idx([{ key: 'a', sym: '<', th: 1, opr: 'and' }]).length, n - 4)
        assert.throws(() => idx([{ key: 'a', sym: '>=', th: 0.5, opr: 'and' }]), { message: `invalid conds[0].sym: must be one of '>', '<'` }) //'>='拒收, 不當作'>'或'<'(R-COND-01)
        assert.deepStrictEqual(idx([{ key: 'a', th: 0.5, opr: 'and' }]), [0, 31, 32, 69]) //未給sym為'>'
        assert.deepStrictEqual(idx([{ key: 'a', sym: '>', th: 0.5, opr: 'and' }, { key: 'b', sym: '<', th: 0.50000001, opr: 'and' }]), [0, 31, 32, 69])
        assert.deepStrictEqual(idx([{ key: 'a', sym: '>', th: 0.5, opr: 'and' }, { key: 'b', sym: '>', th: 0.5, opr: 'and' }]), [])
        //同一session重用後再查一次(快取命中), 結果不變
        assert.deepStrictEqual(idx([{ key: 'a', sym: '>', th: 0.5, opr: 'and' }]), [0, 31, 32, 69])
    })

    it('S4 settings.unit 於同一session內有無、不同值、數字字串、null交錯, 每次同官方; 同數值而非一般物件仍throw; 無效者每次皆throw', async function() {
        this.timeout(60000)
        let rng = mulberry32(4242)
        let cs = genOhlcSer(rng, 97)
        let conds = [{ key: 'k0', sym: '>', th: 0.25, opr: 'and' }]
        let mode = 'long'
        let sess = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode, serieses: cs.serieses })
        let rule1 = { stepSize: 0.001, minQty: 0.001, minNotional: 20, asOf: 'x' }
        let rule2 = { stepSize: 0.01, minQty: 0.02, minNotional: 5 }
        class Rule {
            constructor() {
                this.stepSize = 0.001
                this.minQty = 0.001
                this.minNotional = 20
            }
        }
        let units = [
            { rule: { ...rule1 }, buffer: 0.1, units: 1 },
            undefined,
            { rule: { ...rule1 }, buffer: 0.1, units: 3 }, //只差units
            { rule: { ...rule1 }, buffer: 0.2, units: 1 }, //只差buffer
            { rule: { ...rule2 }, buffer: 0.1, units: 1 },
            null,
            { rule: { ...rule1 } }, //buffer與units未給(預設0.1、1, 與第0組同key)
            { rule: { ...rule1 }, buffer: null, units: null },
            { rule: { stepSize: '0.001', minQty: '0.001', minNotional: '20' }, buffer: '0.1', units: '1' }, //數字字串(原式)
            { rule: { ...rule1 }, buffer: 0.1, units: 1 }, //同第0組之新物件(數值鍵命中)
            { rule: { ...rule1 }, buffer: -0, units: 1 },
            { rule: { ...rule1 }, buffer: 0, units: 1 },
            { rule: Object.assign(Object.create(null), rule2), buffer: 0.1, units: 1 }, //原型為null之一般物件
            { rule: { ...rule1 }, units: 1 }, //buffer未給(預設0.1), 與buffer為0者不得共用
            { rule: { ...rule1 }, buffer: null, units: 1 }, //buffer為null(預設0.1), 同上
        ]
        let nCheck = 0
        for (let k = 0; k < 3; k++) {
            for (let [iu, unit] of units.entries()) {
                let settings = { uIni: 10000, uTrade: 100, rFee: 0.0005 }
                if (unit !== undefined) {
                    settings.unit = unit
                }
                let input = { conds, tp: 0.02, sl: 0.03, settings }
                let rf = sess.evaluate(input, { withOrders: true })
                let rFresh = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode, serieses: cs.serieses }).evaluate(input, { withOrders: true })
                assert.deepStrictEqual(rf, rFresh, `round[${k}] unit[${iu}] 同一session與全新session不同`)
                let ro = await runOfficial(cs, conds, 0.02, 0.03, mode, settings)
                assertSameAsOfficial(rf, ro, `round[${k}] unit[${iu}]`)
                nCheck++
            }
        }
        assert.strictEqual(nCheck, units.length * 3)
        //鑑別前提: 各組名義確有不同(units 3、buffer 0.2、rule2 與第0組之名義相異)
        let uTr = (unit) => sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit } }, { withOrders: true }).orders[0].uTrade
        let u0 = uTr(units[0])
        assert.ok(u0 !== uTr(units[2]) && u0 !== uTr(units[3]) && u0 !== uTr(units[4]), '鑑別前提: units、buffer、rule之不同須使名義不同')
        assert.ok(uTr(units[11]) !== u0, '鑑別前提: buffer為0與預設0.1之名義不同')
        assert.ok(sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit: units[0] } }).numTrade >= 10, '鑑別前提: 進場數')

        //同一組數值而unit或rule非一般物件: 已快取第0組數值後仍須throw(與未快取之全新session同訊息)
        let bad = [
            [{ rule: new Rule(), buffer: 0.1, units: 1 }, 'invalid settings.unit.rule: must be an object'],
            [Object.assign(Object.create({ x: 1 }), { rule: { ...rule1 }, buffer: 0.1, units: 1 }), 'invalid settings.unit: must be an object'],
            [{ rule: { ...rule1, stepSize: 0 }, buffer: 0.1, units: 1 }, 'invalid settings.unit.rule.stepSize: must be a positive number'],
            [{ rule: { ...rule1 }, buffer: -0.1, units: 1 }, 'invalid settings.unit.buffer: must be a non-negative number'],
            [{ rule: { ...rule1 }, buffer: 0.1, units: 1.5 }, 'invalid settings.unit.units: must be a positive integer'],
            [{ rule: { ...rule1 }, buffer: 0.1, units: NaN }, 'invalid settings.unit.units: must be a positive integer'],
            [{ rule: { ...rule1, minQty: Infinity }, buffer: 0.1, units: 1 }, 'invalid settings.unit.rule.minQty: must be a positive number'],
            [{ rule: { stepSize: 1e-300, minQty: 1e300, minNotional: 20 }, buffer: 0.1, units: 1 }, 'invalid settings.unit: step count k must not exceed Number.MAX_SAFE_INTEGER'],
            [[], 'invalid settings.unit: must be an object'],
            [0, 'invalid settings.unit: must be an object'],
        ]
        for (let k = 0; k < 2; k++) {
            for (let [ib, [unit, msg]] of bad.entries()) {
                let input = { conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, uTrade: 100, rFee: 0.0005, unit } }
                assert.strictEqual(errMsgOf(() => sess.evaluate(input)), msg, `round[${k}] bad[${ib}] 同一session`)
                assert.strictEqual(errMsgOf(() => buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode, serieses: cs.serieses }).evaluate(input)), msg, `round[${k}] bad[${ib}] 全新session`)
                //其後同session以有效之第0組仍正常
                assert.deepStrictEqual(sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit: units[0] } }).numTrade >= 10, true)
            }
        }

        //同一unit物件於兩次評估之間改值: 依當次之值
        let um = { rule: { ...rule1 }, buffer: 0.1, units: 1 }
        let a1 = sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit: um } }, { withOrders: true })
        um.units = 2
        let a2 = sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit: um } }, { withOrders: true })
        assert.ok(Object.is(a2.orders[0].uTrade, a1.orders[0].uTrade * 2), `改units後名義應加倍: ${a1.orders[0].uTrade} → ${a2.orders[0].uTrade}`)
        um.rule.stepSize = 0
        assert.strictEqual(errMsgOf(() => sess.evaluate({ conds, tp: 0.02, sl: 0.03, settings: { uIni: 10000, rFee: 0.0005, unit: um } })), 'invalid settings.unit.rule.stepSize: must be a positive number')
    })

    it('S6 讀取與轉型之次數: th為有valueOf之物件於入口即拒收而不轉型; settings.unit之各欄每次評估只讀一次且用其值', function() {
        let n = 70
        let times = buildTimes(n)
        let arrOhlc = times.map((time, i) => ({ time, Open: 100 + i, High: 102 + i, Low: 99 + i, Close: 101 + i }))
        //a: 第3k棒缺值, 其餘之值輪替0.2、0.6
        let serA = []
        for (let i = 0; i < n; i++) {
            if (i % 3 !== 0) {
                serA.push({ time: times[i], param: i % 2 === 0 ? 0.2 : 0.6 })
            }
        }
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { a: serA } })
        let st = { uIni: 10000, uTrade: 100, rFee: 0.0005 }

        //th為有valueOf之物件: 不是有效數字(R-COND-01), 於入口拒收, 不呼叫其valueOf
        let nCall = 0
        let thObj = {
            valueOf: () => {
                nCall++
                return 0.4
            },
        }
        let condsObj = [{ key: 'a', sym: '>', th: thObj, opr: 'and' }]
        for (let k = 0; k < 2; k++) {
            assert.throws(() => sess.evaluate({ conds: condsObj, tp: 0.05, sl: 0.05, settings: st }), { message: 'invalid conds[0].th: must be a finite number' })
        }
        assert.strictEqual(nCall, 0, '拒收者不轉型')
        let rNum = sess.evaluate({ conds: [{ key: 'a', sym: '>', th: 0.4, opr: 'and' }], tp: 0.05, sl: 0.05, settings: st }, { withOrders: true })
        assert.ok(rNum.summary.numTrade > 0, '鑑別前提: 同值之數字須有進場')

        //settings.unit之各欄為存取子: 每次評估各欄只讀一次(首見與命中皆然), 且以所讀之值計算(units首讀為1、其後讀為3)
        let defGet = (obj, name, fn) => {
            Object.defineProperty(obj, name, {
                enumerable: true,
                get: fn,
            })
        }
        let mkUnit = (reads, withBuffer) => {
            let rule = {}
            for (let [k, v] of [['stepSize', 0.001], ['minQty', 0.001], ['minNotional', 20]]) {
                defGet(rule, k, () => {
                    reads[k]++
                    return v
                })
            }
            let u = {}
            defGet(u, 'rule', () => {
                reads.rule++
                return rule
            })
            if (withBuffer) {
                defGet(u, 'buffer', () => {
                    reads.buffer++
                    return 0.1
                })
            }
            defGet(u, 'units', () => {
                reads.units++
                return reads.units === 1 ? 1 : 3
            })
            return u
        }
        let condsU = [{ key: 'a', sym: '>', th: 0.4, opr: 'and' }]
        let plain = sess.evaluate({ conds: condsU, tp: 0.05, sl: 0.05, settings: { uIni: 10000, rFee: 0.0005, unit: { rule: { stepSize: 0.001, minQty: 0.001, minNotional: 20 }, buffer: 0.1, units: 1 } } }, { withOrders: true })
        for (let withBuffer of [true, false]) {
            let sessU = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { a: serA } })
            for (let k = 0; k < 3; k++) {
                let reads = { rule: 0, stepSize: 0, minQty: 0, minNotional: 0, buffer: 0, units: 0 }
                let r = sessU.evaluate({ conds: condsU, tp: 0.05, sl: 0.05, settings: { uIni: 10000, rFee: 0.0005, unit: mkUnit(reads, withBuffer) } }, { withOrders: true })
                let exp = { rule: 1, stepSize: 1, minQty: 1, minNotional: 1, buffer: withBuffer ? 1 : 0, units: 1 }
                assert.deepStrictEqual(reads, exp, `withBuffer=${withBuffer} 第${k + 1}次評估之讀取次數`)
                assert.deepStrictEqual(r, plain, `withBuffer=${withBuffer} 第${k + 1}次評估須以首讀之值(units為1)計算`)
            }
        }
    })

    it('S7 settings.unit之讀取與判型同原式: 次序與次數同buildBaseUnitNotional; rule之欄為數值而無效時其後之欄不讀; 非一般物件亦同', function() {
        let n = 8
        let times = buildTimes(n)
        let arrOhlc = times.map((time, i) => ({ time, Open: 100 + i, High: 102 + i, Low: 99 + i, Close: 101 + i }))
        let serieses = { a: times.map((time) => ({ time, param: 1 })) }
        let ev = (sess, unit) => sess.evaluate({ conds: [{ key: 'a', sym: '>', th: 0.5 }], tp: 0.05, sl: 0.05, settings: { uIni: 10000, rFee: 0.0005, unit } })

        //proxied, 記錄屬性讀取與取原型之次序; protoSeq給定時, 第k次取原型回傳protoSeq[k](有狀態之陷阱)
        let proxied = (obj, tag, log, protoSeq) => {
            let nProto = 0
            return new Proxy(obj, {
                get(t, p, r) {
                    log.push(`${tag}.get ${String(p)}`)
                    return Reflect.get(t, p, r)
                },
                getPrototypeOf(t) {
                    log.push(`${tag}.proto`)
                    return protoSeq ? protoSeq[nProto++ % protoSeq.length] : Reflect.getPrototypeOf(t)
                },
            })
        }
        class Rule {}
        let mkUnit = (log, p) => {
            let rule = { stepSize: 0.001, minQty: 0.001, minNotional: 20, ...p.rule }
            let ruleOut = p.ruleRaw !== undefined ? p.ruleRaw : proxied(rule, 'rule', log)
            let unit = { rule: ruleOut, buffer: 0.1, units: 1, ...p.unit }
            return proxied(unit, 'unit', log, p.protoSeq)
        }
        let patches = {
            '有效': {},
            'buffer與units為null': { unit: { buffer: null, units: null } },
            'stepSize為負': { rule: { stepSize: -1 } },
            'minQty為0': { rule: { minQty: 0 } },
            'minNotional為NaN': { rule: { minNotional: NaN } },
            'buffer為負': { unit: { buffer: -0.1 } },
            'units非整數': { unit: { units: 1.5 } },
            'rule為null': { ruleRaw: null },
            'rule為類別實例': { ruleRaw: new Rule() },
            'unit為類別實例': { protoSeq: [Rule.prototype] },
            'unit第二次取原型非一般': { protoSeq: [Object.prototype, Rule.prototype] },
        }
        for (let [tag, p] of Object.entries(patches)) {
            //原式: buildBaseUnitNotional直接讀呼叫端之unit
            let logO = []
            let msgO = errMsgOf(() => buildBaseUnitNotional(mkUnit(logO, p), 'settings.unit'))
            let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
            for (let k = 0; k < 2; k++) {
                let logF = []
                let unit = mkUnit(logF, p)
                let msgF = errMsgOf(() => ev(sess, unit))
                assert.strictEqual(msgF, msgO, `${tag} 第${k + 1}次之訊息`)
                assert.deepStrictEqual(logF, logO, `${tag} 第${k + 1}次之讀取與判型次序`)
            }
            //鑑別前提: 有效者不throw, 其餘throw
            assert.strictEqual(msgO === null, tag === '有效' || tag === 'buffer與units為null', `${tag} 鑑別前提: ${msgO}`)
        }

        //無效欄之後為會throw之存取子: 原式停於無效欄, 其後不讀
        let boom = (obj, name) => Object.defineProperty(obj, name, {
            enumerable: true,
            get: () => {
                throw new Error(`boom ${name}`)
            },
        })
        let cases = [
            [() => ({ rule: boom({ stepSize: -1, minNotional: 20 }, 'minQty') }), 'invalid settings.unit.rule.stepSize: must be a positive number'],
            [() => ({ rule: boom({ stepSize: 0.001, minQty: NaN }, 'minNotional') }), 'invalid settings.unit.rule.minQty: must be a positive number'],
            [() => boom({ rule: { stepSize: 0.001, minQty: 0.001, minNotional: 0 } }, 'buffer'), 'invalid settings.unit.rule.minNotional: must be a positive number'],
        ]
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
        for (let [i, [mk, msg]] of cases.entries()) {
            for (let k = 0; k < 2; k++) {
                assert.strictEqual(errMsgOf(() => ev(sess, mk())), msg, `boom case[${i}] 第${k + 1}次`)
            }
        }
    })

    it('S8 conds有空位者一律於任何進場之前throw(不論其前之條件是否成立), 訊息同該元素沒有key; 陣列之map被改寫者結果不變', function() {
        let n = 8
        let times = buildTimes(n)
        let arrOhlc = times.map((time, i) => ({ time, Open: 100 + i, High: 120 + i, Low: 80 + i, Close: 101 + i }))
        let serieses = { a: times.map((time) => ({ time, param: 1 })), none: [] }
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses })
        let ev = (conds) => sess.evaluate({ conds, tp: 0.05, sl: 0.05, settings: { uIni: 10000 } }, { withOrders: true })

        //[全缺值之條件, 空位]、[有值之條件, 空位]、[空位, 空位]、[空位]: 皆throw, 索引為第一個空位
        for (let [key, len, ind] of [['none', 2, 1], ['a', 2, 1], ['a', 4, 1], [null, 2, 0], [null, 1, 0]]) {
            let c = new Array(len)
            if (key !== null) {
                c[0] = { key, sym: '>', th: 0.5 }
            }
            assert.throws(() => ev(c), { name: 'Error', message: `invalid conds[${ind}].key: must be a non-empty string` }, `${key} ${len}`)
        }

        //陣列之map被改寫者: 仍以各元素判斷
        for (let th of [0.5, 1.5]) {
            let c = [{ key: 'a', sym: '>', th }]
            let nTrade = ev(c).summary.numTrade
            assert.strictEqual(nTrade, th === 0.5 ? n : 0)
            c.map = () => []
            assert.strictEqual(ev(c).summary.numTrade, nTrade)
        }
    })

    it('S9 遮罩之建立與重用: 每組(序列, 方向, th)只建一次且跨次重用(0與-0同組, 數字字串以轉換值計); 含or者與被拒收者(含conds有空位)不建遮罩', function() {
        let n = 70 //遮罩為3個32位元字
        let nw = 3
        let times = buildTimes(n)
        let arrOhlc = times.map((time, i) => ({ time, Open: 100 + i, High: 120 + i, Low: 80 + i, Close: 101 + i }))
        let serieses = {
            a: times.map((time, i) => ({ time, param: i % 2 })),
            b: times.map((time, i) => ({ time, param: i % 3 })),
            none: [],
        }
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses, tpsls: [{ tp: 0.05, sl: 0.05 }] })
        let ev = (conds) => sess.evaluate({ conds, tp: 0.05, sl: 0.05, settings: { uIni: 10000 } })
        let a = (th, sym = '>') => ({ key: 'a', sym, th })
        let holed = new Array(2)
        holed[0] = { key: 'none', sym: '>', th: 0.5 }
        let msgSym = `invalid conds[0].sym: must be one of '>', '<'`
        let msgTh = 'invalid conds[0].th: must be a finite number'
        let msgKey = 'invalid conds[0].key: must be a key of opt.serieses'
        //steps, [說明, 條件組, 遮罩配置次數, 拒收之訊息(不拒收者不給)]
        let steps = [
            ['首見', [a(0.5)], 1],
            ['重用(同值之新物件)', [a(0.5)], 0],
            ['換方向', [a(0.5, '<')], 1],
            ['換方向後重用', [a(0.5, '<')], 0],
            ['sym為<=', [a(0.5, '<=')], 0, msgSym],
            ['th為0', [a(0)], 1],
            ['th為-0(同組)', [a(-0)], 0],
            ['th為NaN', [a(NaN)], 0, msgTh],
            ['換序列', [{ key: 'b', sym: '>', th: 0.5 }], 1],
            ['多條件(皆已建)', [a(0.5), { key: 'b', sym: '>', th: 0.5, opr: 'and' }], 0],
            ['多條件(其一首見)', [a(0.5), { key: 'b', sym: '>', th: 1.5 }], 1],
            ['含or', [a(0.25), { key: 'b', sym: '>', th: 0.25, opr: 'or' }], 0],
            ['th為數字字串(同值之數字已建)', [a(' 0.5 ')], 0],
            ['th為數字字串(首見)', [a('0.75')], 1],
            ['th為數字(同值之數字字串已建)', [a(0.75)], 0],
            ['th為null(同未給, 即0)', [a(null)], 0],
            ['th為布林', [a(true)], 0, msgTh],
            ['th為valueOf物件', [a({ valueOf: () => 0.85 })], 0, msgTh],
            ['th為包裝物件', [a(Object(0.85))], 0, msgTh],
            ['原型鏈上之名toString', [{ key: 'toString', sym: '>', th: 0.75 }], 0, msgKey],
            ['原型鏈上之名constructor', [{ key: 'constructor', sym: '<', th: 0.75 }], 0, msgKey],
            ['conds有空位', holed, 0, 'invalid conds[1].key: must be a non-empty string'],
        ]
        for (let [tag, conds, exp, msg] of steps) {
            let msgR = null
            let nAlloc = countMaskAlloc(nw, () => {
                msgR = errMsgOf(() => ev(conds))
            })
            assert.strictEqual(msgR, msg === undefined ? null : msg, `${tag} 之訊息`)
            assert.strictEqual(nAlloc, exp, `${tag} 之遮罩配置次數`)
        }
    })

    it('S10 上限計入固定開銷: 40根時遮罩數為floor(32 MiB/(8+300)), 快取之記憶體增量與上限同量級', function() {
        this.timeout(120000)
        let nCap = Math.floor(MASK_CAP_BYTES / (8 + MASK_OVERHEAD_BYTES))
        let nEval = 250000 //相異門檻數遠多於nCap(只計資料位元組者會全數快取)
        let p = spawnSync(process.execPath, ['--expose-gc', fpHeapRunner, String(nEval)], { encoding: 'utf8', windowsHide: true, timeout: 100000 })
        assert.strictEqual(p.status, 0, String(p.stderr))
        let r = JSON.parse(p.stdout)
        assert.strictEqual(r.nMask, nCap, `遮罩配置${r.nMask}個, 應為${nCap}個`)
        //量級: 強制回收後之增量(heapUsed + arrayBuffers)須在上限之0.5~1.5倍(Node 24實測約28 MiB; 只計資料位元組時約64 MiB)
        let mib = (r.growBytes / 1048576).toFixed(1)
        assert.ok(r.growBytes >= MASK_CAP_BYTES * 0.5 && r.growBytes <= MASK_CAP_BYTES * 1.5, `記憶體增量${mib} MiB, 應在16～48 MiB`)
    })

    it('S11 累計恰等於上限之遮罩仍快取: 1696根(遮罩資料212位元組, 加固定開銷為512)時恰65536個', function() {
        this.timeout(120000)
        let n = 1696
        let nw = 53
        let nbMask = nw * 4 + MASK_OVERHEAD_BYTES
        assert.strictEqual(MASK_CAP_BYTES % nbMask, 0, '鑑別前提: 上限恰為整數個遮罩')
        let times = buildTimes(n)
        let arrOhlc = times.map((time) => ({ time, Open: 100, High: 101, Low: 99, Close: 100 }))
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: times.map((time) => ({ time, param: 0 })) }, tpsls: [{ tp: 0.05, sl: 0.05 }] })
        let nCap = MASK_CAP_BYTES / nbMask
        let nMask = countMaskAlloc(nw, () => {
            for (let j = 0; j < nCap + 8; j++) {
                sess.evaluate({ conds: [{ key: 'k', sym: '>', th: 2 + j * 1e-6 }], tp: 0.05, sl: 0.05 })
            }
        })
        assert.strictEqual(nMask, nCap)
    })

    it('S12 先觸結果之建立與重用: 每組(tp, sl)只建一次且跨次重用, 數字字串以轉換值計, opt.tpsls預建者同樣重用', function() {
        let rng = mulberry32(20261212)
        let cs = genOhlcSer(rng, 90)
        let sess = null
        let nPre = countFtAlloc(90, () => {
            sess = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode: 'long', serieses: cs.serieses, tpsls: [{ tp: 0.02, sl: 0.03 }, { tp: '0.04', sl: 0.03 }, { tp: 0.02, sl: '0.03' }] })
        })
        assert.strictEqual(nPre, 2)
        let ev = (tp, sl) => sess.evaluate({ conds: [{ key: 'k0', sym: '>', th: 0 }], tp, sl })
        for (let [tp, sl, exp] of [[0.02, 0.03, 0], [' 0.02 ', '3e-2', 0], [0.04, 0.03, 0], [0.03, 0.02, 1], [0.03, 0.02, 0], ['0.03', 0.02, 0], [0.02, 0.02, 1], [0.03, 0.03, 1], [0.02, 0.03, 0], [0.02, 0.02, 0]]) {
            assert.strictEqual(countFtAlloc(90, () => ev(tp, sl)), exp, `${tp} ${sl}`)
        }
    })

    it('S13 先觸結果快取上限: 20萬根時可留67表, 達上限後淘汰最久未用者, 再用到時重建而結果同全新session', function() {
        this.timeout(120000)
        let n = 200000
        let nCap = Math.floor(FT_CAP_BYTES / (n * 5 + FT_OVERHEAD_BYTES))
        assert.strictEqual(nCap, 67, '鑑別前提')
        let rng = mulberry32(20261213)
        let t0 = Date.UTC(2020, 0, 1)
        let c = 100
        let arrOhlc = Array.from({ length: n }, (_, i) => {
            c = 100 + (c - 100) * 0.99 + (rng() - 0.5) * 4
            return { time: new Date(t0 + i * 60000).toISOString().slice(0, 19), Open: c, High: c * 1.01, Low: c * 0.99, Close: c }
        })
        let serieses = { k: arrOhlc.filter((v, i) => i % 997 === 0).map(({ time }) => ({ time, param: 1 })) }
        let tpOf = (j) => 0.005 + j * 1e-5
        let mk = (js) => buildStrategyFastSession({ arrOhlc, mode: 'long', serieses, tpsls: js.map((j) => ({ tp: tpOf(j), sl: 0.01 })) })
        let sess = null
        let alloc = (fn) => countFtAlloc(n, fn)
        assert.strictEqual(alloc(() => {
            sess = mk(Array.from({ length: nCap }, (_, j) => j))
        }), nCap)
        let ev = (s, j) => s.evaluate({ conds: [{ key: 'k', sym: '>', th: 0.5 }], tp: tpOf(j), sl: 0.01, settings: { uIni: 1000, uTrade: 100 } }, { withOrders: true })

        //預建者恰至上限: 皆在快取內; 取用第0組使其成為最近所用
        assert.strictEqual(alloc(() => ev(sess, nCap - 1)), 0)
        assert.strictEqual(alloc(() => ev(sess, 0)), 0)
        //新組: 淘汰最久未用之第1組, 第0組仍在; 再用到第1組時重建, 並淘汰第2組
        assert.strictEqual(alloc(() => ev(sess, nCap)), 1)
        assert.strictEqual(alloc(() => ev(sess, 0)), 0)
        assert.strictEqual(alloc(() => ev(sess, 3)), 0)
        let r1 = null
        assert.strictEqual(alloc(() => {
            r1 = ev(sess, 1)
        }), 1)
        assert.strictEqual(alloc(() => ev(sess, nCap)), 0)
        assert.strictEqual(alloc(() => ev(sess, 2)), 1)

        //重建者之結果同全新session
        let fresh = mk([])
        let ref = ev(fresh, 1)
        assert.ok(ref.summary.numTradeFin > 100, '鑑別前提')
        assert.ok(isDeepStrictEqual(r1, ref))
        assert.ok(isDeepStrictEqual(ev(sess, 0), ev(fresh, 0)))

        //預建超過上限者只留後列者
        assert.strictEqual(alloc(() => {
            sess = mk(Array.from({ length: nCap + 2 }, (_, j) => j))
        }), nCap + 2)
        assert.deepStrictEqual([nCap + 1, 2, 1].map((j) => alloc(() => ev(sess, j))), [0, 0, 1])
    })

    it('S14 先觸結果快取上限計入固定開銷: 40根時可留之表數恰為floor(64 MiB/(200+600))', function() {
        this.timeout(120000)
        let n = 40
        let nCap = Math.floor(FT_CAP_BYTES / (n * 5 + FT_OVERHEAD_BYTES))
        let arrOhlc = buildTimes(n).map((time) => ({ time, Open: 100, High: 101, Low: 99, Close: 100 }))
        let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: [{ time: arrOhlc[0].time, param: 0 }] } })
        let ev = (j) => sess.evaluate({ conds: [{ key: 'k', sym: '>', th: 1 }], tp: 0.05 + j * 1e-7, sl: 0.05 })
        assert.strictEqual(countFtAlloc(n, () => {
            for (let j = 0; j < nCap + 10; j++) {
                ev(j)
            }
        }), nCap + 10)
        //已淘汰者為最早之10組: 第10組仍在, 第9組須重建
        assert.deepStrictEqual([10, 9].map((j) => countFtAlloc(n, () => ev(j))), [0, 1])
    })

    it('S15 先觸結果快取之實際占用: 40根時以10萬組相異止盈評估後, 記憶體增量與上限同量級', function() {
        this.timeout(120000)
        let p = spawnSync(process.execPath, ['--expose-gc', fpFtHeapRunner, '100000'], { encoding: 'utf8', windowsHide: true, timeout: 100000 })
        assert.strictEqual(p.status, 0, String(p.stderr))
        let { growBytes } = JSON.parse(p.stdout)
        //量級: 須在上限之0.5~1.3倍(Node 26實測約63 MiB; 另存時間與盈虧等欄者約兩倍以上)
        assert.ok(growBytes >= FT_CAP_BYTES * 0.5 && growBytes <= FT_CAP_BYTES * 1.3, `記憶體增量${(growBytes / 1048576).toFixed(1)} MiB, 應在32～83 MiB`)
    })

})
