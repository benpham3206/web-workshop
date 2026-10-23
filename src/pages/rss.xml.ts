import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import type { APIContext } from "astro";

export async function GET(context: APIContext) {
  const entries = (await getCollection("log")).sort((a, b) => b.data.number - a.data.number);
  return rss({
    title: "The Observatory: the log",
    description: "Notes kept at night, on how this place is built.",
    site: new URL(import.meta.env.BASE_URL, context.site!).toString(),
    items: entries.map((e) => ({ title: e.data.title, description: e.data.summary, pubDate: e.data.date, link: `log/${e.id}/` })),
  });
}
