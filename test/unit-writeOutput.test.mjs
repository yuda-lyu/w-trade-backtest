import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { writeText, toJson } from '../src/writeOutput.mjs'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genReport from '../src/genReport.mjs'
import genReportCore from '../src/genReportCore.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import calcOrders from '../src/calcOrders.mjs'
import ott from '../src/ott.mjs'
import { t00, t20, buildArrOhlc, buildArrSig, buildOrders, buildStrategy, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-OUT-01、R-OUT-02(跨套件規格〈輸入參數之檢測機制〉K2、§11之寫入目標、V19、V20), src/writeOutput.mjs(內部用, 不入聚合入口)
//  R-OUT-01: 寫入目標(fdTest、fpOut、opt.fpOut、fpJson)於入口以wsemi chkPath檢查, 給了而無效即拒收而不改用預設位置, 先於讀取數據、任何策略之執行與寫檔; 選配者(opt.fpOut)未給(undefined或null)才用預設
//  R-OUT-02: 全部寫檔站點之失敗皆throw/reject, 訊息固定為`invalid <決定寫入位置之參數名>: must allow writing files`, 不含路徑, 系統錯誤碼設於錯誤之code; 上層資料夾不存在時自動建立; 失敗時原有檔案之內容不變, 不留暫存檔
//  R-OUT-04: 輸出內容無法序列化為JSON(BigInt、循環參考、toJSON拋錯)時throw/reject, 訊息固定為`invalid <該值之來源參數名或欄位名>: must be serializable to JSON`, 不含輸入值與原生錯誤之文字; 先全部序列化成功才開始寫檔, 失敗時一個檔都不寫; 不寫檔者不因此失敗
//  套件不自行輸出至console(流程入口執行後console無輸出)


let fdTmp = buildFdTmp('writeOutput')

//BAD_PATHS, 無效路徑與其訊息(wsemi chkPath)
let BAD_PATHS = [
    ['', 'must be a non-empty string'], [5, 'must be a non-empty string'], [0, 'must be a non-empty string'], [false, 'must be a non-empty string'], [{}, 'must be a non-empty string'], [['x'], 'must be a non-empty string'],
    ['  ', 'must be a non-blank string'],
]
let BAD_FILE = [['./', 'must be a file path'], ['x/..', 'must be a file path']]

//buildBadJsons, 無法序列化為JSON之值(每次重建); 屬性名與toJSON所拋之文字為SECRET, 供確認訊息不含輸入值
let buildBadJsons = () => {
    let c = { SECRET: 1 }
    c.SECRET_SELF = c
    return [
        ['BigInt', 10n],
        ['循環參考', c],
        ['toJSON拋錯', {
            toJSON: () => {
                throw new Error('SECRET')
            },
        }],
    ]
}

//chkJsonErr, 檢查無法序列化之錯誤: 訊息完全相符, 且不附原生錯誤
let chkJsonErr = (name, lb) => (err) => {
    assert.equal(err.message, `invalid ${name}: must be serializable to JSON`, lb)
    assert.equal(Object.hasOwn(err, 'cause'), false, lb)
    return true
}


describe('寫入目標之檢查與寫檔之失敗', function() {

    let fdOhlc = path.resolve(fdTmp, 'data-ohlc')
    let fdParam = path.resolve(fdTmp, 'data-param')
    let fpOrders = path.resolve(fdTmp, 'gr', 'orders.json')
    let fpFile = path.resolve(fdTmp, 'afile') //一般檔案, 當作資料夾使用時無法寫入其下
    let strategies = [{ sid: 's1', ...buildStrategy('long', '>', 0.5) }]
    let optBuild = { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] }

    before(async function() {
        for (let fd of [fdOhlc, fdParam, path.dirname(fpOrders)]) {
            fs.mkdirSync(fd, { recursive: true })
        }
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        fs.writeFileSync(path.resolve(fdParam, 'sig.json'), JSON.stringify(buildArrSig()), 'utf8')
        fs.writeFileSync(fpOrders, JSON.stringify(await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })), 'utf8')
        fs.writeFileSync(fpFile, 'x', 'utf8')
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    let rsab = (fdTest, opt) => runStrategiesAndBacktest(ott, fdOhlc, fdParam, strategies, t00, t20, fdTest, opt)
    let caso = (fdTest, opt) => closeAndSummaryOrders(ott, fdOhlc, fdParam, 1000, t00, t20, 'btc', buildOrders(), fdTest, opt)

    it('writeText、toJson: 自動建立上層資料夾, JSON為縮排2格而檔尾不加換行; 失敗throw固定訊息並帶系統錯誤碼', function() {
        let fp = path.resolve(fdTmp, 'wo', 'a', 'b.json')
        writeText(fp, toJson({ a: [1, '中'] }, 'v', true), 'fdTest')
        assert.equal(fs.readFileSync(fp, 'utf8'), '{\n  "a": [\n    1,\n    "中"\n  ]\n}')
        writeText(fp, 'abc', 'fdTest')
        assert.equal(fs.readFileSync(fp, 'utf8'), 'abc')
        assert.deepEqual(fs.readdirSync(path.dirname(fp)), ['b.json']) //不留暫存檔
        assert.throws(() => writeText(path.resolve(fpFile, 'x.txt'), 'abc', 'fdTest'), (err) => {
            assert.equal(err.message, 'invalid fdTest: must allow writing files')
            assert.match(err.code, /^E[A-Z]+$/)
            return true
        })
    })

    it('R-OUT-02 writeText: 取代原檔失敗時, 原有檔案之內容不變且不留暫存檔', function() {
        let fd = path.resolve(fdTmp, 'keep')
        let fp = path.resolve(fd, 'a.json')
        writeText(fp, 'old', 'fdTest')
        //以取代步驟失敗模擬(非占用類之錯誤碼, 不重試): 內容須先寫入暫存檔再取代原檔, 直接改寫原檔者不經此步驟而不會失敗
        let org = fs.renameSync
        let n = 0
        fs.renameSync = () => {
            n++
            throw Object.assign(new Error('SECRET'), { code: 'ENOSPC' })
        }
        try {
            assert.throws(() => writeText(fp, 'new content', 'fdTest'), { message: 'invalid fdTest: must allow writing files', code: 'ENOSPC' })
        }
        finally {
            fs.renameSync = org
        }
        assert.ok(n >= 1) //鑑別前提: 確有走到取代步驟
        assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
        assert.deepEqual(fs.readdirSync(fd), ['a.json'])
        //Windows上目標檔正被開啟時視為寫出失敗, 同樣不影響原檔; 關閉後可寫
        if (process.platform === 'win32') {
            let h = fs.openSync(fp, 'r')
            try {
                assert.throws(() => writeText(fp, 'new content', 'fdTest'), { message: 'invalid fdTest: must allow writing files' })
            }
            finally {
                fs.closeSync(h)
            }
            assert.equal(fs.readFileSync(fp, 'utf8'), 'old')
            assert.deepEqual(fs.readdirSync(fd), ['a.json'])
        }
        writeText(fp, 'new content', 'fdTest')
        assert.equal(fs.readFileSync(fp, 'utf8'), 'new content')
    })

    it('R-OUT-04 toJson: 無法序列化時throw固定訊息, 不含輸入值與原生錯誤之文字; 可序列化者同JSON.stringify', function() {
        for (let [lb, v] of buildBadJsons()) {
            for (let bFormat of [false, true]) {
                assert.throws(() => toJson(v, 'data', bFormat), chkJsonErr('data', lb))
                assert.throws(() => toJson({ a: [1, { v }] }, 'data', bFormat), chkJsonErr('data', lb)) //位於內層者亦同
            }
        }
        let v = { a: [1, null, '中<', undefined], b: undefined, c: new Date(0), d: NaN }
        assert.equal(toJson(v, 'data'), JSON.stringify(v))
        assert.equal(toJson(v, 'data', true), JSON.stringify(v, null, 2))
    })

    //OPTS, 有寫檔之選項組合: 全寫、不寫報告、不寫訂單(摘要可序列化而報告不可, 摘要亦不得寫出)、只寫報告
    let OPTS = [{}, { writeReport: false }, { writeOrders: false }, { writeOrders: false, writeSummary: false }]
    let OPT_NONE = { writeOrders: false, writeSummary: false, writeReport: false }

    it('R-OUT-04 closeAndSummaryOrders: 訂單含無法序列化之值時reject且不寫出任何檔案, 寫與不寫報告皆同; 皆不寫檔者不因此失敗', async function() {
        let run = (v, fdTest, opt) => {
            let orders = buildOrders()
            orders[1].note = v
            return closeAndSummaryOrders(ott, fdOhlc, fdParam, 1000, t00, t20, 'btc', orders, fdTest, opt)
        }
        for (let [i, [lb, v]] of buildBadJsons().entries()) {
            for (let [j, opt] of OPTS.entries()) {
                let fdTest = path.resolve(fdTmp, 'badjson-caso', `${i}-${j}`)
                await assert.rejects(run(v, fdTest, opt), chkJsonErr('ordersSubmit', `${lb} opt[${j}]`))
                assert.equal(fs.existsSync(fdTest), false, `${lb} opt[${j}]`)
            }
            await run(v, path.resolve(fdTmp, 'badjson-caso', `${i}-none`), OPT_NONE)
        }
    })

    it('R-OUT-04 runStrategiesAndBacktest: 策略之sid無法序列化時reject且不寫出任何檔案, 寫與不寫報告皆同; 皆不寫檔者不因此失敗', async function() {
        let run = (v, fdTest, opt) => runStrategiesAndBacktest(ott, fdOhlc, fdParam, [strategies[0], { ...strategies[0], sid: v }], t00, t20, fdTest, opt)
        for (let [i, [lb, v]] of buildBadJsons().entries()) {
            for (let [j, opt] of OPTS.entries()) {
                let fdTest = path.resolve(fdTmp, 'badjson-rsab', `${i}-${j}`)
                await assert.rejects(run(v, fdTest, opt), chkJsonErr('strategies', `${lb} opt[${j}]`))
                assert.equal(fs.existsSync(fdTest), false, `${lb} opt[${j}]`)
            }
            let r = await run(v, path.resolve(fdTmp, 'badjson-rsab', `${i}-none`), OPT_NONE)
            assert.equal(r.orders.filter((o) => o.sid === v).length, 2, lb)
        }
    })

    it('R-OUT-04 genReportCore: r.orders或r.summary無法序列化時throw, 訊息指名該欄, 不寫檔', function() {
        for (let [i, [lb, v]] of buildBadJsons().entries()) {
            for (let [name, r] of [['r.orders', { orders: [{ v }], summary: {} }], ['r.summary', { orders: [], summary: { v } }]]) {
                let fpOut = path.resolve(fdTmp, 'badjson-core', `${i}-${name}`, 'report.html')
                assert.throws(() => genReportCore({ name: 'x', ...r }, fpOut), chkJsonErr(name, lb))
                assert.equal(fs.existsSync(path.dirname(fpOut)), false, lb)
            }
        }
    })

    it('R-OUT-04 genReport: 報告內容序列化失敗時reject, 且同時輸出之summary.json亦不寫出', async function() {
        //訂單讀自JSON檔而必可序列化, 故以原型上之toJSON於處理訂單時拋錯模擬
        let fd = path.resolve(fdTmp, 'badjson-gr')
        // eslint-disable-next-line no-extend-native -- 僅本案暫時加入, 於finally刪除
        Object.defineProperty(Object.prototype, 'toJSON', {
            configurable: true,
            value: function() {
                if (Object.hasOwn(this, 'priceTakeProfit')) {
                    throw new Error('SECRET')
                }
                return this
            },
        })
        try {
            await assert.rejects(genReport(ott, fpOrders, { fpOut: path.resolve(fd, 'r.html'), withWriteSummary: true }), chkJsonErr('fpOrders', 'genReport'))
        }
        finally {
            delete Object.prototype.toJSON
        }
        assert.equal(fs.existsSync(fd), false)
        //對照: 未拋錯時兩檔皆寫出
        await genReport(ott, fpOrders, { fpOut: path.resolve(fd, 'r.html'), withWriteSummary: true })
        assert.deepEqual(fs.readdirSync(fd).sort(), ['r.html', 'summary.json'])
    })

    it('R-OUT-01 runStrategiesAndBacktest、closeAndSummaryOrders之fdTest: 無效(含未給)即reject, 三個write選項皆false時亦同, 先於讀取數據', async function() {
        for (let [v, msg] of [...BAD_PATHS, [undefined, 'must be a non-empty string'], [null, 'must be a non-empty string']]) {
            for (let opt of [{ writeOrders: false, writeSummary: false, writeReport: false }, {}]) { //先不寫檔者: 若檢查失效即於此失敗, 不致寫入工作目錄
                await assert.rejects(rsab(v, opt), { message: `invalid fdTest: ${msg}` })
                await assert.rejects(caso(v, opt), { message: `invalid fdTest: ${msg}` })
            }
        }
        //先於讀取數據: 起訖時間亦無效時, 先報fdTest
        await assert.rejects(runStrategiesAndBacktest(ott, fdOhlc, fdParam, strategies, 'x', 'x', ''), { message: 'invalid fdTest: must be a non-empty string' })
    })

    it('R-OUT-01 genReport之opt.fpOut: 給了而無效即reject且不寫入預設位置, 先於讀取orders.json; 未給(undefined、null)寫入同資料夾之report.html', async function() {
        let fpDef = path.resolve(fdTmp, 'gr', 'report.html')
        for (let [v, msg] of [...BAD_PATHS, ...BAD_FILE]) {
            await assert.rejects(genReport(ott, fpOrders, { fpOut: v }), { message: `invalid opt.fpOut: ${msg}` })
        }
        assert.equal(fs.existsSync(fpDef), false)
        await assert.rejects(genReport(ott, fpFile, { fpOut: '' }), { message: 'invalid opt.fpOut: must be a non-empty string' }) //fpFile之內容非訂單陣列
        for (let v of [undefined, null]) {
            assert.equal((await genReport(ott, fpOrders, { fpOut: v })).fpOut, fpDef)
            assert.equal(fs.existsSync(fpDef), true)
            fs.rmSync(fpDef)
        }
    })

    it('R-OUT-01 genReportCore之fpOut與buildKLinesTpSl之fpJson: 無效(含未給)即拒收', async function() {
        for (let [v, msg] of [...BAD_PATHS, ...BAD_FILE, [undefined, 'must be a non-empty string'], [null, 'must be a non-empty string']]) {
            assert.throws(() => genReportCore({ name: 'x', orders: [], summary: {} }, v), { message: `invalid fpOut: ${msg}` })
            await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, v, optBuild), { message: `invalid fpJson: ${msg}` })
        }
    })

    it('R-OUT-02 各寫檔站點失敗時拒收, 訊息不含路徑, 錯誤帶系統錯誤碼', async function() {
        let one = (k) => ({ writeOrders: false, writeSummary: false, writeReport: false, [k]: true })
        let inFile = path.resolve(fpFile, 'sub', 'x.out') //上層為一般檔案
        //sites, [訊息所用名稱, 執行函數], 每個寫檔站點各一(只開該站點)
        let sites = [
            ...['writeOrders', 'writeSummary', 'writeReport'].flatMap((k) => [
                ['fdTest', () => rsab(fpFile, one(k))],
                ['fdTest', () => caso(fpFile, one(k))],
            ]),
            ['opt.fpOut', () => genReport(ott, fpOrders, { fpOut: inFile })],
            ['opt.fpOut', () => genReport(ott, fpOrders, { fpOut: inFile, withWriteSummary: true })],
            ['fpOut', async () => genReportCore({ name: 'x', orders: [], summary: {} }, inFile)],
            ['fpJson', () => buildKLinesTpSl(fdOhlc, fdParam, inFile, optBuild)],
        ]
        for (let [i, [name, fn]] of sites.entries()) {
            await assert.rejects(fn(), (err) => {
                assert.equal(err.message, `invalid ${name}: must allow writing files`, `site[${i}]`)
                assert.match(String(err.code), /^E[A-Z]+$/, `site[${i}]`)
                return true
            })
        }
        assert.equal(sites.length, 10)
        assert.equal(fs.readFileSync(fpFile, 'utf8'), 'x')
        //目標之檔名處為資料夾: 該檔寫不出即reject(同資料夾之summary.json先寫而report.html失敗)
        let fd = path.resolve(fdTmp, 'dir-as-file')
        fs.mkdirSync(path.resolve(fd, 'report.html'), { recursive: true })
        await assert.rejects(rsab(fd), { message: 'invalid fdTest: must allow writing files' })
        await assert.rejects(genReport(ott, fpOrders, { fpOut: path.resolve(fd, 'report.html') }), { message: 'invalid opt.fpOut: must allow writing files' })
    })

    it('流程入口不輸出至console', async function() {
        let names = ['log', 'info', 'warn', 'error', 'debug']
        let org = names.map((k) => console[k])
        let outs = []
        for (let k of names) {
            console[k] = (...args) => {
                outs.push([k, ...args])
            }
        }
        try {
            await rsab(path.resolve(fdTmp, 'quiet1'))
            await caso(path.resolve(fdTmp, 'quiet2'))
            await genReport(ott, fpOrders, { fpOut: path.resolve(fdTmp, 'quiet3', 'r.html'), withWriteSummary: true })
        }
        finally {
            for (let [i, k] of names.entries()) {
                console[k] = org[i]
            }
        }
        assert.deepEqual(outs, [])
        //鑑別前提: 確有執行並寫檔
        assert.deepEqual(fs.readdirSync(path.resolve(fdTmp, 'quiet1')).sort(), ['orders.json', 'report.html', 'summary.json'])
        assert.deepEqual(fs.readdirSync(path.resolve(fdTmp, 'quiet2')).sort(), ['orders.json', 'report.html', 'summary.json'])
    })

})
