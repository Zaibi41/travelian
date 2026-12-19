import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TicketNamesDialog } from "./TicketNamesDialog";

const OK = {
  can_continue: true, warnings: ["Single-name passenger travelling to the UAE: check with the airline."],
  passengers: [{ position: 0, passport_name: "Aqsa", status: "ok", ticket_name: "AQSA/FNU MISS", airlines: [
    { airline_code: "EY", airline_name: "Etihad Airways", rule_found: true, ticket_name: "AQSA/FNU MISS" },
    { airline_code: "QR", airline_name: "Qatar Airways", rule_found: true, ticket_name: "AQSA/FNU MISS" }] }],
} as never;

describe("issue 333: confirm ticket names", () => {
  it("shows the final ticket name and the UAE warning, and confirms only on the button", () => {
    const onConfirm = vi.fn();
    render(<TicketNamesDialog preview={OK} busy={false} onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(screen.getByText("AQSA/FNU MISS", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText(/travelling to the UAE/)).toBeInTheDocument();
    expect(screen.getByText("Etihad Airways: AQSA/FNU MISS")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm ticket names" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("stops with the gateway's message and no confirm button when an airline has no rule", () => {
    const stopped = { can_continue: false, warnings: [], passengers: [{ position: 0, passport_name: "Aqsa", status: "no_rule",
      message: "No ticket-name rule for PK. Confirm with the airline or supplier.", airlines: [{ airline_code: "PK", rule_found: false }] }] } as never;
    render(<TicketNamesDialog preview={stopped} busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No ticket-name rule for PK");
    expect(screen.queryByRole("button", { name: "Confirm ticket names" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
  });
});
