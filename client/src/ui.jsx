// small pieces used on many screens

export const CATEGORIES = ['electrical', 'plumbing', 'hvac', 'network'];
export const PRIORITIES = ['urgent', 'normal', 'low'];
export const STATUSES = ['New', 'Triaged', 'Assigned', 'Resolved', 'Closed'];

export const formatTime = (value) => (value ? new Date(value).toLocaleString() : '-');

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      {error.message}
      {error.details && Array.isArray(error.details) && (
        <ul>{error.details.map((d) => <li key={d.field}>{d.field}: {d.message}</li>)}</ul>
      )}
    </div>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge status-${status.toLowerCase()}`}>{status}</span>;
}

export function OverdueBadge({ request }) {
  return request.is_overdue ? <span className="badge overdue">Overdue</span> : null;
}

export function Select({ value, onChange, options, empty }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}
