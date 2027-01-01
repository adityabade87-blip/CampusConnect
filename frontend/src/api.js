const configuredBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
let accessToken = null;
export const setAccessToken = token => { accessToken = token || null; };

function getBaseUrl() {
  if (!configuredBase) {
    throw new Error('VITE_API_URL must be configured for the CampusConnect API.');
  }

  let parsed;
  try {
    parsed = new URL(configuredBase);
  } catch {
    throw new Error('VITE_API_URL must be a valid absolute API URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('VITE_API_URL must use HTTP or HTTPS.');
  }
  if (import.meta.env.PROD && parsed.protocol !== 'https:') {
    throw new Error('The production CampusConnect API URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('VITE_API_URL must not contain credentials.');
  }

  return configuredBase;
}

export function getApiConfigurationError() {
  try {
    getBaseUrl();
    return '';
  } catch (error) {
    return error.message;
  }
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  try {
    let response;
    let base;
    try {
      base = getBaseUrl();
      response = await fetch(`${base}${path}`, {
        ...options, signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...options.headers },
      });
    } catch (error) {
      if (error.message?.startsWith('VITE_API_URL') || error.message?.startsWith('The production CampusConnect API URL')) {
        throw error;
      }
      if (error.name === 'AbortError') throw new Error(`CampusConnect API timed out (${base}).`);
      throw new Error(`Could not reach the CampusConnect API. ${error.message || ''}`.trim());
    }
    let payload = null;
    if (response.status !== 204) {
      const body = await response.text();
      if (body) { try { payload = JSON.parse(body); } catch { payload = { error: body.slice(0, 240) }; } }
    }
    if (!response.ok) {
      const error = new Error(typeof payload?.error === 'string' ? payload.error : `API returned status ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return payload;
  } finally { window.clearTimeout(timeout); }
}

export const api = {
  me: () => request('/api/me'),
  provisionProfile: () => request('/api/auth/profile', { method: 'POST', body: '{}' }),
  events: () => request('/api/events'),
  myEvents: () => request('/api/my/events'),
  myRegistrations: () => request('/api/me/registrations'),
  participants: eventId => request(`/api/events/${eventId}/registrations`),
  register: eventId => request('/api/registrations', { method: 'POST', body: JSON.stringify({ event_id: eventId }) }),
  deregister: id => request(`/api/registrations/${id}`, { method: 'DELETE' }),
  createEvent: data => request('/api/events', { method: 'POST', body: JSON.stringify(data) }),
  updateEvent: (id, data) => request(`/api/events/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteEvent: id => request(`/api/events/${id}`, { method: 'DELETE' }),
};
