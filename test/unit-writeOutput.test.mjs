import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { writeText, toJson, isSameFile } from '../src/writeOutput.mjs'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import genReport from '../src/genReport.mjs'
import genReportCore from '../src/genReportCore.mjs'
import runStrategiesAndBacktest from '../src/runStrategiesAndBacktest.mjs'
import calcOrders from '../src/calcOrders.mjs'
import ott from '../src/ott.mjs'
import { t00, t20, buildArrOhlc, buildArrSig, buildOrders, buildStrategy, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-OUT-01、R-OUT-02(跨套件規格〈輸入參數之檢測機制〉K2、§11之寫入目標、V19、V20), src/writeOutput.mjs(內部用, 不入聚合入口)
//  R-OUT-01: 寫入目標(fdTest、fpOut、opt.fpOut、fpJson)於入口以wsemi chkPath檢查, 給了而無效即拒收而不改用預設位置, 先於讀取數據、任何策略之執行與寫檔; 選配者(opt.fpOut)未給(undefined或null)才用預設;
//    寫入目標即為本次讀入之檔(數據檔、報告模板; genReport之fpOrders見unit-genReport)者亦於讀取與寫檔之前拒收, 以檔案身分判斷, 輸入檔之內容不變; 寫多個檔者先檢查完全部目標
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

    //mkFds, 於`${fdTmp}/${name}`建立數據資料夾(ohlc與param為各夾內之序列名)與輸出資料夾
    let mkFds = (name, ohlc, param) => {
        let r = {}
        for (let [k, keys, arr] of [['fdOhlc', ohlc, buildArrOhlc()], ['fdParam', param, buildArrSig()], ['fdOut', [], []]]) {
            r[k] = path.resolve(fdTmp, name, k)
            fs.mkdirSync(r[k], { recursive: true })
            for (let key of keys) {
                fs.writeFileSync(path.resolve(r[k], `${key}.json`), JSON.stringify(arr), 'utf8')
            }
        }
        return r
    }

    //snap, 各資料夾第1層之檔名與內容
    let snap = (fds) => Object.values(fds).map((fd) => fs.readdirSync(fd, { withFileTypes: true }).filter((v) => v.isFile()).map((v) => [v.name, fs.readFileSync(path.resolve(fd, v.name), 'utf8')]))

    //rejectsKeep, 斷言拒收且各資料夾之檔名與內容皆不變(輸入檔不被覆寫, 其他輸出檔亦未寫出)
    let rejectsKeep = async (fn, message, fds, lb) => {
        let before = snap(fds)
        await assert.rejects(async () => fn(), { message }, lb)
        assert.deepEqual(snap(fds), before, lb)
    }

    //spells, 同一路徑之各種寫法(Windows上含大小寫不同者)
    let spells = (fp) => {
        let rel = path.relative(process.cwd(), fp)
        let rs = [fp, rel, `./${rel}`, `${path.dirname(fp)}/x/../${path.basename(fp)}`, fp.replace(/\\/g, '/')]
        return process.platform === 'win32' ? [...rs, path.join(path.dirname(fp), path.basename(fp).toUpperCase())] : rs
    }

    //TESTS, 以w-data-tdprovide讀取兩資料夾全部json檔而寫至fdTest之兩個入口; key為K線之序列名
    let TESTS = {
        runStrategiesAndBacktest: (f, key, fdTest, opt) => runStrategiesAndBacktest(ott, f.fdOhlc, f.fdParam, [{ ...strategies[0], keyOhlc: key }], t00, t20, fdTest, opt),
        closeAndSummaryOrders: (f, key, fdTest, opt) => closeAndSummaryOrders(ott, f.fdOhlc, f.fdParam, 1000, t00, t20, key, buildOrders(), fdTest, opt),
    }
    let msgFdTest = (fn, fd) => `invalid fdTest: must be a folder where ${fn} is a file other than the data files in ${fd}`

    for (let [name, run] of Object.entries(TESTS)) {

        it(`R-OUT-01 ${name}: 輸出檔即為本次讀入之數據檔時reject, 先於讀取與寫檔; 數據檔與其他輸出檔皆不寫`, async function() {
            //同名: 兩資料夾 × 兩種輸出檔, 該序列為本次所用者與未用到者(兩資料夾之全部json檔皆會讀入)
            for (let [i, [ohlc, param, key]] of [[['orders'], ['sig'], 'orders'], [['summary'], ['sig'], 'summary'], [['btc', 'orders'], ['sig'], 'btc'], [['btc', 'summary'], ['sig'], 'btc'], [['btc'], ['sig', 'orders'], 'btc'], [['btc'], ['sig', 'summary'], 'btc']].entries()) {
                let f = mkFds(`same-${name}-${i}`, ohlc, param)
                let nameFd = [...ohlc].some((v) => v !== 'btc') ? 'fdOhlc' : 'fdParam'
                let k = [...ohlc, ...param].find((v) => v === 'orders' || v === 'summary')
                let kw = k === 'orders' ? 'writeOrders' : 'writeSummary'
                for (let fdTest of spells(f[nameFd])) {
                    for (let opt of [undefined, { ...OPT_NONE, [kw]: true }]) {
                        await rejectsKeep(() => run(f, key, fdTest, opt), msgFdTest(`${k}.json`, nameFd), f, `${i} ${fdTest}`)
                    }
                }
                //對照: 不寫該檔者可用, 數據檔不變
                let fp = path.resolve(f[nameFd], `${k}.json`)
                let text = fs.readFileSync(fp, 'utf8')
                await run(f, key, f[nameFd], { ...OPT_NONE, writeReport: true })
                assert.equal(fs.readFileSync(fp, 'utf8'), text)
                assert.ok(fs.existsSync(path.resolve(f[nameFd], 'report.html')))
                await run(f, key, f[nameFd], { ...OPT_NONE, writeReport: true }) //既有之report.html不是數據檔, 可再次寫出
            }
            //同一檔而路徑不同(硬連結): 三個輸出檔
            for (let [fn, kw] of [['orders.json', 'writeOrders'], ['summary.json', 'writeSummary'], ['report.html', 'writeReport']]) {
                let f = mkFds(`link-${name}-${kw}`, ['btc'], ['sig'])
                fs.linkSync(path.resolve(f.fdParam, 'sig.json'), path.resolve(f.fdOut, fn))
                await rejectsKeep(() => run(f, 'btc', f.fdOut), msgFdTest(fn, 'fdParam'), f, fn)
                await run(f, 'btc', f.fdOut, { [kw]: false })
                assert.deepEqual(JSON.parse(fs.readFileSync(path.resolve(f.fdParam, 'sig.json'), 'utf8')), buildArrSig())
            }
            //先於讀取: 另有內容毀損之數據檔者亦以此訊息拒絕
            let f = mkFds(`broken-${name}`, ['btc', 'orders'], ['sig'])
            fs.writeFileSync(path.resolve(f.fdOhlc, 'broken.json'), '[{', 'utf8')
            await rejectsKeep(() => run(f, 'btc', f.fdOhlc), msgFdTest('orders.json', 'fdOhlc'), f)
        })

        it(`R-OUT-01 ${name}: 輸出檔不是本次讀入之檔者照常寫出`, async function() {
            let isOut = (fd) => {
                assert.ok(JSON.parse(fs.readFileSync(path.resolve(fd, 'orders.json'), 'utf8')).every((o) => o.mode === 'long' || o.mode === 'short'))
                assert.equal(JSON.parse(fs.readFileSync(path.resolve(fd, 'summary.json'), 'utf8')).name, '全部策略')
                assert.ok(fs.readFileSync(path.resolve(fd, 'report.html'), 'utf8').includes('<html'))
            }
            //內容與數據檔相同之另一檔; 再次執行(輸出檔已存在)
            let f = mkFds(`ok-${name}`, ['btc'], ['sig'])
            fs.copyFileSync(path.resolve(f.fdOhlc, 'btc.json'), path.resolve(f.fdOut, 'orders.json'))
            let before = snap({ a: f.fdOhlc, b: f.fdParam })
            for (let i = 0; i < 2; i++) {
                await run(f, 'btc', f.fdOut)
                isOut(f.fdOut)
            }
            //數據資料夾之子資料夾(只讀第1層, 其內之json檔不是數據檔)
            let fdSub = path.resolve(f.fdOhlc, 'result')
            for (let i = 0; i < 2; i++) {
                await run(f, 'btc', fdSub)
                isOut(fdSub)
            }
            assert.deepEqual(snap({ a: f.fdOhlc, b: f.fdParam }), before)
            //數據資料夾本身而第1層沒有同名之檔(子資料夾內有): 照常寫出且數據檔不變; 所寫出之json檔於下次即為數據檔, 故再次執行時拒收
            await run(f, 'btc', f.fdOhlc)
            isOut(f.fdOhlc)
            assert.deepEqual(JSON.parse(fs.readFileSync(path.resolve(f.fdOhlc, 'btc.json'), 'utf8')), buildArrOhlc())
            await rejectsKeep(() => run(f, 'btc', f.fdOhlc), msgFdTest('orders.json', 'fdOhlc'), f)
            //三個輸出檔彼此為同一檔(硬連結): 檔名固定相異, 寫檔為取代檔名而不改寫原檔, 各檔之內容互不影響
            let f2 = mkFds(`ok-link-${name}`, ['btc'], ['sig'])
            fs.writeFileSync(path.resolve(f2.fdOut, 'orders.json'), 'OLD', 'utf8')
            fs.linkSync(path.resolve(f2.fdOut, 'orders.json'), path.resolve(f2.fdOut, 'summary.json'))
            fs.linkSync(path.resolve(f2.fdOut, 'orders.json'), path.resolve(f2.fdOut, 'report.html'))
            await run(f2, 'btc', f2.fdOut)
            isOut(f2.fdOut)
        })

    }

    it('R-OUT-01 buildKLinesTpSl之fpJson: 即為兩資料夾內opt.keyOhlc之數據檔時reject, 先於讀取與寫檔, 數據檔不變; 其他檔照常寫出', async function() {
        let message = 'invalid fpJson: must be a file other than the data file of opt.keyOhlc'
        //[fdOhlc之序列, fdParam之序列]: 只在其一者, 指向另一資料夾之同名檔亦拒(該檔尚不存在, 寫出後下次即改讀該檔)
        for (let [i, [ohlc, param]] of [[['btc'], []], [[], ['btc']], [['btc'], ['btc']]].entries()) {
            let f = mkFds(`bk-${i}`, ohlc, param)
            for (let fd of [f.fdOhlc, f.fdParam]) {
                for (let fpJson of spells(path.resolve(fd, 'btc.json'))) {
                    await rejectsKeep(() => buildKLinesTpSl(f.fdOhlc, f.fdParam, fpJson, optBuild), message, f, `${i} ${fpJson}`)
                }
            }
        }
        //硬連結
        for (let k of ['fdOhlc', 'fdParam']) {
            let f = mkFds(`bk-link-${k}`, ['btc'], ['btc'])
            fs.linkSync(path.resolve(f[k], 'btc.json'), path.resolve(f.fdOut, 'x.json'))
            await rejectsKeep(() => buildKLinesTpSl(f.fdOhlc, f.fdParam, path.resolve(f.fdOut, 'x.json'), optBuild), message, f, k)
        }
        //先於讀取: 內容毀損者亦以此訊息拒絕
        let f = mkFds('bk-broken', ['btc', 'eth'], [])
        fs.writeFileSync(path.resolve(f.fdOhlc, 'btc.json'), '[{', 'utf8')
        await rejectsKeep(() => buildKLinesTpSl(f.fdOhlc, f.fdParam, path.resolve(f.fdOhlc, 'btc.json'), optBuild), message, f)
        //對照: 內容相同之另一檔、數據資料夾內之其他檔(含前次之快取檔)可用, 數據檔不變
        let f2 = mkFds('bk-ok', ['btc'], [])
        let text = fs.readFileSync(path.resolve(f2.fdOhlc, 'btc.json'), 'utf8')
        fs.copyFileSync(path.resolve(f2.fdOhlc, 'btc.json'), path.resolve(f2.fdOut, 'btc.json'))
        for (let fpJson of [path.resolve(f2.fdOut, 'btc.json'), path.resolve(f2.fdOhlc, 'kltpsl.json')]) {
            for (let i = 0; i < 2; i++) {
                let r = await buildKLinesTpSl(f2.fdOhlc, f2.fdParam, fpJson, optBuild)
                assert.equal(r.meta.nBars, 6)
                assert.deepEqual(JSON.parse(fs.readFileSync(fpJson, 'utf8')), r)
            }
        }
        assert.equal(fs.readFileSync(path.resolve(f2.fdOhlc, 'btc.json'), 'utf8'), text)
    })

    it('R-OUT-01 isSameFile: 檔案尚不存在者以上層為同一資料夾且檔名相同判定; 皆以解析後之絕對路徑(即寫檔所用者)比對', function() {
        let fd = path.resolve(fdTmp, 'same-file')
        let [real, other, lk] = ['real', 'other', 'lk'].map((v) => path.resolve(fd, v))
        fs.mkdirSync(path.resolve(real, 'sub'), { recursive: true })
        fs.mkdirSync(other)
        fs.symlinkSync(real, lk, 'junction') //目錄連結, 指向本測試之暫存夾
        fs.writeFileSync(path.resolve(real, 'a.json'), 'A', 'utf8')
        fs.writeFileSync(path.resolve(other, 'a.json'), 'A', 'utf8')
        let same = (a, b, r, lb) => {
            for (let [x, y] of [[a, b], [b, a], [path.relative(process.cwd(), a), b]]) {
                assert.equal(isSameFile(x, y), r, `${lb}: ${x} ${y}`)
            }
        }
        same(path.join(lk, 'a.json'), path.join(real, 'a.json'), true, '皆存在')
        same(path.join(lk, 'none.json'), path.join(real, 'none.json'), true, '皆不存在')
        same(path.join(lk, 'NONE.json'), path.join(real, 'none.json'), process.platform === 'win32', '檔名大小寫不同')
        same(path.join(lk, 'none.json'), path.join(real, 'none2.json'), false, '檔名不同')
        same(path.join(lk, 'none.json'), path.join(real, 'a.json'), false, '檔名不同而其一存在')
        same(path.join(lk, 'none.json'), path.join(other, 'none.json'), false, '資料夾不同')
        same(path.join(lk, 'a.json'), path.join(other, 'a.json'), false, '資料夾不同而內容相同')
        same(path.join(lk, 'none', 'a.json'), path.join(real, 'none', 'b.json'), false, '上層不存在')

        //經連結之資料夾再接'..': 系統依連結之目標取上層者(非Windows)為real/a.json, 寫檔所用者為解析後之same-file/a.json
        let lkSub = path.resolve(fd, 'lksub')
        fs.symlinkSync(path.resolve(real, 'sub'), lkSub, 'junction')
        fs.writeFileSync(path.resolve(fd, 'a.json'), 'A', 'utf8')
        let up = `${lkSub}/../a.json`
        assert.equal(isSameFile(up, path.join(real, 'a.json')), false)
        assert.equal(isSameFile(up, path.resolve(fd, 'a.json')), true)

        //交給檔案系統者皆為解析後之絕對路徑
        let raws = [`${lk}/../lk/./a.json`, path.relative(process.cwd(), path.join(other, 'a.json'))]
        let got = []
        let st = fs.statSync
        fs.statSync = (fp, ...args) => {
            got.push(fp)
            return st(fp, ...args)
        }
        try {
            assert.equal(isSameFile(...raws), false)
        }
        finally {
            fs.statSync = st
        }
        assert.ok(got.length >= 2 && got.every((v) => v === path.resolve(v)), got.join())
        assert.ok(raws.every((v) => got.includes(path.resolve(v))), got.join())
    })

    it('R-OUT-01 buildKLinesTpSl之fpJson: 經目錄連結指向資料夾內尚不存在之opt.keyOhlc數據檔者亦reject', async function() {
        let f = mkFds('bk-junction', ['btc'], [])
        for (let k of ['fdOhlc', 'fdParam']) {
            let lk = path.resolve(fdTmp, 'bk-junction', `lk-${k}`)
            fs.symlinkSync(f[k], lk, 'junction')
            for (let fpJson of spells(path.resolve(lk, 'btc.json'))) {
                await rejectsKeep(() => buildKLinesTpSl(f.fdOhlc, f.fdParam, fpJson, optBuild), 'invalid fpJson: must be a file other than the data file of opt.keyOhlc', f, fpJson)
            }
        }
        //對照: 經連結指向其他檔者照常寫出
        await buildKLinesTpSl(f.fdOhlc, f.fdParam, path.resolve(fdTmp, 'bk-junction', 'lk-fdParam', 'kltpsl.json'), optBuild)
        assert.equal(JSON.parse(fs.readFileSync(path.resolve(f.fdParam, 'kltpsl.json'), 'utf8')).meta.nBars, 6)
    })

    it('R-OUT-01 各寫檔入口: 輸出路徑於檢查時即解析, 執行中工作目錄改變者仍寫至原位置', async function() {
        let fdBase = path.resolve(fdTmp, 'cwd')
        let fdCwd = path.resolve(fdBase, 'moved') //執行中改至此
        fs.mkdirSync(fdCwd, { recursive: true })
        let cwd = process.cwd()
        let rel = (...v) => path.relative(cwd, path.resolve(fdBase, ...v))

        //run, 以相對路徑呼叫, 於其第1個等待點改變工作目錄, 完成後還原
        let run = async (fn) => {
            try {
                let pm = fn()
                process.chdir(fdCwd)
                return await pm
            }
            finally {
                process.chdir(cwd)
            }
        }
        //同步者於序列化時改變工作目錄
        let evil = {
            toJSON: () => {
                process.chdir(fdCwd)
                return {}
            },
        }
        let THREE = ['orders.json', 'report.html', 'summary.json']
        let entries = {
            runStrategiesAndBacktest: [() => rsab(rel('a')), 'a', THREE],
            closeAndSummaryOrders: [() => caso(rel('b')), 'b', THREE],
            buildKLinesTpSl: [() => buildKLinesTpSl(fdOhlc, fdParam, rel('c', 'c.json'), optBuild), 'c', ['c.json']],
            genReport: [() => genReport(ott, fpOrders, { fpOut: rel('d', 'd.html'), withWriteSummary: true }), 'd', ['d.html', 'summary.json']],
            genReportCore: [() => genReportCore({ name: 'x', orders: [], summary: evil }, rel('e', 'e.html')), 'e', ['e.html']],
        }
        for (let [name, [fn, sub, fns]] of Object.entries(entries)) {
            let r = await run(fn)
            assert.deepEqual(fs.readdirSync(path.resolve(fdBase, sub)).sort(), fns, name)
            assert.deepEqual(fs.readdirSync(fdCwd), [], name)
            if (name === 'genReport') {
                assert.equal(r.fpOut, rel('d', 'd.html')) //回傳所給之寫法
            }
        }
        assert.equal(process.cwd(), cwd)
    })

    it('R-OUT-01 genReportCore之fpOut、genReport之opt.fpOut: 即為本套件之報告模板時拒收, 模板不被覆寫', async function() {
        //模板為src內.mjs以外之各檔, 每次產生報告時讀取; 以硬連結指向(檢查失效時只取代連結, 不致毀損模板)
        let fns = fs.readdirSync('./src').filter((v) => !v.endsWith('.mjs'))
        assert.deepEqual(fns.sort(), ['renderOrdersTable.js', 'renderOrdersTimeline.js', 'renderProfitPlot.js', 'renderSummary.js', 'tmp.html'])
        let f = mkFds('template', [], [])
        for (let fn of fns) {
            fs.linkSync(path.resolve('./src', fn), path.resolve(f.fdOut, fn))
        }
        for (let fn of fns) {
            let fpOut = path.resolve(f.fdOut, fn)
            await rejectsKeep(() => genReportCore({ name: 'x', orders: [], summary: {} }, fpOut), 'invalid fpOut: must be a file other than the template files of w-trade-backtest', f, fn)
            await rejectsKeep(() => genReport(ott, fpOrders, { fpOut, withWriteSummary: true }), 'invalid opt.fpOut: must be a file other than the template files of w-trade-backtest', f, fn)
        }
        //對照: 同名之另一檔可用
        let fpOut = path.resolve(f.fdOut, 'sub', 'tmp.html')
        genReportCore({ name: 'x', orders: [], summary: {} }, fpOut)
        await genReport(ott, fpOrders, { fpOut })
        assert.ok(fs.readFileSync(fpOut, 'utf8').includes('<html'))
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
