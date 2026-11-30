"use client";

const DATABASE_NAME = "friday-device-identity";
const STORE_NAME = "keys";
const DEVICE_KEY_ID = "primary";

type StoredDeviceKey = {
  id: string;
  deviceId: string;
  privateKey: CryptoKey;
  publicKey: string;
  createdAt: string;
};

function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open secure device-key storage."));
    request.onblocked = () => reject(new Error("Device-key storage is blocked by another browser tab."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openKeyDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Device-key storage operation failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Device-key storage transaction aborted."));
    });
  } finally {
    database.close();
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function getStoredDeviceKey(): Promise<StoredDeviceKey | null> {
  if (!("indexedDB" in window) || !("crypto" in window) || !window.crypto.subtle) {
    throw new Error("This browser does not provide the secure storage required for device identity.");
  }
  return (await withStore<StoredDeviceKey | undefined>("readonly", store => store.get(DEVICE_KEY_ID))) ?? null;
}

export async function createAndStoreDeviceKey(forceNew = false): Promise<StoredDeviceKey> {
  if (!window.isSecureContext || !window.crypto?.subtle || !("indexedDB" in window)) {
    throw new Error("Device registration requires HTTPS and browser secure storage.");
  }
  if (typeof CryptoKey === "undefined") throw new Error("This browser cannot store cryptographic device keys.");

  const existing = await getStoredDeviceKey();
  if (existing && !forceNew) return existing;

  let generated: CryptoKeyPair;
  try {
    generated = await window.crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as CryptoKeyPair;
  } catch {
    throw new Error("This browser does not support Ed25519 device keys. Use a current Chrome, Edge or Firefox browser.");
  }

  const publicDer = new Uint8Array(await window.crypto.subtle.exportKey("spki", generated.publicKey));
  const privateDer = await window.crypto.subtle.exportKey("pkcs8", generated.privateKey);
  let privateKey: CryptoKey;
  try {
    privateKey = await window.crypto.subtle.importKey(
      "pkcs8",
      privateDer,
      { name: "Ed25519" },
      false,
      ["sign"]
    );
  } finally {
    new Uint8Array(privateDer).fill(0);
  }

  const deviceId = `web:${crypto.randomUUID()}`;
  const record: StoredDeviceKey = {
    id: DEVICE_KEY_ID,
    deviceId,
    privateKey,
    publicKey: toBase64(publicDer),
    createdAt: new Date().toISOString()
  };
  await withStore<IDBValidKey>("readwrite", store => store.put(record));
  return record;
}

export async function signDeviceChallenge(privateKey: CryptoKey, message: string): Promise<string> {
  const signature = new Uint8Array(await window.crypto.subtle.sign(
    { name: "Ed25519" },
    privateKey,
    new TextEncoder().encode(message)
  ));
  return toBase64Url(signature);
}

export function detectDevicePlatform(): string {
  const userAgent = navigator.userAgent.toLowerCase();
  if (/android/.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/.test(userAgent)) return "ios";
  if (/windows/.test(userAgent)) return "windows";
  if (/macintosh|mac os/.test(userAgent)) return "macos";
  if (/linux/.test(userAgent)) return "linux";
  return "web";
}

export function defaultDeviceName(): string {
  const platform = detectDevicePlatform();
  const names: Record<string, string> = {
    android: "Android phone",
    ios: "Apple mobile device",
    windows: "Windows computer",
    macos: "Mac computer",
    linux: "Linux computer",
    web: "Web browser"
  };
  return names[platform] ?? "FRIDAY device";
}
