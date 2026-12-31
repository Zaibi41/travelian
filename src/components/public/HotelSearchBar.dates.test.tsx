import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HotelSearchBar } from "./HotelSearchBar";

it("an emptied stay date is not searched with the old one (#596)", () => {
  const onSearch = vi.fn();
  render(<HotelSearchBar loading={false} onSearch={onSearch} initialValues={{ location: "Dubai", checkIn: "2099-02-10", checkOut: "2099-02-13", adults: 2, children: 0, rooms: 1, childAges: [] }} />);
  const checkIn = screen.getByRole("textbox", { name: "Check-in" });
  fireEvent.change(checkIn, { target: { value: "" } });
  fireEvent.blur(checkIn);
  expect(checkIn).toHaveValue("");
  fireEvent.submit(checkIn.closest("form")!);
  expect(onSearch).not.toHaveBeenCalled();
  expect(screen.getByText("Choose a check-in date from today and a later check-out date.")).toBeInTheDocument();
});
