import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface DataColumn<Row> {
  key: string;
  header: ReactNode;
  render: (row: Row) => ReactNode;
  align?: 'left' | 'right';
  width?: string;
  /** Makes the column sortable by this value. */
  sortValue?: (row: Row) => string | number;
  /** Monospace, non-wrapping cell (ids, hashes, numbers). */
  mono?: boolean;
  /** Hidden on narrow screens (< 560px). */
  hideOnMobile?: boolean;
}

export interface DataTableProps<Row> {
  rows: Row[];
  columns: Array<DataColumn<Row>>;
  rowKey: (row: Row) => string;
  caption?: ReactNode;
  /** Accessible name of the scroll region; defaults to a string caption. */
  label?: string;
  filterKey?: string;
  searchable?: boolean;
  searchText?: (row: Row) => string;
  searchPlaceholder?: string;
  /** Rows per page; 0 disables paging. */
  pageSize?: number;
  pageSizes?: number[];
  empty?: ReactNode;
  loading?: boolean;
  onRowClick?: (row: Row) => void;
  toolbar?: ReactNode;
}

type SortState = { key: string; dir: 'asc' | 'desc' } | null;

const DEFAULT_PAGE_SIZES = [10, 20, 50, 100];
const SKELETON_ROWS = 4;
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

export interface Pagination {
  page: number;
  pageCount: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  /** Index range [start, end) of the current page; the full range when paging is off. */
  start: number;
  end: number;
}

/** Client-side paging state; the page is clamped whenever `total` shrinks. */
export function usePagination(total: number, initialPageSize = 20): Pagination {
  const [rawPage, setRawPage] = useState(1);
  const [pageSize, setSize] = useState(initialPageSize);
  const pageCount = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const page = Math.min(Math.max(1, rawPage), pageCount);
  useEffect(() => {
    if (page !== rawPage) setRawPage(page);
  }, [page, rawPage]);
  const start = pageSize > 0 ? (page - 1) * pageSize : 0;
  const end = pageSize > 0 ? Math.min(total, start + pageSize) : total;
  return {
    page,
    pageCount,
    pageSize,
    start,
    end,
    setPage: (next) => setRawPage(Math.min(Math.max(1, next), pageCount)),
    setPageSize: (size) => {
      setSize(size);
      setRawPage(1);
    },
  };
}

export interface PagerProps {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  pageSizes?: number[];
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
}

/** Previous / next pager with a page-size picker. */
export function Pager({ page, pageCount, total, pageSize, pageSizes = DEFAULT_PAGE_SIZES, onPage, onPageSize }: PagerProps) {
  const sizeId = useId();
  const sizes = pageSizes.includes(pageSize) ? pageSizes : [...pageSizes, pageSize].sort((a, b) => a - b);
  return (
    <nav className="pager" aria-label="分页">
      <span className="pager-status" aria-live="polite">
        第 {page} / {pageCount} 页 · 共 {total.toLocaleString('zh-CN')} 条
      </span>
      <div className="pager-controls">
        {onPageSize ? (
          <>
            <label className="sr-only" htmlFor={sizeId}>
              每页条数
            </label>
            <select
              id={sizeId}
              className="select select-small"
              value={pageSize}
              onChange={(event) => onPageSize(Number(event.target.value))}
            >
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {size} 条/页
                </option>
              ))}
            </select>
          </>
        ) : null}
        <button type="button" className="button button-small button-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          上一页
        </button>
        <button
          type="button"
          className="button button-small button-quiet"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          下一页
        </button>
      </div>
    </nav>
  );
}

function defaultSearchText<Row>(row: Row, columns: Array<DataColumn<Row>>): string {
  const parts: string[] = [];
  if (row && typeof row === 'object') {
    for (const value of Object.values(row)) {
      if (typeof value === 'string' || typeof value === 'number') parts.push(String(value));
    }
  } else if (typeof row === 'string' || typeof row === 'number') {
    parts.push(String(row));
  }
  for (const column of columns) {
    if (column.sortValue) parts.push(String(column.sortValue(row)));
  }
  return parts.join(' ');
}

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

function cellClass<Row>(column: DataColumn<Row>): string | undefined {
  const classes = [
    column.align === 'right' ? 'is-right' : '',
    column.mono ? 'is-mono' : '',
    column.hideOnMobile ? 'hide-mobile' : '',
  ].filter(Boolean);
  return classes.length ? classes.join(' ') : undefined;
}

/**
 * Accessible data table with client-side search, sorting and paging. It sits
 * in a focusable horizontal scroll region so wide tables stay usable on phones;
 * text cells wrap normally and only `mono` cells stay on one line.
 */
export function DataTable<Row>({
  rows,
  columns,
  rowKey,
  caption,
  label,
  filterKey,
  searchable = false,
  searchText,
  searchPlaceholder = '搜索',
  pageSize = 20,
  pageSizes = DEFAULT_PAGE_SIZES,
  empty,
  loading = false,
  onRowClick,
  toolbar,
}: DataTableProps<Row>) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>(null);

  const needle = searchable ? query.trim().toLowerCase() : '';
  const filtered = useMemo(() => {
    if (!needle) return rows;
    return rows.filter((row) =>
      (searchText ? searchText(row) : defaultSearchText(row, columns)).toLowerCase().includes(needle),
    );
  }, [rows, needle, searchText, columns]);

  const sorted = useMemo(() => {
    const column = sort ? columns.find((candidate) => candidate.key === sort.key) : undefined;
    const value = column?.sortValue;
    if (!sort || !value) return filtered;
    const factor = sort.dir === 'asc' ? 1 : -1;
    return filtered
      .map((row, index) => ({ row, index, value: value(row) }))
      .sort((a, b) => compareValues(a.value, b.value) * factor || a.index - b.index)
      .map((entry) => entry.row);
  }, [filtered, sort, columns]);

  const pager = usePagination(sorted.length, pageSize);
  useEffect(() => {
    pager.setPage(1);
  }, [filterKey]);
  const visible = pager.pageSize > 0 ? sorted.slice(pager.start, pager.end) : sorted;

  const toggleSort = (key: string) => {
    setSort((current) => {
      if (!current || current.key !== key) return { key, dir: 'asc' };
      return current.dir === 'asc' ? { key, dir: 'desc' } : null;
    });
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick?.(row);
    }
  };

  const regionLabel = label ?? (typeof caption === 'string' ? caption : '数据表格');
  const showToolbar = searchable || Boolean(toolbar);

  return (
    <div className="data-table-wrap">
      {showToolbar ? (
        <div className="data-table-toolbar">
          {searchable ? (
            <input
              type="search"
              className="input data-table-search"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onChange={(event) => {
                setQuery(event.target.value);
                pager.setPage(1);
              }}
            />
          ) : null}
          {toolbar ? <div className="data-table-actions">{toolbar}</div> : null}
        </div>
      ) : null}
      <div className="table-scroll" role="region" aria-label={regionLabel} tabIndex={0}>
        <table className="data-table" aria-busy={loading || undefined}>
          {caption ? <caption>{caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key ? sort.dir : null;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={cellClass(column)}
                    style={column.width ? { width: column.width } : undefined}
                    aria-sort={active ? (active === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {column.sortValue ? (
                      <button type="button" className="data-table-sort" onClick={() => toggleSort(column.key)}>
                        {column.header}
                        <span className="sort-indicator" aria-hidden="true" data-dir={active ?? 'none'}>
                          {active === 'asc' ? '↑' : active === 'desc' ? '↓' : '↕'}
                        </span>
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <tr key={`skeleton-${index}`} className="data-table-skeleton" aria-hidden="true">
                  {columns.map((column) => (
                    <td key={column.key} className={cellClass(column)}>
                      <span className="skeleton-line" />
                    </td>
                  ))}
                </tr>
              ))
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>
                  <div className="empty">{empty ?? (needle ? '没有匹配的结果' : '暂无数据')}</div>
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={rowKey(row)}
                  data-clickable={onRowClick ? 'true' : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (event) => onRowKeyDown(event, row) : undefined}
                >
                  {columns.map((column) => (
                    <td key={column.key} className={cellClass(column)}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
        {loading ? <span className="sr-only">加载中…</span> : null}
      </div>
      {pager.pageSize > 0 && !loading && sorted.length > 0 ? (
        <Pager
          page={pager.page}
          pageCount={pager.pageCount}
          total={sorted.length}
          pageSize={pager.pageSize}
          pageSizes={pageSizes}
          onPage={pager.setPage}
          onPageSize={pager.setPageSize}
        />
      ) : null}
    </div>
  );
}
