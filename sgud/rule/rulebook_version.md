# 規則帳本:各函數之輸出版本

本檔為 `rulebook.md` 之分冊(索引見該檔),晚於 1.1.94 新增.

## 1m. 各函數之輸出版本(R-VER-01)

**定位**:使用端儲存計算結果時一併記下所用函數之輸出版本,讀取時不同者重新計算.故「結果有沒有改變」須由本套件逐函數標明,不能只看套件版號.

| 編號 | 規則 | 實作與盤點 | 測試 | 狀態 |
|---|---|---|---|---|
| R-VER-01 | **每個公開函數於 `src/outputVersions.mjs` 有一個正整數之輸出版本,結果改變時加 1,值只增不減**(何時加、改 `src` 後之步驟、升級 Node 後之處置見下).鍵為聚合入口之函數,加上須個別匯入之 `parseCond`、`ott`、`barTime`(三者之值涵蓋該檔全部匯出)與 `buildBaseUnitNotional`;`genReport`、`genReportCore` 不列(產出供人閱讀之報告頁且內含產製時刻,同一輸入每次皆不同).物件凍結,並列入聚合入口之 `outputVersions`.各函數以固定資料與選項所得結果之雜湊,連同當時之輸出版本與 Node 版本記於 `test/data/outputSnap.json`,只由 `test/tools/genOutputSnap.mjs` 寫入,不手改;守門測試逐函數逐格重算比對.固定資料與選項為 `test/tools/outputCells.mjs` 之格,與對拍工具 `cmpOutputs.mjs` 共用;其 K 線、因子、訂單、快取與 `ott` 參數皆於該檔產生而不取自受測之 `src`,故一個函數改變時只有該函數與內部用到它者須加;既有各格之資料、選項與格名不改,要另測者另加一格 | `src/outputVersions.mjs`;`Grep "^    \w+: \d+,$" src/outputVersions.mjs`(18 行,即 18 個函數);`Grep "^  .version.: " test/data/outputSnap.json`(18 行) | `test/unit-outputVersions.test.mjs` 〈S1〉～〈S6〉 | 已做 |

### 何時加 1

以同一輸入、同一選項比較新舊兩版之結果:

| 改變 | 處置 |
|---|---|
| 原本得出結果,而新版之結果不同(含多欄或少欄、鍵序、`-0` 與 `0`) | 加 1 |
| 原本得出結果,而新版改為拒絕 | 加 1 |
| 原本拒絕,而新版改為得出結果 | 不加 |
| 只改訊息文字、效能或文件 | 不加 |
| 新增選項,而未給該選項者結果不變 | 不加 |
| 只有另一個函數改變,而本函數以固定輸入所得之結果不變 | 不加 |

### 改 `src` 後之步驟

1. 執行 `node test/tools/genOutputSnap.mjs`.沒有改變者不寫檔;只有新增之格,或由拒絕改為得出結果者,直接寫入.
2. 列出 `REJECT`(離開碼 1,不寫檔)者:刻意改變之函數於 `src/outputVersions.mjs` 加 1 後再執行;非刻意者還原 `src` 之改動.
3. 固定之格涵蓋不到所作之改變(改了結果而工具未列出)者:照樣加 1,並於 `outputCells.mjs` 增加能顯出該改變之一格.對拍工具之隨機案判出不同而固定格未判出者即屬此類.
4. 新增公開函數者:於 `outputVersions.mjs` 加一鍵(值為 1),於 `outputCells.mjs` 之 `NAMES` 與 `genCells` 加名稱與格(未給選項、每一種輸出鍵、含缺值之資料).
5. 紀錄檔以 200 KB、守門測試以 30 秒為度;超過者減資料筆數,不減函數.

### 升級 Node 後守門測試轉紅

`Math` 函數之末位可能隨 Node 版本而異.依序確認後才以 `--same-output` 改寫紀錄(輸出版本不變):

1. 取改前之 `src` 至套件根下之暫存夾,以新 Node 執行 `node test/tools/genOutputSnap.mjs --src=<改前 src>`:列出之函數與格與現行 `src` 者相同,代表差異來自 Node.
2. `node test/tools/cmpOutputs.mjs <改前 src>` 為 0 處不同.
3. `node test/tools/genOutputSnap.mjs --same-output`.紀錄之 Node 版本與現行相同者一律拒絕.
