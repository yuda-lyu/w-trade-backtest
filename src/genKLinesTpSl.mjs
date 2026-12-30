import getOptReader from 'wsemi/src/getOptReader.mjs'
import buildFirstTouch from './buildFirstTouch.mjs'
import { chkOhlcTime } from './barTime.mjs'
import { parseNumReq, readNumOpt } from './parseSettings.mjs'


/**
 * 計算各K線進場後之止盈止損先觸結果
 *
 * 以各根K線收盤價為進場價，往後逐根K線掃描first-touch，long以Low<=進場價*(1-sl)判止損、High>=進場價*(1+tp)判止盈
 * short以High>=進場價*(1+sl)判止損、Low<=進場價*(1-tp)判止盈，同根同時觸發時皆先判止損
 * High或Low為缺值(null、undefined、空字串與其他不能轉為有限數者；數字字串不是缺值)之K線，用到該值之判定視為未觸發，另一側照常；Close為缺值之K線無進場價，視為未結
 * 末根K線與掃描至序列末仍未觸發者視為未結，win為-1且pnl與hold為NaN
 * opt.tp、opt.sl須為正數，收數字或數字字串並轉為Number(其後只用轉換值)；其一為null者為不設該側(永不觸及，只以另一側判定)；未給(undefined)、兩者皆為null、或給了而無效(0、負數、NaN、Infinity等)時throw，訊息為`invalid opt.tp: must be a positive number`或opt.sl(兩者皆為null者為opt.tp)
 * opt.mode未給(undefined或null)為'long'，給了而非'long'或'short'(含空字串)時throw，訊息為`invalid opt.mode: must be one of 'long', 'short'`；opt給了而非一般物件時throw
 * arrOhlc之time重複或倒序(訊息為`invalid arrOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid arrOhlc: times must be all with or all without a time offset`)時throw；Close為0或負數之K線視為未結
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {Array} arrOhlc 輸入K線陣列，各元素需含time(秒時間字串)、Close、High、Low欄位，且依時間由小至大排序而不重複
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number|String|null} opt.tp 輸入止盈比例正數或數字字串，如0.05代表5%，null為不設止盈(此時opt.sl不可為null)
 * @param {Number|String|null} opt.sl 輸入止損比例正數或數字字串，如0.05代表5%，null為不設止損(此時opt.tp不可為null)
 * @param {String} [opt.mode='long'] 輸入交易方向字串，可為'long'或'short'，預設'long'
 * @returns {Object} 回傳物件，內含time(時間字串陣列)、pnl(Float64Array，止盈為tp、止損為-sl、未結為NaN)、win(Int8Array，1為止盈先觸、0為止損先觸、-1為未結)、hold(Float64Array，出場K線與進場K線之位移根數，未結為NaN)欄位，各陣列長度同arrOhlc且index對應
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
 * let r = genKLinesTpSl(arrOhlc, { tp: 0.05, sl: 0.05, mode: 'long' })
 * console.log(Array.from(r.win))
 * // => [ 1, 0, 0, -1, 1, -1 ]
 * console.log(Array.from(r.hold))
 * // => [ 1, 2, 1, NaN, 1, NaN ]
 * console.log(Array.from(r.pnl))
 * // => [ 0.05, -0.05, -0.05, NaN, 0.05, NaN ]
 *
 */
let genKLinesTpSl = (arrOhlc, opt = {}) => {

    //rd
    let rd = getOptReader('w-trade-backtest genKLinesTpSl', opt)

    //tp, sl, 數字字串轉為Number後使用(以原字串運算時1+'0.05'為字串相接); 其一為null者為不設該側, 兩者皆為null時沒有任何出場線, 照未給拒收
    let nullTp = rd.read('tp') === null
    let nullSl = rd.read('sl') === null
    let tp = nullTp && !nullSl ? null : parseNumReq(readNumOpt(rd, 'tp', undefined, 'p'), 'p', 'opt.tp')
    let sl = nullSl ? null : parseNumReq(readNumOpt(rd, 'sl', undefined, 'p'), 'p', 'opt.sl')

    //mode
    let mode = rd.strictEnum('mode', 'long', ['long', 'short'])

    //check, K線須依時間嚴格遞增: 以位置往後掃描, 倒序時會以較早之K線判定出場
    chkOhlcTime(arrOhlc, 'arrOhlc')

    //win, hold
    let r = buildFirstTouch(arrOhlc)(tp, sl, mode)
    let win = r.win

    //time, pnl, hold, 未結者之pnl與hold為NaN
    let n = arrOhlc.length
    let time = new Array(n)
    let pnl = new Float64Array(n).fill(NaN)
    let hold = new Float64Array(n).fill(NaN)
    for (let i = 0; i < n; i++) {
        time[i] = arrOhlc[i].time
        if (win[i] >= 0) {
            pnl[i] = win[i] === 1 ? tp : -sl
            hold[i] = r.hold[i]
        }
    }

    return { time, pnl, win, hold }
}


export default genKLinesTpSl
