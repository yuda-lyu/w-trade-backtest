import assert from 'assert'
import fs from 'fs'
import path from 'path'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import calcOrders from '../src/calcOrders.mjs'
import loadKLinesTpSl from '../src/loadKLinesTpSl.mjs'
import { approx, t00, t04, t08, t12, t16, t20, buildArrOhlc, buildOrder, buildFdTmp } from './unit-setup.mjs'


//規格來源: src/loadKLinesTpSl.mjs
//  loadKLinesTpSl(fpJson): 載入快取回傳{meta,bars,ordersFromBars}, ordersFromBars(mode,tpsl,entryTimes,opt)依快取重建訂單陣列,
//    opt含uTrade/uIni/rFee/maxExitTime/skipSort, 盈虧與累計欄位公式對齊calcOrders, 未結單各盈虧欄位留空


let fdTmp = buildFdTmp('loadKLinesTpSl')


describe('loadKLinesTpSl', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //buildCache: 產一份long/short各tpsl=5之快取檔, 回傳其路徑
    let buildCache = async (fd) => {
        let fdOhlc = path.resolve(fdTmp, fd, 'data-ohlc')
        let fdParam = path.resolve(fdTmp, fd, 'data-param')
        fs.mkdirSync(fdOhlc, { recursive: true })
        fs.mkdirSync(fdParam, { recursive: true })
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        let fpJson = path.resolve(fdTmp, fd, 'kltpsl.json')
        await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long', 'short'] })
        return fpJson
    }

    it('回傳meta與bars, ordersFromBars重建已結單各欄位與累計值', async function() {
        let fpJson = await buildCache('lkts-basic')
        let r = loadKLinesTpSl(fpJson)

        //meta與bars
        assert.strictEqual(r.meta.nBars, 6)
        assert.strictEqual(r.bars[t00].close, 100)

        //ordersFromBars, t00與t16皆止盈
        let orders = r.ordersFromBars('long', 5, [t00, t16], { uTrade: 100, uIni: 1000 })
        assert.strictEqual(orders.length, 2)

        let o0 = orders[0]
        assert.strictEqual(o0.mode, 'long')
        assert.strictEqual(o0.timeStart, t00)
        assert.strictEqual(o0.priceStart, 100)
        assert.strictEqual(o0.priceTakeProfit, 105) //(1+0.05)*100
        assert.strictEqual(o0.priceStopLoss, 95) //(1-0.05)*100
        assert.strictEqual(o0.timeEnd, t04)
        assert.strictEqual(o0.priceEnd, 105)
        assert.strictEqual(o0.modeResult, 'profit')
        assert.strictEqual(o0.uFee, 0.05) //rFee=0.0005, uTrade=100
        assert.ok(approx(o0.uProfitOrLoss, 4.9), `uProfitOrLoss=${o0.uProfitOrLoss}`) //100*(105/100)-100-2*0.05
        assert.ok(approx(o0.rProfitOrLoss, 0.049), `rProfitOrLoss=${o0.rProfitOrLoss}`)
        assert.ok(approx(o0.uEquity, 1004.9), `uEquity=${o0.uEquity}`)
        assert.strictEqual(o0.rCumuProfitOrLoss, '0.49%')

        //累計跨單累加
        let o1 = orders[1]
        assert.strictEqual(o1.timeStart, t16)
        assert.strictEqual(o1.timeEnd, t20)
        assert.ok(approx(o1.uCumuProfitOrLoss, 9.8), `uCumuProfitOrLoss=${o1.uCumuProfitOrLoss}`)
        assert.ok(approx(o1.uEquity, 1009.8), `uEquity=${o1.uEquity}`)
        assert.strictEqual(o1.rCumuProfitOrLoss, '0.98%')
    })

    it('未結單各盈虧欄位留空, 且不影響其後已結單累計', async function() {
        let fpJson = await buildCache('lkts-unsettled')
        let r = loadKLinesTpSl(fpJson)

        //t12為未結(win=-1)
        let orders = r.ordersFromBars('long', 5, [t00, t12], { uTrade: 100, uIni: 1000 })
        let o1 = orders[1]
        assert.strictEqual(o1.timeStart, t12)
        assert.strictEqual(o1.timeEnd, '')
        assert.strictEqual(o1.priceEnd, '')
        assert.strictEqual(o1.modeResult, '')
        assert.strictEqual(o1.uProfitOrLoss, '')
        assert.strictEqual(o1.uEquity, '')
    })

    it('entryTimes未排序時自動升序, skipSort:true則維持原順序', async function() {
        let fpJson = await buildCache('lkts-sort')
        let r = loadKLinesTpSl(fpJson)

        let orders = r.ordersFromBars('long', 5, [t16, t00], { uTrade: 100, uIni: 1000 })
        assert.deepStrictEqual(orders.map((o) => o.timeStart), [t00, t16])

        let ordersSkip = r.ordersFromBars('long', 5, [t16, t00], { uTrade: 100, uIni: 1000, skipSort: true })
        assert.deepStrictEqual(ordersSkip.map((o) => o.timeStart), [t16, t00])
    })

    it('maxExitTime時出場時間大於等於它之單視為未平倉', async function() {
        let fpJson = await buildCache('lkts-maxexit')
        let r = loadKLinesTpSl(fpJson)

        //t00單出場於t04, maxExitTime給t04則視為未平倉
        let orders = r.ordersFromBars('long', 5, [t00], { uTrade: 100, uIni: 1000, maxExitTime: t04 })
        assert.strictEqual(orders[0].timeEnd, '')
        assert.strictEqual(orders[0].modeResult, '')

        //maxExitTime給t08則正常結算
        let orders2 = r.ordersFromBars('long', 5, [t00], { uTrade: 100, uIni: 1000, maxExitTime: t08 })
        assert.strictEqual(orders2[0].timeEnd, t04)
        assert.strictEqual(orders2[0].modeResult, 'profit')
    })

    it('maxExitTime未給(undefined、null)為不限; 給了而非秒時間字串YYYY-MM-DDTHH:mm:ss即throw, 不靜默忽略或以不同格式比較', async function() {
        let fpJson = await buildCache('lkts-maxexit-bad')
        let r = loadKLinesTpSl(fpJson)
        let ref = r.ordersFromBars('long', 5, [t00, t16])
        assert.strictEqual(ref[1].timeEnd, t20)
        for (let v of [undefined, null]) {
            assert.deepStrictEqual(r.ordersFromBars('long', 5, [t00, t16], { maxExitTime: v }), ref)
        }
        for (let v of ['', 0, 1577800000000, new Date(0), '2020-01-01', '2020-01-01 08:00:00', '2020-01-01T08:00:00Z', '2020-02-30T00:00:00', 'x', true, false, NaN, {}]) {
            assert.throws(() => r.ordersFromBars('long', 5, [t00], { maxExitTime: v }), { message: `invalid opt.maxExitTime: must be a time string 'YYYY-MM-DDTHH:mm:ss'` }, String(v))
        }
    })

    it('快取內查無之進場時間會被濾除, opt未給時uTrade為1且rFee為0.0005', async function() {
        let fpJson = await buildCache('lkts-filter')
        let r = loadKLinesTpSl(fpJson)

        let orders = r.ordersFromBars('long', 5, ['1999-01-01T00:00:00', t00])
        assert.strictEqual(orders.length, 1)
        assert.strictEqual(orders[0].timeStart, t00)
        assert.strictEqual(orders[0].uTrade, 1)
        assert.strictEqual(orders[0].rFee, 0.0005)
        assert.ok(approx(orders[0].uFee, 0.0005), `uFee=${orders[0].uFee}`)
    })

    it('entryTimes可為任何可迭代者; 非可迭代者(數字、一般物件、未給)throw, 不當成沒有進場時間', async function() {
        let { ordersFromBars } = loadKLinesTpSl(await buildCache('lkts-iter'))
        assert.deepStrictEqual(ordersFromBars('long', 5, new Set([t04, t00])).map((o) => o.timeStart), [t00, t04])
        for (let v of [undefined, null, 5, {}, { length: 1 }]) {
            assert.throws(() => ordersFromBars('long', 5, v), TypeError)
        }
    })

    it('快取沒有所要之方向或止盈止損組合時throw, 不當成未平倉; 訊息不含輸入值', async function() {
        //規格: 規則帳本R-KL-02
        let msg = { message: 'invalid mode or tpsl: must be a combination built by buildKLinesTpSl with opt.modes and opt.tps' }
        let fd = 'lkts-combo'
        let fpJson = await buildCache(fd)
        let fdOhlc = path.resolve(fdTmp, fd, 'data-ohlc')
        let fdParam = path.resolve(fdTmp, fd, 'data-param')
        await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5, 7.5], modes: ['long'] })
        let r = loadKLinesTpSl(fpJson)
        for (let [mode, tpsl] of [['long', 11], ['long', 5.0001], ['long', '11'], ['short', 5], ['short', 11]]) {
            for (let ets of [[t00, t12], [t12], [], ['1999-01-01T00:00:00']]) { //與進場時間無關
                assert.throws(() => r.ordersFromBars(mode, tpsl, ets), msg)
                assert.throws(() => r.ordersFromBars(mode, tpsl, ets), msg) //再次查詢(已記錄查詢結果)亦同
            }
        }
        //正向對照: 有建立者(含小數與數字字串)可用, 未結單仍為未平倉
        assert.strictEqual(r.ordersFromBars('long', '5', [t00])[0].timeEnd, t04)
        assert.strictEqual(r.ordersFromBars('long', ' 7.5 ', [t00]).length, 1)
        assert.strictEqual(r.ordersFromBars('long', 5, [t12])[0].modeResult, '')
        //無效之mode、tpsl維持原訊息
        assert.throws(() => r.ordersFromBars('x', 11, [t00]), { message: `invalid mode: must be one of 'long', 'short'` })
        assert.throws(() => r.ordersFromBars('long', 0, [t00]), { message: 'invalid tpsl: must be a positive number' })
    })

    it('快取無任何K線時依meta判定組合; 個別K線缺少該組合之結果者亦throw', function() {
        //規格: 規則帳本R-KL-02
        let msg = { message: 'invalid mode or tpsl: must be a combination built by buildKLinesTpSl with opt.modes and opt.tps' }
        let fp = path.resolve(fdTmp, 'lkts-combo2', 'kltpsl.json')
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        let load = (obj) => {
            fs.writeFileSync(fp, JSON.stringify(obj), 'utf8')
            return loadKLinesTpSl(fp)
        }
        let empty = load({ meta: { modes: ['long'], tps: [5] }, bars: {} })
        assert.deepStrictEqual(empty.ordersFromBars('long', 5, [t00]), [])
        assert.throws(() => empty.ordersFromBars('short', 5, [t00]), msg)
        assert.throws(() => empty.ordersFromBars('long', 6, []), msg)
        assert.throws(() => load({ meta: {}, bars: {} }).ordersFromBars('long', 5, []), msg)
        //t04缺long_5
        let part = load({ meta: { modes: ['long'], tps: [5] }, bars: { [t00]: { close: 100, long_5: { win: 1, timeEnd: t04 } }, [t04]: { close: 105 } } })
        assert.strictEqual(part.ordersFromBars('long', 5, [t00])[0].timeEnd, t04)
        assert.throws(() => part.ordersFromBars('long', 5, [t00, t04]), msg)
    })

    it('進場時間之結果其win不是1、0、-1時throw, 不當成止損; 數字字串照轉換值判定, 未用到之K線不影響', function() {
        //規格: 規則帳本R-KL-03
        let msg = { message: 'invalid fpJson: must be a cache file written by buildKLinesTpSl' }
        let fp = path.resolve(fdTmp, 'lkts-win', 'kltpsl.json')
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        let load = (c) => {
            fs.writeFileSync(fp, JSON.stringify({ meta: { modes: ['long'], tps: [5] }, bars: { [t00]: { close: 100, long_5: { win: 1, timeEnd: t04 } }, [t04]: { close: 105, long_5: c } } }), 'utf8')
            return loadKLinesTpSl(fp)
        }
        //JSON之null、缺漏、文字、布林、範圍外之數字
        for (let win of [null, undefined, '', 'abc', true, 2, 0.5, -2, [1], {}]) {
            let r = load({ win, timeEnd: t12 })
            assert.throws(() => r.ordersFromBars('long', 5, [t04]), msg, String(win))
            assert.throws(() => r.ordersFromBars('long', 5, [t00, t04]), msg, String(win))
            assert.strictEqual(r.ordersFromBars('long', 5, [t00])[0].modeResult, 'profit') //未用到該根
        }
        //有效值: 1為止盈, 0為止損, -1為未結; 數字字串同數字
        for (let [win, priceEnd] of [[1, 110.25], ['1', 110.25], [0, 99.75], ['0', 99.75], [-1, ''], ['-1', '']]) {
            let o = load({ win, timeEnd: t12 }).ordersFromBars('long', 5, [t04])[0]
            assert.strictEqual(o.priceEnd, priceEnd, `${typeof win} ${win}`)
        }
    })

    it('進場價(close)為0或負值者維持為未結, 不論快取所存之結果; 其後各單之累計不受影響', function() {
        //規格: 規則帳本R-MISS-02
        let fp = path.resolve(fdTmp, 'lkts-close0', 'kltpsl.json')
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        let blank = { timeEnd: '', priceEnd: '', modeResult: '', uProfitOrLoss: '', rProfitOrLoss: '', uCumuProfitOrLoss: '', rCumuProfitOrLoss: '', uEquity: '' }
        for (let close of [0, -100, '0', '-5']) {
            for (let win of [1, 0, -1]) {
                let c = { win, timeEnd: win < 0 ? null : t08 }
                fs.writeFileSync(fp, JSON.stringify({ meta: { modes: ['long', 'short'], tps: [5] }, bars: { [t00]: { close: 100, long_5: { win: 1, timeEnd: t04 }, short_5: { win: 1, timeEnd: t04 } }, [t04]: { close, long_5: c, short_5: c }, [t08]: { close: 100, long_5: { win: 1, timeEnd: t12 }, short_5: { win: 1, timeEnd: t12 } } } }), 'utf8')
                let { ordersFromBars } = loadKLinesTpSl(fp)
                for (let mode of ['long', 'short']) {
                    let tag = `${mode} close=${close} win=${win}`
                    let os = ordersFromBars(mode, 5, [t00, t04, t08], { uTrade: 100, uIni: 1000 })
                    assert.strictEqual(os.length, 3, tag)
                    assert.deepStrictEqual(Object.fromEntries(Object.keys(blank).map((k) => [k, os[1][k]])), blank, tag)
                    assert.strictEqual(os[1].priceStart, close, tag)
                    let ref = ordersFromBars(mode, 5, [t00, t08], { uTrade: 100, uIni: 1000 })
                    assert.deepStrictEqual([os[0], os[2]], ref, tag)
                    assert.strictEqual(ref[1].modeResult, 'profit')
                }
            }
        }
    })

    it('給opt.unit而進場價(close)為0或負值時throw, 訊息與索引同calcOrders之拒收; 未用到之K線不影響', function() {
        //規格: 規則帳本R-MISS-02; 索引為該單於回傳訂單之位置(依時刻排序, 濾除查無者之後)
        let unit = { rule: { stepSize: 0.001, minQty: 0.001, minNotional: 5 } }
        let bar = (close) => ({ close, long_5: { win: -1, timeEnd: null }, short_5: { win: -1, timeEnd: null } })
        for (let close of [0, -100, '0', '-5', -0]) {
            let { ordersFromBars } = loadKLinesTpSl({ meta: { modes: ['long', 'short'], tps: [5] }, bars: { [t00]: bar(100), [t04]: bar(close), [t08]: bar(100) } })
            for (let mode of ['long', 'short']) {
                for (let [ts, ind] of [[[t04], 0], [[t08, t04, t00], 1], [['x', t04], 0]]) {
                    assert.throws(() => ordersFromBars(mode, 5, ts, { unit }), { message: `invalid orders[${ind}].priceStart: must be a positive number` }, `${mode} ${close} ${ts.length}`)
                    assert.strictEqual(ordersFromBars(mode, 5, ts)[ind].modeResult, '') //對照: 未給unit者維持未結
                }
                assert.strictEqual(ordersFromBars(mode, 5, [t00, t08], { unit }).length, 2)
            }
        }
        //小於1之正數為有效之進場價; 名義門檻為5*(1+0.1)=5.5(buffer未給取0.1), 0.5者數量為11, 0.001者為5500, 名義皆恰為5.5
        for (let close of [0.5, 0.001]) {
            let { ordersFromBars } = loadKLinesTpSl({ meta: { modes: ['long'], tps: [5] }, bars: { [t00]: bar(close) } })
            let [o] = ordersFromBars('long', 5, [t00], { unit })
            assert.deepStrictEqual([o.priceStart, o.uTrade], [close, 5.5])
        }
    })

    it('fpJson可為快取檔內容之Uint8Array(含Buffer)或已解析之物件: 結果同給路徑者; 不改寫亦不保留呼叫端之物件', async function() {
        //規格: 規則帳本R-KL-04
        let fpJson = await buildCache('lkts-forms')
        let text = fs.readFileSync(fpJson, 'utf8')
        let list = (r) => [r.meta, r.bars, ...['long', 'short'].map((m) => r.ordersFromBars(m, 5, [t00, t04, t08, t16], { uTrade: 100 }))]
        let ref = list(loadKLinesTpSl(fpJson))
        let bufBom = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(text, 'utf8')])
        let wide = new Uint8Array(Buffer.byteLength(text) + 8)
        wide.set(Buffer.from(text, 'utf8'), 5)
        for (let [lb, v] of [['Buffer', Buffer.from(text, 'utf8')], ['Uint8Array', new Uint8Array(Buffer.from(text, 'utf8'))], ['檔首有BOM', bufBom], ['較大緩衝區之一段', wide.subarray(5, wide.length - 3)], ['物件', JSON.parse(text)]]) {
            assert.deepStrictEqual(list(loadKLinesTpSl(v)), ref, lb)
        }
        //物件: 載入後改動原物件不影響, 載入後之bars亦非原物件; 原物件不被改寫(凍結者可用)
        let freeze = (o) => {
            Object.values(o).forEach((v) => v !== null && typeof v === 'object' && freeze(v))
            return Object.freeze(o)
        }
        assert.deepStrictEqual(list(loadKLinesTpSl(freeze(JSON.parse(text)))), ref)
        let obj = JSON.parse(text)
        let r = loadKLinesTpSl(obj)
        obj.bars[t00].close = 1
        obj.bars[t04].long_5.win = 9
        obj.meta.tps.push(99)
        assert.deepStrictEqual(list(r), ref)
        //位元組: 載入後改動不影響
        let u8 = new Uint8Array(Buffer.from(text, 'utf8'))
        r = loadKLinesTpSl(u8)
        u8.fill(0)
        assert.deepStrictEqual(list(r), ref)
        //buildKLinesTpSl之回傳值可直接使用
        let built = await buildKLinesTpSl(path.resolve(fdTmp, 'lkts-forms', 'data-ohlc'), path.resolve(fdTmp, 'lkts-forms', 'data-param'), fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long', 'short'] })
        assert.deepStrictEqual(list(loadKLinesTpSl(built)), ref)
    })

    it('fpJson為Uint8Array或物件而內容無效者, 訊息同檔案內容無效者; 其他種類之值同非有效路徑', function() {
        //規格: 規則帳本R-KL-04
        let msg = { message: 'invalid fpJson: must be a cache file written by buildKLinesTpSl' }
        for (let c of ['', '{"secret":', 'null', '5', '[]', '{}', '{"meta":{}}', '{"meta":{},"bars":[]}']) {
            assert.throws(() => loadKLinesTpSl(Buffer.from(c, 'utf8')), msg, c)
        }
        let loop = { meta: {}, bars: {} }
        loop.meta.self = loop
        for (let [lb, o] of [['空物件', {}], ['缺bars', { meta: {} }], ['bars為陣列', { meta: {}, bars: [] }], ['meta為null', { meta: null, bars: {} }], ['循環參考', loop], ['BigInt', { meta: { a: 1n }, bars: {} }]]) {
            assert.throws(() => loadKLinesTpSl(o), msg, lb)
        }
        for (let v of [undefined, null, 5, true, [], [1], new Map(), new Date(0), new Uint16Array(4), new ArrayBuffer(4), () => 'x']) {
            assert.throws(() => loadKLinesTpSl(v), { message: 'invalid fpJson: must be a non-empty string' }, Object.prototype.toString.call(v))
        }
    })

    it('已結單盈虧與累計欄位與calcOrders逐欄一致', async function() {
        let fpJson = await buildCache('lkts-samewith-calcorders')
        let r = loadKLinesTpSl(fpJson)

        //ordersFromBars, t00(止盈於t04)與t16(止盈於t20)
        let orders = r.ordersFromBars('long', 5, [t00, t16], { uTrade: 100, uIni: 1000 })

        //calcOrders, 以相同進場價與止盈止損價下單
        let ordersSubmit = [
            buildOrder('long', t00, 100, 105, 95),
            buildOrder('long', t16, 93, 97.65, 88.35),
        ]
        let ordersCalc = await calcOrders(buildArrOhlc(), ordersSubmit, { uIni: 1000 })

        let keys = ['timeStart', 'timeEnd', 'priceStart', 'priceEnd', 'modeResult', 'uProfitOrLoss', 'rProfitOrLoss', 'uCumuProfitOrLoss', 'rCumuProfitOrLoss', 'uEquity']
        for (let i = 0; i < 2; i++) {
            for (let k of keys) {
                if (typeof ordersCalc[i][k] === 'number') {
                    assert.ok(approx(orders[i][k], ordersCalc[i][k]), `orders[${i}].${k}=${orders[i][k]}, ordersCalc[${i}].${k}=${ordersCalc[i][k]}`)
                }
                else {
                    assert.strictEqual(orders[i][k], ordersCalc[i][k], `orders[${i}].${k}`)
                }
            }
        }
    })

    it('fpJson非有效字串或非檔案時throw', function() {
        let fp = path.resolve(fdTmp, 'lkts-none', 'kltpsl.json')
        //規格: 訊息固定且不含路徑
        assert.throws(() => loadKLinesTpSl(''), { message: `invalid fpJson: must be a non-empty string` })
        assert.throws(() => loadKLinesTpSl(fp), { message: `invalid fpJson: must be an existing file` })
    })

    it('fpJson內容非有效JSON、或根、meta、bars任一不是物件時於載入即throw, 訊息不含檔案內容', function() {
        let fp = path.resolve(fdTmp, 'lkts-shape', 'kltpsl.json')
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        let bads = ['', '{"secret":', 'null', '5', '"x"', '[]', '{}', '{"meta":{}}', '{"bars":{}}', '{"meta":null,"bars":{}}', '{"meta":{},"bars":[]}', '{"meta":[],"bars":{}}']
        for (let c of bads) {
            fs.writeFileSync(fp, c, 'utf8')
            assert.throws(() => loadKLinesTpSl(fp), { message: `invalid fpJson: must be a cache file written by buildKLinesTpSl` }, c)
        }
        //正向對照: 形狀符合者可載入
        fs.writeFileSync(fp, JSON.stringify({ meta: {}, bars: { [t00]: { close: 100, long_5: { win: 1, timeEnd: t04 } } } }), 'utf8')
        assert.strictEqual(loadKLinesTpSl(fp).ordersFromBars('long', 5, [t00])[0].timeEnd, t04)
    })

})
