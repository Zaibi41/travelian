import { fireEvent, screen, within, type BoundFunctions, type queries } from "@testing-library/react";

type Scope = BoundFunctions<typeof queries>;

/** Opens a row's "⋯" menu (the first one matching) and returns the labels in it. */
export function openMore(name: string | RegExp, scope: Scope = screen): string[] {
  fireEvent.keyDown(scope.getAllByRole("button", { name })[0], { key: "Enter" });
  return within(screen.getByRole("menu")).getAllByRole("menuitem").map(item => item.textContent ?? "");
}

export function chooseMore(name: string | RegExp, item: string, scope: Scope = screen) {
  openMore(name, scope);
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

// jsdom has no ResizeObserver, which the menu's positioning needs.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
