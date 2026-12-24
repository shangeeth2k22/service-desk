import { useState } from 'react';
import { api } from '../api.js';
import { ErrorBox } from '../ui.jsx';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onLogin(await api('/auth/login', { method: 'POST', body: { username, password } }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card login" onSubmit={submit}>
      <h1>Service Desk</h1>
      <label>Username <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus /></label>
      <label>Password <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <ErrorBox error={error} />
      <button disabled={busy}>Log in</button>
      <p className="hint">Demo users: intake, coord, tech1, tech2, tech3 (password in the README)</p>
    </form>
  );
}
