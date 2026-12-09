# ProofMesh Web

ProofMesh 的独立浏览器前端仓库，承接自 [ProofMesh Engine](https://github.com/ProofMesh-org/ProofMesh)（基线 `43385e7`，对应 [PM-SPLIT-5 #276](https://github.com/ProofMesh-org/ProofMesh/issues/276)）。

包含实时大屏（`#live`）、任务工作台（`#workbench`）、成员接入向导（`#invite` / `/join`）、管理员控制台（`#admin`）、GitHub 个人中心（`GET /auth/github/account`），以及本地打包的 KaTeX / markdown-it 静态资源与许可文件。

## 特性与设计

- **零第三方运行时构建依赖**：仅需 Node.js `>= 20` 即可产出独立静态制品 `dist/` 与完整性清单 `dist/manifest.json`，支持同域原子切换与秒级回滚（不涉及数据库变更）。
- **严格对齐 Windows 8 / 8.1 Metro UI（保留 Goldbach Research 配色）**：完整保留原有日/夜双主题配色变量，统一严格执行 `0px` 直角几何（仅保留 Metro 经典圆形返回钮与环形占比图）、无投影/无模糊扁平表面、2px 控件边框、4px 强调条、等宽数字（`tabular-nums`）与 Live Tile 动效。
- **长列表分页与关键词检索（[#264](https://github.com/ProofMesh-org/ProofMesh/issues/264)）**：
  - 任务进度（`#live-tasks`）支持按 `task_id` / `module_name` / `owner_planner` 实时关键词搜索（输入或切换筛选自动回到第 1 页）与客户端分页（默认 12 项/页，支持 `12 / 24 / 48`），从工作台返回时自动定位到对应任务页码。
  - 通用表格（`drawTable`、`renderMembers`、`#queue`、`#runs`、`#workers`）统一接入 Metro `<nav class="pager">` 分页控件（默认 15 项/页，支持 `15 / 30 / 50`），小数据集自动隐藏，并挂载在 `.table-wrap` 与 `.scroll-rail` / `.scroll-hint` 之后以保持兄弟节点顺序不变。

## 目录结构

```text
src/
  index.html                 # 主控制台 SPA（/, /live, /status, /admin, /join/form）
  account.html               # GitHub 个人中心（GET /auth/github/account）
  join.html                  # Agent / 浏览器友好的接入引导页（GET /join）
  styles/
    tile-motion.css          # Start 屏幕入场与 Live Tile 翻页动效
    dashboard.css            # 主控制台样式（Goldbach 配色）
    account.css              # 个人中心样式（Goldbach 配色）
    metro-strict.css         # 严格 Metro UI 几何、控件与分页栏样式层
  scripts/
    templates.js             # 安装命令、Worker 命令与提示词模板
    runtime-config.js        # Host 运行时契约探测（/auth/github/session, /api/health）
    pagination.js            # 统一分页与锚点定位模块（#264）
    dashboard.js             # 主控制台交互逻辑
    account.js               # 个人中心交互逻辑
  data/
    clients.json             # 客户端适配目录
    models.json              # 模型分级目录（运行时同步 /api/models/tiers）
public/static/workbench/     # KaTeX、markdown-it 及其字体与 LICENSE
scripts/
  build.mjs                  # 构建静态制品至 dist/
  dev-server.mjs             # 本地静态服务 + 同域 Host 反向代理
deploy/
  nginx.conf.example         # 同域按路由迁移与回滚示例配置
tests/
  run-tests.mjs              # 构建、语法、分页/搜索（#264）、Metro CSS 与路由契约自动化测试
```

## 快速开始

```bash
# 1. 构建静态制品（输出到 dist/）
npm run build

# 2. 运行自动化测试
npm test

# 3. 本地开发预览（将 /api/*、/mcp、/auth/github/* 等代理到运行中的 Host）
npm run dev -- --port 4173 --host-url http://127.0.0.1:8765
```

## 同域部署与回滚

参考 [`deploy/nginx.conf.example`](deploy/nginx.conf.example)：

- 静态页面路由由 `proofmesh-web/dist` 直接提供：`/`、`/live`、`/status`、`/admin`、`/join/form`、`/join`、`GET /auth/github/account`、`/assets/*`、`/static/workbench/*`。
- `POST /auth/github/account`、`/auth/github/start`、`/auth/github/callback`、`/auth/github/session`、`/auth/github/logout`、`/api/*`、`/mcp`、`/install.sh`、`/install.ps1`、`/client.pyz*` 继续透传至 ProofMesh Host。
- 将版本化目录软链到 `/srv/proofmesh-web/current` 即可按需原子切回上一版本制品。
