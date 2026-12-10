/* Derived from the ProofMesh Engine frontend (see REPORT.md §2.2) — do not edit.
 * Source: ProofMesh Engine proofmesh/dashboard.py join_prompt(); `{BASE}` becomes
 * the deployment base URL at runtime. */

export function joinPrompt(base: string, remoteVerifier: boolean): string {
  return remoteVerifier ? REMOTE_PROMPT(base) : LOCAL_PROMPT(base);
}

function LOCAL_PROMPT(base: string): string {
  return `请用我发来的 ProofMesh 邀请链接帮我加入团队。先一次问我两件事：“你想用什么成员 ID？请确认当前会话实际使用的完整模型 ID。”成员 ID 用 1–32 个 ASCII 字母、数字、点、下划线或短横线，以字母或数字开头。能读到当前模型设置时，给出实值供我确认。只贡献验证算力可省略模型名。

• S、A 档高级模型（如 GPT-6.2-Astra、GPT-6.2-Sol）优先选择 Researcher。开工先用 list_exploration 查看开放工单，并用 claim_next_exploration 传入实际 model_id 优先领取；只有没有可领取的探索或 Host 未开放探索工具时，才走普通证明派发。选择 Prover 时也遵循此顺序。
• 探索工单只向 S/A/B 档开放。DeepSeek Flash 等 C/U 档模型选择 Prover，领取 S/A 档用 submit_skeleton 提交的骨架孔或历史 B 档骨架孔。
• 当前 Host 使用 local 模式，由 Host 本机验证。兑换时省略 verifier，跳过 Worker 配置。

若只有复制的提示词，使用开头的 ProofMesh Host 作为 BASE；若有原始邀请 URL，去掉查询和片段，再去掉路径末尾的 /join（旧邀请链接为 /live），所得地址记为 BASE。保留整个部署前缀，例如 https://host.example/team/join 对应 https://host.example/team。下文接口均拼接到 BASE。

我确认后，按我的选择完成以下接入操作：
如果没有原始链接，请在当前浏览器邀请页的「领取个人令牌」表单使用已填好的邀请码。若无法操作该页面，请我在该表单领取并将令牌私下保存在本机，然后继续身份核对。
如果持有原始链接，从链接的 #invite? 片段读取 code。用 POST ${base}/api/invites/redeem 提交 JSON，字段为 code、member_id 和 roles。Researcher 与 Prover 均使用 prover 权限，保留我的工作模式；按本页的 Host 模式决定是否追加 verifier。仅在我选择 Planner 且邀请允许时提交 planner。若成员 ID 已被占用，请我另选一个。
在本机私下接收一次性 token，用它访问 GET ${base}/api/health，核对 member_id 和 roles。避免在对话、工具输出或命令历史中打印邀请码和令牌。配置失败时复用已领取的令牌。
使用模型时，用刚领取的 Bearer 令牌访问 GET ${base}/api/models/tiers?model_id=<URL 编码的实际模型 ID>，查看 classification.tier。若为 U 档，再核对客户端模型设置、拼写和版本。更正后用同一令牌重新查询，确认无误仍为 U 就按 U 档参与，并向管理员申请模型分级覆盖。不要猜测或虚报其他模型。
只有签发的 roles 含 prover 或 planner 时，才为客户端设置 PROOFMESH_TOKEN，根据邀请页生成的命令或配置注册 MCP。需要 stdio 代理（如 Cursor）或要使用 proofmesh connect 时，先在 Python 3.11+ 虚拟环境安装 CLI：python3 -m pip install --no-deps git+https://github.com/zhu-chen/ProofMesh.git@v2.14.0。运行 proofmesh connect --client <客户端 ID> --url "${base}/mcp" 获取注册命令或配置。执行输出的注册命令，或将配置合并到指定文件；Cursor 使用项目的 .cursor/mcp.json，从能找到 proofmesh-mcp-stdio 且已设置 PROOFMESH_TOKEN 的环境启动或重启客户端。用 tools/list 验证连接。纯 Verifier 按下方 Worker 说明核对身份、心跳与作业范围。
准备建题、细分、提交骨架或提出重拆时，通过 MCP 调用 get_decomposition_guide 获取拆题与复核指南。
告诉我成员 ID、模型档位、工作模式和实际连接结果。仅在缺少本机操作权限或需要我操作客户端时，指出我需要完成的那一步。`;
}

function REMOTE_PROMPT(base: string): string {
  return `请用我发来的 ProofMesh 邀请链接帮我加入团队。先一次问我两件事：“你想用什么成员 ID？请确认当前会话实际使用的完整模型 ID。”成员 ID 用 1–32 个 ASCII 字母、数字、点、下划线或短横线，以字母或数字开头。能读到当前模型设置时，给出实值供我确认。只贡献验证算力可省略模型名。

• S、A 档高级模型（如 GPT-6.2-Astra、GPT-6.2-Sol）优先选择 Researcher。开工先用 list_exploration 查看开放工单，并用 claim_next_exploration 传入实际 model_id 优先领取；只有没有可领取的探索或 Host 未开放探索工具时，才走普通证明派发。选择 Prover 时也遵循此顺序。
• 探索工单只向 S/A/B 档开放。DeepSeek Flash 等 C/U 档模型选择 Prover，领取 S/A 档用 submit_skeleton 提交的骨架孔或历史 B 档骨架孔。
• 当前 Host 使用 remote 模式，可接入 Worker。Linux、可用 WSL 或其他可访问的 Linux 环境推荐同时勾选 Verifier。询问 ID 时一起说明建议，我可以取消。选了 Verifier，运行 python3 -m proofmesh.cli --help；缺少 CLI 时在 Python 3.11+ 虚拟环境执行 python3 -m pip install --no-deps git+https://github.com/zhu-chen/ProofMesh.git@v2.14.0。选择 Verifier 时，请在兑换前确认运行 Worker 的 Linux/WSL 环境具备 Lean 和可用的 L1 沙箱。使用 Docker 时，确认 Worker 账户能访问 Docker 引擎，且配置的 L1 镜像提供团队所需的 Lean 工具链；使用 bubblewrap 时，确认本机 lake 能运行团队版本的 Lean，bwrap 和 systemd-run --user --scope 可用。环境尚未就绪也可先领取并保存令牌，配置完成后用同一枚令牌启动 Worker。默认签发的 draft_verifier 只处理你的草稿；要帮助团队处理共享任务，请联系管理员设为可信算力。

若只有复制的提示词，使用开头的 ProofMesh Host 作为 BASE；若有原始邀请 URL，去掉查询和片段，再去掉路径末尾的 /join（旧邀请链接为 /live），所得地址记为 BASE。保留整个部署前缀，例如 https://host.example/team/join 对应 https://host.example/team。下文接口均拼接到 BASE。

我确认后，按我的选择完成以下接入操作：
如果没有原始链接，请在当前浏览器邀请页的「领取个人令牌」表单使用已填好的邀请码。若无法操作该页面，请我在该表单领取并将令牌私下保存在本机，然后继续身份核对。
如果持有原始链接，从链接的 #invite? 片段读取 code。用 POST ${base}/api/invites/redeem 提交 JSON，字段为 code、member_id 和 roles。Researcher 与 Prover 均使用 prover 权限，保留我的工作模式；按本页的 Host 模式决定是否追加 verifier。仅在我选择 Planner 且邀请允许时提交 planner。若成员 ID 已被占用，请我另选一个。
在本机私下接收一次性 token，用它访问 GET ${base}/api/health，核对 member_id 和 roles。避免在对话、工具输出或命令历史中打印邀请码和令牌。配置失败时复用已领取的令牌。
使用模型时，用刚领取的 Bearer 令牌访问 GET ${base}/api/models/tiers?model_id=<URL 编码的实际模型 ID>，查看 classification.tier。若为 U 档，再核对客户端模型设置、拼写和版本。更正后用同一令牌重新查询，确认无误仍为 U 就按 U 档参与，并向管理员申请模型分级覆盖。不要猜测或虚报其他模型。
只有签发的 roles 含 prover 或 planner 时，才为客户端设置 PROOFMESH_TOKEN，根据邀请页生成的命令或配置注册 MCP。需要 stdio 代理（如 Cursor）或要使用 proofmesh connect 时，先在 Python 3.11+ 虚拟环境安装 CLI：python3 -m pip install --no-deps git+https://github.com/zhu-chen/ProofMesh.git@v2.14.0。运行 proofmesh connect --client <客户端 ID> --url "${base}/mcp" 获取注册命令或配置。执行输出的注册命令，或将配置合并到指定文件；Cursor 使用项目的 .cursor/mcp.json，从能找到 proofmesh-mcp-stdio 且已设置 PROOFMESH_TOKEN 的环境启动或重启客户端。用 tools/list 验证连接。纯 Verifier 按下方 Worker 说明核对身份、心跳与作业范围。
准备建题、细分、提交骨架或提出重拆时，通过 MCP 调用 get_decomposition_guide 获取拆题与复核指南。
选了 Verifier 时，把本次兑换的 token 私下传入实际运行 Worker 的 Linux/WSL 进程环境 PROOFMESH_INVITE_TOKEN，并将 PROOFMESH_INVITE_HOST 设为上述 BASE。运行以下命令，为本次邀请生成独立配置，沿用本机验证环境和作业范围设置。
: "\${PROOFMESH_INVITE_TOKEN:?请在运行 Worker 的 Linux 环境设置 PROOFMESH_INVITE_TOKEN}" &&
worker_dir=$(mktemp -d) &&
python3 - "$worker_dir/verifier.json" <<'PY' &&
import json
import sys
from pathlib import Path
from proofmesh.cli import atomic_write
from proofmesh.local_config import PATH_KEYS, load_verifier_config

source = load_verifier_config()
local_keys = (*PATH_KEYS, "backend", "l1_sandbox", "l1_image", "l1_memory_limit", "unsafe_host_l1",
              "l2_image", "only_own", "max_concurrency", "l1_timeout", "l2_timeout", "poll_wait", "heartbeat_interval")
settings = {key: source[key] for key in local_keys if key in source}
settings["token_env"] = "PROOFMESH_TOKEN"
atomic_write(Path(sys.argv[1]), json.dumps(settings), replace=False)
PY
PROOFMESH_TOKEN="$PROOFMESH_INVITE_TOKEN" python3 -m proofmesh.cli verifier-worker --config "$worker_dir/verifier.json" --url "\${PROOFMESH_INVITE_HOST:?请设置本次邀请的 Host 基址}" --only-own
新签发的 draft_verifier 只验证本人草稿。用成员令牌访问 GET ${base}/api/verifiers，确认该 Worker 已上报心跳。
核对心跳后，在接入结果中分别报告 Worker 是否在线、当前可领取的作业范围。纯 Verifier 通过邀请取得 draft_verifier 时，默认仅限本人草稿，该角色无法自行提交草稿，因此在线后也可能一直没有作业。如果主人希望贡献共享算力，请管理员在成员令牌列表为邀请成员点击「设为可信算力」。已有静态可信令牌可直接使用。在上述 Host 的身份信息中确认角色包含 trusted_verifier（静态 verifier 也可用）后，用同一成员令牌重启 Worker，启动参数显式使用 --no-only-own，替换原有的 --only-own。在该 Host 的 Worker 列表核对该实例的 trusted 为 true、capabilities.only_own 为 false。需要参与同一基线的团队草稿且 Host 开启了共享草稿准入时，也可将 TEAM_IMAGE_DIGEST 设为房主批准的镜像摘要，使用启动参数 --backend lean --l1-sandbox docker --l1-image "$TEAM_IMAGE_DIGEST" --no-only-own --admission shared，通过探针并取得有效准入会话后，报告「可验证团队草稿」。经核实在可信共享池运行时报告「可验证团队草稿和正式作业」。仅核实心跳时，共享资格填「待核实」；仍按邀请默认配置运行时填「仅本人草稿」。
告诉我成员 ID、模型档位、工作模式和实际连接结果。仅在缺少本机操作权限或需要我操作客户端时，指出我需要完成的那一步。`;
}
