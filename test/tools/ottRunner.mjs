//於子行程以指定之主機時區(呼叫端以env.TZ指定)與固定之現在, 對ott.mjs之ott逐案取結果, 供unit-ott.test.mjs呼叫(本檔不帶.test.中綴, 不會被mocha當測試檔抓取)
//  用法: node test/tools/ottRunner.mjs <JSON>; JSON為{ at, cases, mod }:
//    at: 固定之現在(ISO瞬時字串), 無參數之new Date()與Date.now()固定於此
//    mod: ott.mjs之路徑(省略為本套件之src/ott.mjs; 修前紅以舊版之副本執行)
//    tz: 選填, 目標時區; 給了以buildOtt(tz)所建之函數取代預設之ott(台北)
//    extra: 選填, 為true時各案之結果另帶t(toDate().getTime())與u(isUTC())
//    cases: 陣列, 各案為{ in, ops }:
//      in: 輸入之描述, { k: 's', v: 字串 } | { k: 'n', v: 數字或'NaN'、'Infinity'、'-0' } | { k: 'd', v: epoch毫秒或'invalid' }(Date物件) | { k: 'ds', v: epoch毫秒 }(實例遮蔽getTime之Date物件) | { k: 'j', v: epoch毫秒 }(ott(v)所得之dayjs物件) | { k: 'ju', v: epoch毫秒 }(ott(v).utc()所得之UTC之dayjs物件) | { k: 'fj', v: 'throw'或'null' }(帶dayjs物件標記而valueOf拋錯或回null之一般物件) | { k: 'u' }(未給) | { k: 'null' } | { k: 'b' }(true) | { k: 'o' }({}) | { k: 'a' }([])
//      ops: 選填, 陣列, 各為['add', n, unit] | ['diff', 另一輸入之描述, unit, float] | ['utc'] | ['startOf', unit] | ['clone']
//  輸出(JSON): offsets(本機於2025-01-01、2025-07-01之getTimezoneOffset, 供呼叫端確認env.TZ已生效)、rs(各案之{ valid, f, v, w, ops })
//    f為format('YYYY-MM-DDTHH:mm:ss.SSSZ'), v為valueOf()(非有限數以字串表示), w為format('d')(星期)
import { pathToFileURL } from 'url'


let arg = JSON.parse(process.argv[2])
let fixed = Date.parse(arg.at)
let RealDate = Date
let offsets = [new RealDate(2025, 0, 1).getTimezoneOffset(), new RealDate(2025, 6, 1).getTimezoneOffset()]


//FixedDate, 無參數之建構與now()固定於指定瞬時, 其餘行為同原生Date
class FixedDate extends RealDate {
    constructor(...args) {
        if (args.length === 0) {
            super(fixed)
        }
        else {
            super(...args)
        }
    }

    static now() {
        return fixed
    }
}
globalThis.Date = FixedDate


let fp = arg.mod ? pathToFileURL(arg.mod) : new URL('../../src/ott.mjs', import.meta.url)
let mod = await import(fp)
let ott = arg.tz ? mod.buildOtt(arg.tz) : mod.default


let num = (v) => {
    return Number.isFinite(v) ? v : String(v)
}


let mkInput = (c) => {
    if (c.k === 's') {
        return [c.v]
    }
    if (c.k === 'n') {
        return [Number(c.v)]
    }
    if (c.k === 'd') {
        return [new RealDate(c.v === 'invalid' ? NaN : c.v)]
    }
    if (c.k === 'ds') {
        let dt = new RealDate(c.v)
        dt.getTime = () => 0 //實例遮蔽getTime: 時刻須取自內部槽
        return [dt]
    }
    if (c.k === 'fj') {
        //帶dayjs物件標記之一般物件: valueOf拋錯或回null
        let thrower = () => {
            throw new Error('x')
        }
        return [{ $isDayjsObject: true, valueOf: c.v === 'throw' ? thrower : () => null }]
    }
    if (c.k === 'j') {
        return [ott(c.v)]
    }
    if (c.k === 'ju') {
        return [ott(c.v).utc()]
    }
    if (c.k === 'u') {
        return []
    }
    if (c.k === 'null') {
        return [null]
    }
    if (c.k === 'b') {
        return [true]
    }
    if (c.k === 'o') {
        return [{}]
    }
    if (c.k === 'a') {
        return [[]]
    }
    throw new Error(`invalid case kind ${c.k}`)
}


let pick = (r) => {
    return {
        valid: r.isValid(),
        f: r.format('YYYY-MM-DDTHH:mm:ss.SSSZ'),
        v: num(r.valueOf()),
        w: r.format('d'),
    }
}


let rs = arg.cases.map((c) => {
    let r = ott(...mkInput(c.in))
    let o = pick(r)
    if (arg.extra) {
        o.t = num(r.toDate().getTime())
        o.u = r.isUTC()
    }
    o.ops = (c.ops || []).map((op) => {
        if (op[0] === 'add') {
            return pick(r.add(op[1], op[2]))
        }
        if (op[0] === 'diff') {
            return num(r.diff(ott(...mkInput(op[1])), op[2], op[3]))
        }
        if (op[0] === 'utc') {
            return r.utc().format('YYYY-MM-DDTHH:mm:ss.SSSZ')
        }
        if (op[0] === 'startOf') {
            return pick(r.startOf(op[1]))
        }
        if (op[0] === 'clone') {
            return pick(r.clone())
        }
        throw new Error(`invalid op ${op[0]}`)
    })
    return o
})


process.stdout.write(JSON.stringify({ offsets, rs }))
