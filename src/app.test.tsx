// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./main";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => { invoke.mockReset(); document.body.innerHTML = ""; });

test("submits the name and displays native success and error responses", async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<App />));
  const form = container.querySelector("form")!;
  const input = container.querySelector("input")!;
  invoke.mockResolvedValueOnce({ message: "Hello from Rust" });
  await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(invoke).toHaveBeenCalledWith("greet", { name: "Lens" });
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Hello from Rust");
  invoke.mockRejectedValueOnce("Enter a name to check the connection.");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(invoke).toHaveBeenLastCalledWith("greet", { name: "" });
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Enter a name to check the connection.");
  await act(async () => root.unmount());
});
