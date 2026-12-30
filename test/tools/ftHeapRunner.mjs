import buildStrategyFastSession from '../../src/buildStrategyFastSession.mjs'
import { buildTimes } from '../unit-setup.mjs'


//ftHeapRunner, 小根數時先觸結果快取之實際占用(規則帳本R-FAST-03): 以40根K線逐次用相異止盈評估, 印出建表次數與記憶體增量
//  用法: node --expose-gc test/tools/ftHeapRunner.mjs <評估次數>
//  量法: 同maskHeapRunner.mjs(評估前後各強制回收兩次, 取heapUsed與arrayBuffers之和之差)
//  輸出: 一行JSON {nBars, nEval, growBytes}

let nEval = Number(process.argv[2])
if (!(nEval > 0) || typeof global.gc !== 'function') {
    console.log('用法: node --expose-gc test/tools/ftHeapRunner.mjs <評估次數>')
    process.exit(2)
}

let nBars = 40
let times = buildTimes(nBars)
let arrOhlc = times.map((time) => ({ time, Open: 100, High: 200, Low: 1, Close: 100 }))
let sess = buildStrategyFastSession({ arrOhlc, mode: 'long', serieses: { k: times.map((time) => ({ time, param: 0 })) } })
let ev = (j) => sess.evaluate({ conds: [{ key: 'k', sym: '>', th: 1 }], tp: 0.01 + j * 1.234567e-7, sl: 0.01 }) //不進場

let used = () => {
    global.gc()
    global.gc()
    let m = process.memoryUsage()
    return m.heapUsed + m.arrayBuffers
}

for (let j = 0; j < 100; j++) {
    ev(j)
}
let u0 = used()
for (let j = 100; j < 100 + nEval; j++) {
    ev(j)
}
let growBytes = used() - u0


process.stdout.write(JSON.stringify({ nBars, nEval, growBytes }))
