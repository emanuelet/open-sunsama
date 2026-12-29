/**
 * JSON-LD builders shared by the <*Schema> components (client) and
 * scripts/prerender-blog-meta.ts (baked into the HTML for crawlers that don't
 * run JavaScript). Keep imports relative: the build scripts import this file.
 */

import { isoDuration, type VideoMedia } from "./blog-media";

export const SITE_URL = "https://opensunsama.com";

export interface DocsArticleInput {
  title: string;
  description: string;
  slug: string;
  section: string;
  dateModified?: string;
}

export function docsArticleJsonLd(doc: DocsArticleInput) {
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: doc.title,
    description: doc.description,
    ...(doc.dateModified ? { dateModified: doc.dateModified } : {}),
    author: { "@type": "Organization", name: "Open Sunsama", url: SITE_URL },
    publisher: {
      "@type": "Organization",
      name: "Open Sunsama",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/open-sunsama-logo.png`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `${SITE_URL}/docs/${doc.slug}`,
    },
    articleSection: doc.section,
    inLanguage: "en",
    isAccessibleForFree: true,
    image: `${SITE_URL}/og-image.png`,
  };
}

const absolute = (url: string) =>
  url.startsWith("http") ? url : `${SITE_URL}${url}`;

export interface BlogPostingInput {
  title: string;
  description: string;
  datePublished: string;
  dateModified?: string;
  author: string;
  image?: string;
  slug: string;
}

export function blogPostingJsonLd(post: BlogPostingInput) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.datePublished,
    dateModified: post.dateModified || post.datePublished,
    author: {
      "@type": "Organization",
      name: post.author,
      url: SITE_URL,
    },
    publisher: {
      "@type": "Organization",
      name: "Open Sunsama",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/open-sunsama-logo.png`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `${SITE_URL}/blog/${post.slug}`,
    },
    image: absolute(post.image || "/og-image.png"),
  };
}

export interface FAQItem {
  question: string;
  answer: string;
}

export function faqPageJsonLd(items: FAQItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export interface BreadcrumbInput {
  label: string;
  href?: string;
}

/** Home, then each linked crumb, ending with the current page (`currentPath`).
 * Intermediate label-only crumbs (no `href`) are omitted from JSON-LD because
 * Google's BreadcrumbList validator requires `item` on every non-final ListItem. */
export function breadcrumbListJsonLd(
  items: BreadcrumbInput[],
  currentPath?: string
) {
  const crumbs: Array<{ label: string; href?: string }> = [
    { label: "Home", href: "/" },
  ];
  items.forEach((item, index) => {
    const isLast = index === items.length - 1;
    if (isLast) {
      crumbs.push({ label: item.label, href: item.href ?? currentPath });
    } else if (item.href) {
      crumbs.push(item);
    }
  });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      ...(item.href ? { item: absolute(item.href) } : {}),
    })),
  };
}

export interface SoftwareApplicationInput {
  description: string;
  url?: string;
  featureList?: string[];
}

/** Open Sunsama as a SoftwareApplication. No offers or ratings: we don't sell on price or invent reviews. */
export function softwareApplicationJsonLd(app: SoftwareApplicationInput) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Open Sunsama",
    description: app.description,
    applicationCategory: "ProductivityApplication",
    operatingSystem: "Web, macOS, Windows, Linux",
    url: absolute(app.url ?? "/"),
    downloadUrl: `${SITE_URL}/download`,
    image: `${SITE_URL}/og-image.png`,
    ...(app.featureList?.length ? { featureList: app.featureList } : {}),
    author: { "@type": "Organization", name: "Open Sunsama", url: SITE_URL },
  };
}

export function videoObjectJsonLd(video: VideoMedia) {
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description: video.description,
    thumbnailUrl: absolute(video.poster),
    uploadDate: video.uploadDate,
    duration: isoDuration(video.duration),
    contentUrl: absolute(video.mp4),
  };
}

export interface WebPageInput {
  title: string;
  description: string;
  path: string;
  dateModified: string;
}

export function webPageJsonLd(page: WebPageInput) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: page.title,
    description: page.description,
    url: absolute(page.path),
    dateModified: page.dateModified,
    inLanguage: "en",
  };
}
