

let genCard = (opt = {}) => {

    let {
        icon = 'fa-question-circle',
        iconColor = 'text-gray-600',
        iconBg = 'bg-gray-100',
        title = '',
        main = '',
        mainColor = 'text-gray-900',
        sub = '',
    } = opt

    //esc, title、main與sub以純文字顯示: 轉義HTML特殊字元, 數值與一般文字之顯示不變
    let esc = (v) => window._.escape(`${v}`)

    let h = `
        <div class="stat-card flex items-start gap-4">
            <div class="p-3 rounded-lg ${iconBg} ${iconColor}">
                <i class="fas ${icon} fa-lg"></i>
            </div>
            <div>
                <p class="text-sm font-medium text-gray-500">${esc(title)}</p>
                <p class="text-2xl font-bold ${mainColor}">${esc(main)}</p>
                <p class="text-md font-semibold text-gray-500">${esc(sub)}</p>
            </div>
        </div>
    `

    return h
}


let renderSummary = (ele, summary) => {

    let _ = window._
    let w = window.wsemi
    let ot = window.dayjs

    if (!w.isEle(ele)) {
        throw new Error(`invalid ele: must be an element`)
    }

    let cards = []

    //uEquityFinal, 最終資金, 沒有任何已結算訂單時摘要之值為空字串, 資金即為初始資金
    let uEquityFinal = summary.numTradeFin === 0 ? summary.uIni : summary.uEquityFinal

    //NA, 無從計算者所顯示之文字
    let NA = '無'

    //rFin, 依已結算訂單計算之比率, 沒有任何已結算訂單時無從計算(摘要之值為空字串、'%'或以最終權益為0計得之負值)
    let rFin = (v) => summary.numTradeFin === 0 ? NA : v

    //rYear, 年化之比率, 回測天數為0時亦無從計算(摘要之值為0.00%)
    let rYear = (v) => summary.btDays === 0 ? NA : rFin(v)

    //rMax, 最大值之比率, 沒有回撤或沒有持倉者摘要之值為空字串, 其金額為0而比率即為0.00%
    let rMax = (v) => v === '' ? '0.00%' : v

    //noStd, 日報酬是否沒有標準差: 只有1筆已結算訂單, 或標準差為0; 後者摘要之夏普值為0, 平均恰為0者亦為0, 而全勝或全敗者平均為0時各筆皆為0, 故全勝或全敗而夏普值為0者標準差必為0
    let noStd = summary.numTradeFin === 1 || (summary.rSharpe === 0 && (summary.rWin === '100.00%' || summary.rWin === '0.00%'))

    //rSharpe, 夏普值, 沒有標準差時無從計算(摘要之值為0)
    let rSharpe = noStd ? NA : rFin(w.dig(summary.rSharpe, 2))

    let isProfit = uEquityFinal >= summary.uIni

    let profitColor = isProfit ? 'text-green-600' : 'text-red-600'
    let profitBg = isProfit ? 'bg-green-100' : 'bg-red-100'

    let tStart = ot(summary.timeOhlcStart)
    let tEnd = ot(summary.timeOhlcEnd)
    // console.log('summary.timeOhlcStart', summary.timeOhlcStart, tStart)
    // console.log('summary.timeOhlcEnd', summary.timeOhlcEnd, tEnd)

    let sStart = tStart.format('YYYY-MM-DD')
    let sEnd = tEnd.format('YYYY-MM-DD')

    //總報酬率
    cards.push(genCard({
        icon: 'fa-arrow-trend-up',
        iconColor: profitColor,
        iconBg: profitBg,
        title: '總報酬率',
        main: `${rFin(summary.rCumuProfitOrLossFinal)}`,
        mainColor: profitColor,
        sub: `年化報酬率: ${rYear(summary.rCumuProfitOrLossFinalNormYear)}`,
    }))

    //總等效報酬率
    cards.push(genCard({
        icon: 'fa-solid fa-shuffle',
        iconColor: profitColor,
        iconBg: profitBg,
        title: '總等效報酬率',
        main: `${rFin(summary.rEquivalentCumuProfitOrLossFinal)}`,
        mainColor: profitColor,
        sub: `等效年化報酬率: ${rYear(summary.rEquivalentCumuProfitOrLossFinalNormYear)}`,
    }))

    //最終資金
    cards.push(genCard({
        icon: 'fa-arrow-up-right-dots',
        iconColor: profitColor,
        iconBg: profitBg,
        title: '最終資金',
        main: `${w.dig(uEquityFinal, 2)} USDT`,
        mainColor: profitColor,
        sub: `淨盈虧: ${w.dig(uEquityFinal - summary.uIni, 2)} USDT`,
    }))

    //初始資金
    cards.push(genCard({
        icon: 'fa-coins',
        iconColor: 'text-yellow-600',
        iconBg: 'bg-yellow-100',
        title: '初始資金',
        main: `${w.dig(summary.uIni, 2)} USDT`,
        mainColor: 'text-gray-900',
        sub: '',
    }))

    //最大回撤
    cards.push(genCard({
        icon: 'fa-arrow-trend-down',
        iconColor: 'text-red-600',
        iconBg: 'bg-red-100',
        title: '最大回撤',
        main: `${w.dig(summary.uDrawdownMax, 2)} USDT`,
        mainColor: 'text-red-500',
        sub: '',
    }))

    //最大回撤率
    cards.push(genCard({
        icon: 'fa-arrow-trend-down',
        iconColor: 'text-red-600',
        iconBg: 'bg-red-100',
        title: '最大回撤率',
        main: `${rFin(rMax(summary.rDrawdownMax))}`,
        mainColor: 'text-red-500',
        sub: `等效最大回撤率: ${rFin(summary.rEquivalentDrawdownMax)}`,
    }))

    //最大持倉筆數
    cards.push(genCard({
        icon: 'fa-layer-group',
        iconColor: 'text-orange-600',
        iconBg: 'bg-orange-100',
        title: '最大持倉筆數',
        main: `${summary.numTradeAllMax} 筆`,
        mainColor: 'text-gray-900',
        sub: `同時出場單數為 ${summary.numTradeAllMax * 2} 筆`,
    }))

    //最大持倉
    cards.push(genCard({
        icon: 'fa-wallet',
        iconColor: 'text-orange-600',
        iconBg: 'bg-orange-100',
        title: '最大持倉',
        main: `${w.dig(summary.uTradeAllMax, 2)} USDT`,
        mainColor: 'text-gray-900',
        sub: `佔本金: ${rMax(summary.rTradeAllMax)}`,
    }))

    //總交易次數
    cards.push(genCard({
        icon: 'fa-solid fa-arrows-rotate',
        iconColor: 'text-blue-600',
        iconBg: 'bg-blue-100',
        title: '總交易次數',
        main: `${summary.numTrade} 次`,
        mainColor: 'text-gray-900',
        sub: '',
    }))

    //勝率
    cards.push(genCard({
        icon: 'fa-percent',
        iconColor: 'text-indigo-600',
        iconBg: 'bg-indigo-100',
        title: '勝率',
        main: `${rFin(summary.rWin)}`,
        mainColor: 'text-gray-900',
        sub: '',
    }))

    //夏普值
    cards.push(genCard({
        icon: 'fa-chart-line',
        iconColor: 'text-emerald-600',
        iconBg: 'bg-emerald-100',
        title: '夏普值',
        main: rSharpe,
        mainColor: 'text-emerald-700',
        sub: '風險調整後報酬',
    }))

    //回測區間
    cards.push(genCard({
        icon: 'fa-calendar-alt',
        iconColor: 'text-sky-600',
        iconBg: 'bg-sky-100',
        title: '回測區間',
        main: `${summary.btDays}日(${summary.btYears}年)`,
        mainColor: 'text-gray-900',
        sub: `${sStart} 至 ${sEnd}`,
    }))

    let h = cards.join('')

    ele.innerHTML = h

    return null
}
