import assert from 'assert/strict'
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'


//規格來源: test/tools/cmpOutputs.mjs之檔頭(離開碼、工作夾、比對範圍), 規則帳本R-OPT-01
//  C1 同時執行兩份, 皆為0處不同; 只刪除自己之工作夾, 不動他人之夾
//  C2 只以固定格比對之函數(genKLinesTpSl, 隨機案不呼叫), 其改變(鍵序)亦判出(離開碼1並列出該格)
//  C3 無效之引數拒絕(離開碼2)


let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let fpTool = path.join(root, 'test', 'tools', 'cmpOutputs.mjs')
let fdTmp = path.join(root, 'test', '_tmp')


//runTool, 以子行程執行工具, 傳回{ code, out }
let runTool = (args) => new Promise((resolve, reject) => {
    let p = spawn(process.execPath, [fpTool, ...args], { cwd: root, windowsHide: true })
    let out = ''
    p.stdout.on('data', (v) => {
        out += v
    })
    p.stderr.on('data', (v) => {
        out += v
    })
    p.on('error', reject)
    p.on('close', (code) => resolve({ code, out }))
})


//listFds, 工具所建之工作夾
let listFds = () => fs.readdirSync(fdTmp).filter((v) => v.startsWith('cmpOutputs-')).sort()


describe('cmpOutputs(對拍工具)', function() {

    it('C1 同時執行兩份皆為0處不同, 各自刪除自己之工作夾而不動他人之夾', async function() {
        //他人之夾: 與工具之工作夾同名稱起首者各一, 內有檔案
        let fds = [path.join(fdTmp, 'cmpOutputs'), path.join(fdTmp, 'cmpOutputs-other')]
        for (let fd of fds) {
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(path.join(fd, 'keep.txt'), 'x')
        }
        let before = listFds()
        try {
            let rs = await Promise.all([1, 2].map(() => runTool(['src', 'src', '--cases=1'])))
            for (let r of rs) {
                assert.equal(r.code, 0, r.out)
                assert.match(r.out, /^對拍: 1案\(訂單總數[1-9]\d*\), 固定格[1-9]\d*格, 比對[1-9]\d*項, 序列化\d+位元組, 不同0項$/m)
            }
            for (let fd of fds) {
                assert.ok(fs.existsSync(path.join(fd, 'keep.txt')), `${path.basename(fd)}: 他人之夾不刪`)
            }
            assert.deepEqual(listFds(), before, '自己之工作夾已刪除')
        }
        finally {
            fds.forEach((fd) => fs.rmSync(fd, { recursive: true, force: true }))
        }
    })

    it('C2 只以固定格比對之函數, 其改變亦判出', async function() {
        fs.mkdirSync(fdTmp, { recursive: true })
        let fd = fs.mkdtempSync(path.join(fdTmp, 'cmpTool-'))
        try {
            let fdSrc = path.join(fd, 'src')
            fs.cpSync(path.join(root, 'src'), fdSrc, { recursive: true })
            let fp = path.join(fdSrc, 'genKLinesTpSl.mjs')
            let code = fs.readFileSync(fp, 'utf8')
            assert.equal(code.split('{ time, pnl, win, hold }').length, 2, '原文須恰出現一次')
            fs.writeFileSync(fp, code.replace('{ time, pnl, win, hold }', '{ pnl, time, win, hold }'))
            let r = await runTool(['src', path.relative(root, fdSrc), '--cases=1'])
            assert.equal(r.code, 1, r.out)
            assert.ok(r.out.includes('genKLinesTpSl|base|long'), r.out)
        }
        finally {
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        }
    })

    it('C3 無效之引數拒絕(離開碼2)', async function() {
        for (let args of [[], ['none'], ['src', 'src', 'src'], ['src', '--cases=0'], ['src', '--case=1']]) {
            let r = await runTool(args)
            assert.equal(r.code, 2, `${args.join(' ')}: ${r.out}`)
            assert.match(r.out, /^用法: /m)
        }
    })

})
