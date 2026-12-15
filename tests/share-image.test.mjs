// The share picture is drawn at build time from the product's name, one line, colors, and mark. These
// tests draw it directly, so the failures that need an odd name do not need a whole build.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { drawShareImage, MARK_SIZE, MARGIN, pngSize } from "../scripts/share-image.mjs";
import { SHARE_MAX_BYTES, SHARE_SIZE } from "../scripts/share.mjs";

const colors = { page: "#FFFFFF", text: "#1C1C1F", quiet: "#515157" };
const mark = readFileSync("public/favicon.svg");
const line = "A starting point for small, quiet sites.";

/** @param {string} name */
const draw = (name, given = {}) => drawShareImage({ name, line, colors, mark, ...given });

test("the picture is a PNG of exactly the size X and Messages ask for, and far under X's limit", async () => {
  const { png } = await draw("Example");
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["png", SHARE_SIZE.width, SHARE_SIZE.height]);
  assert.ok(SHARE_SIZE.width / SHARE_SIZE.height === 2, "X shows a large card at 2:1");
  assert.ok(SHARE_SIZE.width >= 900, "Apple's TN3156 asks for at least 900 pixels");
  assert.ok(png.length < SHARE_MAX_BYTES, `${png.length} bytes`);
  assert.deepEqual(pngSize(png), { width: SHARE_SIZE.width, height: SHARE_SIZE.height });
});

test("the same inputs draw the same bytes", async () => {
  const [one, two] = await Promise.all([draw("Example"), draw("Example")]);
  assert.ok(one.png.equals(two.png));
  const other = await draw("Example", { line: "Another line." });
  assert.ok(!one.png.equals(other.png), "the line is drawn");
});

test("the page color fills the picture, and the picture holds the name's ink", async () => {
  const { png } = await draw("Example");
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (/** @type {number} */ x, /** @type {number} */ y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  assert.deepEqual(at(2, 2), [255, 255, 255]);
  assert.deepEqual(at(info.width - 3, info.height - 3), [255, 255, 255]);
  let ink = 0;
  for (let x = 0; x < info.width; x += 2) for (let y = 0; y < info.height; y += 2) if (at(x, y)[0] < 128) ink += 1;
  assert.ok(ink > 500, `${ink} dark samples`);
});

// A name of any length, in any script, stays inside the margins and below the mark.
for (const [label, name] of /** @type {const} */ ([
  ["one character", "A"],
  ["quotes, an ampersand, and angle brackets", "Tom's \"Quick\" <Notes> & Co"],
  ["markup that closes a tag", "</span><b>Bold</b> &amp; &lt;"],
  ["sixty characters", "Sixty characters make a name that has to wrap onto lines....."],
  ["one long word", "Supercalifragilisticexpialidocious".repeat(3)],
  ["two hundred characters", `${"Word ".repeat(40)}`.trim()],
  ["Japanese", "日本語のアプリ"],
  ["emoji", "Notes 📝 and more"],
  ["control characters", "Line\none\ttwo\u0000three"],
])) {
  test(`a name of ${label} fits the picture`, async () => {
    const { png, boxes } = await draw(name);
    assert.deepEqual(pngSize(png), { width: SHARE_SIZE.width, height: SHARE_SIZE.height });
    assert.ok(boxes.line, "the line is drawn");
    for (const box of [boxes.name, boxes.line]) {
      assert.ok(box.left >= MARGIN, `${box.left} is inside the left margin`);
      assert.ok(box.left + box.width <= SHARE_SIZE.width - MARGIN, `the text ends at ${box.left + box.width}`);
      assert.ok(box.top + box.height <= SHARE_SIZE.height - MARGIN, `the text ends at ${box.top + box.height}`);
    }
    assert.ok(boxes.name.top >= MARGIN + MARK_SIZE, `the name starts at ${boxes.name.top}, under the mark`);
    assert.ok(boxes.name.top + boxes.name.height <= boxes.line.top, "the name ends above the line");
  });
}

test("a picture can be drawn with no mark", async () => {
  const { png, boxes } = await draw("Example", { mark: null });
  assert.deepEqual(pngSize(png), { width: SHARE_SIZE.width, height: SHARE_SIZE.height });
  assert.equal(boxes.mark, null);
});

test("pngSize reads a PNG's size from its header, and refuses anything else", () => {
  const header = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 4, 176, 0, 0, 2, 88])]);
  assert.deepEqual(pngSize(header), { width: 1200, height: 600 });
  assert.equal(pngSize(Buffer.from("GIF89a")), null);
  assert.equal(pngSize(header.subarray(0, 20)), null);
});

test("a product with no one-line description gets a picture of its name alone", async () => {
  for (const line of ["", "   "]) {
    const { png, boxes } = await draw("Example", { line });
    assert.deepEqual(pngSize(png), { width: 1200, height: 600 });
    assert.equal(boxes.line, null);
    assert.ok(boxes.name.top + boxes.name.height <= 600 - MARGIN, "the name sits on the bottom margin");
  }
});
