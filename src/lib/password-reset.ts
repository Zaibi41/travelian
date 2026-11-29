// Forgotten or admin-reset password: the gateway asks Cognito to email a code, then sets the new password with it
// (POST /v1/auth/forgot-password, /v1/auth/reset-password). No sign-in needed; the code proves who it is.

const base = () => `${(import.meta.env.VITE_TRAVELIAN_GATEWAY_BASE_URL?.trim() || "").replace(/\/+$/, "")}/v1/auth`;

async function post(path: string, body: Record<string, string>): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("We couldn't reach Travelian. Check your connection and try again.");
  }
  const data = await response.json().catch(() => ({})) as { message?: string; detail?: unknown };
  if (response.ok) return data.message ?? "";
  const detail = typeof data.detail === "string" ? data.detail : "";
  if (response.status === 400 && /policy/i.test(detail)) throw new Error("Choose a stronger password: at least 8 characters, with upper- and lowercase letters, a number and a symbol.");
  if (response.status === 400) throw new Error("That code is wrong or has expired. Check the latest email, or send a new code.");
  if (response.status === 429) throw new Error("Too many tries. Wait a few minutes, then try again.");
  throw new Error("Password reset isn't available right now. Try again in a few minutes.");
}

export const sendResetCode = (email: string) => post("/forgot-password", { username: email.trim().toLowerCase() });

export const setNewPassword = (email: string, code: string, password: string) =>
  post("/reset-password", { username: email.trim().toLowerCase(), confirmation_code: code.trim(), new_password: password });
