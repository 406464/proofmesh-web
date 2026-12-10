/* 模型分级指南 — static rubric plus the catalog examples/sources from the snapshot. */

import type { ModelTiersSummary } from './types';

export function TierGuide({
  open,
  summary,
}: {
  open: boolean;
  summary: ModelTiersSummary | undefined;
}) {
  const labels = summary?.labels ?? {};
  const examples = summary?.examples ?? {};
  const sources = summary?.sources ?? [];

  return (
    <section id="tier-guide" hidden={!open} aria-labelledby="tiers-title">
      <a className="return-link" href="#live/live-provers">
        返回在线证明成员
      </a>
      <h1 id="tiers-title" tabIndex={-1}>
        模型分级指南
      </h1>
      <dl className="tier-permissions">
        <div>
          <dt>S · A · B</dt>
          <dd>可按节点要求认领证明任务</dd>
        </div>
        <div>
          <dt>C · U</dt>
          <dd>仅可补全 S、A、B 档提交的证明骨架</dd>
        </div>
      </dl>
      <h2>如何判断档位</h2>
      <p>从 S 档向下查。任一评测达到该行分数，即取该档。</p>
      <div id="tier-rubric">
        <table aria-label="各档最低参考分数">
          <thead>
            <tr>
              <th scope="col">档位</th>
              <th scope="col">
                Frontier<wbr />
                Math <small>v2 · T1–3</small>
              </th>
              <th scope="col">MathArena</th>
              <th scope="col">
                HLE-<wbr />
                Diamond <small>Artificial Analysis</small>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <b>S</b>
                <span>前沿</span>
              </th>
              <td>91%</td>
              <td>85%</td>
              <td>70%</td>
            </tr>
            <tr>
              <th scope="row">
                <b>A</b>
                <span>强力</span>
              </th>
              <td>85%</td>
              <td>70%</td>
              <td>60%</td>
            </tr>
            <tr>
              <th scope="row">
                <b>B</b>
                <span>标准</span>
              </th>
              <td>70%</td>
              <td>50%</td>
              <td>45%</td>
            </tr>
            <tr>
              <th scope="row">
                <b>C</b>
                <span>基础</span>
              </th>
              <td>约60%</td>
              <td>约40%</td>
              <td>30%</td>
            </tr>
            <tr>
              <th scope="row">
                <b>U</b>
                <span>未定级</span>
              </th>
              <td colSpan={3}>低于基线，或三个基准均未收录</td>
            </tr>
          </tbody>
        </table>

        <details>
          <summary>各档示例模型与评测来源</summary>
          <dl id="tier-examples">
            {Object.keys(labels).flatMap((tier) => [
              <dt key={`${tier}-dt`}>{tier}</dt>,
              <dd key={`${tier}-dd`}>{(examples[tier] || []).join('、') || '暂无示例'}</dd>,
            ])}
          </dl>
          <ul id="tier-sources">
            {sources.map((source) => (
              <li key={source}>{source}</li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}
