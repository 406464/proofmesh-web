/* Shell quoting and command assembly for the join page.
 * Ported from the Engine's shellQuote / quoteArg / cmdQuote / inviteBaseUrl and
 * buildLegacyCommands().
 */

import type { ClientAdapter } from './types';

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\"'\"'")}'`;
}

export function quoteArg(value: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : shellQuote(value);
}

export function cmdQuote(value: string): string {
  if (value.includes('%')) {
    throw new Error('参数含 %，cmd.exe 会把它当作环境变量展开；请改用 PowerShell 或换一个不含 % 的路径');
  }
  return /^[A-Za-z0-9_@+=:,./\\-]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`;
}

export function inviteBaseUrl(value: string): string {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('请输入 HTTP(S) Host 基址，仅包含主机与部署路径');
  }
  return url.href.replace(/\/+$/, '');
}

const TOKEN_ENV_PLACEHOLDER = '__TOKEN_ENV__';
const HOST_PLACEHOLDER = '__HOST__';

/** Engine WORKER_COMMAND template (dashboard.py), with env/host substituted. */
export const WORKER_COMMAND_TEMPLATE = `: "\${__TOKEN_ENV__:?请在运行 Worker 的 Linux 环境设置 __TOKEN_ENV__}" &&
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
PROOFMESH_TOKEN="$__TOKEN_ENV__" python3 -m proofmesh.cli verifier-worker --config "$worker_dir/verifier.json" --url __HOST__`;

export interface CommandInputs {
  base: string;
  mcp: string;
  usingInvite: boolean;
  member: string;
  model: string;
  task: string;
  client: string;
  spec: ClientAdapter | undefined;
  verifier: boolean;
  participant: boolean;
  participantTools: boolean;
  onlyOwn: boolean;
  installCommand: string;
  attachSlot: string;
  admission?: string | null;
  redeemedMember?: string | null;
}

export interface CommandOutputs {
  joinCommand: string;
  windowsCommand: string;
  clientConfig: string;
  clientConfigPath: string;
  provideCommand: string;
  provideHelp: string;
  manualTokenNoteHidden: boolean;
  attachFieldHidden: boolean;
}

export function buildLegacyCommands({
  base,
  mcp,
  usingInvite,
  member,
  model,
  task,
  client,
  spec,
  verifier,
  participant,
  participantTools,
  onlyOwn,
  installCommand,
  attachSlot,
  admission,
  redeemedMember,
}: CommandInputs): CommandOutputs {
  const automatic = client === 'codex' || client === 'claude-code';
  const provideHelp = automatic
    ? '本机安装支持 provide 的 ProofMesh 并登录所选客户端后，用自己的成员令牌运行此命令。保持进程在线，网页调整数量后会自动生效。'
    : attachSlot
      ? '为每个已打开的客户端选一个启用的实例，将下方命令配置为它的 MCP stdio 服务。'
      : '先启用一个实例，再配置客户端。';
  const providerArgs = automatic
    ? ['proofmesh', 'provide', '--url', base, '--client', client, '--model', model, ...(task ? ['--task', task] : [])]
    : ['proofmesh-mcp-stdio', '--url', mcp, '--agent-slot', attachSlot || '1'];
  const isWindows = /Win/i.test(navigator.platform);
  const provideCommand =
    automatic || attachSlot
      ? providerArgs.map(isWindows ? cmdQuote : quoteArg).join(' ')
      : '';

  const managedVerifier = Boolean(
    verifier && usingInvite && admission && redeemedMember === member && !onlyOwn,
  );
  const commands: string[] = [];
  const launch: string[] = [];
  let clientConfig = '';
  let clientConfigPath = '';

  if (participant) {
    commands.push('workspace=$(mktemp -d /tmp/proofmesh-sandbox.XXXXXXXX) && cd "$workspace"');
  }
  const needsProxy = Boolean(participant && spec && spec.transport === 'stdio');
  const install = installCommand;
  if (needsProxy && managedVerifier) {
    commands.push(`{ command -v proofmesh-mcp-stdio >/dev/null 2>&1 || ${install}; }`);
  } else if (needsProxy || (verifier && !managedVerifier)) {
    commands.push(install);
  }
  if (participant && spec) {
    if (spec.kind === 'command') {
      commands.push((spec.argv || []).map((part) => quoteArg(part.replaceAll('__URL__', mcp))).join(' '));
    } else {
      clientConfig = (spec.snippet || '').replaceAll('__URL__', mcp);
      clientConfigPath = spec.path;
    }
  }

  let windowsCommand = needsProxy ? install.replace(/^python3 /, 'python ') : '';
  if (participant && spec && spec.kind === 'command') {
    try {
      const registration = (spec.argv || []).map((part) => cmdQuote(part.replaceAll('__URL__', mcp))).join(' ');
      windowsCommand = [windowsCommand, registration].filter(Boolean).join(' && ');
    } catch (error) {
      windowsCommand = `# ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (participantTools && client === 'claude-code') {
    launch.push(
      'claude --disallowedTools "Bash,Edit,Write,MultiEdit,NotebookEdit,Read,Glob,Grep,WebFetch,WebSearch" --allowedTools "mcp__proofmesh__*"',
    );
  }
  if (participantTools && client === 'codex') {
    launch.push(
      'env -i HOME="$HOME" PATH="$PATH" TERM="$TERM" PROOFMESH_TOKEN="$PROOFMESH_TOKEN" codex --sandbox read-only --disable shell_tool --disable unified_exec',
    );
  }

  const tokenEnv = usingInvite ? 'PROOFMESH_INVITE_TOKEN' : 'PROOFMESH_TOKEN';
  let workerCommand = '';
  if (managedVerifier) {
    workerCommand =
      `: "\${${tokenEnv}:?请在运行 Worker 的 Linux 环境设置 ${tokenEnv}}" &&\n` +
      `PROOFMESH_TOKEN="$${tokenEnv}" proofmesh verifier-worker --no-auto-discover --url ${shellQuote(base)} --admission auto`;
  } else if (verifier) {
    workerCommand =
      WORKER_COMMAND_TEMPLATE.replaceAll(TOKEN_ENV_PLACEHOLDER, tokenEnv).replace(
        HOST_PLACEHOLDER,
        shellQuote(base),
      ) + (onlyOwn ? ' --only-own' : '');
  }

  const setup = [...commands, ...launch].join(' &&\n');
  const joinCommand = [
    participant
      ? '# 下面只把工作目录切到新建的空目录（mktemp -d），不是进程级沙箱：不限制文件读写、网络或子进程。\n' +
        '# 只有 codex 与 claude-code 的启动参数带工具限制，其余客户端没有任何工具限制，请自行在客户端内收紧权限。\n' +
        '# 请勿在含 SSH 密钥、.git 或其他秘密的目录运行；该目录不会自动清理，用完请自行删除。'
      : '',
    setup,
    managedVerifier
      ? `# Worker 使用 Linux/WSL 终端中 Host 提供的 ProofMesh 版本，并设置 ${tokenEnv}`
      : workerCommand
        ? `# 在运行 Worker 的 Linux/WSL 终端设置 ${tokenEnv} 后执行`
        : '',
    workerCommand,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    joinCommand,
    windowsCommand,
    clientConfig,
    clientConfigPath: clientConfig
      ? `把下面的内容合并进 ${clientConfigPath}（${spec?.scope === 'project' ? '项目级' : '用户级'}）${
          spec?.path_note ? `；${spec.path_note}` : ''
        }，不要粘贴进终端。`
      : '',
    provideCommand,
    provideHelp,
    manualTokenNoteHidden: false,
    attachFieldHidden: automatic,
  };
}
