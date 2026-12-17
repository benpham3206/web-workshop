import type { APIRoute, GetStaticPaths } from "astro";
import { articleFiles } from "../../lib/article-feed";

export const prerender = true;

export const getStaticPaths = (async () =>
  (await articleFiles()).map(({ post, markdown }) => ({ params: { id: post.id }, props: { markdown } }))) satisfies GetStaticPaths;

export const GET: APIRoute<{ markdown: string }> = ({ props }) =>
  new Response(props.markdown, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
