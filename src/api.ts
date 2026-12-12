// In-memory Bearer token client (never persists auth tokens in localStorage or sessionStorage)
let authToken: string | null = null;
let activeSchoolOverride: number | null = null;

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(url: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(url)) {
    return url;
  }
  return url.startsWith('/') ? `${API_BASE_URL}${url}` : `${API_BASE_URL}/${url}`;
}

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setActiveSchoolOverride(schoolId: number | null): void {
  activeSchoolOverride = schoolId;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  if (activeSchoolOverride !== null) {
    headers['X-School-Id'] = String(activeSchoolOverride);
  }
  return headers;
}

export async function apiJson<T = unknown>(url: string, options?: RequestInit): Promise<T> {
  const resp = await fetch(resolveApiUrl(url), {
    ...options,
    headers: buildHeaders({
      'Content-Type': 'application/json',
      ...((options?.headers as Record<string, string>) ?? {}),
    }),
  });
  const text = await resp.text();
  let data: unknown = {};
  let parsedJson = true;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    parsedJson = false;
    data = { error: text };
  }
  if (!resp.ok) {
    const errMsg = (data as { error?: string })?.error || `Request failed (${resp.status})`;
    throw new Error(errMsg);
  }
  if (!parsedJson) {
    throw new Error('Unexpected non-JSON API response received.');
  }
  return data as T;
}

export async function apiFormData<T = unknown>(url: string, formData: FormData): Promise<T> {
  const resp = await fetch(resolveApiUrl(url), {
    method: 'POST',
    headers: buildHeaders(),
    body: formData,
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || `Upload failed (${resp.status})`);
  }
  return data as T;
}

export async function fetchAuthenticatedBlob(url: string): Promise<{ blobUrl: string; mimeType: string }> {
  const resp = await fetch(resolveApiUrl(url), { headers: buildHeaders() });
  if (!resp.ok) {
    let errText = `Download failed (${resp.status})`;
    try {
      const j = await resp.json();
      if (j?.error) errText = j.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(errText);
  }
  const blob = await resp.blob();
  return { blobUrl: URL.createObjectURL(blob), mimeType: blob.type };
}
