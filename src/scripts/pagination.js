/* Client-side pagination and task search helper for ProofMesh Web (Issue #264).
 *
 * Keeps small datasets zero-intrusion (hides pager when total <= pageSize) and
 * mounts <nav class="pager" data-pager-for="..."> strictly AFTER .table-wrap
 * and its .scroll-rail / .scroll-hint siblings so wrap.nextElementSibling === rail
 * is never broken.
 */
(function () {
  const stateById = new Map();

  function getState(id, defaultSize, sizes) {
    let state = stateById.get(id);
    if (!state) {
      state = { page: 1, pageSize: defaultSize, sizes };
      stateById.set(id, state);
    }
    return state;
  }

  function resetPage(id) {
    const state = stateById.get(id);
    if (state) state.page = 1;
  }

  function resetAll() {
    stateById.clear();
  }

  function setPage(id, page) {
    const state = stateById.get(id);
    if (state) state.page = Math.max(1, Number(page) || 1);
  }

  function pagerAnchorAfter(target) {
    if (!target) return null;
    let anchor = target.closest?.('.table-wrap') || target;
    while (
      anchor.nextElementSibling &&
      (anchor.nextElementSibling.classList.contains('scroll-rail') ||
        anchor.nextElementSibling.classList.contains('scroll-hint'))
    ) {
      anchor = anchor.nextElementSibling;
    }
    return anchor;
  }

  function findPager(id) {
    return document.querySelector(`nav.pager[data-pager-for="${CSS.escape ? CSS.escape(id) : id}"]`);
  }

  function hidePager(id) {
    const existing = findPager(id);
    if (existing) existing.hidden = true;
  }

  function paginateItems({
    id,
    items,
    anchor,
    defaultSize = 15,
    sizes = [15, 30, 50],
    label = '分页导航',
    onPageChange,
    locateIndex = -1,
  }) {
    const list = Array.isArray(items) ? items : [];
    const state = getState(id, defaultSize, sizes);
    const total = list.length;

    if (locateIndex >= 0 && locateIndex < total) {
      state.page = Math.floor(locateIndex / state.pageSize) + 1;
    }

    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;

    const startIndex = (state.page - 1) * state.pageSize;
    const slice = list.slice(startIndex, startIndex + state.pageSize);

    if (total <= state.pageSize) {
      hidePager(id);
      return { slice, page: 1, totalPages: 1, pageSize: state.pageSize, startIndex: 0, total };
    }

    const mountAfter = pagerAnchorAfter(anchor || document.getElementById(id));
    if (!mountAfter || !mountAfter.parentNode) {
      return { slice, page: state.page, totalPages, pageSize: state.pageSize, startIndex, total };
    }

    let nav = findPager(id);
    if (!nav) {
      nav = document.createElement('nav');
      nav.className = 'pager';
      nav.dataset.pagerFor = id;
      nav.setAttribute('aria-label', label);
    }
    if (mountAfter.nextElementSibling !== nav) {
      mountAfter.after(nav);
    }
    nav.hidden = false;

    const makeBtn = (text, targetPage, disabled) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pager-btn';
      btn.textContent = text;
      btn.disabled = disabled;
      btn.onclick = () => {
        if (state.page === targetPage) return;
        state.page = targetPage;
        if (typeof onPageChange === 'function') onPageChange();
      };
      return btn;
    };

    const controls = document.createElement('div');
    controls.className = 'pager-controls';
    controls.append(
      makeBtn('首页', 1, state.page <= 1),
      makeBtn('上一页', Math.max(1, state.page - 1), state.page <= 1),
      makeBtn('下一页', Math.min(totalPages, state.page + 1), state.page >= totalPages),
      makeBtn('末页', totalPages, state.page >= totalPages)
    );

    const status = document.createElement('span');
    status.className = 'pager-status';
    status.textContent = `第 ${state.page} / ${totalPages} 页 · 共 ${total} 项`;

    const sizeLabel = document.createElement('label');
    sizeLabel.className = 'pager-size';
    sizeLabel.append('每页 ');
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${label}每页条数`);
    for (const s of sizes) {
      const opt = document.createElement('option');
      opt.value = String(s);
      opt.textContent = String(s);
      if (s === state.pageSize) opt.selected = true;
      select.append(opt);
    }
    select.onchange = () => {
      state.pageSize = Number(select.value) || defaultSize;
      state.page = 1;
      if (typeof onPageChange === 'function') onPageChange();
    };
    sizeLabel.append(select, ' 项');

    nav.replaceChildren(controls, status, sizeLabel);
    return { slice, page: state.page, totalPages, pageSize: state.pageSize, startIndex, total };
  }

  window.PM_PAGINATION = {
    getState,
    resetPage,
    resetAll,
    setPage,
    pagerAnchorAfter,
    hidePager,
    paginateItems,
  };
})();
