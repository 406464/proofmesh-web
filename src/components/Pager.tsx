/* Metro pager shared by every long list (Engine `paginateItems`).
 *
 * Renders `<nav class="pager">` as a sibling *after* the list container, which is
 * exactly how the Engine inserted it, so the stylesheet's sibling rules apply.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { clamp } from '@/core/format';

export interface PagerOptions {
  defaultSize?: number;
  sizes?: number[];
}

/** Pagination state machine; page is clamped as the dataset shrinks. */
export function usePager(total: number, { defaultSize = 15, sizes = [15, 30, 50] }: PagerOptions = {}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultSize);
  const safeSizes = useMemo(() => (sizes.length ? sizes : [defaultSize]), [sizes, defaultSize]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = clamp(page, 1, totalPages);
  const start = (current - 1) * pageSize;
  const visible = total > Math.min(...safeSizes);

  useEffect(() => {
    if (page !== current) setPage(current);
  }, [page, current]);

  const changeSize = useCallback(
    (nextSize: number) => {
      const firstVisible = start;
      setPageSize(nextSize);
      setPage(Math.floor(firstVisible / nextSize) + 1);
    },
    [start],
  );

  const reset = useCallback(() => setPage(1), []);

  return { page: current, pageSize, totalPages, start, visible, setPage, changeSize, reset, sizes: safeSizes };
}

export interface PagerProps extends PagerOptions {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  visible: boolean;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function Pager({ total, page, pageSize, totalPages, visible, onPage, onSize, sizes = [15, 30, 50] }: PagerProps) {
  if (!visible) return null;
  return (
    <nav className="pager" aria-label="列表分页">
      <span className="pager-info">
        第 {page} / {totalPages} 页 · 共 {total} 项
      </span>
      <div className="pager-controls">
        <button type="button" onClick={() => onPage(1)} disabled={page <= 1}>
          首页
        </button>
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1}>
          上一页
        </button>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= totalPages}>
          下一页
        </button>
        <button type="button" onClick={() => onPage(totalPages)} disabled={page >= totalPages}>
          末页
        </button>
        <label className="pager-size">
          每页{' '}
          <select aria-label="每页显示条数" value={pageSize} onChange={(event) => onSize(Number(event.target.value) || sizes[0])}>
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size} 条/页
              </option>
            ))}
          </select>
        </label>
      </div>
    </nav>
  );
}

export interface DataTableProps {
  /** Container id — keeps DOM ids the stylesheet references (`#queue`, `#live-members`, ...). */
  id?: string;
  className?: string;
  columns: string[];
  rows: ReactNode[][];
  empty?: ReactNode;
  pageSize?: number;
  sizes?: number[];
  /** Changing this resets to page 1 (search / filter changes). */
  resetKey?: unknown;
  /** Wrapper element: `div` by default, `table`-hosting `.table-wrap`. */
  as?: 'div' | 'section';
}

export function DataTable({
  id,
  className,
  columns,
  rows,
  empty = '暂无记录',
  pageSize = 15,
  sizes = [15, 30, 50],
  resetKey,
  as = 'div',
}: DataTableProps) {
  const pager = usePager(rows.length, { defaultSize: pageSize, sizes });
  useEffect(() => {
    pager.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
  const visible = rows.slice(pager.start, pager.start + pager.pageSize);
  const Wrapper = as;
  return (
    <>
      <Wrapper id={id} className={className ?? 'table-wrap'}>
        {rows.length === 0 ? (
          typeof empty === 'string' ? <p className="note">{empty}</p> : empty
        ) : (
          <table>
            <thead>
              <tr>
                {columns.map((label, index) => (
                  <th key={`${label}-${index}`} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Wrapper>
      <Pager
        total={rows.length}
        page={pager.page}
        pageSize={pager.pageSize}
        totalPages={pager.totalPages}
        visible={pager.visible && rows.length > 0}
        onPage={pager.setPage}
        onSize={pager.changeSize}
        sizes={sizes}
      />
    </>
  );
}
