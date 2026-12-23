import assert from 'assert'
import fs from 'fs'
import path from 'path'
import calcOrders from '../src/calcOrders.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummary from '../src/calcOrdersSummary.mjs'
import genReportCore from '../src/genReportCore.mjs'
import ott from '../src/ott.mjs'
import { t00, t20, buildArrOhlc, buildOrders, buildFdTmp } from './unit-setup.mjs'


//規格來源: src/genReportCore.mjs
//  genReportCore(r, fpOut): 讀取src內tmp.html與render*.js模板, 置換{name}/{orders}/{summary}後寫出html
//  規則帳本R-OUT-03: 佔位符以單趟代入(值內含其他佔位符或'$&'等取代樣式者原樣保留); name為純文字, HTML特殊字元轉為實體; 內嵌JSON之'<'寫為跳脫碼, 解析後之值不變


let fdTmp = buildFdTmp('genReportCore')


describe('genReportCore', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('置換模板{name}/{orders}/{summary}後寫出html', async function() {
        let orders = await calcOrders(buildArrOhlc(), buildOrders(), { uIni: 1000 })
        orders = calcOrdersRatio(ott, orders)
        let summary = calcOrdersSummary(1000, orders, t00, t20)
        let fpOut = path.resolve(fdTmp, 'report.html')
        genReportCore({ name: '單元測試報告', orders, summary }, fpOut)
        assert.ok(fs.existsSync(fpOut))
        let h = fs.readFileSync(fpOut, 'utf8')
        assert.ok(h.includes('單元測試報告'))
        assert.ok(!h.includes('{orders}'))
        assert.ok(!h.includes('{summary}'))
        assert.ok(h.includes(t00)) //orders已注入
    })

    //gen, 產出報表並取出標題與內嵌之orders、summary原文
    let gen = (name, orders, summary) => {
        let fpOut = path.resolve(fdTmp, 'gen', 'report.html') //資料夾不存在, 應自動建立
        genReportCore({ name, orders, summary }, fpOut)
        let h = fs.readFileSync(fpOut, 'utf8')
        let pick = (re) => {
            let m = h.match(re)
            assert.ok(m !== null, String(re))
            return m[1]
        }
        return {
            h,
            title: pick(/<h1[^>]*>\s*(.*?)\s*<\/h1>/s),
            jsOrders: pick(/^ *let orders = (.*)$/m),
            jsSummary: pick(/^ *let summary = (.*)$/m),
        }
    }

    it('R-OUT-03: name為純文字, HTML特殊字元轉為實體, 不可插入標籤; 非字串以String轉換', function() {
        let r = gen(`<img src=x onerror="a('1')">&\``, [], {})
        assert.strictEqual(r.title, '&#x3C;img src=x onerror=&#x22;a(&#x27;1&#x27;)&#x22;&#x3E;&#x26;&#x60;')
        assert.strictEqual(gen('全部策略 A-1', [], {}).title, '全部策略 A-1') //一般文字原樣(中文不轉實體)
        assert.strictEqual(gen(123, [], {}).title, '123')
    })

    it('R-OUT-03: 單趟代入, 值內之佔位符與取代樣式原樣保留', function() {
        let names = ['{orders}', '{summary}{name}', '{renderSummary}', '$$ $1 $\'']
        for (let nm of names) {
            assert.strictEqual(gen(nm, [{ sid: 's' }], { a: 1 }).title, nm.replace(`'`, '&#x27;'), nm)
        }
        let orders = [{ sid: '$& $\' $` $$ {summary} {name}' }]
        let summary = { note: '{orders} $&' }
        let r = gen('n', orders, summary)
        assert.deepStrictEqual(JSON.parse(r.jsOrders), orders)
        assert.deepStrictEqual(JSON.parse(r.jsSummary), summary)
    })

    it('R-OUT-03: 內嵌JSON不含<字元(值內之結束標籤與註解起始不影響頁面), 解析後之值不變', function() {
        let base = gen('n', [], {}).h.split('</script>').length
        let orders = [{ sid: '</script><script>x()</script>', b: '<!--' }]
        let summary = { '</script>': '<b>' }
        let r = gen('n', orders, summary)
        assert.ok(!r.jsOrders.includes('<') && !r.jsSummary.includes('<'))
        assert.strictEqual(r.h.split('</script>').length, base) //結束標籤之數量同無訂單者
        assert.deepStrictEqual(JSON.parse(r.jsOrders), orders)
        assert.deepStrictEqual(JSON.parse(r.jsSummary), summary)
    })

})
