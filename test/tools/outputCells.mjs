import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import { mulberry32 } from '../unit-setup.mjs'


//outputCells, 各函數之固定資料與選項(格), 供新舊對拍(cmpOutputs.mjs)與輸出紀錄(genOutputSnap.mjs)共用
//各格之輸入皆於本檔產生而不取自受測之src(K線、因子序列、訂單、已結算之訂單、先觸結果快取、ott參數), 故一個函數改變時只有該函數與內部用到它者之結果改變
//格名為<函數名>|<說明>, 不含流水號; 既有各格之資料、選項與格名不改(輸出紀錄以格名對應), 要另測者另加一格
//亂數為固定種子之mulberry32, 時間為固定字串; 執行當下之時刻(摘要之timeTest)以固定文字取代, 報告檔(含產製時刻)只記有無


dayjs.extend(utc)
let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')


//NAMES, 受測之各檔(預設匯出即該函數; parseCond、ott、barTime另含具名匯出), 即src/outputVersions.mjs之全部鍵
let NAMES = [
    'runStrategy',
    'runStrategies',
    'runStrategiesAndBacktest',
    'calcOrders',
    'calcOrdersRatio',
    'calcOrdersSummary',
    'calcOrdersSummarySimple',
    'calcSummary',
    'closeAndSummaryOrders',
    'genKLinesTpSl',
    'buildKLinesTpSl',
    'loadKLinesTpSl',
    'buildStrategyFastSession',
    'calcBaseUnitQuantity',
    'parseCond',
    'ott',
    'barTime',
    'buildBaseUnitNotional',
]


//loadSrc, 載入一份src(相對路徑以套件根為準), 傳回{ <檔名>: 模組命名空間 }; 該份沒有之檔(較舊之版本)不列
let loadSrc = async (fdSrc) => {
    let fd = path.resolve(root, fdSrc)
    let m = {}
    for (let k of NAMES) {
        let fp = path.join(fd, `${k}.mjs`)
        if (fs.existsSync(fp)) {
            m[k] = await import(pathToFileURL(fp).href)
        }
    }
    return m
}


//ser, 序列化為字串(不同之值必得不同字串: 含-0與0、NaN與null、鍵序、型別陣列與一般陣列)
let ser = (v) => {
    let t = typeof v
    if (v === null) {
        return 'null'
    }
    if (t === 'number') {
        return Object.is(v, -0) ? '-0' : String(v)
    }
    if (t === 'string') {
        return JSON.stringify(v)
    }
    if (Array.isArray(v)) {
        return `[${v.map(ser).join(',')}]`
    }
    if (ArrayBuffer.isView(v)) {
        return `<${v.constructor.name}>[${Array.from(v).map(ser).join(',')}]`
    }
    if (v instanceof Map) {
        return `<Map>${ser([...v])}`
    }
    if (t === 'object') {
        return `{${Object.keys(v).map((k) => `${JSON.stringify(k)}:${ser(v[k])}`).join(',')}}`
    }
    if (t === 'function') {
        return '<function>'
    }
    return `<${t} ${String(v)}>`
}


//capture, 執行並取回{ val }或{ err }
let capture = async (fn) => {
    try {
        return { val: await fn() }
    }
    catch (err) {
        return { err: `${err && err.name}: ${err && err.message}` }
    }
}


//timeAt, 第i根之時間; fixOtt, 各函數之ott參數之固定替身(dayjs之UTC模式, 與主機時區無關)
let timeAt = (i, stepSec = 14400) => new Date(Date.UTC(2020, 0, 1) + i * stepSec * 1000).toISOString().slice(0, 19)
let fixOtt = (t) => dayjs.utc(t)


//genData, K線與兩個因子序列(各時間點以0.85之機率存在, 末根必有, 使數據檔之共同範圍即K線之起訖)
let genData = (seed, { n = 120, c0 = 100, stepSec = 14400, w = 0.08 } = {}) => {
    let rng = mulberry32(seed)
    let arr = []
    let c = c0
    for (let i = 0; i < n; i++) {
        let o = c
        c = o * (1 + (rng() - 0.5) * w)
        arr.push({ time: timeAt(i, stepSec), Open: o, High: Math.max(o, c) * (1 + rng() * w * 0.3), Low: Math.min(o, c) * (1 - rng() * w * 0.3), Close: c })
    }
    let serieses = {}
    for (let key of ['sigA', 'sigB']) {
        serieses[key] = arr.filter((v, i) => rng() < 0.85 || i === n - 1).map((v) => ({ time: v.time, param: rng() }))
    }
    return { arr, serieses, stepSec }
}


//holeData, 含缺值之K線與因子序列(由genData導出): 每9根有1根之一欄為缺值, 欄與缺法依序輪替
let holeData = ({ arr, serieses, stepSec }) => {
    let holes = [['High', null], ['Low', ''], ['Close', undefined], ['High', NaN], ['Low', 'x']]
    let bads = [null, '', undefined, NaN, 'x']
    return {
        arr: arr.map((v, i) => (i % 9 === 4 ? { ...v, [holes[Math.floor(i / 9) % 5][0]]: holes[Math.floor(i / 9) % 5][1] } : v)),
        serieses: Object.fromEntries(Object.entries(serieses).map(([k, vs]) => [k, vs.map((v, i) => (i % 7 === 3 ? { ...v, param: bads[Math.floor(i / 7) % 5] } : v))])),
        stepSec,
    }
}


//genOrders, 每5根下一單(多空交替、各單之uTrade相異)
let genOrders = (arr) => arr.filter((v, i) => i % 5 === 1 && Number.isFinite(v.Close)).map((v, k) => {
    let mode = k % 2 === 0 ? 'long' : 'short'
    let s = mode === 'long' ? 1 : -1
    let uTrade = 10 + k * 3.7
    return {
        mode,
        timeStart: v.time,
        priceStart: v.Close,
        uTrade,
        rTakeProfit: 0.03,
        priceTakeProfit: v.Close * (1 + s * 0.03),
        rStopLoss: 0.02,
        priceStopLoss: v.Close * (1 - s * 0.02),
        timeEnd: '',
        priceEnd: '',
        modeResult: '',
        rFee: 0.0005,
        uFee: 0.0005 * uTrade,
    }
})


//genSettled, 已結算之訂單(出場、盈虧、累計、持倉天數與等效日盈虧比例, 由本檔自行計算, 只求合理而固定, 不作為受測函數之對照值)
let genSettled = (arr, uIni = 1000) => {
    let cumu = 0
    return genOrders(arr).map((o) => {
        let s = o.mode === 'long' ? 1 : -1
        let i0 = arr.findIndex((v) => v.time === o.timeStart)
        let hit = (v) => (s * (s === 1 ? v.Low : v.High) <= s * o.priceStopLoss ? 'priceStopLoss' : (s * (s === 1 ? v.High : v.Low) >= s * o.priceTakeProfit ? 'priceTakeProfit' : ''))
        let g = arr.find((v, i) => i > i0 && hit(v) !== '')
        if (!g) {
            return o
        }
        let priceEnd = o[hit(g)]
        let u = o.uTrade * s * (priceEnd / o.priceStart - 1) - 2 * o.uFee
        cumu += u
        let r = u / o.uTrade
        let dayHold = Math.floor(Date.parse(`${g.time}Z`) / 86400000) - Math.floor(Date.parse(`${o.timeStart}Z`) / 86400000) + 1
        return { ...o, timeEnd: g.time, priceEnd, modeResult: u < 0 ? 'loss' : 'profit', uProfitOrLoss: u, rProfitOrLoss: r, uCumuProfitOrLoss: cumu, rCumuProfitOrLoss: `${(cumu / uIni * 100).toFixed(2)}%`, uEquity: uIni + cumu, dayHold, rProfitOrLossDay: (1 + r) ** (1 / dayHold) - 1 }
    })
}


//genCache, 先觸結果快取之內容(buildKLinesTpSl所寫之形狀)
let genCache = (arr, tps, modes) => {
    let bars = {}
    arr.forEach((v, i) => {
        bars[v.time] = { close: v.Close === undefined ? null : v.Close }
        for (let mode of modes) {
            let s = mode === 'long' ? 1 : -1
            for (let tp of tps) {
                let sl = v.Close * (1 - s * tp / 100)
                let win = v.Close * (1 + s * tp / 100)
                let g = arr.find((x, j) => j > i && ((s === 1 ? x.Low <= sl : x.High >= sl) || (s === 1 ? x.High >= win : x.Low <= win)))
                let w = !g ? -1 : ((s === 1 ? g.Low <= sl : g.High >= sl) ? 0 : 1)
                bars[v.time][`${mode}_${tp}`] = { win: w, timeEnd: g ? g.time : null }
            }
        }
    })
    return { meta: { keyOhlc: 'ohlc', ts: arr[0].time, te: arr[arr.length - 1].time, tps, modes, nBars: arr.length }, bars }
}


//fixSummary, 摘要之timeTest(執行當下之時刻)以其型別取代
let fixSummary = (s) => (s && Object.hasOwn(s, 'timeTest') ? { ...s, timeTest: typeof s.timeTest } : s)


//writeData, 寫出數據資料夾, 傳回{ fdOhlc, fdParam, fdTest }
let writeData = (fd, { arr, serieses }) => {
    let r = { fdOhlc: path.join(fd, 'data-ohlc'), fdParam: path.join(fd, 'data-param'), fdTest: path.join(fd, 'result') }
    fs.mkdirSync(r.fdOhlc, { recursive: true })
    fs.mkdirSync(r.fdParam, { recursive: true })
    fs.writeFileSync(path.join(r.fdOhlc, 'ohlc.json'), JSON.stringify(arr))
    Object.entries(serieses).forEach(([k, vs]) => fs.writeFileSync(path.join(r.fdParam, `${k}.json`), JSON.stringify(vs)))
    return r
}


//readFiles, 輸出夾內各檔{ 檔名: 內容 }; timeTest以空字串取代, 報告檔只記有無
let readFiles = (fd) => (!fs.existsSync(fd) ? {} : Object.fromEntries(fs.readdirSync(fd).sort().map((k) => [k, k.endsWith('.html') ? '<html>' : fs.readFileSync(path.join(fd, k), 'utf8').replace(/("timeTest": ?)"[^"]*"/g, '$1""')])))


//genCells, 全部格: { id, name, key, run }, run(m, fd)以該份src之各模組m執行(fd為空之暫存夾), 傳回計算結果
let genCells = () => {
    let cells = []
    let add = (name, key, run) => cells.push({ id: `${name}|${key}`, name, key, run })
    let clone = (v) => structuredClone(v)

    //各組資料: base為每根4小時, high為高價位, day為每根1日, flat為價格不變(訂單皆未平倉), hole為含缺值, zone為帶時差之時間
    let base = genData(11)
    let datas = {
        base,
        high: genData(12, { n: 90, c0: 60000 }),
        day: genData(13, { n: 60, c0: 2000, stepSec: 86400 }),
        flat: genData(14, { n: 40, w: 0 }),
        hole: holeData(genData(15)),
        zone: { ...base, arr: base.arr.map((v) => ({ ...v, time: `${v.time}+08:00` })), serieses: Object.fromEntries(Object.entries(base.serieses).map(([k, vs]) => [k, vs.map((v) => ({ ...v, time: `${v.time}+08:00` }))])) },
    }
    let condss = {
        and: [{ key: 'sigA', sym: '>', th: 0.4, opr: 'and' }, { key: 'sigB', sym: '<', th: '0.7' }],
        or: [{ key: 'sigA', sym: '>', th: 0.8, opr: 'or' }, { key: 'sigB', sym: '<', th: 0.2, opr: 'or' }],
    }
    let st = { uIni: 1000, uTrade: 22, rTakeProfit: 0.03, rStopLoss: 0.02, rFee: 0.0005 }
    let unit = { rule: { stepSize: 0.001, minQty: '0.001', minNotional: 20 }, units: 2 }
    let getSeries = (d) => async (key) => {
        if (key === 'ohlc') {
            return clone(d.arr)
        }
        if (d.serieses[key]) {
            return clone(d.serieses[key])
        }
        throw new Error('invalid key')
    }
    let modes = ['long', 'short']
    let rangeOf = (d) => [d.arr[0].time, d.arr[d.arr.length - 1].time]
    let spanOf = (d) => ({ intervalSec: d.stepSec, timeBasis: 'span' })

    //runStrategy、buildStrategyFastSession: 各組資料 × 方向 × 條件
    let runSt = async (m, d, strategy, opt) => {
        let r = await m.runStrategy.default(fixOtt, { keyOhlc: 'ohlc', ...strategy }, getSeries(d), opt)
        return { ...r, summary: fixSummary(r.summary) }
    }
    let runFast = (m, d, mode, input, opt, optSession = {}) => {
        let s = m.buildStrategyFastSession.default({ arrOhlc: clone(d.arr), mode, serieses: clone(d.serieses), ...optSession })
        return { keys: Object.keys(s), r: s.evaluate(input, opt) }
    }
    let inFast = { conds: condss.and, tp: 0.03, sl: 0.02 }
    for (let [dn, d] of Object.entries(datas)) {
        for (let mode of modes) {
            for (let [cn, conds] of Object.entries(condss)) {
                add('runStrategy', `${dn}|${mode}|${cn}`, (m) => runSt(m, d, { mode, conds, settings: st }))
                add('buildStrategyFastSession', `${dn}|${mode}|${cn}|withOrders`, (m) => runFast(m, d, mode, { ...inFast, conds, settings: { uIni: 1000, uTrade: 22, rFee: 0.0005 } }, { withOrders: true }))
            }
        }
        add('runStrategy', `${dn}|unit,span`, (m) => runSt(m, d, { mode: 'long', conds: condss.or, settings: { ...st, unit, ...spanOf(d) } }))
        add('buildStrategyFastSession', `${dn}|unit,span`, (m) => runFast(m, d, 'long', { ...inFast, conds: condss.or, settings: { uIni: 1000, unit, rFee: 0.0005, ...spanOf(d) } }))
    }
    let sLong = { mode: 'long', conds: condss.and, settings: st }
    add('runStrategy', 'settings未給', (m) => runSt(m, base, { mode: 'long', conds: condss.and }))
    add('runStrategy', '數字字串', (m) => runSt(m, base, { ...sLong, settings: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, ` ${v} `])) }))
    add('runStrategy', '沒有觸發', (m) => runSt(m, base, { ...sLong, conds: [{ key: 'sigA', th: 2 }] }))
    add('runStrategy', 'withSummary=false', (m) => runSt(m, base, sLong, { withSummary: false }))
    add('runStrategy', 'withCalcOrderProfitOrLoss=false', (m) => runSt(m, base, sLong, { withCalcOrderProfitOrLoss: false }))
    add('runStrategy', 'mode=null', (m) => runSt(m, base, { ...sLong, mode: null }))
    add('runStrategy', 'th=NaN', (m) => runSt(m, base, { ...sLong, conds: [{ key: 'sigA', th: NaN }] }))
    add('runStrategy', 'K線時間重複', (m) => runSt(m, { ...base, arr: [base.arr[0], ...base.arr] }, sLong))
    add('buildStrategyFastSession', '預設設定', (m) => runFast(m, base, 'long', inFast))
    add('buildStrategyFastSession', '數字字串', (m) => runFast(m, base, 'short', { conds: condss.and, tp: '0.03', sl: ' 0.02 ', settings: { uIni: '1000', uTrade: '22', rFee: '0.0005' } }, { withOrders: true }, { tpsls: [{ tp: '0.03', sl: 0.02 }] }))
    add('buildStrategyFastSession', '沒有觸發', (m) => runFast(m, base, 'long', { ...inFast, conds: [{ key: 'sigA', th: 2 }] }, { withOrders: true }))
    add('buildStrategyFastSession', 'tp=null', (m) => runFast(m, base, 'long', { ...inFast, tp: null }))
    add('buildStrategyFastSession', '條件鍵不存在', (m) => runFast(m, base, 'long', { ...inFast, conds: [{ key: 'x' }] }))

    //runStrategies、runStrategiesAndBacktest
    let sts = (d, extra = {}) => [
        { sid: 'a', mode: 'long', keyOhlc: 'ohlc', conds: condss.and, settings: { ...st, ...extra } },
        { sid: 'b', mode: 'short', keyOhlc: 'ohlc', conds: condss.or, settings: { ...st, uTrade: 44, ...extra } },
    ]
    let runSts = async (m, d, strategies, opt) => {
        let r = await m.runStrategies.default(fixOtt, strategies, getSeries(d), opt)
        return { ...r, summary: fixSummary(r.summary) }
    }
    let runBt = async (m, fd, d, strategies, opt) => {
        let { fdOhlc, fdParam, fdTest } = writeData(fd, d)
        let r = await m.runStrategiesAndBacktest.default(fixOtt, fdOhlc, fdParam, strategies, ...rangeOf(d), fdTest, opt)
        return { ...r, summary: fixSummary(r.summary), files: readFiles(fdTest) }
    }
    for (let [dn, d] of Object.entries(datas)) {
        add('runStrategies', dn, (m) => runSts(m, d, sts(d)))
        if (dn !== 'zone') { //數據檔之起訖只收不帶時差之時間
            add('runStrategiesAndBacktest', dn, (m, fd) => runBt(m, fd, d, sts(d)))
        }
    }
    let skip = (d) => [...sts(d), { sid: 'c', mode: 'long', keyOhlc: 'ohlc', conds: [{ key: 'none' }], settings: st }, { sid: 'd' }]
    add('runStrategies', 'span', (m) => runSts(m, base, sts(base, spanOf(base))))
    add('runStrategies', '含略過之策略', (m) => runSts(m, base, skip(base)))
    add('runStrategies', 'withSummary=false', (m) => runSts(m, base, sts(base), { withSummary: false }))
    add('runStrategies', 'uTrade=0', (m) => runSts(m, base, sts(base, { uTrade: 0 })))
    add('runStrategiesAndBacktest', '含略過之策略', (m, fd) => runBt(m, fd, base, skip(base)))
    add('runStrategiesAndBacktest', '只寫摘要', (m, fd) => runBt(m, fd, base, sts(base, spanOf(base)), { writeOrders: false, writeReport: false }))
    add('runStrategiesAndBacktest', '策略為空陣列', (m, fd) => runBt(m, fd, base, []))

    //calcOrders、calcOrdersRatio、calcOrdersSummary、calcOrdersSummarySimple、calcSummary、closeAndSummaryOrders
    let runClose = async (m, fd, d, orders, opt) => {
        let { fdOhlc, fdParam, fdTest } = writeData(fd, d)
        let r = await m.closeAndSummaryOrders.default(fixOtt, fdOhlc, fdParam, 1000, ...rangeOf(d), 'ohlc', orders, fdTest, opt)
        return { r, files: readFiles(fdTest) }
    }
    for (let [dn, d] of Object.entries(datas)) {
        let full = dn === 'hole' ? datas.base : d //已結算之訂單由沒有缺值之K線產生, 再令部分欄位為缺值
        let settled = () => (dn === 'hole' ? genSettled(full.arr).map((o, i) => (i % 5 === 2 ? { ...o, timeEnd: '', modeResult: [null, '', undefined][i % 3] } : o)) : genSettled(full.arr))
        let runSum = (name, fn) => (m) => {
            let os = settled()
            let r = fn(m[name].default, os)
            return { r, orders: os }
        }
        add('calcOrders', dn, async (m) => m.calcOrders.default(clone(d.arr), genOrders(d.arr)))
        for (let [bn, opt] of [['default', undefined], ['span', spanOf(d)]]) {
            add('calcOrdersRatio', `${dn}|${bn}`, (m) => m.calcOrdersRatio.default(fixOtt, settled(), opt))
            add('calcOrdersSummary', `${dn}|${bn}`, runSum('calcOrdersSummary', (f, os) => f(1000, os, ...rangeOf(full), opt)))
            add('calcOrdersSummarySimple', `${dn}|${bn}`, runSum('calcOrdersSummarySimple', (f, os) => f(1000, os, ...rangeOf(full), opt)))
            add('calcSummary', `${dn}|${bn}`, async (m) => {
                let os = settled()
                return { r: fixSummary(await m.calcSummary.default(fixOtt, 1000, os, ...rangeOf(full), opt)), orders: os }
            })
        }
        if (dn !== 'zone') {
            add('closeAndSummaryOrders', dn, (m, fd) => runClose(m, fd, d, genOrders(d.arr)))
        }
    }
    add('calcOrders', 'uIni=\'500\'', (m) => m.calcOrders.default(clone(base.arr), genOrders(base.arr), { uIni: '500' }))
    add('calcOrders', '沒有訂單', (m) => m.calcOrders.default(clone(base.arr), []))
    add('calcOrders', 'mode=null', (m) => m.calcOrders.default(clone(base.arr), genOrders(base.arr).map((o) => ({ ...o, mode: null }))))
    add('calcOrdersRatio', 'timeBasis=\'span\'而無intervalSec', (m) => m.calcOrdersRatio.default(fixOtt, genSettled(base.arr), { timeBasis: 'span' }))
    for (let name of ['calcOrdersSummary', 'calcOrdersSummarySimple']) {
        add(name, '沒有訂單', (m) => m[name].default('1000', [], ...rangeOf(base)))
        add(name, 'uIni=null', (m) => m[name].default(null, genSettled(base.arr), ...rangeOf(base)))
    }
    add('calcSummary', '沒有訂單', async (m) => fixSummary(await m.calcSummary.default(fixOtt, '1000', [], ...rangeOf(base))))
    add('calcSummary', 'uIni=null', (m) => m.calcSummary.default(fixOtt, null, genSettled(base.arr), ...rangeOf(base)))
    add('closeAndSummaryOrders', 'span,只寫訂單與摘要', (m, fd) => runClose(m, fd, datas.day, genOrders(datas.day.arr), { ...spanOf(datas.day), writeReport: false }))
    add('closeAndSummaryOrders', '起訖不為每根時長之倍數', (m, fd) => runClose(m, fd, base, genOrders(base.arr), { intervalSec: 86400 }))

    //genKLinesTpSl、buildKLinesTpSl、loadKLinesTpSl
    let runBuild = async (m, fd, d, opt) => {
        let { fdOhlc, fdParam, fdTest } = writeData(fd, d)
        let [ts, te] = rangeOf(d)
        let r = await m.buildKLinesTpSl.default(fdOhlc, fdParam, path.join(fdTest, 'cache.json'), { keyOhlc: 'ohlc', ts, te, ...opt })
        return { r, files: readFiles(fdTest) }
    }
    let runLoad = (m, d, mode, tpsl, opt) => {
        let s = m.loadKLinesTpSl.default(genCache(d.arr, [2, 3], modes))
        return s.ordersFromBars(mode, tpsl, d.arr.filter((v, i) => i % 3 === 0).map((v) => v.time), opt)
    }
    for (let [dn, d] of Object.entries(datas)) {
        for (let mode of modes) {
            add('genKLinesTpSl', `${dn}|${mode}`, (m) => m.genKLinesTpSl.default(clone(d.arr), { tp: 0.03, sl: 0.02, mode }))
            add('loadKLinesTpSl', `${dn}|${mode}`, (m) => runLoad(m, d, mode, 2, { uTrade: 22, uIni: 1000, rFee: 0.0005 }))
        }
        if (dn !== 'zone') {
            add('buildKLinesTpSl', dn, (m, fd) => runBuild(m, fd, d, { tps: [2, '3'], modes: ['short', 'long'] }))
        }
        add('loadKLinesTpSl', `${dn}|meta,bars`, (m) => {
            let s = m.loadKLinesTpSl.default(genCache(d.arr, [2], ['long']))
            return { keys: Object.keys(s), meta: s.meta, bars: s.bars }
        })
    }
    for (let [key, opt] of Object.entries({ 'mode未給': { tp: '0.03', sl: 0.02 }, 'tp=null': { tp: null, sl: 0.02 }, 'sl=null': { tp: 0.03, sl: null, mode: 'short' }, 'tp未給': { sl: 0.02 }, 'tp與sl皆為null': { tp: null, sl: null } })) {
        add('genKLinesTpSl', key, (m) => m.genKLinesTpSl.default(clone(base.arr), opt))
    }
    add('buildKLinesTpSl', 'tps與modes未給', (m, fd) => runBuild(m, fd, datas.flat, {}))
    add('buildKLinesTpSl', '起訖為部分區間', (m, fd) => runBuild(m, fd, base, { ts: base.arr[10].time, te: base.arr[50].time, tps: [3], modes: ['long'] }))
    add('buildKLinesTpSl', 'ts=null', (m, fd) => runBuild(m, fd, base, { ts: null }))
    for (let [key, opt] of Object.entries({ 'opt未給': undefined, 'unit': { uIni: 1000, unit }, 'maxExitTime,skipSort': { maxExitTime: base.arr[60].time, skipSort: true }, 'uIni=0': { uIni: 0 } })) {
        add('loadKLinesTpSl', key, (m) => runLoad(m, base, 'long', 3, opt))
    }
    add('loadKLinesTpSl', '沒有該組合', (m) => runLoad(m, base, 'long', 9))

    //calcBaseUnitQuantity、buildBaseUnitNotional
    let prices = [0.00012, 0.5, 1, 1999, '1999.5', 60000, 123456.789]
    let rules = [{ stepSize: 0.001, minQty: 0.001, minNotional: 20 }, { stepSize: '1', minQty: 10, minNotional: ' 5 ' }, { stepSize: 0.1, minQty: 0.3, minNotional: 100 }]
    let opts = [undefined, { buffer: 0 }, { buffer: '0.25', units: '3' }, { buffer: null, units: null }]
    add('calcBaseUnitQuantity', '價格、規則與選項之各組合', async (m) => {
        let rs = []
        for (let price of prices) {
            for (let rule of rules) {
                for (let opt of opts) {
                    rs.push(await capture(() => m.calcBaseUnitQuantity.default(price, rule, opt)).then((r) => (r.err ? 'rejected' : r.val)))
                }
            }
        }
        return rs
    })
    add('calcBaseUnitQuantity', 'default', (m) => m.calcBaseUnitQuantity.default(1999, rules[0]))
    add('calcBaseUnitQuantity', 'price=null', (m) => m.calcBaseUnitQuantity.default(null, rules[0]))
    add('calcBaseUnitQuantity', 'stepSize=0', (m) => m.calcBaseUnitQuantity.default(1, { ...rules[0], stepSize: 0 }))
    for (let [key, u] of Object.entries({ 'default': { rule: rules[0] }, 'buffer,units': { rule: rules[1], buffer: '0.25', units: 3 }, 'buffer=null,units=null': { rule: rules[2], buffer: null, units: null }, 'rule=null': { rule: null } })) {
        add('buildBaseUnitNotional', key, (m) => {
            let bu = m.buildBaseUnitNotional.default(u)
            return { keys: Object.keys(bu), key: bu.key, unit: bu.unit, ns: prices.map((p) => bu.getNotional(p)) }
        })
    }

    //parseCond(含具名匯出parseMode、chkMode、parseKeyCond)
    for (let [key, cond] of Object.entries({ 'default': { key: 'sig' }, 'sym=<,th=\'0.5\'': { key: 'sig', sym: '<', th: '0.5' }, 'th=-0,opr=or': { key: 'sig', sym: '>', th: -0, opr: 'or' }, 'th=null,opr=null': { key: 'sig', th: null, opr: null }, 'cond=null': null, 'sym=null': { key: 'sig', sym: null }, 'th=空字串': { key: 'sig', th: '' }, 'opr=OR': { key: 'sig', opr: 'OR' } })) {
        add('parseCond', key, (m) => m.parseCond.default(cond, 'conds', 0))
        add('parseCond', `parseKeyCond|${key}`, (m) => m.parseCond.parseKeyCond(cond, 'conds', 0))
    }
    add('parseCond', 'parseMode', (m) => modes.map((v) => m.parseCond.parseMode(v, 'mode')))
    add('parseCond', 'parseMode|null', (m) => m.parseCond.parseMode(null, 'mode'))
    add('parseCond', 'chkMode', (m) => ['long', 'short', 'LONG', '', null, undefined].map((v) => m.parseCond.chkMode(v, 'mode') === ''))

    //ott(含具名匯出buildOtt; nowTpeStr、nowTpeStrp為當下時刻, 不列; 所得物件其後之日加減為dayjs之運算, 跨日光節約者隨主機時區而異, 亦不列)
    let ts = ['2020-01-01', '2020-01-01T20:00:00', '2020-01-01T20:00:00.123', '2020-01-01T20:00:00Z', '2020-07-15T12:00:00.500-04:00', '1974-04-01T00:30:00', '2026-03-08T02:30:00', '2026-11-01T01:30:00', '0099-06-01T00:00:00', 0, 1577880000000, '', 'x', '2020-02-30T00:00:00', NaN, true, {}, []]
    let showOtt = (f) => ts.map((t) => {
        let d = f(t)
        return [d.isValid(), d.valueOf(), d.format('YYYY-MM-DDTHH:mm:ss.SSSZ'), d.utcOffset(), d.diff(f('2020-01-01T00:00:00'), 'hour')]
    })
    add('ott', 'default', (m) => showOtt(m.ott.default))
    for (let tz of ['Asia/Taipei', 'America/New_York', 'UTC']) {
        add('ott', `buildOtt|${tz}`, (m) => showOtt(m.ott.buildOtt(tz)))
    }
    add('ott', 'buildOtt|null', (m) => showOtt(m.ott.buildOtt(null)))

    //barTime(含具名匯出)
    let times = ['2020-01-01', '2020-01-01T04:00:00', '2020-01-01T04:00:00.500', '2020-01-01T04:00:00Z', '2020-01-01T12:00:00+08:00', '2020-01-02T00:00:00.000Z', '2020-13-01', '', 'x', null, undefined, 5]
    for (let [key, v] of Object.entries({ 'default': undefined, 'opt=null': null, 'intervalSec=\'86400\',span': { intervalSec: '86400', timeBasis: 'span' }, 'intervalSec=null,timeBasis=null': { intervalSec: null, timeBasis: null }, 'intervalSec=59': { intervalSec: 59 }, 'timeBasis=span': { timeBasis: 'span' } })) {
        add('barTime', key, (m) => m.barTime.default(v))
    }
    add('barTime', 'isBarTime', (m) => times.map((v) => m.barTime.isBarTime(v)))
    add('barTime', 'cmpBarTime,isSameBarTime', (m) => times.map((a) => times.map((b) => [m.barTime.cmpBarTime(a, b), m.barTime.isSameBarTime(a, b)])))
    add('barTime', 'chkTimeRange', async (m) => {
        let rs = []
        for (let a of times) {
            for (let b of times) {
                rs.push(await capture(() => m.barTime.chkTimeRange(a, b)).then((r) => (r.err ? 'rejected' : r.val)))
            }
        }
        return rs
    })
    add('barTime', 'sortByBarTime', (m) => m.barTime.sortByBarTime([...times].reverse().map((t, i) => ({ t, i })), 't'))
    add('barTime', 'accumByBarTime', (m) => m.barTime.accumByBarTime([['2020-01-02T00:00:00Z', 1.1], ['2020-01-01T04:00:00Z', 2.2], ['2020-01-01T12:00:00+08:00', -0.3], ['2020-01-02T00:00:00Z', -1.1]]))
    add('barTime', 'buildAlignBarTime', (m) => times.map(m.barTime.buildAlignBarTime(['2020-01-01T00:00:00Z', '2020-01-01T04:00:00Z', '2020-01-02T00:00:00Z'])))
    for (let [key, arr] of Object.entries({ 遞增: base.arr, 重複: [base.arr[0], base.arr[0]], 混用: [base.arr[0], { time: '2020-01-02T00:00:00Z' }], 時間為null: [base.arr[0], { time: null }, base.arr[1]] })) {
        add('barTime', `chkOhlcTime|${key}`, (m) => m.barTime.chkOhlcTime(clone(arr), 'arrOhlc', 'all'))
    }
    add('barTime', 'calcBtDays', (m) => [['2020-01-01T00:00:00', '2020-01-31T20:00:00'], ['2020-01-01', '2020-01-01'], ['x', '2020-01-01']].flatMap(([a, b]) => [{ intervalSec: null, timeBasis: 'open' }, { intervalSec: 14400, timeBasis: 'span' }].map((bt) => m.barTime.calcBtDays(a, b, bt))))
    add('barTime', 'calcDayHoldSpan,calcDayHoldOpen', (m) => [['2020-01-01T20:00:00', '2020-01-02T00:00:00'], ['2020-01-01T00:00:00', '2020-01-03T04:00:00'], ['2020-01-01T00:00:00', '2020-01-01T00:00:00']].map(([a, b]) => [m.barTime.calcDayHoldSpan(a, b), m.barTime.calcDayHoldOpen(fixOtt, a, b)]))

    let ids = cells.map((v) => v.id)
    if (new Set(ids).size !== ids.length) {
        throw new Error('invalid cells: must have unique ids')
    }
    return cells
}


export { NAMES, loadSrc, ser, capture, genCells }
