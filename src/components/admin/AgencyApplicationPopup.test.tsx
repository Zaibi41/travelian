import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast }));
const alerts = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("@/lib/admin-notifications", () => ({ useBookingAlerts: () => ({ items: alerts.items }) }));

import { AgencyApplicationPopup } from "./AgencyApplicationPopup";

const application = (id: string, ageMs = 1000) => ({ id, kind: "agency_application", title: `New Travel Partner application: Agency ${id}`,
  details: { agency_name: `Agency ${id}`, contact_name: "Muhammad Abbas" }, created_at: new Date(Date.now() - ageMs).toISOString() });
const show = (role: "super_admin" | "admin" | "staff" | "agency_owner") => render(<MemoryRouter><AgencyApplicationPopup role={role} /></MemoryRouter>);

beforeEach(() => { toast.mockReset(); localStorage.clear(); alerts.items = [{ id: "b1", kind: "hold_created", title: "Seats held: TRV-1", details: {}, created_at: new Date().toISOString() }]; });

describe("new Travel Partner application pop-up", () => {
  it("pops up for a super admin and stays until closed", () => {
    alerts.items.push(application("n1"));
    show("super_admin");
    expect(toast).toHaveBeenCalledTimes(1);
    const [title, options] = toast.mock.calls[0];
    expect(title).toBe("New Travel Partner application: Agency n1");
    expect(options).toMatchObject({ duration: Infinity, closeButton: true, action: { label: "Review" } });
    expect(options.description).toMatch(/Muhammad Abbas/);
  });

  it("pops up once per application, not on every refresh", () => {
    alerts.items.push(application("n1"));
    const view = show("admin");
    view.rerender(<MemoryRouter><AgencyApplicationPopup role="admin" /></MemoryRouter>);
    show("admin");
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("a second application pops up on its own", () => {
    alerts.items.push(application("n1"));
    const view = show("super_admin");
    alerts.items = [application("n2"), ...alerts.items];
    view.rerender(<MemoryRouter><AgencyApplicationPopup role="super_admin" /></MemoryRouter>);
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it.each(["staff", "agency_owner"] as const)("does not pop up for %s", role => {
    alerts.items.push(application("n1"));
    show(role);
    expect(toast).not.toHaveBeenCalled();
  });

  it("ignores other alerts and applications older than a week", () => {
    alerts.items.push(application("old", 8 * 24 * 60 * 60 * 1000));
    show("super_admin");
    expect(toast).not.toHaveBeenCalled();
  });
});
