import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useBookingAlerts } from "@/lib/admin-notifications";
import type { UserRole } from "@/data/models";

// A Travel Partner has applied: the people who approve it get a pop-up that stays until they close it or press Review
// (it opens Agencies > Pending requests). The alert itself and the email come from the gateway; this is only the pop-up.
// Each application pops up once per browser; the bell and Notifications keep it after that.
const SHOWN_KEY = "travelian.admin.agency-application-popups";
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
export const REQUESTS_PATH = "/admin/agencies?tab=requests";

function readShown(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SHOWN_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeShown(ids: string[]) {
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify(ids.slice(-100)));
  } catch {
    // The pop-up may show again next time; nothing is lost.
  }
}

export function AgencyApplicationPopup({ role }: { role: UserRole }) {
  const { items } = useBookingAlerts();
  const navigate = useNavigate();
  const approves = role === "super_admin" || role === "admin";

  useEffect(() => {
    if (!approves) return;
    const shown = readShown();
    const fresh = items.filter(item => item.kind === "agency_application" && !shown.includes(item.id)
      && Date.now() - new Date(item.created_at).getTime() < RECENT_MS);
    if (fresh.length === 0) return;
    writeShown([...shown, ...fresh.map(item => item.id)]);
    for (const item of fresh.slice(0, 3).reverse()) {
      const details = item.details as { agency_name?: string; contact_name?: string };
      toast(item.title, {
        id: `agency-application-${item.id}`,
        description: details.contact_name ? `Applied by ${details.contact_name}. Approve or reject it under Pending requests.` : "Approve or reject it under Pending requests.",
        duration: Infinity,
        closeButton: true,
        action: { label: "Review", onClick: () => navigate(REQUESTS_PATH) },
      });
    }
  }, [approves, items, navigate]);

  return null;
}
