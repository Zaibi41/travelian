import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PolicyText } from "./PolicyPage";
import { defaultTexts } from "@/lib/site-text";

describe("Terms headings", () => {
  it("says Group Tickets Terms, and links to the old anchor still land on it", () => {
    const { container, getByRole } = render(<MemoryRouter><PolicyText body={defaultTexts("terms").body} /></MemoryRouter>);
    const section = getByRole("heading", { name: "4. Group Tickets Terms" }).closest("section")!;
    expect(section.id).toBe("group-tickets-terms");
    expect(section).toContainElement(container.querySelector<HTMLElement>("#group-ticketing-terms"));
  });
});
