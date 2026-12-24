import { useEffect, useState } from 'react';
import { session } from './api.js';
import Login from './pages/Login.jsx';
import Queue from './pages/Queue.jsx';
import RequestDetail from './pages/RequestDetail.jsx';
import NewRequest from './pages/NewRequest.jsx';
import Customers from './pages/Customers.jsx';
import CustomerDetail from './pages/CustomerDetail.jsx';
import DemoClock from './pages/DemoClock.jsx';

// the part after # in the address, for example "#/requests/3"
function useHash() {
  const [hash, setHash] = useState(window.location.hash || '#/requests');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/requests');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  const [user, setUser] = useState(() => session.get()?.user || null);

  if (!user || hash === '#/login') {
    return (
      <Login onLogin={(data) => {
        session.set(data);
        setUser(data.user);
        window.location.hash = '#/requests';
      }} />
    );
  }

  const logout = () => {
    session.clear();
    setUser(null);
  };

  const [, page, id] = hash.split('/');
  let screen = <Queue user={user} />;
  if (page === 'requests' && id) screen = <RequestDetail id={id} user={user} />;
  if (page === 'new' && user.role === 'intake') screen = <NewRequest />;
  if (page === 'customers' && user.role !== 'technician') {
    screen = id ? <CustomerDetail id={id} user={user} /> : <Customers user={user} />;
  }

  return (
    <div className="app">
      <header>
        <strong>Service Desk</strong>
        <nav>
          <a href="#/requests">Requests</a>
          {user.role === 'intake' && <a href="#/new">New request</a>}
          {user.role !== 'technician' && <a href="#/customers">Customers</a>}
        </nav>
        <span className="who">{user.name} ({user.role})</span>
        <button onClick={logout}>Log out</button>
      </header>
      <DemoClock user={user} />
      <main key={hash}>{screen}</main>
    </div>
  );
}
