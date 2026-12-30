import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import calcOrders from '../src/calcOrders.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genReport from '../src/genReport.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import ott from '../src/ott.mjs'
import { chkFdRead, getStrategyKeys } from '../src/readSource.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import { t00, t04, t08, t12, t20, buildArrOhlc, buildArrSig, buildOrders, buildStrategy, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-DATA-01、R-OUT-01, src/readSource.mjs(內部用, 不入聚合入口)
//  R-DATA-01: runStrategiesAndBacktest、closeAndSummaryOrders只讀取實際用到之數據檔(K線之鍵與各策略各條件之鍵), timeStart、timeEnd須落在這些檔之共同範圍; 夾內未用到之檔其起訖較短或內容毀損皆不影響;
//    用到之檔起訖不足者照舊reject, 錯誤帶timeStartData、timeEndData; 查無用到之檔者只略過用到它之策略(列於skipped), 不使全部策略失敗
//  R-OUT-01: 讀取入口(fdOhlc、fdParam、fpOrders、fpJson之讀取)可為連結; 寫入目標維持不經連結寫出; 「寫入目標不得為本次讀入之檔」以實際位置比對, 讀取端為連結者亦然; 指向不存在處之連結同不存在


let fdTmp = buildFdTmp('readSource')

//omitTime, 去除執行當下時間
let omitTime = (o) => {
    let r = { ...o }
    delete r.timeTest
    return r
}

//mkFds, 於`${fdTmp}/${name}`建立數據資料夾與輸出資料夾, 內含btc與sig; exOhlc、exParam為另加之檔{檔名: 內容(字串原樣寫出)}
let mkFds = (name, exOhlc = {}, exParam = {}) => {
    let r = { fdOhlc: path.resolve(fdTmp, name, 'data-ohlc'), fdParam: path.resolve(fdTmp, name, 'data-param'), fdTest: path.resolve(fdTmp, name, 'result') }
    let put = (fd, kp) => {
        fs.mkdirSync(fd, { recursive: true })
        for (let [fn, v] of Object.entries(kp)) {
            fs.writeFileSync(path.resolve(fd, fn), typeof v === 'string' ? v : JSON.stringify(v), 'utf8')
        }
    }
    put(r.fdOhlc, { 'btc.json': buildArrOhlc(), ...exOhlc })
    put(r.fdParam, { 'sig.json': buildArrSig(), ...exParam })
    return r
}

//mkFileLinks, 建立指向檔案之連結(pairs為[所指之檔, 連結]陣列), 回傳還原函數; 未開放一般使用者建立檔案連結之Windows(EPERM)以硬連結加lstatSync之替身代替: 該路徑之lstatSync回報為符號連結, 其餘(statSync、讀取)同跟進連結者
let mkFileLinks = (pairs) => {
    let lks = new Set()
    for (let [fp, lk] of pairs) {
        try {
            fs.symlinkSync(fp, lk, 'file')
        }
        catch (err) {
            assert.equal(err.code, 'EPERM')
            fs.linkSync(fp, lk)
            lks.add(path.resolve(lk))
        }
    }
    let raw = fs.lstatSync
    fs.lstatSync = (fp, ...args) => {
        if (typeof fp !== 'string' || !lks.has(path.resolve(fp))) {
            return raw(fp, ...args)
        }
        return Object.assign(Object.create(raw(fp, ...args)), { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false })
    }
    return () => {
        fs.lstatSync = raw
    }
}

//st, 使用btc與指定因子之策略
let st = (sid, p = {}) => ({ sid, ...buildStrategy('long', '>', 0.5), ...p })
let cond = (key) => ({ key, sym: '>', th: 0.5, opr: 'and' })

//ENTRIES, 兩個以資料夾讀取數據之回測入口, 回傳可比對之結果(輸出檔之內容與回傳值, 不含執行當下時間)
let readOut = (fdTest) => {
    let j = (fn) => JSON.parse(fs.readFileSync(path.resolve(fdTest, fn), 'utf8'))
    return { orders: j('orders.json'), summary: omitTime(j('summary.json').summary) }
}
let ENTRIES = {
    runStrategiesAndBacktest: async (f, o = {}) => {
        let r = await runStrategiesAndBacktest(ott, f.fdOhlc, f.fdParam, o.strategies ?? [st('s1')], o.ts ?? t00, o.te ?? t20, f.fdTest, o.opt)
        return o.opt ? null : { ...readOut(f.fdTest), skipped: r.skipped }
    },
    closeAndSummaryOrders: async (f, o = {}) => {
        await closeAndSummaryOrders(ott, f.fdOhlc, f.fdParam, 1000, o.ts ?? t00, o.te ?? t20, o.keyOhlc ?? 'btc', buildOrders(), f.fdTest, o.opt)
        return o.opt ? null : readOut(f.fdTest)
    },
}
let OPT_NONE = { writeOrders: false, writeSummary: false, writeReport: false }


describe('讀取之數據檔與連結', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    for (let [name, run] of Object.entries(ENTRIES)) {

        it(`${name}: 夾內未使用之檔起訖較短、內容毀損或為空者照常完成, 結果與沒有該檔者逐值相同`, async function() {
            let ref = await run(mkFds(`${name}-ref`))
            assert.ok(ref.orders.length >= 2)
            let bars = buildArrOhlc()
            let cases = {
                '較晚開始之K線': [{ 'eth.json': bars.slice(1) }, {}],
                '較早結束之K線': [{ 'eth.json': bars.slice(0, 3) }, {}],
                '較早結束之因子': [{}, { 'ma.json': buildArrSig().slice(0, 2) }],
                '毀損之檔': [{ 'eth.json': '[{' }, { 'ma.json': 'x' }],
                '沒有資料之檔': [{ 'eth.json': [] }, { 'ma.json': [] }],
                '內容非陣列之檔': [{ 'eth.json': '{"a":1}' }, { 'ma.json': 'null' }],
            }
            for (let [i, [lb, [exOhlc, exParam]]] of Object.entries(cases).entries()) {
                assert.deepEqual(await run(mkFds(`${name}-ex${i}`, exOhlc, exParam)), ref, lb)
            }
        })

        it(`${name}: 用到之檔起訖不足者reject, 錯誤帶timeStartData、timeEndData, 不寫檔`, async function() {
            let f = mkFds(`${name}-range`)
            for (let [o, message, timeStartData, timeEndData] of [
                [{ ts: '2019-12-31T20:00:00' }, 'invalid timeStart: must be >= timeStartData', t00, undefined],
                [{ te: '2020-01-02T00:00:00' }, 'invalid timeEnd: must be <= timeEndData', undefined, t20],
            ]) {
                await assert.rejects(run(f, o), (err) => {
                    assert.equal(err.message, message)
                    assert.equal(err[timeStartData ? 'timeStartData' : 'timeEndData'], timeStartData ?? timeEndData)
                    return true
                })
                assert.equal(fs.existsSync(f.fdTest), false)
            }
            //對照: 落在範圍內者可用
            await run(f, { ts: t04, te: t12 })
        })

        it(`${name}: 用到之檔內容毀損者照舊reject`, async function() {
            let f = mkFds(`${name}-broken`, { 'btc.json': '[{' })
            await assert.rejects(run(f))
            assert.equal(fs.existsSync(f.fdTest), false)
        })

        it(`${name}: fdOhlc、fdParam為連結者可讀取, 結果同直接給所指之資料夾; 所指處不存在者同不存在`, async function() {
            let f = mkFds(`${name}-link`)
            let ref = await run(f)
            let lk = (k) => path.resolve(fdTmp, `${name}-link`, `lk-${k}`)
            fs.symlinkSync(f.fdOhlc, lk('fdOhlc'), 'junction')
            fs.symlinkSync(f.fdParam, lk('fdParam'), 'junction')
            for (let p of [{ fdOhlc: lk('fdOhlc') }, { fdParam: lk('fdParam') }, { fdOhlc: lk('fdOhlc'), fdParam: lk('fdParam') }]) {
                assert.deepEqual(await run({ ...f, ...p, fdTest: path.resolve(fdTmp, `${name}-link`, 'result2') }), ref, JSON.stringify(Object.keys(p)))
            }
            let gone = path.resolve(fdTmp, `${name}-link`, 'gone')
            fs.mkdirSync(gone)
            fs.symlinkSync(gone, lk('gone'), 'junction')
            fs.rmdirSync(gone)
            for (let k of ['fdOhlc', 'fdParam']) {
                await assert.rejects(run({ ...f, [k]: lk('gone') }), { message: `invalid ${k}: must be an existing folder` })
            }
        })

        it(`${name}: 讀取端為連結而其所指之資料夾即為fdTest(含經連結之寫法)者, 輸出檔為數據檔時仍reject而不覆寫`, async function() {
            for (let [i, [exOhlc, exParam, fd, fn]] of [
                [{ 'orders.json': buildArrOhlc() }, {}, 'fdOhlc', 'orders.json'],
                [{}, { 'summary.json': buildArrSig() }, 'fdParam', 'summary.json'],
            ].entries()) {
                let f = mkFds(`${name}-self${i}`, exOhlc, exParam)
                let real = f[fd]
                let link = path.resolve(fdTmp, `${name}-self${i}`, 'lk')
                fs.symlinkSync(real, link, 'junction')
                let text = fs.readFileSync(path.resolve(real, fn), 'utf8')
                for (let [fdRead, fdTest] of [[link, real], [real, link], [link, link]]) {
                    await assert.rejects(run({ ...f, [fd]: fdRead, fdTest }), { message: `invalid fdTest: must be a folder where ${fn} is a file other than the data files in ${fd}` }, `${i} ${fdRead === link} ${fdTest === link}`)
                    assert.equal(fs.readFileSync(path.resolve(real, fn), 'utf8'), text)
                    assert.equal(fs.existsSync(path.resolve(real, 'report.html')), false)
                }
                //對照: 不寫出任何檔案者可用
                await run({ ...f, [fd]: link, fdTest: real }, { opt: OPT_NONE })
            }
        })

    }

    it('runStrategiesAndBacktest: 查無用到之檔、或鍵不可作為檔名之策略列於skipped, 其他策略之結果同未給該策略者', async function() {
        let f = mkFds('skip')
        let ref = await ENTRIES.runStrategiesAndBacktest(f, { strategies: [st('s1')] })
        assert.deepEqual(ref.skipped, [])
        for (let p of [{ conds: [cond('none')] }, { conds: [cond('sig'), cond('none')] }, { keyOhlc: 'none' }, { conds: [cond('a/b')] }, { keyOhlc: '../btc' }]) {
            let r = await ENTRIES.runStrategiesAndBacktest(f, { strategies: [st('s0', p), st('s1')] })
            assert.deepEqual([r.orders, r.summary], [ref.orders, ref.summary], JSON.stringify(p))
            assert.deepEqual(r.skipped.map((v) => [v.sid, v.index]), [['s0', 0]], JSON.stringify(p))
        }
    })

    it('runStrategiesAndBacktest: 任一策略用到之檔存在而內容毀損者整體reject, 不列為略過該策略; 未用到者不受影響', async function() {
        let f = mkFds('broken-one', {}, { 'ma.json': '[{' })
        let strategies = [st('s1'), st('s2', { conds: [cond('ma')] })]
        await assert.rejects(ENTRIES.runStrategiesAndBacktest(f, { strategies }), (err) => !err.message.startsWith('invalid key: '))
        assert.equal(fs.existsSync(f.fdTest), false)
        await ENTRIES.runStrategiesAndBacktest(f, { strategies: [st('s1')] })
    })

    it('runStrategiesAndBacktest: 任一策略之任一條件所用之檔皆計入共同範圍', async function() {
        let f = mkFds('common', {}, { 'late.json': buildArrSig().slice(0, 4) }) //late結束於t12
        let strategies = [st('s1'), st('s2', { conds: [cond('sig'), cond('late')] })]
        await assert.rejects(ENTRIES.runStrategiesAndBacktest(f, { strategies }), { message: 'invalid timeEnd: must be <= timeEndData', timeEndData: t12 })
        let r = await ENTRIES.runStrategiesAndBacktest(f, { strategies, te: t12 })
        assert.deepEqual([r.skipped, r.summary.timeOhlcEnd], [[], t12])
        await ENTRIES.runStrategiesAndBacktest(f, { strategies: [st('s1')] }) //對照: 未用到late者不受其限制
    })

    it('closeAndSummaryOrders: 查無K線之檔時reject, 不寫檔', async function() {
        let f = mkFds('nokey')
        for (let keyOhlc of ['none', 'a/b']) {
            await assert.rejects(ENTRIES.closeAndSummaryOrders(f, { keyOhlc }), (err) => !err.message.includes(keyOhlc))
        }
        assert.equal(fs.existsSync(f.fdTest), false)
    })

    it('getStrategyKeys: 各策略之keyOhlc與各條件之key去重, 依首見次序; 形狀無效者不列亦不throw', function() {
        assert.deepEqual(getStrategyKeys([st('a', { conds: [cond('x'), cond('sig'), cond('x')] }), st('b', { keyOhlc: 'eth' }), st('c')]), ['btc', 'x', 'sig', 'eth'])
        assert.deepEqual(getStrategyKeys([null, 5, {}, { keyOhlc: '', conds: 'x' }, { keyOhlc: 5, conds: [null, {}, { key: 5 }, { key: ['sig'] }] }]), [])
        assert.deepEqual(getStrategyKeys([{ keyOhlc: 'constructor', conds: [cond('__proto__')] }]), ['constructor', '__proto__'])
    })

    it('chkFdRead: 既存之資料夾與指向資料夾之連結可用; 檔案、不存在者與非字串throw固定訊息', function() {
        let f = mkFds('chk')
        let lk = path.resolve(fdTmp, 'chk', 'lk')
        fs.symlinkSync(f.fdOhlc, lk, 'junction')
        chkFdRead(f.fdOhlc, 'fd')
        chkFdRead(lk, 'fd')
        for (let v of [path.resolve(f.fdOhlc, 'btc.json'), path.resolve(fdTmp, 'chk', 'none'), '', undefined, null, 5, {}]) {
            assert.throws(() => chkFdRead(v, 'fd'), { message: 'invalid fd: must be an existing folder' })
        }
    })

    it('buildKLinesTpSl: fdOhlc、fdParam為連結者可讀取; fpJson即為連結所指資料夾內opt.keyOhlc之數據檔者仍reject', async function() {
        let f = mkFds('bk')
        let opt = { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] }
        let fpJson = path.resolve(fdTmp, 'bk', 'kltpsl.json')
        let ref = await buildKLinesTpSl(f.fdOhlc, f.fdParam, fpJson, opt)
        let lk = (k) => path.resolve(fdTmp, 'bk', `lk-${k}`)
        fs.symlinkSync(f.fdOhlc, lk('fdOhlc'), 'junction')
        fs.symlinkSync(f.fdParam, lk('fdParam'), 'junction')
        assert.deepEqual(await buildKLinesTpSl(lk('fdOhlc'), lk('fdParam'), fpJson, opt), ref)
        let text = fs.readFileSync(path.resolve(f.fdOhlc, 'btc.json'), 'utf8')
        for (let [fd, fp] of [[lk('fdOhlc'), path.resolve(f.fdOhlc, 'btc.json')], [f.fdOhlc, path.resolve(lk('fdOhlc'), 'btc.json')], [lk('fdOhlc'), path.resolve(lk('fdParam'), 'btc.json')]]) {
            await assert.rejects(buildKLinesTpSl(fd, lk('fdParam'), fp, opt), { message: 'invalid fpJson: must be a file other than the data file of opt.keyOhlc' })
        }
        assert.equal(fs.readFileSync(path.resolve(f.fdOhlc, 'btc.json'), 'utf8'), text)
    })

    it('genReport之fpOrders、loadKLinesTpSl之fpJson: 指向檔案之連結可用, 結果同直接給所指之檔; 寫入目標為連結者照舊不寫出', async function() {
        let fd = path.resolve(fdTmp, 'files')
        let f = mkFds('files')
        let fpOrders = path.resolve(fd, 'real', 'orders.json')
        let fpJson = path.resolve(fd, 'real', 'kltpsl.json')
        fs.mkdirSync(path.resolve(fd, 'real'), { recursive: true })
        fs.mkdirSync(path.resolve(fd, 'lk'), { recursive: true })
        fs.writeFileSync(fpOrders, JSON.stringify(await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })), 'utf8')
        await buildKLinesTpSl(f.fdOhlc, f.fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] })
        let fpOther = path.resolve(fd, 'real', 'other.html')
        fs.writeFileSync(fpOther, 'OLD', 'utf8')
        let lkOrders = path.resolve(fd, 'lk', 'orders.json')
        let lkJson = path.resolve(fd, 'lk', 'kltpsl.json')
        let lkOther = path.resolve(fd, 'lk', 'other.html')
        let restore = mkFileLinks([[fpOrders, lkOrders], [fpJson, lkJson], [fpOther, lkOther]])
        try {
            assert.equal(fs.lstatSync(lkOrders).isSymbolicLink(), true, '鑑別前提')

            //loadKLinesTpSl
            let list = (fp) => loadKLinesTpSl(fp).ordersFromBars('long', 5, [t00, t08])
            assert.deepEqual(list(lkJson), list(fpJson))

            //genReport, 預設輸出於所給路徑之資料夾
            let pick = (r) => ({ orders: r.orders, summary: omitTime(r.summary) })
            let r = await genReport(ott, lkOrders)
            assert.equal(r.fpOut, path.resolve(fd, 'lk', 'report.html'))
            assert.deepEqual(pick(r), pick(await genReport(ott, fpOrders)))

            //寫入目標: 為輸入檔(以實際位置比對)者reject; 為連結者不寫出
            let text = fs.readFileSync(fpOrders, 'utf8')
            await assert.rejects(genReport(ott, lkOrders, { fpOut: fpOrders }), { message: 'invalid opt.fpOut: must be a file other than fpOrders' })
            await assert.rejects(genReport(ott, fpOrders, { fpOut: lkOther }), { message: 'invalid opt.fpOut: must allow writing files' })
            assert.deepEqual([fs.readFileSync(fpOrders, 'utf8'), fs.readFileSync(fpOther, 'utf8')], [text, 'OLD'])
        }
        finally {
            restore()
        }
    })

})
