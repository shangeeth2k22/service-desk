import { useEffect, useState } from 'react';
import { api, query } from '../api.js';
import { CATEGORIES, ErrorBox, PRIORITIES, Select } from '../ui.jsx';

export default function NewRequest() {
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customer, setCustomer] = useState(null);
  const [form, setForm] = useState({
    locationId: '', category: 'electrical', priority: 'normal', title: '', description: '',
  });
  // one id for this form: pressing Save twice (or a retry) cannot make two requests
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      api(`/customers${query({ search })}`)
        .then((list) => setCustomers(list.filter((c) => c.status === 'active')))
        .catch(setError);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  async function pick(id) {
    const full = await api(`/customers/${id}`);
    setCustomer(full);
    setForm({ ...form, locationId: full.locations[0]?.id || '' });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api('/requests', {
        method: 'POST',
        body: { ...form, clientRequestId, customerId: customer.id, locationId: Number(form.locationId) },
      });
      window.location.hash = `#/requests/${created.id}`;
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const set = (key) => (value) => setForm({ ...form, [key]: value });

  return (
    <section>
      <h2>New service request</h2>
      {!customer ? (
        <div className="card">
          <h3>1. Find the customer</h3>
          <input placeholder="Name, reference, phone or email" value={search}
            onChange={(e) => setSearch(e.target.value)} autoFocus />
          <ul className="pick">
            {customers.map((c) => (
              <li key={c.id}><button onClick={() => pick(c.id)}>{c.reference} {c.name} ({c.phone})</button></li>
            ))}
          </ul>
          <p>Not in the list? <a href="#/customers">Add a new customer</a> first.</p>
        </div>
      ) : (
        <form className="card stack" onSubmit={submit}>
          <h3>2. Request details for {customer.name} <button type="button" onClick={() => setCustomer(null)}>Change</button></h3>
          <label>Service location
            <select value={form.locationId} onChange={(e) => set('locationId')(e.target.value)} required>
              <option value="">Choose a location</option>
              {customer.locations.map((l) => <option key={l.id} value={l.id}>{l.label}: {l.address}</option>)}
            </select>
          </label>
          {customer.locations.length === 0 && (
            <p>This customer has no locations. <a href={`#/customers/${customer.id}`}>Add one</a>.</p>
          )}
          <label>Category <Select value={form.category} onChange={set('category')} options={CATEGORIES} /></label>
          <label>Priority <Select value={form.priority} onChange={set('priority')} options={PRIORITIES} /></label>
          <label>Title <input value={form.title} onChange={(e) => set('title')(e.target.value)} /></label>
          <label>Description <textarea value={form.description} onChange={(e) => set('description')(e.target.value)} /></label>
          <ErrorBox error={error} />
          <button disabled={busy}>Create request</button>
        </form>
      )}
    </section>
  );
}
