import type { NotificationDeliveryLog } from "@/data/models";

import { API_BASE_URL } from "./api-config";

export async function listNotificationLogs(): Promise<NotificationDeliveryLog[]> {
  const response = await fetch(`${API_BASE_URL}/content/notification-logs`);
  if (!response.ok) throw new Error("Unable to load notification logs");
  const payload = await response.json();
  return Array.isArray(payload.items) ? payload.items : [];
}
