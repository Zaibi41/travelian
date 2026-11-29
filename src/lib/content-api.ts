// The website's articles, from the gateway's public blog (published posts only; no sign-in). The admin Blog tab is
// src/lib/admin-blog.ts.
import type { BlogPost } from "@/data/models";
import type { components } from "@/lib/gateway/schema";

type Summary = components["schemas"]["PublicArticleSummary"];
type Article = components["schemas"]["PublicArticle"];

const endpoint = () => `${(import.meta.env.VITE_TRAVELIAN_GATEWAY_BASE_URL?.trim() || "").replace(/\/+$/, "")}/v1/public/blog`;

function toPost(article: Summary | Article): BlogPost {
  return {
    postId: article.slug, slug: article.slug, title: article.title, excerpt: article.summary,
    content: "content" in article ? article.content : "", author: "Travelian", category: "", tags: [], status: "published",
    publishedAt: new Date(article.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" }),
    image: article.cover_url ?? undefined,
  };
}

export async function listBlogPosts(): Promise<BlogPost[]> {
  const response = await fetch(endpoint());
  if (!response.ok) throw new Error("Unable to load blog posts");
  const payload = (await response.json()) as { items?: Summary[] };
  return (payload.items ?? []).map(toPost);
}

export async function getBlogPost(slug: string): Promise<BlogPost | null> {
  const response = await fetch(`${endpoint()}/${encodeURIComponent(slug)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Unable to load blog post");
  return toPost((await response.json()) as Article);
}
