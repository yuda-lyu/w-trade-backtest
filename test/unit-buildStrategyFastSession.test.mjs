import assert from 'assert'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import runStrategy from '../src/runStrategy.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import ott from '../src/ott.mjs'
import { mulberry32, genRandomCase, t00, t04, t08, t12, t16, t20, buildArrOhlc, buildArrSig } from './unit-setup.mjs'


//規格來源: src/buildStrategyFastSession.mjs
//  buildStrategyFastSession: 策略快速評估session, 觸發/結算/摘要語義與官方全鏈(runStrategy→calcOrders→calcOrdersSummary)等值
//  等值性以property test鎖定: 隨機K線/因子序列(含缺值)/conds(含'or'分組)/tp≠sl/long與short,
//  對應欄位須與官方summary嚴格相等(含dig捨入後之%字串), uEquityFinal等浮點欄位為bit-exact(===)


//st, 熱路徑常用設定
let st = { uIni: 1000, uTrade: 100, rFee: 0.0005 }

//runOfficial, 官方全鏈: runStrategy(內含calcOrders+calcOrdersRatio+calcOrdersSummary)
let runOfficial = async ({ arrOhlc, serieses, conds, tp, sl, mode }) => {
    let funGetSeries = async (key) => {
        if (key === 'ohlc') {
            return arrOhlc
        }
        if (serieses[key]) {
            return serieses[key]
        }
        throw new Error(`invalid key[${key}]`)
    }
    let strategy = {
        mode,
        keyOhlc: 'ohlc',
        conds,
        settings: { ...st, rTakeProfit: tp, rStopLoss: sl },
    }
    return runStrategy(ott, strategy, funGetSeries)
}

//keysSummary, 兩路須嚴格相等之摘要欄位(calcOrdersSummarySimple全欄位)
let keysSummary = [
    'numTrade',
    'numTradeFin',
    'rWin',
    'uTradeAllMax',
    'rTradeAllMax',
    'uEquityFinal',
    'btDays',
    'btYears',
    'rEquivalentCumuProfitOrLossFinalNormYear',
    'timeOhlcStart',
    'timeOhlcEnd',
]

//assertSummaryEqual, 逐欄嚴格相等(===, 浮點欄位即bit-exact)
let assertSummaryEqual = (smFast, smOfficial, tag) => {
    for (let k of keysSummary) {
        assert.strictEqual(smFast[k], smOfficial[k], `${tag} summary.${k}: fast=${smFast[k]} official=${smOfficial[k]}`)
    }
}

//keysOrder, withOrders慢速路徑須與官方訂單嚴格相等之欄位
let keysOrder = [
    'mode', 'timeStart', 'priceStart', 'uTrade', 'rTakeProfit', 'priceTakeProfit',
    'rStopLoss', 'priceStopLoss', 'timeEnd', 'priceEnd', 'modeResult', 'rFee', 'uFee',
    'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity',
]

//assertCase, 單一case之等值斷言(summary + withOrders訂單 + simple↔full固化)
let assertCase = async (cs, tag) => {

    //official
    let r = await runOfficial(cs)

    //fast session
    let session = buildStrategyFastSession({
        arrOhlc: cs.arrOhlc,
        mode: cs.mode,
        serieses: cs.serieses,
    })
    let smFast = session.evaluate({ conds: cs.conds, tp: cs.tp, sl: cs.sl, settings: st })
    assertSummaryEqual(smFast, r.summary, tag)

    //withOrders慢速路徑, 訂單逐欄對齊官方calcOrders結果
    let { orders, summary } = session.evaluate({ conds: cs.conds, tp: cs.tp, sl: cs.sl, settings: st }, { withOrders: true })
    assertSummaryEqual(summary, r.summary, `${tag}(withOrders)`)
    assert.strictEqual(orders.length, r.orders.length, `${tag} orders.length`)
    for (let i = 0; i < orders.length; i++) {
        for (let k of keysOrder) {
            assert.strictEqual(orders[i][k], r.orders[i][k], `${tag} orders[${i}].${k}: fast=${orders[i][k]} official=${r.orders[i][k]}`)
        }
    }

    //同場加映: calcOrdersSummarySimple對官方訂單之輸出須與完整版calcOrdersSummary對應欄位嚴格相等(固化bit-exact宣稱)
    let smSimple = calcOrdersSummarySimple(st.uIni, r.orders, r.summary.timeOhlcStart, r.summary.timeOhlcEnd)
    assertSummaryEqual(smSimple, r.summary, `${tag}(simple-vs-full)`)

    return { r, smFast }
}


describe('buildStrategyFastSession', function() {

    it('property test: 隨機K線/因子(含缺值)/conds(含or分組)/tp≠sl/long與short, 與官方全鏈嚴格相等(60組)', async function() {
        this.timeout(60000)
        for (let i = 0; i < 60; i++) {
            let rng = mulberry32(12345 + i * 7919)
            let cs = genRandomCase(rng)
            await assertCase(cs, `seed[${12345 + i * 7919}]`)
        }
    })

    it('邊角1: 同棒TP/SL同觸先判止損', async function() {
        //t04單棒High=120/Low=80, tp=0.05與sl=0.03同棒同觸 → 先判止損
        let arrOhlc = [
            { time: t00, Open: 100, High: 101, Low: 99, Close: 100 },
            { time: t04, Open: 100, High: 120, Low: 80, Close: 100 },
            { time: t08, Open: 100, High: 101, Low: 99, Close: 100 },
        ]
        let serieses = { sig: [{ time: t00, param: 1 }, { time: t04, param: 0 }, { time: t08, param: 0 }] }
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc, serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' }
        let { r } = await assertCase(cs, '邊角1')
        assert.strictEqual(r.orders[0].modeResult, 'loss') //先判止損故為虧
        assert.strictEqual(r.orders[0].priceEnd, 97) //出場為精確止損線
    })

    it('邊角2+4: 未結尾單計入numTrade不計入PnL, rWin分母為numTradeFin', async function() {
        //t00觸發可結(t04觸TP), t16觸發後無K棒觸線 → 未結
        let serieses = { sig: buildArrSig().map((v) => (v.time === t16 ? { ...v, param: 1 } : v)) }
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.05, sl: 0.5, mode: 'long' }
        let { smFast } = await assertCase(cs, '邊角2')
        assert.strictEqual(smFast.numTrade, 3) //t00, t08, t16
        assert.ok(smFast.numTradeFin < smFast.numTrade, `numTradeFin=${smFast.numTradeFin}應小於numTrade=${smFast.numTrade}`)
    })

    it('邊角3: tp×uTrade≤2×uFee之淨虧止盈單, modeResult為loss', async function() {
        //tp=0.0008 → tp*uTrade=0.08 < 2*uFee=0.1, 觸TP仍淨虧
        let serieses = { sig: buildArrSig() }
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.0008, sl: 0.03, mode: 'long' }
        let { r } = await assertCase(cs, '邊角3')
        let oTp = r.orders.find((o) => o.priceEnd === o.priceTakeProfit)
        assert.ok(oTp, '須有觸TP之單')
        assert.strictEqual(oTp.modeResult, 'loss') //以淨盈虧判定而非以觸TP判定
    })

    it('邊角5: 末棒進場必為未結', async function() {
        let serieses = { sig: buildArrSig().map((v) => (v.time === t20 ? { ...v, param: 1 } : { ...v, param: 0 })) }
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' }
        let { smFast } = await assertCase(cs, '邊角5')
        assert.strictEqual(smFast.numTrade, 1)
        assert.strictEqual(smFast.numTradeFin, 0)
        assert.strictEqual(smFast.uEquityFinal, st.uIni) //皆未平倉者權益未變, 為初始資金
    })

    it('邊角6: 因子全缺值之空進場集, numTrade=0', async function() {
        let serieses = { sig: [] } //全缺值
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' }
        let { smFast } = await assertCase(cs, '邊角6')
        assert.strictEqual(smFast.numTrade, 0)
    })

    it('邊角7a: or分組之缺值棒整棒跳過(不得因另一or條件為真而進場)', async function() {
        //sigA於t08缺值但sigB於t08為1: runStrategy因t08不在共同時間交集不進場, session須同步跳過
        let serieses = {
            sigA: [{ time: t00, param: 1 }, { time: t04, param: 0 }, { time: t12, param: 0 }, { time: t16, param: 0 }, { time: t20, param: 0 }], //t08缺值
            sigB: [{ time: t00, param: 0 }, { time: t04, param: 0 }, { time: t08, param: 1 }, { time: t12, param: 0 }, { time: t16, param: 0 }, { time: t20, param: 0 }],
        }
        let conds = [
            { key: 'sigA', sym: '>', th: 0.5, opr: 'or' },
            { key: 'sigB', sym: '>', th: 0.5, opr: 'or' },
        ]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.05, sl: 0.03, mode: 'long' }
        let { smFast } = await assertCase(cs, '邊角7a')
        assert.strictEqual(smFast.numTrade, 1) //僅t00(sigA=1), t08因sigA缺值整棒跳過
    })

    it('邊角7b: 同key多條件(band)與or分組混用', async function() {
        let serieses = { sig: buildArrSig().map((v, i) => ({ ...v, param: [0.5, 0.9, 0.6, 0.1, 0.4, 0.2][i] })) }
        let conds = [
            { key: 'sig', sym: '>', th: 0.3, opr: 'and' },
            { key: 'sig', sym: '<', th: 0.7, opr: 'and' },
            { key: 'sig', sym: '>', th: 0.45, opr: 'or' },
        ]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.02, sl: 0.03, mode: 'short' }
        await assertCase(cs, '邊角7b')
    })

    it('邊角8: uTradeAllMax峰值發生於中途進場點(僅於timeStart取樣)', async function() {
        //t00/t04/t08連續進場且持單重疊(tp/sl大到窗內不觸線之前先重疊) → 峰值300於t08
        let serieses = { sig: buildArrSig().map((v, i) => ({ ...v, param: i <= 2 ? 1 : 0 })) }
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let cs = { arrOhlc: buildArrOhlc(), serieses, conds, tp: 0.5, sl: 0.5, mode: 'long' }
        let { smFast } = await assertCase(cs, '邊角8')
        assert.strictEqual(smFast.numTrade, 3)
        assert.strictEqual(smFast.uTradeAllMax, 300) //三單同時在倉, 峰值於第三單timeStart
    })

    it('conds空陣列或cond.key不在serieses時throw(同runStrategy)', function() {
        let session = buildStrategyFastSession({
            arrOhlc: buildArrOhlc(),
            mode: 'long',
            serieses: { sig: buildArrSig() },
        })
        for (let conds of [[], undefined, {}, 'x']) {
            assert.throws(() => session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: st }), { message: 'invalid conds: must be a non-empty array' })
        }
        assert.throws(() => session.evaluate({ conds: [{ key: 'nope', sym: '>', th: 0.5 }], tp: 0.05, sl: 0.03, settings: st }), { message: 'invalid conds[0].key: must be a key of opt.serieses' })
    })

    it('opt以getOptReader讀取: 只認自有鍵, 每鍵只讀一次; arrOhlc、serieses無效時throw, 訊息為固定詞彙', function() {
        //規格: 規則帳本R-OPT-03
        let good = () => ({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() }, tpsls: [{ tp: 0.05, sl: 0.03 }] })
        let ev = (s) => s.evaluate({ conds: [{ key: 'sig', sym: '>', th: 0.5 }], tp: 0.05, sl: 0.03, settings: st })
        let ref = ev(buildStrategyFastSession(good()))
        assert.strictEqual(ref.numTrade, 2)
        for (let v of [undefined, null, [], {}, 'x', 5]) {
            assert.throws(() => buildStrategyFastSession({ ...good(), arrOhlc: v }), { message: 'invalid opt.arrOhlc: must be a non-empty array' })
        }
        //只有一個空元素者不是空陣列, 訊息指明該元素
        for (let v of [{}, null, '']) {
            assert.throws(() => buildStrategyFastSession({ ...good(), arrOhlc: [v] }), { message: 'invalid opt.arrOhlc[0].time: must be a time string' })
        }
        for (let v of [undefined, null, [], {}, 'x', 5]) {
            assert.throws(() => buildStrategyFastSession({ ...good(), serieses: v }), { message: 'invalid opt.serieses: must be a non-empty object' })
        }
        //tpsls不是非空陣列者用預設(不預建)
        for (let v of [undefined, null, [], {}, 'x', 5]) {
            assert.deepStrictEqual(ev(buildStrategyFastSession({ ...good(), tpsls: v })), ref)
        }
        //繼承鍵視為未給
        let inh = { ...good(), tpsls: [{ tp: -1, sl: 1 }] }
        try {
            for (let k of Object.keys(inh)) {
                // eslint-disable-next-line no-extend-native -- 僅本案暫時加入, 於finally刪除
                Object.defineProperty(Object.prototype, k, { value: inh[k], configurable: true, writable: true })
            }
            let { arrOhlc, serieses } = good()
            assert.throws(() => buildStrategyFastSession({ serieses, mode: 'long' }), { message: 'invalid opt.arrOhlc: must be a non-empty array' })
            assert.throws(() => buildStrategyFastSession({ arrOhlc, mode: 'long' }), { message: 'invalid opt.serieses: must be a non-empty object' })
            assert.throws(() => buildStrategyFastSession({ arrOhlc, serieses }), { message: `invalid opt.mode: must be one of 'long', 'short'` })
            assert.deepStrictEqual(ev(buildStrategyFastSession({ arrOhlc, serieses, mode: 'long' })), ref)
        }
        finally {
            for (let k of Object.keys(inh)) {
                delete Object.prototype[k]
            }
        }
        //每鍵只讀一次
        let vals = good()
        let nRead = {}
        let opt = {}
        for (let k of Object.keys(vals)) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                get: () => {
                    nRead[k] = (nRead[k] || 0) + 1
                    return vals[k]
                },
            })
        }
        assert.deepStrictEqual(ev(buildStrategyFastSession(opt)), ref)
        assert.deepStrictEqual(nRead, { arrOhlc: 1, mode: 1, serieses: 1, tpsls: 1 })
    })

    it('K線之時間重複或倒序時於建置即throw, 不待evaluate', function() {
        //規格: 規則帳本R-BAR-01(K線之時間須嚴格遞增)
        let arr = buildArrOhlc()
        let build = (arrOhlc) => buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { sig: buildArrSig() } })
        for (let bad of [[arr[1], arr[0], ...arr.slice(2)], [...arr, arr[5]], [...arr].reverse()]) {
            assert.throws(() => build(bad), { message: 'invalid opt.arrOhlc: must be in strictly increasing order of time' })
        }
        assert.strictEqual(typeof build(arr).evaluate, 'function')
    })

    it('觸發棒之Close為0或負數時throw, 訊息與runStrategy相同(含訂單之索引); 未觸發之棒不受影響, 缺值之棒仍只是不進場', async function() {
        //規格: 規則帳本R-MISS-02(進場價不是正數者無從計算盈虧, 與runStrategy同一判準)
        let sig = buildArrSig() //t00與t08觸發
        let mk = (kp) => buildArrOhlc().map((v) => (Object.hasOwn(kp, v.time) ? { ...v, Close: kp[v.time] } : v))
        let conds = [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }]
        let condsOr = [{ key: 'sig', sym: '>', th: 0.5, opr: 'or' }, { key: 'sig', sym: '>', th: 0.9, opr: 'or' }] //逐棒判斷之路徑
        let unit = { rule: { stepSize: 0.001, minQty: 0.001, minNotional: 5 } }
        let msgOf = async (fn) => {
            try {
                await fn()
            }
            catch (err) {
                return err.message
            }
            return ''
        }
        let n = 0
        for (let [kp, ind] of [[{ [t08]: 0 }, 1], [{ [t08]: -5 }, 1], [{ [t08]: -0 }, 1], [{ [t08]: '0' }, 1], [{ [t08]: '-5' }, 1], [{ [t00]: 0 }, 0], [{ [t00]: null, [t08]: 0 }, 0]]) { //末項: t00為缺值而不進場, 不占索引
            let arrOhlc = mk(kp)
            for (let mode of ['long', 'short']) {
                let session = buildStrategyFastSession({ arrOhlc, mode, serieses: { sig } })
                for (let cs of [conds, condsOr]) {
                    let input = { conds: cs, tp: 0.05, sl: 0.03, settings: st }
                    let msg = `invalid orders[${ind}].priceStart: must be a positive number`
                    let tag = JSON.stringify(kp)
                    assert.strictEqual(await msgOf(() => runOfficial({ arrOhlc, serieses: { sig }, conds: cs, tp: 0.05, sl: 0.03, mode })), msg, tag)
                    assert.throws(() => session.evaluate(input), { message: msg }, tag)
                    assert.throws(() => session.evaluate(input, { withOrders: true }), { message: msg }, tag)
                    n++
                }
                //給settings.unit者訊息與索引皆同: 先檢查進場價才計算名義
                let msg = `invalid orders[${ind}].priceStart: must be a positive number`
                assert.strictEqual(await msgOf(() => runStrategy(ott, { mode, keyOhlc: 'ohlc', conds, settings: { ...st, unit, rTakeProfit: 0.05, rStopLoss: 0.03 } }, async (key) => (key === 'ohlc' ? arrOhlc : sig))), msg)
                for (let withOrders of [false, true]) {
                    assert.throws(() => session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: { ...st, unit } }, { withOrders }), { message: msg })
                }
            }
        }
        assert.strictEqual(n, 7 * 2 * 2)
        //小於1之正數為有效之進場價, 給與未給settings.unit者皆照常進場
        for (let v of [0.5, 0.001]) {
            let arrOhlc = mk({ [t08]: v })
            let session = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { sig } })
            for (let s of [st, { ...st, unit }]) {
                let r = await runStrategy(ott, { mode: 'long', keyOhlc: 'ohlc', conds, settings: { ...s, rTakeProfit: 0.05, rStopLoss: 0.03 } }, async (key) => (key === 'ohlc' ? arrOhlc : sig))
                let f = session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: s }, { withOrders: true })
                assert.deepStrictEqual(r.orders.map((o) => o.priceStart), [100, v])
                assert.deepStrictEqual(f.orders.map((o) => [o.priceStart, o.uTrade]), r.orders.map((o) => [o.priceStart, o.uTrade]))
            }
        }
        //未觸發之棒(t12)為0或負數者不受影響
        for (let v of [0, -5]) {
            let { r } = await assertCase({ arrOhlc: mk({ [t12]: v }), serieses: { sig }, conds, tp: 0.05, sl: 0.03, mode: 'long' }, `t12=${v}`)
            assert.strictEqual(r.orders.length, 2)
        }
        //同一session於拒絕之後, 不觸發該棒之條件照常評估
        let session = buildStrategyFastSession({ arrOhlc: mk({ [t08]: 0 }), mode: 'long', serieses: { sig, sig2: [{ time: t00, param: 1 }] } })
        assert.throws(() => session.evaluate({ conds, tp: 0.05, sl: 0.03, settings: st }), { message: 'invalid orders[1].priceStart: must be a positive number' })
        assert.strictEqual(session.evaluate({ conds: [{ key: 'sig2', sym: '>', th: 0.5 }], tp: 0.05, sl: 0.03, settings: st }).numTrade, 1)
    })

    it('opt.tpsls預建與惰性建置結果一致', function() {
        let build = (tpsls) => buildStrategyFastSession({
            arrOhlc: buildArrOhlc(),
            mode: 'long',
            serieses: { sig: buildArrSig() },
            tpsls,
        })
        let input = { conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }], tp: 0.05, sl: 0.03, settings: st }
        let smPre = build([{ tp: 0.05, sl: 0.03 }]).evaluate(input)
        let smLazy = build([]).evaluate(input)
        assert.deepStrictEqual(smPre, smLazy)
    })

    it('舊簽章(第一參數為ott函數)與其他非一般物件之opt皆throw, 不錯位建置', function() {
        //規格: 1.1.70以前之簽章為(ott, opt), 其後移除ott參數而為(opt); opt非一般物件(含舊呼叫之ott函數)即throw, 訊息固定(V19)且不含輸入值(V20)
        let opt = { arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } }
        let msg = { message: 'invalid opt: must be an object' }
        assert.throws(() => buildStrategyFastSession(ott, opt), msg)
        for (let v of [() => opt, null, [], 'x', 1, true, new Date(0)]) {
            assert.throws(() => buildStrategyFastSession(v), msg, typeof v)
        }
        //正向對照: 同一opt以新簽章可建置; 原型為null之一般物件亦可(wsemi isPlainObj)
        let input = { conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }], tp: 0.05, sl: 0.03, settings: st }
        let sm = buildStrategyFastSession(opt).evaluate(input)
        assert.deepStrictEqual(buildStrategyFastSession(Object.assign(Object.create(null), opt)).evaluate(input), sm)
        //未給(undefined)視為{}(同opt之預設), 其後依欄位檢測
        assert.throws(() => buildStrategyFastSession(), /invalid opt\.mode/)
    })

})
