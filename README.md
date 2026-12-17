# web-workshop

**Write one small file about your product and get its website back.** It is fast on a phone, it works without
JavaScript, and it checks itself before you publish. Then you make it yours.

![The example site: an iPhone runs a small demo, and Dew the droplet gets booped, picked up, thrown across the page, and gathers itself again](docs/example-site.gif)

That is the page every site starts from. Dew, the droplet, is optional. Boop it, throw it, or leave it out.

- **One set of facts.** The name, the status, the links, and what your app collects come from `product.json`.
  `make verify` fails when the site says something else.
- **Fast.** The home page arrives as one document, and the pages it links to load ahead. On a modelled slow
  phone network, a tap on Support showed the page in 14 ms.
- **Your world.** `world.md` holds your colors, type, motion, and words, and the checks hold every page to it.
- **The legal pages, drafted.** The privacy policy, the support page, and the terms when you need them, filled
  in from what your app collects.
- **Updates keep your work.** `make update` brings later fixes and leaves every file you edited alone.

It isn't 1.0 yet. [RELEASE.md](RELEASE.md) lists what is missing.

This repository has no license yet, so nobody else may reuse its code until the owner chooses one. The owner has not decided which license that will be.

## What you need

- **Node**, in the version [.nvmrc](.nvmrc) names.
- **Chrome**, for the checks that open your pages in a browser.

## Quick start

Get the workshop:

```sh
git clone https://github.com/benpham3206/web-workshop.git && cd web-workshop && npm ci
```

Save this as `product.json` and put your own product in it:

```json
{
  "schema_version": 2,
  "product": {
    "name": "My Product",
    "slug": "my-product",
    "one_line": "What it does, in one sentence.",
    "status": "in-development"
  },
  "identity": "calm-precise",
  "platforms": ["ios"],
  "modules": ["mascot"],
  "sensors": {},
  "data": []
}
```

Make the site and open it at `http://localhost:4321`. The first command runs the quick checks.

```sh
make site PRODUCT=product.json OUTPUT=../my-site
cd ../my-site
npm run dev
```

`"mascot"` is Dew. `"data": []` says your app collects nothing, and `"sensors": {}` says it reads no sensor, because
the site tells its visitors both.

## Make it yours with Claude Code or Codex

Open `my-site` in **Claude Code** or **Codex** and ask for what you want in plain words:

- *"My app is for night swimmers. Rewrite world.md for it: dark water, one warm color, short sentences."*
- *"Write the home page from world.md, and show me three openings."*
- *"Draw my app's real first screen in the phone."*
- *"Send Dew home. I want a quiet page."*
- *"Get it ready to publish, and tell me what is missing."*

The folder has its own instructions for agents, so they know the rules and how to check their work. The same
commands work by hand:

```sh
npm run dev                                # see it while you change it
make verify                                # run the quick checks
make publish-check                         # list what to change before it goes live
make live-check SITE=https://example.org   # check the live site and its host
```

## Something wrong?

| Problem | Try this |
|---|---|
| `npm ci` prints `EBADENGINE` | Nothing to do. The site builds and passes its checks. |
| A check says a fact was edited by hand | Change the site's `product.json`, then run `make update PROJECT=../my-site APPLY=1` in the workshop. |
| `make publish-check` names the example's mark or demo | Those are placeholders. Put your own in their place. |
| You have an app from app-workshop | Use its `product.json`. [The site then takes its privacy facts from the app](docs/GUIDE.md#with-an-app-from-app-workshop). |

## More

- [The guide](docs/GUIDE.md) has the rest: every command, who owns which file, and how updates work.
- [app-workshop](https://github.com/benpham3206/app-workshop) makes the app from the same small file.
- [AGENTS.md](AGENTS.md) is for agents that work on the workshop itself.
- [SECURITY.md](SECURITY.md) says where to report a security hole.

[Website coverage](docs/workshop-coverage.md) lists the kinds, example specs, and missing capabilities checked by `make check`.
