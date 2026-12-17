# Reference: what a live site must do, and what a host allows

Who it serves: a builder who runs `make live-check SITE=https://...` after the site is on a host. The command reads the live site as a stranger does and judges it by the rules below. Every rule is a floor with a reason. A site may do more.

Every page below was read on 2026-12-14. Where a page was read as the Internet Archive's copy, its date is given. The rule ids are the ids the command prints. `live-check-failures.md` holds the gates.

## Speed rules

### `https` and `http2`

Match: a visitor's browser on a phone, opening the address from a post.
Source: the TLS connection's own answers. The command offers `h2` and `http/1.1` in ALPN and reads which one the server picked, and the TLS version. It reads no header for this.
Take: `h2` is the floor. HTTP/3 runs over QUIC, and Node 22.23.1 has no `node:quic` module (checked by importing it on 2026-12-14), so the command cannot open an HTTP/3 connection. It reads the TLS connection it can open, and a host that serves HTTP/3 beside HTTP/2 is judged by the HTTP/2. A host that serves HTTP/3 and no HTTP/2 or HTTP/1.1 cannot be read.
Leave: the certificate's chain and its size. `make first-paint` models neither.

### `compression`

Source: MDN, [Content-Encoding](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Encoding), read 2026-12-14. "Servers should compress data as much as possible", and `gzip` and `br` are listed values. The page lists `zstd` too.
Take: every text file the command reads, the home page and the `_astro/` scripts and styles, comes back with `Content-Encoding` of `gzip`, `br`, or `zstd`. The command offers `gzip` and `br`. A file under 1,024 bytes is left out because it fits in one packet and compressing it can make it larger. The 1,024 is this repository's line, not MDN's.
Default to avoid: a host that compresses only some types, so the home page is sent whole.

### `address-answers` and `http-one-hop`

Source: web.dev, [Optimize TTFB](https://web.dev/articles/optimize-ttfb), read 2026-12-14. "One redirect can certainly add unwanted latency to a navigation request", and a common cause is "not including the https:// scheme (so browsers default to http:// which then redirects) or because trailing slashes are not appropriately included or excluded". The page says HSTS removes the HTTP-to-HTTPS redirect from later visits.
Take: the address the builder posts answers 200 with the page, with no redirect of the host's own. `http://` is its own rule, because a link posted with no scheme costs one hop that the host cannot avoid. The floor for it is that the one hop lands on the posted `https://` address, and not on a second redirect and not on the page over plain HTTP.
Leave: whether the redirect is 301 or 308. MDN's HSTS page (below) says a permanent redirect, and the command does not tell them apart.

### `cache-assets` and `cache-pages`

Source: MDN, [Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control), read 2026-12-14.
Measured:
- `immutable` means "the response will not be updated while it's fresh". With a hash or version in the file's name and a long `max-age`, MDN says "you can also add immutable to avoid revalidation". Astro writes a hash into every file name under `_astro/`.
- `no-cache` means the response "can be stored in caches, but the response must be validated with the origin server before each reuse".
Take: a file under `_astro/` carries a `max-age` of at least 31,536,000 seconds and `immutable`. A page carries a `max-age` of 1 to 600 seconds, and any `stale-while-revalidate` counts toward it, because a browser still shows the old page for that long. A page cached for a long time would name `_astro/` files a later deploy has removed, so a longer one, or none, fails. `no-cache` and `max-age=0` are a warning: they are safe, and they undo `src/lib/pages-ahead.ts` in Safari. On 2026-12-15 `make first-paint THEN=/support/` timed a tap on the modelled phone network at 14 ms with `max-age=600`. Ten minutes is what GitHub Pages sends. The year is this repository's choice. MDN's examples use 604,800.
Leave: `public` and `s-maxage`.

### `tls-records`

Source: [RFC 8446](https://www.rfc-editor.org/rfc/rfc8446.txt), sections 5.1 and 5.2, read 2026-12-14. A TLS 1.3 record has a 5-byte header, a type byte (23 for data), a 2-byte legacy version (0x0303), and a 2-byte length of the bytes that follow. A record's length "MUST NOT exceed 2^14 + 256 bytes". Each record is sealed by one AEAD operation whose output is "either the plaintext or an error", so a reader cannot use a part of a record. That last step is inferred from section 5.2, which does not say it in these words.
Source: [RFC 6928](https://www.rfc-editor.org/rfc/rfc6928.txt), read 2026-12-14. The initial window is "min (10*MSS, max (2*MSS, 14600))", which is 14,600 bytes for a 1,460-byte segment.
Source: nginx, [ssl_buffer_size](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_buffer_size), read 2026-12-14. The default is 16k, which "corresponds to minimal overhead when sending big responses". "To minimize Time To First Byte it may be beneficial to use smaller values, for example: ssl_buffer_size 4k;".
Take: the command opens each connection through a tap that copies the bytes the server sends, reads each record's header, and keeps the size of every record the server sent after the handshake. For the home page, the rule adds up the bytes in whole records that end inside the first 14,600 bytes after the request. A record that starts inside the window and ends beyond it cannot be read until a second round trip. The rule passes when those bytes are at least half the window, or when the whole answer is smaller than the window. It fails when they are fewer, which a single 16 KB record always causes. The half is this repository's line, and the window and the nginx example are the sources.
Limits: the first window is a model. A host with a larger initial window or a path with a smaller segment moves the line. The small records TLS 1.3 sends after the handshake, such as session tickets, count toward the first bytes and as readable, because they cannot be told from data, and they hold about 600 bytes in the cases tested. A record that straddles the window is the only kind that costs a trip, so a host that sends records of 4,096 bytes loses at most one record's share of the window.

## Finding rules

### `canonical`

Source: none read. The rule is the one the packet states, and the workshop's layout writes the link from `SITE` (`src/layouts/Site.astro`). The rule compares what each page says with the address the command fetched.
Take: every page the command reads, the home page and the sitemap's pages, has one `<link rel="canonical">` whose address equals the address the page was fetched from after the host's own redirects.

### `share-picture`

Source: X, "Summary with large image", read 2026-12-14 as the Internet Archive's copy of 2026-02-04, because the live address no longer carries the page. "Images for this Card support an aspect ratio of 2:1 with minimum dimensions of 300x157 or maximum of 4096x4096 pixels. Images must be less than 5MB in size. JPG, PNG, WEBP and GIF formats are supported. ... SVG is not supported."
Source: X, "Cards markup tag reference", read 2026-12-14 as the Internet Archive's copy of 2026-02-01. `twitter:image` falls back to `og:image`.
Source: Apple, [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages), read 2026-12-14. "Images should be at least 900 pixels in width." "Images less than 150 pixels in width may be ignored or presented as icons." "The main resource located at the previewed link is limited to 1 MB." "Link previews do not follow `<meta>` redirects, nor run JavaScript."
Take: the picture the home page names with `twitter:image`, or else `og:image`, is on the site's own origin, answers 200, carries an image type X reads in `Content-Type`, holds bytes of that same type that decode whole, not only a header that states a size, is exactly twice as wide as it is tall, is between 900 and 4,096 pixels wide, and is under 5 MiB. These are the same limits `make publish-check` holds for a picture before the build. A picture at another origin is not fetched, and the rule says so.

### `robots` and `sitemap` and `sitemap-urls`

Source: [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.txt), section 2.3, read 2026-12-14. The rules "MUST be accessible in a file named "/robots.txt" (all lowercase) in the top-level path of the service. The file MUST be UTF-8 encoded ... and Internet Media Type "text/plain"."
Source: [sitemaps.org protocol](https://www.sitemaps.org/protocol.html), read 2026-12-14. A sitemap's location "determines the set of URLs that can be included in that Sitemap". Each `<loc>` is an address under 2,048 characters. A file holds at most 50,000 addresses and 50 MB. A robots.txt may carry a `Sitemap:` line.
Take: `robots.txt` answers 200 as `text/plain`. A site under a base path has none, because it is read at the top of the host, so the rule does not apply there and says so. The sitemap named by robots.txt, or else `sitemap.xml` beside the home page, answers 200 and holds at least one `<loc>`. Each address in it, up to the limit the command states, answers 200 with no redirect. An address on another origin is reported and never fetched. The posted address is read once, by `address-answers`, so one fault is one red line.

### `not-found`

Take: a path no site has answers 404. A 200 or a redirect to the home page is a soft 404, which tells a search engine that any address is a page. Source: inferred from the status code's meaning. No page was read for it.

## Safety rules

### `hsts`, `nosniff`, `frame-ancestors`

Source: MDN, [Strict-Transport-Security](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security), read 2026-12-14. The header tells the browser the host "should only be accessed using HTTPS", `max-age` is the time the browser remembers, and "To disable HSTS, set max-age=0." Browsers ignore it over plain HTTP.
Source: MDN, [X-Content-Type-Options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Content-Type-Options), read 2026-12-14. `nosniff` makes the browser use the declared `Content-Type`, and blocks a script or style whose type does not match.
Source: MDN, [CSP frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), read 2026-12-14. The directive "specifies valid parents that may embed a page". It "is not supported in the `<meta>` element". `'none'` "is similar to X-Frame-Options: deny".
Take: `Strict-Transport-Security` with a `max-age` above 0, `X-Content-Type-Options: nosniff`, and a `Content-Security-Policy` header whose `frame-ancestors` names only `'none'`, `'self'`, or the site's own origin (written with or without `https://`), or else `X-Frame-Options: DENY` or `SAMEORIGIN`. Any other source fails the line, and the line names it: another host, a wildcard host, `*`, or a scheme alone such as `https:`. A site that lists its own origin and another one has let the other one frame it, so it fails. When a response carries more than one policy, the page is framed only where every policy allows it, so one policy that shuts other sites out is enough. All three are read from the response header on every page the command reads. The meta tag does not count for `frame-ancestors`. Source for how sources combine, for `'self'`, and for `SAMEORIGIN` being `'self'` in the older header: inferred from what the directive and the header mean. No page was read for it in this change; only the MDN page above was read, on 2026-12-14.
How the command tells a form from nothing to click: it reads the HTML of every page it fetched and looks for a `form`, `input`, `select`, or `textarea` element, outside comments, scripts, and styles. One of them makes each missing header a failure, because the workshop's hazard "Security policy is a meta tag" asks for the header before a site adds a form. With none, a missing header is a warning. The command runs no script, so a form that a script adds is not seen, and the output says so.

### `public-hops`

Match: a site whose host, or whoever controls a redirect on it, sends the command somewhere only its own network can reach.
Source: this repository's choice. No page was read for the ranges, and the reason is the command's own: it follows a redirect and fetches the files a page names, so a posted address could point it at the machine it runs on or at a router, a printer, or a cloud metadata address on the builder's network.
Take: when the posted address resolves to a public address, the command connects only to public addresses. It checks the address the connection uses, in the name lookup of each request, and checks an address written in a URL before connecting, so a name that answers differently the second time is refused the second time. It refuses these ranges, in IPv4, in IPv6, and in IPv4 written inside IPv6 (`::ffff:127.0.0.1` and `::ffff:7f00:1`): unspecified (`0.0.0.0/8`, `::`), loopback (`127.0.0.0/8`, `::1`), private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, and the deprecated site-local `fec0::/10`), link-local (`169.254.0.0/16`, `fe80::/10`), unique-local (`fc00::/7`), and the shared address space of carrier-grade NAT (`100.64.0.0/10`), where a VPN's own network often sits. The last and the site-local range are beyond the five the packet named, and are this repository's addition. The refused address is a finding, `public-hops`, that names it and the reason. Every fetch passes the same check: the redirects, the plain-HTTP redirects, `robots.txt`, the sitemap, the pages in it, the files under `_astro/`, the share picture, and the probe for a missing page.
Take: when the posted address is itself on this machine or its network, which is how the command is tried, it reads only that host and port and the plain-HTTP address given with `HTTP=`, or the plain address on the same host when none is given. Another host or port is refused and named.
Checked on 2026-12-15: the ranges against Python 3.15.2's `ipaddress` module (`is_private`, `is_loopback`, `is_link_local`, `is_unspecified`) on 44 addresses, the first and last of each range and the address just outside it, and IPv4 inside IPv6. The two lists agree on every address except `2001:db8::1`, which Python calls private because the prefix is for documentation. The command does not refuse it, because nothing answers there.
Leave: other special-purpose ranges (documentation, benchmarking, multicast, reserved), and an address that a router maps to a private one without the name showing it.

## What a host allows

Match: GitHub Pages, the host the example site is built for.
Source: GitHub Docs, [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), and [Securing your GitHub Pages site with HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https), all read 2026-12-14. They describe a static host, list its limits, and describe turning on "Enforce HTTPS". None describes a setting for response headers or for TLS records. That is an absence in three pages, and not a statement that none exists.
Source: GitHub Community, [discussion 54257](https://github.com/orgs/community/discussions/54257), read 2026-12-14. The account `yoannchaudet` answered "We don't support this feature today so a meta tag unfortunately is the only way" on 2023-05-02, and on 2024-07-10 "This is not an area that is being prioritized at the moment unfortunately." The page does not mark that account as GitHub staff in the text read, so this is the strongest evidence found and is not GitHub's documentation.
Take: with `HOST=github-pages` the command prints `cache-assets`, `cache-pages`, `tls-records`, `hsts`, `nosniff`, and `frame-ancestors` as advice when they fail, with this reason, and never as FAIL, except that the three safety rules stay FAIL on a site with a form, because the builder can move the site. It does not detect the host, because no response from a real GitHub Pages site was read, so the builder names it. Compression, HTTP/2, the posted address, and `http://` are not in the list, because no page read says GitHub Pages cannot meet them.
Not read: any response from a real GitHub Pages site. The repository's rule is to fetch no site that belongs to somebody, and no host is ours yet.

## What it leaves out

- Early hints. The site's `AGENTS.md` said "Early hints have nothing to preload here, because the home page waits for no file", and the command has no rule for it, so the line left with the prose it was part of. The budget `paintBlockingFiles: 0` in `scripts/budgets.mjs` is what holds the fact.
- HTTP/3, a form a script adds, a host's behavior in another region, and a certificate chain's size. The command's footer and the failures list say so.

