import { useEffect, useState } from 'react';
import { api } from '../api.js';
import {
  CATEGORIES, ErrorBox, OverdueBadge, PRIORITIES, Select, StatusBadge, formatDuration, formatTime,
} from '../ui.jsx';

export default function RequestDetail({ id, user }) {
  const [request, setRequest] = useState(null);
  const [error, setError] = useState(null);

  const load = () => api(`/requests/${id}`).then((r) => { setRequest(r); setError(null); }).catch(setError);
  useEffect(() => { load(); }, [id]);

  // every action: send it, then show the fresh request with its history
  async function run(path, method, body) {
    try {
      await api(path, { method, body });
      await load();
      return true;
    } catch (err) {
      setError(err);
      return false;
    }
  }

  if (!request) return <ErrorBox error={error} />;
  const r = request;
  const changeStatus = (body) => run(`/requests/${r.id}/status`, 'PATCH', { version: r.version, ...body });

  return (
    <section>
      <a href="#/requests">Back to queue</a>
      <h2>{r.reference}: {r.title} <StatusBadge status={r.status} /> <OverdueBadge request={r} /></h2>

      {error && (
        <div>
          <ErrorBox error={error} />
          {error.code === 'VERSION_CONFLICT' && <button onClick={load}>Reload the latest version</button>}
        </div>
      )}

      <div className="grid">
        <div className="card">
          <dl>
            <dt>Customer</dt><dd>{r.customer_name} ({r.customer_reference}), {r.customer_phone}</dd>
            <dt>Location</dt><dd>{r.location_label}: {r.location_address}</dd>
            <dt>Category</dt><dd>{r.category}</dd>
            <dt>Priority</dt><dd>{r.priority}</dd>
            <dt>Description</dt><dd>{r.description}</dd>
            <dt>Technician</dt><dd>{r.assignee_name || '-'}</dd>
            <dt>Created</dt><dd>{formatTime(r.created_at)}</dd>
            <dt>Due</dt><dd>{formatTime(r.due_at)}</dd>
            {r.resolved_at && (
              <>
                <dt>Resolved</dt>
                <dd>
                  {formatTime(r.resolved_at)} (resolution time {formatDuration(r.created_at, r.resolved_at)},{' '}
                  {new Date(r.resolved_at) <= new Date(r.due_at) ? 'within SLA' : 'after the due time'})
                </dd>
              </>
            )}
            {r.resolution_notes && <><dt>Resolution</dt><dd>{r.resolution_notes}</dd></>}
            {r.closed_at && <><dt>Closed</dt><dd>{formatTime(r.closed_at)}</dd></>}
            <dt>Version</dt><dd>{r.version}</dd>
          </dl>
        </div>
        <div className="card">
          <h3>Actions</h3>
          <Actions request={r} user={user} changeStatus={changeStatus} run={run} />
        </div>
      </div>

      <h3>History</h3>
      <ul className="history">
        {r.history.map((h) => (
          <li key={h.id}>
            <span className="time">{formatTime(h.created_at)}</span>{' '}
            <strong>{h.actor_name}</strong> ({h.actor_role}): {describe(h)}
            {h.note && <div className="note">{h.note}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function describe(h) {
  if (h.type === 'created') return 'created the request';
  if (h.type === 'progress_note') return 'added a progress note';
  if (h.type === 'updated') {
    return `corrected ${Object.entries(h.details || {})
      .map(([field, c]) => (field === 'locationId'
        ? `location from "${h.from_location_label}" to "${h.to_location_label}"`
        : `${field} from "${c.from}" to "${c.to}"`))
      .join(', ')}`;
  }
  if (h.type === 'reassigned') return `reassigned from ${h.from_assignee_name} to ${h.to_assignee_name}`;
  const to = h.to_assignee_name ? ` (technician: ${h.to_assignee_name})` : '';
  return `changed status from ${h.from_status} to ${h.to_status}${to}`;
}

// only the buttons this user may use at this status
function Actions({ request: r, user, changeStatus, run }) {
  const items = [];
  if (user.role === 'intake' && r.status === 'New') {
    items.push(<button key="triage" onClick={() => changeStatus({ status: 'Triaged' })}>Mark as Triaged</button>);
  }
  if (user.role === 'intake' && ['New', 'Triaged'].includes(r.status)) {
    items.push(<CorrectForm key="correct" request={r} run={run} />);
  }
  if (user.role === 'coordinator' && r.status === 'Triaged') {
    items.push(<AssignForm key="assign" request={r} changeStatus={changeStatus} />);
  }
  if (user.role === 'coordinator' && r.status === 'Assigned') {
    items.push(<AssignForm key="reassign" request={r} changeStatus={changeStatus} reassign />);
  }
  if (user.role === 'coordinator' && r.status === 'Resolved') {
    items.push(<button key="close" onClick={() => changeStatus({ status: 'Closed' })}>Close request</button>);
  }
  if (user.role === 'technician' && r.status === 'Assigned') {
    items.push(<NoteForm key="note" label="Add progress note"
      onSave={(note) => run(`/requests/${r.id}/progress`, 'POST', { note })} />);
    items.push(<NoteForm key="resolve" label="Resolve with notes"
      onSave={(notes) => changeStatus({ status: 'Resolved', notes })} />);
  }
  return items.length ? items : <p>No actions for you at this status.</p>;
}

function NoteForm({ label, onSave }) {
  const [text, setText] = useState('');
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      if (await onSave(text)) setText('');
    }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={label} />
      <button>{label}</button>
    </form>
  );
}

function AssignForm({ request, changeStatus, reassign = false }) {
  const [technicians, setTechnicians] = useState([]);
  const [assigneeId, setAssigneeId] = useState('');
  useEffect(() => { api('/technicians').then(setTechnicians).catch(() => {}); }, []);
  // only technicians with the skill for this category are offered,
  // and for a reassignment not the one who has it now
  const eligible = technicians.filter((t) => t.skills.includes(request.category)
    && t.id !== request.assignee_id);

  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      changeStatus({ status: 'Assigned', assigneeId: Number(assigneeId) });
    }}>
      {reassign && <h4>Reassign to another technician</h4>}
      <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} required>
        <option value="">Choose a technician ({request.category})</option>
        {eligible.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.skills.join(', ')})</option>)}
      </select>
      <button>{reassign ? 'Reassign' : 'Assign'}</button>
    </form>
  );
}

function CorrectForm({ request: r, run }) {
  const [form, setForm] = useState({
    title: r.title, description: r.description, category: r.category, priority: r.priority,
    locationId: r.location_id,
  });
  // only this customer's locations can be chosen
  const [locations, setLocations] = useState([]);
  useEffect(() => {
    api(`/customers/${r.customer_id}`).then((c) => setLocations(c.locations)).catch(() => {});
  }, [r.customer_id]);
  const set = (key) => (value) => setForm({ ...form, [key]: value });
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      run(`/requests/${r.id}`, 'PATCH', { version: r.version, ...form, locationId: Number(form.locationId) });
    }}>
      <h4>Correct details</h4>
      <label>Title <input value={form.title} onChange={(e) => set('title')(e.target.value)} /></label>
      <label>Description <textarea value={form.description} onChange={(e) => set('description')(e.target.value)} /></label>
      <label>Service location
        <select value={form.locationId} onChange={(e) => set('locationId')(e.target.value)}>
          {locations.length === 0 && <option value={r.location_id}>{r.location_label}</option>}
          {locations.map((l) => <option key={l.id} value={l.id}>{l.label}: {l.address}</option>)}
        </select>
      </label>
      <label>Category <Select value={form.category} onChange={set('category')} options={CATEGORIES} /></label>
      <label>Priority <Select value={form.priority} onChange={set('priority')} options={PRIORITIES} /></label>
      <button>Save correction</button>
    </form>
  );
}
