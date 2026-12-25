/* Account onboarding note for GitHub accounts that are not members yet.
 * Invite codes and legacy member-token binding/approval are retired; roles are
 * granted by an administrator from /admin (GitHub login, PAT and device flow stay). */

export function BindingSection() {
  return (
    <section className="card account-onboarding-card" aria-labelledby="member-join-title">
      <h2 id="member-join-title">尚未加入团队</h2>
      <p className="hint">
        已登录 GitHub，但当前账号还没有团队成员身份。成员角色由管理员在管理端授予，请联系管理员为你开通。
      </p>
      <p className="hint">
        邀请码兑换和旧成员令牌绑定已停用；如果你之前提交过旧的绑定或迁移申请，也请联系管理员处理。
      </p>
    </section>
  );
}
