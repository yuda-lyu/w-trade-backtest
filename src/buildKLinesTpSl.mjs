import path from 'path'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getTimeDiff from 'wsemi/src/getTimeDiff.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import istime from 'wsemi/src/istime.mjs'
import WDataTdprovide from 'w-data-tdprovide/src/WDataTdprovide.mjs'
import buildFirstTouch from './buildFirstTouch.mjs'
import { chkOhlcTime } from './barTime.mjs'
import { parseMode } from './parseCond.mjs'
import { parseNumReq } from './parseSettings.mjs'
import { chkFdRead } from './readSource.mjs'
import { writeText, isSameFile } from './writeOutput.mjs'


//TPS, MODES, opt.tps與opt.modes之預設
let TPS = [4, 5, 6, 7, 8, 9, 10]
let MODES = ['long', 'short']


/**
 * 建置各K線與各止盈止損組合之先觸結果快取檔
 *
 * 以w-data-tdprovide讀取fdOhlc與fdParam資料夾內keyOhlc序列，取ts至te範圍K線後，逐一組合modes與tps計算先觸結果(判定同genKLinesTpSl)
 * fdOhlc與fdParam只供讀取，可為指向資料夾之連結(符號連結、junction)
 * 各組合以`${mode}_${tpsl}`為key存入各根K線，win為1(止盈先觸)、0(止損先觸)或-1(至區間末仍未結)
 * timeEnd於建置時由hold位移換算為絕對時間，故下游查表即得而不需位置索引，未結者為null
 * High或Low為缺值之K線，用到該值之判定視為未觸發，另一側照常；Close為缺值之K線為未結且其close依原值存入(見genKLinesTpSl)，ordersFromBars不以之進場
 * 僅存win、timeEnd與各根close，盈虧由下游loadKLinesTpSl之ordersFromBars以close與手續費重算
 * opt.tps各元素須為正數，收數字或數字字串並轉為Number(meta.tps與組合之key皆用轉換值)；opt.modes各元素須為'long'或'short'；兩者未給(undefined或null)或為空陣列用預設，給了而不是陣列或任一元素無效時reject(訊息如`invalid opt.modes[0]: must be one of 'long', 'short'`)
 * fdOhlc或fdParam非資料夾、fpJson非有效檔案路徑(wsemi chkPath)、opt.keyOhlc非有效字串(訊息為`invalid opt.keyOhlc: must be a non-empty string`)、opt.ts或opt.te非不帶時差之秒時間字串(wsemi istime；訊息為`invalid opt.ts: must be a time string 'YYYY-MM-DDTHH:mm:ss'`或opt.te)、opt.ts晚於opt.te(訊息為`invalid opt.te: must be >= opt.ts`，兩者相等可用)、opt.tps或opt.modes無效時reject，且先於讀取數據與寫檔；fpJson即為fdOhlc或fdParam內opt.keyOhlc之數據檔(`${keyOhlc}.json`，兩資料夾之同名檔皆然，不論其是否已存在)時同樣先於讀取數據與寫檔即reject，訊息為`invalid fpJson: must be a file other than the data file of opt.keyOhlc`，以檔案身分判斷(相對路徑、大小寫、硬連結等同一檔之他種寫法亦然)；fpJson寫出失敗時reject，訊息為`invalid fpJson: must allow writing files`
 * fpJson為相對路徑者於呼叫時即依當時之工作目錄解析
 * 所讀K線之time重複或倒序(訊息為`invalid arrOhlc: must be in strictly increasing order of time`)、帶與不帶時差混用(訊息為`invalid arrOhlc: times must be all with or all without a time offset`)時reject，先於寫檔
 *
 * Unit Test: {@link https://github.com/yuda-lyu/w-trade-backtest/blob/master/test/unit-WTradeBacktest.test.mjs Github}
 * @function
 * @param {String} fdOhlc 輸入儲存K線(ohlc)序列資料夾字串，各序列以`${key}.json`儲存
 * @param {String} fdParam 輸入儲存指標參數序列資料夾字串
 * @param {String} fpJson 輸入輸出快取json檔案路徑字串，資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} opt.keyOhlc 輸入K線序列key字串
 * @param {String} opt.ts 輸入起始秒時間字串
 * @param {String} opt.te 輸入結束秒時間字串，不可早於opt.ts
 * @param {Array} [opt.tps=[4,5,6,7,8,9,10]] 輸入止盈止損百分比正數陣列，如5代表止盈與止損皆5%，空陣列用預設，預設[4,5,6,7,8,9,10]
 * @param {Array} [opt.modes=['long','short']] 輸入交易方向字串陣列，空陣列用預設，預設['long','short']
 * @returns {Promise} 回傳Promise，resolve為{meta,bars}物件，meta內含keyOhlc、ts、te、tps、modes與nBars(K線根數)，bars以進場時間為key，各值內含close與各`${mode}_${tpsl}`之{win,timeEnd}，並同步寫出至fpJson
 * @example
 *
 * import fs from 'fs'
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
 * //建立數據資料夾, fdOhlc放K線序列, fdParam放指標參數序列
 * fs.mkdirSync('./data-ohlc', { recursive: true })
 * fs.mkdirSync('./data-param', { recursive: true })
 * fs.writeFileSync('./data-ohlc/btc.json', JSON.stringify(arrOhlc), 'utf8')
 *
 * let r = await buildKLinesTpSl('./data-ohlc', './data-param', './cache/kltpsl.json', {
 *     keyOhlc: 'btc',
 *     ts: '2020-01-01T00:00:00',
 *     te: '2020-01-01T20:00:00',
 *     tps: [5],
 *     modes: ['long'],
 * })
 * console.log(r.meta)
 * // => {
 * //   keyOhlc: 'btc',
 * //   ts: '2020-01-01T00:00:00',
 * //   te: '2020-01-01T20:00:00',
 * //   tps: [ 5 ],
 * //   modes: [ 'long' ],
 * //   nBars: 6
 * // }
 * console.log(r.bars['2020-01-01T00:00:00'])
 * // => { close: 100, long_5: { win: 1, timeEnd: '2020-01-01T04:00:00' } }
 * console.log(r.bars['2020-01-01T12:00:00'])
 * // => { close: 95, long_5: { win: -1, timeEnd: null } }
 *
 */
let buildKLinesTpSl = async (fdOhlc, fdParam, fpJson, opt = {}) => {
    //一次性全建(訓練區間固定, 不需增量); 若日後要增量延長: 已結entry不動、未結entry用新OHLC重掃、新棒加key即可

    //check, 只供讀取故指向資料夾之連結亦可
    chkFdRead(fdOhlc, 'fdOhlc')
    chkFdRead(fdParam, 'fdParam')

    //fpJson, 寫入目標, 無效即拒絕(先於讀取數據)
    let msgPath = chkPath(fpJson, 'fpJson', { nonBlank: true, file: true })
    if (msgPath) {
        throw new Error(msgPath)
    }
    fpJson = path.resolve(fpJson) //於此解析為絕對路徑, 其後之檢查與寫入皆用之(執行中工作目錄改變不影響)

    //rd
    let rd = getOptReader('w-trade-backtest buildKLinesTpSl', opt)

    //keyOhlc, ts, te
    let keyOhlc = rd.read('keyOhlc')
    let ts = rd.read('ts')
    let te = rd.read('te')
    if (!isestr(keyOhlc)) {
        throw new Error(`invalid opt.keyOhlc: must be a non-empty string`)
    }
    if (!istime(ts)) {
        throw new Error(`invalid opt.ts: must be a time string 'YYYY-MM-DDTHH:mm:ss'`)
    }
    if (!istime(te)) {
        throw new Error(`invalid opt.te: must be a time string 'YYYY-MM-DDTHH:mm:ss'`)
    }
    if (getTimeDiff(ts, te, 'milliseconds') < 0) { //起點晚於終點者取不到任何K線, 若照做會以空快取覆寫既有檔案
        throw new Error(`invalid opt.te: must be >= opt.ts`)
    }

    //tps, modes, 空陣列視為未給(否則寫出沒有任何組合之快取), 逐元素檢測(方向誤打時若當作'short'建表, 會以錯誤之key存入反向之結果), 數字字串轉為Number
    let orDef = (vs, def) => vs.length > 0 ? vs : def
    let tps = Array.from(
        orDef(rd.strict('tps', TPS, isarr, 'an array of positive numbers'), TPS),
        (v, i) => parseNumReq(v, 'p', `opt.tps[${i}]`)
    )
    let modes = Array.from(
        orDef(rd.strict('modes', MODES, isarr, `an array of 'long', 'short'`), MODES),
        (v, i) => parseMode(v, `opt.modes[${i}]`)
    )

    //check, fpJson即為keyOhlc之數據檔時會以快取覆寫K線, 故於讀取數據與寫檔之前拒絕; 兩資料夾之同名檔皆檢, 讀取時以fdParam者優先, 只在fdOhlc有該檔時寫至fdParam者, 其後即改讀該快取
    for (let fd of [fdOhlc, fdParam]) {
        if (isSameFile(fpJson, path.resolve(fd, `${keyOhlc}.json`))) {
            throw new Error(`invalid fpJson: must be a file other than the data file of opt.keyOhlc`)
        }
    }

    let provideData = WDataTdprovide(fdOhlc, fdParam) //數據資料夾由呼叫端顯式指定

    //OHLC(訓練區間)
    let arrOhlc = await provideData.getTimeSeriesByTimeRange(keyOhlc, ts, te)

    //check, 於建立任何內容之前檢查
    chkOhlcTime(arrOhlc, 'arrOhlc')

    let n = arrOhlc.length
    let time = arrOhlc.map((r) => r.time)

    //每根 close(各 mode_tpsl 共用)
    let bars = {}
    for (let i = 0; i < n; i++) {
        bars[time[i]] = { close: arrOhlc[i].Close }
    }

    //各 (mode, tpsl) 跑 first-touch → 填 { win, timeEnd }
    let scan = buildFirstTouch(arrOhlc)
    for (let mode of modes) {
        for (let tpsl of tps) {
            let { win, hold } = scan(tpsl / 100, tpsl / 100, mode)
            let k = `${mode}_${tpsl}`
            for (let i = 0; i < n; i++) {
                let wn = win[i]
                let timeEnd = wn >= 0 ? time[i + hold[i]] : null
                bars[time[i]][k] = { win: wn, timeEnd }
            }
        }
    }

    //out
    let out = { meta: { keyOhlc, ts, te, tps, modes, nBars: n }, bars }

    //writeText, 上層資料夾不存在時自動建立, 失敗即throw
    writeText(fpJson, JSON.stringify(out), 'fpJson')

    return out
}


export default buildKLinesTpSl
