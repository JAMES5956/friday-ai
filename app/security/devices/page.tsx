import { redirect } from "next/navigation";
import { getOwnerSession } from "@/lib/auth/owner";
import DeviceEnrollmentClient from "@/app/security/devices/device-enrollment-client";

export const dynamic = "force-dynamic";

export default async function TrustedDevicesPage() {
  let owner;
  try {
    owner = await getOwnerSession({ requireMfa: true });
  } catch {
    redirect("/login?setup=required");
  }
  if (!owner.user) {
    if (owner.reason === "MFA_REQUIRED") redirect("/security?mode=verify");
    redirect("/login");
  }
  return <DeviceEnrollmentClient />;
}
