// Minimal JSON Schema validator covering exactly the keywords used by
// schema/project-card.schema.json. Dependency-free on purpose: the site has no
// build step and its checks must run with a bare Node install.
// An unsupported keyword is an error, so the schema cannot silently outgrow it.

const SUPPORTED = new Set([
  "$schema", "$id", "$defs", "$ref", "title", "description", "type", "const", "enum",
  "pattern", "minLength", "maxLength", "required", "properties", "additionalProperties",
  "items", "minItems", "maxItems", "uniqueItems", "anyOf", "allOf"
]);

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function resolve(root, ref) {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref: ${ref}`);
  return ref.slice(2).split("/").reduce((node, key) => {
    if (node == null || !(key in node)) throw new Error(`unresolvable $ref: ${ref}`);
    return node[key];
  }, root);
}

export function validate(schema, value, { root = schema, path = "$" } = {}) {
  const errors = [];
  const fail = message => errors.push(`${path} ${message}`);
  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED.has(keyword)) throw new Error(`unsupported schema keyword: ${keyword}`);
  }

  if (schema.$ref) errors.push(...validate(resolve(root, schema.$ref), value, { root, path }));

  const type = typeOf(value);
  if (schema.type) {
    const ok = schema.type === type || (schema.type === "number" && type === "integer");
    if (!ok) { fail(`must be ${schema.type}, got ${type}`); return errors; }
  }
  if ("const" in schema && value !== schema.const) fail(`must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) fail(`must be one of ${schema.enum.join(", ")}`);

  if (type === "string") {
    const length = [...value].length;
    if (schema.minLength != null && length < schema.minLength) fail(`must have at least ${schema.minLength} characters`);
    if (schema.maxLength != null && length > schema.maxLength) fail(`must have at most ${schema.maxLength} characters (has ${length})`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) fail(`must match ${schema.pattern}`);
  }

  if (type === "array") {
    if (schema.minItems != null && value.length < schema.minItems) fail(`must have at least ${schema.minItems} items`);
    if (schema.maxItems != null && value.length > schema.maxItems) fail(`must have at most ${schema.maxItems} items`);
    if (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length) fail("must not contain duplicates");
    if (schema.items) {
      value.forEach((item, index) => errors.push(...validate(schema.items, item, { root, path: `${path}[${index}]` })));
    }
  }

  if (type === "object") {
    for (const key of schema.required || []) {
      if (!(key in value)) fail(`is missing required property "${key}"`);
    }
    const properties = schema.properties || {};
    for (const [key, item] of Object.entries(value)) {
      if (key in properties) {
        errors.push(...validate(properties[key], item, { root, path: `${path}.${key}` }));
      } else if (schema.additionalProperties === false) {
        fail(`has unknown property "${key}"`);
      }
    }
  }

  if (schema.allOf) {
    for (const sub of schema.allOf) errors.push(...validate(sub, value, { root, path }));
  }
  if (schema.anyOf) {
    const matches = schema.anyOf.some(sub => validate(sub, value, { root, path }).length === 0);
    if (!matches) {
      const needs = schema.anyOf.map(sub => (sub.required || []).join("+")).filter(Boolean);
      fail(needs.length ? `needs one of: ${needs.join(", ")}` : "matches none of the allowed alternatives");
    }
  }
  return errors;
}
