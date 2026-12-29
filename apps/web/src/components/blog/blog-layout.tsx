import { Link } from "@tanstack/react-router";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { ArrowRight, Check, Copy, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader, SkipLink } from "@/components/marketing/site-header";
import { ArticleSchema, Breadcrumbs, SEOHead } from "@/components/seo";
import { lastUpdated } from "@/lib/blog";
import type { BlogPost } from "@/types/blog";
import {
  TableOfContents,
  extractHeadings,
  type TOCHeading,
} from "./table-of-contents";
import { ShareButtons } from "./share-buttons";
import { BlogArticleMeta } from "./blog-article-meta";
import { BlogRelatedPosts } from "./blog-related-posts";
import { BlogFaqs } from "./blog-faqs";
import { BlogCTA } from "./blog-cta";

interface BlogLayoutProps {
  children: ReactNode;
  post: BlogPost;
  relatedPosts?: BlogPost[];
}

const MCP_URL = "https://api.opensunsama.com/mcp";

function isAiPost(post: BlogPost): boolean {
  const haystack = `${post.slug} ${post.tags.join(" ")}`.toLowerCase();
  return /\b(mcp|claude|chatgpt|ai|api)\b/.test(haystack);
}

function trackGoal(name: string, props: Record<string, string>) {
  try {
    (window as unknown as { datafast?: (e: string, p?: Record<string, string>) => void }).datafast?.(
      name,
      props
    );
  } catch {
    // Ignore analytics errors
  }
}

/** Compact inline conversion bar shown above the article on mobile and desktop. */
function InlineConvertStrip({ post }: { post: BlogPost }) {
  const [copied, setCopied] = useState(false);
  const aiFocused = isAiPost(post);

  const copyMcp = () => {
    navigator.clipboard?.writeText(MCP_URL).catch(() => {});
    setCopied(true);
    trackGoal("mcp_url_copy", { source: "blog_top_strip", slug: post.slug });
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
      <div className="flex min-w-0 items-start gap-3">
        <img
          src="/open-sunsama-logo.png"
          alt=""
          width={32}
          height={32}
          className="mt-0.5 h-8 w-8 shrink-0 rounded-lg object-cover"
        />
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold tracking-tight text-foreground">
            {aiFocused
              ? "Connect Open Sunsama to Claude, ChatGPT, or Cursor"
              : "Plan your day in Open Sunsama"}
          </p>
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
            {aiFocused
              ? "51 OAuth 2.1 MCP tools for tasks, projects, time blocks, and synced meetings."
              : "Open-source daily planner: kanban board, 2-way calendar sync, focus timer, and 51 MCP tools."}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {aiFocused ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-lg px-3 text-[12px]"
            onClick={copyMcp}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                Copied MCP URL
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy MCP URL
              </>
            )}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-lg px-3 text-[12px]"
            asChild
          >
            <Link
              to="/docs/$"
              params={{ _splat: "self-hosting/docker" }}
              onClick={() =>
                trackGoal("blog_cta_click", {
                  placement: "top_strip_docker",
                  slug: post.slug,
                })
              }
            >
              <Terminal className="h-3.5 w-3.5" />
              Self-host
            </Link>
          </Button>
        )}
        <Button size="sm" className="h-8 rounded-lg px-3.5 text-[12px]" asChild>
          <Link
            to="/register"
            onClick={() =>
              trackGoal("blog_cta_click", {
                placement: "top_strip",
                slug: post.slug,
              })
            }
          >
            Get started
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** Compact sign-up card under the table of contents. */
function TryCard({ post }: { post: BlogPost }) {
  const [copied, setCopied] = useState(false);
  const aiFocused = isAiPost(post);

  const copyMcp = () => {
    navigator.clipboard?.writeText(MCP_URL).catch(() => {});
    setCopied(true);
    trackGoal("mcp_url_copy", { source: "blog_sidebar", slug: post.slug });
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-card p-5 shadow-[0_16px_40px_-24px_hsl(var(--shadow-color)/0.35)] dark:border-white/8">
      <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.22),transparent)] blur-xl" />
      <img
        src="/open-sunsama-logo.png"
        alt=""
        width={32}
        height={32}
        className="relative h-8 w-8 rounded-lg object-cover"
      />
      <p className="relative mt-3 text-[14px] font-semibold tracking-tight">
        {aiFocused ? "51 MCP tools for your day" : "Plan your day in Open Sunsama"}
      </p>
      <p className="relative mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
        {aiFocused
          ? "Hosted OAuth 2.1 MCP server for Claude, ChatGPT, and Cursor. Open source and self-hostable."
          : "Kanban board, 2-way calendar sync, focus mode, and 51 MCP tools. Open source."}
      </p>
      <div className="relative mt-4 flex flex-col gap-2">
        <Button size="sm" className="h-8 w-full rounded-lg text-[12.5px]" asChild>
          <Link
            to="/register"
            onClick={() =>
              trackGoal("blog_cta_click", {
                placement: "sidebar",
                slug: post.slug,
              })
            }
          >
            Get started
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
        {aiFocused && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 w-full rounded-lg text-[12px]"
            onClick={copyMcp}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                Copied MCP URL
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy MCP URL
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Article page. One grid for the whole article, so breadcrumbs, title, cover
 * and body share a left edge; the TOC column is always reserved on desktop so
 * nothing shifts when the headings are read.
 */
export function BlogLayout({
  children,
  post,
  relatedPosts = [],
}: BlogLayoutProps) {
  const [headings, setHeadings] = useState<TOCHeading[]>([]);
  const canonicalUrl = `/blog/${post.slug}`;
  // Each cover has a 1200x630 JPEG twin: not every social crawler reads WebP
  const ogImage = post.image?.replace(/\.webp$/, "-og.jpg");

  // The MDX body is already in the DOM here; reading it before paint keeps the sidebar from jumping
  useLayoutEffect(() => {
    setHeadings(extractHeadings());
  }, [post.slug]);

  return (
    <div className="min-h-screen overflow-x-clip bg-background font-sans text-foreground antialiased">
      <SEOHead
        title={`${post.title} | Open Sunsama Blog`}
        description={post.description}
        canonicalUrl={canonicalUrl}
        ogImage={ogImage || "/og-image.png"}
        ogType="article"
        publishedTime={post.date}
        modifiedTime={lastUpdated(post)}
        author={post.author}
      />

      <ArticleSchema
        title={post.title}
        description={post.description}
        datePublished={post.date}
        dateModified={lastUpdated(post)}
        author={post.author}
        image={post.image}
        slug={post.slug}
      />

      <SkipLink />
      <SiteHeader />

      <main id="main" tabIndex={-1} className="relative focus:outline-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[640px]">
          <div className="landing-grid absolute inset-0 opacity-60 dark:opacity-35" />
          <div className="absolute left-1/2 top-[-200px] h-[460px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.12),transparent)] blur-2xl" />
        </div>

        <div className="container mx-auto max-w-3xl px-4 pt-8 md:pt-12 lg:max-w-272">
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-16 xl:grid-cols-[minmax(0,1fr)_16rem] xl:gap-20">
            <article className="min-w-0 pb-16">
              <Breadcrumbs
                items={[
                  { label: "Blog", href: "/blog" },
                  { label: post.title },
                ]}
                currentPath={canonicalUrl}
              />

              <div className="mt-6">
                <BlogArticleMeta post={post} canonicalUrl={canonicalUrl} />
              </div>

              <InlineConvertStrip post={post} />

              <div className="blog-prose mt-10 md:mt-12">
                {children}
                <BlogFaqs faqs={post.faqs} />
              </div>

              <div className="mt-14 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/70 bg-muted/30 px-5 py-4 dark:border-white/8 dark:bg-white/2">
                <p className="text-[14px] font-medium">
                  Found this useful? Pass it on.
                </p>
                <ShareButtons
                  title={post.title}
                  url={canonicalUrl}
                  description={post.description}
                />
              </div>
            </article>

            {/* Desktop sidebar: sticky contents plus a sign-up card */}
            <aside className="hidden lg:block">
              <div className="sticky top-24 flex max-h-[calc(100vh-7rem)] flex-col gap-8 pt-1">
                {headings.length >= 3 && (
                  <TableOfContents
                    headings={headings}
                    className="static max-h-none min-h-0 shrink overflow-auto"
                  />
                )}
                <div className="shrink-0">
                  <TryCard post={post} />
                </div>
              </div>
            </aside>
          </div>
        </div>

        <BlogRelatedPosts posts={relatedPosts} />

        <BlogCTA />
      </main>

      <SiteFooter />
    </div>
  );
}
