// Website > Blog. The gateway stores posts, makes the slug, checks the Website module and audits every change.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type AdminBlogPost = components["schemas"]["BlogPostView"];
export type BlogPostInput = components["schemas"]["BlogPostInput"];

const KEY = ["admin-blog"];
const saveMessage = "The post wasn't saved: the server didn't answer. Try again in a minute.";

export function useBlogPosts() {
  return useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/blog", undefined, { signal, unavailableMessage: "Posts can't be loaded right now. Try again in a minute." }),
  });
}

export function useBlogActions() {
  const queryClient = useQueryClient();
  const onSuccess = () => void queryClient.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: ({ post, body }: { post: AdminBlogPost | null; body: BlogPostInput }) => post
      ? gatewayPut("/v1/admin/blog/{post_id}", { ...body, expected_revision: post.revision }, { pathParams: { post_id: post.id }, unavailableMessage: saveMessage })
      : gatewayPost("/v1/admin/blog", body, { unavailableMessage: saveMessage }),
    onSuccess,
  });
  const unpublish = useMutation({
    mutationFn: (post: AdminBlogPost) =>
      gatewayPost("/v1/admin/blog/{post_id}/unpublish", undefined as never, { pathParams: { post_id: post.id }, unavailableMessage: saveMessage }),
    onSuccess,
  });
  return { save, unpublish };
}
