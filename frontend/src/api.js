import { io } from 'socket.io-client';

const API_BASE = '/api';

export function getToken() {
  return localStorage.getItem('queease_token');
}

export function setToken(token) {
  if (token) localStorage.setItem('queease_token', token);
  else localStorage.removeItem('queease_token');
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers
    });
  } catch {
    throw new Error('Cannot reach the QueEase backend server. Make sure the backend is running on port 5000.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!response.ok) throw new Error('Failed to download report.');
    return response.text();
  }

  const rawText = await response.text();
  if (!rawText) {
    if (!response.ok) {
      throw new Error(
        `Backend returned an empty response (HTTP ${response.status}). Make sure the QueEase backend is running on port 5000.`
      );
    }
    return {};
  }

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      `Unexpected server response (HTTP ${response.status}). Make sure the QueEase backend is running on port 5000.`
    );
  }

  if (!response.ok) {
    throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  }
  return data;
}

export function createSocket(token) {
  return io('/', {
    auth: { token },
    transports: ['websocket', 'polling']
  });
}
