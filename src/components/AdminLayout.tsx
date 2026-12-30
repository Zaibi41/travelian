import { cn } from "@/lib/utils";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AdminSidebar } from "@/components/AdminSidebar";
import { Bell, ChevronDown, Globe, KeyRound, LogOut, Pencil, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useNavigate } from "react-router-dom";
import { useEffect, useLayoutEffect, useRef, useState, Suspense } from "react";

import { clearSession, getSession, onSessionEvent } from "@/lib/auth-session";
import { sessionState, signInUrl } from "@/lib/auth-guard";
import { isUserSignOut, markUserSignOut, renewSession } from "@/lib/session-renewal";
import { cognitoLogoutUrl } from "@/lib/cognito-auth";
import { toast } from "sonner";
import { useLocation } from "react-router-dom";
import { useRole } from "@/contexts/RoleContext";
import { adminPageTitle, canAccessAdminPath, isAgencyRole, isInternalRole, roleLabel } from "@/lib/admin-navigation";
import { Helmet } from "react-helmet-async";
import AccessDeniedPage from "@/pages/AccessDeniedPage";
import { MoveToTopButton } from "@/components/MoveToTopButton";
import { useAdmin } from "@/contexts/AdminStore";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { AdminProfileDialog, type ProfileAction } from "@/components/AdminProfileDialog";
import { useBookingAlerts } from "@/lib/admin-notifications";
import { AgencyApplicationPopup } from "@/components/admin/AgencyApplicationPopup";
import { useLiveAnnouncements } from "@/lib/admin-announcements";
import { AdminAnnouncementTicker } from "@/components/AdminAnnouncementTicker";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";
import { TotpSetup } from "@/components/security/TotpSetup";
import { AgencyAuthenticatorBanner, StaffAuthenticatorBanner } from "@/components/security/AuthenticatorReminder";
import { SITE_URL } from "@/lib/site-config";
import { useIdleSignOut } from "@/lib/idle-session";

/** Admin route guard: with no session, or one known to be expired, no admin page, menu or header
 *  renders. An expired session with a refresh token gets one refresh attempt first; otherwise the
 *  person goes to sign-in, which brings them back to the page they asked for. A session that ends
 *  while the app is open (401, or signed out in another tab) goes to sign-in with the expired message. */
export function useAdminSession(): boolean {
  const navigate = useNavigate();
  const location = useLocation();
  const [session, setSessionState] = useState(getSession);
  const state = sessionState(session);
  const hadValid = useRef(state === "valid");
  const triedRefresh = useRef(false);
  const redirected = useRef(false);
  const [renewing, setRenewing] = useState(false);

  useEffect(() => onSessionEvent(() => setSessionState(getSession())), []);

  useEffect(() => {
    if (state === "valid") {
      hadValid.current = true;
      redirected.current = false;
      return;
    }
    if (renewing || redirected.current) return;
    if (state === "expired" && session?.refreshToken && !triedRefresh.current) {
      triedRefresh.current = true;
      setRenewing(true);
      void renewSession().then(ok => {
        setRenewing(false);
        if (!ok) clearSession();
        setSessionState(getSession());
      });
      return;
    }
    if (isUserSignOut()) return;                        // Sign out navigates on its own
    redirected.current = true;
    const expired = state === "expired" || hadValid.current;
    if (state === "expired") clearSession();
    navigate(signInUrl(`${location.pathname}${location.search}${location.hash}`, expired), { replace: true });
  }, [state, renewing, session, location.pathname, location.search, location.hash, navigate]);

  return state === "valid";
}

export function AdminLayout({ children }: { children: React.ReactNode }) {
  return useAdminSession() ? <AdminShell>{children}</AdminShell> : null;
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const { notifications } = useAdmin();
  const alerts = useBookingAlerts();
  const unreadCount = notifications.filter(notification => !notification.read).length + alerts.unseen;
  const navigate = useNavigate();
  const location = useLocation();
  const { currentRole, currentUser, modules, accessLoading, accountDisabled, mfa, idleMinutes, refreshAccess } = useRole();
  // issue 568: an agency account is headed by its agency's name; the open menu still says who is signed in.
  const accountName = (isAgencyRole(currentRole) && currentUser.agencyName) || currentUser.name;
  // Issue 383, both off unless the gateway says so. Ending the session is enough: the guard goes to sign-in.
  useIdleSignOut(idleMinutes, clearSession);
  // Top bar: sidebar toggle, the announcements from the gateway (#92: staff, and agency users see the ones for agencies; nothing when
  // there are none) and the user menu. No Wallet chip (#73): it returns when the gateway serves wallets.
  const announcements = useLiveAnnouncements(currentRole !== "customer");
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [profileAction, setProfileAction] = useState<ProfileAction | null>(null);
  const profileActionRef = useRef(profileAction);
  profileActionRef.current = profileAction;
  const [pendingProfileAction, setPendingProfileAction] = useState<ProfileAction | null>(null);
  const session = getSession();
  const isAuthenticated = !!session;
  const allowed = isAuthenticated && canAccessAdminPath(currentRole, location.pathname, modules);

  // Activate the admin design tokens (src/styles/theme.css). Set on <html>, not a
  // wrapper, so portal content (dropdowns, dialogs, toasts) is themed too.
  // Layout effect: applied before first paint, so no flash of public colors.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-app-theme", "admin");
    return () => root.removeAttribute("data-app-theme");
  }, []);


  useEffect(() => {
    if (!isAuthenticated) return;                       // useAdminSession redirects
    // Wait for the gateway's role: at sign-in the role starts as "customer", and sending someone to the customer area
    // before it answers left a newly approved Agency Owner on /admin/customer ("Access Denied").
    if (accessLoading) return;
    if (currentRole === "customer" && location.pathname === "/admin") {
      navigate("/admin/customer", { replace: true });
    }
    // An agency can't open the customer portal: a stale link or tab from before it was approved goes to its own dashboard.
    if (isAgencyRole(currentRole) && location.pathname === "/admin/customer") {
      navigate("/admin", { replace: true });
    }
  }, [accessLoading, currentRole, isAuthenticated, location.pathname, location.search, navigate]);

  const openProfileAction = (action: ProfileAction) => {
    toast.dismiss("account-update");
    setPendingProfileAction(action);
  };

  const handleLogout = () => {
    markUserSignOut();
    clearSession();
    toast.success("Signed out");
    if (session?.provider === "Cognito") {
      window.location.assign(cognitoLogoutUrl());
      return;
    }
    navigate("/signin");
  };

  if (isAuthenticated && accountDisabled) {
    return (
      <>
        <Helmet>
          <title>Account disabled · Travelian Admin</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <main id="admin-main-content" className="flex min-h-svh items-center justify-center bg-muted/20 p-6">
          <div className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-card">
            <h1 className="font-display text-page-title font-bold text-foreground">Your account is disabled</h1>
            <p className="mt-2 text-body text-muted-foreground">
              You can't use the Travelian admin right now. Ask a Super Admin or Admin to enable your account.
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Button size="control" variant="primary" onClick={handleLogout}>Sign out</Button>
              <Button size="control" variant="outline" asChild><Link to="/">Public site</Link></Button>
            </div>
          </div>
        </main>
      </>
    );
  }

  // Enforced staff without an authenticator see only its setup (the gateway refuses everything else too).
  if (isAuthenticated && !accessLoading && mfa?.enforced && mfa.enrolled !== true) {
    return (
      <>
        <Helmet>
          <title>Set up your authenticator · Travelian Admin</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <main id="admin-main-content" className="flex min-h-svh items-center justify-center bg-muted/20 p-4 sm:p-6">
          <div className="w-full max-w-md rounded-xl border bg-card p-6 shadow-card sm:p-8">
            <h1 className="font-display text-page-title font-bold text-foreground">Set up your authenticator</h1>
            <p className="mb-5 mt-2 text-body text-muted-foreground">
              {mfa.enrolled === false ? "Travelian staff sign in with a password and a code from an authenticator app. Set it up to continue."
                : "Your authenticator couldn't be checked. Sign out, then sign in again with your email and password."}
            </p>
            {mfa.enrolled === false && <TotpSetup onDone={() => void refreshAccess()} />}
            <Button size="control" variant="outline" className="mt-4 w-full" onClick={handleLogout}>Sign out</Button>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
    <Helmet>
      <title>{`${adminPageTitle(currentRole, location.pathname, modules)} · Travelian Admin`}</title>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
    {isAuthenticated && <AgencyApplicationPopup role={currentRole} />}
    <SidebarProvider>
      <div className="relative flex min-h-svh w-full bg-muted/20">
        <a
          href="#admin-main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2.5 focus:text-body focus:font-semibold focus:text-primary-foreground focus:shadow-card focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
        >
          Skip to main content
        </a>
        <AdminSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-30 h-16 flex items-center justify-between border-b bg-card/95 px-4 shrink-0 backdrop-blur">
            <div className="flex shrink-0 items-center gap-2">
              <SidebarTrigger />
            </div>
            <AdminAnnouncementTicker items={announcements} />
            <div className="ml-auto flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button size="control" ref={accountTriggerRef} variant="ghost" aria-label={`${accountName} — Open account menu`} className="h-11 gap-2 rounded-xl px-2">
                  <span className="relative shrink-0">
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={session?.picture} alt="" className="object-cover" />
                      <AvatarFallback className="bg-primary/10 text-primary"><UserRound aria-hidden="true" className="h-5 w-5" /></AvatarFallback>
                    </Avatar>
                    {unreadCount > 0 && canAccessAdminPath(currentRole, "/admin/notifications") && <span aria-hidden="true" className="absolute right-0 top-0 h-2 w-2 rounded-full bg-primary ring-2 ring-card" />}
                  </span>
                  <span className={cn("min-w-0 text-left", isAgencyRole(currentRole) ? "block" : "hidden sm:block")}>
                    <span className="block max-w-24 truncate text-body font-medium sm:max-w-48" title={accountName}>{accountName}</span>
                    <span className="hidden whitespace-nowrap text-label text-muted-foreground sm:block">{roleLabel(currentRole)}</span>
                  </span>
                  <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent onCloseAutoFocus={event => { if (pendingProfileAction) { event.preventDefault(); setProfileAction(pendingProfileAction); setPendingProfileAction(null); } }} align="end" sideOffset={8} className="w-64 max-w-[calc(100vw-2rem)] rounded-xl p-1.5 motion-reduce:!animate-none">
                <DropdownMenuLabel className="px-2 py-2 font-normal">
                  <p className="break-words text-body font-semibold">{currentUser.name}</p>
                  <p className="text-label text-muted-foreground">{roleLabel(currentRole)}</p>
                  {currentUser.email && <p className="break-all text-label text-muted-foreground">{currentUser.email}</p>}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => openProfileAction("view")} className="min-h-10 gap-2 rounded-lg"><UserRound aria-hidden="true" className="h-4 w-4" /> View profile</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openProfileAction("edit")} className="min-h-10 gap-2 rounded-lg"><Pencil aria-hidden="true" className="h-4 w-4" /> Edit profile</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openProfileAction("password")} className="min-h-10 gap-2 rounded-lg"><KeyRound aria-hidden="true" className="h-4 w-4" /> Change password</DropdownMenuItem>
                {canAccessAdminPath(currentRole, "/admin/notifications") && (
                  <DropdownMenuItem asChild className="min-h-10 gap-2 rounded-lg">
                    <Link to="/admin/notifications"><Bell aria-hidden="true" className="h-4 w-4" /> Notifications {unreadCount > 0 && <span className="ml-auto rounded-full bg-primary/10 px-2 text-helper font-semibold text-primary">{unreadCount} unread</span>}</Link>
                  </DropdownMenuItem>
                )}
                {/* Internal and agency roles: moved here from the sidebar. The customer sidebar keeps its link. */}
                {(isInternalRole(currentRole) || isAgencyRole(currentRole)) && (
                  <DropdownMenuItem asChild className="min-h-10 gap-2 rounded-lg">
                    <a href={SITE_URL} target="_blank" rel="noopener noreferrer"><Globe aria-hidden="true" className="h-4 w-4" /> View public site</a>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={handleLogout} className="min-h-10 gap-2 rounded-lg text-destructive focus:bg-destructive/10 focus:text-destructive">
                  <LogOut aria-hidden="true" className="h-4 w-4" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            </div>
          </header>
          {/* Bottom padding keeps content scrollable clear of the fixed Move-to-top button. */}
          <main id="admin-main-content" tabIndex={-1} className="flex-1 bg-muted/20 p-4 pb-24 focus:outline-none md:p-6 md:pb-24">
            {isAuthenticated && !accessLoading && mfa?.enrolled === false && (
              mfa.required ? <StaffAuthenticatorBanner onDone={() => void refreshAccess()} />
                : location.pathname === "/admin" && isAgencyRole(currentRole) && canAccessAdminPath(currentRole, "/admin/system/settings", modules)
                  && <AgencyAuthenticatorBanner account={session.email} />
            )}
            {!isAuthenticated ? null : accessLoading ? <div role="status" className="text-body text-muted-foreground">Loading your access…</div> : allowed ? <PageErrorBoundary key={location.pathname}>
              {/* A page's code loads here, inside the admin: the sidebar and header stay as they are (a menu folded or
                  opened by hand isn't reset, and a click during the load isn't lost). */}
              <Suspense fallback={<div role="status" className="text-body text-muted-foreground">Loading page…</div>}>{children}</Suspense>
            </PageErrorBoundary> : <AccessDeniedPage />}
          </main>
          {/* No WhatsApp chat button in the admin: it is a public-site help channel. */}
          {/* Phones: no scroll-to-top, it sat on top of rows and buttons (issue 468). */}
          <MoveToTopButton className="bottom-6 max-md:hidden" />
          {profileAction && <AdminProfileDialog key={profileAction} action={profileAction} onRestoreFocus={() => { if (!profileActionRef.current && accountTriggerRef.current?.getAttribute("aria-expanded") !== "true") accountTriggerRef.current?.focus(); }} onClose={() => setProfileAction(null)} onEdit={() => setProfileAction("edit")} />}
        </div>
      </div>
    </SidebarProvider>
    </>
  );
}
