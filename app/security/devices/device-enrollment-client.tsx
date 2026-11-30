"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  createAndStoreDeviceKey,
  defaultDeviceName,
  detectDevicePlatform,
  getStoredDeviceKey,
  signDeviceChallenge
} from "@/lib/security/browser-device-key";

type DeviceKey = NonNullable<Awaited<ReturnType<typeof getStoredDeviceKey>>>;
type DeviceRecord = { device_id: string; status: string; device_name: string; platform?: string; created_at?: string };

export default function DeviceEnrollmentClient() {
  const [deviceKey, setDeviceKey] = useState<DeviceKey | null>(null);
  const [deviceName, setDeviceName] = useState("FRIDAY device");
  const [registered, setRegistered] = useState(false);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [revoked, setRevoked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    async function initialise() {
      try {
        const [stored, response] = await Promise.all([
          getStoredDeviceKey(),
          fetch("/api/devices", { cache: "no-store" })
        ]);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error?.message ?? "Could not load trusted devices.");
        if (!mounted) return;
        setDevices((payload.devices ?? []) as DeviceRecord[]);
        setDeviceKey(stored);
        if (stored) {
          const match = (payload.devices as DeviceRecord[]).find(device => device.device_id === stored.deviceId);
          if (match?.status === "active") {
            setRegistered(true);
            setDeviceName(match.device_name);
          } else if (match?.status === "revoked") {
            setRevoked(true);
            setDeviceName(defaultDeviceName());
          }
        } else {
          setDeviceName(defaultDeviceName());
        }
      } catch (cause) {
        if (mounted) setError(cause instanceof Error ? cause.message : "Could not initialise device security.");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void initialise();
    return () => { mounted = false; };
  }, []);

  async function registerDevice() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const key = revoked ? await createAndStoreDeviceKey(true) : deviceKey ?? await createAndStoreDeviceKey();
      setDeviceKey(key);
      const response = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: key.deviceId,
          deviceName: deviceName.trim(),
          platform: detectDevicePlatform(),
          publicKey: key.publicKey
        })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not register this device.");
      setRegistered(true);
      setRevoked(false);
      setDevices(current => [...current.filter(device => device.device_id !== key.deviceId), payload.device as DeviceRecord]);
      setNotice("This browser is now registered. Its private signing key remains in this browser's local secure key store.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Device registration failed.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeDevice(deviceId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/devices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, action: "revoke" })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not revoke this device.");
      setDevices(current => current.map(device => device.device_id === deviceId ? payload.device : device));
      if (deviceKey?.deviceId === deviceId) {
        setRegistered(false);
        setRevoked(true);
      }
      setNotice("Device revoked. Its registered identity can no longer be used to prove possession.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Device revocation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function provePossession() {
    if (!deviceKey || !registered) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const challengeResponse = await fetch("/api/devices/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: deviceKey.deviceId })
      });
      const challenge = await challengeResponse.json();
      if (!challengeResponse.ok) throw new Error(challenge.error?.message ?? "Could not obtain a device challenge.");

      const signature = await signDeviceChallenge(deviceKey.privateKey, challenge.message);
      const verifyResponse = await fetch("/api/devices/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: challenge.challengeId, signature })
      });
      const verification = await verifyResponse.json();
      if (!verifyResponse.ok) throw new Error(verification.error?.message ?? "Device identity verification failed.");
      setNotice("Device identity verified. FRIDAY confirmed this browser holds the registered private key.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Device proof failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link href="/workspace" className="auth-brand">FRIDAY<span className="brand-muted">.AI</span></Link>
        <p className="auth-eyebrow">NEXUS SECURITY · TRUSTED DEVICES</p>
        <h1>Register this device.</h1>
        <p className="auth-copy">
          Give this browser a cryptographic identity so FRIDAY can verify that a request comes from a device holding its private key.
        </p>

        {loading ? <p className="auth-notice">Checking local device identity…</p> : null}

        {!loading ? (
          <>
            <div className="auth-notice">
              The private signing key is stored locally in this browser using IndexedDB as a non-extractable CryptoKey. FRIDAY receives only the public key. Clearing browser storage or changing browsers may require registering again.
            </div>
            <div className="auth-form">
              <label htmlFor="device-name">Device name</label>
              <input
                id="device-name"
                value={deviceName}
                maxLength={80}
                onChange={event => setDeviceName(event.target.value)}
                disabled={registered || busy}
              />
            </div>
            {!registered ? (
              <button type="button" onClick={() => void registerDevice()} disabled={busy || !deviceName.trim()}>
                {busy ? "Securing device…" : revoked ? "Create a new device identity" : deviceKey ? "Register this browser" : "Create secure device identity"}
              </button>
            ) : (
              <>
                <p className="auth-notice">Registered device ID: <code>{deviceKey?.deviceId}</code></p>
                <button type="button" onClick={() => void provePossession()} disabled={busy}>
                  {busy ? "Verifying…" : "Verify this device"}
                </button>
              </>
            )}
          </>
        ) : null}

        {revoked && !registered ? <p className="auth-notice">The previous identity was revoked. FRIDAY will preserve that audit record and register a fresh key as a new device.</p> : null}
        <section className="device-list">
          <h2>Registered devices</h2>
          {devices.length === 0 ? <p className="auth-copy">No registered devices found.</p> : devices.map(device => (
            <div className="auth-notice" key={device.device_id}>
              <strong>{device.device_name}</strong>
              <p>{device.platform ?? "device"} · {device.status}</p>
              <code>{device.device_id}</code>
              {device.status === "active" ? (
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void revokeDevice(device.device_id)}>
                  Revoke device
                </button>
              ) : null}
            </div>
          ))}
        </section>

        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {notice ? <p className="auth-notice" role="status">{notice}</p> : null}
        <div className="mfa-actions"><Link href="/workspace">Return to workspace</Link></div>
        <p className="auth-footnote">This is browser-based device identity, not yet Android hardware-backed keystore enrollment. Use a private, trusted browser and keep your FRIDAY account protected with MFA.</p>
      </section>
    </main>
  );
}
