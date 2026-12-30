import filter from 'lodash-es/filter.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import reject from 'lodash-es/reject.js'
import sortBy from 'lodash-es/sortBy.js'
import iseint from 'wsemi/src/iseint.mjs'
import cint from 'wsemi/src/cint.mjs'
import isday from 'wsemi/src/isday.mjs'
import istime from 'wsemi/src/istime.mjs'
import istimems from 'wsemi/src/istimems.mjs'
import istimeTZ from 'wsemi/src/istimeTZ.mjs'
import istimemsTZ from 'wsemi/src/istimemsTZ.mjs'
import getTimeDiff from 'wsemi/src/getTimeDiff.mjs'
import getDayDiff from 'wsemi/src/getDayDiff.mjs'


//intervalSec之上限(365日)與種類描述(錯誤訊息用)
let INTERVAL_SEC_MAX = 31536000
let INTERVAL_SEC_DESC = 'a positive integer multiple of 60 up to 31536000'


/**
 * 解析並檢測每根K線之時長與時間口徑選項(不入聚合入口; 他套件可經深層路徑取用: import parseBarTime from 'w-trade-backtest/src/barTime.mjs', 或具名匯入{ parseBarTime })
 *
 * 供runStrategy與快速評估之settings、runStrategies之各策略settings、calcOrdersRatio、calcOrdersSummary、calcOrdersSummarySimple、calcSummary、closeAndSummaryOrders、genReport之opt共用，避免各路徑各自解讀選項；呼叫端(如求解)可先以之檢測再把轉型後之值寫入策略之settings
 * intervalSec為每根K線之秒數，須為有效整數(wsemi iseint，數字或整數字串，同本套件units之慣例)、為60之倍數且介於60與31536000(365日)之間，通過即以cint轉為Number；undefined或null為未給(回傳null)
 * timeBasis為時間口徑，'open'為以K線開盤時刻標籤計(現行)，'span'為計入每根K線之時距(持倉時間為進場棒收盤至出場棒收盤，回測期間為首根開盤至末根收盤)；undefined或null視同'open'；'span'須同時給intervalSec
 * 給了而無效即throw(訊息為`invalid ${name}.intervalSec: must be a positive integer multiple of 60 up to 31536000`、`invalid ${name}.timeBasis: must be one of 'open', 'span'`、`invalid ${name}.intervalSec: must be a positive integer multiple of 60 up to 31536000 when ${name}.timeBasis is 'span'`，不含輸入值)，不改用預設(影響口徑之選項，同跨套件規格〈輸入參數之檢測機制〉§11「決定資料口徑之opt」)；不改寫呼叫端之物件
 * 不檢查intervalSec與K線資料之實際間距(不符時'span'之回測天數與closeAndSummaryOrders之區間檢查失真，持倉天數不受影響)
 * obj為undefined或null視為未給兩選項
 *
 * @function
 * @param {Object} obj 輸入含intervalSec與timeBasis之物件(settings或opt)
 * @param {String} [name='opt'] 輸入錯誤訊息所用之名稱字串，預設'opt'
 * @returns {Object} 回傳{intervalSec,timeBasis}，intervalSec為整數或null，timeBasis為'open'或'span'
 * @example
 *
 * console.log(parseBarTime({ intervalSec: '86400', timeBasis: 'span' }, 'settings'))
 * // => { intervalSec: 86400, timeBasis: 'span' }
 *
 */
let parseBarTime = (obj, name = 'opt') => {

    //各欄只讀取一次
    let given = obj !== undefined && obj !== null
    let vIntervalSec = given ? obj.intervalSec : undefined
    let vTimeBasis = given ? obj.timeBasis : undefined

    //intervalSec, 60之倍數且介於60與365日之間(極大值會使'span'之摘要變成NaN, 故設上限)
    let intervalSec = null
    if (vIntervalSec !== undefined && vIntervalSec !== null) {
        if (!iseint(vIntervalSec, { min: 60, max: INTERVAL_SEC_MAX }) || cint(vIntervalSec) % 60 !== 0) {
            throw new Error(`invalid ${name}.intervalSec: must be ${INTERVAL_SEC_DESC}`)
        }
        intervalSec = cint(vIntervalSec)
    }

    //timeBasis
    let timeBasis = 'open'
    if (vTimeBasis !== undefined && vTimeBasis !== null) {
        if (vTimeBasis !== 'open' && vTimeBasis !== 'span') {
            throw new Error(`invalid ${name}.timeBasis: must be one of 'open', 'span'`)
        }
        timeBasis = vTimeBasis
    }

    //span須有intervalSec
    if (timeBasis === 'span' && intervalSec === null) {
        throw new Error(`invalid ${name}.intervalSec: must be ${INTERVAL_SEC_DESC} when ${name}.timeBasis is 'span'`)
    }

    return { intervalSec, timeBasis }
}


/**
 * 判斷是否為回測起訖所收之時間字串(內部用, 不入聚合入口與文件)
 *
 * 收不帶時差之日、秒、毫秒時間(wsemi isday、istime、istimems)與帶時差之秒、毫秒時間(istimeTZ、istimemsTZ)，日期須存在；即wsemi getTimeDiff所收者
 *
 * @function
 * @param {*} v 輸入值
 * @returns {Boolean} 回傳是否有效布林值
 * @example
 *
 * console.log(isBarTime('2020-01-01T00:00:00'), isBarTime('2020-02-30T00:00:00'))
 * // => true false
 *
 */
let isBarTime = (v) => isday(v) || istime(v) || istimems(v) || istimeTZ(v) || istimemsTZ(v)


/**
 * 檢測回測之起訖時間(內部用, 不入聚合入口與文件)
 *
 * 供calcSummary、calcOrdersSummary、runStrategies(逐策略)與genReport(起訖皆明給時，先於讀取檔案)共用；任一非有效時間字串(見isBarTime)時throw(訊息為`invalid timeOhlcStart: must be a time string`或timeOhlcEnd)，兩者一帶一不帶時差時throw(訊息為`invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one`)，不含輸入值：否則回測天數為NaN而摘要之年化欄位成為'NaN%'
 * 不檢查先後
 *
 * @function
 * @param {*} timeOhlcStart 輸入起始時間
 * @param {*} timeOhlcEnd 輸入結束時間
 * @returns {undefined} 無回傳，無效時throw
 * @example
 *
 * chkTimeRange('2020-01-01T00:00:00', '2020-01-02T00:00:00')
 *
 */
let chkTimeRange = (timeOhlcStart, timeOhlcEnd) => {
    if (!isBarTime(timeOhlcStart)) {
        throw new Error(`invalid timeOhlcStart: must be a time string`)
    }
    if (!isBarTime(timeOhlcEnd)) {
        throw new Error(`invalid timeOhlcEnd: must be a time string`)
    }
    if (getTimeDiff(timeOhlcStart, timeOhlcEnd, 'milliseconds') === null) {
        throw new Error(`invalid timeOhlcEnd: must be a time string with a UTC offset if and only if timeOhlcStart has one`)
    }
}


//isSameForm, 兩者是否為同一寫法之字串: 長度與秒以後之部分(毫秒與時差)皆相同, 此時字串之次序與相同與否即時刻之次序與相同與否(內部用)
let isSameForm = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && a.slice(19) === b.slice(19)


/**
 * 比較兩個時間之先後(內部用, 不入聚合入口與文件)
 *
 * 依時刻比較，不依字串：時差不同之時間字串，其字串次序與時刻次序可能相反(如'2020-01-03T02:00:00+14:00'早於'2020-01-03T00:00:00+00:00')
 * 兩字串為同一寫法者(見isSameForm)，字串次序即時刻次序，逕以字串比較(K線逐根檢查之熱路徑，不逐根解析)；其餘以wsemi getTimeDiff計時刻差
 * 無從得知時刻差者(任一非有效時間字串，或一帶一不帶時差)以原值之大小比較
 *
 * @function
 * @param {*} a 輸入時間
 * @param {*} b 輸入時間
 * @returns {Number} 回傳a早於b為-1、a晚於b為1、相同或無從比較為0
 * @example
 *
 * console.log(cmpBarTime('2020-01-03T02:00:00+14:00', '2020-01-03T00:00:00+00:00'))
 * // => -1
 *
 */
let cmpBarTime = (a, b) => {
    if (!isSameForm(a, b)) {
        let d = getTimeDiff(a, b, 'milliseconds')
        if (d !== null) {
            return d > 0 ? -1 : (d < 0 ? 1 : 0)
        }
    }
    return a < b ? -1 : (a > b ? 1 : 0)
}


//isSameBarTime, 兩者是否為同一時間: 相等, 或皆為字串而為同一時刻(cmpBarTime對無從比較者亦回傳0, 故非字串者只認相等)(內部用)
let isSameBarTime = (a, b) => a === b || (typeof a === 'string' && typeof b === 'string' && cmpBarTime(a, b) === 0)


/**
 * 依時刻由早至晚排序(內部用, 不入聚合入口與文件)
 *
 * 供calcOrders、calcSummary、calcOrdersSummary與runStrategies之訂單共用；以cmpBarTime比較，同一時刻者(含寫法不同者)維持所給次序，故結果不因寫法而異；全部為同一寫法者與依字串排序相同
 * 時間非字串者無從比較，依lodash sortBy之次序排於其後
 *
 * @function
 * @param {Array} rows 輸入物件陣列
 * @param {String} key 輸入時間之欄名字串
 * @returns {Array} 回傳排序後之新陣列
 * @example
 *
 * console.log(sortByBarTime([{ t: '2020-01-01T00:00:00Z' }, { t: '2020-01-01T02:00:00+08:00' }], 't'))
 * // => [ { t: '2020-01-01T02:00:00+08:00' }, { t: '2020-01-01T00:00:00Z' } ]
 *
 */
let sortByBarTime = (rows, key) => {
    let hasTime = (o) => typeof get(o, key) === 'string'
    return [
        ...filter(rows, hasTime).sort((a, b) => cmpBarTime(a[key], b[key])),
        ...sortBy(reject(rows, hasTime), key),
    ]
}


/**
 * 由各時間之變化量計算各時間之累計值(內部用, 不入聚合入口與文件)
 *
 * 供calcOrdersSummary與calcOrdersSummarySimple計算持倉共用，使兩者逐位相同；同一時刻之全部變化量(不論寫法)依所給次序併計後才累加，各寫法皆得該時刻之累計值，故累計值不因寫法而異(逐位相同：浮點加法之結果隨次序而異，故不先依寫法分別加總)
 * 全部為同一寫法者(熱路徑)只檢查一次而不逐一以cmpBarTime比較
 *
 * @function
 * @param {Iterable} deltas 輸入各筆變化量，各元素為[時間字串, 數字]，同一時間可有多筆
 * @returns {Map} 回傳累計值，鍵為deltas內之各時間
 * @example
 *
 * console.log(accumByBarTime([['2020-01-01T04:00:00Z', -1], ['2020-01-01T00:00:00Z', 1], ['2020-01-01T12:00:00+08:00', 1]]))
 * // => Map(3) { '2020-01-01T00:00:00Z' => 1, '2020-01-01T04:00:00Z' => 1, '2020-01-01T12:00:00+08:00' => 1 }
 *
 */
let accumByBarTime = (deltas) => {

    //sumBy, 依時間之鍵併計變化量
    let sumBy = (toKey) => {
        let kp = new Map()
        for (let [t, d] of deltas) {
            let k = toKey(t)
            kp.set(k, (kp.has(k) ? kp.get(k) : 0) + d)
        }
        return kp
    }

    //kpDelta, 以時間字串為鍵併計; ts, 依時刻由早至晚
    let kpDelta = sumBy((t) => t)
    let ts = [...kpDelta.keys()].sort()

    //kpFirst, 同一時刻有多種寫法者, 其第2種以後之寫法對至首種; 有此者改以首種為鍵重新併計
    let kpFirst = new Map()
    if (!ts.every((t) => isSameForm(t, ts[0]))) {
        ts.sort(cmpBarTime)
        for (let i = 1; i < ts.length; i++) {
            if (isSameBarTime(ts[i - 1], ts[i])) {
                kpFirst.set(ts[i], kpFirst.has(ts[i - 1]) ? kpFirst.get(ts[i - 1]) : ts[i - 1])
            }
        }
        if (kpFirst.size > 0) {
            kpDelta = sumBy((t) => (kpFirst.has(t) ? kpFirst.get(t) : t))
        }
    }

    let accm = 0
    let kpAccm = new Map()
    for (let t of ts) {
        if (!kpFirst.has(t)) { //他種寫法緊接首種之後, 沿用其累計值
            accm += kpDelta.get(t)
        }
        kpAccm.set(t, accm)
    }

    return kpAccm
}


/**
 * 產生將時間對位至K線之函數(內部用, 不入聚合入口與文件)
 *
 * 供runStrategy、buildStrategyFastSession(因子序列之時間)與loadKLinesTpSl(進場時間)共用：以時間為鍵查找K線時，同一時刻而寫法不同者以字串查無而被靜默略過
 * 回傳之函數收一時間，K線有同一時刻者回傳該根K線之時間字串(K線之寫法)，否則原樣回傳(查無即不對位)；非有效時間字串之K線時間只以字串相同者對位
 * 字串相同者(熱路徑)與寫法同K線者不逐根比較；其餘以cmpBarTime二分搜尋，先試前次所得之次根(序列多依時間排列)
 *
 * @function
 * @param {Array} ts 輸入各根K線之時間陣列，須依時刻嚴格遞增(見chkOhlcTime)
 * @returns {Function} 回傳函數，傳入時間回傳對位後之時間
 * @example
 *
 * let alignTime = buildAlignBarTime(['2020-01-01T00:00:00Z', '2020-01-01T04:00:00Z'])
 * console.log(alignTime('2020-01-01T12:00:00+08:00'))
 * // => '2020-01-01T04:00:00Z'
 *
 */
let buildAlignBarTime = (ts) => {
    let own = new Set(ts)
    let isUni = null //K線是否皆為同一寫法, 惰性判定
    let us = null //有效之K線時間, 惰性取得
    let iNext = 0 //前次對到者之次根

    return (t) => {

        //check, 字串相同者即為該根, 非字串者無從比較
        if (typeof t !== 'string' || own.has(t)) {
            return t
        }

        //check, 寫法同K線而字串不同者必非同一時刻
        if (isUni === null) {
            isUni = ts.every((v) => isSameForm(v, ts[0]))
        }
        if (isUni && isSameForm(t, ts[0])) {
            return t
        }

        //二分搜尋
        if (us === null) {
            us = ts.filter((v) => isBarTime(v))
        }
        let i0 = 0
        let i1 = us.length - 1
        let i = Math.min(iNext, i1)
        while (i0 <= i1) {
            let r = cmpBarTime(us[i], t)
            if (r === 0) {
                iNext = i + 1
                return us[i]
            }
            if (r < 0) {
                i0 = i + 1
            }
            else {
                i1 = i - 1
            }
            i = (i0 + i1) >> 1
        }

        return t
    }
}


/**
 * 檢測K線之時間是否嚴格遞增，且全部帶或全部不帶時差(內部用, 不入聚合入口與文件)
 *
 * 供calcOrders、genKLinesTpSl、buildKLinesTpSl、runStrategy與buildStrategyFastSession共用；各根之time重複或倒序時throw，訊息為`invalid ${name}: must be in strictly increasing order of time`，不含輸入值
 * 重複或倒序時各函數之結果互不相同(依位置掃描者把較早之K線當成其後之K線，依時間查找者只留一根)，故不排序或去重後照算
 * 帶與不帶時差者混用時無從得知先後，throw且先於次序之判定，訊息為`invalid ${name}: times must be all with or all without a time offset`
 * 兩者皆只以有效時間(見isBarTime)判定，非有效時間字串之time不影響其前後兩根之判定
 * validFor為'mid'或'all'時，其後另檢各根之time，非有效時間字串者throw，訊息為`invalid ${name}[索引].time: must be a time string`：該棒恰為出場棒時，runStrategy依時間查找而可能略過該棒，buildStrategyFastSession依位置掃描而於該棒結單，兩者結果不同，故皆拒絕
 *   'mid'不檢首末兩根(runStrategy：首末兩根由起訖時間之檢查拒絕，訊息不同)，'all'全部皆檢(buildStrategyFastSession)，未給則皆不檢
 *
 * @function
 * @param {Array} arrOhlc 輸入K線陣列
 * @param {String} name 輸入錯誤訊息所用之名稱字串
 * @param {String} [validFor=''] 輸入須為有效時間之範圍字串，'mid'、'all'或空字串，預設''
 * @returns {undefined} 無回傳，無效時throw
 * @example
 *
 * chkOhlcTime([{ time: '2020-01-01T00:00:00' }, { time: '2020-01-01T04:00:00' }], 'arrOhlc')
 *
 */
let chkOhlcTime = (arrOhlc, name, validFor = '') => {

    //tsAll
    let tsAll = map(arrOhlc, 'time')

    //check
    chkIncTime(tsAll, name)
    if (validFor === '') {
        return
    }

    //check, 各根之time須為有效時間; 首根以外者多與前一有效時間為同一寫法且同一日, 只檢其時分秒(逐根解析約慢數倍)
    let i0 = validFor === 'all' ? 0 : 1
    let i1 = validFor === 'all' ? tsAll.length : tsAll.length - 1
    let tPre = null
    for (let i = i0; i < i1; i++) {
        let t = tsAll[i]
        if (tPre !== null && isSameForm(tPre, t) && t.slice(0, 11) === tPre.slice(0, 11) && REG_HMS.test(t.slice(11, 19))) {
            continue
        }
        if (!isBarTime(t)) {
            throw new Error(`invalid ${name}[${i}].time: must be a time string`)
        }
        tPre = t
    }
}


//REG_HMS, 有效之時分秒(內部用), 判準同isBarTime所含之各時間判斷函數
let REG_HMS = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/

//chkIncTime, 檢測各時間是否嚴格遞增且全部帶或全部不帶時差(內部用, 見chkOhlcTime)
let chkIncTime = (ts, name) => {

    //isInc, 各時間是否皆晚於前一個: 同一寫法者比字串(熱路徑, 不逐根解析), 其餘須兩者皆有效、同帶或同不帶時差且後者較晚(否則getTimeDiff為null或非正數)
    //  同一寫法而字串遞增之區段內, 無效者不影響有效者之遞增; 區段相接處兩者皆有效, 故成立即有效時間皆遞增且未混用
    let msDiff = (ts, i) => getTimeDiff(ts[i - 1], ts[i], 'milliseconds')
    let isInc = (ts) => ts.every((t, i) => i === 0 || (isSameForm(ts[i - 1], t) ? ts[i - 1] < t : msDiff(ts, i) > 0))

    //有效資料只走訪一次, 不成立者再剔除無效時間重新比較
    if (isInc(ts)) {
        return
    }
    ts = ts.filter((t) => isBarTime(t))
    if (isInc(ts)) {
        return
    }

    //皆為有效時間, 故時刻差為null者即一帶一不帶時差
    if (ts.some((t, i) => i > 0 && msDiff(ts, i) === null)) {
        throw new Error(`invalid ${name}: times must be all with or all without a time offset`)
    }
    throw new Error(`invalid ${name}: must be in strictly increasing order of time`)
}


/**
 * 計算回測天數btDays(內部用, 不入聚合入口與文件)；calcOrdersSummary與calcOrdersSummarySimple共用，使兩者之btDays逐位相同
 *
 * bt.timeBasis為'open'時為首根與末根開盤時刻標籤之日差(截斷)；為'span'時計至末根收盤(末根開盤加bt.intervalSec秒)，即首根開盤至末根收盤之整日數(截斷)
 * 日差以wsemi getTimeDiff計兩標籤之差：不帶時差之標籤為牆鐘差(每日固定86400秒，不受時區之日光節約影響，如Asia/Taipei之1974-04-01至04-02為1日)，帶時差者為時刻差；任一無效或一帶一不帶時差回傳NaN；不經ott
 * 'span'時timeOhlcEnd須為末根K線之開盤時刻(若傳入窗之結束時刻而非末根開盤，會多算一根)；不足1日之窗為0(年化與等效年化為0)
 * 1.1.70以前之簽章為calcBtDays(ott, timeOhlcStart, timeOhlcEnd, bt)：以舊簽章呼叫(第一參數為函數且給4個實參)即throw(訊息為`invalid timeOhlcStart: must be a time string`)，不靜默錯位；新簽章(3個實參)之第一參數為函數者同其他非時間字串回傳NaN(calcOrdersSummarySimple之無效時間契約不變)
 *
 * @function
 * @param {String} timeOhlcStart 輸入首根開盤時刻字串
 * @param {String} timeOhlcEnd 輸入末根開盤時刻字串
 * @param {Object} bt 輸入parseBarTime之回傳物件
 * @returns {Number} 回傳回測天數，任一時刻無效時回傳NaN
 * @example
 *
 * console.log(calcBtDays('2022-07-01T00:00:00', '2025-04-08T00:00:00', { intervalSec: 86400, timeBasis: 'span' }))
 * // => 1013
 *
 */
let calcBtDays = (timeOhlcStart, timeOhlcEnd, bt, ...rest) => {

    //舊簽章(ott, timeOhlcStart, timeOhlcEnd, bt): 第一參數為函數且多給1個實參; 只拒舊簽章, 新簽章之無效時間仍回NaN
    if (typeof timeOhlcStart === 'function' && rest.length > 0) {
        throw new Error(`invalid timeOhlcStart: must be a time string`)
    }

    //ms, 兩標籤之差(毫秒)
    let ms = getTimeDiff(timeOhlcStart, timeOhlcEnd, 'milliseconds')
    if (ms === null) {
        return NaN
    }

    //span計至末根收盤
    if (bt.timeBasis === 'span') {
        ms += bt.intervalSec * 1000
    }

    return Math.trunc(ms / 86400000) + 0 //截斷, +0使-0為0
}


/**
 * 計算timeBasis為'span'時之持倉天數(內部用, 不入聚合入口與文件)
 *
 * 進場於進場棒收盤(timeStart加每根時長)、出場至遲於出場棒收盤(timeEnd加每根時長)，兩者之差等於兩開盤時刻標籤之差；以日計(取小數)、無條件進位、至少1日
 * 為經過之時長而非根數: 日線無缺根時持k根即k日，有缺根時為經過之日數
 * 兩標籤之差以wsemi getTimeDiff計：不帶時差之標籤為牆鐘差(每日固定86400秒，不受時區之日光節約影響，如Asia/Taipei之1974-03-31至04-01為1日)，帶時差者為時刻差；任一無效或一帶一不帶時差回傳NaN；不經ott
 * 1.1.70以前之簽章為calcDayHoldSpan(ott, timeStart, timeEnd)：以舊簽章呼叫(第一參數為函數且給3個實參)即throw(訊息為`invalid timeStart: must be a time string`)，不靜默錯位；新簽章(2個實參)之第一參數為函數者同其他非時間字串回傳NaN(calcOrdersRatio之無效時間契約不變)
 *
 * @function
 * @param {String} timeStart 輸入進場棒之開盤時刻字串
 * @param {String} timeEnd 輸入出場棒之開盤時刻字串
 * @returns {Number} 回傳持倉天數，任一時刻無效時回傳NaN
 * @example
 *
 * console.log(calcDayHoldSpan('2022-07-01T20:00:00', '2022-07-02T00:00:00'))
 * // => 1
 *
 */
let calcDayHoldSpan = (timeStart, timeEnd, ...rest) => {

    //舊簽章(ott, timeStart, timeEnd): 第一參數為函數且多給1個實參; 只拒舊簽章, 新簽章之無效時間仍回NaN
    if (typeof timeStart === 'function' && rest.length > 0) {
        throw new Error(`invalid timeStart: must be a time string`)
    }

    let d = getTimeDiff(timeStart, timeEnd, 'days')
    if (d === null) {
        return NaN
    }
    return Math.max(1, Math.ceil(d))
}


/**
 * 計算timeBasis為'open'時之持倉天數(內部用, 不入聚合入口與文件)
 *
 * 起訖日為ott所給時間物件之日字串('YYYY-MM-DD')，持倉天數為起日至訖日之日數(頭尾皆含，即wsemi getDayDiff之曆日差+1，起訖同日為1)
 * 日數以日曆欄位計，不受時區之日光節約影響(以dayjs之diff計時，起日為午夜不存在之日者少算1日，如Asia/Taipei之1974-04-01)
 * 訖日早於起日時回傳負向之日差+1(日差-1為0)；任一時刻取不到有效日字串(年份0000~9999之有效日)時回傳NaN
 *
 * @function
 * @param {Function} ott 輸入時區時間函數
 * @param {String} timeStart 輸入進場棒之開盤時刻字串
 * @param {String} timeEnd 輸入出場棒之開盤時刻字串
 * @returns {Number} 回傳持倉天數，任一時刻無效時回傳NaN
 * @example
 *
 * console.log(calcDayHoldOpen(ott, '2020-01-01T20:00:00', '2020-01-03T04:00:00'))
 * // => 3
 *
 */
let calcDayHoldOpen = (ott, timeStart, timeEnd) => {
    let ds = ott(timeStart).format('YYYY-MM-DD')
    let de = ott(timeEnd).format('YYYY-MM-DD')

    //n, 曆日差(訖減起, O(1)), 任一無效為null
    let n = getDayDiff(ds, de)
    if (n === null) {
        return NaN
    }

    return n + 1
}


export { parseBarTime, isBarTime, chkTimeRange, cmpBarTime, isSameBarTime, sortByBarTime, accumByBarTime, buildAlignBarTime, chkOhlcTime, calcBtDays, calcDayHoldSpan, calcDayHoldOpen }
export default parseBarTime
