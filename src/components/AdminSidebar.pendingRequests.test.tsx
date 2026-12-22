import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pending = vi.hoisted(() => ({ count: undefined as number | undefined }));
vi.mock("@/lib/admin-agencies", () => ({ usePendingAgencyRequestCount: () => pending.count }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: "super_admin", modules: null }) }));
vi.mock("@/lib/deposits", () => ({ usePendingDepositCount: () => undefined }));
vi.mock("@/lib/agency-books", () => ({ useBooksAccess: () => ({ data: undefined }) }));
vi.mock("@/lib/site-switches", () => ({ useSiteSwitches: () => ({ umrah: false }) }));

import { AdminSidebar } from "./AdminSidebar";
import { SidebarProvider } from "@/components/ui/sidebar";

const show = (path = "/admin") => render(<MemoryRouter initialEntries={[path]}><SidebarProvider><AdminSidebar /></SidebarProvider></MemoryRouter>);
const agencies = () => screen.getByRole("link", { name: /^Agencies/ });

beforeEach(() => { pending.count = undefined; });

describe("Agencies menu: pending requests badge", () => {
  it("shows how many sign-ups wait for approval", () => {
    pending.count = 2;
    show();
    expect(agencies()).toHaveTextContent("2");
    expect(agencies()).toHaveTextContent("2 pending requests");
  });

  it("says 'request' for one", () => {
    pending.count = 1;
    show();
    expect(agencies()).toHaveTextContent("1 pending request");
    expect(agencies()).not.toHaveTextContent("1 pending requests");
  });

  it.each([0, undefined])("shows no badge when the count is %s", count => {
    pending.count = count;
    show();
    expect(agencies()).toHaveTextContent(/^Agencies$/);
  });
});
