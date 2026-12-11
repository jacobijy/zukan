# 小程序 / App 前端发布手册

> 面向：把 zukan 前端正式发布到**微信小程序**和 **Android / iOS App**，以及它们
> 依赖的**远端资源**（资产域图片、后端加密产物、对战明文）。
>
> 与 [deployment-h5.md](deployment-h5.md) 的关系：那份讲 H5 静态产物上 nginx；这份讲
> 另外两端的「包」怎么出、包外的资源怎么上服务器。**资源发布（§3）是两端公共前置**，
> 必须早于客户端发布。

---

## 1. 发布物总览

前端一次发布其实是**两类东西**，去向完全不同：

```
构建机
├─ dist/build/mp-weixin  ──▶ 微信开发者工具「上传」──▶ 微信后台审核 ──▶ 用户
├─ dist/build/app        ──▶ 原生离线工程（AS / Xcode）──▶ 签名打包 ──▶ 应用市场
│
└─ 远端资源（不在包里）
   ├─ cdn-img/**        ──rsync──▶ 资产域 /app/img/**
   ├─ （后端产出）      ──部署──▶ 资产域 /data/<release>/** + /battle/**
   └─ （后端产出）      ──部署──▶ 主域 /assets/config/**（入口布局）
```

| 去向 | 内容 | 谁负责 |
|---|---|---|
| **安装包内** | 业务代码、wasm、图标字体、样式、内置兜底 JSON（见 §4.2 / §5.2） | 前端构建机 |
| **资产域** `VITE_ASSET_BASE_URL` | `/data/current.json`、`/data/<release>/**`（加密 bundle / 精灵图 / 道具 / 对战图标）、`/app/img/**`、`/battle/**` | 图片由前端 rsync；其余由后端发布 |
| **主域** `VITE_API_BASE_URL` | `/api/v1/**`、`/assets/config/**`（入口卡片布局） | 接口由后端负责；入口布局每次发布从前端包内 JSON 同步一份到后端（§3.3） |

**发布顺序固定为：资源 → 客户端包。**

1. 新图片 / 新数据先上资产域；
2. 再发小程序 / App 客户端。

反过来做的话，已上线客户端会请求到不存在的资源（新 release 目录、新图片），
表现为图片 404、数据加载失败。

---

## 2. 前置：生产环境变量与版本号

### 2.1 环境变量（构建期内联，改完必须重新构建）

环境变量由 Vite 按 **mode** 从 `.env.<mode>[.local]` 读取，`.local` 不进 git，
用来放本机 / CI 的生产地址：

| 构建 | mode | 建议文件 |
|---|---|---|
| `pnpm build:h5` / `pnpm build:app` | `production` | `.env.production.local` |
| `pnpm build:app:china` | `china` | `.env.china.local` |
| `pnpm build:app:overseas` | `overseas` | `.env.overseas.local` |

内容示例（真实域名替换 `EXAMPLE.COM`）：

```bash
# 主域：API 与主域公开 JSON（App / 小程序都必须是设备可直接访问的绝对地址）
VITE_API_BASE_URL=https://zukan.example.com
# 资产域：加密产物 / 数据 / 前端图片 / 对战明文
VITE_ASSET_BASE_URL=https://assets.zukan.example.com
```

硬性要求：

- **含协议、末尾无斜杠**；不能留空，也不能写 `localhost` / 局域网 IP——那会把资源
  地址拼成设备访问不到的地址，`<image>` 全部 404。
- **必须 HTTPS**：小程序合法域名只接受 HTTPS；iOS ATS 默认也只放行 HTTPS。
- 资产域要返回 CORS 头（H5 与 `.bin` 下载需要，小程序 / App 的 `uni.request` 同样受
  跨域约束）。nginx 配置见 [deployment-h5.md §5](deployment-h5.md)。
- 变量是**构建期字面量替换**，不存在「改服务器上的配置文件就切换环境」；换域名只能重建。

### 2.2 版本号

| 端 | 位置 | 说明 |
|---|---|---|
| 微信小程序 | `src/manifest.json` → `mp-weixin.appid` | 必须填真实 appid；缺失时产物 `project.config.json` 会变成占位 `touristappid`，无法预览/上传 |
| 微信小程序 | 开发者工具「上传」对话框 | 小程序版本号在上传时填写（如 `1.2.0`），后台审核时可见 |
| App | `src/manifest.json` → 顶层 `appid` / `name` | DCloud appid（`__UNI__xxxxxx`），**不能为空也不能随便填**，否则 `dist/build/app/manifest.json` 的 `id` 为空，离线工程无法配置 |
| App | `src/manifest.json` → `versionName` / `versionCode` | 每次对外发布都要递增；`versionCode` 是整数（`100`、`101`…），商店与 `control.xml` 都靠它判断更新 |

> App 的改动若只涉及资源（JS/CSS），也必须递增版本号，否则原生工程 / 热更会认为
> 没有更新。

### 2.3 发布前门禁

```bash
pnpm type-check            # 0 error
pnpm test                  # 全绿
pnpm lint && pnpm format:check
```

改过带 `data-ic` 的 `.vue` 时，`build:mp-weixin` 会自动跑 `build:icons` 一致性门禁；
单独验证可先跑 `pnpm build:icons`。

---

## 3. 资源发布（两种客户端共用，先做）

### 3.1 前端图片：`cdn-img/**` → 资产域 `/app/img/**`

图片**不在安装包里**（`src/static` 下不放图片），源目录是仓库根的 `cdn-img/`：
`type-icons/`、`waza_category/`、`software-icons/`、`hub-icons/`、`func-icons/`、
`egg-group-icons/`、`default.png`。

```bash
# 目标路径与 nginx 的 /app/img/ alias 对齐（示例 /srv/zukan/app-img/）
rsync -a --delete cdn-img/  server:/srv/zukan/app-img/
```

- `--delete` 是安全的，但前提是 **`cdn-img/` 就是完整的图片集**；先确认没有遗漏，
  再执行删除式同步。
- 缓存头 `max-age=3600`：替换同名图片后，已安装客户端最长 1 小时才更新。
  想立即生效：改文件名 / 路径（代码里引用也要同步改），或等缓存过期。
- 新增页面用到新图时，**必须先上传图片再发客户端**，否则 404。

### 3.2 后端加密产物：资产域 `/data/**`、`/battle/**`

由 zukan-server 的发布流程负责（产出 `data-release/` 并更新 `current.json`），
**前端不操作、也不需要重新构建**。前端侧只需要理解：

| 路径 | 内容 | 缓存 |
|---|---|---|
| `/data/current.json` | `{ release, generated_at, dek_version }` 版本指针 | 60s |
| `/data/<release>/fb/**` | 9 类加密 FlatBuffers（gen / moves / pokemon_moves / moves_data / i18n names+flavor / evolution） | 1 年 immutable |
| `/data/<release>/pokemon/<id>/<variant>.bin` | 精灵密文图 | 1 年 |
| `/data/<release>/items/<id>.bin` | 道具密文图标 | 1 年 |
| `/data/<release>/battle/<season>/icons/<id>.bin` | 对战图标（前端路径含 release；资产域重写到按赛季产出，1 小时缓存） | 1 小时 |
| `/battle/**` | 对战明文 JSON（meta / leaderboard / link / 单只配置 / 词典） | 5 分钟 |

注意：

- **release 是数据版本**：变了 URL 就变，客户端自动清旧前缀缓存；`dek_version`
  只用于解密，不能拿来拼 URL。
- **不要为了「让客户端更新数据」去递增 DEK 版本**：那会让旧密文全部解不开。
- 旧 release 目录建议保留至少一个发布周期，回滚时把 `current.json` 指回去即可。

### 3.3 主域入口布局：`/assets/config/**`

功能 / 资料页的入口卡片由服务器 JSON 驱动。程序包里内置了一份
`src/static/config/entry-layout.json` 作为首屏 / 离线兜底，**每次前端发布都要把它
同步一份到后端**（后端 `assets/public/config/`），避免包内布局与远端漂移。

同步命令（版本文件由包内 JSON 派生，不手抄）：

```bash
# 1) 版本文件只含 version，直接由内置布局生成
jq '{version}' src/static/config/entry-layout.json > /tmp/entry-layout.version.json

# 2) 两份一起上传到后端公开配置目录（路径按后端实际部署替换）
scp src/static/config/entry-layout.json /tmp/entry-layout.version.json \
    server:/srv/zukan-server/assets/public/config/
# 或
rsync -a src/static/config/entry-layout.json /tmp/entry-layout.version.json \
    server:/srv/zukan-server/assets/public/config/
```

规则：

1. 两份文件的 `version` 必须一致，格式 `x.xxxx`（如 `1.0001`）。
2. 包内布局有改动时，先 bump `src/static/config/entry-layout.json` 的 `version`，
   再按上面命令同步——版本不涨，远端不会覆盖客户端已有的（同版本视为一致）。
3. **服务器上热改过布局的，发布前先把改动回流到仓库这份 JSON**，否则同步会用包内
   旧内容覆盖服务器。
4. 发布后只想改布局、不发客户端时：在服务器上改内容并把两份 `version` 一起 bump
   （客户端探测到更高版本才下载）。
5. 客户端逻辑是**本地优先**：远端版本不高于本地时用本地；拉取失败沿用包内 / 缓存
   旧布局，不影响页面打开。

验收：

```bash
curl -fsS https://zukan.example.com/assets/config/entry-layout.version.json
# 与包内 version 一致；再抽查完整布局
curl -fsS https://zukan.example.com/assets/config/entry-layout.json | jq '.version'
```

### 3.4 资源发布验收

```bash
ASSET=https://assets.zukan.example.com
API=https://zukan.example.com

# 版本指针
curl -fsS $ASSET/data/current.json
# 加密资源确实是 ZKDX
REL=$(curl -fsS $ASSET/data/current.json | jq -r .release)
curl -fsS $ASSET/data/$REL/fb/gen-1.bin | head -c 4          # → ZKDX
# 图片直出
curl -fsS -o /dev/null -w '%{http_code}\n' $ASSET/app/img/default.png
# 主域接口与入口布局
curl -fsS $API/assets/config/entry-layout.version.json
curl -fsS $API/api/v1/zukan/key | jq -r .dek_version
```

再用**手机**（同一网络、未装调试工具）打开资产域任一图片 URL，确认设备可达。
小程序 / App 的真机测试都依赖这一步。

---

## 4. 微信小程序

### 4.1 一次性配置

- `src/manifest.json` 的 `mp-weixin.appid` 填真实 appid（当前仓库已填）。
- 小程序后台 →「开发管理 → 开发设置 → 服务器域名」：
  - `request` 合法域名：**API 域 + 资产域**（`.bin` 密文与明文 JSON 走 `uni.request`）
  - `downloadFile` 合法域名：**资产域**（`<image src>` 的远程图片由 downloadFile 域名管控）
  - 只登记这两个域，不随 release 变化。
- 隐私协议、类目、基础库等按微信平台要求配置（与构建无关）。
- `manifest.json` 里的 `setting.urlCheck: false` **只影响开发者工具**，
  真机 / 线上仍严格校验合法域名。

### 4.2 构建

```bash
pnpm build:mp-weixin
# = node scripts/copy-wasm.mjs && node scripts/build-icons.mjs && uni build -p mp-weixin
# 产物：dist/build/mp-weixin
```

命令开头两步不能省：`copy-wasm` 把 `infra/wasm/pkg/zukan_wasm_bg.wasm` 同步到
`src/static/wasm/`（小程序只能从代码包内加载 wasm）；`build-icons` 生成图标字体并做
同名同形门禁。

**包内清单**（整目录导入开发者工具上传）：

| 内容 | 说明 |
|---|---|
| `app.js` / `app.json` / `app.wxss`、`pages/**`、`components/**`、各业务目录 | 全部代码 |
| `static/wasm/zukan_wasm_bg.wasm` | 必须包内，`WXWebAssembly` 不能远程加载 |
| `static/fonts/zukan-icons.ttf` | 小程序图标字体 |
| `static/styles/*.css` | 全局样式 |
| `static/config/entry-layout.json` | 内置兜底布局 |
| `static/enums/*.json`、`favicon.png` | 被整体拷贝（enums 实际已编译内联，几 KB 冗余） |
| `project.config.json` | appid 等上传配置 |

**包外**（走资产域 / 主域）：所有精灵图、属性贴纸、栏目图标、道具图标、对战数据、
i18n bundle、输入布局 JSON。判断规则：**`src/static/` 下的进包，`cdn-img/` 与
`remoteDataUrl()` / `battleUrl()` / `appImage()` 拼的路径一律不在包内**。

### 4.3 产物自检

```bash
D=dist/build/mp-weixin

# 真实体积（别用 du -sh：4K 块对齐会虚高）
find $D -type f -printf '%s\n' | awk '{s+=$1}END{print s}'   # 当前约 1,150,000 字节

# 不该出现的资源：图片回包、旧产物混入
find $D -path '*/static/img/*' -o -name 'default.png' | head

# 动态 import 漏网（小程序会把它编成 await "字符串"，静默失效）
grep -rn '\.then' $D --include=*.js | grep '"\./'

# wasm 三处一致（pkg / src/static / dist），且不是 0 字节
md5sum src/infra/wasm/pkg/zukan_wasm_bg.wasm \
       src/static/wasm/zukan_wasm_bg.wasm \
       $D/static/wasm/zukan_wasm_bg.wasm
```

小程序限制：**主包 / 单个分包 ≤ 2 MB，整包 ≤ 30 MB**。当前约 1.10 MiB，余量不大；
体积明显上涨时优先怀疑「图片又放回了 `src/static`」或新增了大依赖。

### 4.4 上传与发布

1. 微信开发者工具 →「导入项目」选 `dist/build/mp-weixin`（appid 与后台一致）。
2. 「预览」生成二维码，用真机走一遍：首屏数据、精灵图解密显示、登录 / 收藏。
3. 「上传」：填版本号（如 `1.2.0`）与备注。
4. 小程序后台 →「版本管理」：把上传版本设为体验版复核 → 提交审核 → 审核通过后发布。
5. 上传 / 提交审核只能由账号持有人在开发者工具与后台操作，无法从构建机无头完成。

> 日常更新：改代码 → 构建 → 重复 2–4。数据更新不需要重发小程序（§3.2）。

---

## 5. Android / iOS App

App 的产物**不能独立运行**，必须套进 DCloud **App 离线 SDK 原生工程**编译签名。
Linux 构建机只产出「本地打包资源」，apk / ipa 在打包机上生成。
调试期资源同步细节见 [app-remote-debug.md](../architecture/app-remote-debug.md)，
本节的发布流程与其共用同一套同步。

### 5.1 一次性配置

- `src/manifest.json`：顶层 `appid`（DCloud）、`name`、`versionName` / `versionCode`。
- 打包机（Mac / Windows）安装**与编译器同版本**的 App 离线 SDK（当前编译器 5.15）。
  版本不一致会在启动时弹「版本不一致」。
- DCloud 后台按「appid + 包名 / Bundle ID + 签名证书 SHA1」申请 **AppKey**
  （3.1.10 起强制），写入 AndroidManifest / Info.plist；debug 包也必须用申请时的证书。
- 分渠道构建选择 mode：

  | 渠道 | 命令 | 登录入口 |
  |---|---|---|
  | 国内（华为 / 小米 / 应用宝 / 微信生态…） | `pnpm build:app:china` | 微信 |
  | Google Play（海外） | `pnpm build:app:overseas` | 微信 + Google |
  | 默认 | `pnpm build:app` | 无第三方入口 |

  配置与验证见 [channel-login-build.md](../security/channel-login-build.md)。

### 5.2 构建

```bash
pnpm build:app            # 或 build:app:china / build:app:overseas
# = node scripts/copy-wasm.mjs && uni build -p app [-m <mode>]
# 产物：dist/build/app
```

| 产物 | 内容 |
|---|---|
| `app-service.js` | 逻辑层单文件（页面逻辑全部内联，约 0.33 MiB） |
| `app-config-service.js` / `app-config.js` | 全局 / 页面配置 |
| `app.css` + `pages/**.css` | 样式 |
| `uni-app-view.umd.js`、`__uniapp*.js` | 视图层与内置组件 |
| `manifest.json` | App 配置（一套资源三端共用） |
| `__uniappview.html` | 启动入口 |
| `static/**` | wasm、字体、样式、enums、config（与小程序同理；**不含前端图片**） |

> 若在 `dist/build/app/static/img/` 看到图片，说明产物是**图片外置之前**的旧货
> （历史产物 2026-10-09 仍留在磁盘上），重新构建，不要拿去发版。

产物自检同 §4.3：体积、无 `static/img`、wasm md5 一致（App 的 wasm 也是包内加载）。

### 5.3 同步到打包机

推荐 Mutagen 实时同步（毫秒~秒级）：

```bash
mutagen sync create --name zukan-app \
  jacobi@<linux-host>:~/Code/zukan/dist/build/app  ~/zukan-app
```

或 rsync 轮询：

```bash
python3 scripts/remote-debug/pull.py --target app          # 常驻
python3 scripts/remote-debug/pull.py --target app --once   # 单轮
```

同步的是 **www 资源**，不是 apk / ipa。构建重跑会整体重刷产物目录，脚本已用
`--checksum` 与两轮稳定检测处理。

### 5.4 原生工程消费与出包

Android（Android Studio）：

1. 把 `~/zukan-app` 的**内容**拷进 `app/src/main/assets/apps/<appid>/`（即 SDK 模板的
   `www/` 目录）。
2. `assets/data/dcloud_control.xml` 的 `appid` 改为 DCloud appid，与文件夹名、
   `dist/build/app/manifest.json` 的 `id` 三者一致。
3. 配置 AppKey、包名 `applicationId`、`signingConfigs`（debug 也用申请时的证书）。
4. 真机自测 → 改版本 → `Build > Generate Signed Bundle / APK` → 分渠道上架。

iOS（Xcode）：

1. 把 `~/zukan-app` 的内容拷到 `Pandora/apps/<appid>/`。
2. `control.xml` 的 appid 与 `manifest.json` / 文件夹名一致。
3. Bundle Identifier、Version / Build 与 `manifest.json` 对齐；配置签名与 AppKey。
4. 真机自测 → `Product > Archive` → App Store Connect。

真机第一件事：**验证 WASM 能加载**（打开图鉴看到精灵图、或伤害计算能出结果即为正常）。
当前 App 资源依赖 wasm-bindgen 默认路径加载，若真机失败，需要仿小程序加 `APP-PLUS`
读字节分支（见 app-remote-debug.md §4）。

### 5.5 wgt 热更（可选）

只改前端资源、不改原生能力时，可不走商店，按 wgt 热更：

```bash
cd dist/build/app && zip -r /tmp/${APPID}.wgt .   # 压内容，不含外层目录
# 重命名为 <appid>.wgt，上传到你们的 wgt 分发通道
```

前提：`versionCode` / `control.xml` 版本已递增，且与已安装包的 appid 一致。

---

## 6. 版本、回滚与兼容

| 场景 | 操作 | 影响 |
|---|---|---|
| 小程序代码回滚 | 微信后台「版本管理」回退线上版本；或检出旧 commit 重新构建上传 | 需重新走审核 |
| 小程序资源回滚 | 不需要动小程序：资源在远端，按下一行处理 | — |
| 数据 / 加密资源回滚 | 把 `current.json` 的 release 指回旧版本（旧目录须仍在） | 客户端换 release 后自动清旧缓存 |
| 图片回滚 | 用旧图片覆盖资产域同名文件 | 1 小时内全局生效 |
| App 代码回滚 | 已上架版本无法撤回，只能发修复版；Android 可先下架 | 用户端更新滞后 |
| 资源与旧客户端兼容 | 入口布局移除条目时旧客户端会忽略未知 key；**不要删除旧 release 目录**，给旧客户端留缓冲 | — |

注意：客户端的代码与远端资源存在版本耦合，但设计上尽量解耦——

- 旧客户端拉不到新 release 时沿用本地缓存；
- 入口布局新增条目对旧客户端不可见，删除条目旧客户端忽略；
- 数据格式变更（bundle 结构）必须由后端保证向后兼容，否则要先发客户端再切数据。

---

## 7. 发布 checklist

**资源（两端共用）**

- [ ] `.env.<mode>.local` 配好 `VITE_API_BASE_URL` / `VITE_ASSET_BASE_URL`（HTTPS、无尾斜杠）
- [ ] `cdn-img/` 完整，rsync 到资产域 `/app/img/` 完成
- [ ] `/data/current.json` 指向目标 release，`fb/gen-1.bin` 首四字节为 `ZKDX`
- [ ] 手机直连资产域图片可达；主域 `/api/v1/zukan/key` 正常
- [ ] 包内 `entry-layout.json` 已同步到后端 `assets/public/config/`，版本文件由它生成、两份 `version` 一致
- [ ] 入口布局如需调整，两份 JSON 的 `version` 已同步 bump

**微信小程序**

- [ ] 门禁全绿；`pnpm build:mp-weixin` 成功且 `build:icons` 无冲突
- [ ] 体积 `< 2 MB`；无 `static/img`；wasm md5 三处一致；无动态 import 漏网
- [ ] 后台合法域名 = API 域 + 资产域（request）/ 资产域（downloadFile）
- [ ] 真机预览通过；上传 → 体验版复核 → 提交审核 → 发布

**App**

- [ ] `appid` / `name` / `versionName` / `versionCode` 已更新，DCloud 后台 AppKey 匹配
- [ ] 按目标渠道选对 `build:app[:china|:overseas]`
- [ ] 产物无 `static/img`、wasm 正常；同步到打包机完成
- [ ] 离线工程 `control.xml` / 文件夹名 / `manifest.json` 的 appid 三者一致
- [ ] 真机自测（数据、精灵图、登录、WASM）→ 签名 → 上架

---

## 8. 常见问题

| 现象 | 排查 |
|---|---|
| 小程序 / App 图片全 404 | `VITE_ASSET_BASE_URL` 没配、配成相对路径或 localhost；或图片没上传 |
| 小程序真机能用、白屏 / 接口失败 | 服务器域名未登记（`urlCheck:false` 只管工具）；域名非 HTTPS；证书链不完整 |
| 首屏无数据、`AssetReleaseUnavailableError` | `current.json` 拉不到（资产域挂了 / 跨域 / 路径错），此时**不会**回退旧路径 |
| 数据更新了客户端没变 | `current.json` 是否真的换了 release；客户端缓存 60s 指针；旧 release 目录是否被提前删了 |
| 小程序包体突然变大 | 图片被放回 `src/static`；新增依赖；检查 §4.3 命令 |
| wasm 报 `BufferSource argument is empty` | 产物里 wasm 是 0 字节（watch 期间非原子拷贝），重跑 `pnpm copy:wasm` 并重新构建 |
| wasm 报 `invalid value type 'externref'` | 旧版开发者工具，先升级工具再怀疑代码（见 mp-weixin-build.md） |
| App 启动弹「版本不一致」 | 离线 SDK 版本与本机编译器不一致 |
| App 更新资源后仍是旧内容 | `versionCode` / `control.xml` 未递增；或对端没 Clean / Rebuild |
| 同步脚本一直重传全部文件 | 目标文件系统保留不了权限 / mtime；用仓库自带 `pull.py`（已带 `--no-perms --checksum`） |

---

## 相关文档

- [deployment-h5.md](deployment-h5.md) — H5 静态发布与主域 / 资产域 nginx 配置
- [asset-cdn.md](asset-cdn.md) — 资产域地址契约与前端改造清单
- [mp-weixin-build.md](../architecture/mp-weixin-build.md) — 小程序构建细节、WASM、图标门禁、体积
- [app-remote-debug.md](../architecture/app-remote-debug.md) — App 远程调试拓扑、同步脚本、离线工程配置
- [channel-login-build.md](../security/channel-login-build.md) — 国内 / 海外渠道构建与登录入口验证
- [caching/overview.md](../caching/overview.md) — 缓存层级与 release 失效
