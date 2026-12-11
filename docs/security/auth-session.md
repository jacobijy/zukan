# 认证与会话

`src/services/session/` 管 DEK 的获取、401/403 恢复、登录弹层去重。
加密格式本身见 [./encryption-pipeline.md](./encryption-pipeline.md)。
登录入口的第三方方式及登录后的绑定管理走 platform 体系；分渠道构建的入口配置见
[./channel-login-build.md](./channel-login-build.md)。

## `getKey()` 是唯一入口

全 app 拿 DEK 只通过 `src/services/session/key.ts::getKey()`。调用点共 3 类
（`boot.ts`、`resourceManager`、加密图片引擎 `imageCache`——后者同时服务 sprite、道具图标与对战图标）。

`/api/v1/zukan/key` 是**公开端点**：匿名请求即可拿到 DEK（游客也能看加密图片），
本地有 access token 时会附带 Bearer。因此下面的 401 恢复只在「带了失效 token」时触发。

职责：
- **内存缓存 + 并发去重**：`keyCache` 命中直接返回；并发调用共享同一个 `keyPromise`。
- **401 恢复集中在这里**，不散在调用点（否则同样分支重复 6 遍且容易漏）。
- `clearKeyCache()` 在登出 / DEK 轮换路径调用。

### 401 恢复决策树

```
401 UNAUTHENTICATED
  ├─ 本地有 refresh token → authApi.refresh() → 重试一次 fetchKey
  │    └─ refresh 也失败 → clearSession() → 弹登录层
  └─ 无 refresh token     → 弹登录层 → 登录成功后重试
```

- 是否「未认证」优先信服务端下发的 `code === 'UNAUTHENTICATED'`，回退裸 401（兼容旧后端）。
- refresh 本身并发去重（`refreshPromise`），6 个调用点并发只打一次 `/auth/refresh`。
- 用户关闭登录层抛 `LoginDismissedError`，调用方**静默降级**（不重试、不报错）。

### 启动时提前续期：`ensureFreshSession()`

浏览器刷新后 access 往往已过期（后端 access TTL 15 分钟）。收藏、队伍、模板列表在打
取数请求前先调 `ensureFreshSession()`：

- 解 JWT 的 `exp`（`utils/jwt.ts`，**不验签**，仅本地判断）；剩余 > 60s 直接放行，不产生请求；
- 已过期 / 快过期 → 先 `/auth/refresh`（与 401 恢复共用同一份并发去重），成功后再拉数据；
- refresh 失败 → `clearSession()`，列表转登录引导。

这样 Network 里不会先出现一次必 401 的 `/favorites`（或 teams / templates）再重试。
401 自动恢复仍然保留，覆盖「用着用着过期」等场景。

## `authGate` 是模块级单例

`authGate.ts` 负责登录弹层去重 —— 3 个 getKey 调用点不会各开一个弹窗。

它**故意不是 Pinia store**：store 会依赖 session，反过来 session 又要触发 store 动作，
形成 `store ⇄ session` 循环依赖。模块单例没有这个问题。

## 写操作登录闸门：`confirmLogin()`

`getKey()` 内部的 `requireLogin()` 是**一点就弹登录框**（用于资源解密等被动 401 恢复）。
用户**主动触发的写操作**（收藏、保存 / 删除队伍、保存 / 删除云端模板）不应一点就被打断，
统一走 `src/services/session/confirmLogin.ts` 的 `confirmLogin()`：

```
已登录                            → true（直接续跑原操作）
未登录 → uni.showModal「是否去登录」
          ├─ 取消               → false（调用方静默中止、不发请求）
          └─ 去登录 → authGate.requireLogin() 打开全局 LoginModal
                      ├─ 成功   → true（在同一动作内继续原写操作）
                      └─ 关闭   → false（LoginDismissedError，静默中止）
```

- 返回 boolean，`await` 后为 `true` 才继续；非取消类的意外错误向上抛。
- 确认框用原生 `uni.showModal`（H5 / 小程序 / App 一致），文案走 i18n
  （`auth.loginRequiredTitle` / `loginRequiredContent` / `goLogin`）。
- 弹的仍是同一个全局 `LoginModal`（`authGate.visible` 单例），因此**触发所在页面必须挂载
  `LoginModal`**，并把 `@success` 接到 `authGate.notifySuccess()`（index、mine、detail、
  teams 两页、templates 两页、community 详情页等均已挂）。
- 登录成功后的数据刷新：收藏由 `LoginModal` 统一 `loadFavorites(true)`（覆盖表单 / 注册 /
  第三方登录及所有挂载页）；teams / templates 各自在页面 `@success` 里 `load(true)`。

## 账号域内存重置

收藏、社区、队伍、模板都是**账号域数据**：登出或换账号后，内存里不能残留上一账号的内容。
重置入口是 `src/composables/useAccountScopedState.ts` 的 `resetAccountScopedState()`，
它清空以下 store（各 store 暴露 `resetAccountState()`）：

| store | 清空 | 保留 |
|-------|------|------|
| `teamCommunity` | 广场 hot/latest（items、游标、代数）、详情、详情错误、评论、发布状态与其 loading/error | 当前排序选择（界面偏好） |
| `teams` | 摘要、`listLoaded`、`needsLogin`、previews、编辑态（`currentId` / 草稿名 / 草稿 payload） | — |
| `templates` | 云端摘要、`needsLogin`、previews、编辑态 | **本机 `local-*` 草稿**（`drafts`，不随账号走） |

三个 store 各有一个非响应式 `accountEpoch`，重置时自增；所有账号域异步 loader
（列表 / 详情 / 评论 / 发布状态 / 预览预取）在发起前捕获 epoch、写回前比较，不一致即丢弃，
避免「换号前发出、换号后才返回」的响应污染新账号。

**调用点只有两处**，新增登录入口时必须同步补上：

1. `useLogout()`：清会话、sprite / 道具图 Blob URL 与收藏后调用；
2. `LoginModal.reportSuccess()`：登录 / 注册 / 第三方 / 微信一键登录的统一成功出口，
   **必须早于 `loadFavorites(true)`** —— 否则新账号的收藏会被旧账号数据覆盖，
   游客期间缓存的社区详情也会带着旧 `viewer` 进入新账号。

不在 `clearSession()` 里做：session 层反向依赖 store 会形成 `store ⇄ session` 环；
也不在 store 内订阅 `sessionChange`（模块级单例通知时没有活动 Pinia 实例）。

## 循环依赖防护

曾经的环：

```
session/key → api/zukanKey → session/token → session/key
```

- 闭合回边是 `token → key`：`clearSession()` 为了顺带清 DEK，反向 import 了
  上层的 `clearKeyCache`。
- **断法是依赖反转（注入回调），不是动态 import**：`token.ts` 暴露
  `onSessionClear(hook)`，`key.ts` 在模块加载时把 `clearKeyCache` 注册进去；
  `clearSession()` 改为遍历触发这些钩子。依赖方向回到 `key → token`，回边消失。
  小程序端动态 `import()` 会被错编成 `await "字符串"`，本来也不能用来断环。
- 钩子是惰性注册的，但安全：钩子存在 ⇔ key 模块已被加载 ⇔ 可能存在 DEK 缓存。
  若 key 从没被 import，`keyCache` 本就是 null，漏清也无物可清。
- `key.ts` **静态** import `api/auth.ts` 与 `api/zukanKey.ts`：auth 只依赖 `http`
  与 `session/token`，不反向依赖 key，不构成 `session ⇄ api` 环；产物里无动态 import。
- `clearSpriteCache()` 与用户展示昵称 `clearDisplayName()` 在 `useLogout()` 的显式登出路径调用，
  **不在** `clearSession()` 内部 —— 前者避免 `session ⇄ resources` 成环，后者让 token 底层保持
  只管会话凭证。refresh 失败等被动清会话只清凭证，昵称缓存留到下次登录被覆盖
  （未登录时界面不展示昵称，不会串号）。
- `authGate` 是模块单例而非 Pinia store（见上）。

## `keyPromise` 清理的微任务陷阱

`keyPromise` 的清理必须挂在主链的 `.finally` 上，**不能**写成
`keyPromise.catch(() => { keyPromise = null })`：

`.catch` 返回一个新 promise，它的回调在微任务里才跑。这期间进来的并发调用者会看到并复用
那个**注定 reject** 的旧 promise，全部跟着失败。

`.finally` 挂在 `fetchWithRecovery().then(...)` 主链上，settle 时同步清空引用，没有空窗。

## token 与会话清理

- `token.ts`：access / refresh token 读写，`getRefreshToken()`、`clearSession()`。
- `clearSession()` 清会话凭证；**它不清 sprite 磁盘缓存**（密文没 DEK 解不开，不构成泄露，
  留着下次登录命中），那条由登出路径显式调 `clearSpriteCache()` 决策。
  见 [../caching/sprite-cache.md](../caching/sprite-cache.md)。
