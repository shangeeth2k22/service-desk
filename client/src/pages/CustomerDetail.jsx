import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox } from '../ui.jsx';

export default function CustomerDetail({ id, user }) {
  const [customer, setCustomer] = useState(null);
  const [error, setError] = useState(null);

  const load = () => api(`/customers/${id}`).then(setCustomer).catch(setError);
  useEffect(() => { load(); }, [id]);

  async function deactivate() {
    if (!window.confirm('Make this customer inactive? Their history is kept.')) return;
    try {
      await api(`/customers/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err);
    }
  }

  if (!customer) return <ErrorBox error={error} />;
  const c = customer;
  const canEdit = user.role === 'intake' && c.status === 'active';

  return (
    <section>
      <a href="#/customers">Back to customers</a>
      <h2>{c.reference}: {c.name} <span className="badge">{c.status}</span></h2>
      <p>{c.phone}, {c.email}</p>
      <ErrorBox error={error} />
      <h3>Service locations</h3>
      <ul>
        {c.locations.map((l) => (
          <li key={l.id}>
            <strong>{l.label}</strong>: {l.address}
            {l.contacts.map((p) => <div key={p.id} className="note">Contact: {p.name}, {p.phone} {p.email}</div>)}
          </li>
        ))}
        {c.locations.length === 0 && <li>No locations yet</li>}
      </ul>
      {canEdit && <NewLocation customerId={c.id} onAdded={load} />}
      {canEdit && <button className="danger" onClick={deactivate}>Make inactive</button>}
    </section>
  );
}

function NewLocation({ customerId, onAdded }) {
  const empty = { label: '', address: '', name: '', phone: '', email: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const contact = { name: form.name, phone: form.phone };
    if (form.email) contact.email = form.email;
    try {
      await api(`/customers/${customerId}/locations`, {
        method: 'POST', body: { label: form.label, address: form.address, contact },
      });
      setForm(empty);
      onAdded();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h3>Add a location</h3>
      <label>Label <input value={form.label} onChange={set('label')} placeholder="Head office" /></label>
      <label>Address <input value={form.address} onChange={set('address')} /></label>
      <label>Contact name <input value={form.name} onChange={set('name')} /></label>
      <label>Contact phone <input value={form.phone} onChange={set('phone')} /></label>
      <label>Contact email (optional) <input value={form.email} onChange={set('email')} /></label>
      <ErrorBox error={error} />
      <button>Add location</button>
    </form>
  );
}
