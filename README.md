# ProofMesh Web

ProofMesh 的独立浏览器前端。这是把 [ProofMesh Engine](https://github.com/zhu-chen/ProofMesh) 里**内嵌在 Python 服务端的整块前端**（`dashboard.py` 的 PAGE 模板、`dashboard.css`、`admin_view.py`、`github_view.py`、`tile_motion.py`）完整剥离出来，并用 **React 19 + TypeScript + Vite** 重写的版本。

- **完全前后端分离**：前端只依赖 REST/MCP 契约（见 [`REPORT.md`](REPORT.md) §5），不再由 Python 渲染任何 HTML。
- **样式零漂移**：`src/styles/dashboard.css`、`tile-motion.css` 与 Engine 逐字节一致，DOM id/class 契约保留，Metro UI 外观不变。
- **可独立运行**：自带 `mock/` 独立后端（内存实现全部接口），不装 Python 也能把四个视图和个人中心跑起来。

## 快速开始

```bash
npm install

# 终端 1：独立 mock 后端（http://127.0.0.1:8799）
npm run dev:mock

# 终端 2：前端开发服务器（http://localhost:4173，/api 等路径已代理到 mock）
npm run dev
```

打开 <http://localhost:4173/>：

| 链接 | 说明 |
| --- | --- |
| `http://localhost:4173/?token=dev-admin#live` | 管理员视角的集群概览（`?token=` 仅在 dev 生效） |
| `#workbench` | 任务工作台 |
| `#invite` / `/join#invite?code=…` | 成员接入与邀请兑换 |
| `#admin` | 管理员控制台 |
| `/account` | GitHub 个人中心 |

Mock 令牌：`dev-admin`（admin+planner）、`dev-planner`、`dev-prover`、`dev-verifier`。

连真实 Host（Vite 代理 `/api`、`/auth`、`/mcp`，浏览器视角仍是同源）：

`ash
# 本机 Engine
VITE_API_TARGET=http://127.0.0.1:8765 npm run dev

# 公共 dev Host（只读大屏可直接看；工作台/管理员需要该 Host 的成员令牌）
VITE_API_TARGET=http://106.55.18.79:8765 npm run dev -- --port 4173
`

> 该 dev Host 未实现 `GET /api/web/bootstrap`，前端会自动回退到公开快照与 `/api/models/tiers` 推导部署事实。

## 脚本

```bash
npm run build       # tsc --noEmit + vite build → dist/
npm run preview     # 预览构建产物（同样代理 /api）
npm test            # vitest：格式化、路由、分页、Markdown/LaTeX、API 客户端
npm run test:api    # node --test：mock 后端契约测试
npm run typecheck
```

## 目录

```text
index.html                   控制台入口（主题 cookie 引导，与 Engine 一致）
src/
  App.tsx                    路由表 + 控制台外壳（masthead / 导航 / 站点公告）
  api/
    config.ts                API 基址、令牌存储键、轮询与超时参数
    client.ts                ApiClient：Bearer、ETag/304、15s GET 超时、错误映射
    endpoints.ts             **全部** REST 端点与读写函数（唯一知道 URL 的地方）
    types.ts                 跨功能共享的响应类型
  core/
    session.tsx              凭据、bootstrap 特性开关、身份与角色、模型目录
    hooks.ts                 useQuery（轮询/中止/竞态防护）、useTick、useNow
    router.ts                #live/#workbench/#invite/#admin 解析与跳转
    ui.tsx                   Metro 弹窗（confirm/prompt）、toast、状态行
    markdown.ts              markdown-it + KaTeX（四种数学定界符）
    lean.ts / theme.ts / format.ts
  components/                 Tile、DataTable+Pager、LeanBlock、MarkdownEditor、icons…
  features/
    live/                    集群概览：KPI 磁贴、任务进度、观测表格、分级指南
    workbench/               任务工作台：节点树、租约、队列、公告、提案、合并证明…
    admin/                   管理员控制台
    join/                    成员接入、邀请与客户端命令
    account/                 个人中心（Shadow DOM 隔离的 Engine 样式）
  styles/dashboard.css       Engine 设计系统（逐字节复用）
mock/server.mjs              独立 Mock Host API（内存状态，可交互）
tests/                       单元测试 + mock 契约测试
```

## 与 Engine 的关系

| Engine 位置 | React 复用位置 |
| --- | --- |
| `dashboard.py` PAGE（HTML+内联 JS） | `src/App.tsx`、`src/features/**` |
| `dashboard.css` | `src/styles/dashboard.css`（逐字节复制） |
| `admin_view.py` PANEL/SCRIPT | `src/features/admin/**` |
| `github_view.py` ACCOUNT | `src/features/account/**`（Shadow DOM 隔离） |
| `tile_motion.py` STYLE | `src/styles/tile-motion.css`（逐字节复制） |
| `dashboard.join_prompt()` | `src/features/join/prompts.generated.ts` |
| `client_setup.invite_clients()` | `src/features/join/clients.generated.ts` |

派生文件已随仓库提交；从 Engine 重新导出这些产物的方法见 [`REPORT.md`](REPORT.md) §2.2。剥离时的原始快照与生成脚本不在仓库内（避免 4 MB 重复内容）。

## 许可

MIT（见 `LICENSE`）。图标来自 Microsoft Fluent UI System Icons 与 GitHub Octicons，均为 MIT。
