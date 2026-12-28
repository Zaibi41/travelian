import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GatewayError, gatewayDelete, gatewayGetFile, gatewayPutFile } from "@/lib/gateway/client";

/** The agency's logo, printed on its own tickets and itineraries. PNG or JPEG, at most 512 KB, up to 2000 px a side
 *  (the gateway checks the file itself). Only the agency owner changes it. */
export const LOGO_MAX_BYTES = 512 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg"];
const KEY = ["agency-logo"] as const;

/** The logo as a blob, or null when none is set. Fetched with the user's token (never a plain link). */
async function fetchLogo(): Promise<Blob | null> {
  try {
    return await gatewayGetFile("/v1/agency/logo", "image/png, image/jpeg");
  } catch (error) {
    if (error instanceof GatewayError && error.kind === "not_found") return null;
    throw error;
  }
}

export const useAgencyLogo = (enabled = true) => useQuery({ queryKey: KEY, queryFn: fetchLogo, staleTime: 60_000, enabled });

/** What is wrong with the chosen file, before anything is sent; null when it can be uploaded. */
export function logoFileProblem(file: File): string | null {
  if (!LOGO_TYPES.includes(file.type)) return "Choose a PNG or JPEG image.";
  if (file.size > LOGO_MAX_BYTES) return "The logo is larger than 512 KB. Use a smaller PNG or JPEG.";
  return null;
}

export function useSaveAgencyLogo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => gatewayPutFile("/v1/agency/logo", file),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRemoveAgencyLogo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => gatewayDelete("/v1/agency/logo"),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
