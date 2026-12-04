import assert from 'assert'
import { parseBarTime, calcBtDays, calcDayHoldSpan, calcDayHoldOpen } from '../src/barTime.mjs'
import calcOrdersRatio from '../src/calcOrdersRatio.mjs'
import calcOrdersSummarySimple from '../src/calcOrdersSummarySimple.mjs'
import ott from '../src/ott.mjs'


//規格來源: 規則帳本R-BT-01(選項與檢測)、R-BT-03(span之持倉天數)、R-BT-04(span之回測天數); src/barTime.mjs(內部用, 不入聚合入口)
//  parseBarTime(obj, name): intervalSec為有效整數(iseint)、60之倍數且介於60與31536000(365日)之間, 數字或整數字串通過即轉為Number; undefined或null為未給(null)
//    timeBasis為'open'或'span', undefined或null視同'open'; 'span'須同時給intervalSec; 無效即throw, 訊息不含輸入值, 不改寫obj
let DESC = 'a positive integer multiple of 60 up to 31536000'


describe('parseBarTime', function() {

    it('未給(obj為undefined、null、{}、兩欄為undefined或null)時回傳{intervalSec:null,timeBasis:open}', function() {
        //R-BT-01: undefined或null為未給
        for (let obj of [undefined, null, {}, { intervalSec: undefined, timeBasis: undefined }, { intervalSec: null, timeBasis: null }]) {
            assert.deepStrictEqual(parseBarTime(obj, 'opt'), { intervalSec: null, timeBasis: 'open' })
        }
    })

    it('intervalSec為60之倍數之有效整數(含整數字串)且不大於31536000時轉為Number, timeBasis原樣', function() {
        //R-BT-01: 數字或整數字串(同本套件units之慣例), 通過即cint轉型; 範圍含兩端60與31536000
        let goods = [
            [14400, 14400], ['86400', 86400], [' 3600 ', 3600], [60, 60], [120, 120], ['3600.0', 3600],
            ['+86400', 86400], ['0086400', 86400], [604800, 604800], [31536000, 31536000], ['31536000', 31536000],
        ]
        for (let [v, n] of goods) {
            assert.deepStrictEqual(parseBarTime({ intervalSec: v }), { intervalSec: n, timeBasis: 'open' }, `intervalSec=${String(v)}`)
        }
        assert.deepStrictEqual(parseBarTime({ intervalSec: '86400', timeBasis: 'span' }), { intervalSec: 86400, timeBasis: 'span' })
        assert.deepStrictEqual(parseBarTime({ intervalSec: ' 3600 ', timeBasis: 'open' }), { intervalSec: 3600, timeBasis: 'open' })
    })

    it('intervalSec無效時throw, 訊息為invalid <name>.intervalSec: must be a positive integer multiple of 60 up to 31536000(不含輸入值)', function() {
        //R-BT-01: 給了而無效即throw, 不改用預設; 非60之倍數、小於60、大於365日(極大值會使span之摘要變成NaN)皆無效
        let bads = [
            0, -1, -60, 1, 59, 61, 90, 3599, 3601, 1.5, '1.5', '1', '1.0', '1e3', 3600.4, '3600.4', '0', '-3600', '', ' ', 'abc', '0x10', 'Infinity',
            31536001, 31536060, '31536060', 1e13, 9e12, 2 ** 52, 2 ** 60,
            NaN, Infinity, -Infinity, true, false, 10n, 3600n, Object(14400), {}, [], [14400], () => 1,
        ]
        for (let v of bads) {
            assert.throws(() => parseBarTime({ intervalSec: v }, 'settings'), (err) => err.message === `invalid settings.intervalSec: must be ${DESC}`, `intervalSec=${typeof v === 'bigint' ? 'bigint' : String(v)}`)
        }
        assert.throws(() => parseBarTime({ intervalSec: 0 }), { message: `invalid opt.intervalSec: must be ${DESC}` })
    })

    it('timeBasis非open或span時throw, 訊息為invalid <name>.timeBasis: must be one of \'open\', \'span\'', function() {
        //R-BT-01: 字串全等, 大小寫與前後空白皆不接受
        let bads = ['', 'OPEN', 'Span', ' span', 'close', 1, 0, true, {}, [], Object('span')]
        for (let v of bads) {
            assert.throws(() => parseBarTime({ intervalSec: 14400, timeBasis: v }, 'opt'), (err) => err.message === `invalid opt.timeBasis: must be one of 'open', 'span'`, `timeBasis=${String(typeof v)}`)
        }
    })

    it('timeBasis為span而未給intervalSec時throw', function() {
        //R-BT-01: span須同時給intervalSec
        for (let obj of [{ timeBasis: 'span' }, { timeBasis: 'span', intervalSec: null }, { timeBasis: 'span', intervalSec: undefined }]) {
            assert.throws(() => parseBarTime(obj, 'strategies[2].settings'), { message: `invalid strategies[2].settings.intervalSec: must be ${DESC} when strategies[2].settings.timeBasis is 'span'` })
        }
        //intervalSec無效者先報intervalSec本身
        assert.throws(() => parseBarTime({ timeBasis: 'span', intervalSec: -1 }, 'opt'), { message: `invalid opt.intervalSec: must be ${DESC}` })
    })

    it('不改寫呼叫端之物件, 各欄只讀取一次', function() {
        //R-BT-01: 不改寫呼叫端之物件
        let obj = { intervalSec: '86400', timeBasis: 'span', other: 1 }
        let snap = JSON.stringify(obj)
        parseBarTime(obj, 'opt')
        assert.strictEqual(JSON.stringify(obj), snap)
        let nRead = 0
        let objGetter = {
            get intervalSec() {
                nRead++
                return 86400
            },
            timeBasis: 'span',
        }
        assert.deepStrictEqual(parseBarTime(objGetter), { intervalSec: 86400, timeBasis: 'span' })
        assert.strictEqual(nRead, 1)
    })

})


describe('calcDayHoldSpan, calcDayHoldOpen, calcBtDays', function() {

    it('calcDayHoldSpan: 進場棒收盤至出場棒收盤之時長(日), 無條件進位, 至少1日', function() {
        //R-BT-03: 為經過之時長而非根數(日線無缺根時持k根即k日, 有缺根時為經過之日數); 日內以經過時長計, 與午夜位置無關
        let cs = [
            ['2022-07-01T00:00:00', '2022-07-02T00:00:00', 1], //日線次根
            ['2022-07-01T00:00:00', '2022-07-08T00:00:00', 7], //日線持7根
            ['2022-07-01T08:00:00', '2022-07-02T08:00:00', 1], //日線開盤不在0點
            ['2022-07-01T00:00:00', '2022-07-03T00:00:00', 2], //日線07-02缺根: 持1根而經過2日, 取經過之日數
            ['2022-07-01T00:00:00', '2022-07-04T00:00:00', 3], //3日線1根
            ['2024-01-01T00:00:00', '2024-01-15T00:00:00', 14], //週線持2根
            ['2022-07-01T20:00:00', '2022-07-02T00:00:00', 1], //4hr當日最後一根進場、次根出場(現行為2)
            ['2022-07-01T08:00:00', '2022-07-02T04:00:00', 1], //4hr 20小時
            ['2022-07-01T08:00:00', '2022-07-02T08:00:00', 1], //4hr 24小時
            ['2022-07-01T08:00:00', '2022-07-02T12:00:00', 2], //4hr 28小時
            ['2022-07-01T23:00:00', '2022-07-02T00:00:00', 1], //1hr跨午夜
            ['2024-02-29T23:59:00', '2024-03-01T00:00:00', 1], //1分線跨午夜(跨閏日)
            ['2024-02-29T00:00:00', '2024-02-29T23:59:00', 1], //1分線差1分不足1日
            ['2024-02-29T00:00:00', '2024-03-01T00:00:00', 1], //恰1日
            ['2024-02-29T00:00:00', '2024-03-01T00:01:00', 2], //1日又1分(進位)
            ['2024-02-29T00:00:00', '2024-03-01T00:14:00', 2], //1日又14分(進位之邊界: 不可四捨五入)
            ['2024-02-29T00:00:00', '2024-03-02T23:59:00', 3], //2日23時59分
            ['2022-07-01T00:00:00', '2022-07-01T00:00:00', 1], //同時刻(至少1日)
        ]
        for (let [ts, te, d] of cs) {
            assert.strictEqual(calcDayHoldSpan(ts, te), d, `${ts} -> ${te}`)
        }
    })

    it('calcDayHoldOpen: 起日至訖日之日數(頭尾皆含), 日字串取自ott; 年份0000~9999以日曆欄位計, 超出或無效回NaN', function() {
        //R-DATE-01; ottRaw直接以輸入字串為日字串, 隔離ott之解析, 只測日數之計算
        let ottRaw = (t) => ({ format: () => t })
        let cs = [
            ['2020-03-05', '2020-03-05', 1], //同日
            ['2020-01-31', '2020-02-01', 2], //跨月
            ['2019-12-31', '2020-01-01', 2], //跨年
            ['2020-02-28', '2020-03-01', 3], //閏年
            ['2021-02-28', '2021-03-01', 2], //平年
            ['2100-02-28', '2100-03-01', 2], //世紀非閏年
            ['2000-02-28', '2000-03-01', 3], //400年閏年
            ['0000-02-28', '0000-03-01', 3], //年0000為閏年
            ['0099-12-31', '0100-01-01', 2], //年份0~99不對映為1900~1999
            ['9999-12-31', '9999-12-31', 1], //年份上界
            ['2000-01-01', '2030-01-01', 10959], //長區間
            ['2020-01-02', '2020-01-01', 0], //訖日早於起日
            ['2020-03-02', '2020-02-27', -3],
        ]
        for (let [ds, de, d] of cs) {
            assert.strictEqual(calcDayHoldOpen(ottRaw, ds, de), d, `${ds} -> ${de}`)
        }
        let bad = [
            ['Invalid Date', '2020-01-01'],
            ['2020-01-01', 'Invalid Date'],
            ['Invalid Date', 'Invalid Date'],
            ['2021-02-29', '2021-03-01'], //不存在之日
            ['2021-02-29', '2021-02-29'], //同一不存在之日(起訖字串相同亦不得計為1日)
            ['10000-01-01', '10000-01-02'], //年份超出0000~9999
            ['2020-1-1', '2020-01-02'], //非YYYY-MM-DD之寫法
        ]
        for (let [ds, de] of bad) {
            assert.ok(Number.isNaN(calcDayHoldOpen(ottRaw, ds, de)), `${ds} -> ${de}`)
        }
    })

    it('calcBtDays: open為兩標籤之日差(截斷), span計至末根收盤', function() {
        //R-BT-04
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: null, timeBasis: 'open' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 86400, timeBasis: 'open' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 86400, timeBasis: 'span' }), 1013)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 14400, timeBasis: 'span' }), 1012)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-02T20:00:00', { intervalSec: 14400, timeBasis: 'open' }), 1)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-02T20:00:00', { intervalSec: 14400, timeBasis: 'span' }), 2)
        assert.strictEqual(calcBtDays('2022-07-01T00:00:00', '2022-07-01T23:00:00', { intervalSec: 3600, timeBasis: 'span' }), 1)
        //1分線: 首根23:30、末根次日23:29, span恰1日, open為0
        assert.strictEqual(calcBtDays('2024-02-29T23:30:00', '2024-03-01T23:29:00', { intervalSec: 60, timeBasis: 'open' }), 0)
        assert.strictEqual(calcBtDays('2024-02-29T23:30:00', '2024-03-01T23:29:00', { intervalSec: 60, timeBasis: 'span' }), 1)
        //不足1日之窗為0
        assert.strictEqual(calcBtDays('2024-02-29T00:00:00', '2024-02-29T22:00:00', { intervalSec: 3600, timeBasis: 'span' }), 0)
        //週線12根: open 77日, span 84日
        assert.strictEqual(calcBtDays('2024-01-01T00:00:00', '2024-03-18T00:00:00', { intervalSec: 604800, timeBasis: 'open' }), 77)
        assert.strictEqual(calcBtDays('2024-01-01T00:00:00', '2024-03-18T00:00:00', { intervalSec: 604800, timeBasis: 'span' }), 84)
        //每根時長與資料間距不符時不檢查: 日線之窗給14400則只加4小時(截斷後與open同), 給604800則多算6日
        assert.strictEqual(calcBtDays('2023-01-01T00:00:00', '2023-01-07T00:00:00', { intervalSec: 14400, timeBasis: 'span' }), 6)
        assert.strictEqual(calcBtDays('2023-01-01T00:00:00', '2023-01-07T00:00:00', { intervalSec: 604800, timeBasis: 'span' }), 13)
    })

    //R-DATE-03: calcBtDays、calcDayHoldSpan之兩標籤之差以wsemi getTimeDiff計, 不帶時差者為牆鐘差(每日固定86400秒, 不受時區之日光節約影響), 帶時差者為時刻差, 任一無效或一帶一不帶回NaN
    //  DAYS0, 台北午夜不存在之日(1937年改用+09:00與1946~1961、1974、1975、1979之日光節約起始), 以Intl逐30分掃描1896~1989之牆鐘取得
    let DAYS0 = ['1937-10-01', '1946-05-15', '1947-04-15', '1948-05-01', '1949-05-01', '1950-05-01', '1951-05-01', '1952-03-01', '1953-04-01', '1954-04-01', '1955-04-01', '1956-04-01', '1957-04-01', '1958-04-01', '1959-04-01', '1960-06-01', '1961-06-01', '1974-04-01', '1975-04-01', '1979-07-01']
    let addD = (s, n) => new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)) + n)).toISOString().slice(0, 10)

    it('calcBtDays、calcDayHoldSpan: 台北午夜不存在之20日以牆鐘差計(修前少1日或多1日)', function() {
        //前提: 各日之午夜(以+08:00換算之時刻)於台北顯示為01:00, 即該午夜不存在(以Intl判定, 不經被測物)
        let fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        for (let D of DAYS0) {
            let t = Date.parse(`${D}T00:00:00+08:00`)
            assert.strictEqual(fmt.format(new Date(t)), '01:00', `前提: ${D}之午夜不存在`)
        }
        assert.strictEqual(DAYS0.length, 20)

        let open = { intervalSec: null, timeBasis: 'open' }
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        let span4 = { intervalSec: 14400, timeBasis: 'span' }
        for (let D of DAYS0) {
            let D0 = addD(D, -1)
            let D1 = addD(D, 1)
            //open: 自不存在之午夜起1日之窗為1日(修前0日), 至不存在之午夜止亦為1日
            assert.strictEqual(calcBtDays(`${D}T00:00:00`, `${D1}T00:00:00`, open), 1, `open ${D} -> ${D1}`)
            assert.strictEqual(calcBtDays(`${D0}T00:00:00`, `${D}T00:00:00`, open), 1, `open ${D0} -> ${D}`)
            //span: 日線2根(首根開盤至末根收盤)為2日; 4hr自前日20:00至當日20:00為1日又4小時, 截斷為1日
            assert.strictEqual(calcBtDays(`${D0}T00:00:00`, `${D}T00:00:00`, spanD), 2, `span ${D0} -> ${D}`)
            assert.strictEqual(calcBtDays(`${D}T00:00:00`, `${D1}T00:00:00`, spanD), 2, `span ${D} -> ${D1}`)
            assert.strictEqual(calcBtDays(`${D0}T20:00:00`, `${D}T20:00:00`, span4), 1, `span4 ${D0} -> ${D}`)
            //calcDayHoldSpan: 日線次根出場為1日(修前跨入不存在之午夜者為2日), 4hr之20:00至次日04:00為8小時, 進位為1日
            assert.strictEqual(calcDayHoldSpan(`${D0}T00:00:00`, `${D}T00:00:00`), 1, `hold ${D0} -> ${D}`)
            assert.strictEqual(calcDayHoldSpan(`${D}T00:00:00`, `${D1}T00:00:00`), 1, `hold ${D} -> ${D1}`)
            assert.strictEqual(calcDayHoldSpan(`${D0}T20:00:00`, `${D}T04:00:00`), 1, `hold4 ${D0} -> ${D}`)
            assert.strictEqual(calcDayHoldSpan(`${D0}T00:00:00`, `${D1}T00:00:00`), 2, `hold2 ${D0} -> ${D1}`)
        }
    })

    it('calcBtDays、calcDayHoldSpan: 帶時差之標籤為時刻差; 年份0000~0099與地方平時之界不偏; 一帶一不帶或無效回NaN', function() {
        let open = { intervalSec: null, timeBasis: 'open' }
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        //帶時差: 2020-01-01T00:00:00+08:00至2020-01-02T00:00:00Z為32小時
        assert.strictEqual(calcBtDays('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z', open), 1)
        assert.strictEqual(calcBtDays('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z', spanD), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00Z'), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00+08:00', '2019-12-31T16:00:00Z'), 1) //同一時刻, 至少1日
        //年份0099為平年(不對映1999), 0100為平年, 0096為閏年
        assert.strictEqual(calcBtDays('0099-01-01T00:00:00', '0100-01-01T00:00:00', open), 365)
        assert.strictEqual(calcBtDays('0096-01-01T00:00:00', '0097-01-01T00:00:00', open), 366)
        assert.strictEqual(calcBtDays('0099-12-31T00:00:00', '0100-01-01T00:00:00', spanD), 2)
        assert.strictEqual(calcDayHoldSpan('0099-12-31T00:00:00', '0100-01-01T00:00:00'), 1)
        //台北之地方平時(+08:06)與+08:00之界(1896-01-01), 牆鐘差為1日(時刻差少6分)
        assert.strictEqual(calcBtDays('1895-12-31T00:00:00', '1896-01-01T00:00:00', open), 1)
        assert.strictEqual(calcDayHoldSpan('1895-12-31T00:00:00', '1896-01-01T00:00:00'), 1)
        //訖早於起: 截斷向0, 不出現-0(open與span皆然)
        assert.ok(Object.is(calcBtDays('2020-01-02T00:00:00', '2020-01-01T12:00:00', open), 0))
        assert.strictEqual(calcBtDays('2020-01-03T00:00:00', '2020-01-01T12:00:00', open), -1)
        assert.ok(Object.is(calcBtDays('2020-01-03T00:00:00', '2020-01-02T00:00:00', { intervalSec: 3600, timeBasis: 'span' }), 0))
        assert.ok(Object.is(calcBtDays('2020-01-03T00:00:00', '2020-01-02T00:00:00', spanD), 0))
        //calcDayHoldSpan: 訖早於起為至少1日; 多1毫秒即進位
        assert.strictEqual(calcDayHoldSpan('2020-01-03T00:00:00', '2020-01-01T00:00:00'), 1)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00', '2020-01-02T00:00:00.001'), 2)
        assert.strictEqual(calcDayHoldSpan('2020-01-01T00:00:00', '2020-01-02T00:00:00.000'), 1)
        //舊簽章(第一參數為ott)即throw, 不靜默錯位為NaN(第866/855項續: 移除ott參數)
        assert.throws(() => calcBtDays(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00', spanD), { message: 'invalid timeOhlcStart: must be a time string' })
        assert.throws(() => calcBtDays(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00', open), { message: 'invalid timeOhlcStart: must be a time string' })
        assert.throws(() => calcDayHoldSpan(ott, '2020-01-01T00:00:00', '2020-01-03T00:00:00'), { message: 'invalid timeStart: must be a time string' })
        //一帶一不帶、無效、不存在之日期: NaN
        let bad = [
            ['2020-01-01T00:00:00', '2020-01-02T00:00:00Z'],
            ['2020-01-01T00:00:00+08:00', '2020-01-02T00:00:00'],
            ['2020-02-30T00:00:00', '2020-03-02T00:00:00'],
            ['2020-01-01T00:00:00', 'Invalid Date'],
            ['2020-01-01 00:00:00', '2020-01-02 00:00:00'],
            ['', '2020-01-02T00:00:00'],
        ]
        for (let [ts, te] of bad) {
            assert.ok(Number.isNaN(calcBtDays(ts, te, open)), `open ${ts} -> ${te}`)
            assert.ok(Number.isNaN(calcBtDays(ts, te, spanD)), `span ${ts} -> ${te}`)
            assert.ok(Number.isNaN(calcDayHoldSpan(ts, te)), `hold ${ts} -> ${te}`)
        }
    })

    it('calcBtDays、calcDayHoldSpan: 只拒舊簽章; 新簽章之第一參數為函數者同其他無效時間回NaN, 呼叫端之無效時間契約不變', async function() {
        //規格: 舊簽章為第一參數為函數且多給1個實參(calcBtDays 4個、calcDayHoldSpan 3個)即throw; 新簽章之第一參數為函數者同其他非時間字串回NaN
        let spanD = { intervalSec: 86400, timeBasis: 'span' }
        let fn = () => '2020-01-01T00:00:00'
        assert.ok(Number.isNaN(calcBtDays(fn, '2020-01-03T00:00:00', spanD)))
        assert.ok(Number.isNaN(calcDayHoldSpan(fn, '2020-01-03T00:00:00')))
        assert.throws(() => calcDayHoldSpan(fn, '2020-01-01T00:00:00', undefined), { message: 'invalid timeStart: must be a time string' }) //舊簽章之實參數(明給undefined亦算)
        //calcOrdersRatio之span: 已平倉單之timeStart無效(含函數)時dayHold與rProfitOrLossDay為NaN, 不拋錯、不中止其餘訂單
        let os = calcOrdersRatio(ott, [
            { modeResult: 'profit', timeStart: fn, timeEnd: '2020-01-03T00:00:00', rProfitOrLoss: 0.1 },
            { modeResult: 'profit', timeStart: '2020-01-01T00:00:00', timeEnd: '2020-01-03T00:00:00', rProfitOrLoss: 0.21 },
        ], spanD)
        assert.ok(Number.isNaN(os[0].dayHold) && Number.isNaN(os[0].rProfitOrLossDay))
        assert.strictEqual(os[1].dayHold, 2)
        //calcOrdersSummarySimple(不先檢查時間字串): timeOhlcStart無效(含函數)時btDays為NaN, 不拋錯
        let sm = calcOrdersSummarySimple(1000, [], fn, '2020-01-03T00:00:00', spanD)
        assert.ok(Number.isNaN(sm.btDays))
    })

})
