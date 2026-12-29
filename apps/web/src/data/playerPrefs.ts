export const PLAYER_NAME_STORAGE_KEY = 'parabox_player_name';
export const CLIENT_ID_STORAGE_KEY = 'parabox_client_id';
export const AUTH_TOKEN_STORAGE_KEY = 'parabox_auth_token';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readStorage(key: string): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(key)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, trimmed);
    }
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function loadPlayerName(): string {
  return readStorage(PLAYER_NAME_STORAGE_KEY);
}

export function savePlayerName(name: string): void {
  writeStorage(PLAYER_NAME_STORAGE_KEY, name);
}

export function loadAuthToken(): string {
  return readStorage(AUTH_TOKEN_STORAGE_KEY);
}

export function saveAuthToken(token: string): void {
  writeStorage(AUTH_TOKEN_STORAGE_KEY, token);
}

export function getOrCreateClientId(): string {
  const existing = readStorage(CLIENT_ID_STORAGE_KEY);
  if (UUID_REGEX.test(existing)) {
    return existing;
  }
  const created = generateUuidV4();
  writeStorage(CLIENT_ID_STORAGE_KEY, created);
  return created;
}

export function clearPlayerSession(): void {
  writeStorage(AUTH_TOKEN_STORAGE_KEY, '');
  writeStorage(PLAYER_NAME_STORAGE_KEY, '');
}
