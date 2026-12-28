import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { GatewayError, gatewayGet, gatewayPatch } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

type Agency = components["schemas"]["AgencyApplicationResponse"];

const FIELDS = [
  ["contact_email", "Email", "email", 254],
  ["contact_phone", "Phone", "tel", 20],
  ["website", "Website", "url", 200],
  ["tagline", "Tagline", "text", 100],
  ["office_address", "Office address", "text", 200],
] as const;
type Key = (typeof FIELDS)[number][0];
type Errors = Partial<Record<Key | "form", string>>;

const KEY = ["agency-me"] as const;

/** The agency's own contact details, printed on its quotations, itineraries and invoices (only the filled ones).
 *  The owner changes them; agency staff only see them. The gateway checks the role and the values. */
export function AgencyContactCard({ canChange }: { canChange: boolean }) {
  const agency = useQuery({ queryKey: KEY, queryFn: () => gatewayGet("/v1/agencies/me"), staleTime: 60_000 });
  return (
    <Card className="rounded-xl">
      <CardHeader><CardTitle className="font-display text-section">Contact details</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {agency.isPending && <LoadingCards count={1} label="Loading the contact details" itemClassName="h-24" />}
        {agency.error && !agency.data && (
          <Notice tone="critical" title="The contact details couldn't be loaded">
            {agency.error instanceof GatewayError ? agency.error.message : "Try again."}
          </Notice>
        )}
        {agency.data && (canChange ? <ContactForm agency={agency.data} /> : (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              {FIELDS.map(([key, label]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-label text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 break-words text-body text-foreground">{agency.data[key] || "—"}</dd>
                </div>
              ))}
            </dl>
            <p className="text-body text-muted-foreground">Only the agency owner can change the contact details.</p>
          </>
        ))}
      </CardContent>
    </Card>
  );
}

function ContactForm({ agency }: { agency: Agency }) {
  const client = useQueryClient();
  // Only what the owner typed; untouched fields follow the saved values.
  const [edits, setEdits] = useState<Partial<Record<Key, string>>>({});
  const [errors, setErrors] = useState<Errors>({});
  const save = useMutation({
    mutationFn: (change: Partial<Record<Key, string>>) => gatewayPatch("/v1/agencies/me", { expected_revision: agency.revision, ...change }),
    onSuccess: saved => {
      client.setQueryData(KEY, saved);
      setEdits({});
      toast.success("Contact details saved.");
    },
    onError: error => {
      const found: Errors = {};
      if (error instanceof GatewayError) {
        for (const { path, message } of error.fieldErrors) {
          const field = FIELDS.find(([key]) => path.includes(key))?.[0];
          found[field ?? "form"] = message;
        }
        if (error.status === 409) void client.invalidateQueries({ queryKey: KEY });
      }
      if (!Object.keys(found).length) found.form = error instanceof GatewayError ? error.message : "Nothing was saved. Try again.";
      setErrors(found);
    },
  });

  function submit() {
    const change: Partial<Record<Key, string>> = {};
    const found: Errors = {};
    for (const [key] of FIELDS) {
      if (edits[key] === undefined) continue;
      let value = edits[key].trim();
      if (key === "contact_phone") value = value.replace(/[\s()-]/g, "").replace(/^0(?=3)/, "+92");
      if (value === (agency[key] ?? "")) continue;
      // An empty value clears the field.
      if (value && key === "contact_email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) found[key] = "Enter a valid email address.";
      if (value && key === "contact_phone" && !/^\+[1-9][0-9]{7,14}$/.test(value)) found[key] = "Enter the number with country code, like +92 300 1234567.";
      change[key] = value;
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!Object.keys(change).length) { setEdits({}); return; }
    save.mutate(change);
  }

  return (
    <form noValidate className="space-y-4" onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([key, label, type, max]) => (
          <FieldShell key={key} id={`agency-contact-${key}`} label={label} error={errors[key]} className={key === "website" || key === "tagline" || key === "office_address" ? "sm:col-span-2" : undefined}>
            <Input id={`agency-contact-${key}`} type={type} className="h-11" maxLength={max} value={edits[key] ?? agency[key] ?? ""}
              aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `agency-contact-${key}-error` : undefined}
              onChange={event => setEdits(current => ({ ...current, [key]: event.target.value }))} />
          </FieldShell>
        ))}
      </div>
      {errors.form && <p role="alert" className="text-body text-destructive">{errors.form}</p>}
      <Button type="submit" variant="outline" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button>
    </form>
  );
}
