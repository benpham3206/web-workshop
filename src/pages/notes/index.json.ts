import type { APIRoute } from "astro";
import { articleIndex } from "../../lib/article-feed";

export const prerender = true;

export const GET: APIRoute = async () =>
  new Response(await articleIndex(), { headers: { "Content-Type": "application/json; charset=utf-8" } });
