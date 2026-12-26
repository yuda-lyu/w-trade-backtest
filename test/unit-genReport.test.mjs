import assert from 'assert'
import fs from 'fs'
import path from 'path'
import fsWriteJson from 'wsemi/src/fsWriteJson.mjs'
import calcOrders from '../src/calcOrders.mjs'
import genReport from '../src/genReport.mjs'
import ott from '../src/ott.mjs'
import { approx, t00, t16, t20, buildArrOhlc, buildOrders, buildFdTmp, BAD_TIMES, TIME_PAIRS, TIME_MIXED } from './unit-setup.mjs'


//規格來源: src/genReport.mjs
//  genReport(ott, fpOrders, opt): 讀orders.json後calcSummary+genReportCore產出html, 回傳{orders,summary,fpOut};
//    opt.fpOut預設同資料夾report.html, opt.name預設所在資料夾名, opt.uIni預設由首筆已結算單推回(uEquity-uCumuProfitOrLoss),
//    opt.timeOhlcStart/timeOhlcEnd預設由訂單起訖推得, opt.withWriteSummary:true另輸出summary.json


let fdTmp = buildFdTmp('genReport')


describe('genReport', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //writeSettledOrders: 將已結算訂單寫至`${fdTmp}/${fd}/orders.json`並回傳其路徑
    let writeSettledOrders = async (fd) => {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        let fpOrders = path.resolve(fdTmp, fd, 'orders.json')
        fsWriteJson(fpOrders, orders)
        return fpOrders
    }

    it('預設輸出同資料夾report.html, name取所在資料夾名, uIni由首筆已結算單推回', async function() {
        let fpOrders = await writeSettledOrders('gr-default')

        let r = await genReport(ott, fpOrders)

        //fpOut
        assert.strictEqual(r.fpOut, path.resolve(fdTmp, 'gr-default', 'report.html'))
        assert.ok(fs.existsSync(r.fpOut))

        //orders
        assert.strictEqual(r.orders.length, 4)

        //summary, uIni由首筆已結算單推回(1004.9-4.9=1000), 統計區間由訂單起訖推得(t00至未平倉D單之timeStart=t16)
        assert.strictEqual(r.summary.uIni, 1000)
        assert.strictEqual(r.summary.timeOhlcStart, t00)
        assert.strictEqual(r.summary.timeOhlcEnd, t16)
        assert.strictEqual(r.summary.numTrade, 4)
        assert.strictEqual(r.summary.numTradeUnsettled, 1)
        assert.strictEqual(r.summary.rWin, '66.67%')
        assert.ok(approx(r.summary.uEquityFinal, 1006.7), `uEquityFinal=${r.summary.uEquityFinal}`)

        //html已置換name與orders
        let h = fs.readFileSync(r.fpOut, 'utf8')
        assert.ok(h.includes('gr-default'))
        assert.ok(!h.includes('{orders}'))
        assert.ok(!h.includes('{summary}'))
    })

    it('opt指定fpOut/name/uIni/timeOhlcStart/timeOhlcEnd, withWriteSummary另輸出summary.json', async function() {
        let fpOrders = await writeSettledOrders('gr-opt')
        let fpOut = path.resolve(fdTmp, 'gr-opt-out', 'rpt.html')

        let r = await genReport(ott, fpOrders, {
            fpOut,
            name: '指定報表名',
            uIni: 2000,
            timeOhlcStart: t00,
            timeOhlcEnd: t20,
            withWriteSummary: true,
        })

        //fpOut
        assert.strictEqual(r.fpOut, fpOut)
        assert.ok(fs.existsSync(fpOut))
        assert.ok(fs.readFileSync(fpOut, 'utf8').includes('指定報表名'))

        //summary
        assert.strictEqual(r.summary.uIni, 2000)
        assert.strictEqual(r.summary.timeOhlcStart, t00)
        assert.strictEqual(r.summary.timeOhlcEnd, t20)

        //summary.json, 與fpOut同資料夾, 內含name與summary
        let fpSummary = path.resolve(fdTmp, 'gr-opt-out', 'summary.json')
        let stsm = JSON.parse(fs.readFileSync(fpSummary, 'utf8'))
        assert.strictEqual(stsm.name, '指定報表名')
        assert.strictEqual(stsm.summary.numTrade, 4)
        assert.strictEqual(fs.readFileSync(fpSummary, 'utf8'), JSON.stringify({ name: '指定報表名', summary: r.summary }, null, 2)) //縮排, 同closeAndSummaryOrders所寫者
    })

    it('withWriteSummary預設false, 不輸出summary.json', async function() {
        let fpOrders = await writeSettledOrders('gr-nosummary')
        await genReport(ott, fpOrders)
        assert.ok(!fs.existsSync(path.resolve(fdTmp, 'gr-nosummary', 'summary.json')))
    })

    it('opt.timeOhlcStart、opt.timeOhlcEnd: 未給(undefined、null、空字串)由訂單推得, 給了而無效即reject而不改用推得值, 先於讀取orders.json與寫檔', async function() {
        //規格: 規則帳本R-DATE-04
        let fpOrders = await writeSettledOrders('gr-time')
        let fpOut = path.resolve(fdTmp, 'gr-time', 'out.html')
        for (let v of [undefined, null, '']) {
            let r = await genReport(ott, fpOrders, { timeOhlcStart: v, timeOhlcEnd: v })
            assert.strictEqual(r.summary.timeOhlcStart, t00)
            assert.strictEqual(r.summary.timeOhlcEnd, t16)
        }
        for (let [ts, te, days] of TIME_PAIRS) {
            assert.strictEqual((await genReport(ott, fpOrders, { timeOhlcStart: ts, timeOhlcEnd: te })).summary.btDays, days)
        }
        //以內容毀損之orders.json證檢查先於讀取
        let fpBroken = path.resolve(fdTmp, 'gr-time-broken', 'orders.json')
        fs.mkdirSync(path.dirname(fpBroken), { recursive: true })
        fs.writeFileSync(fpBroken, '[{', 'utf8')
        for (let v of [...BAD_TIMES, ' ']) {
            await assert.rejects(genReport(ott, fpBroken, { fpOut, timeOhlcStart: v }), { message: 'invalid opt.timeOhlcStart: must be a time string' })
            await assert.rejects(genReport(ott, fpBroken, { fpOut, timeOhlcEnd: v }), { message: 'invalid opt.timeOhlcEnd: must be a time string' })
        }
        for (let [ts, te] of TIME_MIXED) {
            await assert.rejects(genReport(ott, fpOrders, { fpOut, timeOhlcStart: ts, timeOhlcEnd: te }), { message: 'invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one' })
        }
        assert.strictEqual(fs.existsSync(fpOut), false)
    })

    it('起訖皆明給而一帶一不帶時差時, 先於讀取orders.json即reject; 只明給其一者於推得另一端後reject', async function() {
        //規格: 規則帳本R-DATE-04; 以內容毀損之orders.json證檢查先於讀取
        let msg = { message: 'invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one' }
        let fpBroken = path.resolve(fdTmp, 'gr-mixed-broken', 'orders.json')
        fs.mkdirSync(path.dirname(fpBroken), { recursive: true })
        fs.writeFileSync(fpBroken, '[{', 'utf8')
        for (let [ts, te] of TIME_MIXED) {
            await assert.rejects(genReport(ott, fpBroken, { timeOhlcStart: ts, timeOhlcEnd: te }), msg)
        }
        //對照: 搭配有效者確會讀取(毀損而以他訊息reject)
        await assert.rejects(genReport(ott, fpBroken, { timeOhlcStart: t00, timeOhlcEnd: t20 }), { message: 'invalid fpOrders: must be a JSON file with a non-empty array of orders' })
        await assert.rejects(genReport(ott, fpBroken, { timeOhlcEnd: '2020-01-03T00:00:00Z' }), { message: 'invalid fpOrders: must be a JSON file with a non-empty array of orders' })
        let fpOrders = await writeSettledOrders('gr-mixed')
        await assert.rejects(genReport(ott, fpOrders, { timeOhlcEnd: '2020-01-03T00:00:00Z' }), msg)
        assert.strictEqual(fs.existsSync(path.resolve(fdTmp, 'gr-mixed', 'report.html')), false)
    })

    it('起訖由訂單推得時以時刻比較取最早與最晚者, 不以字串比較; 未平倉者以進場時間計', async function() {
        //規格: 規則帳本R-DATE-05
        let mk = async (fd, times) => {
            let fpOrders = path.resolve(fdTmp, fd, 'orders.json')
            fsWriteJson(fpOrders, times.map(([timeStart, timeEnd], i) => ({ ...buildOrders()[0], timeStart, timeEnd, sid: `s${i}` })))
            let { summary } = await genReport(ott, fpOrders, { uIni: 1000 })
            return [summary.timeOhlcStart, summary.timeOhlcEnd, summary.btDays]
        }
        //'…T02:00:00+14:00'之時刻為前一日12:00Z: 字串較大而時刻較早
        let [a, b, c] = ['2020-01-01T00:00:00Z', '2020-01-03T02:00:00+14:00', '2020-01-03T00:00:00Z']
        assert.deepStrictEqual(await mk('gr-end1', [[a, b], [a, c]]), [a, c, 2]) //修前取b而為1日
        assert.deepStrictEqual(await mk('gr-end2', [[a, c], [a, b]]), [a, c, 2])
        //'…T20:00:00-08:00'之時刻為次日04:00Z: 字串較小而時刻較晚
        let d = '2020-01-01T20:00:00-08:00'
        let e = '2020-01-02T00:00:00Z'
        assert.deepStrictEqual(await mk('gr-start1', [[d, c], [e, c]]), [e, c, 1]) //修前取d
        assert.deepStrictEqual(await mk('gr-start2', [[e, c], [d, c]]), [e, c, 1])
        //未平倉者(timeEnd為空字串)以timeStart計
        assert.deepStrictEqual(await mk('gr-open', [[a, e], [c, '']]), [a, c, 2])
        //同格式者同字串之大小
        assert.deepStrictEqual(await mk('gr-same', [[t16, t20], [t00, t16]]), [t00, t20, 0])
        //timeStart不是字串之訂單不參與起訖之推求, 由訂單之檢測以固定訊息拒絕(不得以其值當成起始時間)
        for (let v of [1577836800000, true]) {
            await assert.rejects(mk('gr-bad', [[v, ''], [a, c]]), { message: 'invalid ordersAll: must be an array of orders with a non-empty timeStart string' })
        }
    })

    it('opt.withWriteSummary為true而opt.fpOut即為summary.json時reject, 先於讀取orders.json與寫檔', async function() {
        //規格: 規則帳本R-OUT-01
        let msg = { message: 'invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true' }
        let fd = path.resolve(fdTmp, 'gr-same-file')
        let fpBroken = path.resolve(fd, 'orders.json')
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(fpBroken, '[{', 'utf8')
        fs.writeFileSync(path.resolve(fd, 'summary.json'), 'OLD', 'utf8')
        let rel = path.relative(process.cwd(), path.resolve(fd, 'summary.json'))
        let sames = [path.resolve(fd, 'summary.json'), rel, `${fd}/x/../summary.json`]
        if (process.platform === 'win32') {
            sames.push(path.resolve(fd, 'SUMMARY.json'), path.resolve(fd, 'Summary.JSON'))
        }
        for (let fpOut of sames) {
            await assert.rejects(genReport(ott, fpBroken, { fpOut, withWriteSummary: true }), msg, fpOut)
        }
        assert.strictEqual(fs.readFileSync(path.resolve(fd, 'summary.json'), 'utf8'), 'OLD')
        //對照: 不輸出summary.json者、或檔名不同者可用
        let fpOrders = await writeSettledOrders('gr-same-file-ok')
        let fdOk = path.dirname(fpOrders)
        await genReport(ott, fpOrders, { fpOut: path.resolve(fdOk, 'summary.json') })
        assert.ok(fs.readFileSync(path.resolve(fdOk, 'summary.json'), 'utf8').includes('<html'))
        await genReport(ott, fpOrders, { fpOut: path.resolve(fdOk, 'summary2.json'), withWriteSummary: true })
        assert.strictEqual(JSON.parse(fs.readFileSync(path.resolve(fdOk, 'summary.json'), 'utf8')).summary.numTrade, 4)
        assert.ok(fs.readFileSync(path.resolve(fdOk, 'summary2.json'), 'utf8').includes('<html'))
    })

    //caseOf, 改變路徑字串內檔名之大小寫(Windows上為同一檔)
    let caseOf = (fp) => path.join(path.dirname(fp), path.basename(fp).toUpperCase())

    //rejectsKeep, 斷言reject且指定檔案之內容不變、資料夾內不多出檔案
    let rejectsKeep = async (fn, message, fp, lb) => {
        let before = fs.readFileSync(fp, 'utf8')
        let fns = fs.readdirSync(path.dirname(fp)).sort()
        await assert.rejects(fn(), { message }, lb)
        assert.strictEqual(fs.readFileSync(fp, 'utf8'), before, lb)
        assert.deepStrictEqual(fs.readdirSync(path.dirname(fp)).sort(), fns, lb)
    }

    it('opt.fpOut(含未給時之預設)即為fpOrders時reject, 以檔案身分判定(同一檔之他種寫法亦然), 先於讀取orders.json與寫檔; 輸入檔不被覆寫', async function() {
        //規格: 規則帳本R-OUT-01
        let msg = 'invalid opt.fpOut: must be a file other than fpOrders'
        let fpOrders = await writeSettledOrders('gr-same-input')
        let fd = path.dirname(fpOrders)
        let fpLink = path.resolve(fd, 'link.json')
        fs.linkSync(fpOrders, fpLink) //硬連結: 路徑不同而為同一檔
        let rel = path.relative(process.cwd(), fpOrders)
        let sames = [fpOrders, rel, `./${rel}`, `${fd}/x/../orders.json`, fpOrders.replace(/\\/g, '/'), fpLink]
        if (process.platform === 'win32') {
            sames.push(caseOf(fpOrders), `\\\\?\\${fpOrders}`)
        }
        for (let a of [fpOrders, rel]) {
            for (let fpOut of sames) {
                for (let withWriteSummary of [false, true]) {
                    await rejectsKeep(() => genReport(ott, a, { fpOut, withWriteSummary }), msg, fpOrders, `${a} ${fpOut}`)
                }
            }
        }
        //輸入檔名為report.html而未給opt.fpOut: 預設位置即為輸入檔
        let fpHtml = path.resolve(fdTmp, 'gr-same-default', 'report.html')
        fs.mkdirSync(path.dirname(fpHtml), { recursive: true })
        fs.copyFileSync(fpOrders, fpHtml)
        for (let opt of [undefined, {}, { fpOut: null }]) {
            await rejectsKeep(() => genReport(ott, fpHtml, opt), msg, fpHtml)
        }
        //先於讀取: 內容毀損者亦以此訊息拒絕
        let fpBroken = path.resolve(fdTmp, 'gr-same-broken', 'orders.json')
        fs.mkdirSync(path.dirname(fpBroken), { recursive: true })
        fs.writeFileSync(fpBroken, '[{', 'utf8')
        await rejectsKeep(() => genReport(ott, fpBroken, { fpOut: fpBroken }), msg, fpBroken)
        //對照: 內容相同之另一檔、同名而不同資料夾者、已存在之他檔皆可用
        let fpCopy = path.resolve(fd, 'copy.json')
        fs.copyFileSync(fpOrders, fpCopy)
        let text = fs.readFileSync(fpOrders, 'utf8')
        for (let fpOut of [fpCopy, path.resolve(fdTmp, 'gr-same-input2', 'orders.json')]) {
            await genReport(ott, fpOrders, { fpOut })
            assert.ok(fs.readFileSync(fpOut, 'utf8').includes('<html'))
            await genReport(ott, fpOrders, { fpOut }) //該檔已存在者亦可再次寫出
        }
        assert.strictEqual(fs.readFileSync(fpOrders, 'utf8'), text)
    })

    it('opt.withWriteSummary為true而所要寫出之summary.json即為fpOrders、或與opt.fpOut為同一檔(硬連結)時reject, 檔案不被覆寫', async function() {
        //規格: 規則帳本R-OUT-01
        let fpOrders = await writeSettledOrders('gr-sum-input')
        let fpSum = path.resolve(fdTmp, 'gr-sum-input2', 'summary.json')
        fs.mkdirSync(path.dirname(fpSum), { recursive: true })
        fs.copyFileSync(fpOrders, fpSum)
        let msg = 'invalid opt.withWriteSummary: must be false when fpOrders is the summary.json in the folder of opt.fpOut'
        let fps = [fpSum, path.relative(process.cwd(), fpSum)]
        if (process.platform === 'win32') {
            fps.push(caseOf(fpSum))
        }
        for (let fp of fps) {
            for (let fpOut of [undefined, path.resolve(path.dirname(fpSum), 'r.html'), `${path.dirname(fpSum)}/x/../r.html`]) {
                await rejectsKeep(() => genReport(ott, fp, { fpOut, withWriteSummary: true }), msg, fpSum, `${fp} ${fpOut}`)
            }
        }
        //對照: 不輸出summary.json者、或報告寫至他處者可用, 輸入檔不變
        let text = fs.readFileSync(fpSum, 'utf8')
        await genReport(ott, fpSum)
        await genReport(ott, fpSum, { fpOut: path.resolve(fdTmp, 'gr-sum-out', 'r.html'), withWriteSummary: true })
        assert.strictEqual(fs.readFileSync(fpSum, 'utf8'), text)
        assert.deepStrictEqual(fs.readdirSync(path.resolve(fdTmp, 'gr-sum-out')).sort(), ['r.html', 'summary.json'])
        //summary.json尚不存在而opt.fpOut只有大小寫不同者(Windows): 無檔案身分可比, 以路徑判定
        if (process.platform === 'win32') {
            let fpNew = path.resolve(fdTmp, 'gr-sum-new', 'SUMMARY.JSON')
            await assert.rejects(genReport(ott, fpOrders, { fpOut: fpNew, withWriteSummary: true }), { message: 'invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true' })
            assert.ok(!fs.existsSync(path.dirname(fpNew)))
        }
        //opt.fpOut為既有summary.json之硬連結
        let fd = path.dirname(fpOrders)
        fs.writeFileSync(path.resolve(fd, 'summary.json'), 'OLD', 'utf8')
        fs.linkSync(path.resolve(fd, 'summary.json'), path.resolve(fd, 'r.html'))
        await rejectsKeep(() => genReport(ott, fpOrders, { fpOut: path.resolve(fd, 'r.html'), withWriteSummary: true }), 'invalid opt.fpOut: must be a file other than summary.json when opt.withWriteSummary is true', path.resolve(fd, 'summary.json'))
    })

    it('opt以getOptReader讀取: 只認自有鍵, 每鍵只讀一次; opt.name給了而不是有效字串時用預設', async function() {
        //規格: 規則帳本R-OPT-03
        let fpOrders = await writeSettledOrders('gr-reader')
        let titleOf = (r) => /<h1[^>]*>\s*([^<]*?)\s*<\/h1>/.exec(fs.readFileSync(r.fpOut, 'utf8'))[1]
        //繼承鍵視為未給(含無效值, 不因此reject)
        let proto = { name: 'P', timeOhlcStart: 'abc', timeOhlcEnd: '2021-01-01', intervalSec: 'x', timeBasis: 'x' }
        let r = await genReport(ott, fpOrders, Object.assign(Object.create(null), {}))
        let ref = { title: titleOf(r), start: r.summary.timeOhlcStart, end: r.summary.timeOhlcEnd, btDays: r.summary.btDays }
        assert.deepStrictEqual(ref, { title: 'gr-reader', start: t00, end: t16, btDays: 0 })
        try {
            for (let k of Object.keys(proto)) {
                // eslint-disable-next-line no-extend-native -- 僅本案暫時加入, 於finally刪除
                Object.defineProperty(Object.prototype, k, { value: proto[k], configurable: true, writable: true, enumerable: false })
            }
            r = await genReport(ott, fpOrders, {})
        }
        finally {
            for (let k of Object.keys(proto)) {
                delete Object.prototype[k]
            }
        }
        assert.deepStrictEqual({ title: titleOf(r), start: r.summary.timeOhlcStart, end: r.summary.timeOhlcEnd, btDays: r.summary.btDays }, ref)
        for (let name of ['', 5, null, undefined, {}]) {
            assert.strictEqual(titleOf(await genReport(ott, fpOrders, { name })), 'gr-reader')
        }
        //每鍵只讀一次(檢測之值即使用之值)
        let nRead = {}
        let vals = { name: '指定', timeOhlcStart: t00, timeOhlcEnd: t20, intervalSec: 14400, timeBasis: 'span', uIni: '2000', withWriteSummary: false }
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
        r = await genReport(ott, fpOrders, opt)
        assert.deepStrictEqual(nRead, Object.fromEntries(Object.keys(vals).map((k) => [k, 1])))
        assert.deepStrictEqual([titleOf(r), r.summary.uIni, r.summary.btDays], ['指定', 2000, 1]) //span: t00至t20之收盤為1日
        //opt給了而非一般物件
        for (let v of [[], 'x', 5, () => 1]) {
            await assert.rejects(genReport(ott, fpOrders, v), { message: 'invalid opt: must be a readable object' })
        }
    })

    it('fpOrders非有效字串時reject', async function() {
        await assert.rejects(genReport(ott, ''), { message: `invalid fpOrders: must be a non-empty string` })
    })

    it('fpOrders非檔案時reject', async function() {
        let fp = path.resolve(fdTmp, 'gr-none', 'orders.json')
        await assert.rejects(genReport(ott, fp), { message: `invalid fpOrders: must be an existing file` })
    })

    it('orders.json內容非有效陣列時reject', async function() {
        let fp = path.resolve(fdTmp, 'gr-invalid', 'orders.json')
        fsWriteJson(fp, [])
        await assert.rejects(genReport(ott, fp), { message: `invalid fpOrders: must be a JSON file with a non-empty array of orders` })
    })

})
