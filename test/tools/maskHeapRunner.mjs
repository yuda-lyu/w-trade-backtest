import buildStrategyFastSession from '../../src/buildStrategyFastSession.mjs'
import { buildTimes } from '../unit-setup.mjs'


//maskHeapRunner, 小根數時觸發遮罩快取之實際占用(規則帳本R-FAST-02): 以40根K線(遮罩資料8位元組)逐次用相異門檻評估, 印出配置之遮罩數與記憶體增量
//  用法: node --expose-gc test/tools/maskHeapRunner.mjs <評估次數>
//  量法: 評估前後各強制回收兩次, 取heapUsed與arrayBuffers之和之差(獨立行程, 不受其他測試之配置與回收影響); 遮罩數以暫換全域Uint32Array計(本套件只有遮罩配置它)
//  輸出: 一行JSON {nBars, nEval, nMask, growBytes}

let nEval = Number(process.argv[2])
if (!(nEval > 0) || typeof global.gc !== 'function') {
    console.log('用法: node --expose-gc test/tools/maskHeapRunner.mjs <評估次數>')
    process.exit(2)
}

let nBars = 40
let times = buildTimes(nBars)
let arrOhlc = times.map((time) => ({ time, Open: 100, High: 101, Low: 99, Close: 100 }))
let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: times.map((time) => ({ time, param: 0 })) }, tpsls: [{ tp: 0.05, sl: 0.05 }] })
let ev = (th) => sess.evaluate({ conds: [{ key: 'k', sym: '>', th }], tp: 0.05, sl: 0.05 }) //門檻皆大於因子值, 不進場

let used = () => {
    global.gc()
    global.gc()
    let m = process.memoryUsage()
    return m.heapUsed + m.arrayBuffers
}

let nw = (nBars + 31) >>> 5
let U32 = globalThis.Uint32Array
let nMask = 0
class CountU32 extends U32 {
    constructor(...args) {
        super(...args)
        if (this.length === nw) {
            nMask++
        }
    }
}

globalThis.Uint32Array = CountU32
for (let i = 0; i < 1000; i++) {
    ev(1) //預熱(同一門檻, 只建一個遮罩; 該遮罩計入遮罩數與上限)
}
let m0 = used()
for (let j = 0; j < nEval; j++) {
    ev(2 + j * 1e-6)
}
globalThis.Uint32Array = U32
let growBytes = used() - m0
ev(1) //量測後仍持有session(其遮罩快取不得於量測前被回收)

console.log(JSON.stringify({ nBars, nEval, nMask, growBytes }))
