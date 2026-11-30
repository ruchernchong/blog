import readingTime from "reading-time";
import { SITE_NAME } from "@/config";
import type { PostMetadata } from "@/schema";
import truncate from "@/utils/truncate";

export function generatePostMetadata(
  title: string,
  slug: string,
  content: string,
  summary: string | null,
  publishedAt: Date | null,
): PostMetadata {
  const description = summary ? truncate(summary) : "";
  const postUrl = `/blog/${slug}`;
  const publishedTime = publishedAt
    ? publishedAt.toISOString()
    : new Date().toISOString();

  return {
    readingTime: readingTime(content).text,
    description,
    canonical: postUrl,
    openGraph: {
      title,
      siteName: SITE_NAME,
      description,
      type: "article",
      publishedTime,
      url: postUrl,
      locale: "en_SG",
    },
    twitter: {
      card: "summary_large_image",
      site: "@ruchernchong",
      title,
      description,
    },
    structuredData: {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: title,
      dateModified: publishedTime,
      datePublished: publishedTime,
      description,
      url: postUrl,
      author: {
        "@type": "Person",
        name: "Ru Chern Chong",
        url: "/",
      },
    },
  };
}

/**
 * The article JSON-LD as rendered. Stored JSON-LD has relative URLs, and older
 * posts carry an `/og?title=` image whose route no longer exists. Crawlers need
 * absolute URLs, and a dead image is worse than none.
 */
export function toArticleStructuredData(
  stored: PostMetadata["structuredData"],
  baseUrl: string,
) {
  const { image: _image, ...rest } = stored;
  return {
    ...rest,
    url: new URL(rest.url, baseUrl).toString(),
    author: {
      ...rest.author,
      url: new URL(rest.author.url, baseUrl).toString(),
    },
  };
}
