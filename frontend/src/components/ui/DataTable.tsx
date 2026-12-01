import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "./Button";
import { TableSkeleton } from "./Skeleton";
import { EmptyState, ErrorState } from "./States";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  /** Sort the rows already loaded by this table, without changing the API request. */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  className?: string;
}

export interface SortState {
  sort: string;
  order: "asc" | "desc";
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Server-driven table: sorting/pagination state lives in the caller (usually the URL). */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  sort,
  onSort,
  onRowClick,
  empty,
  caption,
  density = "standard",
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  sort?: SortState;
  onSort?: (s: SortState) => void;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  caption?: string;
  density?: "standard" | "compact";
}) {
  const [localSort, setLocalSort] = useState<SortState>();
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !rows) return <TableSkeleton />;
  if (!rows?.length) return <>{empty ?? <EmptyState title="No records found" description="Try a different period or filter." />}</>;
  const current = onSort ? sort : localSort;
  const valueOf = !onSort && columns.find((column) => column.key === current?.sort)?.sortValue;
  const displayed = valueOf ? [...rows].sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    const comparison = typeof left === "number" && typeof right === "number" ? left - right : collator.compare(String(left), String(right));
    return current?.order === "desc" ? -comparison : comparison;
  }) : rows;
  const cellSpace = density === "compact" ? "px-3 py-2.5" : "px-4 py-3";

  return (
    <div role="region" aria-label={caption ? `${caption} table region` : "Data table"} aria-busy={loading || undefined} tabIndex={0}
      className="data-table-scroll max-h-(--table-height) min-w-0 overflow-auto overscroll-contain focus-visible:outline-offset-[-2px]">
      <table className="w-full border-separate border-spacing-0 text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-10">
          <tr className="bg-secondary-soft text-left text-xs text-ink-2">
            {columns.map((c) => {
              const active = current?.sort === c.key;
              const ariaSort = active ? (current?.order === "asc" ? "ascending" : "descending") : undefined;
              return (
                <th key={c.key} scope="col" aria-sort={ariaSort} className={clsx("whitespace-nowrap border-b border-line font-semibold", cellSpace, c.align === "right" && "text-right", c.className)}>
                  {(onSort ? c.sortable : !!c.sortValue) ? (
                    <button
                      type="button"
                      onClick={() => (onSort ?? setLocalSort)({ sort: c.key, order: active && current?.order === "asc" ? "desc" : "asc" })}
                      className={clsx("inline-flex items-center gap-1 rounded-control hover:text-ink", active && "text-brand-text")}
                    >
                      {c.header}
                      {active ? (
                        current?.order === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />
                      ) : (
                        <ArrowUpDown className="size-3 opacity-50" aria-hidden />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {displayed.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={clsx("even:bg-surface-2/50 focus-within:bg-brand-soft hover:bg-surface-2", onRowClick && "cursor-pointer")}
            >
              {columns.map((c) => (
                <td key={c.key} className={clsx("border-b border-line align-middle text-ink", cellSpace, c.align === "right" && "tabular text-right", c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-xs text-ink-2">
      <span className="tabular">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" icon={<ChevronLeft className="size-4" />} />
        <span className="tabular px-2">
          Page {page} of {pages}
        </span>
        <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" icon={<ChevronRight className="size-4" />} />
      </div>
    </nav>
  );
}
