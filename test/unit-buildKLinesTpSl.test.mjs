import assert from 'assert'
import fs from 'fs'
import path from 'path'
import buildKLinesTpSl from '../src/buildKLinesTpSl.mjs'
import { t00, t04, t08, t12, t16, t20, buildArrOhlc, buildFdTmp } from './unit-setup.mjs'


//規格來源: src/buildKLinesTpSl.mjs
//  buildKLinesTpSl(fdOhlc, fdParam, fpJson, opt): 讀取opt.keyOhlc序列於opt.ts至opt.te範圍, 逐一組合opt.modes與opt.tps跑genKLinesTpSl,
//    以`${mode}_${tpsl}`為key存{win,timeEnd}(timeEnd由hold位移換算絕對時間, 未結為null)至bars, 回傳{meta,bars}並寫出fpJson


let fdTmp = buildFdTmp('buildKLinesTpSl')


describe('buildKLinesTpSl', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //buildFdOhlc: 於`${fdTmp}/${fd}`建立data-ohlc(btc.json)與data-param(空), 回傳兩資料夾路徑
    let buildFdOhlc = (fd) => {
        let fdOhlc = path.resolve(fdTmp, fd, 'data-ohlc')
        let fdParam = path.resolve(fdTmp, fd, 'data-param')
        fs.mkdirSync(fdOhlc, { recursive: true })
        fs.mkdirSync(fdParam, { recursive: true })
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(buildArrOhlc()), 'utf8')
        return { fdOhlc, fdParam }
    }

    it('產出meta與bars並寫出fpJson, timeEnd由hold位移換算絕對時間, 未結為null', async function() {
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-basic')
        let fpJson = path.resolve(fdTmp, 'bkts-basic', 'cache', 'kltpsl.json') //cache資料夾不存在, 應自動建立

        let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] })

        //meta
        assert.deepStrictEqual(r.meta, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'], nBars: 6 })

        //bars, 各根close與long_5之{win,timeEnd}
        assert.deepStrictEqual(Object.keys(r.bars), [t00, t04, t08, t12, t16, t20])
        assert.deepStrictEqual(r.bars[t00], { close: 100, long_5: { win: 1, timeEnd: t04 } })
        assert.deepStrictEqual(r.bars[t04], { close: 105, long_5: { win: 0, timeEnd: t12 } })
        assert.deepStrictEqual(r.bars[t12], { close: 95, long_5: { win: -1, timeEnd: null } })
        assert.deepStrictEqual(r.bars[t20], { close: 97, long_5: { win: -1, timeEnd: null } })

        //fpJson, 內容與回傳一致
        assert.ok(fs.existsSync(fpJson))
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(fpJson, 'utf8')), r)
    })

    it('各mode與tps組合各存一組key', async function() {
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-keys')
        let fpJson = path.resolve(fdTmp, 'bkts-keys', 'kltpsl.json')

        let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5, 10], modes: ['long', 'short'] })

        assert.deepStrictEqual(Object.keys(r.bars[t00]), ['close', 'long_5', 'long_10', 'short_5', 'short_10'])
        //tpsl=10時t00之up=110, dn=90, 其後K棒皆未觸發
        assert.deepStrictEqual(r.bars[t00].long_10, { win: -1, timeEnd: null })
        assert.deepStrictEqual(r.bars[t00].short_5, { win: 0, timeEnd: t04 })
    })

    it('ts至te僅取範圍內K線', async function() {
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-range')
        let fpJson = path.resolve(fdTmp, 'bkts-range', 'kltpsl.json')

        let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t04, te: t12, tps: [5], modes: ['long'] })

        assert.strictEqual(r.meta.nBars, 3)
        assert.deepStrictEqual(Object.keys(r.bars), [t04, t08, t12])
    })

    it('K線之時間重複、倒序或帶與不帶時差混用時, 於建立任何內容之前reject; opt.tps或opt.modes為空陣列(視為未給)者亦然, 既有之快取檔不變', async function() {
        //規格: 規則帳本R-BAR-01
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-seq')
        let fpJson = path.resolve(fdTmp, 'bkts-seq', 'kltpsl.json')
        let [a, b] = buildArrOhlc()
        let msgOrder = 'invalid arrOhlc: must be in strictly increasing order of time'
        for (let [arr, message] of [[[a, { ...a, Close: 101 }], msgOrder], [[b, a], msgOrder], [[a, { ...b, time: `${b.time}Z` }], 'invalid arrOhlc: times must be all with or all without a time offset']]) {
            fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify(arr), 'utf8')
            fs.writeFileSync(fpJson, 'OLD', 'utf8')
            for (let o of [{}, { tps: [] }, { modes: [] }, { tps: [], modes: [] }]) {
                await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: '2020-01-02T00:00:00', ...o }), { message }, JSON.stringify(o))
                assert.strictEqual(fs.readFileSync(fpJson, 'utf8'), 'OLD')
            }
        }
        //對照: 次序無誤者照常產製
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), JSON.stringify([a, b]), 'utf8')
        let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] })
        assert.deepStrictEqual(r.bars, { [t00]: { close: 100, long_5: { win: 1, timeEnd: t04 } }, [t04]: { close: 105, long_5: { win: -1, timeEnd: null } } })
    })

    it('opt.tps、opt.modes為空陣列者視為未給而取預設(4至10與long、short), 內容與快取檔皆同不給者; 不產出沒有任何止盈止損之快取', async function() {
        //規格: 規則帳本R-KL-05
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-empty')
        let build = async (name, o) => {
            let fpJson = path.resolve(fdTmp, 'bkts-empty', `${name}.json`)
            let r = await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20, ...o })
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(fpJson, 'utf8')), r)
            return r
        }
        let tps = [4, 5, 6, 7, 8, 9, 10]
        let keysOf = (r) => Object.keys(r.bars[t00])
        for (let [i, [o, oRef, tpsExp, modesExp]] of [
            [{}, {}, tps, ['long', 'short']],
            [{ tps: [] }, {}, tps, ['long', 'short']],
            [{ modes: [] }, {}, tps, ['long', 'short']],
            [{ tps: [], modes: [] }, {}, tps, ['long', 'short']],
            [{ tps: [], modes: ['short'] }, { modes: ['short'] }, tps, ['short']],
            [{ tps: [5], modes: [] }, { tps: [5] }, [5], ['long', 'short']],
        ].entries()) {
            let r = await build(`a${i}`, o)
            assert.deepStrictEqual(r, await build(`b${i}`, oRef), JSON.stringify(o))
            assert.deepStrictEqual([r.meta.tps, r.meta.modes], [tpsExp, modesExp], JSON.stringify(o))
            assert.deepStrictEqual(keysOf(r).sort(), ['close', ...modesExp.flatMap((m) => tpsExp.map((p) => `${m}_${p}`))].sort(), JSON.stringify(o))
        }
    })

    it('fdOhlc非資料夾時reject', async function() {
        let { fdParam } = buildFdOhlc('bkts-invalid')
        let fdOhlc = path.resolve(fdTmp, 'bkts-invalid', 'none')
        let fpJson = path.resolve(fdTmp, 'bkts-invalid', 'kltpsl.json')
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20 }), { message: `invalid fdOhlc: must be an existing folder` })
    })

    it('fdParam非資料夾時reject', async function() {
        let { fdOhlc } = buildFdOhlc('bkts-invalid2')
        let fdParam = path.resolve(fdTmp, 'bkts-invalid2', 'none')
        let fpJson = path.resolve(fdTmp, 'bkts-invalid2', 'kltpsl.json')
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: t20 }), { message: `invalid fdParam: must be an existing folder` })
    })

    it('fpJson無效時先於讀取數據即reject: fdOhlc內之數據未被讀取', async function() {
        //規格: 規則帳本R-OUT-01(寫入目標先於讀取數據檢查)
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-order')
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), '[{', 'utf8') //內容毀損, 一讀取即失敗
        let opt = { keyOhlc: 'btc', ts: t00, te: t20, tps: [5], modes: ['long'] }
        for (let v of ['', undefined, 5]) {
            await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, v, opt), { message: `invalid fpJson: must be a non-empty string` })
        }
        //對照: fpJson有效時確會讀取而失敗, 且不寫檔
        let fpJson = path.resolve(fdTmp, 'bkts-order', 'kltpsl.json')
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, opt), (err) => !err.message.startsWith('invalid fpJson'))
        assert.strictEqual(fs.existsSync(fpJson), false)
    })

    it('fpJson非有效字串, opt.keyOhlc非有效字串, opt.ts或opt.te非時間字串時reject', async function() {
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-invalid3')
        let fpJson = path.resolve(fdTmp, 'bkts-invalid3', 'kltpsl.json')
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, '', { keyOhlc: 'btc', ts: t00, te: t20 }), { message: `invalid fpJson: must be a non-empty string` })
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ts: t00, te: t20 }), { message: `invalid opt.keyOhlc: must be a non-empty string` })
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: 'x', te: t20 }), { message: `invalid opt.ts: must be a time string 'YYYY-MM-DDTHH:mm:ss'` })
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { keyOhlc: 'btc', ts: t00, te: 'x' }), { message: `invalid opt.te: must be a time string 'YYYY-MM-DDTHH:mm:ss'` })
        assert.strictEqual(fs.existsSync(fpJson), false)
    })

    it('opt.ts晚於opt.te時reject, 先於讀取數據與寫檔, 既有之快取檔不變; 兩者相同者可用', async function() {
        //規格: 規則帳本R-KL-01
        let { fdOhlc, fdParam } = buildFdOhlc('bkts-order2')
        let fpJson = path.resolve(fdTmp, 'bkts-order2', 'kltpsl.json')
        let opt = { keyOhlc: 'btc', tps: [5], modes: ['long'] }
        await buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, ts: t00, te: t20 })
        let before = fs.readFileSync(fpJson, 'utf8')
        let msg = { message: 'invalid opt.te: must be >= opt.ts' }
        for (let [ts, te] of [[t20, t00], [t04, t00], ['2020-01-01T00:00:01', t00], ['2021-01-01T00:00:00', t20]]) {
            await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, ts, te }), msg)
        }
        assert.strictEqual(fs.readFileSync(fpJson, 'utf8'), before)
        //先於讀取數據: 數據檔毀損時仍為同一訊息
        fs.writeFileSync(path.resolve(fdOhlc, 'btc.json'), '[{', 'utf8')
        await assert.rejects(buildKLinesTpSl(fdOhlc, fdParam, fpJson, { ...opt, ts: t20, te: t00 }), msg)
        //邊界: 起訖相同者取得該根
        let r2 = buildFdOhlc('bkts-order3')
        let r = await buildKLinesTpSl(r2.fdOhlc, r2.fdParam, path.resolve(fdTmp, 'bkts-order3', 'c.json'), { ...opt, ts: t04, te: t04 })
        assert.deepStrictEqual(Object.keys(r.bars), [t04])
    })

})
