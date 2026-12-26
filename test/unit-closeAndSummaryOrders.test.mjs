import assert from 'assert'
import fs from 'fs'
import path from 'path'
import closeAndSummaryOrders from '../src/closeAndSummaryOrders.mjs'
import ott from '../src/ott.mjs'
import { t00, t04, t20, buildArrOhlc, buildOrder, buildFdTmp } from './unit-setup.mjs'


//規格來源: src/closeAndSummaryOrders.mjs
//  closeAndSummaryOrders(ott, fdOhlc, fdParam, uIni, timeOhlcStart, timeOhlcEnd, keyOhlc, ordersSubmit, fdTest, opt):
//    以w-data-tdprovide讀取fdOhlc/fdParam數據, 結算ordersSubmit並輸出orders.json/summary.json/report.html至fdTest


let fdTmp = buildFdTmp('closeAndSummaryOrders')


describe('closeAndSummaryOrders', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('以w-data-tdprovide讀取數據結算訂單, 輸出orders.json/summary.json/report.html', async function() {
        //fixtures: fdOhlc放btc.json, fdParam為空資料夾
        let fdOhlc = path.resolve(fdTmp, 'data-ohlc')
        let fdParam = path.resolve(fdTmp, 'data-param')
        let fdTest = path.resolve(fdTmp, 'result')
        fs.mkdirSync(fdOhlc, { recursive: true })
        fs.mkdirSync(fdParam, { recursive: true })
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')

        //ordersSubmit: A單(止盈於t04)
        let ordersSubmit = [buildOrder('long', t00, 100, 105, 97)]

        await closeAndSummaryOrders(ott, fdOhlc, fdParam, 1000, t00, t20, 'btc', ordersSubmit, fdTest)

        //orders.json
        let orders = JSON.parse(fs.readFileSync(path.resolve(fdTest, 'orders.json'), 'utf8'))
        assert.strictEqual(orders.length, 1)
        assert.strictEqual(orders[0].timeEnd, t04)
        assert.strictEqual(orders[0].modeResult, 'profit')

        //summary.json
        let stsm = JSON.parse(fs.readFileSync(path.resolve(fdTest, 'summary.json'), 'utf8'))
        assert.strictEqual(stsm.name, '全部策略')
        assert.strictEqual(stsm.summary.numTrade, 1)
        assert.strictEqual(stsm.summary.rWin, '100.00%')

        //report.html
        assert.ok(fs.existsSync(path.resolve(fdTest, 'report.html')))
    })

    it('fdOhlc、fdParam、keyOhlc、ordersSubmit無效時reject, 訊息固定且不含輸入值, 且不寫檔', async function() {
        //規格: 跨套件規格V19、V20
        let fdData = path.resolve(fdTmp, 'bad')
        fs.mkdirSync(fdData, { recursive: true })
        let fdTest = path.resolve(fdTmp, 'bad-result')
        let none = path.resolve(fdTmp, 'none')
        let run = (p) => {
            let o = { fdOhlc: fdData, fdParam: fdData, keyOhlc: 'btc', ordersSubmit: [buildOrder('long', t00, 100, 105, 97)], ...p }
            return closeAndSummaryOrders(ott, o.fdOhlc, o.fdParam, 1000, t00, t20, o.keyOhlc, o.ordersSubmit, fdTest)
        }
        await assert.rejects(run({ fdOhlc: none }), { message: 'invalid fdOhlc: must be an existing folder' })
        await assert.rejects(run({ fdParam: none }), { message: 'invalid fdParam: must be an existing folder' })
        for (let v of ['', 5, undefined]) {
            await assert.rejects(run({ keyOhlc: v }), { message: 'invalid keyOhlc: must be a non-empty string' })
        }
        for (let v of ['SECRET', {}, null]) {
            await assert.rejects(run({ ordersSubmit: v }), { message: 'invalid ordersSubmit: must be an array' })
        }
        assert.strictEqual(fs.existsSync(fdTest), false)
    })

    it('任一單之mode非long或short、priceStart非正數時reject, 先於讀取數據、改寫訂單與寫檔; 訊息以ordersSubmit指明', async function() {
        //規格: 規則帳本R-COND-01、R-MISS-02; 以毀損之數據檔證檢查先於讀取數據
        let fdData = path.resolve(fdTmp, 'bad-order')
        fs.mkdirSync(fdData, { recursive: true })
        fs.writeFileSync(path.resolve(fdData, 'btc.json'), '[{', 'utf8')
        let fdTest = path.resolve(fdTmp, 'bad-order-result')
        let run = (os) => closeAndSummaryOrders(ott, fdData, fdData, 1000, t00, t20, 'btc', os, fdTest)
        let good = () => buildOrder('long', t00, 100, 105, 97)
        let cases = [
            [{ mode: 'Long' }, `invalid ordersSubmit[1].mode: must be one of 'long', 'short'`],
            [{ mode: undefined }, `invalid ordersSubmit[1].mode: must be one of 'long', 'short'`],
            [{ priceStart: 0 }, 'invalid ordersSubmit[1].priceStart: must be a positive number'],
            [{ priceStart: '-3' }, 'invalid ordersSubmit[1].priceStart: must be a positive number'],
        ]
        for (let [p, message] of cases) {
            let os = [good(), { ...good(), ...p }]
            let snap = structuredClone(os)
            await assert.rejects(run(os), { message })
            assert.deepStrictEqual(os, snap)
        }
        //對照: 各單皆有效者確會讀取數據(毀損而以他訊息reject)
        await assert.rejects(run([good(), good()]), (err) => !err.message.includes('ordersSubmit'))
        assert.strictEqual(fs.existsSync(fdTest), false)
    })

    it('沒有任何訂單時照常輸出三檔', async function() {
        //規格: 規則帳本R-OUT-08(零筆訂單之報告須能完整呈現)
        let fdData = path.resolve(fdTmp, 'none')
        fs.mkdirSync(fdData, { recursive: true })
        fs.writeFileSync(path.resolve(fdData, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        let fdTest = path.resolve(fdTmp, 'none-result')
        await closeAndSummaryOrders(ott, fdData, fdData, 1000, t00, t20, 'btc', [], fdTest)
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.resolve(fdTest, 'orders.json'), 'utf8')), [])
        assert.strictEqual(JSON.parse(fs.readFileSync(path.resolve(fdTest, 'summary.json'), 'utf8')).summary.numTrade, 0)
        assert.ok(fs.readFileSync(path.resolve(fdTest, 'report.html'), 'utf8').includes('let orders = []'))
    })

    it('fdTest與其他參數同時無效時先報fdTest: 先於opt之檢查、區間檢查與讀取數據', async function() {
        //規格: 規則帳本R-OUT-01(寫入目標先於讀取數據檢查)
        let fdData = path.resolve(fdTmp, 'order')
        fs.mkdirSync(fdData, { recursive: true })
        fs.writeFileSync(path.resolve(fdData, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        fs.writeFileSync(path.resolve(fdData, 'broken.json'), '[{', 'utf8')
        let fdOk = path.resolve(fdTmp, 'order-result')
        let run = (fdTest, p) => {
            let o = { timeOhlcEnd: t20, keyOhlc: 'btc', opt: {}, ...p }
            return closeAndSummaryOrders(ott, fdData, fdData, 1000, t00, o.timeOhlcEnd, o.keyOhlc, [buildOrder('long', t00, 100, 105, 97)], fdTest, o.opt)
        }
        let others = [
            { opt: { intervalSec: 7 } }, //opt無效
            { opt: { timeBasis: 'span' } }, //opt互相矛盾
            { timeOhlcEnd: '2020-01-01T01:00:00' }, //區間不合
            { keyOhlc: 'broken' }, //數據無法讀取
        ]
        for (let [i, p] of others.entries()) {
            for (let fdTest of ['', undefined, 5]) {
                await assert.rejects(run(fdTest, p), { message: 'invalid fdTest: must be a non-empty string' }, `others[${i}]`)
            }
            //對照: fdTest有效時確會因該參數reject, 且訊息不是fdTest之訊息
            await assert.rejects(run(fdOk, p), (err) => !err.message.startsWith('invalid fdTest'), `others[${i}]`)
        }
        assert.strictEqual(fs.existsSync(fdOk), false)
    })

})
