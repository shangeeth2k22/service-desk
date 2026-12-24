import { useEffect, useState } from 'react';
import { api, query } from '../api.js';
import { ErrorBox } from '../ui.jsx';

export default function Customers({ user }) {
  const [search, setSearch] = useState('');
  const [list, setList] = useState([]);
  const [error, setError] = useState(null);

  const load = () => api(`/customers${query({ search })}`).then(setList).catch(setError);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <section>
      <h2>Customers</h2>
      <input placeholder="Search name, reference, phone or email" value={search}
        onChange={(e) => setSearch(e.target.value)} />
      <ErrorBox error={error} />
      <table>
        <thead><tr><th>Reference</th><th>Name</th><th>Phone</th><th>Email</th><th>Status</th></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id} onClick={() => { window.location.hash = `#/customers/${c.id}`; }}>
              <td><a href={`#/customers/${c.id}`}>{c.reference}</a></td>
              <td>{c.name}</td><td>{c.phone}</td><td>{c.email}</td><td>{c.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {user.role === 'intake' && <NewCustomer onCreated={load} />}
    </section>
  );
}

function NewCustomer({ onCreated }) {
  const empty = { name: '', phone: '', email: '' };
  const [form, setForm] = useState(empty);
  const [duplicates, setDuplicates] = useState(null);
  const [error, setError] = useState(null);

  async function save(confirmDuplicate) {
    setError(null);
    try {
      const created = await api('/customers', { method: 'POST', body: { ...form, confirmDuplicate } });
      setForm(empty);
      setDuplicates(null);
      onCreated();
      window.location.hash = `#/customers/${created.id}`;
    } catch (err) {
      // same phone or email found: show them and ask before saving
      if (err.code === 'POSSIBLE_DUPLICATE') setDuplicates(err.details.duplicates);
      else setError(err);
    }
  }

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <h3>Add a customer</h3>
      <label>Name <input value={form.name} onChange={set('name')} /></label>
      <label>Phone <input value={form.phone} onChange={set('phone')} placeholder="077 123 4567" /></label>
      <label>Email <input value={form.email} onChange={set('email')} /></label>
      <ErrorBox error={error} />
      {duplicates ? (
        <div className="warning">
          <p>A customer with this phone or email already exists:</p>
          <ul>{duplicates.map((d) => (
            <li key={d.id}><a href={`#/customers/${d.id}`}>{d.reference} {d.name}</a> ({d.phone}, {d.email})</li>
          ))}</ul>
          <button type="button" onClick={() => save(true)}>It is a different customer, save anyway</button>
          <button type="button" onClick={() => setDuplicates(null)}>Cancel</button>
        </div>
      ) : (
        <button>Save customer</button>
      )}
    </form>
  );
}
