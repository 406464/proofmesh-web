/* Sub-tab 8: Offline Toolkit Catalog search (GET /api/toolkit/search, native Rust route #520). */

import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/api/client';
import { reads } from '@/api/endpoints';
import type { TaskDetail, ToolkitEntry, ToolkitSearchResponse } from '@/api/types';
import { CopyButton } from '@/components/CopyButton';
import { Badge, LeanCode } from '@/components/ui';
import { useQuery } from '@/core/hooks';
import { useSession } from '@/core/session';

export interface ToolkitSearchTabProps {
  task: TaskDetail;
}

interface SearchRequest {
  query: string;
  globalScope: boolean;
  onlyImportable: boolean;
  limit: number;
  offset: number;
  nonce: number;
}

function reuseModeMeta(mode?: string | null): { label: string; tone: 'skin' | 'pit' | 'muted' } {
  if (mode === 'direct_import') return { label: '可直接 import', tone: 'skin' };
  if (mode === 'barrier_warning') return { label: '障碍提示', tone: 'pit' };
  return { label: '参考 / 需核对导入', tone: 'muted' };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item)) : [];
}

function entrySnippet(entry: ToolkitEntry): string | null {
  for (const key of ['snippet', 'code', 'signature', 'example']) {
    const val = entry[key];
    if (typeof val === 'string' && val.trim()) return val;
  }
  return null;
}

export function ToolkitSearchTab({ task }: ToolkitSearchTabProps) {
  const { client, authEpoch } = useSession();

  const [queryInput, setQueryInput] = useState('');
  const [globalScope, setGlobalScope] = useState(false);
  const [onlyImportable, setOnlyImportable] = useState(true);
  const [limit, setLimit] = useState(10);
  const [request, setRequest] = useState<SearchRequest | null>(null);
  const [inputError, setInputError] = useState('');

  const queryKey = request
    ? `wb-toolkit:${authEpoch}:${request.globalScope ? 'global' : task.task_id}:${request.onlyImportable ? 1 : 0}:${request.limit}:${request.offset}:${request.query}:${request.nonce}`
    : null;

  const { data, error, loading } = useQuery<ToolkitSearchResponse>({
    key: queryKey,
    enabled: Boolean(request),
    fetcher: (signal) =>
      reads.toolkitSearch(
        client,
        {
          query: request!.query,
          task_id: request!.globalScope ? undefined : task.task_id,
          only_importable: request!.onlyImportable,
          limit: request!.limit,
          offset: request!.offset,
        },
        signal,
      ),
  });

  const runSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = queryInput.trim();
    if (!trimmed) {
      setInputError('请输入关键词（如 prime、goldbach、Finset 等）');
      return;
    }
    setInputError('');
    setRequest((prev) => ({
      query: trimmed,
      globalScope,
      onlyImportable,
      limit,
      offset: 0,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const goOffset = (nextOffset: number) => {
    if (!request) return;
    setRequest({
      ...request,
      offset: Math.max(0, nextOffset),
      nonce: request.nonce + 1,
    });
  };

  const unavailableHint =
    data && !data.available && typeof (data as unknown as Record<string, unknown>).hint === 'string'
      ? String((data as unknown as Record<string, unknown>).hint)
      : null;

  return (
    <div className="stack">
      <section className="card stack" aria-label="工具库检索表单">
        <div className="section-head">
          <div>
            <h2>工具库检索（Toolkit Catalog）</h2>
            <p className="hint">检索离线 Mathlib / ProofMesh 已验证引理工具集与已知障碍提示。</p>
          </div>
        </div>

        <form className="stack" onSubmit={runSearch}>
          <div className="wb-filter-bar">
            <input
              type="search"
              className="input wb-search-input"
              placeholder="输入引理名、模块路径、符号或主题，例如 prime / goldbach…"
              aria-label="工具库关键词"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
            />
            <select
              className="select select-small"
              aria-label="每页结果数"
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
            >
              <option value={10}>10 条/页</option>
              <option value={20}>20 条/页</option>
              <option value={50}>50 条/页</option>
            </select>
            <button type="submit" className="button button-small button-primary" disabled={loading}>
              {loading ? '检索中…' : '检索'}
            </button>
          </div>

          <div className="cluster" style={{ gap: 18 }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={onlyImportable}
                onChange={(event) => setOnlyImportable(event.target.checked)}
              />
              <span>
                {globalScope ? '仅显示包含导入模块的条目 (only_importable)' : '仅当前任务可导入 (only_importable)'}
              </span>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={globalScope}
                onChange={(event) => setGlobalScope(event.target.checked)}
              />
              <span>全局检索（不限定当前任务作用域）</span>
            </label>
          </div>

          {inputError ? (
            <p className="field-error" role="alert">
              {inputError}
            </p>
          ) : null}
        </form>
      </section>

      {error ? (
        <section className="card empty-state" role="alert">
          <p>工具库检索失败：{errorMessage(error)}</p>
        </section>
      ) : !request ? (
        <section className="card empty">
          <p>输入关键词并点击「检索」，查找可直接 import 的 Mathlib / ProofMesh 模块与符号。</p>
        </section>
      ) : loading && !data ? (
        <section className="card skeleton-card" aria-busy="true" />
      ) : data && !data.available ? (
        <section className="card wb-callout" role="status" aria-label="工具库不可用">
          <strong>当前 Host 未启用离线工具库目录</strong>
          <p className="hint">
            {unavailableHint || 'Host 返回 available=false，当前环境未配置离线 Toolkit 快照，可继续直接编写或通过草稿验证检查导入。'}
          </p>
        </section>
      ) : data ? (
        <section className="card stack" aria-label="工具库检索结果">
          <div className="wb-toolkit-meta">
            <div className="cluster" style={{ gap: 8 }}>
              <span className="hint">
                关键词 <strong className="wb-mono">{request.query}</strong> · 作用域：
                {data.task_id ? `任务 ${data.task_id}` : '全局'} · 本页 {data.entries.length} 条
              </span>
              {data.lean_toolchain ? <Badge tone="muted">{data.lean_toolchain}</Badge> : null}
              {data.revision ? <Badge tone="muted">rev {data.revision.slice(0, 8)}</Badge> : null}
            </div>
            {data.catalog_policy ? <p className="hint">{data.catalog_policy}</p> : null}
          </div>

          {data.entries.length === 0 ? (
            <div className="empty">没有匹配的工具库条目，请尝试更换关键词或取消「仅当前任务可导入」勾选。</div>
          ) : (
            <div className="stack" data-gap="sm" role="list" aria-label="工具库条目列表">
              {data.entries.map((entry) => {
                const reuse = reuseModeMeta(entry.reuse_mode);
                const symbols = [
                  ...stringList(entry.symbols),
                  ...stringList(entry.toolkit_symbols),
                ];
                const title = typeof entry.title === 'string' ? entry.title : null;
                const barrier = typeof entry.quantitative_barrier === 'string' ? entry.quantitative_barrier : null;
                const layer = typeof entry.layer === 'string' ? entry.layer : null;
                const domain = typeof entry.domain === 'string' ? entry.domain : null;
                const snippet = entrySnippet(entry);
                const importStmt = entry.import ? `import ${entry.import}` : null;

                return (
                  <article key={entry.id} className="wb-subcard stack" data-gap="sm" role="listitem">
                    <div className="cluster" style={{ justifyContent: 'space-between' }}>
                      <div className="cluster" style={{ gap: 6 }}>
                        <strong className="wb-mono">{entry.id}</strong>
                        <Badge tone={entry.kind === 'barrier' ? 'pit' : 'flesh'}>
                          {entry.kind === 'barrier' ? '障碍提示' : entry.kind}
                        </Badge>
                        {entry.stage ? <Badge tone="muted">{entry.stage}</Badge> : null}
                        {layer ? <span className="wb-chip wb-mono">{layer}</span> : null}
                        {domain ? <span className="wb-chip">{domain}</span> : null}
                      </div>
                      <div className="cluster" style={{ gap: 6 }}>
                        <Badge tone={reuse.tone}>{reuse.label}</Badge>
                        {entry.importable_in_task === true ? <Badge tone="skin">当前任务可导入</Badge> : null}
                        {entry.importable_in_task === false ? <Badge tone="muted">不在白名单</Badge> : null}
                        {entry.verifier_ready === true ? <Badge tone="skin">验证节点就绪</Badge> : null}
                      </div>
                    </div>

                    {title ? <p className="wb-toolkit-title">{title}</p> : null}
                    <p className="wb-note-body">{entry.summary}</p>
                    {barrier ? <p className="hint">定量障碍：{barrier}</p> : null}

                    {importStmt ? (
                      <div className="wb-import-bar">
                        <code className="wb-mono">{importStmt}</code>
                        <CopyButton text={importStmt} label="导入语句" />
                      </div>
                    ) : null}

                    {symbols.length > 0 ? (
                      <div className="wb-symbols-row">
                        <div className="cluster" style={{ gap: 6 }}>
                          {symbols.map((sym) => (
                            <code key={sym} className="wb-chip wb-mono">
                              {sym}
                            </code>
                          ))}
                        </div>
                        <CopyButton text={symbols.join('\n')} label="符号列表" />
                      </div>
                    ) : null}

                    {snippet ? <LeanCode code={snippet} title={`${entry.id} · 片段`} maxHeight={180} /> : null}
                  </article>
                );
              })}
            </div>
          )}

          {(request.offset > 0 || data.next_offset !== null) ? (
            <nav className="pager" aria-label="工具库分页">
              <span className="pager-status">
                偏移 {request.offset} · 本页 {data.entries.length} 条
              </span>
              <div className="pager-controls">
                <button
                  type="button"
                  className="button button-small button-quiet"
                  disabled={request.offset <= 0 || loading}
                  onClick={() => goOffset(Math.max(0, request.offset - request.limit))}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="button button-small button-quiet"
                  disabled={data.next_offset === null || loading}
                  onClick={() => {
                    if (data.next_offset !== null) goOffset(data.next_offset);
                  }}
                >
                  下一页
                </button>
              </div>
            </nav>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
