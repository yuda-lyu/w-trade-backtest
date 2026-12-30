import fs from 'fs'
import vm from 'vm'
import { fileURLToPath } from 'url'
import dayjs from 'dayjs'
import _ from 'lodash-es'
import cstr from 'wsemi/src/cstr.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isnum from 'wsemi/src/isnum.mjs'


//以主機時區執行報告頁之renderOrdersTimeline.js, 印出交給時間軸套件之各項目起訖, 供unit-renderHtml.test.mjs以子行程呼叫(主機時區由呼叫端以env.TZ指定, 本檔不帶.test.中綴, 不會被mocha當測試檔抓取)
//  用法: node test/tools/timelineRunner.mjs <時間之JSON陣列>
//  各時間建一筆訂單, 其timeStart與timeEnd皆為該時間
//  輸出(JSON): offsets(本機於2025-01-01、2025-07-01之getTimezoneOffset, 供呼叫端確認env.TZ已生效)、items(各項目之start與end, 為UTC之ISO字串, 無效日期為'Invalid Date')


let times = JSON.parse(process.argv[2])
let sets = []
let window = {
    _,
    dayjs,
    wsemi: { cstr, isarr, isestr, isnum, isEle: (v) => v !== null && typeof v === 'object' },
    vis: {
        DataSet: function(rows) {
            sets.push(rows)
        },
        Timeline: function() {},
    },
}


let ctx = vm.createContext({ window })
vm.runInContext(fs.readFileSync(fileURLToPath(new URL('../../src/renderOrdersTimeline.js', import.meta.url)), 'utf8'), ctx)
vm.runInContext('renderOrdersTimeline', ctx)({}, times.map((t) => ({ mode: 'long', modeResult: '', timeStart: t, timeEnd: t })))


let str = (d) => (Number.isNaN(d.getTime()) ? 'Invalid Date' : d.toISOString())
let items = sets.find((rows) => rows.some((r) => 'title' in r)).map((r) => ({ start: str(r.start), end: str(r.end) }))
let offsets = [new Date(2025, 0, 1).getTimezoneOffset(), new Date(2025, 6, 1).getTimezoneOffset()]


process.stdout.write(JSON.stringify({ offsets, items }))
