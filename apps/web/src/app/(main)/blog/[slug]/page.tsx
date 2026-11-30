import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getPublishedPostBySlug,
  getPublishedPostSlugs,
} from "@/lib/queries/posts";
import { PostArticle } from "./components/post-article";

export const ensureStatic = "navigation";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPostBySlug(slug);

  if (!post) {
    notFound();
  }

  // Older posts store `/og?title=` image URLs, and that route no longer
  // exists. Next.js fills in the generated `opengraph-image` and
  // `twitter-image` only when `images` is absent: present with any value,
  // even `undefined`, it skips them. So the key is removed, not cleared.
  const { images: _openGraphImages, ...openGraph } = post.metadata.openGraph;
  const { images: _twitterImages, ...twitter } = post.metadata.twitter;

  return {
    title: post.title,
    description: post.metadata.description,
    openGraph,
    twitter,
    alternates: {
      canonical: post.metadata.canonical,
    },
  };
}

export async function generateStaticParams() {
  const publishedPosts = await getPublishedPostSlugs();
  return publishedPosts.map(({ slug }) => ({ slug }));
}

export default async function PostPage({ params }: Readonly<PageProps>) {
  const { slug } = await params;

  // Existence check outside any `use cache` scope so notFound() (a thrown
  // control signal) never fires inside a cached component. This is a cache hit.
  const post = await getPublishedPostBySlug(slug);

  if (!post) {
    notFound();
  }

  return <PostArticle slug={slug} />;
}
