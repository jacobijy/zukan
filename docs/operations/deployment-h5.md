# 前端 H5 部署手册

> 面向：把 zukan 前端（uni-app H5 构建产物）发布到线上服务器，与 zukan-server 后端
> 同机部署、同 nginx 对外提供服务。
>
> **例行发布走部署控制台**（构建机上传制品 → 控制台激活/回滚，见 §4）；手工 rsync 只作
> 为控制台不可用时的兜底（§4.3）。后端（zukan-server Docker Compose 两容器、加密资源、
> 数据库等）的部署见 zukan-server `docs/deployment.md` 与
> `docs/deploy-platform.md`（控制台）。

---

## 1. 部署形态

```
                    ┌─────────────── 主域 zukan.example.com ───────────────┐
 客户端 ──HTTPS──▶ Nginx ─┬─▶ /srv/zukan/www/current（H5 静态，SPA）       │
 （浏览器 H5）             ├─▶ 127.0.0.1:8080  zukan-server（/api、/health）│
                          └─▶ /assets/config/**（入口布局，反代后端）       │
                 ┌──────────────── 资产域（同一 nginx 或独立 vhost）────────┐
       ──HTTPS──▶│ /data/<release>/**（加密产物，immutable）                │
                 │ /data/current.json（release 指针，60s）                  │
                 │ /app/img/**（前端图片，1h）                              │
                 │ /battle/**（对战明文，5min）  /battle-icons/**（图标）    │
                 └──────────────────────────────────────────────────────────┘
```

| 组件 | 来源 | 发布方式 |
|---|---|---|
| H5 静态产物 | **构建机** `pnpm build:h5` | `h5` 通道（控制台激活） |
| 前端图片 | 构建机 `cdn-img/` | `app-img` 通道 |
| 入口布局 | 前端 `src/static/config/entry-layout.json` | `layout` 通道 |
| 加密数据 | 后端仓库 `make data-release` 产物 | `data` 通道 |
| 对战 / 新闻 / 公告 | 服务器控制台 jobs 自动刷新 | `battle` / `news` / `notices` 通道 |
| API | zukan-server 容器（127.0.0.1:8080） | `server` 通道（改代码才发） |

- 主域与资产域**同机**：示例里资产路径 `/srv/assets/**`、前端 `/srv/zukan/www/**`。
  分开成两个 `server` block（域名不同），也可以共用一个域（`VITE_ASSET_BASE_URL` 留空）。
- **服务器不装前端源码、不运行构建**：产物全在构建机生成，与后端「构建机出包」模式一致。
- 通道语义、目录约定、API 见后端仓库 `docs/deploy-platform.md`；资产域 nginx 配置以
  后端手册 §3.6 为准，本手册 §5 给出与前端相关部分的合并示例。

> 与其他端的发布区分：**App / 各小程序不走这套流程**（各自 `pnpm build:mp-*` /
> `build:app`，包内 / 包外资源边界、上传与出包、回滚见
> [release-mp-app.md](release-mp-app.md)；调试期产物同步见
> [mp-weixin-remote-debug.md](../architecture/mp-weixin-remote-debug.md)、
> [app-remote-debug.md](../architecture/app-remote-debug.md)）。这里只讲线上 H5。

---

## 2. 前置条件

| 端 | 要求 |
|---|---|
| 构建机 | 前端仓库 + pnpm（`packageManager: pnpm@12.x`）；**后端仓库**（上传脚本在 `~/Code/zukan-server/scripts/`）；rsync / ssh 可达目标机 |
| 服务器 | 部署控制台 `zukan-deploy` 运行中（`127.0.0.1:8090`）；资产域 nginx 已配好（见 §5）；ingest token 在服务器 `/srv/zukan/deploy.env` |

环境变量占位符（按自己环境替换）：

| 占位符 | 示例 | 说明 |
|---|---|---|
| `EXAMPLE.COM` | `zukan.example.com` | 线上域名（配套 SSL 证书） |
| `ZUKAN_DEPLOY_REMOTE` | `server`（ssh Host） | 上传目标 |
| `INGEST_TOKEN` | 见服务器 `deploy.env` | 控制台登记用 bearer token |

---

## 3. 构建（构建机）

发布前先过门禁（AGENTS.md「改动后的门禁」全量）：

```bash
pnpm type-check                      # 必须 0 error
pnpm test                            # 必须全绿
pnpm lint && pnpm format:check
```

构建：

```bash
VITE_ASSET_BASE_URL=https://assets.EXAMPLE.COM pnpm build:h5
# 产物：dist/build/h5/
#   index.html                        # 引用绝对路径 /assets/*、/static/*
#   assets/*.js|css|…                 # 文件名带 contenthash，每次构建都会变
#   static/*                          # src/static 原样拷贝（favicon、styles、wasm…）
#                                     # 注意：前端图片不在产物里（源目录 cdn-img/，单独走 app-img 通道）
```

**构建时必须设置 `VITE_ASSET_BASE_URL`**（资产域，含协议、末尾无斜杠）；
否则资源 URL 会拼成同源相对路径，主域不提供 `/data`、`/app/img`、`/battle` 就全部 404。
`VITE_API_BASE_URL` 在主域同源时可省略：请求层取 `?? ''`，缺省即同源相对请求，
正好打到同一域名下 nginx 分路由的 `/api/**`。

**公开分享链接需要 `VITE_PUBLIC_APP_URL`**：队伍广场等公开页面的 H5 对外链接用它拼
origin（含协议、末尾无斜杠，例如 `https://app.example.com`）。缺省时开发 H5 回落当前
`window.location.origin`，生产若未设置会把开发地址复制进分享链接。该变量只影响链接
生成，不参与任何请求。

---

## 4. 发布（构建机上传 → 控制台激活）

### 4.1 一次前端发布需要上传的制品

| # | 内容 | 源 | 通道 |
|---|---|---|---|
| 1 | H5 构建产物 | `dist/build/h5/`（整棵树） | `h5` |
| 2 | 前端图片树 | `cdn-img/` | `app-img` |
| 3 | 入口布局两件套 | `src/static/config/entry-layout.json` + 派生 version 文件 | `layout` |
| 4 | 加密数据 release（数据有更新时） | 后端 `make data-release` 产物 | `data` |

脚本都在**后端仓库**执行（`~/Code/zukan-server/scripts/`）：

```bash
cd ~/Code/zukan-server
export ZUKAN_DEPLOY_REMOTE=<ssh Host>            # 目标服务器
export ZUKAN_DEPLOY_ZUKAN_ROOT=/srv/zukan
export ZUKAN_DEPLOY_INGEST_TOKEN=<deploy.env 里的 token>

# 1) H5 产物（版本键 auto = 内容摘要前 16 位，相同内容重复上传天然幂等）
scripts/ship-tree.sh h5 ~/Code/zukan/dist/build/h5

# 2) 前端图片（内容寻址版本，公开 URL /app/img/** 不变）
scripts/ship-tree.sh app-img ~/Code/zukan/cdn-img

# 3) 入口布局：两份文件一起，version 由包内 JSON 派生（不手抄）
mkdir -p /tmp/zukan-layout
cp ~/Code/zukan/src/static/config/entry-layout.json /tmp/zukan-layout/
jq '{version}' ~/Code/zukan/src/static/config/entry-layout.json \
    > /tmp/zukan-layout/entry-layout.version.json
scripts/ship-tree.sh layout /tmp/zukan-layout

# 4) 加密数据（数据有更新时；先在后端仓库 make data-release）
scripts/ship-data.sh
```

要点：

- **上传只登记为「待发布」，不会自动激活**。到控制台确认后逐通道激活（§4.2）。
- `ship-data.sh` 排除 `current.json`（指针由控制台激活时原子写）与 `battle/`
  子目录（对战数据由服务器 jobs 产出，独立通道）。
- h5 制品 manifest 的 `source_commit` 记的是**后端**仓库 HEAD（脚本限制），不代表前端
  commit；前端版本以制品内容摘要为准。
- 大制品（data 约 1.2 GB）ingest 可能触发控制台 120s 超时，curl 报 408——但服务端
  校验/入库仍会完成，稍后 `/api/artifacts` 可见；若目录已移到 `/srv/assets/data/<release>`
  而台账缺失，把它 `mv` 回 `/srv/zukan/incoming/data/<release>` 再 POST 一次即可（幂等）。

### 4.2 激活与回滚

```bash
# 经 SSH 隧道访问控制台（只监听服务器回环）
ssh -N -L 8090:127.0.0.1:8090 <ssh Host>
# 浏览器 http://127.0.0.1:8090/ → 通道列表 → 激活 / 回滚
```

- 激活是**原子换指针**（`www/current` → 新 builds、`current.json` → 新 release），
  失败可单独回滚到上一版本，不影响其他通道。
- 激活 `data` 后客户端换 release 时自动清旧版本字节缓存（`pruneOtherVersions`）。

### 4.3 手工兜底（控制台不可用时）

```bash
rsync -a --delete dist/build/h5/  <ssh Host>:/srv/zukan/www/builds/<id>/
ssh <ssh Host> 'ln -sfn builds/<id> /srv/zukan/www/current'
```

- `--delete` 只作用于 builds/<id> 同步根；`assets/`、`static/` 文件名都带 contenthash，
  旧 chunk 被清掉不会有人再引用。
- 单独文件微调可退化为 rsync 单文件，但**至少 `index.html` 与对应新 assets 要一起上去**，
  避免新旧混着引用 404。

---

## 5. nginx 配置要点（与前端相关的部分）

完整可落地的 vhost（主域 + 资产域）见后端手册 §3.6 / §4「反向代理」；本节只强调
前端侧容易踩的三个点，以下是合并到一台机器的示例骨架：

```nginx
# ── 主域：H5 静态 + API ─────────────────────────────
server {
    listen 443 ssl http2;
    server_name zukan.example.com;
    root /srv/zukan/www/current;
    index index.html;

    # 入口不缓存：发布后浏览器立即拿到新入口
    location = /index.html { add_header Cache-Control "no-cache"; }

    # hash 化资源长缓存；正则命中后不再尝试其它匹配，
    # /assets/config、/data 等必须用更长的 ^~ 前缀 location 截走
    location ~* \.(?:js|css|png|jpe?g|gif|webp|svg|ttf|woff2?|wasm)$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # SPA fallback：深层路由刷新回落 index.html
    location / { try_files $uri $uri/ /index.html; }

    # 入口布局（主域公开 JSON）：不显式反代会落到 SPA fallback，
    # 客户端拿到 index.html 解析失败，只能一直用内置布局
    location ^~ /assets/config/ { proxy_pass http://127.0.0.1:8080; }

    # 后端探针：显式反代，不能落到 SPA fallback（否则假 200）
    location = /health { proxy_pass http://127.0.0.1:8080; }

    location /api/ {
        proxy_pass http://127.0.0.1:8080;   # 不带尾路径，保持 /api/... 原样
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

# ── 资产域（同一 nginx 的另一个 server block）────────
server {
    listen 443 ssl http2;
    server_name assets.zukan.example.com;
    add_header Access-Control-Allow-Origin "*" always;   # .bin 走 XHR 需要 CORS

    # release 指针：短缓存，60s 内全局切换
    location = /data/current.json {
        alias /srv/assets/data/current.json;
        add_header Cache-Control "max-age=60" always;
    }

    # 加密产物快照：immutable（release 变 = 路径变，不依赖缓存头失效）
    location ^~ /data/ {
        alias /srv/assets/data/;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    # 前端图片：current 指向 versions/<content-hash>/
    location ^~ /app/img/ {
        alias /srv/assets/app/img/current/;
        add_header Cache-Control "max-age=3600" always;
    }

    # 对战明文：静态直出 current（控制台 jobs 产出）。**不是反代到后端** ——
    # 后端容器不提供这些文件，反代只会 404
    location ^~ /battle/ {
        alias /srv/assets/battle/current/;
        add_header Cache-Control "public, max-age=300" always;
    }

    # 对战加密图标（直路径）
    location /battle-icons/ {
        alias /srv/assets/battle-icons/;
        add_header Cache-Control "public, max-age=3600" always;
        try_files $uri =404;
    }
}
```

关键坑（都是实机撞过的）：

1. **资产路径必须用 `location ^~`**：普通正则 `location ~* \.(png|bin|…)$` 会先于
   前缀 location 之外的匹配生效，`.png` / `.bin` 会被静态资源正则截走 → 404 或错误缓存头。
2. **`/battle/` 是静态直出**，不是反代：对战数据由服务器上的部署控制台 jobs
   （`refresh-battle`）产出并激活到 `/srv/assets/battle/current`。
3. **对战图标有两条路径**：前端密文契约当前是
   `/data/<release>/battle/<season>/icons/<cat>/<key>.bin`（`battleImage.ts:40`，随
   data release）；但控制台 jobs 把图标单独产出到 `/srv/assets/battle-icons/<season>/`
   （新契约 `/battle/icons/<season>/**`，见 caching/overview.md「对战图标解耦」）。
   需要 named location + rewrite 兼容（`^~ /data/` 内 `try_files $uri @battle_icons`，
   `@battle_icons` 里 `root /srv/assets/; rewrite ^/data/[^/]+/battle/(.*)$ /battle-icons/$1 break;`）。
   注意：`location ~` 正则块**压不过** `^~ /data/`，兼容逻辑必须放在 `^~` 块内部。
   前端迁移到赛季路径（`battleImage.ts` 改拼 `battle/icons/<season>/`）后，
   这个兼容块可整体删除。
4. `alias` + `rewrite` 组合时 `root` 更直观：named location 用 `root /srv/assets/;`
   （末尾斜杠必须带上，否则拼接少一个 `/`）。

---

## 6. 缓存与「为什么更新一定能生效」

```
浏览器缓存 index.html?        ← 否：Cache-Control: no-cache，每次都拿新入口
    └─ index.html 引用 /assets/index-<hash>.js
         ├─ hash 变了 → 新 URL，绕过旧缓存
         └─ 旧 hash 文件仍 immutable 缓存，但已无人引用

数据（加密 bundle）?
    └─ /data/<release>/ 路径含 release 本身 → 换 release = 换 URL，天然绕过缓存
         └─ 路径切换靠 current.json：max-age=60，60 秒内全局生效
              └─ 客户端启动拉 current.json → release 变 → pruneOtherVersions 清旧字节

图片 /app/img?  max-age=3600，最多 1 小时后见新图
battle?        max-age=300
```

三条铁律：

1. **入口绝不缓存，内容全部 immutable**——所有「会变的」都以 URL 的一部分
   （hash / release / 版本号）表达，URL 变了缓存自动失效，不需要任何手动清缓存动作。
2. **不要用 `ZUKAN_DEK_VERSION` 充当数据版本**——它只用于解密校验，轮换它会让旧密文
   全部解不开；版本切换只靠 `current.json` 的 `release`（详见后端手册 §8）。
3. 入口布局走 `version` 文件探测（`entry-layout.version.json`），版本不涨客户端不会
   重新下载；改布局必须两份文件一起 bump，规则见
   [release-mp-app.md §3.3](release-mp-app.md)。

---

## 7. 上线验收 checklist（前端侧）

按顺序执行，全部通过再对外放流量（curl 用移动端 UA，避开按 UA 的降级逻辑）：

```bash
UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
BASE=https://zukan.example.com
ASSET=https://assets.zukan.example.com

# 1) 首页 200，SPA 深层路由 200
curl -fsS -o /dev/null -w '%{http_code}\n' -H "User-Agent: $UA" $BASE/
curl -fsS -o /dev/null -w '%{http_code}\n' -H "User-Agent: $UA" $BASE/pages/detail/detail

# 2) 入口 HTML 不被缓存，hash 静态资源 immutable
curl -sS -o /dev/null -D - -H "User-Agent: $UA" $BASE/ | grep -i cache-control              # no-cache
JS=$(curl -s -H "User-Agent: $UA" $BASE/ | grep -o '/assets/index-[^"]*\.js' | head -1)
curl -sS -o /dev/null -D - $BASE$JS | grep -i cache-control                                 # immutable

# 3) 后端探针与 DEK 下发（页面能渲染的前提）
curl -fsS $BASE/health                          # → ok
curl -fsS $BASE/api/v1/zukan/key | jq '{version, algorithm}'

# 4) release 指针 + 加密资源可取且是 ZKDX
curl -fsS $ASSET/data/current.json | jq .release
REL=$(curl -fsS $ASSET/data/current.json | jq -r .release)
curl -fsS $ASSET/data/$REL/fb/gen-1.bin | head -c 4    # → ZKDX

# 5) 启动链路逐项（首页加载的全部 bundle）
for f in fb/gen-9.bin fb/evolution.bin fb/pokemon_moves/common.bin \
         fb/moves_data/common.bin fb/i18n/zh-hans/names.bin fb/i18n/en/names.bin; do
    curl -fsS -o /dev/null -w "%{http_code} $f\n" $ASSET/data/$REL/$f
done

# 6) 前端图片 + 入口布局
curl -fsS -o /dev/null -w '%{http_code}\n' $ASSET/app/img/type-icons/type_10m.png
curl -fsS $BASE/assets/config/entry-layout.version.json   # → {"version":"x.xxxx"}

# 7) 对战数据与图标（对战页）
curl -fsS -o /dev/null -w '%{http_code}\n' $ASSET/battle/i18n/moves.json
SEASON=$(curl -fsS $ASSET/battle/meta.json | jq -r .season)
curl -fsS -o /dev/null -w '%{http_code}\n' $ASSET/data/$REL/battle/$SEASON/icons/pokemon/pikachu.bin
```

浏览器再确认一遍：页面能渲染出图鉴、精灵图能解密显示、登录 / 收藏可用、对战页图标正常。

> 后端完整验收（注册登录闭环、跨域预检、控制台通道等）见后端手册 §5 与
> `docs/deploy-platform.md` §10，前端侧无需重复。

---

## 8. 日常更新路线图

| 变更 | 操作 | 重启？ |
|---|---|---|
| 只改前端代码 / 文案（H5） | `pnpm build:h5` → `ship-tree.sh h5` → 控制台激活 | 否 |
| 前端图片更新 | `ship-tree.sh app-img` → 激活（`/app/img/**` URL 不变，1h 缓存后可见） | 否 |
| 调整入口布局 | bump 包内 JSON version → `ship-tree.sh layout` → 激活（规则见 release-mp-app.md §3.3） | 否 |
| 更新图鉴数据 / 精灵图 | 后端 `make data-release` → `ship-data.sh` → 激活 `data`；前端零操作 | 否 |
| **数据更新后老客户端看不到** | 确认 `data/current.json` 已指向新 release（不要递增 `ZUKAN_DEK_VERSION`） | 否 |
| 对战 / 新闻 / 公告 | 控制台 jobs 自动产出，控制台确认激活即可 | 否 |
| 改后端代码 / 迁移 / `.env` | 后端手册 §6，与前端发布互不影响 | 后端容器重建 |
| 前端 H5 回滚 | 控制台 `h5` 通道回滚到上一制品（原子换指针） | 否 |

---

## 相关文档

- 后端部署手册：`~/Code/zukan-server/docs/deployment.md`（§3.6 资产域 vhost / §5 验收 /
  §6 日常更新 / §8 DEK 与数据发布）
- 部署控制台：`~/Code/zukan-server/docs/deploy-platform.md`（通道语义、上传脚本、API、验收）
- [架构总览](../architecture/overview.md) — 页面清单、环境变量 `VITE_API_BASE_URL` / `VITE_ASSET_BASE_URL` 语义
- [caching/overview.md](../caching/overview.md) — 缓存层级与「release 失效」速查
- [release-mp-app.md](release-mp-app.md) — App / 小程序发布（§3 资源发布为两端公共前置）
