import { describe, expect, it } from "vitest";
import { generatePostMetadata } from "./post-metadata";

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
