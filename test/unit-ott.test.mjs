import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import * as mOtt from '../src/ott.mjs'
import { mulberry32 } from './unit-setup.mjs'


//規格來源: src/ott.mjs
//  nowTpeStr()回傳當下台北時間字串'YYYY-MM-DDTHH:mm:ssZ'、nowTpeStrp()回傳'YYYYMMDDHHmmss'; 台北時區固定, 不隨主機時區
//  主機時區以子行程之env.TZ指定, 並斷言getTimezoneOffset確已生效(Git Bash之TZ=區/城不傳給原生程式, 故不用)


let fpRunner = fileURLToPath(new URL('./tools/nowRunner.mjs', import.meta.url))


//zones, 主機時區與其於2025-01-01、2025-07-01之getTimezoneOffset(分鐘), 供確認env.TZ已生效
let zones = {
    'Asia/Taipei': [-480, -480],
    'UTC': [0, 0],
    'America/New_York': [300, 240],
    'Europe/London': [0, -60],
    'Australia/Lord_Howe': [-660, -630],
    'Pacific/Apia': [-780, -780],
    'Atlantic/Azores': [60, 0],
}


//cases, 固定之瞬時與其台北時間(手算; 現行偏移UTC+8, 末例為台北日光節約期間之UTC+9)
//  前4例之台北牆鐘時刻落在某主機時區之日光節約空窗或整日被跳過之日: 倫敦(2025-03-30 01:00~02:00)、紐約(2025-03-09 02:00~03:00)、Lord Howe(2025-10-05 02:00~02:30)、Apia(2011-12-30整日)
let cases = [
    { at: '2025-03-29T17:30:00Z', str: '2025-03-30T01:30:00+08:00', strp: '20250330013000' },
    { at: '2025-03-08T18:30:00Z', str: '2025-03-09T02:30:00+08:00', strp: '20250309023000' },
    { at: '2025-10-04T18:15:07Z', str: '2025-10-05T02:15:07+08:00', strp: '20251005021507' },
    { at: '2011-12-30T04:00:09Z', str: '2011-12-30T12:00:09+08:00', strp: '20111230120009' },
    { at: '2025-12-31T16:00:00Z', str: '2026-01-01T00:00:00+08:00', strp: '20260101000000' },
    { at: '2024-02-28T16:00:01Z', str: '2024-02-29T00:00:01+08:00', strp: '20240229000001' },
    { at: '2026-06-30T15:59:59Z', str: '2026-06-30T23:59:59+08:00', strp: '20260630235959' },
    { at: '1974-04-15T00:00:00Z', str: '1974-04-15T09:00:00+09:00', strp: '19740415090000' }, //偏移取自時區資料而非寫死
]


let run = (tz, at) => {
    let p = spawnSync(process.execPath, [fpRunner, at], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strictEqual(p.status, 0, `子行程失敗(${tz}, ${at}): ${p.stderr}`)
    return JSON.parse(p.stdout)
}


describe('ott之現在字串', function() {

    for (let tz of Object.keys(zones)) {
        it(`主機時區${tz}: nowTpeStr、nowTpeStrp皆為台北時間`, function() {
            for (let c of cases) {
                let r = run(tz, c.at)
                assert.deepStrictEqual(r.offsets, zones[tz], `env.TZ未生效: ${tz}`)
                assert.strictEqual(r.nowTpeStr, c.str, `${tz} ${c.at}`)
                assert.strictEqual(r.nowTpeStrp, c.strp, `${tz} ${c.at}`)
            }
        })
    }

})


//R-OTT-01、R-OTT-02(規格來源: src/ott.mjs之JSDoc與規則帳本)
//  ott(input)之解讀: 未給為現在; 帶時差之字串依其所示之時刻; 不帶時差之日、秒、毫秒時間為台北之牆鐘時刻(空窗往後推移、重疊取較早); 數字為epoch毫秒, Date與dayjs物件取其時刻; 其餘無效(isValid()為false、format()為'Invalid Date'、valueOf()為NaN)
//  回傳之dayjs物件之format()欄位與'Z'、valueOf()、diff()不受主機時區影響, 年份0000~0099不對映為1900~1999
let fpOttRunner = fileURLToPath(new URL('./tools/ottRunner.mjs', import.meta.url))


//expV, 牆鐘欄位減偏移(分)之epoch毫秒(以setUTCFullYear計, 年份0~99不對映), 獨立於被測物
let expV = (y, mo, d, h, mi, s, ms, offMin) => {
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d)
    dt.setUTCHours(h, mi, s, ms)
    return dt.getTime() - offMin * 60000
}


//expW, 牆鐘日之星期(0為星期日), 獨立於被測物
let expW = (y, mo, d) => {
    let dt = new Date(0)
    dt.setUTCFullYear(y, mo - 1, d)
    return String(dt.getUTCDay())
}


//valid, 有效之案: in為輸入, wall為台北牆鐘欄位[y, mo, d, h, mi, s, ms], off為台北偏移(分), f為期望之format('YYYY-MM-DDTHH:mm:ss.SSSZ')
let W2020 = [2020, 1, 1, 20, 0, 0, 0]
let valid = [
    { in: { k: 's', v: '2020-01-01T20:00:00' }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 's', v: '2020-01-01T20:00:00.123' }, wall: [2020, 1, 1, 20, 0, 0, 123], off: 480, f: '2020-01-01T20:00:00.123+08:00' },
    { in: { k: 's', v: '2020-01-01' }, wall: [2020, 1, 1, 0, 0, 0, 0], off: 480, f: '2020-01-01T00:00:00.000+08:00' },
    //帶時差: 依其所示之時刻
    { in: { k: 's', v: '2020-01-01T20:00:00+08:00' }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 's', v: '2020-01-01T20:00:00Z' }, wall: [2020, 1, 2, 4, 0, 0, 0], off: 480, f: '2020-01-02T04:00:00.000+08:00' },
    { in: { k: 's', v: '2020-01-01T20:00:00+00:00' }, wall: [2020, 1, 2, 4, 0, 0, 0], off: 480, f: '2020-01-02T04:00:00.000+08:00' },
    { in: { k: 's', v: '2020-01-01T07:00:00-05:00' }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 's', v: '2020-01-01T12:00:00.123Z' }, wall: [2020, 1, 1, 20, 0, 0, 123], off: 480, f: '2020-01-01T20:00:00.123+08:00' },
    //數字、Date、dayjs物件
    { in: { k: 'n', v: 1577880000000 }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 'd', v: 1577880000000 }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 'j', v: 1577880000000 }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' },
    { in: { k: 'ju', v: 1577880000000 }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' }, //UTC之dayjs物件
    { in: { k: 'ds', v: 1577880000000 }, wall: W2020, off: 480, f: '2020-01-01T20:00:00.000+08:00' }, //實例遮蔽getTime之Date: 檢查與取值皆依內部槽
    { in: { k: 'n', v: 0 }, wall: [1970, 1, 1, 8, 0, 0, 0], off: 480, f: '1970-01-01T08:00:00.000+08:00' },
    { in: { k: 'n', v: '-0' }, wall: [1970, 1, 1, 8, 0, 0, 0], off: 480, f: '1970-01-01T08:00:00.000+08:00' },
    { in: { k: 'n', v: -1000 }, wall: [1970, 1, 1, 7, 59, 59, 0], off: 480, f: '1970-01-01T07:59:59.000+08:00' },
    //台北牆鐘落在主機時區之空窗或整日跳過之日: 紐約(2025-03-09 02:00~03:00)、倫敦(2025-03-30 01:00~02:00)、Lord Howe(2025-10-05 02:00~02:30)、Apia(2011-12-30整日)
    { in: { k: 's', v: '2025-03-09T02:30:00' }, wall: [2025, 3, 9, 2, 30, 0, 0], off: 480, f: '2025-03-09T02:30:00.000+08:00' },
    { in: { k: 'n', v: 1741458600000 }, wall: [2025, 3, 9, 2, 30, 0, 0], off: 480, f: '2025-03-09T02:30:00.000+08:00' },
    { in: { k: 's', v: '2025-03-30T01:30:00' }, wall: [2025, 3, 30, 1, 30, 0, 0], off: 480, f: '2025-03-30T01:30:00.000+08:00' },
    { in: { k: 's', v: '2025-10-05T02:15:07' }, wall: [2025, 10, 5, 2, 15, 7, 0], off: 480, f: '2025-10-05T02:15:07.000+08:00' },
    { in: { k: 's', v: '2011-12-30T12:00:09' }, wall: [2011, 12, 30, 12, 0, 9, 0], off: 480, f: '2011-12-30T12:00:09.000+08:00' },
    //Azores主機之空窗(2025-03-30 00:00~01:00, 其後之偏移為0)
    { in: { k: 's', v: '2025-03-30T00:30:00' }, wall: [2025, 3, 30, 0, 30, 0, 0], off: 480, f: '2025-03-30T00:30:00.000+08:00' },
    //倫敦主機: 時刻於格林威治時間、台北牆鐘於英國夏令時間(dayjs之utc外掛以||取本地偏移, 修前valueOf偏1小時)
    { in: { k: 's', v: '2025-03-30T08:30:00' }, wall: [2025, 3, 30, 8, 30, 0, 0], off: 480, f: '2025-03-30T08:30:00.000+08:00' },
    //台北之日光節約: 空窗往後推移1小時, 重疊取較早(+09:00), 期間內為+09:00
    { in: { k: 's', v: '1974-04-01T00:00:00' }, wall: [1974, 4, 1, 1, 0, 0, 0], off: 540, f: '1974-04-01T01:00:00.000+09:00' },
    { in: { k: 's', v: '1974-09-30T23:30:00' }, wall: [1974, 9, 30, 23, 30, 0, 0], off: 540, f: '1974-09-30T23:30:00.000+09:00' },
    { in: { k: 's', v: '1974-04-15T12:00:00' }, wall: [1974, 4, 15, 12, 0, 0, 0], off: 540, f: '1974-04-15T12:00:00.000+09:00' },
    //台北之其他切換: 1937-10-01改用+09:00之空窗、1945-09-21回+08:00之重疊(取較早+09:00)、1895-12-31地方平時轉+08:00之6分鐘重疊(取較早+08:06)
    { in: { k: 's', v: '1937-10-01T00:30:00' }, wall: [1937, 10, 1, 1, 30, 0, 0], off: 540, f: '1937-10-01T01:30:00.000+09:00' },
    { in: { k: 's', v: '1945-09-21T00:30:00' }, wall: [1945, 9, 21, 0, 30, 0, 0], off: 540, f: '1945-09-21T00:30:00.000+09:00' },
    { in: { k: 's', v: '1895-12-31T23:55:00' }, wall: [1895, 12, 31, 23, 55, 0, 0], off: 486, f: '1895-12-31T23:55:00.000+08:06' },
    //年份0000~0099不對映19xx(1896年前為地方平時+08:06, 取自時區資料)
    { in: { k: 's', v: '0099-06-15T12:00:00' }, wall: [99, 6, 15, 12, 0, 0, 0], off: 486, f: '0099-06-15T12:00:00.000+08:06' },
    { in: { k: 's', v: '0000-01-01T00:00:00' }, wall: [0, 1, 1, 0, 0, 0, 0], off: 486, f: '0000-01-01T00:00:00.000+08:06' },
    { in: { k: 's', v: '9999-12-31T23:59:59.999' }, wall: [9999, 12, 31, 23, 59, 59, 999], off: 480, f: '9999-12-31T23:59:59.999+08:00' },
    //未給為現在(固定於2025-03-29T17:30:00Z, 台北牆鐘落在倫敦主機之空窗)
    { in: { k: 'u' }, wall: [2025, 3, 30, 1, 30, 0, 0], off: 480, f: '2025-03-30T01:30:00.000+08:00' },
    { in: { k: 'null' }, wall: [2025, 3, 30, 1, 30, 0, 0], off: 480, f: '2025-03-30T01:30:00.000+08:00' },
]


//invalid, 無效之案
let invalid = [
    { k: 's', v: '2020-02-30T00:00:00' }, //不存在之日期(修前進位為03-01)
    { k: 's', v: '2019-02-29' },
    { k: 's', v: '2020-13-01T00:00:00' },
    { k: 's', v: '2020-01-01T24:00:00' },
    { k: 's', v: '2020-01-01T00:60:00' },
    { k: 's', v: '2020-01-01 00:00:00' }, //其他寫法
    { k: 's', v: '2020/01/01' },
    { k: 's', v: '2020-01-01T00:00' },
    { k: 's', v: '20200101' },
    { k: 's', v: '1700000000000' },
    { k: 's', v: '' },
    { k: 's', v: 'abc' },
    { k: 's', v: '2020-01-01T00:00:00+24:00' }, //無效之偏移
    { k: 's', v: '2020-01-01T00:00:00+0800' },
    { k: 's', v: '2020-01-01T00:00:00z' },
    { k: 's', v: '9999-12-31T23:00:00Z' }, //台北牆鐘為10000年
    { k: 'n', v: 'NaN' },
    { k: 'n', v: 'Infinity' },
    { k: 'n', v: 9e15 },
    { k: 'd', v: 'invalid' },
    { k: 'fj', v: 'throw' }, //帶dayjs物件標記而取值拋錯(修前拋錯)
    { k: 'fj', v: 'null' },
    { k: 'b' },
    { k: 'o' },
    { k: 'a' },
]


//ops, 對2020-01-01T20:00:00之運算(各主機於2020-01-01前後皆無時差切換); diff之台北日光節約案為時刻差
let opsCase = {
    in: { k: 's', v: '2020-01-01T20:00:00' },
    ops: [['add', 8, 'hour'], ['add', 1, 'day'], ['diff', { k: 's', v: '2020-01-03T20:00:00' }, 'day'], ['diff', { k: 's', v: '2020-01-01T12:00:00Z' }, 'hour'], ['utc']],
}
let opsCaseDst = {
    in: { k: 's', v: '1974-04-01T00:00:00' },
    ops: [['diff', { k: 's', v: '1974-03-31T23:00:00' }, 'hour'], ['diff', { k: 's', v: '1974-03-31T15:00:00Z' }, 'hour']],
}
//opsCase00, 年份0099之加減(只於主機偏移為整分且該期間無切換之主機斷言: Asia/Taipei、UTC)
let opsCase00 = {
    in: { k: 's', v: '0099-06-15T12:00:00' },
    ops: [['add', 1, 'day'], ['add', 1, 'hour']],
}
//opsCaseCal, 跨各主機之日光節約切換(1月至7月、6月至12月)之月加法、月與季與年之diff、startOf日: 兩個ott物件之間之diff與日曆加減不隨主機時區
let opsCaseCal = {
    in: { k: 's', v: '2025-01-15T12:00:00' },
    ops: [['add', 6, 'month'], ['diff', { k: 's', v: '2025-07-15T12:00:00' }, 'month'], ['diff', { k: 's', v: '2026-01-15T12:00:00' }, 'year'], ['startOf', 'day']],
}
let opsCaseCal2 = {
    in: { k: 's', v: '2025-12-15T12:00:00' },
    ops: [['diff', { k: 's', v: '2025-06-15T12:00:00' }, 'month'], ['diff', { k: 's', v: '2025-06-15T12:00:00' }, 'quarter'], ['diff', { k: 's', v: '2025-06-15T12:00:00' }, 'day']],
}
//gapWalls, 台北牆鐘落在某主機時區之空窗或整日跳過之日, 及1900年前(主機之地方平時偏移含秒): 其clone之時刻不變, 欄位不早於台北牆鐘(依dayjs之原生行為往後推移, 不得倒退; 0000-01-01不得跨入負年)
let gapWalls = ['2025-03-09T02:30:00', '2025-03-30T01:30:00', '2025-10-05T02:15:07', '2011-12-30T12:00:09', '2025-03-30T00:30:00', '0000-01-01T00:00:00', '0099-06-15T12:00:00']


//runOtt, 於主機時區tz之子行程逐案取結果; tgt給了以buildOtt(tgt)所建之函數取代ott, 並另取toDate與isUTC
let runOtt = (tz, cs, mod, tgt) => {
    let arg = { at: '2025-03-29T17:30:00Z', cases: cs }
    if (mod) {
        arg.mod = mod
    }
    if (tgt) {
        arg.tz = tgt
        arg.extra = true
    }
    let p = spawnSync(process.execPath, [fpOttRunner, JSON.stringify(arg)], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strictEqual(p.status, 0, `子行程失敗(${tz}): ${p.stderr}`)
    return JSON.parse(p.stdout)
}


describe('ott(input)', function() {

    for (let tz of Object.keys(zones)) {
        it(`主機時區${tz}: 輸入之解讀、format之欄位與偏移、valueOf皆不隨主機時區; 無效者回無效之dayjs物件`, function() {
            let cs = [
                ...valid.map((c) => ({ in: c.in })),
                ...invalid.map((i) => ({ in: i })),
                opsCase,
                opsCaseDst,
                opsCase00,
                opsCaseCal,
                opsCaseCal2,
                ...gapWalls.map((g) => ({ in: { k: 's', v: g }, ops: [['clone']] })),
            ]
            let r = runOtt(tz, cs)
            assert.deepStrictEqual(r.offsets, zones[tz], `env.TZ未生效: ${tz}`)

            //有效
            valid.forEach((c, i) => {
                let o = r.rs[i]
                let [y, mo, d, h, mi, s, ms] = c.wall
                let tag = `${tz} ${JSON.stringify(c.in)}`
                assert.strictEqual(o.valid, true, tag)
                assert.strictEqual(o.f, c.f, tag)
                assert.strictEqual(o.v, expV(y, mo, d, h, mi, s, ms, c.off), tag)
                assert.strictEqual(o.w, expW(y, mo, d), tag)
            })

            //無效
            invalid.forEach((c, j) => {
                let o = r.rs[valid.length + j]
                let tag = `${tz} ${JSON.stringify(c)}`
                assert.strictEqual(o.valid, false, tag)
                assert.strictEqual(o.f, 'Invalid Date', tag)
                assert.strictEqual(o.v, 'NaN', tag)
            })

            //運算: add之新物件、diff、utc
            let oo = r.rs[valid.length + invalid.length]
            assert.deepStrictEqual(oo.ops[0], { valid: true, f: '2020-01-02T04:00:00.000+08:00', v: expV(2020, 1, 2, 4, 0, 0, 0, 480), w: '4' }, tz)
            assert.deepStrictEqual(oo.ops[1], { valid: true, f: '2020-01-02T20:00:00.000+08:00', v: expV(2020, 1, 2, 20, 0, 0, 0, 480), w: '4' }, tz)
            assert.strictEqual(oo.ops[2], -2, tz)
            assert.strictEqual(oo.ops[3], 0, tz)
            assert.strictEqual(oo.ops[4], '2020-01-01T12:00:00.000+00:00', tz)

            //台北日光節約起始: 1974-04-01T00:00:00(推移為01:00+09:00)與前一時之03-31T23:00:00(+08:00)相差1小時
            let od = r.rs[valid.length + invalid.length + 1]
            assert.deepStrictEqual(od.ops, [1, 1], tz)

            //年份0099之加減: 不對映1999
            if (tz === 'Asia/Taipei' || tz === 'UTC') {
                let o0 = r.rs[valid.length + invalid.length + 2]
                assert.deepStrictEqual(o0.ops[0], { valid: true, f: '0099-06-16T12:00:00.000+08:06', v: expV(99, 6, 16, 12, 0, 0, 0, 486), w: expW(99, 6, 16) }, tz)
                assert.deepStrictEqual(o0.ops[1], { valid: true, f: '0099-06-15T13:00:00.000+08:06', v: expV(99, 6, 15, 13, 0, 0, 0, 486), w: expW(99, 6, 15) }, tz)
            }

            //跨主機切換之月加法、月與季與年之diff、startOf日
            let oc = r.rs[valid.length + invalid.length + 3]
            assert.deepStrictEqual(oc.ops[0], { valid: true, f: '2025-07-15T12:00:00.000+08:00', v: expV(2025, 7, 15, 12, 0, 0, 0, 480), w: '2' }, tz)
            assert.strictEqual(oc.ops[1], -6, tz)
            assert.strictEqual(oc.ops[2], -1, tz)
            assert.deepStrictEqual(oc.ops[3], { valid: true, f: '2025-01-15T00:00:00.000+08:00', v: expV(2025, 1, 15, 0, 0, 0, 0, 480), w: '3' }, tz)
            let oc2 = r.rs[valid.length + invalid.length + 4]
            assert.deepStrictEqual(oc2.ops, [6, 2, 183], tz)

            //主機空窗之物件之clone: 時刻不變, 欄位不早於台北牆鐘
            gapWalls.forEach((g, k) => {
                let og = r.rs[valid.length + invalid.length + 5 + k]
                let c = valid.find((x) => x.in.v === g)
                let [y, mo, d, h, mi, s, ms] = c.wall
                assert.strictEqual(og.ops[0].v, expV(y, mo, d, h, mi, s, ms, c.off), `${tz} clone ${g}`)
                assert.ok(og.ops[0].f >= c.f, `${tz} clone ${g}: ${og.ops[0].f}`)
            })
        })
    }

})


//R-OTT-04(規格來源: src/ott.mjs之buildOtt之JSDoc與規則帳本)
//  buildOtt(timeZone)回傳之函數同ott之規則而目標時區為timeZone: 不帶時差者為目標時區之牆鐘(空窗往後推移、重疊取較早), 帶時差者依其時刻, 地方平時之偏移含秒者取最接近之整分而欄位依之換算; 偏移為0者為UTC模式之物件('+00:00')
//  回傳之物件之format()之欄位與'Z'、valueOf()、同為偏移模式(或同為UTC模式)之物件之間之diff不受主機時區影響; 其後之運算沿用原物件之偏移(限制)
//  目標時區取有日光節約者(America/New_York、Europe/London), 各於上列7個主機時區之子行程執行(env.TZ, 斷言偏移生效)


//p0, 左補0
let p0 = (n, k = 2) => String(n).padStart(k, '0')


//expF, 牆鐘欄位與偏移(分)之format('YYYY-MM-DDTHH:mm:ss.SSSZ'), 獨立於被測物
let expF = ([y, mo, d, h, mi, s, ms], off) => {
    let a = Math.abs(off)
    return `${p0(y, 4)}-${p0(mo)}-${p0(d)}T${p0(h)}:${p0(mi)}:${p0(s)}.${p0(ms, 3)}${off < 0 ? '-' : '+'}${p0(Math.floor(a / 60))}:${p0(a % 60)}`
}


//P, 牆鐘欄位與偏移(分)之期望之{ valid, f, v, w }
let P = (wall, off) => {
    return { valid: true, f: expF(wall, off), v: expV(...wall, off), w: expW(wall[0], wall[1], wall[2]) }
}


let S = (v) => ({ k: 's', v })
let I7 = 1784131200000 //2026-07-15T16:00:00Z


//tgts, 各目標時區之案: valid為有效之案(wall為目標時區之牆鐘, off為其偏移(分)); invalid為無效之案; opsCases為運算之案(exp為期望); cloneWalls為落在某主機時區之空窗或地方平時之牆鐘(clone之時刻不變, 欄位不早於原牆鐘)
let tgts = {
    'America/New_York': {
        valid: [
            { in: S('2026-01-15T12:00:00'), wall: [2026, 1, 15, 12, 0, 0, 0], off: -300 },
            { in: S('2026-07-15T12:00:00'), wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            { in: S('2026-07-15T12:00:00.123'), wall: [2026, 7, 15, 12, 0, 0, 123], off: -240 },
            { in: S('2026-01-15'), wall: [2026, 1, 15, 0, 0, 0, 0], off: -300 },
            //目標時區之空窗往後推移(02:00~03:00), 重疊取較早(-04:00), 重疊之較晚者以帶時差給
            { in: S('2026-03-08T02:30:00'), wall: [2026, 3, 8, 3, 30, 0, 0], off: -240 },
            { in: S('2026-11-01T01:30:00'), wall: [2026, 11, 1, 1, 30, 0, 0], off: -240 },
            { in: S('2026-11-01T01:30:00-05:00'), wall: [2026, 11, 1, 1, 30, 0, 0], off: -300 },
            //帶時差: 依其所示之時刻
            { in: S('2026-01-15T12:00:00Z'), wall: [2026, 1, 15, 7, 0, 0, 0], off: -300 },
            { in: S('2026-01-15T12:00:00+08:00'), wall: [2026, 1, 14, 23, 0, 0, 0], off: -300 },
            //數字、Date、dayjs物件
            { in: { k: 'n', v: I7 }, wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            { in: { k: 'd', v: I7 }, wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            { in: { k: 'ds', v: I7 }, wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            { in: { k: 'j', v: I7 }, wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            { in: { k: 'ju', v: I7 }, wall: [2026, 7, 15, 12, 0, 0, 0], off: -240 },
            //牆鐘落在主機時區之空窗或整日跳過之日: 倫敦(2025-03-30 01:00~02:00)、Azores(2025-03-30 00:00~01:00)、Lord Howe(2025-10-05 02:00~02:30)、Apia(2011-12-30整日)
            { in: S('2025-03-30T01:30:00'), wall: [2025, 3, 30, 1, 30, 0, 0], off: -240 },
            { in: S('2025-03-30T00:30:00'), wall: [2025, 3, 30, 0, 30, 0, 0], off: -240 },
            { in: S('2025-10-05T02:15:07'), wall: [2025, 10, 5, 2, 15, 7, 0], off: -240 },
            { in: S('2011-12-30T12:00:09'), wall: [2011, 12, 30, 12, 0, 9, 0], off: -300 },
            //地方平時(-04:56:02)取最接近之整分(-04:56)而欄位依之換算(與所給之牆鐘差2秒); 1883-11-18T12:03:58起為-05:00
            { in: S('0099-06-15T12:00:00'), wall: [99, 6, 15, 12, 0, 2, 0], off: -296 },
            { in: S('1883-11-18T12:05:00'), wall: [1883, 11, 18, 12, 5, 0, 0], off: -300 },
            //年份上限依目標時區之牆鐘: 9999-12-31T23:00:00Z於紐約仍為9999年
            { in: S('9999-12-31T23:00:00Z'), wall: [9999, 12, 31, 18, 0, 0, 0], off: -300 },
            //未給為現在(固定於2025-03-29T17:30:00Z)
            { in: { k: 'u' }, wall: [2025, 3, 29, 13, 30, 0, 0], off: -240 },
            { in: { k: 'null' }, wall: [2025, 3, 29, 13, 30, 0, 0], off: -240 },
        ],
        invalid: [
            S('2026-02-30T00:00:00'),
            S('2026-01-15 12:00:00'),
            S(''),
            S('2026-01-15T12:00:00+24:00'),
            S('0000-01-01T00:00:00Z'), //紐約之牆鐘為西元前
            { k: 'n', v: 'NaN' },
            { k: 'd', v: 'invalid' },
            { k: 'fj', v: 'throw' },
            { k: 'b' },
            { k: 'o' },
        ],
        opsCases: [
            //同一偏移期間內之時、日加減、startOf日、utc、diff
            {
                in: S('2026-01-15T12:00:00'),
                ops: [['add', 8, 'hour'], ['add', 1, 'day'], ['startOf', 'day'], ['utc'], ['diff', S('2026-01-17T12:00:00'), 'day'], ['diff', S('2026-01-15T12:00:00Z'), 'hour']],
                exp: [P([2026, 1, 15, 20, 0, 0, 0], -300), P([2026, 1, 16, 12, 0, 0, 0], -300), P([2026, 1, 15, 0, 0, 0, 0], -300), '2026-01-15T17:00:00.000+00:00', -2, 5],
            },
            //跨目標時區之日光節約切換: 加減沿用原偏移(限制, 1月加6個月仍為-05:00); 兩物件(-05:00、-04:00)之diff之日為牆鐘差、時為時刻差、月之錨點沿用本物件之偏移(限制, 牆鐘同為15日12時而月差為-5)
            {
                in: S('2026-01-15T12:00:00'),
                ops: [['add', 6, 'month'], ['diff', S('2026-07-15T12:00:00'), 'day'], ['diff', S('2026-07-15T12:00:00'), 'hour'], ['diff', S('2026-07-15T12:00:00'), 'month'], ['diff', S('2027-01-15T12:00:00'), 'year']],
                exp: [P([2026, 7, 15, 12, 0, 0, 0], -300), -181, -4343, -5, -1],
            },
            {
                in: S('2026-07-15T12:00:00'),
                ops: [['startOf', 'year'], ['diff', S('2026-01-15T12:00:00'), 'day'], ['diff', S('2026-01-15T12:00:00'), 'month']],
                exp: [P([2026, 1, 1, 0, 0, 0, 0], -240), 181, 5],
            },
            //目標時區之空窗所在日: 日加減沿用原偏移, diff之時為時刻差(23)、日為牆鐘差
            {
                in: S('2026-03-07T12:00:00'),
                ops: [['add', 1, 'day'], ['diff', S('2026-03-08T12:00:00'), 'hour'], ['diff', S('2026-03-08T12:00:00'), 'day']],
                exp: [P([2026, 3, 8, 12, 0, 0, 0], -300), -23, -1],
            },
        ],
        cloneWalls: ['2025-03-30T01:30:00', '2025-03-30T00:30:00', '2025-10-05T02:15:07', '2011-12-30T12:00:09', '0099-06-15T12:00:00', '2026-03-08T02:30:00'],
    },
    'Europe/London': {
        valid: [
            //冬令偏移為0: UTC模式之物件('+00:00')
            { in: S('2026-01-15T12:00:00'), wall: [2026, 1, 15, 12, 0, 0, 0], off: 0 },
            { in: S('2026-07-15T12:00:00'), wall: [2026, 7, 15, 12, 0, 0, 0], off: 60 },
            { in: S('2026-01-15'), wall: [2026, 1, 15, 0, 0, 0, 0], off: 0 },
            //目標時區之空窗往後推移(01:00~02:00), 重疊取較早(+01:00), 重疊之較晚者以帶時差給
            { in: S('2026-03-29T01:30:00'), wall: [2026, 3, 29, 2, 30, 0, 0], off: 60 },
            { in: S('2026-10-25T01:30:00'), wall: [2026, 10, 25, 1, 30, 0, 0], off: 60 },
            { in: S('2026-10-25T01:30:00Z'), wall: [2026, 10, 25, 1, 30, 0, 0], off: 0 },
            //帶時差
            { in: S('2026-07-15T12:00:00Z'), wall: [2026, 7, 15, 13, 0, 0, 0], off: 60 },
            { in: S('2026-01-15T12:00:00+08:00'), wall: [2026, 1, 15, 4, 0, 0, 0], off: 0 },
            //數字、Date、dayjs物件
            { in: { k: 'n', v: I7 }, wall: [2026, 7, 15, 17, 0, 0, 0], off: 60 },
            { in: { k: 'd', v: I7 }, wall: [2026, 7, 15, 17, 0, 0, 0], off: 60 },
            { in: { k: 'j', v: I7 }, wall: [2026, 7, 15, 17, 0, 0, 0], off: 60 },
            { in: { k: 'ju', v: I7 }, wall: [2026, 7, 15, 17, 0, 0, 0], off: 60 },
            { in: { k: 'n', v: 0 }, wall: [1970, 1, 1, 1, 0, 0, 0], off: 60 }, //1968~1971英國標準時間為+01:00, 取自時區資料
            //牆鐘落在主機時區之空窗或整日跳過之日: 紐約(2025-03-09 02:00~03:00)、Azores(2025-03-30 00:00~01:00)、Lord Howe(2025-10-05 02:00~02:30)、Apia(2011-12-30整日)
            { in: S('2025-03-09T02:30:00'), wall: [2025, 3, 9, 2, 30, 0, 0], off: 0 },
            { in: S('2025-03-30T00:30:00'), wall: [2025, 3, 30, 0, 30, 0, 0], off: 0 },
            { in: S('2025-10-05T02:15:07'), wall: [2025, 10, 5, 2, 15, 7, 0], off: 60 },
            { in: S('2011-12-30T12:00:09'), wall: [2011, 12, 30, 12, 0, 9, 0], off: 0 },
            //地方平時(-00:01:15)取最接近之整分(-00:01)而欄位依之換算(差15秒); 1847-12-01T00:00:00地方平時起為+00:00, 其空窗(1分15秒)往後推移
            { in: S('0099-06-15T12:00:00'), wall: [99, 6, 15, 12, 0, 15, 0], off: -1 },
            { in: S('1847-12-01T00:00:30'), wall: [1847, 12, 1, 0, 1, 45, 0], off: 0 },
            { in: S('9999-12-31T23:59:59.999'), wall: [9999, 12, 31, 23, 59, 59, 999], off: 0 },
            //未給為現在(固定於2025-03-29T17:30:00Z)
            { in: { k: 'u' }, wall: [2025, 3, 29, 17, 30, 0, 0], off: 0 },
        ],
        invalid: [
            S('2026-02-30T00:00:00'),
            S('2026/01/15'),
            S('abc'),
            S('2026-01-15T12:00:00+0800'),
            S('0000-01-01T00:00:00Z'), //倫敦之牆鐘(地方平時)為西元前
            S('9999-12-31T23:59:59.999-01:00'), //倫敦之牆鐘為10000年
            { k: 'n', v: 'Infinity' },
            { k: 'fj', v: 'null' },
            { k: 'a' },
        ],
        opsCases: [
            //偏移為0(UTC模式)之物件之運算與其間之diff
            {
                in: S('2026-01-15T12:00:00'),
                ops: [['add', 8, 'hour'], ['add', 1, 'day'], ['startOf', 'day'], ['utc'], ['diff', S('2026-01-17T12:00:00'), 'day'], ['diff', S('2026-01-15T12:00:00Z'), 'hour']],
                exp: [P([2026, 1, 15, 20, 0, 0, 0], 0), P([2026, 1, 16, 12, 0, 0, 0], 0), P([2026, 1, 15, 0, 0, 0, 0], 0), '2026-01-15T12:00:00.000+00:00', -2, 0],
            },
            //目標時區之空窗所在日(UTC模式): 時、日加減與時之diff
            {
                in: S('2026-03-28T12:00:00'),
                ops: [['add', 1, 'day'], ['add', 24, 'hour'], ['diff', S('2026-03-29T12:00:00'), 'hour']],
                exp: [P([2026, 3, 29, 12, 0, 0, 0], 0), P([2026, 3, 29, 12, 0, 0, 0], 0), -23],
            },
            //偏移+01:00之物件: 加減沿用原偏移(限制, 7月加6個月仍為+01:00), startOf, 與同為+01:00之物件之diff, 時之diff為時刻差
            {
                in: S('2026-07-15T12:00:00'),
                ops: [['add', 6, 'month'], ['startOf', 'day'], ['startOf', 'month'], ['diff', S('2026-07-17T12:00:00'), 'day'], ['diff', S('2026-08-15T12:00:00'), 'month'], ['diff', S('2026-01-15T12:00:00'), 'hour']],
                exp: [P([2027, 1, 15, 12, 0, 0, 0], 60), P([2026, 7, 15, 0, 0, 0, 0], 60), P([2026, 7, 1, 0, 0, 0, 0], 60), -2, -1, 4343],
            },
        ],
        cloneWalls: ['2025-03-09T02:30:00', '2025-03-30T00:30:00', '2025-10-05T02:15:07', '2011-12-30T12:00:09', '0099-06-15T12:00:00', '2026-03-29T01:30:00'],
    },
    //Lord Howe: 日光節約為30分(+10:30與+11:00), 空窗與重疊皆30分
    'Australia/Lord_Howe': {
        valid: [
            { in: S('2026-07-15T12:00:00'), wall: [2026, 7, 15, 12, 0, 0, 0], off: 630 },
            { in: S('2026-01-15T12:00:00'), wall: [2026, 1, 15, 12, 0, 0, 0], off: 660 },
            //空窗(2026-10-04 02:00~02:30)往後推移30分, 重疊(2026-04-05 01:30~02:00)取較早(+11:00), 較晚者以帶時差給
            { in: S('2026-10-04T02:15:00.123'), wall: [2026, 10, 4, 2, 45, 0, 123], off: 660 },
            { in: S('2026-04-05T01:45:00'), wall: [2026, 4, 5, 1, 45, 0, 0], off: 660 },
            { in: S('2026-04-05T01:45:00+10:30'), wall: [2026, 4, 5, 1, 45, 0, 0], off: 630 },
            { in: { k: 'n', v: I7 }, wall: [2026, 7, 16, 2, 30, 0, 0], off: 630 },
            { in: { k: 'u' }, wall: [2025, 3, 30, 4, 30, 0, 0], off: 660 },
        ],
        invalid: [S('2026-02-30T00:00:00'), { k: 'o' }],
        opsCases: [
            {
                in: S('2026-07-15T12:00:00'),
                ops: [['add', 1, 'day'], ['diff', S('2026-07-15T12:00:00Z'), 'hour'], ['diff', S('2026-07-17T12:00:00'), 'day']],
                exp: [P([2026, 7, 16, 12, 0, 0, 0], 630), -10, -2],
            },
        ],
        cloneWalls: ['2026-10-04T02:15:00'],
    },
}


describe('buildOtt(timeZone)', function() {

    for (let tgt of Object.keys(tgts)) {
        for (let tz of Object.keys(zones)) {
            it(`目標時區${tgt}、主機時區${tz}: 輸入之解讀、format之欄位與偏移、valueOf、toDate、isUTC與同模式物件之運算皆不隨主機時區; 無效者回無效之dayjs物件`, function() {
                let t = tgts[tgt]
                let cs = [
                    ...t.valid.map((c) => ({ in: c.in })),
                    ...t.invalid.map((i) => ({ in: i })),
                    ...t.opsCases.map((c) => ({ in: c.in, ops: c.ops })),
                    ...t.cloneWalls.map((g) => ({ in: S(g), ops: [['clone']] })),
                ]
                let r = runOtt(tz, cs, null, tgt)
                assert.deepStrictEqual(r.offsets, zones[tz], `env.TZ未生效: ${tz}`)
                let k = 0

                //有效
                for (let c of t.valid) {
                    let o = r.rs[k++]
                    let tag = `${tgt}@${tz} ${JSON.stringify(c.in)}`
                    let e = P(c.wall, c.off)
                    assert.strictEqual(o.valid, true, tag)
                    assert.strictEqual(o.f, e.f, tag)
                    assert.strictEqual(o.v, e.v, tag)
                    assert.strictEqual(o.w, e.w, tag)
                    assert.strictEqual(o.t, e.v, tag) //toDate()之時刻
                    assert.strictEqual(o.u, c.off === 0, tag) //偏移為0者為UTC模式
                }

                //無效
                for (let c of t.invalid) {
                    let o = r.rs[k++]
                    let tag = `${tgt}@${tz} ${JSON.stringify(c)}`
                    assert.strictEqual(o.valid, false, tag)
                    assert.strictEqual(o.f, 'Invalid Date', tag)
                    assert.strictEqual(o.v, 'NaN', tag)
                    assert.strictEqual(o.t, 'NaN', tag)
                }

                //運算
                for (let c of t.opsCases) {
                    let o = r.rs[k++]
                    assert.deepStrictEqual(o.ops, c.exp, `${tgt}@${tz} ops ${JSON.stringify(c.in)}`)
                }

                //clone: 時刻不變, 欄位不早於原牆鐘
                for (let g of t.cloneWalls) {
                    let o = r.rs[k++]
                    assert.strictEqual(o.valid, true, `${tgt}@${tz} ${g}`)
                    assert.strictEqual(o.ops[0].v, o.v, `${tgt}@${tz} clone ${g}`)
                    assert.ok(o.ops[0].f >= o.f, `${tgt}@${tz} clone ${g}: ${o.ops[0].f} < ${o.f}`)
                }
            })
        }
    }

    it('ott與buildOtt(\'Asia/Taipei\')於各主機時區之結果相同', function() {
        //規格: 本套件之ott即buildOtt('Asia/Taipei')
        let cs = [
            ...valid.map((c) => ({ in: c.in })),
            ...invalid.map((i) => ({ in: i })),
            opsCase,
            opsCaseDst,
            opsCase00,
            opsCaseCal,
            opsCaseCal2,
        ]
        for (let tz of Object.keys(zones)) {
            let r0 = runOtt(tz, cs)
            let r1 = runOtt(tz, cs, null, 'Asia/Taipei')
            assert.deepStrictEqual(r1.offsets, zones[tz], `env.TZ未生效: ${tz}`)
            assert.deepStrictEqual(r1.rs.map(({ t, u, ...x }) => x), r0.rs, tz) //t、u為buildOtt之案另取之欄
            assert.ok(r1.rs.every((x) => x.u === false), tz) //台北之偏移皆非0
        }
    })

    it('帶時差之字串之時刻與獨立參考解(欄位以Date.UTC組成後減去時差)一致, 不存在之日期與時差無效者為無效; 含年份0000~0099與時差-00:00', function() {
        //規格: 規則帳本R-OTT-01
        let rng = mulberry32(20261225)
        let ri = (a, b) => a + Math.floor(rng() * (b - a + 1))
        let p = (v, n = 2) => String(v).padStart(n, '0')
        let n = { ok: 0, bad: 0 }
        for (let i = 0; i < 3000; i++) {
            let c = { y: rng() < 0.2 ? ri(0, 99) : ri(1, 9998), mo: ri(1, rng() < 0.1 ? 13 : 12), d: ri(1, 31), h: ri(0, rng() < 0.1 ? 24 : 23), mi: ri(0, 59), s: ri(0, rng() < 0.1 ? 60 : 59), ms: rng() < 0.5 ? ri(0, 999) : null }
            let z = rng() < 0.3 ? 'Z' : `${rng() < 0.5 ? '+' : '-'}${p(ri(0, rng() < 0.1 ? 24 : 23))}:${p(ri(0, 59))}`
            let str = `${p(c.y, 4)}-${p(c.mo)}-${p(c.d)}T${p(c.h)}:${p(c.mi)}:${p(c.s)}${c.ms === null ? '' : `.${p(c.ms, 3)}`}${z}`
            //參考解
            let d = new Date(0)
            d.setUTCFullYear(c.y, c.mo - 1, c.d)
            let valid = c.mo <= 12 && d.getUTCDate() === c.d && c.h <= 23 && c.s <= 59
            let off = z === 'Z' ? 0 : (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(4)))
            valid = valid && Math.abs(off) < 1440
            d.setUTCHours(c.h, c.mi, c.s, c.ms || 0)
            let t = d.getTime() - off * 60000
            let r = mOtt.default(str)
            assert.strictEqual(r.isValid(), valid, str)
            assert.strictEqual(r.valueOf(), valid ? t : NaN, str)
            n[valid ? 'ok' : 'bad']++
        }
        assert.ok(n.ok > 2000 && n.bad > 100, JSON.stringify(n))
    })

    it('src不用Date.parse(時間字串轉時刻一律用wsemi)', function() {
        //規格: 規則帳本R-OTT-01(兩者結果相同而無法由行為分辨, 故以原始碼檢查)
        let RE = /\bDate\s*(\.\s*parse\b|\[\s*['"`]parse)/
        for (let s of ['Date.parse(s)', 'Date . parse', `Date['parse'](s)`]) {
            assert.ok(RE.test(s), s) //判準之自驗
        }
        let fd = fileURLToPath(new URL('../src/', import.meta.url))
        let fns = fs.readdirSync(fd).filter((v) => /\.m?js$/.test(v))
        assert.ok(fns.includes('ott.mjs'))
        for (let fn of fns) {
            let code = fs.readFileSync(path.join(fd, fn), 'utf8').split('\n').filter((v) => !/^\s*(\/\/|\*|\/\*)/.test(v)).join('\n')
            assert.ok(!RE.test(code), fn)
        }
    })

    it('timeZone非執行環境之Intl所接受之時區名稱字串時throw, 訊息固定且不含輸入值', function() {
        //規格: timeZone須為Intl所接受之IANA時區名稱字串(以wsemi datems2strTZ檢測), 否則throw(V19訊息, 不含輸入值)
        let msg = { message: 'invalid timeZone: must be an IANA time zone string' }
        let bads = ['', 'Asia/Taipeii', ' Asia/Taipei', 'Asia/Taipei ', 'Local', 'Z', 1, 0, NaN, null, undefined, {}, [], true, () => 'Asia/Taipei', Object('Asia/Taipei')] //末為包裝字串
        bads.forEach((v, i) => {
            assert.throws(() => mOtt.buildOtt(v), msg, `bads[${i}]`)
        })
        //正向對照: 有效之時區名稱回傳函數; Intl另收之大小寫不同之名稱亦可用(依該Intl解讀)
        for (let v of ['Asia/Taipei', 'America/New_York', 'Europe/London', 'UTC']) {
            assert.strictEqual(typeof mOtt.buildOtt(v), 'function', v)
        }
        let F = 'YYYY-MM-DDTHH:mm:ss.SSSZ'
        assert.strictEqual(mOtt.buildOtt('utc')('2026-01-15T12:00:00').format(F), '2026-01-15T12:00:00.000+00:00')
        assert.strictEqual(mOtt.buildOtt('asia/taipei')('2026-01-15T12:00:00').format(F), '2026-01-15T12:00:00.000+08:00')
    })

})
