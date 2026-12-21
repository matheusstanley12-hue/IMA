'use client';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ?? 'http://localhost:4000';

export interface StoredSession {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: 'ADMIN' | 'MANAGER' | 'SUPERVISOR' | 'PCM' | 'INSPECTOR' | 'CLIENT';
    clientId: string | null;
  };
}

const SESSION_KEY = 'proflux_session_v1';

export function getSession(): StoredSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    window.localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function setSession(session: StoredSession): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(SESSION_KEY);
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit & { rawResponse?: boolean }
): Promise<T> {
  const session = getSession();
  const headers = new Headers(options?.headers);
  if (session?.token) {
    headers.set('Authorization', `Bearer ${session.token}`);
  }
  if (options?.body !== undefined && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error('Não foi possível conectar à API Proflux (porta 4000). Verifique se o servidor está ativo.');
  }

  if (res.status === 401 && path !== '/api/auth/login') {
    clearSession();
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  if (options?.rawResponse) {
    return res as unknown as T;
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim().length > 0
        ? data.error
        : `Erro HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const res = await apiFetch<Response>(path, { rawResponse: true });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Falha ao baixar arquivo (${res.status})`);
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}
