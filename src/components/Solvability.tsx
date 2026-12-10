/* 可解性摘要 — shared by the live task cards and the workbench panel.
 * Ported from the Engine's renderSolvability / solvabilityTitle.
 */

export interface SolvabilityModule {
  name: string;
  mounted: boolean;
  signature_index_ready: boolean;
}

export interface SolvabilityFailureHistory {
  latest_failure_class?: string | null;
  same_cause_failure_count?: number;
  known_missing_prerequisites?: Array<{ failure_class: string; count: number }>;
}

export interface SolvabilityInfo {
  ready?: boolean;
  open_nodes?: number;
  ready_open_nodes?: number;
  modules?: SolvabilityModule[];
  tags?: string[];
  failure_history?: SolvabilityFailureHistory | null;
}

export function solvabilityTitle(
  solvability: SolvabilityInfo | null | undefined,
  solvabilityTags: string[] | null | undefined = [],
): string {
  if (!solvability) return '';
  const tags = solvabilityTags && solvabilityTags.length ? solvabilityTags : solvability.tags;
  const modules = (solvability.modules || []).map(
    (module) =>
      `${module.name}: ${module.mounted ? 'mounted' : 'unmounted'}, signature index ${
        module.signature_index_ready ? 'ready' : 'unavailable'
      }`,
  );
  const failureHistory = solvability.failure_history;
  const failures = failureHistory
    ? `same_cause_failure_count=${failureHistory.same_cause_failure_count}; latest_failure_class=${
        failureHistory.latest_failure_class || 'none'
      }`
    : '';
  const missing = (failureHistory?.known_missing_prerequisites || []).map(
    (item) => `${item.failure_class} (${item.count})`,
  );
  return [Array.isArray(tags) ? tags.join(', ') : '', ...modules, failures, ...missing]
    .filter(Boolean)
    .join('\n');
}

export function SolvabilityDetail({
  solvability,
  solvabilityTags = [],
}: {
  solvability: SolvabilityInfo | null | undefined;
  solvabilityTags?: string[] | null;
}) {
  if (!solvability) return <>当前没有可用的可解性摘要</>;
  const ready = Boolean(solvability.ready);
  const open = Number.isInteger(solvability.open_nodes) ? (solvability.open_nodes as number) : null;
  const readyOpen = Number.isInteger(solvability.ready_open_nodes)
    ? (solvability.ready_open_nodes as number)
    : null;
  const counts = open === null ? '' : ` · ${readyOpen ?? 0} / ${open} 个开放叶子就绪`;
  const modules = Array.isArray(solvability.modules) ? solvability.modules : [];
  const tags = solvabilityTags && solvabilityTags.length ? solvabilityTags : solvability.tags;
  const failureHistory = solvability.failure_history;
  return (
    <>
      <p>{`${ready ? '当前可派发' : '当前未就绪'}${counts}`}</p>
      <ul className="readiness-modules">
        {modules.length ? (
          modules.map((module) => (
            <li key={module.name}>
              {`${module.name} · ${module.mounted ? '已挂载' : '未挂载'} · ${
                module.signature_index_ready ? '签名索引就绪' : '签名索引未就绪'
              }`}
            </li>
          ))
        ) : (
          <li>没有扩展模块依赖</li>
        )}
      </ul>
      {Array.isArray(tags) && tags.length ? <p>{`可解性标签：${tags.join(' · ')}`}</p> : null}
      {failureHistory ? (
        <>
          <p>
            {`失败摘要：同因 ${
              Number.isInteger(failureHistory.same_cause_failure_count)
                ? failureHistory.same_cause_failure_count
                : 0
            } 次 · 最近分类 ${failureHistory.latest_failure_class || '无'}`}
          </p>
          {failureHistory.known_missing_prerequisites?.length ? (
            <p>
              {'已知缺失前置：' +
                failureHistory.known_missing_prerequisites
                  .map((item) => `${item.failure_class} ×${item.count}`)
                  .join(' · ')}
            </p>
          ) : null}
        </>
      ) : null}
    </>
  );
}
