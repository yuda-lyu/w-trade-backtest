import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import dayjs from 'dayjs'
import _ from 'lodash-es'
import cdbl from 'wsemi/src/cdbl.mjs'
import cstr from 'wsemi/src/cstr.mjs'
import dig from 'wsemi/src/dig.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import calcSummary from '../src/calcSummary.mjs'
import genReportCore from '../src/genReportCore.mjs'
import ott from '../src/ott.mjs'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import { t00, t04, buildTimes, buildOrder, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-OUT-05、R-OUT-06、R-OUT-07、R-OUT-09, src/renderOrdersTable.js、src/renderSummary.js、src/renderOrdersTimeline.js(報告頁內執行之腳本, 由genReportCore內嵌於html)
//  R-OUT-05: 以innerHTML組字串之處, 使用端提供之文字(訂單各欄之值如sid、摘要各欄之值、無對應名稱之欄名)以純文字顯示, 其中之標籤與實體不生效; 數值欄之顯示不變;
//    由頁面作者給定而本為HTML者(columnTranslations、formatters之回傳值)原樣輸出
//  R-OUT-06: 訂單表之欄位以opt.columns所給之陣列為準(整份採用, 不與預設逐索引合併); 未給或非陣列者用預設14欄
//  R-OUT-07: 報告頁所載入之第三方套件網址須指定版本, 不用latest(報告於產出後仍以網路載入, 不指定版本則顯示隨上游改版而變)
//  不開瀏覽器: 以vm執行腳本, 以最小之DOM替身取得innerHTML, 再以標籤與文字之切分檢查


let fdTmp = buildFdTmp('renderHtml')

//EVIL, 含HTML特殊字元之文字: 標籤、閉合外層之標籤、實體、引號
let EVIL = [`<img src=x onerror="x('1')">`, `</td></tr></tbody></table><script>x()</script>`, `&lt;b&gt; &amp; & "q" 'q'`, '<!-- x -->', 'a<b']

//mkWindow, 頁面全域物件之替身(報告頁以CDN載入lodash、wsemi與dayjs; 此處用已安裝者)
let mkWindow = () => ({ _, wsemi: { cdbl, cstr, dig, isarr, isestr, isnum, isEle: (v) => v !== null && typeof v === 'object' }, dayjs })

//loadRender, 於同一頁面依序載入腳本, 回傳取得頂層函數之函數
let loadRender = (fns) => {
    let ctx = vm.createContext({ window: mkWindow() })
    for (let fn of fns) {
        vm.runInContext(fs.readFileSync(path.resolve('./src', fn), 'utf8'), ctx)
    }
    return (name) => vm.runInContext(name, ctx)
}

//tokenize, 將html切為標籤與文字; 文字之實體還原為字元(即瀏覽器顯示者)
let tokenize = (h) => {
    let KP = { 'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', '#39': `'` }
    let decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => KP[k])
    return h.split(/(<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>)/).filter((v) => v !== '').map((v) => /^<(!--|\/?[a-zA-Z])/.test(v) ? { tag: v } : { text: decode(v) })
}
let tagsOf = (h) => tokenize(h).filter((v) => v.tag !== undefined).map((v) => v.tag)
let namesOf = (h) => tagsOf(h).map((v) => v.replace(/[\s>][\s\S]*$/, ''))

//cellsOf, 取出全部td(或th)之文字(其內不應有標籤, 有則視為失敗)
let cellsOf = (h, name = 'td') => {
    let ts = tokenize(h)
    let r = []
    ts.forEach((t, i) => {
        if (t.tag !== undefined && t.tag.startsWith(`<${name} `)) {
            let s = ''
            let j = i + 1
            for (; j < ts.length && ts[j].tag !== `</${name}>`; j++) {
                assert.equal(ts[j].tag, undefined, `${name}內含標籤`)
                s += ts[j].text
            }
            r.push(s)
        }
    })
    return r
}

//buildO, 一筆已結算訂單(數值欄取不同量級, 且小數位數多於顯示位數)
let buildO = (p = {}) => ({ sid: 's1', mode: 'long', timeStart: t00, priceStart: 1234.5678, uTrade: 100.126, uTradeAll: 200.254, rTakeProfit: 0.05123, rStopLoss: 0.0342, timeEnd: t04, priceEnd: 1297.891, modeResult: 'profit', uProfitOrLoss: 4.123456, uCumuProfitOrLoss: -5.654321, uEquity: 1004.98765, ...p })


describe('報告頁內腳本之文字欄轉義', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    let table = (orders, opt) => {
        let ele = { innerHTML: '' }
        loadRender(['renderOrdersTable.js'])('renderOrdersTable')(ele, orders, opt)
        return ele.innerHTML
    }

    it('renderOrdersTable: 含標籤之sid以文字顯示, 標籤結構同一般文字者', function() {
        let columns = ['id', 'sid', 'uTrade']
        let base = table([buildO()], { columns })
        assert.deepEqual(cellsOf(base), ['o1', 's1', '100.13'])
        for (let v of EVIL) {
            let h = table([buildO({ sid: v })], { columns })
            assert.deepEqual(cellsOf(h), ['o1', v, '100.13'])
            assert.deepEqual(tagsOf(h), tagsOf(base), v)
        }
    })

    it('renderOrdersTable: 預設各欄之值為文字時皆以文字顯示(含數值欄給了文字者)', function() {
        let keys = ['timeStart', 'priceStart', 'uTrade', 'uTradeAll', 'rTakeProfit', 'rStopLoss', 'timeEnd', 'priceEnd', 'uProfitOrLoss', 'uCumuProfitOrLoss', 'uEquity']
        for (let v of EVIL) {
            for (let k of keys) {
                let h = table([buildO({ [k]: v })], { columns: [k] })
                assert.deepEqual(cellsOf(h), [k.startsWith('time') ? v.replace('T', ' ') : v], k)
                assert.deepEqual(namesOf(h), namesOf(table([buildO()], { columns: [k] })), k) //只比標籤名: 數值欄之顏色樣式依值而異
            }
            //mode與modeResult非已知值者顯示空白
            assert.deepEqual(cellsOf(table([buildO({ mode: v, modeResult: v })], { columns: ['mode', 'modeResult'] })), ['', ''])
        }
    })

    it('renderOrdersTable: 數值欄與一般文字之顯示不變', function() {
        let h = table([buildO(), buildO({ mode: 'short', modeResult: 'loss', uProfitOrLoss: -4.123456, uEquity: 0, timeEnd: '', priceEnd: '' })])
        assert.deepEqual(cellsOf(h), [
            'o1', '做多', '2020-01-01 00:00:00', '1234.57', '100.13', '200.25', '5.1%', '3.4%', '2020-01-01 04:00:00', '1297.89', '止盈', '4.1235', '-5.6543', '1004.9877',
            'o2', '做空', '2020-01-01 00:00:00', '1234.57', '100.13', '200.25', '5.1%', '3.4%', '', '', '止損', '-4.1235', '-5.6543', '0.0000',
        ])
        //未走格式化之欄: 數字、布林、null同字串轉換, 無此欄為空白
        assert.deepEqual(cellsOf(table([buildO({ a: 0.1, b: true, c: null })], { columns: ['a', 'b', 'c', 'd'] })), ['0.1', 'true', 'null', ''])
    })

    it('renderOrdersTable: 欄名無對應名稱時以文字顯示; columnTranslations與formatters之回傳值為HTML而原樣輸出', function() {
        let h = table([buildO()], { columns: ['<b>k</b>'] })
        assert.deepEqual(cellsOf(h, 'th'), ['<b>k</b>'])
        let h2 = table([buildO({ sid: 'x' })], { columns: ['priceStart', 'sid'], columnTranslations: { sid: '策略<br>代號' }, formatters: { sid: (v) => `<i>${v}</i>` } })
        assert.ok(h2.includes('開倉價格<br>(USDT)') && h2.includes('策略<br>代號') && h2.includes('<i>x</i>'))
    })

    it('renderOrdersTable: 欄名只認自有鍵, 與物件內建之名稱相同者同一般欄名: 標題為欄名本身, 儲存格為訂單之自有值而以文字顯示, 沒有者空白', function() {
        //規格: 規則帳本R-OUT-05
        let NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', '__defineGetter__', 'isPrototypeOf']
        let h = table([buildO()], { columns: NAMES })
        assert.deepEqual(cellsOf(h, 'th'), NAMES)
        assert.deepEqual(cellsOf(h), NAMES.map(() => ''))
        //訂單有同名之自有鍵者以文字顯示其值
        for (let v of EVIL) {
            for (let name of NAMES) {
                let o = buildO()
                Object.defineProperty(o, name, { value: v, enumerable: true, configurable: true, writable: true })
                let h1 = table([o], { columns: [name, 'sid'] })
                assert.deepEqual(cellsOf(h1), [v, 's1'], name)
                assert.deepEqual(namesOf(h1), namesOf(table([buildO()], { columns: ['a', 'sid'] })), name)
            }
        }
        //頁面作者明給同名之標題與格式化函數者照常使用
        let h2 = table([buildO({ toString: 'x' })], { columns: ['toString'], columnTranslations: { toString: '文<br>字' }, formatters: { toString: (v) => `<i>${v}</i>` } })
        assert.ok(h2.includes('文<br>字') && h2.includes('<i>x</i>'))
        //自有鍵之值為undefined者同沒有該鍵
        assert.deepEqual(cellsOf(table([buildO({ a: undefined })], { columns: ['a'], columnTranslations: { a: undefined }, formatters: { a: undefined } })), [''])
    })

    it('renderOrdersTable: opt.columns以所給者為準, 不與預設逐索引合併; 未給或非陣列者用預設各欄', function() {
        //規格: 規則帳本R-OUT-06
        let o = buildO()
        let titles = ['流水號', '模式', '開倉時間', '開倉價格', '下單金額', '當前持倉', '止盈', '止損', '平倉時間', '平倉價格', '結果', '單筆盈虧', '累計盈虧', '累計金額']
        let thOf = (h) => [...h.matchAll(/<th [^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<br>[\s\S]*$/, ''))
        //短於預設(含1欄與次序不同)、長於預設、重複欄
        assert.deepEqual(thOf(table([o], { columns: ['uEquity'] })), ['累計金額'])
        assert.deepEqual(cellsOf(table([o], { columns: ['uEquity'] })), ['1004.9877'])
        let h = table([o, buildO({ sid: 's2' })], { columns: ['timeEnd', 'sid', 'id'] })
        assert.deepEqual(thOf(h), ['平倉時間', 'sid', '流水號'])
        assert.deepEqual(cellsOf(h), ['2020-01-01 04:00:00', 's1', 'o1', '2020-01-01 04:00:00', 's2', 'o2'])
        let long = Array.from({ length: 20 }, (v, i) => `c${i}`)
        assert.deepEqual(thOf(table([o], { columns: long })), long)
        assert.deepEqual(thOf(table([o], { columns: ['id', 'id'] })), ['流水號', '流水號'])
        //空陣列為不顯示任何欄
        assert.deepEqual(thOf(table([o], { columns: [] })), [])
        assert.deepEqual(cellsOf(table([o], { columns: [] })), [])
        //未給或非陣列者用預設14欄; 所給之陣列不被改寫
        for (let opt of [undefined, {}, { columns: undefined }, { columns: null }, { columns: 'id' }, { columns: 5 }]) {
            assert.deepEqual(thOf(table([o], opt)), titles)
        }
        let cols = Object.freeze(['id'])
        assert.deepEqual(thOf(table([o], { columns: cols })), ['流水號'])
        //其餘選項仍與預設合併
        assert.deepEqual(cellsOf(table([o], { columns: ['mode', 'modeResult'], modeLabels: { long: 'L' } })), ['L', '止盈'])
    })

    it('各render函數之ele、orders無效時throw, 時間軸之刻度單位非已知者亦throw; 訊息為固定詞彙', function() {
        let msgEle = { message: 'invalid ele: must be an element' }
        let msgOrders = { message: 'invalid orders: must be an array' }
        for (let name of ['renderOrdersTable', 'renderOrdersTimeline', 'renderProfitPlot']) {
            let fn = loadRender([`${name}.js`])(name)
            assert.throws(() => fn(null, [buildO()]), msgEle, name)
            for (let v of [undefined, null, {}, 'x', { length: 0 }]) {
                assert.throws(() => fn({}, v), msgOrders, name)
            }
        }
        assert.throws(() => loadRender(['renderSummary.js'])('renderSummary')(null, {}), msgEle)
        for (let opt of [undefined, {}, { inds: null }, { inds: 'x' }]) {
            assert.throws(() => loadRender(['renderProfitPlot.js'])('renderProfitPlot')({}, [buildO()], opt), { message: 'invalid opt.inds: must be an array' })
        }
        //刻度單位: 由時間軸套件以(時間, 單位, 步距)呼叫
        let win = mkWindow()
        let format = null
        win.vis = {
            DataSet: function() {},
            Timeline: function(...args) {
                format = args.find((v) => _.has(v, 'format')).format
                return { on: () => null, setOptions: () => null, setWindow: () => null, fit: () => null }
            },
        }
        let ctx = vm.createContext({ window: win })
        vm.runInContext(fs.readFileSync(path.resolve('./src', 'renderOrdersTimeline.js'), 'utf8'), ctx)
        vm.runInContext('renderOrdersTimeline', ctx)({}, [buildO()])
        let units = ['year', 'month', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond']
        for (let k of ['majorLabels', 'minorLabels']) {
            for (let u of units) {
                assert.equal(typeof format[k](dayjs(t00), u, 1), 'string', `${k} ${u}`)
            }
            for (let u of ['week', '', undefined]) {
                assert.throws(() => format[k](dayjs(t00), u, 1), { message: `invalid scale: must be one of ${units.map((v) => `'${v}'`).join(', ')}` })
            }
        }
    })

    it('報告頁範本所載入之第三方套件: 套件庫網址皆指定版本, 不用latest', function() {
        //規格: 規則帳本R-OUT-07(cdn.tailwindcss.com與自有套件之網址為例外, 逐一列出)
        let RE_VER = /^https:\/\/(cdn\.jsdelivr\.net\/npm\/[a-z-]+@\d+\.\d+\.\d+\/|cdnjs\.cloudflare\.com\/ajax\/libs\/[a-z-]+\/\d+\.\d+\.\d+\/)/
        let h = fs.readFileSync(path.resolve('./src/tmp.html'), 'utf8')
        let urls = [...h.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1])
        assert.equal(urls.length, 8)
        assert.deepEqual(urls.filter((u) => !RE_VER.test(u)), ['https://cdn.tailwindcss.com', 'https://yuda-lyu.github.io/wsemi/dist/wsemi.umd.js'])
        //同一套件之各檔為同一版
        assert.equal(new Set(urls.filter((u) => u.includes('vis-timeline')).map((u) => /@([^/]+)/.exec(u)[1])).size, 1)
        //判準之自驗: 不指定版本、latest、只給主版號者皆判為不符
        for (let u of ['https://cdn.jsdelivr.net/npm/a/b.js', 'https://cdn.jsdelivr.net/npm/a@latest/b.js', 'https://cdn.jsdelivr.net/npm/a@7/b.js']) {
            assert.equal(RE_VER.test(u), false, u)
        }
    })

    //buildS, 一份摘要
    let buildS = (p = {}) => ({
        uIni: 1000, uEquityFinal: 1234.567, timeOhlcStart: t00, timeOhlcEnd: t04, rCumuProfitOrLossFinal: '23.46%', rCumuProfitOrLossFinalNormYear: '12.34%', rEquivalentCumuProfitOrLossFinal: '1.20%', rEquivalentCumuProfitOrLossFinalNormYear: '0.90%', uDrawdownMax: 55.555, rDrawdownMax: '4.50%', rEquivalentDrawdownMax: '6.70%', numTradeAllMax: 3, uTradeAllMax: 300.126, rTradeAllMax: '30.01%', numTrade: 12, rWin: '58.33%', rSharpe: 1.23456, btDays: 366, btYears: '1.0', ...p,
    })

    let summary = (s) => {
        let ele = { innerHTML: '' }
        loadRender(['renderSummary.js'])('renderSummary')(ele, s)
        return ele.innerHTML
    }

    it('renderSummary: 數值之顯示不變', function() {
        let ts = tokenize(summary(buildS())).filter((v) => v.text !== undefined && v.text.trim() !== '').map((v) => v.text)
        assert.deepEqual(ts, [
            '總報酬率', '23.46%', '年化報酬率: 12.34%', '總等效報酬率', '1.20%', '等效年化報酬率: 0.90%', '最終資金', '1234.57 USDT', '淨盈虧: 234.57 USDT', '初始資金', '1000.00 USDT',
            '最大回撤', '55.56 USDT', '最大回撤率', '4.50%', '等效最大回撤率: 6.70%', '最大持倉筆數', '3 筆', '同時出場單數為 6 筆', '最大持倉', '300.13 USDT', '佔本金: 30.01%',
            '總交易次數', '12 次', '勝率', '58.33%', '夏普值', '1.23', '風險調整後報酬', '回測區間', '366日(1.0年)', '2020-01-01 至 2020-01-01',
        ])
    })

    it('renderSummary: 摘要各欄之值含標籤者以文字顯示, 標籤結構同一般文字者', function() {
        let base = tagsOf(summary(buildS()))
        let keys = ['rCumuProfitOrLossFinal', 'rCumuProfitOrLossFinalNormYear', 'rEquivalentCumuProfitOrLossFinal', 'rEquivalentCumuProfitOrLossFinalNormYear', 'rDrawdownMax', 'rEquivalentDrawdownMax', 'numTradeAllMax', 'rTradeAllMax', 'numTrade', 'rWin', 'btDays', 'btYears']
        for (let v of EVIL) {
            for (let k of keys) {
                let h = summary(buildS({ [k]: v }))
                assert.deepEqual(tagsOf(h), base, k)
                assert.ok(tokenize(h).some((t) => t.text !== undefined && t.text.includes(v)), k) //該文字確有顯示
            }
            //卡片之標題、主文與副文皆以文字顯示
            let ps = tokenize(loadRender(['renderSummary.js'])('genCard')({ title: `1${v}`, main: `2${v}`, sub: `3${v}` })).filter((t) => t.text !== undefined && t.text.trim() !== '').map((t) => t.text)
            assert.deepEqual(ps, [`1${v}`, `2${v}`, `3${v}`])
        }
    })

    it('renderOrdersTimeline: 提示文字(title)內之起訖時間以文字顯示, 一般時間與未給者之顯示不變', function() {
        //mkItems, 以替身取得交給時間軸套件之項目
        let mkItems = (orders) => {
            let win = mkWindow()
            let sets = []
            win.vis = {
                DataSet: function(rows) {
                    sets.push(rows)
                },
                Timeline: function() {
                    return { on: () => null, setOptions: () => null, setWindow: () => null, fit: () => null }
                },
            }
            let ctx = vm.createContext({ window: win })
            vm.runInContext(fs.readFileSync(path.resolve('./src', 'renderOrdersTimeline.js'), 'utf8'), ctx)
            vm.runInContext('renderOrdersTimeline', ctx)({}, orders)
            return sets.find((rows) => rows.some((r) => 'title' in r))
        }
        assert.deepEqual(Array.from(mkItems([buildO(), buildO({ timeEnd: '' }), buildO({ timeStart: null })]), (r) => r.title), [
            `o1: ${t00} 至 ${t04}`, `o2: ${t00} 至 尚未平倉`, `o3: 非預期錯誤 至 ${t04}`,
        ])
        for (let v of EVIL) {
            let ts = tokenize(mkItems([buildO({ timeStart: v, timeEnd: v })])[0].title)
            assert.deepEqual(ts, [{ text: `o1: ${v} 至 ${v}` }])
        }
    })

    //ZONES, 開啟報告之電腦之時區與其於2025-01-01、2025-07-01之getTimezoneOffset(分鐘), 供確認env.TZ已生效
    let ZONES = { 'America/New_York': [300, 240], 'UTC': [0, 0], 'Asia/Taipei': [-480, -480] }
    for (let tz of Object.keys(ZONES)) {

        it(`renderOrdersTimeline: 時間軸之位置與提示文字一致(${tz}): 日字串與不帶時差者為開啟報告之電腦之本地時間, 帶時差者為其時刻; 沒有時間者為開啟之時刻, 無效者為無效日期`, function() {
            //規格: 規則帳本R-OUT-09; 期望值依各時區之偏移手算
            let [offJan, offJul] = ZONES[tz]
            let utc = (day, min) => new Date(Date.parse(`${day}T00:00:00Z`) + min * 60000).toISOString()
            let cases = [
                ['2025-01-15', utc('2025-01-15', offJan)],
                ['2025-07-15', utc('2025-07-15', offJul)],
                ['2025-01-15T04:00:00', utc('2025-01-15', offJan + 240)],
                ['2025-07-15T04:00:00.500', utc('2025-07-15', offJul + 240).replace('.000Z', '.500Z')],
                ['2025-01-15T04:00:00Z', '2025-01-15T04:00:00.000Z'],
                ['2025-01-15T04:00:00+08:00', '2025-01-14T20:00:00.000Z'],
                ['2025-07-15T04:00:00-05:00', '2025-07-15T09:00:00.000Z'],
                ['abc', 'Invalid Date'],
            ]
            let t0 = Date.now()
            let p = spawnSync(process.execPath, [fileURLToPath(new URL('./tools/timelineRunner.mjs', import.meta.url)), JSON.stringify([...cases.map((v) => v[0]), '', null])], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
            assert.equal(p.status, 0, p.stderr)
            let r = JSON.parse(p.stdout)
            assert.deepEqual(r.offsets, ZONES[tz], `env.TZ未生效: ${tz}`)
            for (let [i, [t, exp]] of cases.entries()) {
                assert.deepEqual([r.items[i].start, r.items[i].end], [exp, exp], `${tz} ${t}`)
            }
            for (let v of r.items.slice(cases.length)) {
                assert.ok(Date.parse(v.end) >= t0 && Date.parse(v.end) <= Date.now(), `${tz} ${v.end}`)
            }
        })

    }

    it('genReportCore產出之報告頁: 各內嵌腳本可於同一頁面依序執行, 訂單與摘要之文字值以文字顯示', function() {
        let fpOut = path.resolve(fdTmp, 'report.html')
        genReportCore({ name: 'n', orders: [buildO({ timeEnd: EVIL[0] })], summary: buildS({ rWin: EVIL[0] }) }, fpOut)
        let h = fs.readFileSync(fpOut, 'utf8')
        let scripts = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
        assert.equal(scripts.length, 7) //w、ot、四個render與本體
        //頁面替身: 圖表與時間軸之套件不在此驗, 其兩函數以空函數取代
        let eles = {}
        let ready = null
        let window = mkWindow()
        let ctx = vm.createContext({
            window,
            wsemi: window.wsemi,
            dayjs,
            document: {
                getElementById: (id) => {
                    eles[id] = eles[id] || { innerHTML: '' }
                    return eles[id]
                },
                addEventListener: (name, fn) => {
                    ready = fn
                },
            },
        })
        for (let s of scripts) {
            vm.runInContext(s, ctx)
        }
        vm.runInContext('renderProfitPlot = () => null; renderOrdersTimeline = () => null', ctx)
        ready()
        let cells = cellsOf(eles['ref-table'].innerHTML)
        assert.equal(cells.length, 14)
        assert.equal(cells[8], EVIL[0])
        assert.ok(tokenize(eles['ref-summary'].innerHTML).some((t) => t.text === EVIL[0]))
        assert.ok(!eles['ref-table'].innerHTML.includes('<img') && !eles['ref-summary'].innerHTML.includes('<img'))
    })

    //open, 產出報告頁並以替身開啟, 回傳交給圖表與時間軸套件者及表格、卡片之html(實際之瀏覽器與圖表套件不在此驗)
    let open = async (orders) => {
        let fpOut = path.resolve(fdTmp, `report-${orders.length}.html`)
        genReportCore({ name: 'n', orders, summary: { uIni: 1000, timeOhlcStart: t00, timeOhlcEnd: t04, ...calcOrdersSummary(1000, orders, t00, t04) } }, fpOut)
        let scripts = [...fs.readFileSync(fpOut, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
        let eles = {}
        let ready = null
        let r = { chart: null, sets: [], nTimeline: 0 }
        let window = mkWindow()
        window.addEventListener = () => {}
        window.echarts = {
            init: () => ({
                setOption: (o) => {
                    r.chart = o
                },
                resize: () => {},
            }),
        }
        window.vis = {
            DataSet: function(rows) {
                r.sets.push(rows.length)
            },
            Timeline: function() {
                r.nTimeline++
            },
        }
        let document = {
            getElementById: (id) => {
                eles[id] = eles[id] || { innerHTML: '' }
                return eles[id]
            },
            addEventListener: (name, fn) => {
                ready = fn
            },
        }
        let ctx = vm.createContext({ window, wsemi: window.wsemi, dayjs, document })
        for (let s of scripts) {
            vm.runInContext(s, ctx)
        }
        ready()
        return { ...r, table: eles['ref-table'].innerHTML, summary: eles['ref-summary'].innerHTML }
    }

    it('零筆訂單之報告頁: 盈虧圖顯示「沒有訂單」, 其後之訂單表與時間軸照常初始化; 有訂單者沒有該文字', async function() {
        //規格: 規則帳本R-OUT-08(實際之瀏覽器與圖表套件不在此驗, 圖表與時間軸套件以記錄呼叫之替身代之)
        let r0 = await open([])
        assert.deepEqual(JSON.parse(JSON.stringify(r0.chart.title)), { text: '沒有訂單', left: 'center', top: 'middle', textStyle: { color: '#999', fontSize: 14, fontWeight: 'normal' } }) //置中之灰字
        assert.deepEqual(Array.from(r0.chart.series, (s) => s.data.length), [0, 0])
        assert.equal(tagsOf(r0.table).filter((v) => v.startsWith('<th ')).length, 14) //表頭照常顯示, 沒有資料列
        assert.deepEqual(cellsOf(r0.table), [])
        assert.deepEqual([r0.sets, r0.nTimeline], [[0, 0], 1])
        assert.ok(r0.summary.includes('總交易次數'))
        //對照: 有訂單(含只有未平倉者)沒有該文字, 圖表設定不含title
        for (let o of [buildO({ rCumuProfitOrLoss: '-0.57%' }), buildO({ timeEnd: '', priceEnd: '', modeResult: '', uCumuProfitOrLoss: '' })]) {
            let r1 = await open([o])
            assert.equal('title' in r1.chart, false)
            assert.equal(cellsOf(r1.table).length, 14)
            assert.deepEqual([r1.sets, r1.nTimeline], [[1, 1], 1])
        }
    })

    it('收益圖: 各點依進場時刻排列, 同一時刻之訂單(含時差寫法不同者)只取最後一筆', async function() {
        //規格: 規則帳本R-DATE-05
        let mk = (timeStart, u) => buildO({ timeStart, uCumuProfitOrLoss: u, rCumuProfitOrLoss: `${u / 10}%` })
        let a = mk('2020-01-01T14:00:00+14:00', 1) //00:00Z, 字串最大
        let b = mk('2020-01-01T04:00:00Z', 2)
        let c = mk('2020-01-01T12:00:00+08:00', 3) //04:00Z, 與b同一時刻
        let d = mk('2020-01-01T00:00:00-08:00', 4) //08:00Z, 字串最小
        let ptsOf = async (orders) => {
            let { chart } = await open(orders)
            let [us, rs] = Array.from(chart.series, (v) => Array.from(v.data, ([t, y]) => [new Date(t).getTime(), y]))
            assert.deepEqual(rs, us.map(([t, y]) => [t, y / 10])) //兩序列取自同一批訂單
            return us
        }
        let ms = [0, 4, 8].map((h) => Date.UTC(2020, 0, 1, h))
        assert.deepEqual(await ptsOf([a, b, c, d]), [[ms[0], 1], [ms[1], 3], [ms[2], 4]])
        assert.deepEqual(await ptsOf([d, c, b, a]), [[ms[0], 1], [ms[1], 2], [ms[2], 4]])
        //對照: 同一寫法者, 及同一時刻之最後一筆為未平倉者(沒有累計盈虧)不顯示該時刻
        let e = mk('2020-01-01T04:00:00Z', 5)
        assert.deepEqual(await ptsOf([b, e]), [[ms[1], 5]])
        assert.deepEqual(await ptsOf([b, { ...e, uCumuProfitOrLoss: '', rCumuProfitOrLoss: '' }]), [])
    })

    it('沒有任何已結算訂單之報告頁: 最終資金為初始資金, 淨盈虧為0, 不以虧損之顏色顯示', async function() {
        //規格: 規則帳本R-OUT-08(未平倉者不計入損益, 資金即為初始資金)
        let unsettled = { timeEnd: '', priceEnd: '', modeResult: '', uProfitOrLoss: '', uCumuProfitOrLoss: '', uEquity: '' }
        for (let orders of [[], [buildO(unsettled)], [buildO(unsettled), buildO({ ...unsettled, timeStart: t04 })]]) {
            let { summary: h } = await open(orders)
            let ts = tokenize(h).filter((v) => v.text !== undefined && v.text.trim() !== '').map((v) => v.text)
            let i = ts.indexOf('最終資金')
            assert.deepEqual(ts.slice(i, i + 5), ['最終資金', '1000.00 USDT', '淨盈虧: 0.00 USDT', '初始資金', '1000.00 USDT'], `${orders.length}筆`)
            let card = h.slice(h.lastIndexOf('stat-card', h.indexOf('最終資金')), h.indexOf('淨盈虧'))
            assert.ok(card.includes('text-green-600') && !card.includes('text-red-600')) //同損益為0者
        }
        //對照: 有已結算訂單者照其最終權益, 虧損者為紅色
        let { summary: h } = await open([buildO({ uEquity: 990 }), buildO({ ...unsettled, timeStart: t04 })])
        let ts = tokenize(h).filter((v) => v.text !== undefined && v.text.trim() !== '').map((v) => v.text)
        assert.deepEqual(ts.slice(ts.indexOf('最終資金') + 1, ts.indexOf('最終資金') + 3), ['990.00 USDT', '淨盈虧: -10.00 USDT'])
        assert.ok(h.slice(0, h.indexOf('淨盈虧')).includes('text-red-600'))
    })

    it('績效卡片: 沒有任何已結算訂單時依其計算之比率皆顯示「無」; 只有1筆已結算者亦沒有空白、孤立之單位或無從計算之數字; 摘要不變', async function() {
        //規格: 規則帳本R-OUT-08
        //cardsOf, 以6根K線結算訂單後, 取得各卡片之[主文, 副文]與摘要
        let cardsOf = async (stepSec, mks) => {
            let bars = buildTimes(6, { stepSec }).map((time, i) => ({ time, Close: [100, 105, 103, 95, 93, 97][i] })).map((v) => ({ ...v, Open: v.Close, High: v.Close * 1.01, Low: v.Close * 0.99 }))
            let orders = await calcOrders(bars, mks.map(([i, tp, sl]) => buildOrder('long', bars[i].time, bars[i].Close, tp, sl)), { uIni: 1000 })
            let s = await calcSummary(ott, 1000, orders, bars[0].time, bars[5].time)
            let s0 = JSON.stringify(s)
            let ps = [...summary(s).matchAll(/<p [^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1])
            assert.equal(JSON.stringify(s), s0) //摘要不因顯示而改變
            let kp = Object.fromEntries(_.chunk(ps, 3).map(([title, main, sub]) => [title, [main, sub]]))
            //全部卡片: 主文不為空白、沒有孤立之單位, 副文之標題後有值
            assert.equal(Object.keys(kp).length, 12)
            for (let [title, [main, sub]] of Object.entries(kp)) {
                assert.match(main, /^(無|-?\d.*)$/, title)
                assert.doesNotMatch(`${main} ${sub}`, /:\s*$|NaN|undefined|Invalid|Infinity/, title)
            }
            return { kp, s }
        }
        let open100 = [0, 200, 50] //未平倉
        let win = [0, 105, 50]
        let loss = [0, 200, 95]
        let rates = (kp) => [...kp['總報酬率'], ...kp['總等效報酬率'], ...kp['最大回撤率'], ...kp['勝率'], ...kp['夏普值']]
        let none = ['無', '年化報酬率: 無', '無', '等效年化報酬率: 無', '無', '等效最大回撤率: 無', '無', '', '無', '風險調整後報酬']

        //沒有任何已結算訂單: 零筆、皆未平倉; 回測5日與未滿1日
        for (let stepSec of [86400, 14400]) {
            for (let [mks, pos] of [[[], ['0.00 USDT', '佔本金: 0.00%', '0 筆', '0 次']], [[open100], ['100.00 USDT', '佔本金: 10.00%', '1 筆', '1 次']], [[open100, [4, 200, 50]], ['200.00 USDT', '佔本金: 20.00%', '2 筆', '2 次']]]) {
                let { kp, s } = await cardsOf(stepSec, mks)
                assert.deepEqual(rates(kp), none, `${stepSec} ${mks.length}筆`)
                //金額為初始資金與0, 持倉與次數依全部訂單, 皆照常顯示
                assert.deepEqual([...kp['最終資金'], ...kp['初始資金'], ...kp['最大回撤']], ['1000.00 USDT', '淨盈虧: 0.00 USDT', '1000.00 USDT', '', '0.00 USDT', ''])
                assert.deepEqual([...kp['最大持倉'], kp['最大持倉筆數'][0], kp['總交易次數'][0]], pos)
                assert.equal(kp['回測區間'][0], stepSec === 86400 ? '5日(0.0年)' : '0日(0.0年)')
                //摘要之值: 零筆與皆未平倉者, 最終權益皆為初始資金, 累計盈虧皆為0
                assert.deepEqual([s.rDrawdownMax, s.rWin, s.rSharpe], ['', '%', 0])
                assert.deepEqual([s.rCumuProfitOrLossFinal, s.uCumuProfitOrLossFinal, s.uEquityFinal], ['0.00%', 0, 1000])
            }
        }

        //1筆已結算: 比率照摘要之值; 沒有回撤者為0.00%; 夏普值須2筆以上才能計算
        let r = await cardsOf(86400, [win])
        assert.deepEqual(rates(r.kp), ['0.49%', '年化報酬率: 35.77%', '4.90%', '等效年化報酬率: 357.70%', '0.00%', '等效最大回撤率: 0.00%', '100.00%', '', '無', '風險調整後報酬'])
        assert.deepEqual([r.s.rDrawdownMax, r.s.uDrawdownMax, r.s.rSharpe], ['', 0, 0])
        r = await cardsOf(86400, [loss])
        assert.deepEqual(rates(r.kp), ['-0.51%', '年化報酬率: -37.23%', '-5.10%', '等效年化報酬率: -372.30%', '0.51%', '等效最大回撤率: 5.10%', '0.00%', '', '無', '風險調整後報酬'])
        assert.deepEqual(rates((await cardsOf(86400, [win, [4, 200, 50]])).kp), rates((await cardsOf(86400, [win])).kp)) //另有未平倉者同
        //回測天數為0者年化無從計算
        r = await cardsOf(14400, [win])
        assert.deepEqual(rates(r.kp), ['0.49%', '年化報酬率: 無', '4.90%', '等效年化報酬率: 無', '0.00%', '等效最大回撤率: 0.00%', '100.00%', '', '無', '風險調整後報酬'])
        assert.deepEqual([r.s.btDays, r.s.rCumuProfitOrLossFinalNormYear], [0, '0.00%'])

        //對照: 2筆已結算者各格皆照摘要之值
        r = await cardsOf(86400, [win, [1, 200, 97]])
        assert.deepEqual(rates(r.kp), [r.s.rCumuProfitOrLossFinal, `年化報酬率: ${r.s.rCumuProfitOrLossFinalNormYear}`, r.s.rEquivalentCumuProfitOrLossFinal, `等效年化報酬率: ${r.s.rEquivalentCumuProfitOrLossFinalNormYear}`, r.s.rDrawdownMax, `等效最大回撤率: ${r.s.rEquivalentDrawdownMax}`, '50.00%', '', dig(r.s.rSharpe, 2), '風險調整後報酬'])
        assert.ok(r.s.rSharpe < 0)

        //2筆已結算而日報酬相同者, 標準差為0而夏普值無從計算; 摘要之值仍為0
        for (let mks of [[win, win], [loss, loss], [win, win, [4, 200, 50]]]) {
            r = await cardsOf(86400, mks)
            assert.deepEqual([r.kp['夏普值'], r.s.rSharpe, r.s.numTradeFin], [['無', '風險調整後報酬'], 0, 2])
            assert.equal(r.kp['勝率'][0], r.s.rWin)
        }
        //對照: 全勝而日報酬不同者照摘要之值; 平均恰為0而有標準差者為0.00
        r = await cardsOf(86400, [win, [3, 97, 50]])
        assert.ok(r.s.rWin === '100.00%' && r.s.rSharpe > 0)
        assert.equal(r.kp['夏普值'][0], dig(r.s.rSharpe, 2))
        for (let [p, text] of [[{ rSharpe: 0, rWin: '50.00%' }, '0.00'], [{ rSharpe: 0, rWin: '100.00%' }, '無'], [{ rSharpe: 0, rWin: '0.00%' }, '無'], [{ rSharpe: 0.001, rWin: '100.00%' }, '0.00'], [{ rSharpe: 10, rWin: '100.00%' }, '10.00']]) {
            let ts = tokenize(summary(buildS({ numTradeFin: 12, ...p }))).filter((v) => v.text !== undefined && v.text.trim() !== '').map((v) => v.text)
            assert.equal(ts[ts.indexOf('夏普值') + 1], text, JSON.stringify(p))
        }
    })

})
