// small pieces used on many screens

export const CATEGORIES = ['electrical', 'plumbing', 'hvac', 'network'];
export const PRIORITIES = ['urgent', 'normal', 'low'];
export const STATUSES = ['New', 'Triaged', 'Assigned', 'Resolved', 'Closed'];

export const formatTime = (value) => (value ? new Date(value).toLocaleString() : '-');

// time between two moments, for example "1 d 2 h 5 min"
export function formatDuration(from, to) {
  const minutes = Math.round((new Date(to) - new Date(from)) / 60000);
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return [d && `${d} d`, h && `${h} h`, `${m} min`].filter(Boolean).join(' ');
}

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
