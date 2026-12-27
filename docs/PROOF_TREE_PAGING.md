# 单题证明树的读取与复测

[ProofMesh #1351](https://github.com/ProofMesh-org/ProofMesh/issues/1351) 只改变工作台默认「证明树」的读取范围。后端契约见配套 Host 提交的 `docs/INTERFACE_CONTRACT.md`。

- `/api/web/bootstrap` 明示 `task_tree_pages: true` 时，详情入口先读 `/api/tasks/{id}/tree`。根有子节点时，接着读 `/nodes?parent_node_id=…&limit=50`。切题器打开后才读目录。旧 Host 或本地 Mock 缺这个标志时沿用 `?include_proofs=0`。
- 页签和筛选器用全题 `counts`。进度按叶子数计算，派发数还会排除暂停的叶子。每个展开位置单独保存游标栈、当前页和折叠状态。共享节点可在不同父节点下出现，按节点 ID 做全题统计。
- 全题搜索和状态筛选由 Host 分页，搜索行显示主路径末段。显式选择和 `?node=…` 先读 `/nodes/{node}/path`，再按需获取单节点正文。选择不受当前页和筛选条件限制。路径由目标向上每次至多 50 行，「继续上溯」才请求下一段。
- 过期游标从当前范围第一页恢复，同时复核概览、受影响的父页及选中路径。用户主动刷新任务时重读当前展开的页。只有路径明确返回 404 才报告节点不存在或已剪枝。
- 冻结命题和共享代码在展开时读取。笔记、提案和草稿编辑器仍需完整节点目录，进入相应页签时读取 `?include_proofs=0`。合并证明页继续显式请求 `?include_proofs=1`，由 Host 控制源码可见性。

## 用两个本地构建测首屏

准备 PostgreSQL 16、Rust、Node.js 22+、Chromium 和两个各自独立的检出目录。使用 PR 所列的基线和候选提交。以下例子在同一个 Bash 会话中执行，要求本机 PG 已支持本地连接和建库。只使用为本轮新建的空库及随机生成的本地身份。两个构建使用不同的 Cargo 目标目录。

```bash
set -e
old_host=/path/to/baseline/ProofMesh
new_host=/path/to/candidate/ProofMesh
old_web=/path/to/baseline/proofmesh-web
new_web=/path/to/candidate/proofmesh-web
fixture="$new_host/rust/crates/pm-host/tests/fixtures/proof-tree-1351.sql"
tools="$(mktemp -d)"
export PGHOST=127.0.0.1 PGPORT=5432
export PROOFMESH_BENCH_TOKEN="Plan-$(openssl rand -hex 24)"
export PROOFMESH_RUST_MEMBER_TOKENS="Plan:$PROOFMESH_BENCH_TOKEN:planner"
export PROOFMESH_RUST_HOST_TOKEN="Host-$(openssl rand -hex 24)"
export PROOFMESH_CAPABILITIES=core PROOFMESH_RUST_BACKEND=lean
export PROOFMESH_RUST_GITHUB_LOGIN=1 PROOFMESH_RUST_BACKGROUND_TASKS=0

start_fixture_host() {
  local repo="$1" db="$2" port="$3" target="$tools/$2"
  createdb "$db"
  export PROOFMESH_DATABASE_URL="postgresql://$PGHOST:$PGPORT/$db"
  CARGO_TARGET_DIR="$target" cargo build --locked --release --manifest-path "$repo/rust/Cargo.toml" -p pm-host
  "$target/release/pm-host" --migrate
  psql -X -v ON_ERROR_STOP=1 -d "$db" -f "$fixture"
  PROOFMESH_RUST_BIND="127.0.0.1:$port" "$target/release/pm-host" &
}
start_fixture_host "$old_host" "proof_tree_old_$$" 18354
start_fixture_host "$new_host" "proof_tree_new_$$" 18355

start_fixture_web() {
  (cd "$1" && npm ci && npm run build)
  (cd "$1" && VITE_API_TARGET="http://127.0.0.1:$2" npm run preview -- --host 127.0.0.1 --port "$3" --strictPort) &
}
start_fixture_web "$old_web" 18354 14354
start_fixture_web "$new_web" 18355 14355
npm install --prefix "$tools" --no-save playwright-core@1.66.1
# 等两个 preview 都显示 ready 后执行
NODE_PATH="$tools/node_modules" CHROMIUM=/usr/bin/chromium \
  node "$new_web/scripts/measure_proof_tree.mjs" 14354 14355 5
```

脚本在回环地址给两端的 `/api/tasks` 系列响应加同样的 gzip 压缩，透传 Vite 和真实 Host 的数据，不访问生产。Chromium 每次使用独立上下文、1440 × 960 视口并关闭缓存，交替测两个版本。每行输出一次采样，末两行为各列中位数。

- `ms` 从导航起点算到第一条子节点 `b001` 按钮有布局、启用、中心能命中，再等一个动画帧。它是本地首屏可操作指标，受设备、CPU 和数据分布影响。
- 请求计数延长到网络空闲再等 750 ms，包含旧版自动读取根详情的请求。`total` 是同源请求总数，`api` 是 `/api/` 请求数，`tasks` 限定为 `/api/tasks` 及其子路径。
- `taskWire` 为 CDP `encodedDataLength` 合计，包含响应头。`taskEncoded` 和 `taskDecoded` 为 Resource Timing 压缩后与解压后响应正文大小，单位均为字节。`rows` 保留分请求明细。

## 交互复核

固定图有 8,462 个叶子，含已验证 8,306 个，另有 261 个内部节点和 1 个已剪枝节点。全题应显示 8,723 个可见节点，首屏有根和 50 个直接子节点。`OPEN` 为 155，排除暂停后待派发 154。

1. 根页依次显示 50、50、40 行。将 `b001` 翻到第 2 页，折叠后再展开。`b002` 的第 3 页能看到共享的 `leaf8461`，其主父为 `b061`。分别翻页，另一支保留页码。
2. `OPEN` 的第 4 页有 5 行，搜索 `DeepNeedle1351` 可命中 `leaf8462`。直接访问 `/workbench/T-1351?node=leaf8462`，两次上溯后应有 123 行主路径。点依赖 `leaf0001` 才加载它的验证正文。
3. 另建一份合成图。保留 `b002` 第 2 页，展开 `b005` 后通过本地 Planner 执行 `replan_node` 重开 `b005`。在原页点下一页，旧游标收到 409，父行变为待认领，计数同步变化，`b002` 不应重新请求。分别检查有效选择和已剪枝选择。
4. 交换两个 Web 构建的 Host 地址，确认旧客户端和旧 Host 下深链、单节点与合并证明仍能按权限读取。组件测试可用 `npm test -- tests/paged-proof-tree.test.tsx` 单跑，该组使用模拟响应。

## 自动回归

在 Host 仓库为隔离的 PostgreSQL 16 测试库设置 `PROOFMESH_DATABASE_URL`，再运行
`PROOFMESH_REQUIRE_PG_TEST=1 cargo test --locked --manifest-path rust/Cargo.toml -p pm-host --test proof_tree_pages`。
每个用例建立独立的临时 schema。大树用例直接读取上述 SQL 文件，核对跨页顺序、全题统计、共享叶子、搜索命中和三段祖先链。

上面的本地 Web 环境就绪后，可以复用 Playwright 和临时 Planner 凭据运行只读交互检查。

```bash
NODE_PATH="$tools/node_modules" CHROMIUM=/usr/bin/chromium \
  node "$new_web/scripts/check_proof_tree.mjs" 14355 planner
```

若测试 Host 还配置了临时 Prover，将 `PROOFMESH_BENCH_TOKEN` 换成该凭据并把末参数改为 `prover`，检查合并源码不可见。脚本仅允许访问所选回环端口的 GET 请求。它会先检查浏览、折叠、共享依赖、状态筛选、全题搜索与深链跳转期间没有读取全量摘要，再显式进入「合并证明」核对权限。
