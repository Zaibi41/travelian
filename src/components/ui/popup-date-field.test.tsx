import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PopupDateField } from "./popup-date-field";
import { Calendar } from "./calendar";

function Harness() {
  const [date, setDate] = useState<Date | undefined>();
  const [open, setOpen] = useState(false);
  return (
    <PopupDateField id="d" date={date} onTyped={setDate} open={open} onOpenChange={setOpen} title="Select departure date" placeholder="Departure date" max={new Date(2099, 11, 31)}>
      <Calendar mode="single" defaultMonth={date} selected={date} onSelect={next => { setDate(next); setOpen(false); }} />
    </PopupDateField>
  );
}

describe("PopupDateField (issue 596)", () => {
  it("types day first, opens the calendar only from the icon, and fills the field from a pick", () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText("Departure date");
    fireEvent.click(input);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.change(input, { target: { value: "15/08/2031" } });
    expect(input).toHaveValue("15-08-2031");
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("gridcell", { name: "20" })[0]);
    expect(input).toHaveValue("20-08-2031");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so for a date before today, after the maximum or impossible", () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText("Departure date");
    fireEvent.change(input, { target: { value: "01012000" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/^Choose \d{2}-\d{2}-\d{4} or later\.$/);
    fireEvent.change(input, { target: { value: "01012100" } });
    expect(screen.getByRole("alert")).toHaveTextContent("or earlier");
    fireEvent.change(input, { target: { value: "31022090" } });
    expect(screen.getByRole("alert")).toHaveTextContent("does not exist");
  });
});
