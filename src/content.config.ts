import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { glob } from "astro/loaders";

// Log entries are Markdown files in src/content/log/. The number orders them.
const log = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/log" }),
  schema: z.object({
    number: z.number().int().positive(),
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
  }),
});

export const collections = { log };
