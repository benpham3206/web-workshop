# Goal

## Objective

Let a builder publish a site that is complete, current, and their own, generated from the same `product.json` as the product's app. `docs/GUIDE.md` states the purpose in full, and `RELEASE.md` names what each release must prove.

## Purpose

This section says why the workshop exists, in the owner's words of 2026-12-14, so no one has to ask again.

- The two workshops port Apple's design guidance and Apple's documentation into boilerplate and into checks a machine runs. A builder then sees whether a product holds up before review and before release.
- For now the example site should feel like one of Apple's own pages. That is the default a builder starts from.
- Expression and function are the end goal. The checks are floors. A builder's own idea, world, and experience replace the default, and no check may close that off.

## Non-goals

Draft. The owner decides.

This list tells a builder what the workshop may never do, once the owner accepts an item. Until then each item is a proposal.

- Holding a product. The workshop is boilerplate, and its example site describes web-workshop itself. `AGENTS.md` makes this factory rule 1.
- A server that the workshop itself runs. A generated site is static pages that any host can serve. The workshop runs on the builder's machine and in the builder's CI.
- Remote feature flags. `product.json` decides what a site contains when it is generated, such as `site.world` for the 3D world and the `mascot` module for Dew.
- Android. A site has no platform target, and app-workshop's `GOAL.md` carries this item for apps.

These are undecided, so they are not non-goals:

- A hosted AI service. The owner said on 2026-12-14 that it will probably be part of the boilerplate, so it is not a non-goal.
- Where synced data lives.

Accounts, sync, payments, and other stacks for a site are not on this list. They are on the road to 1.0.
