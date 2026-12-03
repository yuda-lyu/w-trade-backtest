//以固定之瞬時與主機時區取ott.mjs之「現在」字串, 供unit-ott.test.mjs以子行程呼叫(主機時區由呼叫端以env.TZ指定, 本檔不帶.test.中綴, 不會被mocha當測試檔抓取)
//  用法: node test/tools/nowRunner.mjs <ISO瞬時字串>
//  輸出(JSON): offsets(本機於2025-01-01、2025-07-01之getTimezoneOffset, 供呼叫端確認env.TZ已生效)、nowTpeStr、nowTpeStrp


let fixed = Date.parse(process.argv[2])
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


let m = await import('../../src/ott.mjs')


process.stdout.write(JSON.stringify({ offsets, nowTpeStr: m.nowTpeStr(), nowTpeStrp: m.nowTpeStrp() }))
