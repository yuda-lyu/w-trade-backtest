import ot from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import timezone from 'dayjs/plugin/timezone.js'
import isDate from 'wsemi/src/isDate.mjs'
import istimeTZ from 'wsemi/src/istimeTZ.mjs'
import istimemsTZ from 'wsemi/src/istimemsTZ.mjs'
import time2msTZ from 'wsemi/src/time2msTZ.mjs'
import datems2strTZ from 'wsemi/src/datems2strTZ.mjs'
import getDayOfWeek from 'wsemi/src/getDayOfWeek.mjs'
import genClockTZ from 'wsemi/src/genClockTZ.mjs'


ot.extend(utc)
ot.extend(timezone)


let TZ = 'Asia/Taipei'


//clock, 台北時區之時鐘(wsemi genClockTZ), 時間欄位取自Intl, 不經本機時間解析
let clock = genClockTZ(TZ)


//RE_ISO, wsemi datems2strTZ之輸出'YYYY-MM-DDTHH:mm:ss.SSS±HH:mm'
let RE_ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})([+-])(\d{2}):(\d{2})$/


//toInstant, 輸入轉時刻(epoch毫秒), 不帶時差之字串為目標時區tz之牆鐘時刻, 無效回傳NaN
let toInstant = (input, tz) => {

    //未給為現在
    if (input === undefined || input === null) {
        return Date.now()
    }

    //字串: 帶時差者依其所示之時刻, 不帶時差者為目標時區之牆鐘時刻(日、秒、毫秒時間), 其餘無效
    if (typeof input === 'string') {
        if (istimeTZ(input) || istimemsTZ(input)) {
            return Date.parse(input)
        }
        let ms = time2msTZ(input, tz) //disambiguation為預設之'compatible': 空窗以空窗前之偏移解讀(往後推移空窗之長度), 重疊取較早之時刻
        return ms === null ? NaN : ms
    }

    //數字為epoch毫秒
    if (typeof input === 'number') {
        return input
    }

    //Date物件(以內部槽判定, 並以內建之getTime取值, 不經實例上可能被遮蔽之方法)
    if (isDate(input, { onlyCheckDateObject: true })) {
        return Date.prototype.getTime.call(input)
    }

    //dayjs物件(含他份dayjs所建者, 以其標記判定), 取值拋錯或非數字者無效
    if (ot.isDayjs(input)) {
        try {
            let v = input.valueOf()
            return typeof v === 'number' ? v : NaN
        }
        catch (err) {
            return NaN
        }
    }

    return NaN
}


//build, 以時刻建構目標時區tz之dayjs物件, 無效(或目標時區之牆鐘之年份超出0000~9999)回傳無效之dayjs物件
let build = (t, tz) => {

    //s, 目標時區之牆鐘與偏移(wsemi datems2strTZ: 取自Intl, 不經本機時間; 偏移含秒者取最接近之整分, 欄位依之換算)
    let s = Number.isFinite(t) ? datems2strTZ(t, tz) : ''
    let m = RE_ISO.exec(s)
    if (m === null) {
        return ot(null)
    }
    let y = Number(m[1])
    let mo = Number(m[2])
    let d = Number(m[3])
    let h = Number(m[4])
    let mi = Number(m[5])
    let sec = Number(m[6])
    let msec = Number(m[7])
    let off = (m[8] === '+' ? 1 : -1) * (Number(m[9]) * 60 + Number(m[10]))
    let tm = Date.parse(s) //時刻取整至毫秒(同字串)

    //偏移為0(如UTC、Europe/London之冬令): dayjs之偏移物件不收0(utc外掛之utcOffset(0)改為UTC模式, 且startOf以$offset之真假取牆鐘), 同dayjs timezone外掛回傳UTC模式之物件; 其欄位取自UTC, 不受主機時區影響
    if (off === 0) {
        return ot.utc(tm)
    }

    //dl, 本機Date之欄位為目標時區之牆鐘(dayjs之偏移物件以本機Date承載牆鐘); setFullYear使年份0000~0099不對映為1900~1999
    let dl = new Date(0)
    dl.setFullYear(y, mo - 1, d)
    dl.setHours(h, mi, sec, msec)

    //r, 保留牆鐘並設偏移(同utc外掛之utcOffset之keepLocalTime分支: $offset為目標時區之偏移(分)、$u為false): 欄位取自dl; 不經utcOffset(off, true), 因其把絕對值不大於16之數值當作小時(地方平時如Europe/London之-00:01、Europe/Paris之+00:09會被放大60倍)
    //  不設$x.$localOffset(valueOf以$d之本機偏移回推, 其後之新物件之valueOf與其欄位一致; 若固定之, 跨主機切換之日、月加減與月、年之diff偏1小時)
    let r = ot(dl)
    r.$offset = off
    r.$u = false

    let same = r.$y === y && r.$M === mo - 1 && r.$D === d && r.$H === h && r.$m === mi && r.$s === sec && r.$ms === msec && r.valueOf() === tm
    if (!same) {
        //本機時區無法表示該牆鐘(落在本機時區之日光節約空窗或整日被跳過之日, dl被推移), 或本機偏移含秒(主機時區之地方平時, 如紐約1883年前、巴黎1911年前; getTimezoneOffset只取整分而valueOf偏數秒), 欄位與時刻改以目標時區之牆鐘與時刻為準
        r.$y = y
        r.$M = mo - 1
        r.$D = d
        r.$W = getDayOfWeek(`${m[1]}-${m[2]}-${m[3]}`)
        r.$H = h
        r.$m = mi
        r.$s = sec
        r.$ms = msec

        //valueOf為$d減去($offset加$x.$localOffset)分鐘, 以$x.$localOffset使valueOf即時刻:
        //  lo取dl之實際本機偏移(分, 可含秒之小數)之上取整, $d依之回推: 空窗者即被推移之dl(其後之新物件同dayjs之原生行為, 欄位為推移後之牆鐘), 本機偏移含秒者為dl之後不足1分(不倒退)
        //  lo為0時utc外掛以||改取本機偏移, 故改取最小正數(加於整數之$offset時被吸收, 結果不變)
        let lo = Math.ceil((dl.valueOf() - tm) / 60000 - off)
        r.$d = new Date(tm + (off + lo) * 60000)
        r.$x.$localOffset = lo === 0 ? Number.MIN_VALUE : lo
    }

    //不設$x.$timezone: 設之則timezone外掛接管startOf(endOf、月加減、月之diff亦經之)而依主機時區重算, 跨主機切換者偏移; 代價為offsetName()取主機時區之名稱
    return r
}


/**
 * 建立指定時區之時間函數(同ott之規則，目標時區可指定)，回傳之函數以輸入回傳該時區之dayjs時間物件
 *
 * timeZone須為IANA時區名稱字串(如'Asia/Taipei'、'America/New_York'、'Europe/London'、'UTC')，以wsemi datems2strTZ檢測(即執行環境之Intl所接受者，同wsemi date2strTZ、time2msTZ；Intl另接受之寫法如大小寫不同之名稱、'+08:00'之固定偏移亦可用，依該Intl)，否則throw(含空字串、前後帶空白、非字串；訊息為`invalid timeZone: must be an IANA time zone string`，不含輸入值)；本套件之ott即buildOtt('Asia/Taipei')
 *
 * 回傳之函數之input之解讀(與主機時區無關):
 * 1. undefined或null為現在
 * 2. 帶時差之秒或毫秒時間字串('Z'或'±HH:mm'，同wsemi istimeTZ、istimemsTZ)依其所示之時刻
 * 3. 不帶時差之日、秒或毫秒時間字串('YYYY-MM-DD'視為00:00:00，同wsemi isday、istime、istimems)為目標時區之牆鐘時刻(wsemi time2msTZ)：日光節約開始之空窗以空窗前之偏移解讀(往後推移空窗之長度，如America/New_York之2026-03-08T02:30:00得03:30:00-04:00)，結束時之重疊取較早之時刻(如America/New_York之2026-11-01T01:30:00得-04:00)
 * 4. 數字為epoch毫秒，Date物件(以內部槽判定)與dayjs物件(以dayjs之物件標記判定，含他份dayjs所建者)取其時刻；dayjs物件之valueOf拋錯或非數字者無效
 * 5. 其餘皆無效(不存在之日期、其他寫法之字串、無效之偏移、NaN、Infinity、無效之Date、布林、物件、陣列等)，回傳無效之dayjs物件(isValid()為false、format()為'Invalid Date'、valueOf()為NaN)；目標時區之牆鐘之年份超出0000~9999者亦同
 *
 * 回傳之物件為目標時區之牆鐘與偏移(wsemi datems2strTZ；偏移含秒者如1900年前後之地方平時取最接近之整分，欄位依之換算，與所給之牆鐘差數十秒內)：format()之欄位與'Z'、valueOf()、toDate()、utc()不受主機時區影響，年份0000~0099不對映為1900~1999；兩個同為偏移模式(或同為UTC模式)之物件之間之diff()亦不受主機時區影響(下列限制除外；毫秒、秒、分、時為時刻差；日、週依dayjs扣除兩者偏移之差，即牆鐘差；月、季、年依dayjs以月份錨點推算：以兩者中日欄不小於另一者之物件加整月數取錨點，錨點沿用該物件之偏移，兩者偏移不同(跨目標時區之日光節約切換)而牆鐘相近者可差1，如America/New_York之2026-01-15T12:00:00對2026-07-15T12:00:00之月之diff為-5)
 * 偏移為0之時刻(如'UTC'、'Europe/London'之冬令)回傳dayjs之UTC模式之物件(同dayjs timezone外掛；dayjs之偏移模式不收0)：其本身與其後之運算皆不受主機時區影響，但與偏移非0之物件(如'Europe/London'之夏令)之間之diff之日、週、月、季、年依dayjs改以主機時區計(utc模式不同)
 * 限制(dayjs以本機Date承載牆鐘，以dayjs之方法運算): 其後之運算(add、subtract、startOf、endOf、clone、set等)產生之新物件沿用原物件之偏移(不依目標時區之實際偏移重算：跨目標時區之日光節約切換者，如America/New_York之1月之物件加6個月，偏移仍為-05:00；須正確之偏移時以其valueOf再經本函數)；跨主機時區之日光節約切換之時、分、秒加減與落在主機時區之空窗者，欄位與valueOf偏移(主機時區與目標時區相同者亦然，如二者皆為America/New_York時2026-03-07T12:00:00加24小時偏1小時；startOf等之結果落在主機時區之空窗者同)；目標時區之牆鐘落在主機時區之空窗、或主機時區於該時之偏移含秒(地方平時)者，其新物件之欄位為主機推移後之牆鐘(往後推移不足一個空窗或1分，不倒退)而valueOf不隨之推移(兩者可差至一個空窗，如Pacific/Apia主機時America/New_York之2011-12-30T12:00:00加1日，欄位為2012-01-01而valueOf為2011-12-31)；月、季、年之diff其月份錨點落在主機時區之空窗、或主機時區於該時之偏移含秒者偏移(如Europe/Paris主機時America/New_York之1911-02-15T12:00:00對1911-03-15T12:00:00之月之diff為0，他主機為-1)；diff()之對象與本物件之utc模式不同(如Date、字串、utc()之物件)時依dayjs改以主機時區計；年份0000~0099：startOf、endOf依dayjs對映為1900~1999(UTC模式之物件之日以下之單位除外)，set('month')與月之加減之月底依1900~1999年判定(如0000-02-29經set('month', 1)得0000-02-28)，其餘之加減與set不對映；offsetName()為主機時區之名稱
 *
 * @function
 * @param {String} timeZone 輸入IANA時區名稱字串，例如'Asia/Taipei'
 * @returns {Function} 回傳時間函數，輸入時間(時間字串、epoch毫秒數字、Date物件或dayjs物件，未給為現在)回傳dayjs時間物件
 * @example
 *
 * let ottNy = buildOtt('America/New_York')
 *
 * console.log(ottNy('2026-01-15T12:00:00').format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2026-01-15T12:00:00-05:00'
 *
 * console.log(ottNy('2026-07-15T12:00:00').valueOf())
 * // => 1784131200000
 *
 * console.log(ottNy('2026-03-08T02:30:00').format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2026-03-08T03:30:00-04:00'
 *
 * console.log(buildOtt('Europe/London')('2026-01-15T12:00:00Z').format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2026-01-15T12:00:00+00:00'
 *
 */
let buildOtt = (timeZone) => {

    //timeZone, 以wsemi datems2strTZ檢測(Intl所接受者), 檢測之值即其後所用之值
    if (typeof timeZone !== 'string' || datems2strTZ(0, timeZone) === '') {
        throw new Error(`invalid timeZone: must be an IANA time zone string`)
    }

    return (input) => {
        return build(toInstant(input, timeZone), timeZone)
    }
}


/**
 * 台北時區(Asia/Taipei)之時間函數(即buildOtt('Asia/Taipei'))，回傳dayjs時間物件，供本套件各函數之ott參數
 *
 * input之解讀(與主機時區無關):
 * 1. undefined或null為現在
 * 2. 帶時差之秒或毫秒時間字串('YYYY-MM-DDTHH:mm:ss'或'YYYY-MM-DDTHH:mm:ss.SSS'加'Z'或'±HH:mm'，同wsemi istimeTZ、istimemsTZ)依其所示之時刻
 * 3. 不帶時差之日、秒或毫秒時間字串('YYYY-MM-DD'視為00:00:00，同wsemi isday、istime、istimems)為台北之牆鐘時刻(wsemi time2msTZ)；空窗(1937-10-01與1946~1979日光節約開始之午夜，如1974-04-01T00:00:00~00:59:59)以空窗前之偏移解讀(即往後推移1小時，得01:00:00+09:00起)，重疊(1895-12-31T23:54~23:59地方平時轉+08:00、1945-09-21T00:00~00:59自+09:00回+08:00、1946~1979日光節約結束如1974-09-30T23:00:00~23:59:59)取較早之時刻
 * 4. 數字為epoch毫秒，Date物件(以內部槽判定)與dayjs物件(以dayjs之物件標記判定，含他份dayjs所建者)取其時刻；dayjs物件之valueOf拋錯或非數字者無效
 * 5. 其餘皆無效：不存在之日期(如'2020-02-30T00:00:00')、其他寫法之字串(如'2020-01-01 00:00:00'、'2020/01/01'、數字字串、空字串)、無效之偏移(如'+24:00')、NaN、Infinity、無效之Date、布林、物件、陣列等，回傳無效之dayjs物件(isValid()為false、format()為'Invalid Date'、valueOf()為NaN)；台北牆鐘之年份超出0000~9999者亦同
 *
 * 回傳之物件為台北之牆鐘與偏移(+08:00，1896年前為地方平時+08:06，1937~1945與1946~1979之日光節約期間為+09:00)：format()之欄位與'Z'、valueOf()、toDate()、utc()不受主機時區影響，年份0000~0099不對映為1900~1999；兩個ott物件之間之diff()亦不受主機時區影響(下列限制除外；毫秒、秒、分、時為時刻差；日、週依dayjs扣除兩者偏移之差，即牆鐘差；月、季、年依dayjs以月份錨點推算：以兩者中日欄不小於另一者之物件加整月數取錨點，錨點沿用該物件之偏移)
 * 限制(dayjs以本機Date承載牆鐘，以dayjs之方法運算): 其後之運算(add、subtract、startOf、endOf、clone、set等)產生之新物件沿用原物件之偏移(不依台北之歷史偏移重算，跨1979年以前之切換者偏移不符)；跨主機時區之日光節約切換之時、分、秒加減與落在主機時區之空窗者，欄位與valueOf偏移；台北牆鐘落在主機時區之空窗、或主機時區於該時之偏移含秒(地方平時，如紐約1883年前、巴黎1911年前)者，其新物件之欄位為主機推移後之牆鐘(往後推移不足一個空窗或1分，不倒退)而valueOf不隨之推移(兩者可差至一個空窗，如Pacific/Apia主機時2011-12-30T12:00:00加1日，欄位為2012-01-01而valueOf為2011-12-31)；月、季、年之diff其月份錨點落在主機時區之空窗、或主機時區於該時之偏移含秒者偏移(如Europe/Paris主機時1911-02-15T12:00:00對1911-03-15T12:00:00之月之diff為0，他主機為-1)；diff()之對象與本物件之utc模式不同(如Date、字串、utc()之物件)時依dayjs改以主機時區計；年份0000~0099：startOf、endOf(各單位)依dayjs對映為1900~1999，set('month')與月之加減之月底依1900~1999年判定(如0000-02-29經set('month', 1)得0000-02-28)，其餘之加減與set不對映；offsetName()為主機時區之名稱(不設timezone外掛之時區標記，否則startOf、endOf與月之加減改經該外掛而隨主機時區)
 *
 * @function
 * @param {*} [input] 輸入時間，可為時間字串、epoch毫秒數字、Date物件或dayjs物件，未給為現在
 * @returns {Object} 回傳dayjs時間物件
 * @example
 *
 * console.log(ott('2020-01-01T20:00:00').format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2020-01-01T20:00:00+08:00'
 *
 * console.log(ott('2020-01-01T20:00:00Z').format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2020-01-02T04:00:00+08:00'
 *
 * console.log(ott(1577880000000).format('YYYY-MM-DDTHH:mm:ssZ'))
 * // => '2020-01-01T20:00:00+08:00'
 *
 * console.log(ott('2020-02-30T00:00:00').isValid())
 * // => false
 *
 */
let ott = buildOtt(TZ)


//nowTpeStr、nowTpeStrp, 當下台北時間字串(wsemi genClockTZ, 欄位取自Intl)
let nowTpeStr = () => clock.iso8()


let nowTpeStrp = () => clock.stamp8()


export default ott
export { ott, buildOtt, nowTpeStr, nowTpeStrp }
