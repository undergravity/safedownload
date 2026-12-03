import {
  DEFAULT_PROVIDER_ID,
  EncryptedSecretEntry,
  EncryptedVaultV2,
  SecretMode,
  VaultStatus,
} from '../types';
import { t } from './i18n';

const LEGACY_SECRET_KEY = 'safedownload_secret_v1';
const VAULT_STORAGE_KEY = 'safedownload_vault_v2';
const DEVICE_PEPPER_KEY = 'safedownload_device_pepper_v1';
const SESSION_PASSPHRASE_KEY = 'safedownload_session_passphrase_v2';

const PBKDF2_ITERATIONS_DEVICE = 100_000;
const PBKDF2_ITERATIONS_PASSPHRASE = 600_000;

interface LegacySecretV1 {
  version: 1;
  mode: SecretMode;
  salt: string;
  iv: string;
  ciphertext: string;
  maskedKey: string;
  updatedAt: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return '••••' + trimmed.slice(-2);
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function getOrCreateDeviceSecretMaterial(): Promise<string> {
  const stored = await chrome.storage.local.get(DEVICE_PEPPER_KEY);
  let pepper = stored[DEVICE_PEPPER_KEY] as string | undefined;
  if (!pepper) {
    const randomBytes = crypto.getRandomValues(new Uint8Array(32));
    pepper = bytesToBase64(randomBytes);
    await chrome.storage.local.set({ [DEVICE_PEPPER_KEY]: pepper });
  }
  const runtimeId = chrome?.runtime?.id || 'safedownload-local';
  return `${runtimeId}:${pepper}`;
}

async function deriveAesKey(
  secretInput: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretInput),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptSingleValue(
  plaintext: string,
  secretMaterial: string,
  iterations: number,
): Promise<EncryptedSecretEntry> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(secretMaterial, salt, iterations);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    new TextEncoder().encode(plaintext),
  );

  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    maskedKey: maskApiKey(plaintext),
    updatedAt: Date.now(),
  };
}

async function decryptSingleValue(
  entry: EncryptedSecretEntry,
  secretMaterial: string,
  iterations: number,
): Promise<string> {
  const salt = base64ToBytes(entry.salt);
  const iv = base64ToBytes(entry.iv);
  const ciphertext = base64ToBytes(entry.ciphertext);
  const aesKey = await deriveAesKey(secretMaterial, salt, iterations);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(ciphertext),
  );
  return new TextDecoder().decode(decryptedBuffer);
}

async function getOrMigrateVault(): Promise<EncryptedVaultV2> {
  const stored = await chrome.storage.local.get([VAULT_STORAGE_KEY, LEGACY_SECRET_KEY]);
  const v2 = stored[VAULT_STORAGE_KEY] as EncryptedVaultV2 | undefined;
  if (v2 && v2.version === 2 && v2.entries) {
    return v2;
  }

  const legacy = stored[LEGACY_SECRET_KEY] as LegacySecretV1 | undefined;
  if (legacy && legacy.version === 1 && legacy.ciphertext) {
    const migrated: EncryptedVaultV2 = {
      version: 2,
      mode: legacy.mode,
      entries: {
        [DEFAULT_PROVIDER_ID]: {
          salt: legacy.salt,
          iv: legacy.iv,
          ciphertext: legacy.ciphertext,
          maskedKey: legacy.maskedKey,
          updatedAt: legacy.updatedAt,
        },
      },
    };
    await chrome.storage.local.set({ [VAULT_STORAGE_KEY]: migrated });
    await chrome.storage.local.remove(LEGACY_SECRET_KEY);
    return migrated;
  }

  return {
    version: 2,
    mode: 'device',
    entries: {},
  };
}

async function getActiveSecretMaterial(
  mode: SecretMode,
): Promise<{ ok: true; secret: string; iterations: number } | { ok: false; reason: 'locked' }> {
  if (mode === 'device') {
    const secret = await getOrCreateDeviceSecretMaterial();
    return { ok: true, secret, iterations: PBKDF2_ITERATIONS_DEVICE };
  }
  const session = await chrome.storage.session.get(SESSION_PASSPHRASE_KEY);
  const passphrase = session[SESSION_PASSPHRASE_KEY] as string | undefined;
  if (!passphrase) {
    return { ok: false, reason: 'locked' };
  }
  return { ok: true, secret: passphrase, iterations: PBKDF2_ITERATIONS_PASSPHRASE };
}

/**
 * 为指定 Provider 加密保存 API Key（仅存 chrome.storage.local，绝不使用 storage.sync）
 */
export async function saveProviderApiKey(
  providerId: string,
  rawApiKey: string,
): Promise<VaultStatus> {
  const trimmed = rawApiKey.trim();
  if (!trimmed) {
    throw new Error(t('errKeyEmpty'));
  }

  const vault = await getOrMigrateVault();
  const mat = await getActiveSecretMaterial(vault.mode);
  if (!mat.ok) {
    throw new Error(t('errVaultLockedSave'));
  }

  const entry = await encryptSingleValue(trimmed, mat.secret, mat.iterations);
  vault.entries[providerId] = entry;
  await chrome.storage.local.set({ [VAULT_STORAGE_KEY]: vault });
  return getVaultStatus();
}

export async function removeProviderApiKey(providerId: string): Promise<VaultStatus> {
  const vault = await getOrMigrateVault();
  delete vault.entries[providerId];
  await chrome.storage.local.set({ [VAULT_STORAGE_KEY]: vault });
  return getVaultStatus();
}

/**
 * 切换加密模式（设备加密 <-> 主密码锁定），并将全部已有 Key 重新加密迁移
 */
export async function switchVaultMode(
  targetMode: SecretMode,
  newPassphrase?: string,
  currentPassphrase?: string,
): Promise<VaultStatus> {
  const vault = await getOrMigrateVault();

  // 先解密出当前所有明文 Key（仅在内存中短暂停留）
  const plainKeys: Record<string, string> = {};
  const entryIds = Object.keys(vault.entries);

  if (entryIds.length > 0) {
    let oldSecret: string;
    let oldIter: number;
    if (vault.mode === 'device') {
      oldSecret = await getOrCreateDeviceSecretMaterial();
      oldIter = PBKDF2_ITERATIONS_DEVICE;
    } else {
      const session = await chrome.storage.session.get(SESSION_PASSPHRASE_KEY);
      const pwd = currentPassphrase || (session[SESSION_PASSPHRASE_KEY] as string | undefined);
      if (!pwd) {
        throw new Error(t('errVaultUnlockBeforeSwitch'));
      }
      oldSecret = pwd;
      oldIter = PBKDF2_ITERATIONS_PASSPHRASE;
    }

    for (const id of entryIds) {
      try {
        plainKeys[id] = await decryptSingleValue(vault.entries[id], oldSecret, oldIter);
      } catch {
        throw new Error(t('errVaultWrongOldPass'));
      }
    }
  }

  // 再用目标模式重新加密所有 Key
  let nextSecret: string;
  let nextIter: number;
  if (targetMode === 'passphrase') {
    if (!newPassphrase || newPassphrase.length < 6) {
      throw new Error(t('errPassTooShort'));
    }
    nextSecret = newPassphrase;
    nextIter = PBKDF2_ITERATIONS_PASSPHRASE;
  } else {
    nextSecret = await getOrCreateDeviceSecretMaterial();
    nextIter = PBKDF2_ITERATIONS_DEVICE;
  }

  const nextEntries: Record<string, EncryptedSecretEntry> = {};
  for (const [id, rawKey] of Object.entries(plainKeys)) {
    nextEntries[id] = await encryptSingleValue(rawKey, nextSecret, nextIter);
  }

  const nextVault: EncryptedVaultV2 = {
    version: 2,
    mode: targetMode,
    entries: nextEntries,
  };
  await chrome.storage.local.set({ [VAULT_STORAGE_KEY]: nextVault });

  if (targetMode === 'passphrase' && newPassphrase) {
    await chrome.storage.session.set({ [SESSION_PASSPHRASE_KEY]: newPassphrase });
  } else {
    await chrome.storage.session.remove(SESSION_PASSPHRASE_KEY);
  }

  return getVaultStatus();
}

/**
 * 仅限 Background SW 或 Options 测速时调用，绝不传入 Content Script
 */
export async function getDecryptedProviderKey(providerId: string): Promise<{
  status: 'ok' | 'missing' | 'locked';
  apiKey?: string;
}> {
  const vault = await getOrMigrateVault();
  const entry = vault.entries[providerId];
  if (!entry) {
    return { status: 'missing' };
  }

  const mat = await getActiveSecretMaterial(vault.mode);
  if (!mat.ok) {
    return { status: 'locked' };
  }

  try {
    const apiKey = await decryptSingleValue(entry, mat.secret, mat.iterations);
    return { status: 'ok', apiKey };
  } catch {
    return { status: 'locked' };
  }
}

export async function unlockVaultWithPassphrase(passphrase: string): Promise<boolean> {
  const vault = await getOrMigrateVault();
  if (vault.mode !== 'passphrase') {
    return true;
  }

  const firstEntry = Object.values(vault.entries)[0];
  if (!firstEntry) {
    await chrome.storage.session.set({ [SESSION_PASSPHRASE_KEY]: passphrase });
    return true;
  }

  try {
    await decryptSingleValue(firstEntry, passphrase, PBKDF2_ITERATIONS_PASSPHRASE);
    await chrome.storage.session.set({ [SESSION_PASSPHRASE_KEY]: passphrase });
    return true;
  } catch {
    return false;
  }
}

export async function lockVaultSession(): Promise<void> {
  await chrome.storage.session.remove(SESSION_PASSPHRASE_KEY);
}

export async function clearAllStoredKeys(): Promise<void> {
  await chrome.storage.local.remove([VAULT_STORAGE_KEY, LEGACY_SECRET_KEY]);
  await chrome.storage.session.remove(SESSION_PASSPHRASE_KEY);
}

export async function getVaultStatus(): Promise<VaultStatus> {
  const vault = await getOrMigrateVault();
  const maskedKeys: Record<string, string> = {};
  for (const [id, entry] of Object.entries(vault.entries)) {
    maskedKeys[id] = entry.maskedKey;
  }

  let isUnlocked = true;
  if (vault.mode === 'passphrase') {
    const session = await chrome.storage.session.get(SESSION_PASSPHRASE_KEY);
    isUnlocked = Boolean(session[SESSION_PASSPHRASE_KEY]);
  }

  return {
    mode: vault.mode,
    isUnlocked,
    maskedKeys,
    hasAnyKey: Object.keys(maskedKeys).length > 0,
  };
}
