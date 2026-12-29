export function bookingListParams({ search = '', filterType = 'all', year, month, quarter = 'Q1', sorting = [] }) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim().slice(0, 100));
  let start, end;
  if (filterType === 'monthly') {
    start = new Date(year, month, 1); end = new Date(year, Number(month) + 1, 1);
  } else if (filterType === 'yearly') {
    start = new Date(year, 3, 1); end = new Date(Number(year) + 1, 3, 1);
  } else if (filterType === 'quarterly') {
    const firstMonth = { Q1: 3, Q2: 6, Q3: 9, Q4: 0 }[quarter];
    const firstYear = Number(year) + (quarter === 'Q4' ? 1 : 0);
    start = new Date(firstYear, firstMonth, 1); end = new Date(firstYear, firstMonth + 3, 1);
  }
  if (start) { params.set('from', start.toISOString()); params.set('to', end.toISOString()); }
  if (sorting[0]) { params.set('sort', sorting[0].id); params.set('direction', sorting[0].desc ? 'desc' : 'asc'); }
  return params;
}
