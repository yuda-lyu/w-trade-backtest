import get from 'lodash-es/get.js'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isarr1 from 'wsemi/src/isarr1.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import buildFirstTouch from './buildFirstTouch.mjs'
import calcOrdersSummarySimple from './calcOrdersSummarySimple.mjs'
import settleOrderPnl from './settleOrderPnl.mjs'
import buildBaseUnitNotional from './buildBaseUnitNotional.mjs'
import { isPlainObject, isBaseUnitRuleValue } from './calcBaseUnitQuantity.mjs'
import { parseBarTime, chkOhlcTime, buildAlignBarTime } from './barTime.mjs'
import { parseMode, parseCond } from './parseCond.mjs'
import parseSettingsNum, { parseNumReq, isGiven } from './parseSettings.mjs'
import toNum from './toNum.mjs'


//evaluate之settings數值欄檢測選項(模組層常數, 熱路徑不逐次配置): 只檢uIni、uTrade、rFee(rTakeProfit與rStopLoss以input.tp、input.sl為準); 給settings.unit時uTrade不使用故不檢
let OPT_PS = { keys: ['uIni', 'uTrade', 'rFee'], skipUTrade: false }
let OPT_PS_UNIT = { keys: ['uIni', 'uTrade', 'rFee'], skipUTrade: true }

//MASK_CACHE_MAX_BYTES, 每個session之觸發遮罩快取之位元組上限(遮罩每根K線1位元, 每個(key,方向,th)一份; 累計值為各遮罩之資料位元組加MASK_ENTRY_OVERHEAD_BYTES); 達上限後未快取之條件組改走逐棒迴圈(結果相同), 使門檻為連續值之呼叫端不致無限累積記憶體
let MASK_CACHE_MAX_BYTES = 32 * 1024 * 1024

//MASK_ENTRY_OVERHEAD_BYTES, 每個遮罩快取項之固定開銷(Uint32Array物件、Map條目與其鍵), 累計時另加, 使上限接近實際記憶體(只計資料位元組時, K線40根之遮罩資料僅8位元組而實際每個約270位元組, 上限形同放大數十倍); 取自Node 24實測之每項約260~290位元組, 向上取整
let MASK_ENTRY_OVERHEAD_BYTES = 300

//FT_CACHE_MAX_BYTES, 每個session之先觸結果快取之位元組上限(每個止盈止損組合一份, 每根K線5位元組; 累計值另加FT_ENTRY_OVERHEAD_BYTES); 達上限後淘汰最久未用者, 再用到時重建(結果相同), 使止盈止損為連續值之呼叫端不致無限累積記憶體
let FT_CACHE_MAX_BYTES = 64 * 1024 * 1024

//FT_ENTRY_OVERHEAD_BYTES, 每個先觸結果快取項之固定開銷(Int8Array、Int32Array、所屬物件、Map條目與其鍵), 理由同MASK_ENTRY_OVERHEAD_BYTES
let FT_ENTRY_OVERHEAD_BYTES = 600

//tokNum, 數值鍵之單欄字串(內部用): 數值以最短十進位字串且區分-0, undefined與null各為其名; 不同之值(NaN除外)得不同字串
let tokNum = (v) => (Object.is(v, -0) ? '-0' : String(v))

//readUnitNum, 讀取settings.unit供數值鍵快取(內部用), 對呼叫端物件之讀取與判型之次數與次序同buildBaseUnitNotional: unit之判型、rule、rule之判型、stepSize、minQty、minNotional、unit之再次判型(原式於parseBaseUnitOpt)、buffer、units;
//  rule之三欄為數值且buffer與units為數值或未給(undefined或null)時回傳{nk,snap}: nk為所讀原值之鍵(各欄以tokNum串接, 不代入預設、不轉型; 同鍵即同一組原值, 經buildBaseUnitNotional之檢測結果與名義函數必相同), snap為所讀之值組成之新物件(供首見時交給buildBaseUnitNotional檢測, 各欄只讀一次);
//  原式於某步即throw者(unit或rule非一般物件、rule之欄為數值而無效), 立即停讀其後之欄並回傳{nk:null,snap}: snap只含已讀者, 交給buildBaseUnitNotional即以同一訊息throw(nk為null者不會登錄);
//  rule之欄或buffer、units非數值(數字字串等)時回傳null, 由呼叫端照原式每次經buildBaseUnitNotional檢測(該欄及其以前之欄於此多讀一次, 見規則帳本R-FAST-02之已知差異)
let readUnitNum = (unit) => {
    if (!isPlainObject(unit)) {
        return { nk: null, snap: null }
    }
    let rule = unit.rule
    if (!isPlainObject(rule)) {
        return { nk: null, snap: { rule: null } }
    }
    let stepSize = rule.stepSize
    if (typeof stepSize !== 'number') {
        return null
    }
    if (!isBaseUnitRuleValue(stepSize)) {
        return { nk: null, snap: { rule: { stepSize } } }
    }
    let minQty = rule.minQty
    if (typeof minQty !== 'number') {
        return null
    }
    if (!isBaseUnitRuleValue(minQty)) {
        return { nk: null, snap: { rule: { stepSize, minQty } } }
    }
    let minNotional = rule.minNotional
    if (typeof minNotional !== 'number') {
        return null
    }
    if (!isBaseUnitRuleValue(minNotional)) {
        return { nk: null, snap: { rule: { stepSize, minQty, minNotional } } }
    }
    if (!isPlainObject(unit)) {
        return { nk: null, snap: null }
    }
    let buffer = unit.buffer
    if (buffer !== undefined && buffer !== null && typeof buffer !== 'number') {
        return null
    }
    let units = unit.units
    if (units !== undefined && units !== null && typeof units !== 'number') {
        return null
    }
    return {
        nk: `${tokNum(stepSize)}|${tokNum(minQty)}|${tokNum(minNotional)}|${tokNum(buffer)}|${tokNum(units)}`,
        snap: { rule: { stepSize, minQty, minNotional }, buffer, units },
    }
}

//isMaskable, 條件組可否走觸發遮罩(內部用): 皆非'or'
let isMaskable = (cs) => {
    for (let c of cs) {
        if (c.isOr) {
            return false
        }
    }
    return true
}


/**
 * 建立策略快速評估session，供求解熱路徑(如RGA/PSO目標函數)重複評估同一K線窗之不同條件組合
 *
 * 建置期一次攤提runStrategy每次呼叫都要重建的不變量: 各因子{time,param}序列轉為K棒對位Float64Array(缺值填NaN)、各(tp,sl)組合之first-touch預算表(判定同genKLinesTpSl，惰性建置後快取)
 * first-touch預算表之快取每個session至多64 MiB(各表以K線根數×5位元組加固定開銷600位元組累計，如1萬根約1,300組、10萬根約130組)，達上限後淘汰最久未用者而再用到時重建，結果不變；opt.tpsls所預建者同樣計入；單一表即超過上限時留最近所用之一份
 * 評估期單迴圈逐棒判斷conds觸發並沿calcOrders同式結算(settleOrderPnl)，摘要直接以calcOrdersSummarySimple計算，與官方全鏈(runStrategy→calcOrders→calcOrdersSummary)對應欄位嚴格相等
 * 評估期之加速(輸出與逐棒判斷逐位相同): conds全為'and'時，各(key,方向,th)之觸發(該棒有值且比較為真)於session內惰性建為位元遮罩並跨次evaluate重用，觸發棒為各遮罩之AND；有'or'條件時逐棒判斷；遮罩快取每個session至多32 MiB(以各遮罩之資料位元組〔約K線根數/8〕加固定開銷300位元組累計，使上限接近實際記憶體)，達上限後未快取者逐棒判斷；settings.unit之各數值欄皆為數值(buffer與units亦可未給)且unit與rule為一般物件時，同一組原值只於首見時檢測與以價格1試算，其後沿用(無效者每次皆throw)
 * 觸發語義與runStrategy等價: 任一cond序列於該棒無此時間點即整棒跳過(等同僅於全部cond序列皆有之共同時間點判斷)、有此時間點而param為缺值(null、undefined、空字串與其他不能轉為有限數者；數字字串不是缺值)者只該條件不成立(大於與小於皆同)、'and'組須全真且'or'組至少一真、sym為'>'比大於、'<'比小於
 * 因子序列與K線之時間以時刻對應(時差寫法可不同)，訂單之timeStart為K線之寫法，同runStrategy
 * 觸發棒之Close為0或負數時evaluate即throw，訊息為`invalid orders[索引].priceStart: must be a positive number`(索引為該單於訂單陣列之位置)，與runStrategy之拒收相同，不論有無給settings.unit；未觸發之棒不檢
 * K線之Close為缺值者該棒不進場；High或Low為缺值者，用到該值之止盈或止損視為未觸發，另一側照常(見genKLinesTpSl)
 * evaluate之conds各元素之sym未給(undefined)為'>'，給了須為'>'或'<'；th未給(undefined或null)為0，給了須為有效數字(數字或數字字串，數字字串轉為Number後比較)；opr未給(undefined或null)為'and'，給了須為'and'或'or'；其餘throw且先於任何進場，訊息為`invalid conds[索引].sym: must be one of '>', '<'`、`invalid conds[索引].th: must be a finite number`或`invalid conds[索引].opr: must be one of 'and', 'or'`(與runStrategy同一檢測函數)
 * opt未給(undefined)視為{}(其後依欄位檢測)，給了而非一般物件(wsemi isPlainObj；含null、陣列、函數、類別實例)時throw(訊息為`invalid opt: must be an object`；1.1.70以前之簽章為buildStrategyFastSession(ott, opt)，舊呼叫之第一參數為函數亦以此訊息throw，不靜默錯位)，各鍵只認自有鍵; opt.mode非'long'或'short'(訊息為`invalid opt.mode: must be one of 'long', 'short'`)、opt.arrOhlc非有效陣列(訊息為`invalid opt.arrOhlc: must be a non-empty array`)、其time重複或倒序(訊息為`invalid opt.arrOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid opt.arrOhlc: times must be all with or all without a time offset`)、任一根之time非有效時間字串(訊息為`invalid opt.arrOhlc[索引].time: must be a time string`)或opt.serieses非有效物件(訊息為`invalid opt.serieses: must be a non-empty object`)時throw; evaluate之conds非有效陣列(含空陣列, 同runStrategy；訊息為`invalid conds: must be a non-empty array`)、cond.key非非空字串(訊息為`invalid conds[索引].key: must be a non-empty string`，同runStrategy)或非serieses之自有鍵(訊息為`invalid conds[索引].key: must be a key of opt.serieses`)時throw
 * evaluate之settings給unit({rule,buffer,units}，見calcBaseUnitQuantity)時，各單之uTrade改為依基礎單位之名義(units×q0(進場價)×進場價，不使用settings.uTrade)、uFee為rFee×該單uTrade，與runStrategy之settings.unit同義；未給(undefined或null)unit時行為與輸出不變；unit給了而無效(不是物件、rule之stepSize與minQty與minNotional非正數、buffer非非負數、units非正整數，數字字串視同數字)時throw，且先於任何進場；最大持倉名義(uTradeAllMax)是否超過settings.uIni不檢，由呼叫端以摘要自行比較
 * evaluate之settings之數值欄(uIni、uTrade為正數，rFee為非負數)與input之tp、sl(正數)及opt.tpsls之{tp,sl}收數字或數字字串並轉為Number(與runStrategy同一檢測函數，其後只用轉換值，給數字字串與給數字之摘要與訂單逐位相同)；給了(非undefined與null)而無效即throw、不改用預設(訊息如`invalid settings.uIni: must be a positive number`、`invalid tp: must be a positive number`、`invalid opt.tpsls[索引].tp: must be a positive number`，不含輸入值)，且先於任何進場；settings之uIni、uTrade、rFee未給(undefined或null)取預設；未給之tp或sl同樣throw(同一訊息)；settings給unit時不使用uTrade，不檢；settings之rTakeProfit與rStopLoss於evaluate不使用(以input.tp與input.sl為準)，不檢
 * evaluate之settings給intervalSec(每根K線之秒數)與timeBasis(時間口徑)時原樣交給calcOrdersSummarySimple，與runStrategy之settings同義：timeBasis為'span'(須同時給intervalSec)時btDays計至末根收盤，btYears與等效年化隨之改變；未給或'open'時行為與輸出不變，只給intervalSec亦不變；不檢查intervalSec與K線之實際間距(不符時'span'之btDays失真)；intervalSec給了而非60之倍數之正整數或大於31536000(數字或整數字串)、timeBasis給了而非'open'或'span'、timeBasis為'span'而未給intervalSec時throw，且先於任何進場
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Object} opt 輸入設定物件
 * @param {Array} opt.arrOhlc 輸入K線陣列，各元素需含time(秒時間字串)、Close、High、Low欄位，且依時間由小至大排序而不重複，與runStrategy之funGetSeries(keyOhlc)同一份
 * @param {String} opt.mode 輸入交易方向字串，'long'或'short'
 * @param {Object} opt.serieses 輸入因子序列物件，key為因子名稱，value為{time,param}陣列，param為數字或數字字串，其餘視為缺值
 * @param {Array} [opt.tpsls=[]] 輸入預建first-touch表之{tp,sl}陣列(計入快取上限，超過者只留後列者)，未列組合於evaluate時惰性建置，非有效陣列者用預設，預設[]
 * @returns {Object} 回傳session物件，內含evaluate({conds,tp,sl,settings},opt)評估函數，conds各元素為{key,sym,th,opr}(與runStrategy同構)，settings可給uIni(預設1000)、uTrade(預設1)、rFee(預設0.0005)、unit(依基礎單位定每單名義，預設不使用)、intervalSec(每根K線之秒數，預設不給)與timeBasis(時間口徑'open'或'span'，預設'open')，evaluate預設回傳calcOrdersSummarySimple同構摘要物件，evaluate之opt.withOrders為true(非布林者用預設false)時回傳{orders,summary}(orders與loadKLinesTpSl之ordersFromBars同構，供除錯對照之慢速路徑)
 * @example
 *
 * let arrOhlc = [
 *     { time: '2020-01-01T00:00:00', Open: 100, High: 101, Low: 99, Close: 100 },
 *     { time: '2020-01-01T04:00:00', Open: 100, High: 106, Low: 100, Close: 105 },
 *     { time: '2020-01-01T08:00:00', Open: 105, High: 107, Low: 102, Close: 103 },
 *     { time: '2020-01-01T12:00:00', Open: 103, High: 104, Low: 94, Close: 95 },
 *     { time: '2020-01-01T16:00:00', Open: 95, High: 98, Low: 92, Close: 93 },
 *     { time: '2020-01-01T20:00:00', Open: 93, High: 99, Low: 95, Close: 97 },
 * ]
 *
 * let arrSig = [
 *     { time: '2020-01-01T00:00:00', param: 1 },
 *     { time: '2020-01-01T04:00:00', param: 0 },
 *     { time: '2020-01-01T08:00:00', param: 1 },
 *     { time: '2020-01-01T12:00:00', param: 0 },
 *     { time: '2020-01-01T16:00:00', param: 0 },
 *     { time: '2020-01-01T20:00:00', param: 0 },
 * ]
 *
 * let session = buildStrategyFastSession({
 *     arrOhlc,
 *     mode: 'long',
 *     serieses: { sig: arrSig },
 * })
 *
 * let sm = session.evaluate({
 *     conds: [{ key: 'sig', sym: '>', th: 0.5, opr: 'and' }],
 *     tp: 0.05,
 *     sl: 0.03,
 *     settings: { uIni: 1000, uTrade: 100, rFee: 0.0005 },
 * })
 * console.log(sm.numTrade, sm.rWin, sm.uEquityFinal)
 * // => 2 50.00% 1001.8
 *
 */
let buildStrategyFastSession = (opt = {}) => {

    //opt, 須為一般物件; 舊簽章之第一參數ott(函數)亦於此拒絕
    if (!isPlainObj(opt)) {
        throw new Error(`invalid opt: must be an object`)
    }

    //rd
    let rd = getOptReader('w-trade-backtest buildStrategyFastSession', opt)

    //mode
    let mode = parseMode(rd.read('mode'), 'opt.mode')

    //arrOhlc
    let arrOhlc = rd.read('arrOhlc')
    if (!isarr1(arrOhlc)) { //不以isearr判斷(單一空元素如[{}]亦回false), 各根之time於下列檢測
        throw new Error(`invalid opt.arrOhlc: must be a non-empty array`)
    }

    //serieses
    let serieses = rd.read('serieses')
    if (!iseobj(serieses)) {
        throw new Error(`invalid opt.serieses: must be a non-empty object`)
    }

    //check, K線須依時間嚴格遞增且各根之time皆須有效(同runStrategy): 於建置時即拒絕
    chkOhlcTime(arrOhlc, 'opt.arrOhlc', 'all')

    //n, time, C, Close為缺值者(null、空字串等不能轉為有限數者)存NaN(直接存入Float64Array時null與空字串會成為0)
    let n = arrOhlc.length
    let time = new Array(n)
    let C = new Float64Array(n)
    let kpTimeInd = new Map() //K棒時間→index
    for (let i = 0; i < n; i++) {
        let r = arrOhlc[i]
        time[i] = r.time
        C[i] = toNum(r.Close)
        kpTimeInd.set(r.time, i)
    }

    //timeOhlcStart, timeOhlcEnd
    let timeOhlcStart = n > 0 ? time[0] : ''
    let timeOhlcEnd = n > 0 ? time[n - 1] : ''

    //alignTime, 將因子序列之時間對位至K線(同一時刻而時差寫法不同者改為K線之寫法, 同runStrategy)
    let alignTime = buildAlignBarTime(time)

    //kpAligned, 各因子序列轉K棒對位Float64Array(缺值填NaN), 序列中不屬K棒之時間點不影響觸發(runStrategy亦僅於K棒時間判斷); 無原型之物件(鍵為外部值, 'constructor'等原型鏈上之名稱不可被視為已有)
    //kpNullByArr, 各對位序列之「該時間點存在而值為缺值」之標記(Uint8Array, 1為是), 沒有此種時間點者不登錄: 對位序列以NaN同時表示「無此時間點」與「值為缺值」, 前者整棒跳過而後者只該條件不成立, 逐棒判斷時據此分辨
    //kpMaskByArr, 各對位序列之觸發遮罩快取([比小於之Map, 比大於之Map], 鍵為th), 只登錄本函數所建之對位序列(建置後不再改動, 故遮罩可跨次evaluate重用)
    let kpAligned = Object.create(null)
    let kpNullByArr = new Map()
    let kpMaskByArr = new Map()
    for (let key of Object.keys(serieses)) {
        let arr = new Float64Array(n).fill(NaN)
        let nul = null
        for (let v of serieses[key]) {
            let ind = kpTimeInd.get(alignTime(v.time))
            if (ind !== undefined) {
                let y = toNum(v.param)
                arr[ind] = y
                if (Number.isNaN(y)) {
                    if (nul === null) {
                        nul = new Uint8Array(n)
                    }
                    nul[ind] = 1
                }
            }
        }
        kpAligned[key] = arr
        if (nul !== null) {
            kpNullByArr.set(arr, nul)
        }
        kpMaskByArr.set(arr, [new Map(), new Map()])
    }

    //nw, 遮罩之32位元字數
    let nw = (n + 31) >>> 5

    //nbMask, 每個遮罩快取項之累計位元組數(資料位元組 + 固定開銷)
    let nbMask = nw * 4 + MASK_ENTRY_OVERHEAD_BYTES

    //maskBytes, 已快取之遮罩項之累計位元組數(上限MASK_CACHE_MAX_BYTES)
    let maskBytes = 0

    //getMask, 取(對位序列, 方向, th)之觸發遮罩(惰性建置+快取): 第i位元為1代表該棒有值且比較為真(gt為true比大於, 否則比小於; 缺值NaN之比較恆為false);
    //  th皆為有限數值(parseCond已檢測; Map之鍵依SameValueZero, 0與-0同鍵而比較結果亦同); arr非本session所建之對位序列或已達快取上限時回傳null(呼叫端改走逐棒迴圈)
    let getMask = (arr, gt, th) => {
        let kp = kpMaskByArr.get(arr)
        if (kp === undefined) {
            return null
        }
        let mp = kp[gt ? 1 : 0]
        let m = mp.get(th)
        if (m !== undefined) {
            return m
        }
        if (maskBytes + nbMask > MASK_CACHE_MAX_BYTES) {
            return null
        }
        m = new Uint32Array(nw)
        if (gt) {
            for (let i = 0; i < n; i++) {
                if (arr[i] > th) {
                    m[i >>> 5] |= (1 << (i & 31))
                }
            }
        }
        else {
            for (let i = 0; i < n; i++) {
                if (arr[i] < th) {
                    m[i >>> 5] |= (1 << (i & 31))
                }
            }
        }
        mp.set(th, m)
        maskBytes += nbMask
        return m
    }

    //scan, 計算指定止盈止損之first-touch表{win,hold}
    let scan = buildFirstTouch(arrOhlc)

    //nFt, 可快取之first-touch表數量(各表大小相同); 單一表即超過上限者仍留最近所用之一份
    let nFt = Math.max(1, Math.floor(FT_CACHE_MAX_BYTES / (n * 5 + FT_ENTRY_OVERHEAD_BYTES)))

    //kpFirstTouch, 各(tp,sl)組合之first-touch表快取(惰性建置), 依使用先後排列(取用即移至最後), 滿時淘汰最前者(最久未用)
    let kpFirstTouch = new Map()
    let getFirstTouch = (tp, sl) => {
        let k = `${tp}_${sl}`
        let ft = kpFirstTouch.get(k)
        if (ft !== undefined) {
            kpFirstTouch.delete(k)
        }
        else {
            if (kpFirstTouch.size >= nFt) {
                kpFirstTouch.delete(kpFirstTouch.keys().next().value)
            }
            ft = scan(tp, sl, mode)
        }
        kpFirstTouch.set(k, ft)
        return ft
    }

    //kpBu, 各基礎單位選項之名義函數(同key跨次evaluate重用其價格快取)
    let kpBu = new Map()

    //kpBuNum, settings.unit之數值鍵(readUnitNum之nk)→已檢測之名義函數(即kpBu內者): 同一組原值之檢測結果必相同, 首見時經buildBaseUnitNotional檢測(無效即throw而不登錄), 其後免重做檢測與以價格1試算
    let kpBuNum = new Map()

    //預建
    let tpsls = rd('tpsls', [], isearr, 'a non-empty array', '[]')
    for (let [i, v] of tpsls.entries()) {
        getFirstTouch(parseNumReq(v.tp, 'p', `opt.tpsls[${i}].tp`), parseNumReq(v.sl, 'p', `opt.tpsls[${i}].sl`)) //數字字串轉為Number後才建表與作快取鍵(否則'0.05'與0.05同鍵而表依字串建置)
    }

    //evaluate
    let evaluate = (input = {}, optEv = {}) => {

        //conds, 空陣列同runStrategy一律throw; 不以isearr判斷(單一空元素如[{}]亦回false), 各元素於下列逐一檢測
        let conds = get(input, 'conds', [])
        if (!isarr1(conds)) {
            throw new Error(`invalid conds: must be a non-empty array`)
        }

        //tp, sl
        let tp = get(input, 'tp', null)
        let sl = get(input, 'sl', null)

        //settings
        let st = get(input, 'settings', {})

        //bu, 依基礎單位定每單名義(settings.unit), 未給(undefined或null)為null, 給了而無效於此throw(先於任何進場); 同key跨次重用其價格快取
        //  數值欄皆為數值(buffer與units亦可未給)且unit與rule為一般物件者, 以原值之數值鍵(kpBuNum)取用已檢測者, 首見時才經buildBaseUnitNotional檢測; 其餘照原式每次檢測
        let unit = get(st, 'unit', null)
        let bu = null
        if (unit !== null) {
            let un = readUnitNum(unit)
            if (un !== null) {
                bu = kpBuNum.get(un.nk)
            }
            if (bu === undefined || bu === null) {
                bu = buildBaseUnitNotional(un !== null ? un.snap : unit, 'settings.unit')
                if (kpBu.has(bu.key)) {
                    bu = kpBu.get(bu.key)
                }
                else {
                    kpBu.set(bu.key, bu)
                }
                if (un !== null) {
                    kpBuNum.set(un.nk, bu)
                }
            }
        }

        //bt, 每根時長與時間口徑(settings.intervalSec, settings.timeBasis), 給了而無效於此throw(先於任何進場)
        let bt = parseBarTime(st, 'settings')

        //ps, settings之數值欄(uIni, uTrade, rFee)之檢測與轉型, 給了而無效於此throw(先於任何進場), 通過即轉為Number且其後只用轉換值(與runStrategy同一檢測函數); 未給(undefined或null)取預設(uIni 1000, uTrade 1, rFee 0.0005); 給settings.unit時uTrade不使用故不檢
        let ps = parseSettingsNum(st, 'settings', bu !== null ? OPT_PS_UNIT : OPT_PS)
        let uIni = isGiven(ps.uIni) ? ps.uIni : 1000
        let uTrade = isGiven(ps.uTrade) ? ps.uTrade : 1
        let rFee = isGiven(ps.rFee) ? ps.rFee : 0.0005
        let uFee = rFee * uTrade

        //tp, sl之檢測與轉型(同settings.rTakeProfit與settings.rStopLoss之判準: 須為正數, 數字字串轉為Number); 未給(undefined或null)亦throw
        tp = parseNumReq(tp, 'p', 'tp')
        sl = parseNumReq(sl, 'p', 'sl')

        //withOrders
        let withOrders = getOptReader('w-trade-backtest evaluate', optEv)('withOrders', false, isbol, 'a boolean', 'false')

        //ft
        let ft = getFirstTouch(tp, sl)
        let win = ft.win
        let hold = ft.hold

        //cs, 條件預解析(與runStrategy同一檢測函數), 給了而無效於此throw(先於任何進場); key須為非空字串(同runStrategy), 陣列等轉為字串後即為serieses之鍵者亦拒收; 以索引逐一檢測, 陣列之空位視同undefined而拒收
        let cs = []
        for (let i = 0; i < conds.length; i++) {
            let cond = conds[i]
            let key = get(cond, 'key')
            if (!isestr(key)) {
                throw new Error(`invalid conds[${i}].key: must be a non-empty string`)
            }
            let arr = kpAligned[key]
            if (!arr) {
                throw new Error(`invalid conds[${i}].key: must be a key of opt.serieses`)
            }
            let c = parseCond(cond, 'conds', i)
            c.arr = arr
            c.nul = kpNullByArr.get(arr)
            cs.push(c)
        }

        //ms, 全部條件皆為'and'時各條件之觸發遮罩(依cs之順序); 有'or'條件或任一遮罩不可得(見getMask)時為null, 改走逐棒判斷(原式)
        let ms = null
        if (isMaskable(cs)) {
            ms = []
            for (let c of cs) {
                let m = getMask(c.arr, c.gt, c.th)
                if (m === null) {
                    ms = null
                    break
                }
                ms.push(m)
            }
        }

        //nextFrom, 自第i0棒起(含)之下一個觸發棒之index, 無則回傳-1
        let nextFrom
        if (ms !== null) {

            //遮罩: 各條件之遮罩逐字AND(皆為'and'故須全真; 缺值棒之位元恆為0), 取不小於i0之最低位元(升序, 同逐棒迴圈之順序)
            let nm = ms.length
            let m0 = ms[0]
            nextFrom = (i0) => {
                let w0 = i0 >>> 5
                for (let w = w0; w < nw; w++) {
                    let x = m0[w]
                    for (let j = 1; j < nm; j++) {
                        x &= ms[j][w]
                    }
                    if (w === w0) {
                        x &= (-1 << (i0 & 31))
                    }
                    if (x !== 0) {
                        return (w << 5) + (31 - Math.clz32(x & -x))
                    }
                }
                return -1
            }

        }
        else {

            //逐棒判斷(原式): 自i0起逐棒判斷, 於觸發棒停止; 判斷之時點與次序同原逐棒迴圈(前一觸發棒結算之後才判斷其後之棒)
            nextFrom = (i0) => {
                for (let i = i0; i < n; i++) {

                    //bTrigger, 任一cond之序列於該棒無此時間點即整棒跳過(等同runStrategy僅於全部cond序列皆有之共同時間點判斷); 有此時間點而值為缺值者只該條件不成立(NaN之大小比較皆為false)
                    //  'and'組須全真(空組無約束), 'or'組至少一真(無or組不約束), 與runStrategy合成邏輯同構
                    let bSkip = false
                    let okAnd = true
                    let hasOr = false
                    let okOr = false
                    for (let c of cs) {
                        let y = c.arr[i]
                        if (Number.isNaN(y) && (c.nul === undefined || c.nul[i] === 0)) {
                            bSkip = true
                            break
                        }
                        let b = c.gt ? y > c.th : y < c.th
                        if (c.isOr) {
                            hasOr = true
                            okOr = okOr || b
                        }
                        else {
                            okAnd = okAnd && b
                        }
                    }
                    if (bSkip || !okAnd || (hasOr && !okOr)) {
                        continue
                    }

                    return i
                }
                return -1
            }

        }

        //orders, 依序取觸發棒結算(依timeStart升序產生, 累計順序與calcOrders一致)
        let orders = []
        let uEquity = uIni
        let uCumu = 0
        for (let i = nextFrom(0); i >= 0; i = nextFrom(i + 1)) {

            //進場, 該棒Close
            let c0 = C[i]
            let w = win[i]

            //check, Close為缺值者無成交價, 不進場(同runStrategy)
            if (Number.isNaN(c0)) {
                continue
            }

            //check, 進場價有值而非正數者無從計算盈虧(損益之分母), 與runStrategy之拒收同一訊息與索引; 先於計算名義(其對此種價格另有訊息)
            if (c0 <= 0) {
                throw new Error(`invalid orders[${orders.length}].priceStart: must be a positive number`)
            }

            //uTr, uFe, 該單下單金額與手續費(給settings.unit時依基礎單位之名義)
            let uTr = uTrade
            let uFe = uFee
            if (bu !== null) {
                uTr = bu.getNotional(c0)
                uFe = rFee * uTr
            }

            //o, 訂單紀錄(預設精簡欄位供calcOrdersSummarySimple使用; withOrders時與ordersFromBars同構)
            let o
            if (withOrders) {
                o = {
                    mode,
                    timeStart: time[i],
                    priceStart: c0,
                    uTrade: uTr,
                    rTakeProfit: tp,
                    priceTakeProfit: mode === 'long' ? (1 + tp) * c0 : (1 - tp) * c0,
                    rStopLoss: sl,
                    priceStopLoss: mode === 'long' ? (1 - sl) * c0 : (1 + sl) * c0,
                    timeEnd: '',
                    priceEnd: '',
                    modeResult: '',
                    rFee,
                    uFee: uFe,
                    uProfitOrLoss: '',
                    rProfitOrLoss: '',
                    uCumuProfitOrLoss: '',
                    rCumuProfitOrLoss: '',
                    uEquity: '',
                    uTradeAll: '',
                    rTradeAll: '',
                }
            }
            else {
                o = {
                    timeStart: time[i],
                    timeEnd: '',
                    uTrade: uTr,
                    uProfitOrLoss: '',
                    uEquity: '',
                    modeResult: '',
                }
            }

            //結算(win>=0為已觸發, 未觸發者留空=未平倉, 計入numTrade不計入已結績效)
            if (w >= 0) {
                let priceEnd
                if (w === 1) {
                    priceEnd = mode === 'long' ? (1 + tp) * c0 : (1 - tp) * c0 //止盈線
                }
                else {
                    priceEnd = mode === 'long' ? (1 - sl) * c0 : (1 + sl) * c0 //止損線
                }
                let u = settleOrderPnl(mode, uTr, c0, priceEnd, uFe)
                uCumu += u
                uEquity += u
                o.timeEnd = time[i + hold[i]]
                o.uProfitOrLoss = u
                o.uEquity = uEquity
                o.modeResult = u < 0 ? 'loss' : 'profit'
                if (withOrders) {
                    o.priceEnd = priceEnd
                    o.rProfitOrLoss = u / uTr
                    o.uCumuProfitOrLoss = uCumu
                    o.rCumuProfitOrLoss = dig((uCumu / uIni) * 100, 2) + '%'
                }
            }

            //push
            orders.push(o)

        }

        //summary, 直接調用官方calcOrdersSummarySimple(orders已依timeStart升序故skipSort)
        let summary = calcOrdersSummarySimple(uIni, orders, timeOhlcStart, timeOhlcEnd, { skipSort: true, intervalSec: bt.intervalSec, timeBasis: bt.timeBasis })

        //withOrders時回傳訂單陣列供除錯對照
        if (withOrders) {
            return { orders, summary }
        }

        return summary
    }

    return {
        evaluate,
    }
}


export default buildStrategyFastSession
