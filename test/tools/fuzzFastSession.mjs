import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { mulberry32, buildTimes } from '../unit-setup.mjs'


//隨機對拍工具(規則帳本R-FAST-02、R-FAST-03): 基準版src與待測src之buildStrategyFastSession, 以同一組輸入各建一個session並依序評估,
//  比回傳之序列化(區分-0、NaN、undefined與鍵之順序)或throw之型別與訊息, 另比有狀態之th.valueOf之呼叫次數(th為物件者於入口拒收, 兩邊皆應為0次)、
//  settings.unit之存取子與Proxy之存取序列(只比各欄皆為數值之unit; 非數值之unit屬帳本之已知差異, 只比結果)
//  用法: node test/tools/fuzzFastSession.mjs <基準版src資料夾> [<待測src資料夾, 預設./src>] [--sessions=5000] [--seed=1] [--cap=<位元組>] [--ftcap=<位元組>] [--valid] [--selftest]
//  --valid: conds、tp、sl只產生有效者(conds為非空陣列, sym為'>'、'<'或未給, th為有限數字、數字字串或未給, key為serieses之鍵, opr為'and'、'or'或未給), 序列之param只產生有限數字, unit不產生帶Symbol.toStringTag者; 基準版為1.1.88(含)以前者須給此選項:
//    其後對無效之sym、th、key、opr改為以固定訊息拒收(規則帳本R-COND-01、R-COND-02), 對缺值之param改為該條件不成立(R-MISS-01), 對無效輸入之結果與訊息必不同;
//    又其後判定一般物件只看原型而不讀Symbol.toStringTag(規則帳本R-BU-01), 故存取序列只比各欄之讀取, 不比判型之讀取
//  --cap: 複製待測src至test/_tmp下並將MASK_CACHE_MAX_BYTES改為指定值再比對(使遮罩上限之退回路徑大量執行), 結束時刪除複本;
//    每個遮罩累計「資料位元組 + 300位元組固定開銷」, 故值小於約300時不快取任何遮罩, 要走到「部分快取」須給數百至數萬
//  --ftcap: 同上, 將FT_CACHE_MAX_BYTES(先觸結果快取之上限)改為指定值(使淘汰與重建大量執行), 可與--cap併用; 每份累計「K線根數×5 + 600位元組固定開銷」, 給1則只留最近一份
//  --selftest: 於待測版之結果植入各種差異, 每一種皆須被判為不同(工具之鑑別力自驗)
//  基準版src之取得同cmpOutputs.mjs; 不屬npm test; 離開碼0代表0處不同(--selftest時代表各植入皆被判出)且各類輸入達下限

let args = process.argv.slice(2)
let optOf = (name, def) => {
    let a = args.find((v) => v.startsWith(`--${name}=`))
    return a === undefined ? def : a.slice(name.length + 3)
}
let pos = args.filter((v) => !v.startsWith('--'))
let dirBase = path.resolve(pos[0] || '')
let dirNew = path.resolve(pos[1] || './src')
let nSessions = Number(optOf('sessions', '5000'))
let seed0 = Number(optOf('seed', '1'))
let caps = [
    ['cap', 'MASK_CACHE_MAX_BYTES', '32 * 1024 * 1024', optOf('cap', null)],
    ['ftcap', 'FT_CACHE_MAX_BYTES', '64 * 1024 * 1024', optOf('ftcap', null)],
].filter((v) => v[3] !== null)
let selftest = args.includes('--selftest')
let onlyValid = args.includes('--valid')
if (!pos[0] || !fs.existsSync(path.join(dirBase, 'buildStrategyFastSession.mjs'))) {
    console.log('用法: node test/tools/fuzzFastSession.mjs <基準版src資料夾> [<待測src資料夾>] [--sessions=N] [--seed=S] [--cap=bytes] [--ftcap=bytes] [--valid] [--selftest]')
    process.exit(2)
}

//--cap, --ftcap: 待測src之複本(常數改值)
let fdMirror = null
if (caps.length > 0) {
    fdMirror = path.resolve('./test/_tmp/fuzzFastSession')
    fs.rmSync(fdMirror, { recursive: true, force: true })
    fs.cpSync(dirNew, path.join(fdMirror, 'src'), { recursive: true })
    let fp = path.join(fdMirror, 'src', 'buildStrategyFastSession.mjs')
    let s = fs.readFileSync(fp, 'utf8')
    for (let [name, k, def, v] of caps) {
        let anchor = `let ${k} = ${def}`
        if (s.split(anchor).length !== 2) {
            console.log(`--${name}: 錨點不存在或不唯一`)
            process.exit(2)
        }
        s = s.replace(anchor, `let ${k} = ${Number(v)}`)
    }
    fs.writeFileSync(fp, s, 'utf8')
    dirNew = path.join(fdMirror, 'src')
}

let H = (await import(pathToFileURL(path.join(dirBase, 'buildStrategyFastSession.mjs')).href)).default
let N = (await import(pathToFileURL(path.join(dirNew, 'buildStrategyFastSession.mjs')).href)).default


//ser, 序列化: 區分-0、NaN、Infinity、undefined、BigInt、鍵順序
let ser = (v) => {
    if (typeof v === 'number') {
        return Object.is(v, -0) ? '-0' : String(v)
    }
    if (v === undefined) {
        return 'u'
    }
    if (v === null) {
        return 'null'
    }
    if (typeof v === 'string') {
        return JSON.stringify(v)
    }
    if (typeof v === 'bigint') {
        return `${v}n`
    }
    if (typeof v === 'boolean') {
        return String(v)
    }
    if (Array.isArray(v)) {
        return `[${v.map(ser).join(',')}]`
    }
    if (typeof v === 'object') {
        return `{${Object.keys(v).map((k) => `${JSON.stringify(k)}:${ser(v[k])}`).join(',')}}`
    }
    return `<${typeof v}>`
}
let errText = (err) => {
    try {
        return `throw ${err.constructor.name}: ${err.message}`
    }
    catch (e) {
        return `throw <unreadable>`
    }
}


//亂數選取
let pick = (rng, arr) => arr[Math.floor(rng() * arr.length)]
let chance = (rng, p) => rng() < p

let NBARS = [1, 2, 3, 31, 32, 33, 63, 64, 65, 95, 96, 97, 127, 128, 129, 200, 257, 500]
let GRID = [-1, -0.5, -0, 0, 0.25, 0.5, 0.75, 1]
let PARAM_ODD = onlyValid ? [-0, 0, 1e300, -1e300, 5e-324, '0.5', ' 0.25 ', '-0'] : [NaN, Infinity, -Infinity, -0, 0, null, undefined, '', '0.5', 'abc', true]

//genData, K線與因子序列(含特殊值、重複時間、非K棒時間與特殊鍵名)
let genData = (rng) => {
    let n = pick(rng, NBARS)
    let times = buildTimes(n)
    let arrOhlc = []
    let c = 50 + rng() * 200
    for (let i = 0; i < n; i++) {
        let c2 = chance(rng, 0.05) ? c : c * (1 + (rng() - 0.5) * 0.1)
        arrOhlc.push({ time: times[i], Open: c, High: Math.max(c, c2) * (1 + rng() * 0.04), Low: Math.min(c, c2) * (1 - rng() * 0.04), Close: c2 })
        c = c2
    }
    let genSer = (pMiss, pOdd) => {
        let a = []
        for (let i = 0; i < n; i++) {
            if (chance(rng, pMiss)) {
                continue
            }
            let r = rng()
            let v = r < pOdd ? pick(rng, PARAM_ODD) : (r < 0.7 ? pick(rng, GRID) : rng() * 2 - 1)
            a.push({ time: times[i], param: v })
        }
        if (chance(rng, 0.2) && a.length > 0) {
            a.push({ time: a[Math.floor(rng() * a.length)].time, param: pick(rng, GRID) }) //重複時間(後者覆蓋)
        }
        if (chance(rng, 0.2)) {
            a.push({ time: '1999-01-01T00:00:00', param: 99 }) //非K棒時間
        }
        return a
    }
    let entries = [['k0', genSer(0.05, 0.05)], ['k1', genSer(0.2, 0.15)], ['k2', genSer(0.5, 0.05)]]
    entries.push(['none', []]) //全缺值
    if (chance(rng, 0.1)) {
        entries.push(['__proto__', genSer(0.1, 0.1)])
    }
    let serieses = {}
    for (let [k, v] of entries) {
        Object.defineProperty(serieses, k, { value: v, enumerable: true, writable: true, configurable: true })
    }
    return { n, arrOhlc, serieses, keys: entries.map((e) => e[0]) }
}


//genTh, 門檻之規格(valueOf類物件於實體化時各自建立, 兩邊各有計數)
let genTh = (rng) => {
    let r = rng()
    if (r < 0.55) {
        return { t: 'v', v: pick(rng, GRID) }
    }
    if (r < 0.66) {
        return { t: 'v', v: rng() * 2 - 1 }
    }
    if (r < 0.7) {
        return { t: 'v', v: pick(rng, [1e300, -1e300]) }
    }
    if (r < 0.8) {
        return { t: 'none' }
    }
    if (r < 0.96 || onlyValid) {
        return { t: 'v', v: pick(rng, ['0.5', '-0.5', '-0', '0', '1', ' 0.25 ', '2.5e-1', null, undefined]) }
    }
    if (r < 0.98) {
        return { t: 'v', v: pick(rng, [NaN, Infinity, -Infinity, 'abc', '', true, false, 0n, 1n]) }
    }
    if (r < 0.99) {
        return { t: 'valueOf', seq: [0.25, 0.75, -0.5] }
    }
    if (r < 0.995) {
        return { t: 'symbol' }
    }
    return { t: 'num-obj', v: pick(rng, GRID) }
}

let genCond = (rng, keys, kind) => {
    let c = {}
    let rk = rng()
    if (rk < 0.97 || onlyValid) {
        c.key = pick(rng, keys.filter((k) => k !== 'none' || chance(rng, 0.3)))
    }
    else if (rk < 0.985) {
        c.key = pick(rng, ['toString', 'constructor', '__proto__', 'hasOwnProperty', '0', 'length', 3])
    }
    else if (rk < 0.995) {
        c.key = 'missing'
    }
    c.sym = onlyValid || chance(rng, 0.98) ? pick(rng, ['>', '>', '>', '<', '<', '<', undefined]) : pick(rng, ['>=', '<=', '', null, '=', 1])
    c.th = genTh(rng)
    c.opr = kind === 'or' ? pick(rng, ['or', 'and', 'or', undefined]) : pick(rng, onlyValid || chance(rng, 0.98) ? ['and', 'and', 'and', undefined, null] : ['xor', 'AND', 'OR', '', 1])
    return c
}

let genCondsSpec = (rng, keys) => {
    if (!onlyValid && chance(rng, 0.02)) {
        return { bad: pick(rng, ['x', {}, [], null, undefined, 5]) }
    }
    let kind = chance(rng, 0.22) ? 'or' : 'and'
    let nc = 1 + Math.floor(rng() * 4)
    let list = []
    for (let i = 0; i < nc; i++) {
        list.push(genCond(rng, keys, kind))
    }
    let holes = []
    if (chance(rng, 0.05)) {
        let len = list.length + 1 + Math.floor(rng() * 2)
        let at = Math.floor(rng() * len)
        holes.push(at)
        if (chance(rng, 0.2)) {
            holes = Array.from({ length: len }, (v, i) => i) //全為洞
        }
        else if (chance(rng, 0.5)) {
            list[0].key = 'none' //洞之前為全缺值之條件: 逐棒判斷走不到洞
            holes = [1 + Math.floor(rng() * (len - 1))]
        }
    }
    return { list, holes }
}


//----- settings.unit -----
let VALID_RULES = [
    { stepSize: 0.001, minQty: 0.001, minNotional: 20 },
    { stepSize: 0.01, minQty: 0.02, minNotional: 5 },
    { stepSize: 1, minQty: 1, minNotional: 100 },
    { stepSize: 0.1, minQty: 0.001, minNotional: 1000 },
    { stepSize: 1e-14, minQty: 1e-14, minNotional: 20 }, //價格1之試算可過而較高價格於getNotional時throw
    { stepSize: 0.001, minQty: 1e300, minNotional: 20 },
    { stepSize: 1e-300, minQty: 1e300, minNotional: 20 }, //建立時throw(試算)
]
let BAD_NUM = [0, -1, -0, NaN, Infinity, -Infinity]
let STR_NUM = ['0.001', ' 0.02 ', 'abc', '', '0', '1e400', '-1']
let ODD = [true, null, undefined, {}, [], 1n]

let genUnitSpec = (rng) => {
    let r = rng()
    if (r < 0.34) {
        return { t: 'omit' }
    }
    if (r < 0.37) {
        return { t: 'raw', v: pick(rng, [null, undefined]) }
    }
    if (r < 0.4) {
        return { t: 'raw', v: pick(rng, [0, 5, 'str', true, [], new Map(), new Date(0), () => 1]) }
    }
    let rule = { ...(chance(rng, 0.9) ? pick(rng, VALID_RULES.slice(0, 4)) : pick(rng, VALID_RULES)) }
    let u = { rule, buffer: pick(rng, [undefined, null, 0, -0, 0.1, 0.2, 'omit']), units: pick(rng, [undefined, null, 1, 2, 3, 'omit']) }
    let kindRule = 'plain'
    let kindUnit = 'plain'
    let strict = true //各欄(首讀)皆為數值(buffer、units亦可未給)
    let rv = rng()
    if (rv < 0.09) {
        //數值欄無效
        let f = pick(rng, ['stepSize', 'minQty', 'minNotional', 'buffer', 'units'])
        let v = f === 'units' ? pick(rng, [...BAD_NUM, 1.5, 2 ** 60]) : (f === 'buffer' ? pick(rng, [-0.1, -1, NaN, Infinity, -Infinity]) : pick(rng, BAD_NUM))
        if (f === 'buffer' || f === 'units') {
            u[f] = v
        }
        else {
            rule[f] = v
        }
    }
    else if (rv < 0.22) {
        //數字字串與非數值
        let f = pick(rng, ['stepSize', 'minQty', 'minNotional', 'buffer', 'units'])
        let v = chance(rng, 0.7) ? (chance(rng, 0.6) ? pick(rng, ['0.001', ' 0.02 ', '1']) : pick(rng, STR_NUM)) : pick(rng, ODD)
        if (f === 'buffer' || f === 'units') {
            u[f] = v
            if (v !== null && v !== undefined) {
                strict = false
            }
        }
        else {
            rule[f] = v
            strict = false
        }
        if (chance(rng, 0.3)) {
            //再加一個無效數值欄
            let g = pick(rng, ['stepSize', 'minQty', 'minNotional'])
            if (g !== f) {
                rule[g] = pick(rng, BAD_NUM)
            }
        }
    }
    if (chance(rng, 0.04)) {
        kindRule = pick(rng, ['class', 'proto-obj', 'null', 'array', 'nullproto', ...(onlyValid ? [] : ['tag'])])
    }
    else if (chance(rng, 0.04)) {
        kindUnit = pick(rng, ['class', 'proto-obj', 'nullproto', ...(onlyValid ? [] : ['tag'])])
    }
    //存取子與Proxy
    let accessor = null
    if (chance(rng, 0.14)) {
        let f = pick(rng, ['rule', 'stepSize', 'minQty', 'minNotional', 'buffer', 'units'])
        let mode = chance(rng, 0.45) ? 'throw' : (strict ? 'seq' : 'const')
        if (mode === 'seq' && f === 'rule') {
            mode = 'const'
        }
        accessor = { f, mode }
    }
    let proxy = chance(rng, 0.1)
    return { t: 'obj', u, kindRule, kindUnit, accessor, proxy, strict }
}


//materialize, 依規格建立一份unit(每邊各自一份, 各有計數與存取紀錄)
class Klass {}
let materializeUnit = (spec, log) => {
    if (spec.t === 'omit') {
        return { omit: true }
    }
    if (spec.t === 'raw') {
        return { v: spec.v }
    }
    let shape = (kind, o) => {
        if (kind === 'class') {
            return Object.assign(new Klass(), o)
        }
        if (kind === 'proto-obj') {
            return Object.assign(Object.create({ x: 1 }), o)
        }
        if (kind === 'null') {
            return null
        }
        if (kind === 'array') {
            return Object.assign([], o)
        }
        if (kind === 'tag') {
            return Object.assign({ [Symbol.toStringTag]: 'Foo' }, o)
        }
        if (kind === 'nullproto') {
            return Object.assign(Object.create(null), o)
        }
        return { ...o }
    }
    let u = spec.u
    let ruleRaw = { ...u.rule }
    let unitRaw = { rule: null }
    if (u.buffer !== 'omit') {
        unitRaw.buffer = u.buffer
    }
    if (u.units !== 'omit') {
        unitRaw.units = u.units
    }
    let nCall = {}
    let defAcc = (target, name, val, mode) => {
        Object.defineProperty(target, name, {
            enumerable: true,
            configurable: true,
            get: () => {
                nCall[name] = (nCall[name] || 0) + 1
                log.push(`get ${name}`)
                if (mode === 'throw') {
                    throw new Error(`boom ${name}`)
                }
                if (mode === 'seq' && typeof val === 'number') {
                    return nCall[name] % 2 === 0 ? val * 2 : val
                }
                return val
            },
        })
    }
    let rule = shape(spec.kindRule, ruleRaw)
    let acc = spec.accessor
    if (acc && rule !== null && ['stepSize', 'minQty', 'minNotional'].includes(acc.f)) {
        defAcc(rule, acc.f, ruleRaw[acc.f], acc.mode)
    }
    let ruleOut = rule
    let proxify = (o, tag) => new Proxy(o, {
        get(t, p, r) {
            log.push(`${tag}.get ${String(p)}`)
            return Reflect.get(t, p, r)
        },
        getPrototypeOf(t) {
            log.push(`${tag}.proto`)
            return Reflect.getPrototypeOf(t)
        },
    })
    if (spec.proxy && rule !== null) {
        ruleOut = proxify(rule, 'rule')
    }
    unitRaw.rule = ruleOut
    let unit = shape(spec.kindUnit, unitRaw)
    if (acc && acc.f === 'rule') {
        defAcc(unit, 'rule', ruleOut, acc.mode)
    }
    if (acc && (acc.f === 'buffer' || acc.f === 'units') && acc.f in unitRaw) {
        defAcc(unit, acc.f, unitRaw[acc.f], acc.mode)
    }
    let out = spec.proxy ? proxify(unit, 'unit') : unit
    return { v: out, rule, unit }
}


//genInputSpec, 一次評估之規格
let genInputSpec = (rng, data, prev) => {
    let s = {}
    let r = rng()
    if (prev.length > 0 && r < 0.18) {
        s = { ...pick(rng, prev), reuse: 'same' } //重用先前之conds(新物件)
    }
    else if (prev.length > 0 && r < 0.28) {
        s = { ...pick(rng, prev), reuse: 'object' } //重用先前之同一組物件(其間可能被改值)
    }
    else {
        s.conds = genCondsSpec(rng, data.keys)
        s.unit = genUnitSpec(rng)
        s.tp = chance(rng, 0.97) ? pick(rng, [0.01, 0.02, 0.05, 0.1]) : pick(rng, onlyValid ? ['0.03', ' 0.05 '] : ['0.03', 0, -1, 'abc', undefined, null])
        s.sl = chance(rng, 0.97) ? pick(rng, [0.01, 0.03, 0.08]) : pick(rng, onlyValid ? ['0.02', '3e-2'] : ['0.02', 0, -0.1, undefined, null])
        s.st = {}
        if (chance(rng, 0.6)) {
            s.st.uIni = chance(rng, 0.98) ? pick(rng, [1000, 10000, '1000']) : pick(rng, [0, -5, 'x', null])
        }
        if (chance(rng, 0.6)) {
            s.st.uTrade = chance(rng, 0.98) ? pick(rng, [1, 7.5, 100, '22']) : pick(rng, [0, 'x', null])
        }
        if (chance(rng, 0.6)) {
            s.st.rFee = chance(rng, 0.98) ? pick(rng, [0.0005, 0, '0.001', 0.02]) : pick(rng, [-1, 'x', null])
        }
        if (chance(rng, 0.1)) {
            s.st.intervalSec = chance(rng, 0.85) ? pick(rng, [14400, '86400', 3600]) : pick(rng, [7, 0, null])
        }
        if (chance(rng, 0.05)) {
            s.st.timeBasis = pick(rng, ['open', 'span', 'x', null])
        }
        s.stKind = chance(rng, 0.03) ? pick(rng, ['absent', 'null']) : 'obj'
        s.reuse = 'new'
    }
    s.withOrders = chance(rng, 0.5)
    s.optEvKind = chance(rng, 0.1) ? 'absent' : 'obj'
    return s
}


//materializeInput, 依規格建立一邊之input(含有狀態之物件)
let materializeInput = (s, side) => {
    let log = side.log
    let key = s
    if (s.reuse === 'object' && side.cache.has(s.conds)) {
        let c = side.cache.get(s.conds)
        return { input: c.input, unitObj: c.unitObj, thCounts: c.thCounts }
    }
    let thCounts = []
    let mkTh = (spec) => {
        if (spec.t === 'v') {
            return { has: true, v: spec.v }
        }
        if (spec.t === 'none') {
            return { has: false }
        }
        if (spec.t === 'symbol') {
            return { has: true, v: Symbol('th') }
        }
        if (spec.t === 'num-obj') {
            return { has: true, v: Object(spec.v) } //數值之包裝物件(typeof為'object')
        }
        let idx = thCounts.length
        thCounts.push(0)
        let seq = spec.seq
        return {
            has: true,
            v: {
                valueOf: () => {
                    let k = thCounts[idx]++
                    return seq[k % seq.length]
                },
            },
        }
    }
    let conds
    if ('bad' in s.conds) {
        conds = s.conds.bad
    }
    else {
        let list = s.conds.list.map((c) => {
            let o = { key: c.key, sym: c.sym, opr: c.opr }
            let th = mkTh(c.th)
            if (th.has) {
                o.th = th.v
            }
            return o
        })
        if (s.conds.holes.length > 0) {
            let len = Math.max(list.length + 1, Math.max(...s.conds.holes) + 1)
            let arr = new Array(len)
            let i = 0
            for (let k = 0; k < len; k++) {
                if (!s.conds.holes.includes(k) && i < list.length) {
                    arr[k] = list[i++]
                }
            }
            conds = arr
        }
        else {
            conds = list
        }
    }
    let um = materializeUnit(s.unit, log)
    let settings = { ...s.st }
    if (!um.omit) {
        settings.unit = um.v
    }
    let input = { conds, tp: s.tp, sl: s.sl }
    if (s.stKind === 'obj') {
        input.settings = settings
    }
    else if (s.stKind === 'null') {
        input.settings = null
    }
    side.cache.set(key.conds, { input, unitObj: um, thCounts })
    return { input, unitObj: um, thCounts }
}


//mutate, 對重用之同一組物件改值(兩邊改法相同)
let mutate = (rng, a, b, s) => {
    let r = rng()
    let apply = (fn) => {
        fn(a)
        fn(b)
    }
    if (r < 0.25 && Array.isArray(a.input.conds) && a.input.conds.length > 0) {
        let i = Math.floor(rng() * a.input.conds.length)
        let v = pick(rng, [...GRID, 0.1, '0.5', ...(onlyValid ? [] : [NaN])])
        apply((x) => {
            if (x.input.conds[i]) {
                x.input.conds[i].th = v
            }
        })
    }
    else if (r < 0.4 && Array.isArray(a.input.conds) && a.input.conds.length > 0) {
        let i = Math.floor(rng() * a.input.conds.length)
        apply((x) => {
            if (x.input.conds[i]) {
                x.input.conds[i].sym = x.input.conds[i].sym === '>' ? '<' : '>'
            }
        })
    }
    else if (r < 0.65 && s.unit.t === 'obj' && s.unit.accessor === null && !s.unit.proxy) {
        let f = pick(rng, ['stepSize', 'minQty', 'minNotional', 'buffer', 'units'])
        //改值只改為數值(使非數值路徑之結果仍與基準相同)
        let v = f === 'units' ? pick(rng, [1, 2, 3, 0]) : (f === 'buffer' ? pick(rng, [0, 0.1, 0.5, -1]) : pick(rng, [0.001, 0.01, 1, 20, 0]))
        apply((x) => {
            let o = (f === 'buffer' || f === 'units') ? x.unitObj.unit : x.unitObj.rule
            if (o) {
                o[f] = v
            }
        })
    }
}


//runOne, 一邊評估一次: 回傳結果文字
let runOne = (sess, m, s) => {
    let optEv = s.optEvKind === 'absent' ? undefined : { withOrders: s.withOrders }
    try {
        let r = optEv === undefined ? sess.evaluate(m.input) : sess.evaluate(m.input, optEv)
        return ser(r)
    }
    catch (err) {
        return errText(err)
    }
}


//植入之差異(--selftest)
let PLANTS = {
    'equity+1e-12': (r) => r.replace(/"uEquityFinal":([^,}]+)/, (m, v) => `"uEquityFinal":${Number(v) + 1e-12}`),
    'dropOrder': (r) => r.replace(/"orders":\[\{[^{}]*\},/, '"orders":['),
    'addOrder': (r) => r.replace(/"orders":\[(\{[^{}]*\})/, '"orders":[$1,$1'),
    'throwMsg': (r) => (r.startsWith('throw ') ? `${r}!` : r),
    'negZero': (r) => r.replace(/:0([,}])/, ':-0$1'),
    'equityToNaN': (r) => r.replace(/"uEquityFinal":([^,}]+)/, '"uEquityFinal":NaN'),
    'valueOfCount': null, //另處理
    'accessorLog': null, //另處理
}

//序列化須能分辨之值對(--selftest)
let SER_PAIRS = [[NaN, undefined], [NaN, null], [undefined, null], [-0, 0], [1n, 1], ['1', 1], ['NaN', NaN], [{ a: undefined }, {}], [new Array(1), [undefined]], [{ a: 1, b: 2 }, { b: 2, a: 1 }]]


//joinLog, 存取紀錄轉為文字(--valid時去除判型之讀取: 原型與Symbol.toStringTag)
let joinLog = (log) => (onlyValid ? log.filter((v) => !v.endsWith('.proto') && !v.endsWith('Symbol(Symbol.toStringTag)')) : log).join('|')


let stats = {}
let bump = (k) => {
    stats[k] = (stats[k] || 0) + 1
}

let run = (nS, plant) => {
    let nEval = 0
    let nDiff = 0
    let by = { result: 0, calls: 0, log: 0 } //不同之處分類(同一次可兼屬多類)
    let diffs = []
    for (let si = 0; si < nS; si++) {
        let rng = mulberry32((seed0 * 1000003 + si * 7919) >>> 0)
        let data = genData(rng)
        let mode = chance(rng, 0.5) ? 'long' : 'short'
        let tpsls = chance(rng, 0.3) ? [{ tp: 0.02, sl: 0.03 }] : []
        let mkSide = (b) => ({ sess: b({ arrOhlc: data.arrOhlc, mode, serieses: data.serieses, tpsls }), log: [], cache: new Map() })
        let sh = mkSide(H)
        let sn = mkSide(N)
        let prev = []
        let nEv = 4 + Math.floor(rng() * 12)
        for (let e = 0; e < nEv; e++) {
            let s = genInputSpec(rng, data, prev)
            let reuseObj = s.reuse === 'object' && sh.cache.has(s.conds)
            let mh = materializeInput(s, sh)
            let mn = materializeInput(s, sn)
            if (reuseObj) {
                mutate(rng, mh, mn, s)
                bump('reuseObjectMutate')
            }
            else {
                prev.push(s)
            }
            sh.log.length = 0
            sn.log.length = 0
            let a = runOne(sh.sess, mh, s)
            let b = runOne(sn.sess, mn, s)
            nEval++

            //植入
            let ca = mh.thCounts.join()
            let cb = mn.thCounts.join()
            let la = joinLog(sh.log)
            let lb = joinLog(sn.log)
            if (plant !== null) {
                if (plant === 'valueOfCount') {
                    cb = mn.thCounts.length > 0 ? `${cb},x` : cb
                }
                else if (plant === 'accessorLog') {
                    lb = lb.length > 0 ? `${lb}|x` : lb
                }
                else {
                    b = PLANTS[plant](b)
                }
            }

            //比對: 結果與有狀態物件之呼叫次數; unit之存取序列只比各欄皆為數值者
            let strict = s.unit.t === 'obj' ? s.unit.strict : true
            let cmpLog = strict
            let bad = a !== b || ca !== cb || (cmpLog && la !== lb)
            if (bad) {
                nDiff++
                by.result += a !== b ? 1 : 0
                by.calls += ca !== cb ? 1 : 0
                by.log += cmpLog && la !== lb ? 1 : 0
                if (diffs.length < 8 && (a !== b || diffs.filter((d) => d.a === d.b).length < 3)) {
                    diffs.push({ session: si, eval: e, seed: seed0, a: a.slice(0, 200), b: b.slice(0, 200), calls: [ca, cb], log: [la.slice(0, 200), lb.slice(0, 200)], strict })
                }
            }

            //統計
            bump(a.startsWith('throw') ? 'outcome:throw' : (a.includes('"numTrade":0,') ? 'outcome:ok-zero' : 'outcome:ok-trades'))
            if (a.startsWith('throw')) {
                if (/settings\.unit/.test(a)) {
                    bump('throw:unit')
                }
                else if (/boom/.test(a)) {
                    bump('throw:boom')
                }
                else if (/invalid conds\[\d+\]\.(sym|th|key|opr)/.test(a)) {
                    bump('throw:cond')
                }
                else if (/TypeError/.test(a)) {
                    bump('throw:TypeError')
                }
                else {
                    bump('throw:other')
                }
            }
            if (!('bad' in s.conds)) {
                let hole = s.conds.holes.length > 0
                let allAnd = s.conds.list.every((c) => c.opr !== 'or')
                bump(hole ? 'cond:holes' : (!allAnd ? 'cond:or' : 'cond:maskable'))
                if (s.conds.list.some((c) => c.th.t === 'v' && typeof c.th.v === 'string')) {
                    bump('cond:thStr')
                }
            }
            if (s.unit.t === 'obj') {
                bump(s.unit.strict ? 'unit:strict' : 'unit:nonNum')
                if (s.unit.accessor) {
                    bump(`unit:accessor:${s.unit.accessor.mode}`)
                }
                if (s.unit.proxy) {
                    bump('unit:proxy')
                }
            }
            else {
                bump(`unit:${s.unit.t}`)
            }
            if (ca.length > 0) {
                bump('th:valueOf')
            }
            bump(`n:${data.n}`)
        }
    }
    return { nEval, nDiff, by, diffs }
}


let code = 0
try {
    if (selftest) {
        let nSame = SER_PAIRS.filter(([x, y]) => ser(x) === ser(y)).length
        console.log(`序列化分辨值對: ${SER_PAIRS.length}對, 未能分辨${nSame}對 ${nSame === 0 ? 'OK' : 'NG'}`)
        if (nSame > 0) {
            code = 1
        }
        for (let plant of Object.keys(PLANTS)) {
            let r = run(Math.min(nSessions, 400), plant)
            let ok = r.nDiff > 0
            console.log(`植入[${plant}]: 評估${r.nEval}次, 判出不同${r.nDiff}次 ${ok ? 'OK' : 'NG(未判出)'}`)
            if (!ok) {
                code = 1
            }
        }
    }
    else {
        let t0 = Date.now()
        let r = run(nSessions, null)
        console.log(`對拍: ${nSessions}個session, ${r.nEval}次評估, 不同${r.nDiff}次(結果${r.by.result}、轉型次數${r.by.calls}、unit存取序列${r.by.log}), 耗時${((Date.now() - t0) / 1000).toFixed(1)}s, seed=${seed0}${caps.map((v) => `, ${v[0]}=${v[3]}`).join('')}`)
        let keys = Object.keys(stats).filter((k) => !k.startsWith('n:')).sort()
        console.log('輸入與結果之分布:', keys.map((k) => `${k}=${stats[k]}`).join(' '))
        console.log('根數分布:', Object.keys(stats).filter((k) => k.startsWith('n:')).map((k) => `${k.slice(2)}:${stats[k]}`).join(' '))
        //各類輸入之下限(以評估數之比例, 防止產生器漂移使某類消失)
        let need = [
            ['outcome:ok-trades', 0.25], ['outcome:ok-zero', 0.05], ['outcome:throw', 0.05], ['cond:maskable', 0.15], ['cond:or', 0.05], ['cond:thStr', 0.1], ['cond:holes', 0.01],
            ['unit:strict', 0.2], ['unit:nonNum', 0.02], ['unit:omit', 0.15], ['unit:accessor:throw', 0.005], ['unit:accessor:seq', 0.005], ['unit:proxy', 0.01],
            ['throw:unit', 0.005], ['throw:boom', 0.003], ['reuseObjectMutate', 0.02],
            ...(onlyValid ? [] : [['throw:cond', 0.03], ['th:valueOf', 0.005]]),
        ]
        for (let [k, p] of need) {
            if ((stats[k] || 0) < r.nEval * p) {
                console.log(`下限未達: ${k}=${stats[k] || 0} < ${Math.ceil(r.nEval * p)}`)
                code = 1
            }
        }
        if (r.nDiff > 0) {
            console.log('不同之例(至多8):', JSON.stringify(r.diffs, null, 1))
            code = 1
        }
    }
}
finally {
    if (fdMirror !== null) {
        fs.rmSync(fdMirror, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(fdMirror))
        }
        catch (err) {
            //非空或不存在, 略過
        }
    }
}
process.exit(code)
