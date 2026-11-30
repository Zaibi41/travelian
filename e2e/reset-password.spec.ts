import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// Forgotten or staff-reset password: sign-in leads to the reset page, which sends a code and sets the new password
// through the gateway (/v1/auth/forgot-password, /v1/auth/reset-password). Cognito and the gateway are answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

async function open(page: Page, path: string, { resetStatus = 200, width = 1440 } = {}) {
  const sent: { path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (url.hostname.includes("cognito-idp")) {
      // InitiateAuth for a password Travelian staff reset: Cognito says a reset is required.
      return route.fulfill({ status: 400, headers: { "Access-Control-Allow-Origin": "*" },
        json: { __type: "PasswordResetRequiredException", message: "Password reset required for the user" } });
    }
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (request.method() === "POST") sent.push({ path: url.pathname, body: request.postDataJSON() });
    if (url.pathname === "/v1/auth/forgot-password") return route.fulfill({ json: { message: "If the account is eligible, a password reset code has been sent." } });
    if (url.pathname === "/v1/auth/reset-password") {
      return resetStatus === 200 ? route.fulfill({ json: { message: "Password reset successfully. Sign in with your new password." } })
        : route.fulfill({ status: resetStatus, json: { detail: "Invalid or expired password reset request." } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.goto(path);
  return sent;
}

test("after staff reset the password, sign-in links to entering the code and a new password", async ({ page }) => {
  const sent = await open(page, "/signin");
  await page.getByLabel("Email").fill("Hanzala@Example.pk");
  await page.getByLabel("Password", { exact: true }).fill("OldPassword1!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.getByRole("link", { name: "Enter the code and choose a new password" }).click();
  await expect(page).toHaveURL(/\/reset-password\?email=hanzala%40example\.pk&step=code$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reset password");
  await page.getByLabel("Code from the email").fill("123456");
  await page.getByLabel("New password", { exact: true }).fill("NewPassword1!");
  await page.getByLabel("New password again").fill("NewPassword1!");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page).toHaveURL(/\/signin\?email=hanzala%40example\.pk$/);
  await expect(page.getByLabel("Email")).toHaveValue("hanzala@example.pk");
  expect(sent).toEqual([{ path: "/v1/auth/reset-password", body: { username: "hanzala@example.pk", confirmation_code: "123456", new_password: "NewPassword1!" } }]);
});

test("Forgot password? sends a code to the typed email, then a wrong code says what to do", async ({ page }) => {
  const sent = await open(page, "/signin", { resetStatus: 400 });
  await page.getByLabel("Email").fill("someone@example.pk");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByLabel("Email")).toHaveValue("someone@example.pk");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("status")).toContainText("we've sent it a code");
  await page.getByLabel("Code from the email").fill("999999");
  await page.getByLabel("New password", { exact: true }).fill("NewPassword1!");
  await page.getByLabel("New password again").fill("Different1!");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByRole("alert")).toHaveText("The two passwords don't match.");
  await page.getByLabel("New password again").fill("NewPassword1!");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByRole("alert")).toContainText("That code is wrong or has expired");
  expect(sent[0]).toEqual({ path: "/v1/auth/forgot-password", body: { username: "someone@example.pk" } });
});

for (const width of [390, 768, 1440]) {
  test(`reset page fits at ${width}px and isn't indexed`, async ({ page }) => {
    await open(page, "/reset-password?email=a%40b.pk&step=code", { width });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reset password");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expectReadableText(page, `reset password at ${width}px`);
  });
}

