import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEOHead, DocsSchema, Breadcrumbs } from "@/components/seo";
import { DocsLayoutHeader } from "./docs-layout-header";
import { DocsLayoutFooter } from "./docs-layout-footer";
import { DocsSidebar } from "./docs-sidebar";
import {
  TableOfContents,
  extractHeadings,
  type TOCHeading,
} from "@/components/blog/table-of-contents";
import type { DocPostWithComponent, DocSection } from "@/types/docs";
import { SECTION_META } from "@/types/docs";

interface DocsLayoutProps {
  children: ReactNode;
  doc: DocPostWithComponent;
  sections: DocSection[];
}

/**
 * Layout wrapper for individual documentation pages
 * Includes sidebar navigation and optional table of contents
 */
export function DocsLayout({ children, doc, sections }: DocsLayoutProps) {
  const [headings, setHeadings] = useState<TOCHeading[]>([]);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const canonicalUrl = `/docs/${doc.slug}`;
  const sectionMeta = SECTION_META[doc.section];

  const handleCopyMcp = () => {
    navigator.clipboard?.writeText("https://api.opensunsama.com/mcp").catch(() => {});
    setCopiedMcp(true);
    try {
      (window as unknown as { datafast?: (e: string, p?: Record<string, string>) => void }).datafast?.(
        "mcp_url_copy",
        { source: "docs_header", slug: doc.slug }
      );
    } catch {
      // Ignore analytics errors
    }
    window.setTimeout(() => setCopiedMcp(false), 2000);
  };

  // Build breadcrumb items
  const breadcrumbItems = [
    { label: "Docs", href: "/docs" },
    { label: doc.title },
  ];

  // Extract headings after content renders
  useEffect(() => {
    const timer = setTimeout(() => {
      const extractedHeadings = extractHeadings();
      setHeadings(extractedHeadings);
    }, 100);
    return () => clearTimeout(timer);
  }, [doc.slug]);

  // Show TOC if 4+ headings
  const showTOC = headings.length >= 4;

  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground font-sans antialiased flex flex-col">
      <SEOHead
        title={`${doc.title} | Open Sunsama Docs`}
        description={doc.description}
        canonicalUrl={canonicalUrl}
        ogType="article"
      />
      <DocsSchema
        title={doc.title}
        description={doc.description}
        slug={doc.slug}
        section={sectionMeta?.name ?? doc.section}
        dateModified={doc.updated}
      />

      {/* Subtle background */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 right-1/4 w-[500px] h-[400px] bg-primary/3 blur-[100px] rounded-full" />
      </div>

      <DocsLayoutHeader sections={sections} currentSlug={doc.slug} />

      <div className="flex-1 container mx-auto max-w-6xl px-4">
        <div className="flex gap-8">
          {/* Sidebar - desktop only */}
          <aside className="hidden lg:block w-64 shrink-0 sticky top-14 h-[calc(100vh-3.5rem)]">
            <DocsSidebar sections={sections} currentSlug={doc.slug} />
          </aside>

          {/* Main content */}
          <main
            id="main"
            tabIndex={-1}
            className="flex-1 min-w-0 py-8 focus:outline-hidden"
          >
            <article className="max-w-3xl">
              {/* Breadcrumbs */}
              <Breadcrumbs items={breadcrumbItems} currentPath={canonicalUrl} />

              {/* Page header */}
              <header className="mb-8">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight mb-2">
                  {doc.title}
                </h1>
                <p className="text-muted-foreground">{doc.description}</p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button size="sm" className="h-8 rounded-lg px-3.5 text-[12px]" asChild>
                    <Link
                      to="/register"
                      onClick={() => {
                        try {
                          (
                            window as unknown as {
                              datafast?: (e: string, p?: Record<string, string>) => void;
                            }
                          ).datafast?.("docs_cta_click", { slug: doc.slug });
                        } catch {
                          // Ignore analytics errors
                        }
                      }}
                    >
                      Try hosted Open Sunsama
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-lg px-3 text-[12px]"
                    onClick={handleCopyMcp}
                  >
                    {copiedMcp ? (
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
                </div>
              </header>

              {/* Content with optional TOC */}
              <div className={showTOC ? "flex gap-8" : ""}>
                <div className={showTOC ? "flex-1 min-w-0" : ""}>
                  <div className="docs-prose">{children}</div>
                </div>

                {/* TOC sidebar (desktop only, when enough headings) */}
                {showTOC && (
                  <aside className="hidden xl:block w-48 shrink-0">
                    <div className="sticky top-24">
                      <TableOfContents headings={headings} />
                    </div>
                  </aside>
                )}
              </div>
            </article>
          </main>
        </div>
      </div>

      <DocsLayoutFooter />
    </div>
  );
}
