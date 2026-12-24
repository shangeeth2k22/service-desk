import { useEffect, useState } from 'react';
import { api } from '../api.js';

// shows the server time; the coordinator can move it forward for the demo.
// hidden when the server runs without DEMO_CLOCK=true (the route is then 404)
export default function DemoClock({ user }) {
  const [clock, setClock] = useState(null);

  useEffect(() => { api('/demo/clock').then(setClock).catch(() => setClock(null)); }, []);
  if (!clock) return null;

  async function set(now) {
    setClock(await api('/demo/clock', { method: 'PUT', body: { now } }));
    window.location.reload(); // show every screen with the new time
  }
  const later = (hours) => new Date(new Date(clock.now).getTime() + hours * 3600 * 1000).toISOString();

  return (
    <div className="demo-clock">
      Demo clock: {new Date(clock.now).toLocaleString()} {clock.fixed ? '(fixed)' : '(real time)'}
      {user.role === 'coordinator' && (
        <>
          <button onClick={() => set(later(1))}>+1 hour</button>
          <button onClick={() => set(later(24))}>+1 day</button>
          <button onClick={() => set(null)}>Back to real time</button>
        </>
      )}
    </div>
  );
}
