// Website > Pages and Branding (Super Admin). The gateway checks the text, refuses everyone else and audits every change.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayDelete, gatewayGet, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";
import type { SitePageSlug, SiteTexts } from "@/lib/site-text";

export type SitePage = components["schemas"]["SitePage"];
export type SiteContactInput = components["schemas"]["SiteContact"];
export type SiteImageSlot = "site_logo" | "site_logo_dark" | "favicon";

const unavailableMessage = "This can't be loaded right now. Try again in a minute.";
const saveMessage = "Nothing was saved: the server didn't answer. Try again in a minute.";
const BRANDING = ["site-branding"];

export function useSitePageAdmin(slug: SitePageSlug) {
  return useQuery({
    queryKey: ["site-page", slug], refetchOnWindowFocus: false,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/site-pages/{slug}", undefined, { pathParams: { slug }, signal, unavailableMessage }),
  });
}

export function useSitePageActions(slug: SitePageSlug) {
  const queryClient = useQueryClient();
  const onSuccess = (page: SitePage) => { queryClient.setQueryData(["site-page", slug], page); };
  const options = { pathParams: { slug }, unavailableMessage: saveMessage };
  const save = useMutation({
    mutationFn: ({ content, loaded }: { content: SiteTexts; loaded: SitePage }) =>
      gatewayPut("/v1/admin/site-pages/{slug}", { content, expected_updated_at: loaded.updated_at }, options), onSuccess,
  });
  const reset = useMutation({
    mutationFn: (loaded: SitePage) => gatewayPost("/v1/admin/site-pages/{slug}/reset", { expected_updated_at: loaded.updated_at }, options), onSuccess,
  });
  return { save, reset };
}

export function useBranding() {
  return useQuery({ queryKey: BRANDING, refetchOnWindowFocus: false,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/site-branding", undefined, { signal, unavailableMessage }) });
}

export function useBrandingActions() {
  const queryClient = useQueryClient();
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: BRANDING });
  const setImage = useMutation({
    mutationFn: ({ slot, key }: { slot: SiteImageSlot; key: string }) =>
      gatewayPut("/v1/admin/site-assets/{slot}", { asset_key: key }, { pathParams: { slot }, unavailableMessage: saveMessage }), onSuccess,
  });
  const resetImage = useMutation({
    mutationFn: (slot: SiteImageSlot) => gatewayDelete("/v1/admin/site-assets/{slot}", { pathParams: { slot }, unavailableMessage: saveMessage }), onSuccess,
  });
  const setContact = useMutation({
    mutationFn: (body: SiteContactInput) => gatewayPut("/v1/admin/site-branding/contact", body, { unavailableMessage: saveMessage }), onSuccess,
  });
  const resetContact = useMutation({
    mutationFn: () => gatewayDelete("/v1/admin/site-branding/contact", { unavailableMessage: saveMessage }), onSuccess,
  });
  return { setImage, resetImage, setContact, resetContact };
}
