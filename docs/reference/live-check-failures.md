# Live check failures

Who it serves: a builder who has put the site on a host and wants to know, with one command, whether a visitor from a post on X gets a fast, findable, safe site. The visitor opens the address on a phone, and the first paint is what they judge.

Written 2026-12-14, before the code. Each gate runs against servers started on this Mac. No real site is read. `reference` is [live-check-reference.md](live-check-reference.md). The rule ids below are the ids the command prints.

## Gates

1. The command is red for a host that is fine, so a builder learns to ignore it. Gate: a local HTTPS server that does every one of the 17 things right gives 17 passing lines, no FAIL line, and exit 0, run through `make live-check`. Kind: offline (`tests/live-check.test.mjs`).
2. A broken host passes. Gate: for each of these faults, the command prints one FAIL line with the rule's id and no other FAIL line, and exits 1. The faults are no trusted certificate (`https`), HTTP/1.1 only (`http2`), uncompressed text (`compression`), a redirect on the posted address and a 404 on it (`address-answers`), `http://` going through two redirects, serving the page itself, and refusing the connection (`http-one-hop`), a short cache on `_astro/` files (`cache-assets`), a long cache on pages (`cache-pages`), 16 KB TLS records on a page larger than the first window (`tls-records`), a canonical link that names another address and one that is missing (`canonical`), a share picture that is missing, is an SVG sent as a PNG, is 1200 by 630, or is over 5 MB (`share-picture`), `robots.txt` that is missing or is HTML (`robots`), a missing sitemap (`sitemap`), a sitemap address that answers 404 (`sitemap-urls`), a 200 for an address that does not exist and a redirect home (`not-found`), and each missing safety header on a site with a form (`hsts`, `nosniff`, `frame-ancestors`). Kind: offline.
3. A check does nothing and no test notices. Gate: with each rule's judging removed in a scratch copy, the fault test for that rule fails. The run is saved. Kind: offline.
4. A site on a host that cannot send headers is told it failed. Gate: with `HOST=github-pages`, the speed rules and safety rules that need a response header or a TLS setting print as advice with the reason and the page that supports it, exit 0, and print no FAIL line, on a site with no form. On a site with a form, the three safety rules still print FAIL, because the builder can move the site. Kind: offline.
5. Something the command could not read passes. Gate: a refused HTTPS connection, a server that never answers, a sitemap that lists more addresses than the limit, and a missing sitemap each print "could not read" for the rules that needed it, and the command exits 1. Kind: offline.
6. The command is rude to the site, or leaks the builder. Gate: the server sees only GET requests, a user agent that is the same on every run and holds no user name, host name, or path, at most the stated number of requests, and no request to an address outside the site. A server that never answers is given up on within the time limit plus one second. Kind: offline.
7. A safety header is called a failure on a site with nothing to attack, or a warning on a site with a form. Gate: the same missing header prints a warning on a site with no form, input, select, or textarea in any page read, and FAIL on a site with one. The output says how it told. Kind: offline.
8. The prose in `templates/site/AGENTS.md` goes stale beside the command. Gate: the "What a host must do" hazard and the "Security policy is a meta tag" hazard each name `make live-check`, and no rule the command checks is still stated as a bullet in the first. Kind: offline (`tooling/tests/live-check-docs.test.mjs`).
9. The command exits 0 without running. Gate: `make live-check` with no `SITE` exits 2 and names the fix. Kind: offline.
10. The record-size rule reads a guess. Gate: the record sizes come from the 5-byte headers of the bytes the server sent, and a test sends records of 4,096 bytes and of 16,384 bytes and gets the measured sizes back. Kind: offline.
11. The command costs the home page weight, or breaks verify. Gate: `make verify` is green, and the home page's gzipped size printed by `make budgets` is the same before and after. Kind: offline.
12. A new site cannot run it. Gate: a `git clone --no-hardlinks` of the branch, `npm ci`, and `make live-check` against a local server run on a clean folder. Kind: offline.
13. Copy and docs read as machine text, or promise what the code does not do. Gate: no rule sentence, seen text, or change text has an em dash, and each rule that names an outside page names the day it was read. A test reads the rule data. Kind: offline.
14. A secret lands in a file. Gate: the test server's key is made at run time and written to a temporary folder, and no `.pem` or key text is tracked. Kind: offline.

## Quiet faults checked

- A check that exits 0 without running: gates 5 and 9.
- Two parts that contradict each other: the rule sentence says what the rule asks, and the seen text must say the number the rule's threshold uses.
- A fix that removes the symptom and leaves the state that caused it: a redirect on the posted address is one finding, and the sitemap check does not read the posted address a second time, so one cause is one red line.

Evidence: the test output and the saved runs go in the report that ends this packet. Not covered: HTTP/3, because Node 22.23 has no QUIC client, so the command reads what the TLS connection agreed to and says when it is not `h2`. A real host's behavior, because no real host is ours yet, so the GitHub Pages classification rests on GitHub's own pages and not on a run. A form or a button that a script adds after the page loads, because the command reads the HTML the host sends and runs no script. The network between the visitor and the host, which `make first-paint` models.
