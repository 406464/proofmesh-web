/* Runtime Host contract bootstrap for standalone proofmesh-web.
 *
 * Reads optional pre-injected window.__PROOFMESH_CONFIG__ and probes same-origin
 * Host endpoints (/auth/github/session, /api/health, /api/cluster/live?public=1)
 * so the static bundle works identically to the legacy Host-rendered shell.
 */
(function () {
  const pre = window.__PROOFMESH_CONFIG__ || {};
  const state = {
    github: Boolean(pre.github),
    github_username: pre.github_username || '',
    github_bound: Boolean(pre.github_bound),
    installer_origin: pre.installer_origin || null,
    client_artifacts_hosted: pre.client_artifacts_hosted,
    database_backend: pre.database_backend || '',
    remote_verifier: Boolean(pre.remote_verifier),
    tokenless_workbench: Boolean(pre.tokenless_workbench),
    metacognition: Boolean(pre.metacognition),
    hydrated: Boolean(pre.hydrated),
  };
  window.__PM_RUNTIME__ = state;

  function escapeHtml(text) {
    return String(text ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function hydrateModelDatalist() {
    const datalist = document.getElementById('model-options');
    const catalog = window.PM_MODELS;
    if (!datalist || !catalog || !catalog.tiers) return;
    const names = [];
    for (const group of Object.values(catalog.tiers)) {
      if (Array.isArray(group.models)) {
        for (const name of group.models) names.push(name);
      }
    }
    datalist.replaceChildren(
      ...[...new Set(names)].map((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        return opt;
      })
    );
  }

  function applyRuntimeChrome(cfg) {
    const tpl = window.PM_TEMPLATES;
    if (!tpl) return;

    const mastheadAuth = document.getElementById('masthead-auth-slot');
    const adminToken = document.getElementById('admin-token-slot');
    const mastheadGithub = document.getElementById('masthead-github-slot');
    const githubAdmin = document.getElementById('github-admin-slot');
    const githubJoin = document.getElementById('github-join-slot');
    const installerSlot = document.getElementById('installer-commands-slot');
    const prereqSlot = document.getElementById('verifier-prerequisites-slot');
    const verifierInput = document.getElementById('redeem-role-verifier');
    const verifierLabel = document.getElementById('verifier-role-label');
    const joinPromptPre = document.getElementById('join-prompt');

    // Mount #auth form in masthead (token mode) or admin-signin (GitHub mode),
    // preserving existing #auth element if already wired by dashboard.js.
    let authForm = document.getElementById('auth');
    if (!authForm) {
      const tmp = document.createElement('div');
      tmp.innerHTML = tpl.authFormHtml;
      authForm = tmp.firstElementChild;
    }
    if (cfg.github) {
      if (adminToken && authForm && !adminToken.contains(authForm)) {
        adminToken.replaceChildren(authForm);
      }
      if (mastheadAuth) mastheadAuth.replaceChildren();
    } else {
      if (mastheadAuth && authForm && !mastheadAuth.contains(authForm)) {
        mastheadAuth.replaceChildren(authForm);
      }
      if (adminToken) adminToken.replaceChildren();
    }

    // GitHub login / account header control
    if (mastheadGithub) {
      if (cfg.github_username) {
        mastheadGithub.innerHTML =
          '<div class="github-account"><a href="/auth/github/account" id="github-username">' +
          escapeHtml(cfg.github_username) +
          '</a><button id="github-logout" type="button">登出</button></div>';
      } else if (cfg.github) {
        mastheadGithub.innerHTML =
          '<a class="github-login" id="github-login" href="/auth/github/start">' +
          tpl.githubMark +
          '使用GitHub登录</a>';
      } else {
        mastheadGithub.replaceChildren();
      }
    }

    // GitHub admin panel
    if (githubAdmin) {
      if (cfg.github && !document.getElementById('github-team')) {
        githubAdmin.innerHTML = tpl.githubAdminHtml;
      } else if (!cfg.github) {
        githubAdmin.replaceChildren();
      }
    }

    // GitHub join card & legacy join visibility
    const legacyNodes = document.querySelectorAll('[data-legacy-join="1"]');
    legacyNodes.forEach((node) => {
      node.hidden = Boolean(cfg.github);
    });

    if (githubJoin) {
      if (cfg.github) {
        const accountPath = cfg.github_username ? '/auth/github/account' : '/auth/github/start';
        const joinLabel = cfg.github_bound
          ? '打开个人中心'
          : cfg.github_username
          ? '绑定已有成员或使用邀请码加入'
          : '使用 GitHub 登录';
        const joinDesc = cfg.github_bound
          ? '你已完成 GitHub 成员绑定，可在个人中心查看节点状态、已授权客户端与解决记录。'
            + '客户端凭据由安装向导自动签发并保存到本机：绑定后运行安装向导即可接入客户端，'
            + '过程不会弹出「令牌」窗口，也无需手动复制令牌；可在个人中心「已授权客户端」查看和撤销设备授权。'
            + 'Host 开始旧令牌迁移后，旧式邀请码兑换即停用。'
          : cfg.github_username
          ? '已登录 GitHub，请前往个人中心绑定原有具名成员令牌，或使用团队邀请码加入。'
          : '当前 Host 已启用 GitHub 成员体系。先使用 GitHub 登录，再在个人中心绑定旧令牌或兑换团队邀请码。';
        githubJoin.innerHTML =
          '<section class="join-redeem"><h2>GitHub 成员接入</h2>' +
          '<p class="note">' +
          escapeHtml(joinDesc) +
          '</p>' +
          '<a id="github-join" href="' +
          escapeHtml(accountPath) +
          '">' +
          escapeHtml(joinLabel) +
          '</a></section>';
      } else {
        githubJoin.replaceChildren();
      }
    }

    // Installer commands (disabled when headless Host does not serve client artifacts)
    const origin = cfg.client_artifacts_hosted === false
      ? null
      : cfg.installer_origin
      ? String(cfg.installer_origin).replace(/\/+$/, '')
      : cfg.github
      ? location.origin
      : null;
    cfg.installer_origin = origin;
    if (installerSlot) {
      if (origin) {
        const [linux, windows] = tpl.installerCommands(origin);
        installerSlot.innerHTML =
          '<h3>macOS / Linux / WSL</h3><pre id="install-linux">' +
          escapeHtml(linux) +
          '</pre><button type="button" data-copy="install-linux">复制 shell 命令</button>' +
          '<h3>Windows PowerShell</h3><pre id="install-windows">' +
          escapeHtml(windows) +
          '</pre><button type="button" data-copy="install-windows">复制 Windows 命令</button>' +
          '<p>需要 Python 3.11 或更高版本。向导先检测本机 Agent，再使用 GitHub 授权。首次加入时输入邀请码。</p>';
      } else {
        installerSlot.replaceChildren();
      }
    }

    // Verifier role toggle & prerequisites
    if (verifierInput) verifierInput.disabled = !cfg.remote_verifier;
    if (verifierLabel) {
      verifierLabel.textContent = cfg.remote_verifier
        ? '贡献 Lean 算力，Linux 默认勾选，可取消'
        : '当前 Host 使用本机验证';
    }
    if (prereqSlot) {
      prereqSlot.textContent = cfg.remote_verifier ? tpl.verifierPrerequisites : '';
      prereqSlot.hidden = !cfg.remote_verifier;
    }

    // Join prompt (preserve #join-host span expected by dashboard.js)
    if (joinPromptPre) {
      if (origin) {
        joinPromptPre.textContent = tpl.installerPrompt(origin);
      } else {
        const hostSpan = document.getElementById('join-host') || document.createElement('span');
        hostSpan.id = 'join-host';
        if (!hostSpan.textContent) hostSpan.textContent = location.origin;
        joinPromptPre.replaceChildren(
          document.createTextNode('ProofMesh Host：'),
          hostSpan,
          document.createTextNode('\n' + tpl.joinPrompt(cfg.remote_verifier))
        );
      }
    }

    // Admin sign-in credential note (mirrors the legacy Host-side
    // SIGNIN_NO_CREDENTIAL_NOTE). Shown only once the runtime probe has
    // explicitly determined that neither GitHub login nor Host admin
    // credentials are configured; stays hidden while unknown.
    const signinNote = document.getElementById('admin-signin-note');
    if (signinNote) {
      signinNote.hidden = Boolean(cfg.github) || cfg.admin_credentials_configured !== false;
    }
  }

  // Synchronously populate initial chrome so dashboard.js finds all expected DOM IDs
  hydrateModelDatalist();
  applyRuntimeChrome(state);

  window.applyProofMeshRuntimeChrome = applyRuntimeChrome;

  window.bootstrapProofMeshRuntime = async function bootstrapProofMeshRuntime() {
    if (state.hydrated) return state;

    const [sessionRes, healthRes, runtimeRes] = await Promise.all([
      fetch('/auth/github/session', { credentials: 'same-origin' })
        .then(async (r) => (r.ok ? { ok: true, data: await r.json() } : { ok: false }))
        .catch(() => ({ ok: false })),
      fetch('/api/health', { credentials: 'same-origin' })
        .then(async (r) => (r.ok ? { ok: true, data: await r.json() } : { ok: false }))
        .catch(() => ({ ok: false })),
      // Headless Hosts expose a public, unauthenticated bootstrap descriptor
      // at /api/runtime (legacy Host-rendered shells do not; the probe simply
      // 404s there and is ignored).
      fetch('/api/runtime', { credentials: 'same-origin' })
        .then(async (r) => (r.ok ? { ok: true, data: await r.json() } : { ok: false }))
        .catch(() => ({ ok: false })),
    ]);

    if (sessionRes.ok && sessionRes.data) {
      state.github = true;
      state.github_username = sessionRes.data.login || '';
      state.github_bound = Boolean(sessionRes.data.bound);
      if (!state.installer_origin) state.installer_origin = location.origin;
    }

    if (healthRes.ok && healthRes.data) {
      const h = healthRes.data;
      if (h.verifier_mode === 'remote') state.remote_verifier = true;
      if (typeof h.metacognition === 'boolean') state.metacognition = h.metacognition;
      if (typeof h.database_backend === 'string') state.database_backend = h.database_backend;
      if (!state.github_bound && h.role) {
        state.tokenless_workbench = true;
      }
    }

    if (runtimeRes.ok && runtimeRes.data) {
      const rt = runtimeRes.data;
      state.github = Boolean(rt.github_login) || state.github;
      if (rt.verifier_mode === 'remote') state.remote_verifier = true;
      if (typeof rt.metacognition === 'boolean') state.metacognition = rt.metacognition;
      if (typeof rt.database_backend === 'string') state.database_backend = rt.database_backend;
      if (typeof rt.auth_required === 'boolean') state.auth_required = rt.auth_required;
      if (typeof rt.client_artifacts_hosted === 'boolean') {
        state.client_artifacts_hosted = rt.client_artifacts_hosted;
        if (!rt.client_artifacts_hosted) state.installer_origin = null;
      }
      // Approximation of the legacy server-side admin_credential_configured
      // flag: a Host that requires credentials for its private API is running
      // with a token/credential roster, so admin sign-in is possible. Only an
      // explicit false here enables the "no credentials configured" note.
      if (typeof rt.auth_required === 'boolean') {
        state.admin_credentials_configured = rt.auth_required || state.github;
      }
    }

    state.hydrated = true;
    applyRuntimeChrome(state);
    return state;
  };
})();
