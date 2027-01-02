import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowIcon } from '@/components/icons';
import { projectApi } from '@/api/config';
import { useSessionAccess } from '@/core/session';
import { useSlidingIndicator } from '@/core/useSlidingIndicator';

const STEPS = [
  ['拆分', '相邻两个自然数的乘积一定是偶数吗？从第一个数的奇偶性入手。'],
  ['并行证明', '两个 AI 分头证明。若 n 为偶数，乘积含因子 2。若 n 为奇数，n + 1 就是偶数。'],
  ['合并核验', '把两种情况合并，就证明了 2 整除 n(n + 1)。在实际任务中，Lean 会检查每一步。'],
] as const;

// This is an illustrative dependency graph. It does not request a workbench
// payload or present an example as a live submission or a verifier verdict.
export function ProofExample() {
  const { bootstrap, bootstrapReady } = useSessionAccess();
  const projects = bootstrapReady && projectApi(bootstrap) !== 'disabled';
  const [step, setStep] = useState(0);
  const stepsRef = useSlidingIndicator<HTMLDivElement>(step);
  const description = useId();
  return (
    <section className="proof-example" aria-label="协作证明示例" data-step={step}>
      <div className="proof-example-head">
        <span><i aria-hidden="true" />协作证明示例</span>
        <Link to={projects ? '/projects' : '/monitor?tab=tasks'}>
          {projects ? '看公开研究' : '看任务进度'} <ArrowIcon />
        </Link>
      </div>
      <div className="proof-graph" aria-hidden="true">
        <svg className="proof-wires" viewBox="0 0 400 192" preserveAspectRatio="none" focusable="false">
          <path d="M200 38 C200 68 90 44 90 78 M200 38 C200 68 310 44 310 78" />
          <path d="M90 114 C90 148 200 124 200 154 M310 114 C310 148 200 124 200 154" />
          <g className="proof-run wire-top">
            <path d="M200 38 C200 68 90 44 90 78" />
            <path d="M200 38 C200 68 310 44 310 78" />
          </g>
          <g className="proof-run wire-bottom">
            <path d="M90 114 C90 148 200 124 200 154" />
            <path d="M310 114 C310 148 200 124 200 154" />
          </g>
        </svg>
        <span className="node node-top" data-part="0">n (n + 1)</span>
        <span className="node node-left" data-part="1">n = 2k</span>
        <span className="node node-right" data-part="1">n = 2k + 1</span>
        <span className="node node-bottom" data-part="2">2 | n (n + 1)</span>
      </div>
      <div ref={stepsRef} className="proof-steps sliding-tabs" role="group" aria-label="查看证明步骤">
        <span className="sliding-indicator" aria-hidden="true" />
        {STEPS.map(([title], i) => (
          <button key={title} type="button" aria-pressed={i === step} aria-controls={description} onClick={() => setStep(i)}>
            <span aria-hidden="true">0{i + 1}</span>{title}
          </button>
        ))}
      </div>
      <p id={description} aria-live="polite" aria-atomic="true">{STEPS[step][1]}</p>
    </section>
  );
}
