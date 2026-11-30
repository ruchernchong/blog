import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/queries/posts", () => ({
  getPublishedPostBySlug: vi.fn(),
  getPublishedPostSlugs: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("./components/post-article", () => ({
  PostArticle: () => null,
}));

import { getPublishedPostBySlug } from "@/lib/queries/posts";
import { generateMetadata } from "./page";

type StoredPost = NonNullable<
  Awaited<ReturnType<typeof getPublishedPostBySlug>>
>;

const staleImage = "/og?title=Stored%20title";

const storedPost = {
  slug: "stored-post",
  title: "Stored title",
  metadata: {
    description: "A stored description.",
    canonical: "/blog/stored-post",
    openGraph: {
      title: "Stored title",
      type: "article",
      url: "/blog/stored-post",
      images: [staleImage],
    },
    twitter: {
      card: "summary_large_image",
      title: "Stored title",
      images: [staleImage],
    },
  },
} as unknown as StoredPost;

const params = Promise.resolve({ slug: "stored-post" });

describe("generateMetadata", () => {
  beforeEach(() => {
    vi.mocked(getPublishedPostBySlug).mockResolvedValue(storedPost);
  });

  it("should leave out stored images so the generated opengraph-image is used", async () => {
    const metadata = await generateMetadata({ params });

    // Next.js only adds file-based images when the key is absent.
    expect(metadata.openGraph).not.toHaveProperty("images");
    expect(metadata.twitter).not.toHaveProperty("images");
  });

  it("should keep the rest of the stored Open Graph and Twitter metadata", async () => {
    const metadata = await generateMetadata({ params });

    expect(metadata.title).toBe("Stored title");
    expect(metadata.description).toBe("A stored description.");
    expect(metadata.openGraph).toMatchObject({
      title: "Stored title",
      type: "article",
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(metadata.alternates?.canonical).toBe("/blog/stored-post");
  });

  it("should call notFound when the post does not exist", async () => {
    vi.mocked(getPublishedPostBySlug).mockResolvedValue(undefined);

    await expect(generateMetadata({ params })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });
});
