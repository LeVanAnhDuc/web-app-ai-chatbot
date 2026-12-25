import { apiFetch } from '@/libs/api';

interface Credentials {
  email: string;
  password: string;
}

export const postLogin = (credentials: Credentials) =>
  apiFetch('/auth/login', { method: 'POST', body: JSON.stringify(credentials) });

export const postRegister = (credentials: Credentials) =>
  apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(credentials) });

export const postLogout = () => apiFetch('/auth/logout', { method: 'POST' });
