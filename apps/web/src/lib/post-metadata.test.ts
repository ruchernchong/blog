import { describe, expect, it } from "vitest";
import { generatePostMetadata, toArticleStructuredData } from "./post-metadata";

describe("generatePostMetadata", () => {
  const metadata = generatePostMetadata(
    "A title",
    "a-title",
    "Some content",
    "A summary",
    new Date("2026-11-30T00:00:00.000Z"),
  );

  it("should not store image URLs, so the generated images are used", () => {
    expect(metadata.openGraph).not.toHaveProperty("images");
    expect(metadata.twitter).not.toHaveProperty("images");
    expect(metadata.structuredData).not.toHaveProperty("image");
  });

  it("should point the canonical and Open Graph URLs at the post", () => {
    expect(metadata.canonical).toBe("/blog/a-title");
    expect(metadata.openGraph.url).toBe("/blog/a-title");
    expect(metadata.structuredData.url).toBe("/blog/a-title");
  });
});

describe("toArticleStructuredData", () => {
  const stored = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: "A title",
    dateModified: "2026-11-30T00:00:00.000Z",
    datePublished: "2026-11-30T00:00:00.000Z",
    description: "A summary",
    image: ["/og?title=A%20title"],
    url: "/blog/a-title",
    author: { "@type": "Person", name: "Ru Chern Chong", url: "/" },
  };

  const rendered = toArticleStructuredData(stored, "https://ruchern.dev");

  it("should drop the stale stored image", () => {
    expect(rendered).not.toHaveProperty("image");
  });

  it("should make the article and author URLs absolute", () => {
    expect(rendered.url).toBe("https://ruchern.dev/blog/a-title");
    expect(rendered.author.url).toBe("https://ruchern.dev/");
  });

  it("should keep every other field unchanged", () => {
    expect(rendered).toMatchObject({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: "A title",
      dateModified: "2026-11-30T00:00:00.000Z",
      datePublished: "2026-11-30T00:00:00.000Z",
      description: "A summary",
      author: { "@type": "Person", name: "Ru Chern Chong" },
    });
  });

  it("should leave URLs that are already absolute alone", () => {
    const absolute = toArticleStructuredData(
      { ...stored, url: "https://ruchern.dev/blog/a-title" },
      "https://example.com",
    );

    expect(absolute.url).toBe("https://ruchern.dev/blog/a-title");
  });
});
