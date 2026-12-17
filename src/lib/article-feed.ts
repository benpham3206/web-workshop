import { createHash } from "node:crypto";
import { getCollection } from "astro:content";

const fileLimit = 256 * 1024;
const totalLimit = 8 * 1024 * 1024;
const articleID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

export async function articleFiles() {
  const notes = await getCollection("notes");
  if (notes.length > 128) {
    throw new Error("The article feed supports up to 128 notes.");
  }

  let total = 0;
  const articles = notes.map(({ id, data, body }) => {
    if (!articleID.test(id)) {
      throw new Error(`The note ID "${id}" is not a safe article filename.`);
    }
    const date = data.date.toISOString().split("T")[0];
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date.startsWith("0000") || !data.title.trim()) {
      throw new Error(`The note "${id}" needs a title and a calendar date.`);
    }
    if (body === undefined) {
      throw new Error(`The note "${id}" has no Markdown body.`);
    }
    const size = Buffer.byteLength(body);
    if (size > fileLimit) {
      throw new Error(`The note "${id}" exceeds the 256 KiB Markdown limit.`);
    }
    total += size;
    return {
      post: { id, title: data.title, summary: data.summary, date, sha256: createHash("sha256").update(body).digest("hex") },
      markdown: body,
    };
  });
  if (total > totalLimit) {
    throw new Error("The article feed exceeds the 8 MiB Markdown limit.");
  }
  return articles.sort((a, b) => {
    if (a.post.date !== b.post.date) return a.post.date < b.post.date ? 1 : -1;
    return a.post.id.localeCompare(b.post.id, "en");
  });
}

export async function articleIndex() {
  const articles = await articleFiles();
  const index = JSON.stringify({ version: 1, posts: articles.map(({ post }) => post) });
  if (Buffer.byteLength(index) > fileLimit) {
    throw new Error("The article index exceeds the 256 KiB limit.");
  }
  return index;
}
