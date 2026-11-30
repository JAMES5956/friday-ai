import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getOwnerSession: vi.fn()
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/auth/owner", () => ({ getOwnerSession: mocks.getOwnerSession }));

import { PATCH } from "@/app/api/devices/route";

describe("NEXUS device revocation API", () => {
  const query = {
    update: vi.fn(),
    eq: vi.fn(),
    select: vi.fn(),
    maybeSingle: vi.fn()
  };
  const from = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    for (const method of Object.values(query)) method.mockReturnThis();
    mocks.getOwnerSession.mockResolvedValue({ user: { id: "owner-test" }, reason: null });
    query.maybeSingle.mockResolvedValue({
      data: {
        id: "device-row",
        device_id: "device-id-12345678",
        device_name: "Old phone",
        platform: "android",
        status: "revoked",
        revoked_at: new Date().toISOString()
      },
      error: null
    });
    from.mockReturnValue(query);
    mocks.createClient.mockResolvedValue({ from });
  });

  it("revokes only an active device owned by the authenticated MFA owner", async () => {
    const response = await PATCH(new Request("https://friday.test/api/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "device-id-12345678", action: "revoke" })
    }));

    if (!response) throw new Error("Device route returned no response.");
    expect(response.status).toBe(200);
    expect(mocks.getOwnerSession).toHaveBeenCalledWith({ requireMfa: true });
    expect(from).toHaveBeenCalledWith("owner_devices");
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ status: "revoked" }));
    expect(query.eq).toHaveBeenCalledWith("owner_id", "owner-test");
    expect(query.eq).toHaveBeenCalledWith("device_id", "device-id-12345678");
    expect(query.eq).toHaveBeenCalledWith("status", "active");
    await expect(response.json()).resolves.toMatchObject({ device: { status: "revoked" } });
  });

  it("does not reactivate or silently accept an already revoked device", async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    const response = await PATCH(new Request("https://friday.test/api/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "device-id-12345678", action: "revoke" })
    }));

    if (!response) throw new Error("Device route returned no response.");
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "DEVICE_NOT_FOUND" }
    });
  });

  it("requires MFA before changing device trust", async () => {
    mocks.getOwnerSession.mockResolvedValue({ user: null, reason: "MFA_REQUIRED" });
    const response = await PATCH(new Request("https://friday.test/api/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "device-id-12345678", action: "revoke" })
    }));

    if (!response) throw new Error("Device route returned no response.");
    expect(response.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
});
