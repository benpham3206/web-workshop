# Share and discovery failures

Who it serves: a person who meets the site's address in a post or in Messages, and a person on an iPhone. They must get a picture and a name for the link, an app banner when the app has an App Store id, and nothing that claims a fact the site does not hold.

Written 2026-12-14, before the change. Each gate runs against the built `dist/`, so a gate that did not build is not a pass. `reference` is [share-reference.md](share-reference.md).

## Gates

1. A link shows no picture. Gate: with `SITE` set, the home page and a note each carry an `og:image` that is an absolute address, and the file at that address exists in `dist/`, is a PNG, is 2:1, and is at least 900 pixels wide. Kind: offline (`tests/share.test.mjs`).
2. The picture is the wrong size for X or for Messages. Gate: the generated picture is exactly 1200 by 600 pixels and under 5 MB. A picture the builder puts at `public/share.png` must be 2:1, at least 900 wide, and under 5 MB, or `make publish-check` fails and says which. Kind: offline.
3. A person using a screen reader gets nothing for the picture. Gate: `og:image:alt` is present whenever `og:image` is, is at most 420 characters, and names the product and its one line. Kind: offline.
4. A tag shows an address that is wrong or from the build machine. Gate: with `SITE` unset, no page carries `canonical`, `og:url`, or `og:image`, no `sitemap.xml` or `robots.txt` is written, and `make publish-check` says that `SITE` is missing. With `SITE=https://example.org` the canonical link of each page is `https://example.org` plus that page's path, and no built page or sitemap contains `localhost`. Kind: offline.
5. An iPhone shows a banner for an app that has no id. Gate: `apple-itunes-app` is present on every page exactly when `links.app_store` holds an `/id<digits>` address, and its `app-id` equals those digits. A link with no id gives no tag and a `make publish-check` line. Kind: offline.
6. The App Store badge appears without an id, or Apple's artwork ships from this repository. Gate: the badge's image appears exactly when an App Store id exists and `public/app-store-badge.svg` exists. No file in this repository's tracked files is that artwork. Kind: offline.
7. The structured data states something the facts do not carry. Gate: the JSON-LD parses, has `@type` `SoftwareApplication`, and holds only `name`, `description`, `url`, and, when the facts carry them, `operatingSystem` and `installUrl`. It never has `offers`, `aggregateRating`, `review`, or `applicationCategory`. `installUrl` appears only when the status is `released` and the link exists. Kind: offline.
8. A product name with quotes, an ampersand, or an angle bracket breaks the head or the JSON. Gate: a product named `Tom's "Quick" <Notes> & Co` builds; every meta tag in the home page parses with the name intact when read back as HTML; the JSON-LD parses and holds the name unchanged; and the JSON-LD cannot close its own script (the text `</script>` in a name leaves the page's script count unchanged). The sitemap and the share image build too. Kind: offline.
9. The security policy no longer holds. Gate: every existing policy test in `tests/site.test.mjs` passes in Chromium, WebKit, and Firefox, and a page with the JSON-LD logs no policy violation. Kind: offline and browser.
10. The home page gets heavier than the first round trip carries. Gate: `make budgets` reports the example's first paint at or under 14 KB gzipped, with `SITE` unset and with `SITE=https://example.org`. It was 13.6 KB. `make first-paint` is run before and after. Kind: offline.
11. The sitemap is wrong. Gate: it is valid XML in UTF-8, lists every built page except the not-found page, each `loc` absolute and under 2,048 characters, entity-escaped, and with the base path when `BASE` is set. With `BASE` other than `/`, no `robots.txt` is written and `make publish-check` says why. Kind: offline.
12. The site ships a file its notices do not name. Gate: every file in `dist/` appears in `notices.txt`, every package in the script bundles appears with a license from its own package file, and every font and picture appears with a source and a license. A font with no license file, a package with no license, or a file of a kind the notices do not know fails the build, with the file named. Kind: offline.
13. The notices are written by hand or stale. Gate: the file is rebuilt on every build, and two builds of the same source give the same bytes. Kind: offline.
14. A test never ran. Gate: `make verify` prints the new test files' names and counts, and each new test failed once before its code existed. Kind: offline.
15. The drawn picture looks like the default. Gate: placed beside the Apple reference measurements, it is 1200 by 600, is left-aligned on the page color with the mark and the name in large type, and the name stays inside the picture at 1 and at 60 characters. Kind: review.

## Quiet faults checked

- A tag that promises what the code does not do: no `twitter:site` is written, because the facts hold no X account.
- Two parts that contradict each other: the picture's text, the `og:title`, and the alt text all come from the same facts.
- A check that exits 0 without running: a missing `sharp` binary fails the build, and does not skip the picture.

Not covered: how a post looks on X itself, because this packet never opens x.com. What Safari draws for the banner, because Apple's page says banners do not appear in the iOS Simulator, and no iPhone is attached to this run. How Messages draws the preview. Those three are live gates for the owner.
