import { expect, test } from "@playwright/test";

test("submits names and shows success and error responses", async ({ page }) => {
  // This mocks the Tauri bridge. The Windows native job tests the real bridge.
  await page.addInitScript(() => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      value: { invoke: async (command: string, args: { name: string }) => {
        if (command !== "greet") throw new Error("Unexpected native command");
        if (!args.name.trim()) throw "Enter a name to check the connection.";
        return { message: `Hello, ${args.name}! The native connection is working.` };
      } },
    });
  });
  await page.goto("/");
  await page.getByLabel("Name").fill("Student");
  await page.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("status")).toHaveText("Hello, Student! The native connection is working.");
  await page.getByLabel("Name").fill("");
  await page.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByRole("status")).toHaveText("Enter a name to check the connection.");
});
