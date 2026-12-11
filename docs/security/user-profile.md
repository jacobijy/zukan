# 用户显示昵称（Profile）

登录用户在社区里被看到的名字，对应后端 `users.display_name`。本文讲**前端如何拿到、缓存、修改**它。
服务端原始契约见 zukan-server 仓 `docs/auth-api.md`（§2 登录、§5 修改昵称、§6 第三方登录）。

> 普通 JSON 字段，**不涉及 DEK / 加密**。会话与 401 恢复见
> [./auth-session.md](./auth-session.md)；社区侧的展示口径见
> [../data/team-community.md](../data/team-community.md)。

## 一句话结论

**没有资料读取端点。** 昵称随登录响应一起下发，前端与 token 同处落盘；改昵称用
`PUT /auth/profile`，成功后用返回值覆盖本地缓存。

## 生效展示名

服务端各处返回的 `display_name` 都是**生效展示名**，不是数据库原始值：

```
自定义昵称（trim 后非空）  ──▶  用它
        空                    ──▶  登录用户名
        都为空                ──▶  "匿名"
```

所以前端**不需要自己做回落**，也不必缓存用户名：登录响应里拿到的 `display_name`
就是此刻公开页会显示的那个名字。密码注册且从未设置过昵称的用户，这个值等于其用户名。

## 契约

| 方法/路径 | 用途 | 鉴权 | 成功 |
|---|---|---|---|
| `POST /auth/login` | 密码登录 | 无 | 200 `{ access_token, refresh_token, token_type, display_name }` |
| `POST /auth/weixin` `/apple` `/platform` | 第三方登录（自动建号） | 无 | 200 同上 + `new_user`、`display_name` |
| `PUT /auth/profile` | 修改昵称 | Bearer | 200 `{ display_name }` |

`PUT /auth/profile` 请求体只有一个字段：

```jsonc
{ "display_name": "真嗣" }
```

校验（服务端）：trim 后非空、**最多 24 个 Unicode 字符**（中文/emoji 按码点计）、
不含控制字符（换行、制表）。失败返回 400，原昵称不变。

| 状态 | `code` | 场景 |
|---|---|---|
| 400 | `INVALID_INPUT` | 空 / 全空白 / 超长 / 含控制字符 |
| 401 | `UNAUTHENTICATED` | 无 token / token 失效 → 走现有 401 恢复 |

错误体仍是 `{ "error": "<中文提示>", "code": "<机器可读码>" }`；**按 `code` 分支，不要匹配 `error` 文案**。

## 前端要做的事

- **落盘**：`login` 与三种第三方登录成功后，把响应里的 `display_name` 存起来（与
  `zukan_token` / `zukan_refresh_token` 同级即可）。现有 `src/services/session/token.ts`
  只管 token，昵称建议单开一个键，避免把「会话凭证」与「展示资料」混在一处。
- **清理**：登出时一起清掉。注意**不要**塞进 `clearSession()` 内部 —— 那会牵动
  `token → key` 的依赖反转链（见 [./auth-session.md](./auth-session.md) 的循环依赖一节），
  放在登出路径里与 `clearSpriteCache()` 并列调用即可。
- **修改后覆盖**：`PUT /auth/profile` 返回的就是新值，直接写回缓存，不要再发请求确认。
- **编辑框预填**：用缓存的 `display_name` 预填（它是生效值，可能等于用户名）。
  提交前不必自行 trim，服务端会 trim。
- **长度提示**：前端可以先给 24 字符的输入限制改善体验，但**服务端校验是权威**；
  按码点计数（`[...str].length`），不要用 `.length`（emoji 代理对会被多算）。

## 行为边界

- **不要求唯一**：允许重名。需要区分同人不同号时，用社区响应里稳定的 `author.id`
  （例如昵称 + 短 id），不要靠名字判等。
- **不影响会话**：改昵称不动失效游标，现有 access / refresh token 继续可用，无需重新登录。
- **历史内容自动跟随**：广场列表、队伍详情、评论的作者名都是服务端查询时实时
  `JOIN users` 读出来的，改完立即生效，不需要重新发布或刷新缓存。JSON API 一律
  `no-store`，也不存在缓存脏读。
- **多端有滞后**：另一台设备要等**下次登录**才会拿到新昵称（没有读取端点）。昵称属
  非关键资料，接受这个滞后；若将来要求多端实时一致，后端再补 `GET /auth/me`。
- **第三方登录不会覆盖**：已有账号再次用微信 / Apple / 平台登录时，服务端不会拿上游
  昵称改写库里已有的值，用户自定义的昵称能保住。
- **不支持清空**：只能改成另一个非空昵称。
- **无频控**：目前没有限流（全站都没有）。

## 尚未落地

本页只描述后端已就绪的契约。前端侧的昵称存储键、资料页 UI 与编辑入口尚未实现，
在 zukan 仓另行落地。
