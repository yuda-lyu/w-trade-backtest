

let renderOrdersTimeline = (ele, orders, opt = {}) => {

    let _ = window._
    let w = window.wsemi
    let ot = window.dayjs
    let vis = window.vis

    if (!w.isEle(ele)) {
        throw new Error(`invalid ele: must be an element`)
    }
    if (!w.isarr(orders)) {
        throw new Error(`invalid orders: must be an array`)
    }

    orders = _.map(orders, (o, k) => {
        o.id = `o${k + 1}`
        return o
    })

    //cv, 轉為Date供時間軸定位: 以dayjs解析, 不帶時差者(含日字串)皆為本地時間, 與提示文字一致(new Date對日字串以UTC解析); 沒有時間者(未平倉單之timeEnd)為開啟報告之時刻
    let cv = (t) => {
        if (!w.isestr(t)) {
            return new Date()
        }
        return ot(t).toDate()
    }

    let gv = (t, key, def = '') => {
        let value = _.get(t, key, '')
        if (!w.isestr(value) && !w.isnum(value)) {
            return def
        }
        return value
    }

    //esc, 時間軸套件以HTML顯示提示文字(title), 使用端提供之文字須轉義; 定義於函數內之理由同renderOrdersTable.js
    let esc = (v) => _.escape(v)

    let kv = (v) => {
        if (v === 'profit') {
            return '止盈'
        }
        else if (v === 'loss') {
            return '止損'
        }
        return '尚未平倉'
    }

    function gft(d) {
        return {
            year: d.year(),
            month: w.cstr(d.month() + 1).padStart(2, '0'),
            day: w.cstr(d.date()).padStart(2, '0'),
            hour: w.cstr(d.hour()).padStart(2, '0'),
            minute: w.cstr(d.minute()).padStart(2, '0'),
            second: w.cstr(d.second()).padStart(2, '0'),
            millisecond: w.cstr(d.millisecond()).padStart(3, '0'),
        }
    }

    function buildVisModel(rows) {
        let groups = new vis.DataSet(
            rows.map((r, idx) => ({
                id: r['id'],
                content: r['id'], // 左邊列標籤
                order: idx, // 固定排序
            }))
        )

        let items = new vis.DataSet(
            rows.map((r, idx) => ({
                id: idx + 1,
                group: r['id'],
                content: `${r['id']}: ${kv(r.modeResult)}`, //bar上的文字
                start: cv(r.timeStart),
                end: cv(r.timeEnd),
                type: 'range',
                title: `${r['id']}: ${esc(gv(r, 'timeStart', '非預期錯誤'))} 至 ${esc(gv(r, 'timeEnd', '尚未平倉'))}`,
                className: r.mode === 'long' ? 'bar-long' : 'bar-short',
            }))
        )

        return { groups, items }
    }

    let options = {

        height: '600px',

        stack: false, // 同一列不要堆疊（每列只有一個 item 時很適合）
        horizontalScroll: true,
        //zoomKey: "ctrlKey", // Ctrl + 滾輪縮放（避免誤縮放）
        selectable: false,
        multiselect: false,
        margin: { item: 20, axis: 10 },
        orientation: 'both', // 顯示上方時間軸 + 左側 groups
        //showCurrentTime: true,

        format: {
            majorLabels: (d, scale, step) => {
                // console.log('majorLabels', d, 'scale', scale, 'step', step)
                let { year, month, day, hour, minute, second, millisecond } = gft(d)
                if (scale === 'year') {
                    return `${year}`
                }
                else if (scale === 'month') {
                    return `${year}`
                }
                else if (scale === 'day' || scale === 'weekday') {
                    return `${year}/${month}`
                }
                else if (scale === 'hour') {
                    return `${year}/${month}/${day}`
                }
                else if (scale === 'minute') {
                    return `${year}/${month}/${day} ${hour}`
                }
                else if (scale === 'second') {
                    return `${year}/${month}/${day} ${hour}:${minute}`
                }
                else if (scale === 'millisecond') {
                    return `${year}/${month}/${day} ${hour}:${minute}:${second}`
                }
                throw new Error(`invalid scale: must be one of 'year', 'month', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond'`)
            },
            minorLabels: (d, scale, step) => {
                // console.log('minorLabels', d, 'scale', scale, 'step', step)
                let { year, month, day, hour, minute, second, millisecond } = gft(d)
                if (scale === 'year') {
                    return `${year}`
                }
                else if (scale === 'month') {
                    return `${month}`
                }
                else if (scale === 'day' || scale === 'weekday') {
                    return `${day}`
                }
                else if (scale === 'hour') {
                    return `${hour}h`
                }
                else if (scale === 'minute') {
                    return `${minute}m`
                }
                else if (scale === 'second') {
                    return `${second}s`
                }
                else if (scale === 'millisecond') {
                    return `${millisecond}ms`
                }
                throw new Error(`invalid scale: must be one of 'year', 'month', 'day', 'weekday', 'hour', 'minute', 'second', 'millisecond'`)
            },
        },

    }

    let { groups, items } = buildVisModel(orders)
    new vis.Timeline(ele, items, groups, options)
    //let timeline = new vis.Timeline(ele, items, groups, options)
    //timeline.fit();

}
