import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import type { APIContext } from "astro";
import { site } from "../site";

export async function GET(context: APIContext) {
  const entries = (await getCollection("notes"))
    .sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
  return rss({
    title: `${site.name}: notes`,
    description: "Notes for this site.",
    site: new URL(import.meta.env.BASE_URL, context.site!).toString(),
    items: entries.map((e) => ({
      title: e.data.title,
      description: e.data.summary,
      pubDate: e.data.date,
      link: `notes/${e.id}/`,
    })),
  });
}
