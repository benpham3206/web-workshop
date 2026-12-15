// The product's facts, read once for every page. src/data/facts.json is written by the workshop
// from product.json and the app's plan; a page states a fact by reading it here, never by typing it.
import data from "../data/facts.json";

/** The shape scripts/facts.mjs writes. The example's lists are empty, so the types are said here. */
export interface Facts {
  facts_version: number;
  product_digest: string | null;
  plan_template_version: string | null;
  site: { world: boolean; home: string; mascot: boolean };
  product: { name: string; slug: string; one_line: string; status: string | null; status_line: string; publisher: string };
  links: { site?: string; privacy?: string; support?: string; terms?: string; app_store?: string };
  contact: { support_email?: string };
  platforms: { id: string; device: string }[];
  sensors: { id: string; name: string; purpose: string }[];
  /** The six colors in each mode. tokens.css holds the same values for the stylesheet. */
  tokens: Record<"light" | "dark", Record<"page" | "surface" | "line" | "quiet" | "text" | "accent", string>>;
  privacy: {
    /** Data that leaves the device. A page that lists what the app collects reads this and nothing else. */
    collected: { type: string; label: string; purposes: string[]; linked: boolean; tracking: boolean }[];
    /** Data that stays on the device. The app never sends it, so it is not collected and is not in `collected`. */
    on_device: { type: string; label: string; purposes: string[] }[];
    third_parties: { name: string; url: string }[];
    tracking: boolean;
  };
  legal_pages: string[];
}

export const facts: Facts = data;
export const { product, links, contact, platforms, sensors, tokens, privacy } = facts;

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** "iPhone, iPad, and Mac" */
export const sentence = (words: string[]) => list.format(words);

export const devices = platforms.map((platform) => platform.device);
