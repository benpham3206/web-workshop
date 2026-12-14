# Security policy

This file says where to report a security hole in web-workshop, what the workshop answers for, and what the owner of a generated site answers for.

## Report a hole

Report it privately through GitHub, never in a public issue. On the repository's page, open the "Security and quality" tab and press "Report a vulnerability". GitHub's guide to the form is [Privately reporting a security vulnerability](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability), read on 2026-12-14.

If the button is missing, private reporting is off. Open an issue that asks for a private way to reach the owner, and put no detail of the hole in it. The same guide gives this route.

## What the workshop answers for

- The factory: `tooling/`, `templates/`, and the copies in `vendor/app-workshop/`. Inputs are read as data and checked against the schemas, and never executed.
- The files every generated site gets from the workshop. `tooling/site-files.json` lists them under `workshop`, `facts`, and `rendered`. They include `scripts/`, `tests/`, `Makefile`, `package.json`, `package-lock.json`, `.github/workflows/verify.yml`, `src/layouts/`, and `vendor/stageshow/`. A fix to one of them reaches a site when the site runs `make update`. The exception is a file that list marks `once`, such as `README.md` and `world.md`: it is the site's after generation, so its owner carries a fix over by hand.
- The example site at the repository root.
- The versions this repository pins. A hole in a dependency itself goes to that project. `RELEASE.md` records the advisories `npm audit` reports and what each fix waits on.

## What a generated site's owner answers for

- The files the site owns from the start, listed under `site` in `tooling/site-files.json`: its pages, notes, components, and `public/`. A workshop file the site edits keeps the site's version, and every later `make update` reports it.
- Taking the workshop's fixes. `make update` reports each one, and replaces a workshop file only while the site has not edited it.
- Hosting: the server, its headers, its certificates, and who can deploy.
- The site's own repository: its secrets, its access, and a way for others to report a hole in it. A generated site gets no copy of this file.
- The legal drafts in `legal/`. They are drafts until the owner has them reviewed.
