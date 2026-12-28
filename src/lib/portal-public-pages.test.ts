import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { portalMove } from "@/lib/portal";

const routes = [...readFileSync("src/App.tsx", "utf8").matchAll(/path="(\/[^"]*)"/g)].map(m => m[1]);
const first = (path: string) => path.split("/")[1];
const staff = new Set(routes.filter(r => r.startsWith("/admin/")).map(r => r.split("/")[2]));
const signInPages = ["signin", "sign-in", "login", "reset-password", "auth"];

describe("public links on b2b and admin", () => {
  it("opens every public page of the website on the public address, signed in or not", () => {
    const pages = routes.filter(r => first(r) && first(r) !== "admin" && !signInPages.includes(first(r)) && !staff.has(first(r)));
    expect(pages.length).toBeGreaterThan(20);
    for (const route of pages) {
      const path = route.replace(/:\w+/g, "x").replace("/*", "");
      for (const asked of [path, `/admin${path}`]) {
        expect(portalMove("b2b", asked, null), asked).toEqual({ kind: "host", portal: "public", path });
        expect(portalMove("admin", asked, "super_admin"), asked).toEqual({ kind: "host", portal: "public", path });
      }
    }
  });
  it("leaves sign-in and the dashboard's own pages where they are", () => {
    for (const path of ["/signin", "/sign-in", "/login", "/reset-password", "/admin", "/admin/bookings", "/admin/flights-search", "/admin/booking", "/admin/search/group-ticketing/hold"]) {
      expect(portalMove("admin", path, "super_admin"), path).toEqual({ kind: "stay" });
    }
  });
});
