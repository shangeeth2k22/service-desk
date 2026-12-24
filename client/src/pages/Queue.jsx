import { useEffect, useState } from 'react';
import { api, query } from '../api.js';
import {
  ErrorBox, OverdueBadge, PRIORITIES, STATUSES, Select, StatusBadge, formatTime,
} from '../ui.jsx';

const PAGE_SIZE = 10;

export default function Queue({ user }) {
  const [filters, setFilters] = useState({ search: '', status: '', priority: '', overdue: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  // changing a filter goes back to page 1
  const setFilter = (key) => (value) => { setFilters({ ...filters, [key]: value }); setPage(1); };

  useEffect(() => {
    // wait a little while the user types in the search box
    const timer = setTimeout(() => {
      api(`/requests${query({ ...filters, page, pageSize: PAGE_SIZE })}`)
        .then((d) => { setData(d); setError(null); })
        .catch(setError);
    }, 250);
    return () => clearTimeout(timer);
  }, [filters, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <section>
      <h2>{user.role === 'technician' ? 'My assigned requests' : 'Request queue'}</h2>
      <div className="filters">
        <input placeholder="Search reference, title or customer" value={filters.search}
          onChange={(e) => setFilter('search')(e.target.value)} />
        <Select value={filters.status} onChange={setFilter('status')} options={STATUSES} empty="Any status" />
        <Select value={filters.priority} onChange={setFilter('priority')} options={PRIORITIES} empty="Any priority" />
        <select value={filters.overdue} onChange={(e) => setFilter('overdue')(e.target.value)}>
          <option value="">Overdue or not</option>
          <option value="true">Only overdue</option>
          <option value="false">Not overdue</option>
        </select>
      </div>
      <ErrorBox error={error} />
      {data && (
        <>
          {/* counts for the current filters, from the server */}
          <div className="counts">
            {STATUSES.map((s) => (
              <span key={s}><StatusBadge status={s} /> {data.statusCounts[s]}</span>
            ))}
            <span>Total {data.total}</span>
          </div>
          <table>
            <thead>
              <tr><th>Reference</th><th>Title</th><th>Customer</th><th>Location</th><th>Category</th>
                <th>Priority</th><th>Status</th><th>Technician</th><th>Due</th></tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id} className={r.is_overdue ? 'late' : ''}
                  onClick={() => { window.location.hash = `#/requests/${r.id}`; }}>
                  <td><a href={`#/requests/${r.id}`}>{r.reference}</a></td>
                  <td>{r.title}</td>
                  <td>{r.customer_name}</td>
                  <td title={r.location_address}>{r.location_label}</td>
                  <td>{r.category}</td>
                  <td>{r.priority}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>{r.assignee_name || '-'}</td>
                  <td>{formatTime(r.due_at)} <OverdueBadge request={r} /></td>
                </tr>
              ))}
              {data.items.length === 0 && <tr><td colSpan="9">No requests found</td></tr>}
            </tbody>
          </table>
          <div className="pager">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span>Page {page} of {pages} ({data.total} {data.total === 1 ? 'request' : 'requests'})</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      )}
    </section>
  );
}
