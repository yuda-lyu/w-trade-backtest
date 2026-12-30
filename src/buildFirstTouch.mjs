import toNum from './toNum.mjs'


//BLOCK, 每段之K線根數(2之次方): 掃描時整段皆不可能觸及者一次跳過
let BLOCK_BITS = 6
let BLOCK = 1 << BLOCK_BITS


/**
 * 建立K線先觸結果之計算函數(內部用, 不入聚合入口與文件)
 *
 * 供genKLinesTpSl、buildKLinesTpSl與buildStrategyFastSession共用，使三者之判定為同一份；K線之價格於建立時取出一次(缺值為NaN，見toNum)，其後各組止盈止損共用
 * 不檢查K線之時間次序，呼叫端須先以chkOhlcTime檢查
 * 判定：進場價為各根Close(非正數或缺值者不計，維持未結)，自次根起逐根比較；long以Low<=進場價*(1-sl)為止損、High>=進場價*(1+tp)為止盈，short以High>=進場價*(1+sl)為止損、Low<=進場價*(1-tp)為止盈，同一根兩者皆成立者為止損；High或Low為缺值者用到該值之一側不觸及
 * 各段(64根)之最低Low與最高High於建立時算出，兩線皆不可能於該段觸及者整段跳過，結果與逐根掃描逐位相同：長期未觸及者(如盤整)之耗時由根數之平方降為約其六十四分之一
 *
 * @function
 * @param {Array} arrOhlc 輸入K線陣列，各元素需含High、Low、Close欄位
 * @returns {Function} 回傳函數(tp, sl, mode) => {win, hold}，tp與sl為正數或null(null為不設，該側永不觸及)，mode為'long'或'short'；win為Int8Array(1止盈、0止損、-1未結)，hold為Int32Array(出場棒與進場棒之根數差，未結者為0)
 * @example
 *
 * let scan = buildFirstTouch([{ High: 101, Low: 99, Close: 100 }, { High: 106, Low: 100, Close: 105 }])
 * console.log(scan(0.05, 0.03, 'long').win)
 * // => Int8Array(2) [ 1, -1 ]
 *
 */
let buildFirstTouch = (arrOhlc) => {

    //C, H, L, 缺值為NaN(直接存入時null與空字串會成為0), 其大小比較皆不成立
    let n = arrOhlc.length
    let C = new Float64Array(n)
    let H = new Float64Array(n)
    let L = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        let r = arrOhlc[i]
        C[i] = toNum(r.Close)
        H[i] = toNum(r.High)
        L[i] = toNum(r.Low)
    }

    //maxH, minL, 各段之最高High與最低Low; 缺值不參與, 整段皆缺值者為不可能觸及之值
    let nb = Math.ceil(n / BLOCK)
    let maxH = new Float64Array(nb).fill(-Infinity)
    let minL = new Float64Array(nb).fill(Infinity)
    for (let i = 0; i < n; i++) {
        let b = i >> BLOCK_BITS
        if (H[i] > maxH[b]) {
            maxH[b] = H[i]
        }
        if (L[i] < minL[b]) {
            minL[b] = L[i]
        }
    }

    let scan = (tp, sl, mode) => {
        let isLong = mode === 'long'
        let win = new Int8Array(n).fill(-1)
        let hold = new Int32Array(n)
        for (let i = 0; i < n - 1; i++) {

            //check
            let e = C[i]
            if (!(e > 0)) {
                continue
            }

            //up, dn, 上方之線以High判定, 下方之線以Low判定; 做多之上方為止盈而下方為止損, 做空相反; 不設者為無限大, High與Low皆為有限數故永不觸及
            let ru = isLong ? tp : sl
            let rd = isLong ? sl : tp
            let up = ru === null ? Infinity : e * (1 + ru)
            let dn = rd === null ? -Infinity : e * (1 - rd)

            let j = i + 1
            while (j < n) {

                //該段皆不可能觸及者整段跳過
                if ((j & (BLOCK - 1)) === 0) {
                    let b = j >> BLOCK_BITS
                    if (!(maxH[b] >= up) && !(minL[b] <= dn)) {
                        j += BLOCK
                        continue
                    }
                }

                //同一根兩線皆觸及者先判止損
                let isUp = H[j] >= up
                let isDn = L[j] <= dn
                if (isUp || isDn) {
                    let isSl = isLong ? isDn : isUp
                    win[i] = isSl ? 0 : 1
                    hold[i] = j - i
                    break
                }

                j++
            }

        }
        return { win, hold }
    }

    return scan
}


export default buildFirstTouch
