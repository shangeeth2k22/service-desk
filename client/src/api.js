// the Express server; change with VITE_API_URL if it runs somewhere else
const BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export const session = {
  get: () => JSON.parse(localStorage.getItem('session') || 'null'),
  set: (value) => localStorage.setItem('session', JSON.stringify(value)),
  clear: () => localStorage.removeItem('session'),
};

// an error from the server, with its code (for example VERSION_CONFLICT)
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = session.get()?.token;
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { error: { message: 'Cannot reach the server. Is it running?' } });
  }
  const data = await res.json().catch(() => null);

  // the login ran out: go back to the login screen
  if (res.status === 401 && path !== '/auth/login') {
    session.clear();
    window.location.hash = '#/login';
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// "?a=1&b=2" from an object, skipping empty values
export function query(params) {
  const s = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value !== undefined && value !== null) s.set(key, value);
  }
  const text = s.toString();
  return text ? `?${text}` : '';
}
