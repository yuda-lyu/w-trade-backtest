import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { parseMode, parseCond, parseKeyCond } from '../src/parseCond.mjs'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import buildStrategyFastSession from '../src/buildStrategyFastSession.mjs'
import genKLinesTpSl from '../src/genKLinesTpSl.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import runStrategy from '../src/runStrategy.mjs'
import runStrategies from '../src/runStrategies.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import ott from '../src/ott.mjs'
import { mulberry32, genRandomCase, t00, t04, t08, t20, buildArrOhlc, buildArrSig, buildStrategy, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-COND-01、R-COND-02(跨套件規格〈輸入參數之檢測機制〉§11、V19、V20), src/parseCond.mjs(內部用, 不入聚合入口)
//  R-COND-01: mode只收'long'、'short', 條件之sym只收'>'、'<'(未給undefined為'>'), 條件之th須為有效數字(未給undefined或null為0, 數字字串轉為Number), 條件之opr只收'and'、'or'(未給undefined或null為'and'); 其餘throw/reject, 訊息固定且不含輸入值;
//    各入口(runStrategy、runStrategies、runStrategiesAndBacktest、快速評估、genKLinesTpSl、buildKLinesTpSl、ordersFromBars)一致, 先於讀取數據、任何進場與寫檔; runStrategies不得因逐策略之略過而吞掉
//  R-COND-02: 條件之key以自有鍵查表, 原型鏈上之名稱('constructor'等)不視為已有


let fdTmp = buildFdTmp('parseCond')

let MSG_MODE = `must be one of 'long', 'short'`
let MSG_SYM = `must be one of '>', '<'`
let MSG_TH = `must be a finite number`
let MSG_OPR = `must be one of 'and', 'or'`

//BAD_MODE, 給了而無效之方向(大小寫不同、同義字、空字串、非字串)
let BAD_MODE = ['Long', 'SHORT', ' long', 'buy', '', 0, true, ['long'], Object('long'), {}]

//BAD_SYM, 給了而無效之比較式(null不視為未給: 以往為比小於, 改取預設'>'會使方向靜默反轉)
let BAD_SYM = ['>=', '<=', 'gt', '=', '', ' > ', null, 0, true, ['>'], Object('>')]

//BAD_TH, 給了而無效之門檻
let BAD_TH = ['abc', '', ' ', '0x10', '1,000', '1e999', NaN, Infinity, -Infinity, true, false, 5n, {}, [], [0.5], Object(0.5), { valueOf: () => 0.5 }, () => 0.5, Symbol('x')]

//BAD_OPR, 給了而無效之組合方式(大小寫不同、符號、空字串、非字串)
let BAD_OPR = ['OR', 'And', ' or', 'xor', '||', '', 0, 1, true, false, ['or'], Object('or'), {}]

//mkConds, 單一條件(只給o所列之欄)
let mkConds = (o) => [{ key: 'sig', sym: '>', th: 0.5, opr: 'and', ...o }]

//mkFgs, 計次之序列查詢函數
let mkFgs = (counter = { n: 0 }) => async (key) => {
    counter.n++
    if (key === 'btc') {
        return buildArrOhlc()
    }
    return buildArrSig()
}

//buildFdData, 建立數據資料夾
let buildFdData = (fd) => {
    let fdOhlc = path.resolve(fdTmp, fd, 'data-ohlc')
    let fdParam = path.resolve(fdTmp, fd, 'data-param')
    fs.mkdirSync(fdOhlc, { recursive: true })
    fs.mkdirSync(fdParam, { recursive: true })
    fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
    fs.writeFileSync(path.resolve(fdParam, 'sig.json'), JSON.stringify(buildArrSig()), 'utf8')
    return { fdOhlc, fdParam }
}


describe('交易方向與觸發條件之檢測', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('R-COND-01: parseMode、parseCond', function() {

        it('parseMode: long、short原樣回傳, 其餘(含未給)throw', function() {
            assert.equal(parseMode('long', 'm'), 'long')
            assert.equal(parseMode('short', 'm'), 'short')
            for (let v of [...BAD_MODE, undefined, null]) {
                assert.throws(() => parseMode(v, 'opt.mode'), { message: `invalid opt.mode: ${MSG_MODE}` })
            }
        })

        it('parseCond: 未給之sym為大於、th為0、opr為and; 數字原樣(含-0), 數字字串轉為Number; 訊息含索引', function() {
            assert.deepEqual(parseCond({}, 'c', 0), { gt: true, th: 0, isOr: false })
            assert.deepEqual(parseCond({ sym: undefined, th: undefined, opr: undefined }, 'c', 0), { gt: true, th: 0, isOr: false })
            assert.deepEqual(parseCond({ sym: '<', th: null, opr: 'or' }, 'c', 0), { gt: false, th: 0, isOr: true })
            assert.deepEqual(parseCond({ sym: '>', th: ' -1.5e1 ', opr: 'and' }, 'c', 0), { gt: true, th: -15, isOr: false })
            assert.ok(Object.is(parseCond({ th: -0 }, 'c', 0).th, -0))
            assert.equal(parseCond({ th: 0.30000000000000004 }, 'c', 0).th, 0.30000000000000004)
            for (let v of BAD_SYM) {
                assert.throws(() => parseCond({ sym: v }, 'strategy.conds', 3), { message: `invalid strategy.conds[3].sym: ${MSG_SYM}` })
            }
            for (let v of BAD_TH) {
                assert.throws(() => parseCond({ th: v }, 'strategy.conds', 3), { message: `invalid strategy.conds[3].th: ${MSG_TH}` })
            }
            assert.deepEqual(parseCond({ opr: null }, 'c', 0), { gt: true, th: 0, isOr: false })
            for (let v of BAD_OPR) {
                assert.throws(() => parseCond({ opr: v }, 'strategy.conds', 3), { message: `invalid strategy.conds[3].opr: ${MSG_OPR}` })
            }
        })

        it('parseKeyCond: 回傳同parseCond; key非有效字串時throw, 其餘欄位無效者先報該欄位', function() {
            assert.deepEqual(parseKeyCond({ key: 'sig' }, 'c', 0), { gt: true, th: 0, isOr: false })
            assert.deepEqual(parseKeyCond({ key: 'sig', sym: '<', th: '2', opr: 'or' }, 'c', 0), { gt: false, th: 2, isOr: true })
            for (let v of [undefined, null, '', 0, 5, true, [], ['sig'], {}, Object('sig')]) {
                assert.throws(() => parseKeyCond({ key: v }, 'strategy.conds', 3), { message: 'invalid strategy.conds[3].key: must be a non-empty string' })
            }
            for (let v of [undefined, null, 'x', 5]) {
                assert.throws(() => parseKeyCond(v, 'conds', 1), { message: 'invalid conds[1].key: must be a non-empty string' })
            }
            assert.throws(() => parseKeyCond({ sym: 'gt' }, 'conds', 1), { message: `invalid conds[1].sym: ${MSG_SYM}` })
        })

        it('runStrategies: 任一策略之條件缺key時reject而不略過該策略, 先於執行任何策略', async function() {
            let n = 0
            let fgs = async () => {
                n++
                return buildArrOhlc()
            }
            let ss = [buildStrategy('long', '>', 0.5), { ...buildStrategy('long', '>', 0.5), conds: [...mkConds({}), { sym: '>', th: 0.5 }] }]
            await assert.rejects(runStrategies(ott, ss, fgs), { message: 'invalid strategies[1].conds[1].key: must be a non-empty string' })
            assert.equal(n, 0)
        })

    })

    describe('R-COND-01: 各入口之方向', function() {

        it('genKLinesTpSl之opt.mode: 未給(undefined、null)為long, 給了而無效即throw, 不當作short計算', function() {
            let ref = genKLinesTpSl(buildArrOhlc(), { tp: 0.05, sl: 0.05, mode: 'long' })
            for (let v of [undefined, null]) {
                assert.deepEqual(genKLinesTpSl(buildArrOhlc(), { tp: 0.05, sl: 0.05, mode: v }), ref)
            }
            for (let v of BAD_MODE) {
                assert.throws(() => genKLinesTpSl(buildArrOhlc(), { tp: 0.05, sl: 0.05, mode: v }), { message: `invalid opt.mode: ${MSG_MODE}` })
            }
        })

        it('buildKLinesTpSl之opt.modes: 任一元素無效或不是陣列即reject且不寫檔, 未給用預設', async function() {
            let { fdOhlc, fdParam } = buildFdData('build')
            let fpJson = path.resolve(fdTmp, 'build', 'c.json')
            let opt = { keyOhlc: 'btc', ts: t00, te: t20, tps: [5] }
            for (let v of [...BAD_MODE, undefined, null]) {
                await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, modes: ['long', v] }), { message: `invalid opt.modes[1]: ${MSG_MODE}` })
            }
            await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, modes: 'long' }), { message: `invalid opt.modes: must be an array of 'long', 'short'` })
            assert.equal(fs.existsSync(fpJson), false)
            for (let v of [undefined, null]) {
                let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, modes: v })
                assert.deepEqual(r.meta.modes, ['long', 'short'])
            }
        })

        it('ordersFromBars之mode: 無效(含未給)即throw, 不以short之價格建立查無結果之訂單', async function() {
            let { fdOhlc, fdParam } = buildFdData('load')
            let fpJson = path.resolve(fdTmp, 'load', 'c.json')
            await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5] })
            let { ordersFromBars } = loadKLinesTpSl(fpJson)
            for (let v of [...BAD_MODE, undefined, null]) {
                assert.throws(() => ordersFromBars(v, 5, [t00]), { message: `invalid mode: ${MSG_MODE}` })
            }
            //正向對照: 兩方向之止盈價分居進場價100兩側
            assert.deepEqual(['long', 'short'].map((m) => ordersFromBars(m, 5, [t00])[0].priceTakeProfit), [105, 95])
        })

        it('runStrategy、快速評估、runStrategies、runStrategiesAndBacktest: 無效即拒收, 訊息不含輸入值, 先於讀取數據與寫檔', async function() {
            let { fdOhlc, fdParam } = buildFdData('entry-mode')
            let fdTest = path.resolve(fdTmp, 'entry-mode', 'result')
            for (let v of BAD_MODE) {
                let counter = { n: 0 }
                let bad = { ...buildStrategy('long', '>', 0.5), mode: v }
                await assert.rejects(runStrategy(ott, bad, mkFgs(counter)), { message: `invalid strategy.mode: ${MSG_MODE}` })
                assert.throws(() => buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: v, serieses: { sig: buildArrSig() } }), { message: `invalid opt.mode: ${MSG_MODE}` })
                //runStrategies: 不因逐策略之略過而吞掉
                let ss = [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }, { sid: 's2', ...bad }]
                await assert.rejects(runStrategies(ott, ss, mkFgs(counter)), { message: `invalid strategies[1].mode: ${MSG_MODE}` })
                assert.equal(counter.n, 0)
                await assert.rejects(runStrategiesAndBacktest(ott, fdOhlc, fdParam, ss, t00, t20, fdTest), { message: `invalid strategies[1].mode: ${MSG_MODE}` })
            }
            assert.equal(fs.existsSync(fdTest), false)
        })

    })

    describe('R-COND-01: 各入口之sym、th與opr', function() {

        it('給了而無效即拒收, 訊息不含輸入值, 先於讀取數據、任何進場與寫檔; runStrategies不因逐策略之略過而吞掉', async function() {
            let { fdOhlc, fdParam } = buildFdData('entry-cond')
            let fdTest = path.resolve(fdTmp, 'entry-cond', 'result')
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } })
            let cases = [
                ...BAD_SYM.map((v) => [{ sym: v }, 'sym', MSG_SYM]),
                ...BAD_TH.map((v) => [{ th: v }, 'th', MSG_TH]),
                ...BAD_OPR.map((v) => [{ opr: v }, 'opr', MSG_OPR]),
            ]
            for (let [o, k, msg] of cases) {
                let counter = { n: 0 }
                let conds = [...mkConds({}), ...mkConds(o)]
                let bad = { ...buildStrategy('long', '>', 0.5), conds }
                await assert.rejects(runStrategy(ott, bad, mkFgs(counter)), { message: `invalid strategy.conds[1].${k}: ${msg}` })
                assert.throws(() => sess.evaluate({ conds, tp: 0.05, sl: 0.03 }), { message: `invalid conds[1].${k}: ${msg}` })
                let ss = [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }, { sid: 's2', ...bad }]
                await assert.rejects(runStrategies(ott, ss, mkFgs(counter)), { message: `invalid strategies[1].conds[1].${k}: ${msg}` })
                assert.equal(counter.n, 0)
                await assert.rejects(runStrategiesAndBacktest(ott, fdOhlc, fdParam, ss, t00, t20, fdTest), { message: `invalid strategies[1].conds[1].${k}: ${msg}` })
            }
            assert.equal(fs.existsSync(fdTest), false)
        })

        it('未給之sym為大於、th為0; th為數字字串者與給數字者逐位相同', async function() {
            //sig於t00與t08為1, 其餘為0
            let starts = async (o) => (await runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: [{ key: 'sig', ...o }] }, mkFgs())).orders.map((v) => v.timeStart)
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } })
            let startsF = (o) => sess.evaluate({ conds: [{ key: 'sig', ...o }], tp: 0.05, sl: 0.03 }, { withOrders: true }).orders.map((v) => v.timeStart)
            for (let o of [{}, { sym: undefined, th: undefined }, { th: null }, { sym: '>', th: '0' }, { th: ' 0.5 ' }, { sym: '>', th: '5e-1' }]) {
                assert.deepEqual(await starts(o), [t00, t08])
                assert.deepEqual(startsF(o), [t00, t08])
            }
            //隨機案: 門檻改為數字字串, 官方與快速評估之訂單與摘要逐位相同
            for (let s = 0; s < 12; s++) {
                let cs = genRandomCase(mulberry32(31000 + s))
                let condsS = cs.conds.map((c) => ({ ...c, th: ` ${c.th} ` }))
                let fgs = async (key) => (key === 'btc' ? cs.arrOhlc : cs.serieses[key])
                let run = async (conds) => {
                    let r = await runStrategy(ott, { mode: cs.mode, keyOhlc: 'btc', conds, settings: { uIni: 1000, uTrade: 100, rTakeProfit: cs.tp, rStopLoss: cs.sl, rFee: 0.0005 } }, fgs)
                    delete r.summary.timeTest
                    return r
                }
                assert.deepEqual(await run(condsS), await run(cs.conds))
                let ses = buildStrategyFastSession({ arrOhlc: cs.arrOhlc, mode: cs.mode, serieses: cs.serieses })
                let ev = (conds) => ses.evaluate({ conds, tp: cs.tp, sl: cs.sl }, { withOrders: true })
                assert.deepEqual(ev(condsS), ev(cs.conds))
            }
        })

    })

    describe('R-COND-02: 條件之key以自有鍵查表', function() {

        it('runStrategy: key為原型鏈上之名稱時照常取用該序列, 不改動全域物件', async function() {
            let ref = (await runStrategy(ott, buildStrategy('long', '>', 0.5), mkFgs())).orders
            //[key, 以一般物件查該key所得之全域物件]
            for (let [key, target] of [['constructor', Object], ['toString', Object.prototype.toString], ['__proto__', Object.prototype]]) {
                let before = Reflect.ownKeys(target)
                let orders = null
                let added = null
                try {
                    orders = (await runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: [{ key, sym: '>', th: 0.5 }] }, mkFgs())).orders
                }
                finally {
                    //還原(改前之實作會把數據寫到全域物件上)
                    added = Reflect.ownKeys(target).filter((k) => !before.includes(k))
                    for (let k of added) {
                        delete target[k]
                    }
                }
                assert.deepEqual(added, [], `${key}: 全域物件被加上之鍵`)
                assert.deepEqual(orders, ref, `${key}: 訂單須同以一般名稱給同一序列者`)
            }
        })

        it('快速評估: key非serieses之自有鍵即throw(訊息含索引而不含key), 名為原型鏈上名稱之自有序列可用', function() {
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } })
            for (let key of ['constructor', 'toString', '__proto__', 'nope', ' sig']) {
                assert.throws(() => sess.evaluate({ conds: [...mkConds({}), ...mkConds({ key })], tp: 0.05, sl: 0.03 }), { message: 'invalid conds[1].key: must be a key of opt.serieses' })
            }
            let ref = sess.evaluate({ conds: mkConds({}), tp: 0.05, sl: 0.03 })
            assert.equal(ref.numTrade, 2)
            for (let key of ['constructor', '__proto__']) {
                let serieses = Object.defineProperty({}, key, { value: buildArrSig(), enumerable: true })
                let ses = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses })
                assert.deepEqual(ses.evaluate({ conds: mkConds({ key }), tp: 0.05, sl: 0.03 }), ref)
            }
        })

        it('快速評估: key非非空字串(含未給與轉為字串後即為serieses之鍵者)即throw, 與runStrategy同一判準', async function() {
            //R-COND-01: key須為非空字串
            let serieses = { 'sig': buildArrSig(), '': buildArrSig(), '5': buildArrSig(), 'null': buildArrSig(), 'undefined': buildArrSig(), 'true': buildArrSig() }
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses })
            for (let key of [['sig'], new String('sig'), { toString: () => 'sig' }, 5, true, '', undefined, null]) { // eslint-disable-line no-new-wrappers -- 包裝物件亦須拒收
                for (let withOrders of [false, true]) {
                    assert.throws(() => sess.evaluate({ conds: [...mkConds({}), ...mkConds({ key })], tp: 0.05, sl: 0.03 }, { withOrders }), { message: 'invalid conds[1].key: must be a non-empty string' })
                }
                await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds: [...mkConds({}), ...mkConds({ key })] }, mkFgs()), { message: 'invalid strategy.conds[1].key: must be a non-empty string' })
            }
            assert.throws(() => sess.evaluate({ conds: [{ sym: '>', th: 0.5 }], tp: 0.05, sl: 0.03 }), { message: 'invalid conds[0].key: must be a non-empty string' })
            assert.equal(sess.evaluate({ conds: mkConds({ key: '5' }), tp: 0.05, sl: 0.03 }).numTrade, 2) //對照: 內容為數字之字串可用
        })

        it('runStrategy與快速評估: conds為長度大於0之陣列者一律逐元素檢測, 元素為空物件、null、空字串、空陣列或空位者之訊息皆指明該元素; 空陣列與非陣列者之訊息不變', async function() {
            let sess = buildStrategyFastSession({ arrOhlc: buildArrOhlc(), mode: 'long', serieses: { sig: buildArrSig() } })
            let good = mkConds({})[0]
            let holed = [good, good]
            holed.length = 3
            let chk = async (conds, msg) => {
                let counter = { n: 0 }
                await assert.rejects(runStrategy(ott, { ...buildStrategy('long', '>', 0.5), conds }, mkFgs(counter)), { message: `invalid strategy.${msg}` })
                assert.equal(counter.n, 0)
                assert.throws(() => sess.evaluate({ conds, tp: 0.05, sl: 0.03 }), { message: `invalid ${msg}` })
            }
            for (let [conds, ind] of [[[{}], 0], [[null], 0], [[undefined], 0], [[''], 0], [[[]], 0], [[0], 0], [new Array(1), 0], [new Array(3), 0], [[good, {}], 1], [[good, null], 1], [holed, 2], [[good, {}, good], 1]]) {
                await chk(conds, `conds[${ind}].key: must be a non-empty string`)
            }
            for (let conds of [[], null, undefined, {}, 'sig', 5, { length: 1, 0: good }]) {
                await chk(conds, 'conds: must be a non-empty array')
            }
        })

        it('ordersFromBars: 進場時間以自有鍵查快取, 原型鏈上之名稱同查無而濾除', async function() {
            let { fdOhlc, fdParam } = buildFdData('load-key')
            let fpJson = path.resolve(fdTmp, 'load-key', 'c.json')
            await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5] })
            let { ordersFromBars } = loadKLinesTpSl(fpJson)
            for (let skipSort of [false, true]) {
                let orders = ordersFromBars('long', 5, [t00, t04, 'constructor', 'toString', '__proto__', 'x'], { skipSort })
                assert.deepEqual(orders.map((o) => o.timeStart), [t00, t04])
            }
        })

    })

})
