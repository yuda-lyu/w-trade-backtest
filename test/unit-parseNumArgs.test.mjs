import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { parseNumReq } from '../src/parseSettings.mjs'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import calcSummary from '../src/calcSummary.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genKLinesTpSl from '../src/genKLinesTpSl.mjs'
import genReport from '../src/genReport.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import ott from '../src/ott.mjs'
import { t00, t08, t16, t20, buildArrOhlc, buildArrSig, buildOrders, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-NUM-06(跨套件規格〈輸入參數之檢測機制〉K4、K7、§11「影響下單數量或金額之opt」、V19、V20), src/parseSettings.mjs之parseNumReq、readNumOpt(內部用, 不入聚合入口)
//  R-NUM-06: 函數層之數字參數與settings同一判準(parseNum): 給了須為有效數字(數字或數字字串)且符合範圍(正數或非負數), 通過即轉為Number且其後只用轉換值(給數字字串之輸出與給數字逐位相同), 無效即throw/reject、不改用預設, 訊息固定且不含輸入值;
//    未給(undefined或null): 位置參數與無預設值者亦拒收, 有預設值之選項取預設; 惟genKLinesTpSl之opt.tp、opt.sl給null為不設該側(兩者皆null者拒收), 見unit-genKLinesTpSl


let fdTmp = buildFdTmp('parseNumArgs')

let POS = 'a positive number'
let NON = 'a non-negative number'

//BAD, 兩種範圍皆無效之值; BAD_ZERO, 只於正數無效者
let BAD = ['', ' ', 'abc', '0x10', '1,000', 'Infinity', '1e999', NaN, Infinity, -Infinity, -1, '-1', true, false, 10n, Object(5), {}, [], [5], () => 1, Symbol('x')]
let BAD_ZERO = [0, '0', -0]

//omitTime, 去除執行當下時間
let omitTime = (o) => {
    let r = { ...o }
    delete r.timeTest
    return r
}

//run, 執行並回傳{ok}或{err}
let run = async (fn) => {
    try {
        return { ok: await fn() }
    }
    catch (err) {
        return { err: err.message }
    }
}


describe('函數層數字參數之檢測與轉型', function() {

    let fdOhlc = path.resolve(fdTmp, 'data-ohlc')
    let fdParam = path.resolve(fdTmp, 'data-param')
    let fdTest = path.resolve(fdTmp, 'result')
    let fpJson = path.resolve(fdTmp, 'kltpsl.json')
    let fpOrders = path.resolve(fdTmp, 'orders.json')
    let ordersFromBars = null
    let sites = []

    before(async function() {
        fs.mkdirSync(fdOhlc, { recursive: true })
        fs.mkdirSync(fdParam, { recursive: true })
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5, 2.5] })
        ordersFromBars = loadKLinesTpSl(fpJson).ordersFromBars
        fs.writeFileSync(fpOrders, JSON.stringify(await settle()), 'utf8')

        let mkSess = (tpsls) => buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() }, tpsls })
        let conds = [{ key: 'sig', sym: '>', th: 0.5 }]
        let ofb = (tpsl, o) => ordersFromBars('long', tpsl, [t00, t08, t16], o)

        //sites, [名稱(訊息所用), 範圍, 有效之數字, 預設值(null為必要而無預設), 執行函數]
        sites = [
            ['uIni', POS, 1000, null, async (v) => omitTime(await calcSummary(ott, v, await settle(), t00, t20)), 'calcSummary'],
            ['uIni', POS, 1000, null, async (v) => calcOrdersSummary(v, calcOrdersRatio(ott, await settle()), t00, t20), 'calcOrdersSummary'],
            ['uIni', POS, 1000, null, async (v) => calcOrdersSummarySimple(v, await settle(), t00, t20), 'calcOrdersSummarySimple'],
            ['uIni', POS, 2500, null, async (v) => {
                await closeAndSummaryOrders(ott, fdOhlc, fdParam, v, t00, t20, 'btc', buildOrders(), fdTest, { writeReport: false })
                let summary = JSON.parse(fs.readFileSync(path.resolve(fdTest, 'summary.json'), 'utf8')).summary
                return [omitTime(summary), fs.readFileSync(path.resolve(fdTest, 'orders.json'), 'utf8')]
            }, 'closeAndSummaryOrders'],
            ['opt.uIni', POS, 2500, 1000, (v) => calcOrders(buildArrOhlc(), buildOrders(), { uIni: v }), 'calcOrders'],
            ['opt.uIni', POS, 2500, 1000, async (v) => {
                let r = await genReport(ott, fpOrders, { uIni: v })
                return { ...r, summary: omitTime(r.summary) }
            }, 'genReport'],
            ['opt.uIni', POS, 2500, 1000, (v) => ofb(5, { uIni: v }), 'ordersFromBars'],
            ['opt.uTrade', POS, 100, 1, (v) => ofb(5, { uTrade: v }), 'ordersFromBars'],
            ['opt.rFee', NON, 0.001, 0.0005, (v) => ofb(5, { rFee: v }), 'ordersFromBars'],
            ['tpsl', POS, 2.5, null, (v) => ofb(v), 'ordersFromBars'],
            ['opt.tp', POS, 0.05, null, (v) => genKLinesTpSl(buildArrOhlc(), { tp: v, sl: 0.03 }), 'genKLinesTpSl'],
            ['opt.sl', POS, 0.03, null, (v) => genKLinesTpSl(buildArrOhlc(), { tp: 0.05, sl: v }), 'genKLinesTpSl'],
            ['opt.tps[1]', POS, 2.5, null, (v) => buildKLinesTpSl(fdOhlc, fdParam, path.resolve(fdTmp, 'c2.json'), { keyOhlc: 'btc', ts: t00, te: t20, tps: [5, v] }), 'buildKLinesTpSl'],
            ['tp', POS, 0.05, null, (v) => mkSess([]).evaluate({ conds, tp: v, sl: 0.03 }, { withOrders: true }), 'evaluate'],
            ['sl', POS, 0.03, null, (v) => mkSess([]).evaluate({ conds, tp: 0.05, sl: v }, { withOrders: true }), 'evaluate'],
            ['opt.tpsls[0].tp', POS, 0.05, null, (v) => mkSess([{ tp: v, sl: 0.03 }]).evaluate({ conds, tp: 0.05, sl: 0.03 }), 'buildStrategyFastSession'],
            ['opt.tpsls[0].sl', POS, 0.03, null, (v) => mkSess([{ tp: 0.05, sl: v }]).evaluate({ conds, tp: 0.05, sl: 0.03 }), 'buildStrategyFastSession'],
        ]
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //settle, 已結算訂單(calcOrders會就地修改, 每次重建)
    let settle = () => calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })

    it('parseNumReq: 同parseNum, 惟未給(undefined、null)亦throw', function() {
        assert.equal(parseNumReq(' 5 ', 'p', 'x'), 5)
        assert.equal(parseNumReq('0', 'n', 'x'), 0)
        for (let v of [undefined, null, 0]) {
            assert.throws(() => parseNumReq(v, 'p', 'x'), { message: `invalid x: must be ${POS}` })
        }
        for (let v of [undefined, null, -1]) {
            assert.throws(() => parseNumReq(v, 'n', 'x'), { message: `invalid x: must be ${NON}` })
        }
    })

    it('數字字串之輸出與給數字者逐位相同(不以原字串累加)', async function() {
        for (let [name, , v, , fn, where] of sites) {
            let ref = await run(() => fn(v))
            assert.equal(ref.err, undefined, `${where} ${name}`)
            for (let s of [String(v), ` ${v} `, `+${v}`, v.toExponential()]) {
                assert.deepEqual(await run(() => fn(s)), ref, `${where} ${name}=${s}`)
            }
        }
    })

    it('給了而無效即拒收, 不改用預設, 訊息固定且不含輸入值', async function() {
        let n = 0
        for (let [name, desc, , , fn, where] of sites) {
            for (let v of (desc === POS ? [...BAD, ...BAD_ZERO] : BAD)) {
                assert.deepEqual(await run(() => fn(v)), { err: `invalid ${name}: must be ${desc}` }, `${where} ${name} ${typeof v}`)
                n++
            }
        }
        assert.equal(n, 17 * 21 + 16 * 3) //17站點 × 21個無效值, 其中16站點(正數)另有3個
    })

    it('未給(undefined、null): 無預設值者拒收, 有預設值者之輸出同給預設值; 惟genKLinesTpSl之opt.tp、opt.sl給null為不設該側', async function() {
        for (let [name, desc, v, def, fn, where] of sites) {
            for (let u of [undefined, null]) {
                let r = await run(() => fn(u))
                if (u === null && where === 'genKLinesTpSl') {
                    assert.deepEqual(r, await run(() => fn(Number.MAX_VALUE)), `${where} ${name}`) //永不觸發之值所得相同
                    assert.equal(r.err, undefined)
                }
                else if (def === null) {
                    assert.deepEqual(r, { err: `invalid ${name}: must be ${desc}` }, `${where} ${name}`)
                }
                else {
                    assert.deepEqual(r, await run(() => fn(def)), `${where} ${name}`)
                    assert.notDeepEqual(r, await run(() => fn(v)), `${where} ${name} 鑑別前提: 給定值與預設值之輸出須不同`)
                }
            }
        }
    })

    it('rFee收0(非負數)', function() {
        assert.equal(ordersFromBars('long', 5, [t00], { rFee: 0, uTrade: 100 })[0].uFee, 0)
        assert.equal(ordersFromBars('long', 5, [t00], { rFee: '0', uTrade: 100 })[0].uFee, 0)
    })

    it('ordersFromBars給opt.unit時不使用opt.uTrade故不檢', function() {
        let unit = { rule: { stepSize: 0.001, minQty: 0.001, minNotional: 20 } }
        let ref = ordersFromBars('long', 5, [t00], { unit })
        assert.ok(ref[0].uTrade > 20)
        assert.deepEqual(ordersFromBars('long', 5, [t00], { unit, uTrade: 'abc' }), ref)
    })

    it('calcOrders、calcSummary拒收時不改寫任何訂單; closeAndSummaryOrders拒收時不寫檔', async function() {
        let orders = buildOrders()
        await assert.rejects(calcOrders(buildArrOhlc(), orders, { uIni: 'abc' }), { message: `invalid opt.uIni: must be ${POS}` })
        assert.deepEqual(orders, buildOrders())
        let settled = await settle()
        let copy = structuredClone(settled)
        await assert.rejects(calcSummary(ott, 'abc', settled, t00, t20), { message: `invalid uIni: must be ${POS}` })
        assert.deepEqual(settled, copy)
        let fd = path.resolve(fdTmp, 'result-bad')
        await assert.rejects(closeAndSummaryOrders(ott, fdOhlc, fdParam, Infinity, t00, t20, 'btc', buildOrders(), fd), { message: `invalid uIni: must be ${POS}` })
        assert.equal(fs.existsSync(fd), false)
    })

    it('buildKLinesTpSl之tps為數字字串時, 組合之key與meta皆用轉換值; 不是陣列者拒收', async function() {
        let fp = path.resolve(fdTmp, 'c3.json')
        let opt = { keyOhlc: 'btc', ts: t00, te: t20, modes: ['long'] }
        let r = await buildKLinesTpSl(fdOhlc, fdParam, fp, { ...opt, tps: [' 5.0 '] })
        assert.deepEqual(r.meta.tps, [5])
        assert.deepEqual(Object.keys(r.bars[t00]), ['close', 'long_5'])
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fp, { ...opt, tps: 5 }), { message: 'invalid opt.tps: must be an array of positive numbers' })
    })

})
