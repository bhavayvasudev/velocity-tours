import { useEffect, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import EmptyState from './EmptyState';
import { afterPaint } from '../../lib/afterPaint';

let ready;
let pending;
const load = () => pending ||= import('./DataTable').then((module) => (ready = module.default));

// Six overview records are already usable while table interaction code loads.
// Reuse the exact columns, cells and CSS; preserve early sorting intent when
// enhancing, just as DeferredDropdown preserves an early menu click.
export default function OverviewTable(props) {
  const [Table, setTable] = useState(() => ready);
  const [sorting, setSorting] = useState([]);
  useEffect(() => {
    let active = true;
    const cancel = afterPaint(() => { void load().then((component) => { if (active) setTable(() => component); }).catch(() => {}); });
    return () => { active = false; cancel(); };
  }, []);
  if (Table) return <Table {...props} initialSorting={sorting} />;
  const { data, columns, onRowClick, label, emptyIcon, emptyTitle, emptyDescription } = props;
  return <div className="data-table" aria-busy="false">
    <div className="overflow-x-auto"><table aria-label={label}>
      <thead><tr>{columns.map((column) => <th key={column.id || column.accessorKey} scope="col"
        className={`${column.meta?.align === 'right' ? 'numeric' : ''} ${column.meta?.className || ''}`}
        aria-sort={column.enableSorting === false ? undefined : 'none'}>
        {column.enableSorting === false ? column.header : <button type="button" onClick={() => {
          const desc = typeof data[0]?.[column.accessorKey] === 'number';
          setSorting((current) => current[0]?.id === column.accessorKey
            ? current[0].desc === desc ? [{ id: column.accessorKey, desc: !desc }] : []
            : [{ id: column.accessorKey, desc }]);
        }}>{column.header}<ChevronsUpDown size={12} aria-hidden="true" className="opacity-45" /></button>}
      </th>)}</tr></thead>
      <tbody>{data.map((record) => <tr key={record._id} data-clickable={onRowClick ? '' : undefined} tabIndex={onRowClick ? 0 : undefined}
        aria-label={`Open ${record.name || record.clientName || 'record'}`}
        onClick={onRowClick ? (event) => { if (!event.target.closest('button, a, input, select, textarea')) onRowClick(record); } : undefined}
        onKeyDown={onRowClick ? (event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onRowClick(record); } : undefined}>
        {columns.map((column) => {
          const Cell = column.cell;
          return <td key={column.id || column.accessorKey} className={`${column.meta?.align === 'right' ? 'numeric' : ''} ${column.meta?.className || ''}`}>
            {Cell ? <Cell row={{ original: record }} getValue={() => record[column.accessorKey]} /> : record[column.accessorKey]}
          </td>;
        })}
      </tr>)}</tbody>
    </table></div>
    {data.length ? <div className="table-footer"><span>1–{data.length} of {data.length} records</span></div>
      : <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />}
  </div>;
}
