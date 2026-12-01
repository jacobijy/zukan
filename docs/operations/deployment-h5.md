# 前端 H5 部署手册

> 面向：把 zukan 前端（uni-app H5 构建产物）发布到线上服务器，与 zukan-server 后端
> 同域、同 nginx 对外提供服务。
>
> 本手册只覆盖**前端侧**流程（构建 → 上传 → nginx 衔接 → 验收）。后端（zukan-server
> Docker Compose 两容器、加密资源、数据库等）的部署见
> zukan-server `docs/deployment.md`，本手册引用的段落会在文中标注。

---

## 1. 部署形态

```
                         ┌──────────── 主域 zukan.example.com ────────────┐
  客户端 ──HTTPS──▶ Nginx ──┬─▶ H5 静态（/srv/zukan/www）                │
  （浏览器 H5）              ├─▶ 127.0.0.1:8080  zukan-server（/api）     │
                            └─────────────────────────────────────────────┘
                    ┌──────────── 资产域 assets.zukan.example.com ───────┐
          ──HTTPS──▶│ /data/**（加密产物） /app/img/** /battle/**        │
                    └────────────────────────────────────────────────────┘
```

| 组件 | 来源 | 说明 |
|---|---|---|
| H5 静态产物 | **构建机** `pnpm build:h5` → rsync | 前端页面，nginx 直接读盘返回（SPA） |
| API | zukan-server 容器（127.0.0.1:8080） | 主域 `/api/**` 反代 |
| 资产域 | 同一个 zukan-server / 独立 nginx 或对象存储 | `/data/**`、`/app/img/**`、`/battle/**`，见 §5 |

- **主域**服务前端静态与 `/api`；**资产域**统一承载加密产物、前端图片、对战明文。
  构建时 `VITE_ASSET_BASE_URL=https://assets.EXAMPLE.COM`；`VITE_API_BASE_URL`
  在主域同源时可省略（请求走同源相对路径）。
- 服务器**不装前端源码、不运行构建**：产物全在构建机生成，与后端「构建机出包」模式一致。

> 与其他端的发布区分：**App / 各小程序不走这套流程**（各自 `pnpm build:mp-*` /
> `build:app`，包内 / 包外资源边界、上传与出包、回滚见
> [release-mp-app.md](release-mp-app.md)；调试期产物同步见
> [mp-weixin-remote-debug.md](../architecture/mp-weixin-remote-debug.md)、
> [app-remote-debug.md](../architecture/app-remote-debug.md)）。这里只讲线上 H5。

---

## 2. 前置条件

| 端 | 要求 |
|---|---|
| 构建机 | 本仓库 + pnpm（`packageManager: pnpm@12.x`）；Node（H5 构建无平台差异） |
| 服务器 | nginx；静态目录（下文示例 `/srv/zukan/www`）；rsync / ssh 可达 |

配置占位符（按自己环境替换）：

| 占位符 | 示例 | 说明 |
|---|---|---|
| `EXAMPLE.COM` | `zukan.example.com` | 线上域名（配套 SSL 证书） |
| `server` | `ssh 配置的 Host 或 user@host` | rsync / ssh 目标 |
| `WWW_DIR` | `/srv/zukan/www` | 服务器上前端静态目录 |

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
pnpm build:h5                        # = uni build
# 产物：dist/build/h5/
#   index.html                        # 引用绝对路径 /assets/*、/static/*
#   assets/*.js|css|…                 # 文件名带 contenthash，每次构建都会变
#   static/*                          # src/static 原样拷贝（favicon、styles、wasm…）
#                                     # 注意：前端图片不在产物里（源目录 cdn-img/，发布到资产域）
```

**构建时必须设置 `VITE_ASSET_BASE_URL`**（生产为资产域，含协议、末尾无斜杠）；
否则资源 URL 会拼成同源相对路径，主域不提供 `/data`、`/app/img`、`/battle` 就全部 404。
`VITE_API_BASE_URL` 在主域同源时可省略：请求层取 `?? ''`，缺省即同源相对请求，
正好打到同一域名下 nginx 分路由的 `/api/**`。

---

## 4. 上传（构建机 → 服务器）

```bash
rsync -a --delete dist/build/h5/  server:/srv/zukan/www/
```

- `--delete` 是安全的：`assets/`、`static/` 里的文件名都带 contenthash（或基本不变），
  `index.html` 指向新 hash，旧的 chunk 被清掉不会有人再引用。
- 单独文件微调可退化为 `rsync -a dist/build/h5/… 单文件`，但**至少 `index.html` 与对应
  新 assets 要一起上去**，避免新旧混着引用 404。

---

## 5. nginx：同域 vhost（前端 + 后端衔接）

后端手册 §4 给的反代示例在本手册的形态下合并进来——**同一 `server` block 同时
负责前端静态与后端反代**（后端手册示例是独立 server，二者取其一，别叠两套）。

```nginx
server {
    listen 443 ssl http2;
    server_name zukan.example.com;

    ssl_certificate     /etc/letsencrypt/live/zukan.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/zukan.example.com/privkey.pem;

    root /srv/zukan/www;
    index index.html;

    # ── 前端静态 ────────────────────────────────────────────────
    # index.html 不缓存：每次发布后浏览器下次访问立即拿到新入口。
    # （js/css 文件名带 hash，缓存期届满或引用变化都会自然切换。）
    location = /index.html {
        add_header Cache-Control "no-cache";
    }

    # 前端 hash 化资源：长缓存。注意正则命中后不再尝试其它匹配，
    # /assets/config 会先被下方更长的前缀 location 截走。
    location ~* \.(?:js|css|png|jpe?g|gif|webp|svg|ttf|woff2|wasm)$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # SPA fallback：深层路由（pages.json 下的直接 URL 刷新）回落到 index.html，
    # 前端路由（无 Vue Router，uni 内置）接管渲染。
    location / {
        try_files $uri $uri/ /index.html;
    }

    # ── 与 zukan-server 后端衔接 ────────────────────────────────
    # 加密产物 / 前端图片 / 对战明文都在 assets.EXAMPLE.COM（见下方 §5.1）；
    # 主域只保留 /api 与主域公开 JSON（入口布局）。

    # 功能 / 资料页入口卡片布局（明文 JSON）：不反代会落到下方 SPA fallback，
    # 客户端拿到 index.html 解析失败，只能一直用内置布局。
    location /assets/config/ {
        proxy_pass http://127.0.0.1:8080;
    }

    # 后端存活探针：明确反代，不能落到下方 SPA fallback（否则返回 index.html 假 200）
    location = /health {
        proxy_pass http://127.0.0.1:8080;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 5.1 资产域 vhost

```nginx
server {
    listen 443 ssl http2;
    server_name assets.zukan.example.com;

    # 跨域：H5 的 .bin 走 XHR（uni.request），需要 CORS；<image> 不需要但无害。
    # 小程序后台的合法域名也只登记这一个资产域（request + downloadFile）。
    add_header Access-Control-Allow-Origin "*" always;

    # 版本指针：短缓存，让新 release 尽快生效
    location = /data/current.json {
        alias /srv/zukan/data-release/current.json;
        add_header Cache-Control "max-age=60" always;
        add_header Access-Control-Allow-Origin "*" always;
    }

    # 加密产物快照（release 由后端构建产出）
    location /data/ {
        alias /srv/zukan/data-release/;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header Access-Control-Allow-Origin "*" always;
        access_log off;
    }

    # 前端图片（源目录 cdn-img/，发布脚本 rsync 到这里）
    location /app/img/ {
        alias /srv/zukan/app-img/;
        add_header Cache-Control "max-age=3600" always;
        access_log off;
    }

    # 对战明文 JSON：反代（应用下发 max-age=300）
    location /battle/ {
        proxy_pass http://127.0.0.1:8080;
        add_header Access-Control-Allow-Origin "*" always;
    }
}
```

- 图片（`/app/img/**`）与加密产物（`/data/**`）都可以交给 CDN / 对象存储，缓存头按上表。
- **资产域与主域不同源**：`.bin` 下载、WASM、字体都要求 CORS；`<image>` 不需要。
- 资产域只提供静态内容与 `/data/current.json`，不承载 `/api`。
- 若资产与主域同域部署（不推荐，但可行），把上面的 location 合进主 server，
  并把 `VITE_ASSET_BASE_URL` 留空（相对路径）。

要点：

- **nginx 前缀 vs 正则匹配顺序**：前缀 location 匹配范围最长、优先生效；
  正则 `~* \.(js|css|…)$` 只管其余前端静态资源。
- `/assets/config/` 承载入口卡片布局（属于**主域公开 JSON**，不随 release 迁移），
  文件放在后端 `assets/public/config/`：
  - `entry-layout.json`：完整布局（`version` + `features` / `data` 两组分区；每区
    `{ key, labelKey, rows }`，`rows` 是前端注册表条目 key，未知 key 会被忽略）。
    **两页分区数组都必须存在**，否则整份配置不生效、客户端继续用本地布局。
  - `entry-layout.version.json`：只含 `{ "version": "1.0000" }`，客户端每次启动探测它。
  版本号统一用 **`x.xxxx`**（如 `1.0000`，递增末四位）。改布局时**两份文件的 version
  要一起 bump**，客户端发现不一致才下载完整布局并本地缓存；
  一致 / 拉取失败都沿用程序包或缓存里的旧布局，不影响页面打开。该方案让已发布项目
  只更新服务器资源即可调整入口布局，无需重建或重发前端产物。
- `proxy_pass http://127.0.0.1:8080`（不带尾路径）保持原始 `/api/...` 路径不变。
- 改完 `nginx -t && systemctl reload nginx`（或所在发行版等价命令）。

> 更新数据：发布新 `data-release` 并更新 `data/current.json`，客户端换 release 后
> 自动清旧前缀缓存，见 [caching/overview.md](../caching/overview.md)。**不要**用
> `ZUKAN_DEK_VERSION` 代替 release（DEK 轮换会让旧密文全部解不开）；前端本体的发布不涉及它。

---

## 6. 上线验收 checklist（前端侧）

按顺序执行，全部通过再对外放流量（curl 用移动端 UA，避开按 UA 的降级逻辑）：

```bash
UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
BASE=https://zukan.example.com

# 1) 首页 200，且 html 内容是最新构建（grep 一下 assets 文件名）
curl -fsS -o /dev/null -w '%{http_code}\n' -H "User-Agent: $UA" $BASE/

# 2) SPA fallback：深层路由直接访问 200
curl -fsS -o /dev/null -w '%{http_code}\n' -H "User-Agent: $UA" $BASE/pages/detail/detail

# 3) 入口 HTML 不被缓存，hash 静态资源 immutable
curl -sS -o /dev/null -D - -H "User-Agent: $UA"  $BASE/ | grep -i cache-control              # no-cache
curl -sS -o /dev/null -D - -H "User-Agent: $UA"  $BASE/assets/index-*.js | grep -i cache-control   # immutable

# 4) 后端探针（/health 已显式反代，不会被 SPA fallback 吞掉）
curl -fsS $BASE/health                          # → ok（见后端手册 §5）

# 5) release 指针 + 加密资源可取且是 ZKDX（资产域）
curl -fsS https://assets.zukan.example.com/data/current.json   # → {"release":"…",...}
REL=$(curl -fsS https://assets.zukan.example.com/data/current.json | jq -r .release)
curl -fsS https://assets.zukan.example.com/data/$REL/fb/gen-1.bin | head -c 4   # → ZKDX

# 6) 前端图片（资产域直出）
curl -fsS -o /dev/null -w '%{http_code}\n' https://assets.zukan.example.com/app/img/type-icons/type_10m.png  # 200

# 7) DEK 下发（公开接口）——页面能渲染的前提
curl -fsS $BASE/api/v1/zukan/key                               # → {"dek":"<64 hex>","dek_version":N,"algorithm":"AES-256-GCM"}
```

浏览器再确认一遍：页面能渲染出图鉴、精灵图能解密显示、登录 / 收藏可用。

> 后端完整验收（注册登录闭环、跨域预检等）见后端手册 §5，前端侧无需重复。

---

## 7. 日常更新路线图

| 变更 | 操作 | 重启？ |
|---|---|---|
| 只改前端代码 / 文案（H5） | 构建机 `pnpm build:h5` → rsync §4 →（必要时）`nginx -t && reload` | nginx reload 即可 |
| 改后端代码 / 迁移 / `.env` | 后端手册 §6，与前端发布互不影响 | 后端容器重建 |
| 更新图鉴数据 / 精灵图 | 后端手册 §6.2 产出新 `data-release`，前端零操作（数据全在远端） | 否 |
| **调整功能 / 资料页入口布局** | 替换服务器 `assets/public/config/entry-layout.json`，并同步 bump 它与 `entry-layout.version.json` 的 `version` | 否 |
| **数据更新后老客户端看不到** | 确认 `data/current.json` 已指向新 release（不要递增 `ZUKAN_DEK_VERSION`） | 否 |
| **只换 `/app/img` 某张图** | rsync 覆盖资产域文件；1 小时内客户端缓存过期后可见 | 否 |
| 前端 H5 回滚 | 构建机重新构建旧 commit + rsync（产物纯静态，换回旧 html+旧 hash 文件原位即可） | nginx reload |

---

## 相关文档

- 后端部署手册：`~/Code/zukan-server/docs/deployment.md`（§4 nginx 反代 / §5 验收 / §6 日常更新 / §8 DEK 与数据发布）
- [架构总览](../architecture/overview.md) — 页面清单、环境变量 `VITE_API_BASE_URL` / `VITE_ASSET_BASE_URL` 语义
- [caching/overview.md](../caching/overview.md) — 缓存层级与「release 失效」速查