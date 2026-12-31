import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DatePickerField } from "./date-picker-field";
import { pickDate } from "@/test/pick-date";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function Harness({ min, max, initial, defaultMonth }: { min?: string; max?: string; initial?: string; defaultMonth?: string }) {
  const [value, setValue] = useState<string | undefined>(initial);
  return (
    <>
      <label htmlFor="dob">Date of Birth</label>
      <DatePickerField id="dob" value={value} onChange={setValue} min={min} max={max} placeholder="Select date of birth" defaultMonth={defaultMonth} />
      <output data-testid="value">{value ?? ""}</output>
    </>
  );
}

describe("DatePickerField (issue 596)", () => {
  it("the calendar opens from its icon only, jumps by month and year lists, and fills the field day first", () => {
    render(<Harness max="2026-11-19" />);
    const field = screen.getByLabelText("Date of Birth");
    expect(field).toHaveAttribute("placeholder", "DD-MM-YYYY");
    pickDate(field, "1990-03-14");
    expect(screen.getByTestId("value")).toHaveTextContent("1990-03-14");
    expect(field).toHaveValue("14-03-1990");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // closes after picking
  });

  it("days outside min/max can't be picked; the year list stops at the limits", () => {
    render(<Harness min="2026-11-19" max="2026-12-31" initial="2026-11-25" />);
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    const dialog = screen.getByRole("dialog");
    const years = Array.from((dialog.querySelectorAll("select")[1] as HTMLSelectElement).options).map(option => option.value);
    expect(years).toEqual(["2026"]);
    const eighteenth = Array.from(dialog.querySelectorAll("button")).find(button => button.textContent === "18");
    expect(eighteenth).toBeDisabled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("value")).toHaveTextContent("2026-11-25");
  });

  it("shows the field's name and state for keyboard and screen readers", () => {
    render(<><label htmlFor="x">Date of Expiry</label><DatePickerField id="x" value="2031-01-01" onChange={() => undefined} invalid describedBy="x-error" /></>);
    const field = screen.getByLabelText("Date of Expiry");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAttribute("aria-describedby", "x-error");
    expect(field).toHaveValue("01-01-2031");
  });

  it.each(["15-08-1990", "15081990", "15/08/1990", "15 08 1990"])("typing %s gives 15-08-1990 and ISO 1990-08-15", typedText => {
    render(<Harness min="1906-01-01" max="2026-11-19" />);
    const input = screen.getByLabelText("Date of Birth");
    fireEvent.change(input, { target: { value: typedText } });
    expect(input).toHaveValue("15-08-1990");
    expect(screen.getByTestId("value")).toHaveTextContent("1990-08-15");
  });

  it("a wrong, impossible or out-of-range date says so and is not kept", () => {
    render(<Harness min="1906-01-01" max="2026-11-19" initial="1990-08-15" />);
    const input = screen.getByLabelText("Date of Birth");
    fireEvent.change(input, { target: { value: "31022026" } });
    expect(screen.getByText("This date does not exist. Check the day and month.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("value")).toHaveTextContent("");
    fireEvent.change(input, { target: { value: "01012030" } });
    expect(screen.getByText("Choose 19-11-2026 or earlier.")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "01011800" } });
    expect(screen.getByText("Choose 01-01-1906 or later.")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "1508" } });
    fireEvent.blur(input);
    expect(screen.getByText("Enter the date as DD-MM-YYYY, for example 31-12-2026.")).toBeInTheDocument();
    expect(screen.getByTestId("value")).toHaveTextContent("");
  });

  it("a click or focus on the text does not open the calendar; the icon does, Escape closes it", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Date of Birth");
    fireEvent.click(input);
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(input).toHaveAttribute("inputmode", "numeric");
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens on the default month while nothing is picked (#155)", () => {
    render(<Harness defaultMonth="1996-11-01" max="2026-11-19" />);
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    const selects = screen.getByRole("dialog").querySelectorAll("select");
    expect((selects[1] as HTMLSelectElement).value).toBe("1996");
    expect((selects[0] as HTMLSelectElement).value).toBe("10");
  });
});
