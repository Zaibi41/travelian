import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DateTimeField } from "./date-time-field";
import { hasTypedDateError } from "./date-text-input";

function Form({ onSubmit, initial = "", min, max }: { onSubmit: (value: string) => void; initial?: string; min?: string; max?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <form noValidate onSubmit={event => { event.preventDefault(); onSubmit(value); }}>
      <label htmlFor="when">When</label>
      <DateTimeField id="when" timeLabel="Time" value={value} min={min} max={max} onChange={setValue} />
      <button type="submit">Save</button>
      <button type="button" onClick={() => setValue("")}>Clear</button>
    </form>
  );
}
const date = () => screen.getByLabelText("When") as HTMLInputElement;
const time = () => screen.getByLabelText("Time") as HTMLInputElement;
const typeDate = (keys: string) => { for (const key of keys) fireEvent.change(date(), { target: { value: date().value + key } }); };
const setTime = (value: string) => fireEvent.change(time(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("date and time field (#596)", () => {
  it("sends what a datetime-local input sent, from a day-first date and a time", () => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    typeDate("31122026");
    expect(date()).toHaveValue("31-12-2026");
    setTime("14:30");
    save();
    expect(onSubmit).toHaveBeenCalledWith("2026-12-31T14:30");
  });

  it("shows a saved value day first, and empties with the form", () => {
    render(<Form onSubmit={() => {}} initial="2026-05-05T09:15" />);
    expect(date()).toHaveValue("05-05-2026");
    expect(time()).toHaveValue("09:15");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(date()).toHaveValue("");
    expect(time()).toHaveValue("");
  });

  it.each([
    ["31022026", "10:00", /does not exist/],
    ["31122026", "", /Enter the time too/],
    ["", "10:00", /Enter the date too/],
    ["31122025", "10:00", /Choose 01-01-2026 or later/],
    ["01012026", "07:59", /Choose 01-01-2026 08:00 or later/],
    ["31122026", "18:01", /Choose 31-12-2026 18:00 or earlier/],
  ])("date %s, time %s: says why and the form isn't submitted", (keys, clock, message) => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} min="2026-01-01T08:00" max="2026-12-31T18:00" />);
    typeDate(keys);
    if (clock) setTime(clock);
    save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(hasTypedDateError()).toBe(true);
  });

  it("an empty field is submitted as empty", () => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    save();
    expect(onSubmit).toHaveBeenCalledWith("");
    expect(hasTypedDateError()).toBe(false);
  });
});
