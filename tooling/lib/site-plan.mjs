// The fields of a plan that a site reads. tooling/tests/site-only.test.mjs holds the list to the code
// that reads them, so a new read fails there until it is listed.

/** Every field of a plan the site reads. A path ending at an object takes the whole object. */
export const SITE_FIELDS = [
  "template_version",
  "product_digest",
  "product.name",
  "product.slug",
  "product.one_line",
  "product.status",
  "product.publisher",
  "links",
  "contact",
  "platforms[].id",
  "platforms[].name",
  "sensors[].id",
  "sensors[].name",
  "sensors[].purpose",
  "tokens",
  "site.world",
  "site.home",
  "privacy.collected[].type",
  "privacy.collected[].label",
  "privacy.collected[].purposes[].label",
  "privacy.collected[].linked",
  "privacy.collected[].tracking",
  "privacy.third_parties[].name",
  "privacy.third_parties[].url",
  "privacy.tracking",
  "legal_pages[].page",
];
