# 部署與試玩

給小規模試玩(幾十人)用的部署方式。伺服器是**單一程序 + 單一 SQLite 檔案**,所以:

- 只能跑**一個**實例(不能水平擴充、不能多個實例共用同一個資料庫檔)。
- 資料庫檔必須放在**會保留的磁碟**(volume)上,否則重新部署會清空所有進度。

## 環境變數

| 名稱 | 預設 | 說明 |
|---|---|---|
| `PORT` | 3000 | 監聽埠 |
| `HOST` | 127.0.0.1(Docker 映像裡是 0.0.0.0) | 監聽位址 |
| `DB_PATH` | `data/game.sqlite`(映像裡是 `/data/game.sqlite`) | 資料庫檔案 |
| `GAME_SPEED` | 1 | 遊戲速度(1 / 2 / 5)。試玩建議 5,不用等太久。**也會加快遊戲日曆**(歷史大事與劇情任務的期限):改速度後,既有資料庫的遊戲年份會跟著跳動 |
| `TRUST_PROXY` | 關 | 放在反向代理(Fly、Render、Nginx…)後面時設 `1`,限流才會用真實來源 IP;**直接對外時不要開** |
| `NPC` | 開 | 設 `0` 關閉 NPC(江湖客)。已經建立的 NPC 仍留在資料庫,只是不再行動 |
| (天下) | — | 勢力由 NPC 君主統率,要讓勢力自己動需要 `NPC` 開著(預設開)。遊戲速度 ×5 約每天 16 場戰爭 |
| `AUTH_RATE_LIMIT` | 開 | 設 `0` 關閉登入與註冊限流 |
| `LOGIN_PER_MINUTE` | 20 | 每個 IP 每分鐘登入次數上限 |
| `REGISTER_PER_HOUR` | 10 | 每個 IP 每小時註冊次數上限 |

## 用 Docker

```powershell
docker build -t sgz-web .
docker run -d --name sgz -p 3000:3000 -v sgz-data:/data -e GAME_SPEED=5 sgz-web
```

資料在名為 `sgz-data` 的 volume 裡,重建容器不會遺失。映像有健康檢查(`/api/health`)。

> 這份 Dockerfile 在撰寫時**沒有實際建置過**(當時本機的 Docker 沒有啟動)。第一次部署請先本機 `docker build` 確認。

## 不用 Docker

需要 Node 24 以上。

```powershell
npm ci
npm run build
$env:HOST = '0.0.0.0'; $env:GAME_SPEED = '5'; npm start
```

## 備份

SQLite 是單一檔案(WAL 模式會多 `-wal`、`-shm` 兩個檔)。備份請在伺服器**停止**時複製整組,或用 `sqlite3 game.sqlite ".backup backup.sqlite"`。

## 上線前的檢查

1. `npm test`、`npm run typecheck`、`npm run build && npm run smoke` 都通過。
2. 對外一定要放在 **HTTPS** 後面。登入用的 token 放在瀏覽器 localStorage,走 HTTP 會被偷。
3. 確認 volume 有掛載:重啟容器後,用同一個帳號還能登入。
4. 試玩期間注意:
   - 沒有信箱驗證與密碼重設,忘記密碼只能由管理員直接改資料庫。
   - 沒有管理後台、沒有封鎖帳號功能。
   - 限流只有登入與註冊,其他 API 沒有。
   - 遊戲數值沒有被真人驗證過,試玩就是為了這件事。建議記下玩家卡關或覺得太簡單的地方,再對照 [BALANCING.md](BALANCING.md) 調整。
5. 伺服器日誌只在標準輸出,沒有遙測。要看試玩資料請直接查資料庫(`characters`、`battles`、`auctions`)。
