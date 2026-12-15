// Check a JSON value against a schema, using only the keywords app-workshop's schemas use.
// This is the same rule set as app-workshop's tooling/validate/schema.py. The schemas in
// vendor/app-workshop/ are copies; tooling/tests/factory.test.mjs fails if one uses a
// keyword outside KEYWORDS, so no rule is silently skipped.

/**
 * A schema, as far as `KEYWORDS` below reads it.
 * @typedef {object} Schema
 * @property {string | string[]} [type]
 * @property {unknown} [const]
 * @property {unknown[]} [enum]
 * @property {string[]} [required]
 * @property {Record<string, Schema>} [properties]
 * @property {boolean | Schema} [additionalProperties]
 * @property {Schema} [items]
 * @property {number} [minItems]
 * @property {boolean} [uniqueItems]
 * @property {number} [minLength]
 * @property {number} [maxLength]
 * @property {string} [pattern]
 */

export const KEYWORDS = new Set([
  "$schema", "title", "description",
  "type", "const", "enum",
  "required", "properties", "additionalProperties",
  "items", "minItems", "uniqueItems",
  "minLength", "maxLength", "pattern",
]);

const is = (/** @type {unknown} */ value, /** @type {string} */ name) => {
  if (name === "null") return value === null;
  if (name === "array") return Array.isArray(value);
  if (name === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (name === "integer") return Number.isInteger(value);
  return typeof value === name;
};

/**
 * Every way `value` breaks `schema`, as plain sentences that start with the path.
 * @param {unknown} value
 * @param {Schema} schema
 * @param {string} [path]
 * @returns {string[]}
 */
export function problems(value, schema, path = "") {
  const here = path || "the file";
  if ("const" in schema && value !== schema.const) return [`${here} must be ${JSON.stringify(schema.const)}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${here} must be one of: ${schema.enum.join(", ")}`];
  if ("type" in schema) {
    const names = Array.isArray(schema.type) ? schema.type : [schema.type ?? ""];
    if (!names.some((name) => is(value, name))) return [`${here} must be ${names.join(" or ")}`];
  }
  /** @type {string[]} */
  const found = [];
  if (typeof value === "string") {
    const length = [...value].length;
    if (length < (schema.minLength ?? 0)) found.push(`${here} is too short`);
    if (length > (schema.maxLength ?? length)) found.push(`${here} is longer than ${schema.maxLength} characters`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) found.push(`${here} does not match ${schema.pattern}`);
  } else if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0)) found.push(`${here} needs at least ${schema.minItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) found.push(`${here} repeats an item`);
    const items = schema.items;
    if (items) value.forEach((item, index) => found.push(...problems(item, items, `${path}[${index}]`)));
  } else if (value !== null && typeof value === "object") {
    const properties = schema.properties ?? {};
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) found.push(`${here} is missing ${key}`);
    const extra = schema.additionalProperties ?? true;
    for (const [key, item] of Object.entries(value)) {
      const child = path ? `${path}.${key}` : key;
      if (Object.hasOwn(properties, key)) found.push(...problems(item, properties[key], child));
      else if (extra === false) found.push(`${here} has an unknown key: ${key}`);
      else if (typeof extra === "object") found.push(...problems(item, extra, child));
    }
  }
  return found;
}

/**
 * Every keyword in a schema that `problems` would ignore.
 * @param {Schema | boolean | null} schema
 * @returns {Set<string>}
 */
export function unsupported(schema) {
  /** @type {Set<string>} */
  const found = new Set();
  if (schema === null || typeof schema !== "object") return found;
  for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) found.add(key);
  for (const child of [schema.items, schema.additionalProperties]) {
    if (child && typeof child === "object") for (const word of unsupported(child)) found.add(word);
  }
  for (const child of Object.values(schema.properties ?? {})) for (const word of unsupported(child)) found.add(word);
  return found;
}
