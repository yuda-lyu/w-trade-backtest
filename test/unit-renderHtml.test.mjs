import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import dayjs from 'dayjs'
import _ from 'lodash-es'
import cdbl from 'wsemi/src/cdbl.mjs'
import dig from 'wsemi/src/dig.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import genReportCore from '../src/genReportCore.mjs'
import { t00, t04, buildFdTmp } from './unit-setup.mjs'


//規格來源: 規則帳本R-OUT-05, src/renderOrdersTable.js、src/renderSummary.js、src/renderOrdersTimeline.js(報告頁內執行之腳本, 由genReportCore內嵌於html)
//  R-OUT-05: 以innerHTML組字串之處, 使用端提供之文字(訂單各欄之值如sid、摘要各欄之值、無對應名稱之欄名)以純文字顯示, 其中之標籤與實體不生效; 數值欄之顯示不變;
//    由頁面作者給定而本為HTML者(columnTranslations、formatters之回傳值)原樣輸出
//  不開瀏覽器: 以vm執行腳本, 以最小之DOM替身取得innerHTML, 再以標籤與文字之切分檢查


let fdTmp = buildFdTmp('renderHtml')

//EVIL, 含HTML特殊字元之文字: 標籤、閉合外層之標籤、實體、引號
let EVIL = [`<img src=x onerror="x('1')">`, `</td></tr></tbody></table><script>x()</script>`, `&lt;b&gt; &amp; & "q" 'q'`, '<!-- x -->', 'a<b']

//mkWindow, 頁面全域物件之替身(報告頁以CDN載入lodash、wsemi與dayjs; 此處用已安裝者)
let mkWindow = () => ({ _, wsemi: { cdbl, dig, isearr, isestr, isnum, isEle: (v) => v !== null && typeof v === 'object' }, dayjs })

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

//cellsOf, 取出前n個td(或th)之文字(其內不應有標籤, 有則視為失敗); opt.columns短於預設時其後仍為預設各欄, 故只取所給之欄數
let cellsOf = (h, n = Infinity, name = 'td') => {
    let ts = tokenize(h)
    let r = []
    ts.forEach((t, i) => {
        if (r.length < n && t.tag !== undefined && t.tag.startsWith(`<${name} `)) {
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
        assert.deepEqual(cellsOf(base, 3), ['o1', 's1', '100.13'])
        for (let v of EVIL) {
            let h = table([buildO({ sid: v })], { columns })
            assert.deepEqual(cellsOf(h, 3), ['o1', v, '100.13'])
            assert.deepEqual(tagsOf(h), tagsOf(base), v)
        }
    })

    it('renderOrdersTable: 預設各欄之值為文字時皆以文字顯示(含數值欄給了文字者)', function() {
        let keys = ['timeStart', 'priceStart', 'uTrade', 'uTradeAll', 'rTakeProfit', 'rStopLoss', 'timeEnd', 'priceEnd', 'uProfitOrLoss', 'uCumuProfitOrLoss', 'uEquity']
        for (let v of EVIL) {
            for (let k of keys) {
                let h = table([buildO({ [k]: v })], { columns: [k] })
                assert.deepEqual(cellsOf(h, 1), [k.startsWith('time') ? v.replace('T', ' ') : v], k)
                assert.deepEqual(namesOf(h), namesOf(table([buildO()], { columns: [k] })), k) //只比標籤名: 數值欄之顏色樣式依值而異
            }
            //mode與modeResult非已知值者顯示空白
            assert.deepEqual(cellsOf(table([buildO({ mode: v, modeResult: v })], { columns: ['mode', 'modeResult'] }), 2), ['', ''])
        }
    })

    it('renderOrdersTable: 數值欄與一般文字之顯示不變', function() {
        let h = table([buildO(), buildO({ mode: 'short', modeResult: 'loss', uProfitOrLoss: -4.123456, uEquity: 0, timeEnd: '', priceEnd: '' })])
        assert.deepEqual(cellsOf(h), [
            'o1', '做多', '2020-01-01 00:00:00', '1234.57', '100.13', '200.25', '5.1%', '3.4%', '2020-01-01 04:00:00', '1297.89', '止盈', '4.1235', '-5.6543', '1004.9877',
            'o2', '做空', '2020-01-01 00:00:00', '1234.57', '100.13', '200.25', '5.1%', '3.4%', '', '', '止損', '-4.1235', '-5.6543', '0.0000',
        ])
        //未走格式化之欄: 數字、布林、null同字串轉換, 無此欄為空白
        assert.deepEqual(cellsOf(table([buildO({ a: 0.1, b: true, c: null })], { columns: ['a', 'b', 'c', 'd'] }), 4), ['0.1', 'true', 'null', ''])
    })

    it('renderOrdersTable: 欄名無對應名稱時以文字顯示; columnTranslations與formatters之回傳值為HTML而原樣輸出', function() {
        let h = table([buildO()], { columns: ['<b>k</b>'] })
        assert.deepEqual(cellsOf(h, 1, 'th'), ['<b>k</b>'])
        let h2 = table([buildO({ sid: 'x' })], { columns: ['priceStart', 'sid'], columnTranslations: { sid: '策略<br>代號' }, formatters: { sid: (v) => `<i>${v}</i>` } })
        assert.ok(h2.includes('開倉價格<br>(USDT)') && h2.includes('策略<br>代號') && h2.includes('<i>x</i>'))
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
            '最大回撤', '55.56 USDT', '最大回撤率', '4.50%', '等效最大回徹率: 6.70%', '最大持倉筆數', '3 筆', '同時出場單數為 6 筆', '最大持倉', '300.13 USDT', '佔本金: 30.01%',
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

})
