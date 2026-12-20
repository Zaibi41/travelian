import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicNavbar } from "./PublicNavbar";
import { LocaleProvider } from "@/contexts/LocaleContext";
import { currentPortal } from "@/lib/portal";

vi.mock("@/lib/portal", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/portal")>()), currentPortal: vi.fn() }));
vi.mock("@/lib/public-booking", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/public-booking")>()), loadSiteLogo: vi.fn().mockResolvedValue(null) }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });

const logo = () => {
  render(<LocaleProvider><MemoryRouter initialEntries={["/signin"]}><PublicNavbar /></MemoryRouter></LocaleProvider>);
  return screen.getByRole("link", { name: "Travelian home", hidden: true });
};

describe("header logo (issue 411)", () => {
  beforeEach(() => vi.mocked(currentPortal).mockReset());
  it.each(["b2b", "admin"] as const)("opens the website from the %s address", portal => {
    vi.mocked(currentPortal).mockReturnValue(portal);
    expect(logo()).toHaveAttribute("href", "https://travelian.pk/");
  });
  it.each(["public", null] as const)("stays on the site's own home page (%s)", portal => {
    vi.mocked(currentPortal).mockReturnValue(portal);
    expect(logo()).toHaveAttribute("href", "/");
  });
});
