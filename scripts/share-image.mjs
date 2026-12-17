// Draws the picture a link shows in a post or in Messages: the site's mark, its name, and its one line, in
// the site's page and text colors. `public/share.png` replaces it (see scripts/outputs.mjs). It is a
// PNG at 2:1 because X's large card asks for that, and 1200 pixels wide because Apple's TN3156 asks for
// at least 900 (docs/reference/share-reference.md names both pages and the day they were read).
//
// The lettering is the system's own sans-serif, the face world.md chooses for the site, so no font file
// is shipped. Another machine may draw the same words in its own face, and the same machine always draws
// the same bytes. sharp draws it: Astro installs sharp for astro:assets, so no new package is needed.
/** @import { OverlayOptions } from "sharp" */
import { SHARE_SIZE } from "./share.mjs";

export const MARGIN = 80;
export const MARK_SIZE = 144;
const GAP = 24;
const LINE_SIZE = 44;
/** The sizes the name may take, largest first. The name takes the largest that fits. */
const NAME_SIZES = [112, 96, 80, 68, 56, 48, 40, 32, 26];
const FACE = "system-ui, sans-serif";
const TEXT_WIDTH = SHARE_SIZE.width - 2 * MARGIN;

/**
 * sharp, loaded when a picture is first drawn, so a command that draws nothing, such as `astro dev`, never loads
 * its native part. A missing or broken sharp stops the build with the reason, and does not skip the picture.
 */
async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch (error) {
    throw new Error(`The share picture is drawn with sharp, and sharp did not load: ${error instanceof Error ? error.message : String(error)}. Run npm ci again on this machine.`, { cause: error });
  }
}

/** The width and height of a PNG, read from its header, or null when the bytes are not a PNG. */
export function pngSize(/** @type {Buffer} */ bytes) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature) || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// Pango reads the text as markup. A control character is not allowed in it, and these five are written as entities.
const markup = (/** @type {string} */ text) => text
  .replace(/\p{Cc}/gu, " ")
  .replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[/** @type {"&"} */ (char)]);

/**
 * One block of text, drawn at one size and wrapped to the picture's width.
 * @param {Awaited<ReturnType<typeof loadSharp>>} sharp
 * @param {string} text
 * @param {number} size
 * @param {string} color
 * @param {number} weight
 */
async function setText(sharp, text, size, color, weight) {
  const { data, info } = await sharp({
    text: { text: `<span foreground="${color}" weight="${weight}">${markup(text)}</span>`, font: `${FACE} ${size}px`, width: TEXT_WIDTH, rgba: true, wrap: "word-char", align: "left", dpi: 72 },
  }).png().toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

/**
 * The picture, and where each part sits in it.
 * @param {{ name: string, line: string, colors: { page: string, text: string, quiet: string }, mark: Buffer | null }} given
 *   mark is an SVG, or null to draw none
 */
export async function drawShareImage({ name, line, colors, mark }) {
  const sharp = await loadSharp();
  const { width, height } = SHARE_SIZE;
  const bottom = height - MARGIN;
  // A product with no one-line description gets a picture with the name alone: Pango has nothing to draw for an empty line.
  const lineBlock = line.trim() ? await setText(sharp, line, LINE_SIZE, colors.quiet, 400) : null;
  const lineTop = bottom - (lineBlock?.height ?? 0);
  // Everything between the mark and the line belongs to the name.
  const nameTop = MARGIN + MARK_SIZE + 2 * GAP;
  const room = lineTop - (lineBlock ? GAP : 0) - nameTop;
  let nameBlock = null;
  for (const size of NAME_SIZES) {
    const block = await setText(sharp, name, size, colors.text, 600);
    if (block.height <= room) {
      nameBlock = block;
      break;
    }
  }
  // A name too long for the smallest size loses its end, by whole letters, until it fits.
  if (!nameBlock) {
    const letters = [...name];
    while (!nameBlock && letters.length > 1) {
      letters.pop();
      const block = await setText(sharp, `${letters.join("").trimEnd()}…`, NAME_SIZES.at(-1) ?? 26, colors.text, 600);
      if (block.height <= room) nameBlock = block;
    }
  }
  if (!nameBlock) throw new Error("The name cannot be drawn in the room the picture has.");
  const nameBoxTop = lineTop - (lineBlock ? GAP : 0) - nameBlock.height;

  /** @type {OverlayOptions[]} */
  const layers = [];
  if (mark) {
    layers.push({ input: await sharp(mark, { density: 300 }).resize(MARK_SIZE, MARK_SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), left: MARGIN, top: MARGIN });
  }
  layers.push({ input: nameBlock.input, left: MARGIN, top: nameBoxTop });
  if (lineBlock) layers.push({ input: lineBlock.input, left: MARGIN, top: lineTop });
  const png = await sharp({ create: { width, height, channels: 3, background: colors.page } })
    .composite(layers)
    .png({ compressionLevel: 9 })
    .toBuffer();
  return {
    png,
    boxes: {
      mark: mark ? { left: MARGIN, top: MARGIN, width: MARK_SIZE, height: MARK_SIZE } : null,
      name: { left: MARGIN, top: nameBoxTop, width: nameBlock.width, height: nameBlock.height },
      line: lineBlock ? { left: MARGIN, top: lineTop, width: lineBlock.width, height: lineBlock.height } : null,
    },
  };
}
