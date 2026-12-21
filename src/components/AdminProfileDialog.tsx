import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PasswordInput } from "@/components/PasswordInput";
import { useRole } from "@/contexts/RoleContext";
import { getSession } from "@/lib/auth-session";
import { changeAccountPassword, updateAccountName, updateAccountPicture } from "@/lib/cognito-auth";
import { uploadImage } from "@/lib/admin-uploads";
import { isInternalRole, roleLabel } from "@/lib/admin-navigation";
import { temporaryPasswordStatus, updateTemporaryPassword } from "@/lib/temporary-password";

export type ProfileAction = "view" | "edit" | "password";

export function AdminProfileDialog({ action, onClose, onEdit, onRestoreFocus }: { action: ProfileAction; onClose: () => void; onEdit: () => void; onRestoreFocus: () => void }) {
  const { currentUser, currentRole } = useRole();
  const [name, setName] = useState(currentUser.name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [picture, setPicture] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const pictureInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!picture) { setPreview(undefined); return; }
    const url = URL.createObjectURL(picture);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [picture]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const session = getSession();
  const canUpdate = session?.provider === "Cognito" && !!session.accessToken;
  const title = action === "view" ? "View profile" : action === "edit" ? "Edit profile" : "Change password";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    if (action === "password" && newPassword !== confirmation) { setError("New passwords do not match."); return; }
    if (action === "password" && currentPassword === newPassword) { setError("Choose a different new password."); return; }
    submitting.current = true;
    setBusy(true);
    try {
      if (action === "edit") {
        if (picture) {
          const { publicUrl } = await uploadImage("profile_picture", picture);
          if (!publicUrl) throw new Error("Image upload failed: the picture has no public address. Nothing was saved.");
          await updateAccountPicture(publicUrl);
        }
        await updateAccountName(name);
      }
      else {
        // A temporary password from Travelian staff is replaced through the gateway, so it stops counting as one (issue 426).
        const temporary = isInternalRole(currentRole) ? null : await temporaryPasswordStatus().catch(() => null);
        if (temporary?.must_change) await updateTemporaryPassword(currentPassword, newPassword);
        else await changeAccountPassword(currentPassword, newPassword);
      }
      if (!active.current) return;
      toast.success(action === "edit" ? "Profile updated" : "Password changed", { id: "account-update" });
      onClose();
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : "Your account could not be updated. Please try again.");
    } finally {
      submitting.current = false;
      if (active.current) setBusy(false);
    }
  };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }} className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 motion-reduce:!animate-none sm:max-w-md">
      <DialogHeader className="shrink-0 border-b px-6 py-5 pr-14 text-left">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{action === "password" ? "Enter your current password and choose a new one." : "Your Travelian account details."}</DialogDescription>
      </DialogHeader>
      {action === "view" ? <>
        <dl className="min-h-0 space-y-4 overflow-y-auto p-6 text-body">
          {[['Full name', currentUser.name], ['Email', currentUser.email], ['Account role', roleLabel(currentRole)]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}
        </dl>
        <div className="flex shrink-0 justify-end gap-2 border-t px-6 py-4"><Button size="control" variant="outline" onClick={onClose}>Close</Button><Button size="control" onClick={onEdit}>Edit profile</Button></div>
      </> : <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="min-h-0 space-y-4 overflow-y-auto p-6">
          {!canUpdate && <p role="alert" className="text-body text-destructive">Please sign in with your Travelian account to update these details.</p>}
          {action === "edit" ? <>
            <div className="space-y-2">
              <Label htmlFor="profile-picture">Profile picture</Label>
              <div className="flex items-center gap-4">
                <Avatar className="h-16 w-16 shrink-0">
                  <AvatarImage src={preview ?? session?.picture} alt="" className="object-cover" />
                  <AvatarFallback className="bg-primary/10 text-primary"><UserRound aria-hidden="true" className="h-7 w-7" /></AvatarFallback>
                </Avatar>
                <div className="min-w-0 space-y-1">
                  <input ref={pictureInput} id="profile-picture" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy || !canUpdate}
                    onChange={event => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setError("Choose a PNG, JPEG or WebP image."); return; }
                      if (file.size > 2 * 1024 * 1024) { setError("That picture is larger than 2 MB. Choose a smaller one."); return; }
                      setError("");
                      setPicture(file);
                    }} />
                  <Button size="control" type="button" variant="outline" className="min-h-11" disabled={busy || !canUpdate} onClick={() => pictureInput.current?.click()}>Change picture</Button>
                  <p className="text-helper text-muted-foreground">{picture ? <span className="block truncate">{picture.name}</span> : "PNG, JPEG or WebP, up to 2 MB."}</p>
                </div>
              </div>
            </div>
            <div className="space-y-2"><Label htmlFor="profile-name">Full name</Label><Input id="profile-name" name="name" autoComplete="name" required maxLength={100} value={name} onChange={event => setName(event.target.value)} disabled={busy} /></div>
            <div className="space-y-2"><Label htmlFor="profile-email">Email</Label><Input id="profile-email" value={currentUser.email} readOnly autoComplete="email" /><p className="text-helper text-muted-foreground">Your sign-in email stays the same.</p></div>
          </> : <>
            <div className="space-y-2"><Label htmlFor="current-password">Current password</Label><PasswordInput id="current-password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} disabled={busy} /></div>
            <div className="space-y-2"><Label htmlFor="new-password">New password</Label><PasswordInput id="new-password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={event => setNewPassword(event.target.value)} disabled={busy} /></div>
            <div className="space-y-2"><Label htmlFor="confirm-new-password">Confirm new password</Label><PasswordInput id="confirm-new-password" autoComplete="new-password" required minLength={8} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} /></div>
          </>}
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t px-6 py-4"><Button size="control" type="button" variant="outline" onClick={onClose}>Cancel</Button><Button size="control" type="submit" disabled={busy || !canUpdate}>{busy && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />}{action === "edit" ? "Save changes" : "Change password"}</Button></div>
      </form>}
    </DialogContent>
  </Dialog>;
}
