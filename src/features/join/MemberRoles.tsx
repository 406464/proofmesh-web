import { INSTALL_ROLES, type InstallRole } from './install';

const choices: Record<InstallRole, [string, string, string]> = {
  prover: ['Prover', '编写证明', '用 AI 和 Lean 解决证明任务'],
  researcher: ['Researcher', '参与研究', '探索思路，与 Prover 共用凭据'],
  planner: ['Planner', '规划与复核', '需管理员授予规划权限'],
  verifier: ['Verifier', '提供核验算力', '在本机运行 Docker 容器'],
};

interface MemberRolesProps {
  selected: InstallRole[];
  onChange: (roles: InstallRole[]) => void;
  unavailable: Partial<Record<InstallRole, string>>;
}

export function MemberRoles({ selected, onChange, unavailable }: MemberRolesProps) {
  return (
    <fieldset className="join-goals">
      <legend className="step-title"><span className="step-num">1</span>想做什么？可多选</legend>
      <div className="join-role-grid">
        {INSTALL_ROLES.map((role) => {
          const [name, title, description] = choices[role];
          const checked = selected.includes(role);
          const disabled = Boolean(unavailable[role]) && !checked;
          return (
            <label key={role} className="role-option" data-checked={checked} data-disabled={disabled}>
              <input
                type="checkbox"
                name="role"
                value={role}
                checked={checked}
                disabled={disabled}
                aria-label={`${name} · ${title}`}
                aria-describedby={`join-role-${role}`}
                onChange={(event) => onChange(INSTALL_ROLES.filter((id) =>
                  role === id ? event.target.checked : selected.includes(id),
                ))}
              />
              <span className="role-option-body">
                <span className="role-option-name">{title} <small>{name}</small></span>
                <span id={`join-role-${role}`} className="role-option-desc">{unavailable[role] || description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
