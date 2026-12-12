import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, Panel } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Tag } from "@/components/ui/status-badge";
import { useRole } from "@/contexts/RoleContext";
import { useBlogActions, useBlogPosts, type AdminBlogPost } from "@/lib/admin-blog";
import { canEditModule } from "@/lib/admin-modules";
import { uploadImage } from "@/lib/admin-uploads";

// Website > Blog. Data: travelian-api-gateway only. No Delete: Unpublish turns a post back into a draft.

const date = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

export default function BlogPage() {
  const { currentRole, modules } = useRole();
  const canEdit = currentRole === "super_admin" || canEditModule(modules, "website");
  const query = useBlogPosts();
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<{ post: AdminBlogPost | null } | null>(null);
  const [unpublishing, setUnpublishing] = useState<AdminBlogPost | null>(null);
  const posts = query.data?.items ?? [];
  const shown = posts.filter(post => post.title.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeading className="font-display text-page-title font-bold text-foreground">Blog</PageHeading>
        {canEdit && <Button size="control" variant="primary" onClick={() => setForm({ post: null })}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />New Post</Button>}
      </div>
      {query.isLoading && <LoadingCards count={3} label="Loading posts" />}
      {query.error && (
        <Notice tone="critical" title="Posts couldn't be loaded" role="alert">
          {query.error.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
        </Notice>
      )}
      {query.isSuccess && posts.length === 0 && <EmptyState title={canEdit ? "No posts yet. Click New Post." : "No posts yet."} />}
      {posts.length > 0 && (
        <>
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label="Search posts" placeholder="Search posts" value={search} onChange={event => setSearch(event.target.value)} className="pl-9" />
          </div>
          {shown.length === 0 ? <EmptyState title="No posts match your search">Check the spelling or clear the search.</EmptyState> : (
            <Panel padded={false} className="overflow-hidden">
              <table className="w-full table-fixed text-table">
                <caption className="sr-only">Blog posts</caption>
                <thead className="hidden border-b border-border bg-muted/40 text-left text-label text-muted-foreground md:table-header-group">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">Title</th>
                    <th scope="col" className="w-32 px-4 py-3 font-semibold">Status</th>
                    <th scope="col" className="w-36 px-4 py-3 font-semibold">Date</th>
                    <th scope="col" className="w-56 px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map(post => (
                    <tr key={post.id} data-testid="blog-row" className="flex flex-col gap-2 px-4 py-3 md:table-row md:p-0">
                      <td className="min-w-0 truncate font-semibold text-foreground md:px-4 md:py-3" title={post.title}>{post.title}</td>
                      <td className="md:px-4 md:py-3"><Tag tone={post.status === "published" ? "teal" : "neutral"}>{post.status === "published" ? "Published" : "Draft"}</Tag></td>
                      <td className="text-muted-foreground md:px-4 md:py-3">{date(post.published_at ?? post.created_at)}</td>
                      <td className={canEdit ? "md:px-4 md:py-3" : "hidden md:table-cell"}>
                        {canEdit && (
                          <div className="flex flex-wrap gap-2 md:justify-end">
                            <Button size="control" variant="outline" onClick={() => setForm({ post })} aria-label={`Edit ${post.title}`}>Edit</Button>
                            {post.status === "published" && <Button size="control" variant="ghost" onClick={() => setUnpublishing(post)} aria-label={`Unpublish ${post.title}`}>Unpublish</Button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
      {form && <PostDialog key={form.post?.id ?? "new"} post={form.post} onClose={() => setForm(null)} />}
      {unpublishing && <UnpublishDialog post={unpublishing} onClose={() => setUnpublishing(null)} />}
    </div>
  );
}

function PostDialog({ post, onClose }: { post: AdminBlogPost | null; onClose: () => void }) {
  const { save } = useBlogActions();
  const [title, setTitle] = useState(post?.title ?? "");
  const [summary, setSummary] = useState(post?.summary ?? "");
  const [content, setContent] = useState(post?.content ?? "");
  const [status, setStatus] = useState<AdminBlogPost["status"]>(post?.status ?? "draft");
  const [cover, setCover] = useState<{ key: string; url?: string | null } | null>(post?.cover_key ? { key: post.cover_key, url: post.cover_url } : null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = uploading || save.isPending;

  const pick = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadImage("blog_cover", file);
      setCover({ key: uploaded.assetKey, url: uploaded.publicUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The image couldn't be uploaded.");
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    const missing = [["Title", title], ["Short summary", summary], ["Content", content]].filter(([, value]) => !value.trim()).map(([label]) => label);
    if (missing.length) {
      setError(`Fill in: ${missing.join(", ")}.`);
      return;
    }
    setError(null);
    try {
      await save.mutateAsync({ post, body: { title, summary, content, status, cover_key: cover?.key ?? null } });
      toast.success(status === "published" ? "Post saved. It is on the website." : "Draft saved.");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The post wasn't saved. Try again.");
    }
  };

  return (
    // Clicking outside doesn't close it, so a half-written post isn't lost; Cancel, X and Escape do.
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{post ? "Edit post" : "New Post"}</DialogTitle>
          <DialogDescription>{post ? `Web address: /blog/${post.slug}` : "The web address is made from the title."}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-3">
          <FieldShell id="post-title" label="Title"><Input id="post-title" value={title} maxLength={160} onChange={event => setTitle(event.target.value)} /></FieldShell>
          <FieldShell id="post-cover" label="Cover image" hint="PNG, JPEG or WebP, up to 2 MB.">
            <Input id="post-cover" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void pick(event.target.files?.[0])} />
          </FieldShell>
          {uploading && <p role="status" className="text-label text-muted-foreground">Uploading…</p>}
          {cover && (
            <div className="flex flex-wrap items-center gap-3">
              {cover.url && <img src={cover.url} alt="Cover preview" className="h-24 w-40 rounded-md border border-border object-cover" />}
              <Button size="control" variant="outline" disabled={busy} onClick={() => setCover(null)}>Remove image</Button>
            </div>
          )}
          <FieldShell id="post-summary" label="Short summary"><Textarea id="post-summary" rows={2} value={summary} maxLength={400} onChange={event => setSummary(event.target.value)} /></FieldShell>
          <FieldShell id="post-content" label="Content"><Textarea id="post-content" rows={10} value={content} maxLength={50000} onChange={event => setContent(event.target.value)} /></FieldShell>
          <LabeledSelect id="post-status" label="Status" value={status} onChange={value => setStatus(value as AdminBlogPost["status"])}
            options={[{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }]} />
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="control" variant="primary" onClick={() => void submit()} disabled={busy}>{save.isPending ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UnpublishDialog({ post, onClose }: { post: AdminBlogPost; onClose: () => void }) {
  const { unpublish } = useBlogActions();
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    try {
      await unpublish.mutateAsync(post);
      toast.success("Post unpublished. It is a draft now.");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The post wasn't unpublished. Try again.");
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !unpublish.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unpublish this post?</DialogTitle>
          <DialogDescription className="break-words">“{post.title}” comes off the website and stays here as a draft.</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={unpublish.isPending}>Cancel</Button>
          <Button size="control" variant="primary" onClick={() => void confirm()} disabled={unpublish.isPending}>{unpublish.isPending ? "Saving…" : "Unpublish"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
