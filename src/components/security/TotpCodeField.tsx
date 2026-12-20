import { Input } from "@/components/ui/input";

/** The 6-digit authenticator code. */
export function TotpCodeField({ id, value, onChange, invalid, autoFocus }: { id: string; value: string; onChange: (value: string) => void; invalid?: boolean; autoFocus?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-foreground">6-digit code</label>
      <Input id={id} name={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus={autoFocus} value={value}
        aria-invalid={invalid || undefined} aria-describedby={`${id}-error`}
        onChange={event => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
        className="mt-1.5 h-12 rounded-lg text-center text-base tracking-[0.3em]" />
    </div>
  );
}
