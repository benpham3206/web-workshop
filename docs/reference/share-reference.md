# Reference: how a link to the site looks, and what it tells a search engine

Who it serves: a person who sees the site's address in a post on X or in Messages, and a person on an iPhone who opens it. The result they notice is a picture and a name instead of a bare address, and a banner that opens the app.

Every page below was read on 2026-12-14. Measurements are from the files served that day. No image is saved here, because the pictures belong to their owners; the numbers are what the work matches.

## Property 1: the preview picture

Match: the preview pictures on apple.com/iphone, apple.com/app-store, and developer.apple.com, for size and file type.
Source: the `og:image` of each page, fetched 2026-12-14.
Measured:
- `apple.com/iphone`: 1200 by 630, PNG, 365,858 bytes (file size from the response).
- `apple.com/app-store`: 1200 by 630, PNG, 206,753 bytes.
- `developer.apple.com`: 1200 by 630, PNG, 26,479 bytes.
- X's large card: aspect ratio 2:1, at least 300 by 157 and at most 4096 by 4096 pixels, under 5 MB, JPG, PNG, WEBP, or GIF, and SVG is not supported. Source: X's page "Summary Card with Large Image", read as the Internet Archive's copy of 2026-02-04, because docs.x.com no longer carries the card pages (its sitemap lists none, and the old address redirects to its overview).
- Apple's [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages): images at least 900 pixels wide, nothing under 150 pixels wide is used as a picture, the page itself at most 1 MB, and "Avoid text in preview images", because Messages shows the image at sizes that can make text unreadable. Read 2026-12-14.
Take: one PNG, wide enough for Apple (1200 px), and 2:1 so X shows it uncropped. Name and mark in large type. Leave: Apple's 1200 by 630, because X asks for 2:1, so a 630 px tall picture loses a little at its top and bottom there.
Default to avoid: the product's name centered on a gradient, with the one line under it in small type.

## Property 2: the tags

Match: the `<head>` of apple.com/iphone, apple.com/app-store, and developer.apple.com.
Source: the three pages above, fetched 2026-12-14.
Measured: each carries `og:title`, `og:url`, `og:image`, `og:site_name`, `og:type` set to `website`, and `twitter:card` set to `summary_large_image`. apple.com's two add `og:description` where the page has one. None carries `twitter:site`, `twitter:image`, or width and height tags.
Also read:
- The Open Graph protocol (ogp.me): the four required properties are `og:title`, `og:type`, `og:image`, and `og:url`. `og:image:alt` is for "a description of what is in the image (not a caption)" and a page that sets an image "should specify" it.
- X's markup table (archive copy of 2026-02-01): `twitter:image:alt` takes at most 420 characters and falls back to `og:image:alt`. `twitter:title` falls back to `og:title` and `twitter:description` to `og:description`. `twitter:site` needs an X account name, and the site holds none.
- TN3156: put the site's name in `og:site_name`, not in `og:title`. Metadata must be in the page itself, because Messages runs no JavaScript and follows no `meta` redirect.
Take: the six tags apple.com sends, plus the description and the image's alt text. Leave: `twitter:site` and the image's width and height, which this site cannot state truthfully or does not need.
Default to avoid: `og:title` and `og:description` alone, which is what the layout sent before this work.

## Property 3: the iPhone banner and the badge

Match: Apple's page [Promoting Apps with Smart App Banners](https://developer.apple.com/documentation/webkit/promoting-apps-with-smart-app-banners), read 2026-12-14.
Measured: one tag, `<meta name="apple-itunes-app" content="app-id=...">`. `app-id` is required and `app-argument` is optional. Safari draws the banner and hides it where the app is unavailable.
Match: Apple's [App Store marketing guidelines](https://developer.apple.com/app-store/marketing/guidelines/), read 2026-12-14, for the badge. Use only the artwork Apple provides. Do not modify, angle, or animate it, and do not translate "App Store". Use at most one badge in a layout, subordinate to the main message, at least 40 px tall on screen, with clear space of a quarter of its height. The license to the artwork is "limited, non-exclusive, non-transferable" and holds "only while You are a member of the Apple Developer Program". Credit "Apple and the Apple Logo" once where legal information appears.
Take: the one tag and the badge's rules, and an `app-id` only from an https link on `apps.apple.com`, or on `itunes.apple.com`, the older address that still leads to the store, with no port and no login. An id on any other host names no app in the App Store, so the page shows no banner and no badge for it and `make publish-check` names the link. The two hosts come from the review that found the fault. Apple's page above was not read again for them, so it is not their source here. Leave: the artwork itself. A non-transferable license means this repository cannot ship the badge to every builder. The builder puts the file Apple gave them at `public/app-store-badge.svg`, and the page shows it only then.
Default to avoid: a hand-drawn "Download" pill, or a copy of Apple's badge committed to this repository.

## Property 4: what a search engine is told

Match: Google's [software app structured data](https://developers.google.com/search/docs/appearance/structured-data/software-app) page, schema.org's [SoftwareApplication](https://schema.org/SoftwareApplication), and the [sitemap protocol](https://www.sitemaps.org/protocol.html), all read 2026-12-14.
Measured:
- Google's rich result needs `name`, `offers.price`, and one of `aggregateRating` or `review`. The facts hold no price and no rating, so the site claims neither, and the page does not describe itself as eligible. `operatingSystem` and `applicationCategory` are only recommended.
- schema.org's `installUrl` is "URL at which the app may be installed".
- A sitemap lists absolute URLs, each under 2,048 characters, entity-escaped, in a UTF-8 file of at most 50,000 URLs and 50 MB. A sitemap at `/repo/sitemap.xml` may list only URLs that start with `/repo/`.
- [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.txt), section 2.3, read 2026-12-14: robots.txt must be at `/robots.txt` in the top-level path of the service. A site served under a base path cannot publish one.
Take: the facts the site holds (name, one line, devices, the App Store link once the app is released) and the sitemap's rules. Leave: price, rating, and category, which no fact carries.
Default to avoid: a sitemap with relative paths or with `localhost` in it, and structured data that states a price of 0 because Google asks for one.
