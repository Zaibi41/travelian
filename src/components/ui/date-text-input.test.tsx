import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DatePickerField } from "./date-picker-field";
import { hasTypedDateError } from "./date-text-input";

function Form({ onSubmit, initial = "", min }: { onSubmit: (value: string) => void; initial?: string; min?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <form onSubmit={event => { event.preventDefault(); onSubmit(value); }}>
      <DatePickerField ariaLabel="Date" value={value} min={min} onChange={next => setValue(next ?? "")} />
      <button type="submit">Save</button>
    </form>
  );
}
const field = () => screen.getByRole("textbox", { name: "Date" }) as HTMLInputElement;
/** One key at a time, as a person types: each key is added to what the field shows. */
const type = (keys: string) => { for (const key of keys) fireEvent.change(field(), { target: { value: field().value + key } }); };
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("typing a date key by key (#596)", () => {
  it.each(["15081990", "15-08-1990", "15/08/1990", "15 08 1990"])("%s", keys => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} />);
    type(keys);
    expect(field()).toHaveValue("15-08-1990");
    save();
    expect(onSubmit).toHaveBeenCalledWith("1990-08-15");
  });

  it.each([
    ["31022026", undefined, /does not exist/],
    ["1508", undefined, /Enter the date as DD-MM-YYYY/],
    ["01012020", "2026-01-01", /Choose 01-01-2026 or later/],
  ])("%s keeps the text, says why and the form isn't submitted", (keys, min, message) => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} initial="2026-05-05" min={min} />);
    fireEvent.change(field(), { target: { value: "" } });
    type(keys);
    save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field().value.replace(/-/g, "")).toBe(keys);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(field()).toHaveFocus();
    expect(hasTypedDateError()).toBe(true);
  });

  it("shows the kept date again when the form doesn't let it be emptied", () => {
    render(<DatePickerField ariaLabel="Date" value="2026-05-05" onChange={() => {}} />);
    fireEvent.change(field(), { target: { value: "" } });
    fireEvent.blur(field());
    expect(field()).toHaveValue("05-05-2026");
  });

  it("does not judge a saved date that was not typed", () => {
    const onSubmit = vi.fn();
    render(<Form onSubmit={onSubmit} initial="2020-01-01" min="2026-01-01" />);
    fireEvent.blur(field());
    save();
    expect(onSubmit).toHaveBeenCalledWith("2020-01-01");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("a calendar left in the page doesn't hide a wrong date from the Save check", () => {
  render(<><Form onSubmit={() => {}} /><div role="dialog" data-side="bottom" data-state="closed" /></>);
  type("31022026");
  expect(hasTypedDateError()).toBe(true);
});
