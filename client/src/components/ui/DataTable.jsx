import { useState } from "react";
import { useReactTable, getCoreRowModel, getSortedRowModel, getPaginationRowModel, flexRender } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import Button from "./DeferredButton";
import EmptyState from "./EmptyState";

export default function DataTable({
  columns, data, loading = false, pageSize = 10, onRowClick, emptyIcon,
  emptyTitle = "Nothing here yet", emptyDescription, label = "Business records",
  serverPagination, serverSorting,
  initialSorting = [],
}) {
  const [sorting, setSorting] = useState(initialSorting);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  // TanStack owns sorting and pagination; the presentation is a semantic table.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data, columns, state: { sorting: serverSorting?.state || sorting, pagination: serverPagination?.state || pagination },
    onSortingChange: serverSorting?.onChange || setSorting, onPaginationChange: serverPagination?.onChange || setPagination,
    manualPagination: !!serverPagination, rowCount: serverPagination?.total,
    manualSorting: !!serverSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const rows = table.getRowModel().rows;
  const headers = table.getFlatHeaders();
  const activePagination = serverPagination?.state || pagination;
  const start = activePagination.pageIndex * activePagination.pageSize;
  const total = serverPagination?.total ?? data.length;
  return (
    <div className="data-table" aria-busy={loading}>
      <div className="overflow-x-auto">
        <table aria-label={label}>
          <thead>
            <tr>{headers.map((header) => {
              const sortable = header.column.getCanSort();
              const direction = header.column.getIsSorted();
              const SortIcon = direction === "asc" ? ChevronUp : direction === "desc" ? ChevronDown : ChevronsUpDown;
              return (
                <th key={header.id} scope="col" className={`${header.column.columnDef.meta?.align === "right" ? "numeric" : ""} ${header.column.columnDef.meta?.className || ""}`}
                  aria-sort={sortable ? direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none" : undefined}>
                  {sortable ? (
                    <button type="button" onClick={header.column.getToggleSortingHandler()}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      <SortIcon size={12} aria-hidden="true" className={direction ? "" : "opacity-45"} />
                    </button>
                  ) : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              );
            })}</tr>
          </thead>
          <tbody>
            {loading ? Array.from({ length: 5 }, (_, i) => (
              <tr key={i}>{headers.map((header) => <td key={header.id}><div className="skeleton-line h-4 w-3/4" /></td>)}</tr>
            )) : rows.map((row) => (
              <tr key={row.id} data-clickable={onRowClick ? "" : undefined} tabIndex={onRowClick ? 0 : undefined}
                aria-label={onRowClick ? `Open ${row.original.name || row.original.vendorName || row.original.clientName || "record"}` : undefined}
                onClick={onRowClick ? (event) => { if (!event.target.closest("button, a, input, select, textarea")) onRowClick(row.original); } : undefined}
                onKeyDown={onRowClick ? (event) => { if (event.key === "Enter" && event.target === event.currentTarget) onRowClick(row.original); } : undefined}>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={`${cell.column.columnDef.meta?.align === "right" ? "numeric" : ""} ${cell.column.columnDef.meta?.className || ""}`}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />}
      {!loading && rows.length > 0 && (
        <div className="table-footer">
          <span>{start + 1}–{Math.min(start + rows.length, total)} of {total} records</span>
          {table.getPageCount() > 1 && <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={ChevronLeft} aria-label="Previous page" disabled={!table.getCanPreviousPage()} onPress={() => table.previousPage()} />
            <span>{activePagination.pageIndex + 1} / {table.getPageCount()}</span>
            <Button variant="outline" size="sm" icon={ChevronRight} aria-label="Next page" disabled={!table.getCanNextPage()} onPress={() => table.nextPage()} />
          </div>}
        </div>
      )}
    </div>
  );
}
