import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getOwnerSession: vi.fn()
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/auth/owner", () => ({ getOwnerSession: mocks.getOwnerSession }));

import { GET } from "@/app/api/devices/route";

describe("NEXUS trusted device inventory API", () => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn()
  };
  const from = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    for (const method of Object.values(query)) method.mockReturnThis();
    query.order.mockResolvedValue({
      data: [{ device_id: "device-id-12345678", status: "active" }],
      error: null
    });
    from.mockReturnValue(query);
    mocks.createClient.mockResolvedValue({ from });
    mocks.getOwnerSession.mockResolvedValue({ user: { id: "owner-test" }, reason: null });
  });

  it("requires MFA and scopes the inventory query to the authenticated owner", async () => {
    const response = await GET();

    if (!response) throw new Error("Device inventory route returned no response.");
    expect(response.status).toBe(200);
    expect(mocks.getOwnerSession).toHaveBeenCalledWith({ requireMfa: true });
    expect(from).toHaveBeenCalledWith("owner_devices");
    expect(query.eq).toHaveBeenCalledWith("owner_id", "owner-test");
    await expect(response.json()).resolves.toMatchObject({
      devices: [{ device_id: "device-id-12345678", status: "active" }]
    });
  });

  it("does not reveal device inventory before MFA", async () => {
    mocks.getOwnerSession.mockResolvedValue({ user: null, reason: "MFA_REQUIRED" });

    const response = await GET();

    if (!response) throw new Error("Device inventory route returned no response.");
    expect(response.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
});
