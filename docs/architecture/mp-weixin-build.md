# 微信小程序构建与平台适配

图鉴主目标是 H5，小程序是次要平台。要让微信小程序真正能跑、能上传，有几处
平台差异需要维护：devtools 与 WASM 用 uni-app 的**条件编译**，Tailwind 兼容靠
`tailwind.config.js` 按平台开关，产物瘦身脚本，再加一层**运行时**平台分流
（wasm 初始化、解密产物如何喂给 `<image>`）——后者不写进 `#ifdef`，而是运行时
探测能力，避免 vue-tsc 看到重复声明。本文是唯一说明处。

## 命令

- 开发：`pnpm dev:mp-weixin`（产物 `dist/dev/mp-weixin`，导入微信开发者工具）
- 发布构建：`pnpm build:mp-weixin`（产物 `dist/build/mp-weixin`）

条件编译宏：`H5` 仅 H5、`MP-WEIXIN` 仅微信、`#ifndef X` 取反。写法是注释，
**vue-tsc 看得到完整源码（两个分支都会类型检查），只有 uni 构建时按平台剥离**：

```html
<!-- #ifdef H5 --> … <!-- #endif -->
```

```ts
// #ifdef MP-WEIXIN
…
// #endif
```

## 图标字体：`data-ic` 收集与一致性门禁

小程序 `<view>` 不支持 SVG，图标走**字体字形**：`build:icons`
（`scripts/build-icons.mjs`，已被 `dev:mp-weixin` / `build:mp-weixin` 自动调用，单独执行
用 `pnpm build:icons`）收集 `src/**/*.vue` 中带 `data-ic="<name>"` 标记的内联 `<svg>`，
经 oslllo-svg-fixer 转填充 + fantasticon 生成 `src/static/fonts/zukan-icons.ttf`
与 `src/components/icon/glyphs.ts`（name → unicode，`glyph(name)` 取字形）。H5/App 不受
影响（内联 svg 照用）；同一个字体字形两端共用，**新增图标必须同时给两种形态**：
`<svg data-ic="…" …>`（H5）与 `glyph('…')`（小程序）。

**一致性门禁**：同名 `data-ic` 的 svg 图形必须等价，否则构建直接抛错
`data-ic="X" 同名但图形不一致`。等价判定 `canonical()` **保留** viewBox / fill /
stroke-width / path `d` 等几何属性，**忽略** stroke 颜色、opacity、linecap/linejoin、class。
所以不只方向不同算冲突，**线宽不同（stroke-width）也算**。

历史上因此踩过的复制错误（改图标时只改了名字、没同步几何）：

- 复制 chevron-right 改 `data-ic="check"` 忘了改 path —— 选中勾显示成 `>` 箭头；
- chevron-left 抄成右箭头；
- 同名 bookmark 一处线宽 1.6、其余 2 —— 过不了门禁（大图细线、小图粗线的习惯
  在字体里做不到，字形只能一个粗细）。

排查注意：`collectFromVue` **一次只报第一个冲突，且只记录与首个遇到的不同文件**——
修完一个，下一个同名校验才浮出来（历史上 OptionSheet 就是修完 GenerationDrawer 才暴露）。
改 `data-ic` 图标后跑 `pnpm build:icons` 验证；全量列出真实冲突：把 `build-icons.mjs` 转
CommonJS 加载、复用其内部 `cleanSvg`/`canonical`/`walkVue` 重写为「收集全部冲突后一次性
输出」，别盲目迭代。

## 例外通道：`HubIcon` 19 枚入口图标的彩素位图

单色字体表达不了多色，资料/功能/我的三页的 **19 枚入口位图**（图鉴、属性、招式、特性、
道具、蛋组、对战资料、游戏新闻、伤害、能力值、对战模拟、队伍、队伍广场、模板、数据统计、
收藏、设置、历史、开发者工具）全部走
`cdn-img/hub-icons/*.png`（发布到资产域 `/app/img`） + `<image>` 两端统一渲染；唯一数据源在
`HubIcon.vue` 的 `RASTER_ICONS` 映射（`Record<HubIconName, string>`，无字形兜底分支）。

2026-10 起换成 3D 炫彩插画套（深蓝近黑描边 + 蓝/红/金高饱和渐变 + 精灵球母题），
替换掉此前的满幅像素画套；2026-10-28 迭代到 v2（同画风，按语义把图形重新归位：
齿轮归设置、时钟归历史、双剑归对战模拟、剪贴板归模板、红掌机归道具、三人归队伍、
仪表盘归数据统计、能力值条归能力值、代码笔电归 devtools；语义表随源包 `icon-mapping.json`）。
像素画旧套备份在仓库外 `~/Code/zukan-icon-work/backup-pre-glossy-20261027/`，
3D v1 备份在 `~/Code/zukan-icon-work/backup-v1-glossy-20261028/`；
v2 256px 源稿在仓库 `tmp/`（gitignored），缩放/评审脚本在 `~/Code/zukan-icon-work/_tools/`。

改这套图标时注意：

- 彩色 PNG 不经 build-icons，一致性门禁管不到；产品内只有一档：48px 磁贴内 36px 图标
  （`<image class="h-9 w-9">` mode=aspectFit），改图按这档在**真实彩色磁贴网格**上评审
  （白底线稿会误导，见 `~/Code/zukan-icon-work` 的 render 脚本）。
- PNG 是 36 显示尺寸的 @4 母版（144 = 36×4；@4x 1:1、@2x 2:1 整数分频，
  @3x 由 144 缩小到 108 采样）。3D 套图形自带边距（主体约占画面 80–84%），
  不必也不应手动充满；19 枚总重约 300KB，导出用 Lanczos 缩 256→144 + `optimize`。
  源包 README 建议显示 24 CSSpx，但多色细节在 24px 发糊（六边标/三勾/`</>` 挤死），
  36/28/24 三档真实磁贴对比后维持 36（工具 tile_icon_size_compare.py）。
- 新增/替换入口图标：放 `hub-icons/<短名>.png`，在 `RASTER_ICONS` 加映射并扩
  `HubIconName` 联合类型；页面仍只传 `name`，不写平台分支。该组件不再依赖
  glyph 字体（历史上的 image/svg `v-if` 双链注意事项随之作废）。

## 适配一：devtools 页仅 H5

`src/pages/devtools/devtools.vue` 用 `<component :is="Impl">` 在两个动态 import 的
实现体间切换。**微信小程序编译器不支持 `<component :is>`**（直接报错
`<component is=""/> is not supported`），且实现体依赖动态 import + WASM，小程序本就
跑不起来。整个动态机制（模板与脚本）用 `#ifdef H5` 包住，`#ifndef H5` 显示
「开发者工具仅 H5 可用」。dev-only 实现体在正式产物中仍被剔除，规则不变。

## 适配二：WASM 在小程序内的初始化

图鉴 FB bundle / 加密图片 / i18n 的解密（`decryptZukan`）与伤害计算都依赖
`src/infra/wasm`（RUST + wasm-bindgen）。wasm-bindgen 默认初始化是

```js
new URL('zukan_wasm_bg.wasm', import.meta.url)  // + fetch / instantiateStreaming
```

这套在微信小程序里全不可用：`import.meta.url`、`fetch` 远程 wasm、
`instantiateStreaming` 都没有，且微信没有标准 `WebAssembly` 全局。
小程序改用 **`WXWebAssembly`**，其 `instantiate` 第一参直接是**代码包内
`.wasm` 的路径字符串**（不读字节、不 fetch，由运行时自己加载），wasm-bindgen
的 glue 已被 vite 插件 `adaptWasmToWx` 改造成走这条路径。因此：

1. `scripts/copy-wasm.mjs` 把 `infra/wasm/pkg/zukan_wasm_bg.wasm` 拷到
   `src/static/wasm/`（只有 src/static 下的文件才会进小程序包）。已嵌入
   dev/build 命令开头；单独执行用 `pnpm copy:wasm`。拷贝为**原子写**（同目录
   `.tmp` + `rename`），原因见下「watch 与 0 字节陷阱」。
2. `src/infra/wasm/index.ts` 里 `#ifdef MP-WEIXIN` 分支把
   `/static/wasm/zukan_wasm_bg.wasm` 这个**路径**传给 `wasmModule.default(path)`
   （不是先读字节再传 `BufferSource`）；其他平台仍 `module.default()`。
3. wasm-bindgen 的 glue 在 mp-weixin 下必须**静态引入**：动态 `import()` 在该
   平台会被错编成 `await "字符串"` 而失效。

> 重新构建 Rust WASM（wasm-pack）后 copy 脚本会自动把新 wasm 同步进包，无需手操。
> 构建期那条 `new URL(...) doesn't exist at build time` 警告来自 pkg JS 里的默认
> 兜底分支，小程序运行时传的是路径、走不到它，可忽略。

### 排障：`invalid value type 'externref'` —— 先升级开发者工具

微信端报 `[wasm] 初始化失败 CompileError: WebAssembly.instantiate(): invalid
value type 'externref', enable with --experimental-wasm-reftypes` 时，**wasm 本身
没问题**：当前 pkg wasm 自 2026-08-27（`d980d05`）起未再重建、真实含 22 处
externref（rustc 1.82+ 对 `wasm32-unknown-unknown` 默认开启 reference-types），
而**旧版开发者工具**的 `WXWebAssembly` 模拟引擎（底层 V8 未开 reftypes）会拒绝它，
真机 / 新版开发者工具则能正常实例化。

- 现象只出现在**某一台机器的旧版开发者工具 + 调试库**，换机器或更新工具即恢复
  （2026-10-01 实测：工具 `2.01.2510290` + 调试库 3.17.2 报错，更新后正常）。
  报错里出现标准 `WebAssembly.instantiate()` 字样（而非 `WXWebAssembly`）就是工具
  内部转译且未开 reftypes 的信号。
- **先升级开发者工具，再怀疑代码。** 核对 wasm 是否真用了 externref 要解析字节
  （数 type/import/global 段里的值类型），别直接 `grep externref` —— 那会命中
  name section 中 `__wbindgen_externref_table_*` 符号名，不代表真用了该值类型。
- 不要用 `RUSTFLAGS="-C target-feature=-reference-types"` 硬关：wasm-bindgen
  0.2.126 的库 cfg 与 CLI 对表的预期会不一致，wasm-bindgen 阶段报
  `failed to find __wbindgen_externref_table_dealloc`。

### watch 常驻下的 0 字节 wasm 陷阱（copy 必须原子写）

长期常驻 `dev:mp-weixin` watch 时，重建 Rust wasm 会触发 `copy:wasm`。`copyFileSync`
直接覆盖目标是**非原子**的（先把文件截断成 0 字节、再写内容），uni 的文件监听器可能
恰好在「已截断、未写完」的瞬间触发增量拷贝，把 **0 字节** wasm 写进
`dist/dev/mp-weixin/static/wasm/`。运行时 `WXWebAssembly.instantiate(path)` 读到空文件，
报标准 `WebAssembly.instantiate(): BufferSource argument is empty`。更糟的是 uni 的
static 增量拷贝按「目标已存在 + mtime」判断，这个空文件 mtime 够新，**之后每次差量、
甚至重启 watch 都不再覆盖它**，空文件一直留到手动删除。

- 规避已落在 `copy-wasm.mjs`：先拷到同目录 `.tmp`，再 `renameSync` 覆盖（同文件系统内
  rename 原子，监听器只能看到旧文件或完整文件）。
- 一旦已中招（产物里是 0 字节）：删掉 dist 里的空文件、`touch` 源让 watcher 重拷；
  三处 md5（pkg / src/static / dist）对齐即恢复。
- 平台坑点汇总见 [mp-weixin-pitfalls.md](mp-weixin-pitfalls.md)。

### 动态 `import()` 在小程序端整体失效（比 wasm 更广）

上面只提了 glue，但根因是平台级的：**uni-app 的 mp-weixin 编译器把 `import('x')`
编译成 `await "x.js"`** —— 只 await 一个字符串字面量，不加载任何模块。
所以任何形式都拿不到模块对象：

- 解构 → `const { f } = await "..."` → `f` 是 `undefined`，静默失效
- `.then(m => m.f())` → `"字符串".then is not a function`，TypeError 抛到外层 catch
- `#ifdef` 条件编译挡不住：编译在剥离宏之后发生

**唯一稳妥的断环手段是让依赖方向本身不闭合**，或改用无 Vue/平台依赖的纯函数 +
注入（见 `services/pokemon/pokemon.ts` 的 `NameResolvers`、`services/pokemon/
evolution.ts` 的 `EvolutionResolvers`）。已因此修过的点：`boot.ts`（i18n store）、
`services/pokemon/pokemon.ts`（i18n store）、`services/pokemon/evolution.ts`（两个
store）、`pages/calc/calc-engine.ts`（wasm pkg + TypeChart）、`services/session/key.ts`
（authApi.refresh）。

排查手法：`grep -rn 'import(' src`，逐个看它要拿的东西在小程序上是必须成功的还是可
静默降级的。`services/meta/moveRefs.ts` 曾在无意间用了动态 import（目的只是让 node
单测不加载重依赖），但 `pokemon-meta` 页面在小程序端会走它 → 解构出 undefined 的
`resourceManager`，招式属性 / 分类徽章静默丢失。现已改静态引入；单测仍可跑，因为
WASM glue 的顶层没有副作用。

核对方式：构建后 grep 产物，出现 `"./xxx.js"` 紧跟 `.then` 就是漏网的动态 import：

```bash
grep -rn '\.then' dist/dev/mp-weixin --include=*.js | grep '"\./' 
```

### 解密产物如何喂给 `<image>`（运行时分流，非 `#ifdef`）

解密链在两端**完全共用**（`decryptZukan` 同一份 wasm、同一 DEK、同一 ZKDX），
只有产物落地这一个原语平台相关，收口在 `src/services/resources/objectUrl.ts`：

- **H5**：`URL.createObjectURL(new Blob(...))` / `revokeObjectURL`。
- **小程序**：没有 Blob URL（`URL` 整个为 `undefined`，直接调即 TypeError）。
  改为把解密后的字节用 `uni.getFileSystemManager().writeFile` 写进
  `${USER_DATA_PATH}/zukan-img/` 下的本地文件，返回**文件路径**给 `<image>`；
  release 时 `unlink` 删掉该文件。

引用计数 / LRU / 限流（`imageCache`）两端一致，不受影响。注意这一层与
`binaryStorage` 的持久化缓存不同：这里落的是**明文**（临时、可回收），
持久化缓存层另按 `storageBackend` 决定是否落密文。
> 兜底分支，小程序运行时永远传字节、走不到它，可忽略。

## 适配三：Tailwind 在小程序的两处兼容

`tailwind.config.js` 顶部用 `process.env.UNI_PLATFORM`（uni CLI 在加载配置前写入，
`h5` / `mp-weixin`）算出 `isMiniProgram`，据此在小程序端做两件事，H5 完全不动：

1. **关闭 preflight**（`corePlugins.preflight = false`）。preflight 是给 H5 的
   html/body 做的 reset，含小程序不支持的 `:host` / `::backdrop` / `:where()`，
   小程序也没有 html/body 元素。
2. **开启 `experimental.optimizeUniversalDefaults`**（注意在 Tailwind v3 里属于
   experimental，**不是 future**）。只要项目用到 transform / ring / filter 等工具类，
   Tailwind 默认会额外注入（**独立于 preflight、关 preflight 也挡不住**）：

   ```css
   *, ::before, ::after { --tw-translate-x: 0; --tw-scale-x: 1; … }
   ::backdrop { …同上… }
   ```

   其中通用选择器 `*` 与 `::backdrop` 在微信 WXSS 同样报错（控制台定位框指向这一
   行）。开启优化后，默认值被收敛到**实际使用工具类的 class 选择器**上
   （`.translate-x-0`、`.rotate-180`、`.scale-105`、`.transform` …），`*` 与
   `::backdrop` 都不再生成，且带工具类的元素才需要这些默认值，行为等价。
   构建时那条 `experimental features: optimizeUniversalDefaults` 是提示，可忽略。

### 关 preflight 的补偿：手动补 border-box

preflight 还负责把全局盒模型设为 border-box（`*,::before,::after{box-sizing:border-box}`）。
微信 **WebView 默认 content-box**（遵循 Web 标准；Skyline 才默认 border-box），关掉
preflight 后若不补，`width:100%` / grid 1fr 轨道 + padding/border 会**横向溢出**
屏幕（图鉴页 VirtualGrid scroll-view、详情页 InfoCard/SpecimenHero 都踩过）。

在 `src/static/styles/global.css` 基础重置区**显式列举元素**补上：

```css
view, text, image, scroll-view, swiper, swiper-item, button, input, textarea,
label, navigator, icon, progress, ::before, ::after { box-sizing: border-box; }
```

**不能写裸 `*`**：weapp-tailwindcss 会把 `*` 收窄成 `view,text,:before,:after`，
漏掉 `scroll-view`（VirtualGrid 根），溢出依旧。H5 端这条与 preflight 重复、无害，
让两端盒模型一致；box-border / box-content 工具类特异性更高，仍可覆盖。

### WXSS 不支持 `:hover`：小心规则被剔成空块

WXSS 是触摸端样式，**不支持 `:hover` 伪类**（也不支持只在桌面有意义的若干伪类）。
编译器遇到不支持的规则会**静默整条剔除**——若某 `@media` 块里只剩 `:hover` 规则，
剔除后变成空的 `@media (…){}`，WXSS 解析器对空块报 `unexpected token '}'`，整个 wxss
编译失败。`PanelActions.vue` 就因此挂过：一个只含 `:hover` 的 640px 媒体块。

- 规避：小程序样式不写 `:hover`，按压反馈用 `:active`（WXSS 支持）；不留空 `@media`
  或空规则块。平台坑点汇总见 [mp-weixin-pitfalls.md](mp-weixin-pitfalls.md)。

## 适配四：构建产物瘦身（只动 dist，不碰 src）

微信限制：**单个主包/分包 ≤ 2MB，整包 ≤ 30MB**（见微信「分包加载」文档）。

前端图片（属性贴纸、招式分类、作品徽章、栏目 / 功能图标、蛋组图标、默认占位图）
已**全部移出安装包**：源目录 `cdn-img/**`，运行时由资产域 `/app/img/**` 下发
（`appImage()` 拼绝对 URL）。因此主包体积较外置前下降约 1.5 MB，属性贴纸的全部
尺寸（s/m/l）也不再影响小程序体积；`scripts/slim-mp-weixin.mjs` 的产物裁剪随之退役。

小程序后台的合法域名收敛为**一个资产域**（`request` + `downloadFile`），API 域单独保留；
`<image>` 只能绝对地址，`VITE_ASSET_BASE_URL` 在真机调试时要指向手机可访问的主机
（局域网 IP 或线上资产域），相对路径会落回包内并 404。

当前发布产物实测 **1,140,860 字节（约 1.09 MiB）**，主包达标（2026-11，图片外置后）。
后续改资源结构时请重新实测并更新此处数字。
注意别用 `du -sh` 判断（小文件按 4K 块对齐会严重虚高，曾显示 4.1M），
用 `find . -type f -printf '%s\n' | awk '{s+=$1}END{print s}'` 算真实字节。

## 适配五：tab 保活（路径 B）与首页虚拟列表残留限制

### tab 切换：原生 tabBar 保活 + 自定义胶囊（路径 B）

原先底部胶囊内部用 `uni.reLaunch`，每次切 tab 都销毁重建页面 → 切回加载久、回顶端。
现采用**路径 B**，把保活交给平台、视觉仍完全自定义：

- `pages.json` 顶层声明原生 `tabBar`（**不设 `custom`**；list 只填 pagePath + text、
  不填图标）；
- 每个 tab 页 onShow 经 `composables/useHideNativeTabBar` 调 `uni.hideTabBar()`
  隐藏原生条（`index.vue` 与 `TabPageShell.vue` 各接入一次）；
- 自定义胶囊 `components/TabBar.vue` 作为普通 SFC 仍放在各 tab 页，内部
  `reLaunch → switchTab`。tab 页只创建一次、切走 onHide、切回 onShow。
- 指向 tab 的跳转统一走 `utils/navigation` 的 `navigateToAuto`（tab → switchTab，
  否则 navigateTo）；`detail` 子页不再挂胶囊。

为什么不用微信原生 `custom-tab-bar`：那目录是原生 wxml（uni-app 原样拷贝、不编译
Vue），且 H5 不认 `custom:true`，会被迫维护两套实现。路径 B 的胶囊在两端是同一个
SFC、无需条件编译。

指示器动画：4 个 TabBar 是各页独立实例。`TabBar` 把「来源格 → 本页格」滑动抽成
`playEnterAnimation`，在 onMounted（首次）与 onShow（保活后切回）各播一次；来源格
由切换前写入的 storage 记录。

### VirtualGrid 已适配跨端 scroll-view

`components/dex/VirtualGrid.vue` 根元素已由 `<view>` 改为 `<scroll-view scroll-y>`，
几何用 `uni.getSystemInfoSync`（首帧估算）+ `createSelectorQuery`（实测校准），
因此微信端不再降级全量渲染，滚动时窗口正常更新（原先普通 view 无 `bindscroll`，
首屏之后不加载新卡片）。实现细节见 `docs/ui/virtual-list.md`「跨端」。

## 发布 checklist

> 正式发布流程（资源先行、包内 / 包外边界、上传审核、回滚）见
> [operations/release-mp-app.md](../operations/release-mp-app.md)。下面是构建侧要点。

1. 在 `src/manifest.json` 的 `mp-weixin.appid` 填真实 appid —— 留空时产物
   `project.config.json` 会被置成占位 `touristappid`，无法真机预览/上传。
2. `pnpm type-check` 0 error、`pnpm test` 全绿。
3. `pnpm build:mp-weixin` 成功（图片外置后已无 slim 裁剪步骤）。
4. 微信开发者工具导入 `dist/build/mp-weixin`，真机预览后点「上传」，再到
   小程序管理后台提交审核。上传/审核必须用你的账号在开发者工具里操作，无法无头完成。
