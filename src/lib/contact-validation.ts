// Issue 424: the mobile number and email rules of the website checkout and admin Add Customer. The gateway checks again.

const PAKISTAN = "+92";

/** What may be typed in the number box: digits only. After +92, at most 10 of them, without the leading 0 or a repeated
 *  country code (so "0300 1234567" or a pasted "+92 300 1234567" is not cut short into a wrong number). */
export function mobileInput(value: string, code: string): string {
  const digits = value.replace(/\D/g, "");
  if (code !== PAKISTAN) return digits;
  const local = digits.startsWith("0092") ? digits.slice(4) : digits.length > 10 && digits.startsWith("92") ? digits.slice(2) : digits;
  return local.replace(/^0+/, "").slice(0, 10);
}

/** After +92: exactly 10 digits. Other countries' numbers differ in length, so they keep the form's earlier range. */
export function mobileProblem(number: string, code: string, others = { min: 6, max: 15, message: "Enter a valid numeric phone (6-15 digits)" }): string {
  if (code === PAKISTAN) return /^\d{10}$/.test(number) ? "" : "Enter a 10-digit mobile number";
  return new RegExp(`^\\d{${others.min},${others.max}}$`).test(number) ? "" : others.message;
}

export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
