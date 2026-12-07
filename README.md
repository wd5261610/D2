# DOTFALL · 点落深渊

一款暗黑 2 风格的极简点阵放置 ARPG。服务端权威模拟战斗，客户端用 Canvas 以「点」渲染整个地牢，支持自动战斗、离线挂机、装备掉落与养成闭环。

- 前端：原生 HTML / CSS / JavaScript（Canvas 点阵渲染，无框架）
- 后端：Node.js（`http` + `ws`）+ MySQL
- 授权：Unlicense（公共领域）

## 特性

- **7 个职业**：亚马逊、法师、死灵法师、圣骑士、野蛮人、德鲁伊、刺客，各自拥有独立技能树与机制（引导、召唤、光环、变形、连击等）
- **自动战斗 + 挂机**：进入地图后角色自动战斗，可切到后台挂机，关闭页面后按离线时间结算收益
- **地图与难度**：5 幕 15 张区域地图 × 普通 / 噩梦 / 地狱三档难度，含等级与巅峰门槛
- **装备体系**：普通 → 魔法 → 稀有 → 套装 → 暗金 → 传奇 → 太古，随机词缀、孔位、宝石与符文镶嵌
- **养成系统**：技能加点、巅峰等级、口袋（自动拾取）、雇佣兵、药水自动使用
- **经济循环**：商店赌博、交易行、批量出售、仓库
- **多存档位**：单账号最多 3 个角色，可切换
- **统计面板**：累计金币、局数、击杀、通关、在线与挂机时长、掉落统计等

## 目录结构

```
.
├── client/            # 前端静态资源
│   ├── index.html
│   ├── style.css
│   └── js/
│       ├── app.js     # 状态管理、网络协议、界面交互
│       └── render.js  # Canvas 点阵渲染
├── server/
│   ├── index.js       # HTTP(/health, /auth) + WebSocket(/ws) 入口
│   ├── auth.js        # HMAC 签名令牌
│   ├── db.js          # MySQL 连接池、建表与数据访问
│   ├── service.js     # 业务逻辑（结算、商店、交易行等）
│   ├── engine.js      # 服务端权威战斗模拟
│   ├── items.js       # 装备/宝石生成与属性计算
│   └── data.js        # 职业、技能、地图、怪物、词缀等配置
├── scripts/
│   └── smoke.js       # 端到端自检脚本
├── package.json
└── LICENSE
```

## 快速开始

要求：Node.js 18+、MySQL 5.7+（已在 5.7.44 / 8.0 验证）。

1. 创建数据库（表结构由程序启动时自动创建）：

```sql
CREATE DATABASE dotfall DEFAULT CHARACTER SET utf8mb4;
```

2. 在项目根目录创建 `.env`：

```ini
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=dotfall
DB_PASS=你的密码
DB_NAME=dotfall
PORT=5301
SECRET=换成一个随机长字符串
```

3. 安装依赖并启动服务端：

```bash
npm install
npm start
```

服务端默认监听 `127.0.0.1:5301`，提供：

| 路径 | 说明 |
| --- | --- |
| `GET /health` | 健康检查（在线人数、进行中的局数、运行时长） |
| `POST /auth` | 设备标识换取 30 天令牌 |
| `WS /ws?token=...` | 游戏主协议（状态同步与操作指令） |

4. 客户端为纯静态文件，把 `client/` 交给任意静态服务器即可。客户端固定使用以下路径：

- API：`/api`（页面路径以 `/game` 开头时为 `/game-api`）
- WebSocket：`/game-ws`

生产环境可用 Nginx 将两者反代到 Node（部署在 `/game` 子路径时，把 `/api/` 换成 `/game-api/`），示例：

```nginx
location ^~ /api/ {
    proxy_pass http://127.0.0.1:5301/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /game-ws {
    proxy_pass http://127.0.0.1:5301/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}

location / {
    root /path/to/client;
    try_files $uri $uri/ /index.html;
}
```

## 自检

`scripts/smoke.js` 会使用独立测试账号跑通「战斗 → 装备 → 镶嵌 → 出售 → 交易行」核心闭环，结束后清理数据，需要可连接的 MySQL：

```bash
npm test
```

## 玩法提要

- **冒险**：选择地图与难度开战，角色自动攻击、释放技能；血量归零或主动撤离结束本局，按击杀与层数结算金币、掉落与宝石。
- **挂机**：设置为后台挂机后自动连续开新局；全部页面关闭则记录离线时间，下次登录补算收益。
- **角色 / 技能**：升级获得技能点，主动技能可拖入战斗栏，被动技能按等级提供属性加成；满级后进入巅峰等级。
- **背包 / 仓库**：装备带随机词缀与孔位，支持镶嵌、摘除、批量出售与转移仓库。
- **商店 / 交易**：金币可赌博装备、购买药水与雇佣兵；交易行用于角色间装备流通。
- **统计**：查看累计收益、局数、通关、掉落与在线/挂机时长。

## 许可

[Unlicense](LICENSE)，可自由使用、修改与分发。
