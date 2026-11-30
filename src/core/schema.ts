/**
 * A dependency-free validator for the JSON Schema subset used in /schemas:
 * type, enum, const, required, properties, additionalProperties, items,
 * prefixItems, min/maxItems, minimum, maximum, exclusiveMinimum, min/maxLength,
 * pattern, allOf, anyOf, oneOf and $ref (local and cross-file `file.json#/ptr`).
 */

export type JsonSchema = { [key: string]: unknown };

export interface SchemaError {
  path: string;
  message: string;
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

function matchesType(v: unknown, t: string): boolean {
  const actual = typeOf(v);
  if (t === 'number') return actual === 'number' || actual === 'integer';
  return actual === t;
}

export class SchemaSet {
  private schemas = new Map<string, JsonSchema>();
  private regexCache = new Map<string, RegExp>();

  constructor(schemas: Record<string, JsonSchema> = {}) {
    for (const [id, s] of Object.entries(schemas)) this.add(id, s);
  }

  add(id: string, schema: JsonSchema): void {
    this.schemas.set(id, schema);
  }

  has(id: string): boolean {
    return this.schemas.has(id);
  }

  ids(): string[] {
    return [...this.schemas.keys()].sort();
  }

  validate(schemaId: string, value: unknown): SchemaError[] {
    const root = this.schemas.get(schemaId);
    if (!root) return [{ path: '', message: `unknown schema '${schemaId}'` }];
    const errors: SchemaError[] = [];
    this.check(root, root, value, '', errors);
    return errors;
  }

  private resolve(ref: string, currentRoot: JsonSchema): { schema: JsonSchema; root: JsonSchema } {
    const [file, pointer = ''] = ref.split('#');
    const root = file ? this.schemas.get(file) : currentRoot;
    if (!root) throw new Error(`Unresolvable $ref '${ref}'`);
    let node: unknown = root;
    for (const part of pointer.split('/').filter(Boolean)) {
      node = (node as Record<string, unknown>)[part.replace(/~1/g, '/').replace(/~0/g, '~')];
      if (node === undefined) throw new Error(`Unresolvable $ref '${ref}'`);
    }
    return { schema: node as JsonSchema, root };
  }

  private regex(p: string): RegExp {
    let r = this.regexCache.get(p);
    if (!r) { r = new RegExp(p, 'u'); this.regexCache.set(p, r); }
    return r;
  }

  private check(schema: JsonSchema, root: JsonSchema, v: unknown, path: string, errors: SchemaError[]): void {
    if (typeof schema.$ref === 'string') {
      const r = this.resolve(schema.$ref, root);
      this.check(r.schema, r.root, v, path, errors);
      return;
    }
    const at = path || '(root)';

    if (schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
      if (!types.some((t) => matchesType(v, t))) {
        errors.push({ path: at, message: `expected ${types.join('|')}, got ${typeOf(v)}` });
        return;
      }
    }
    if (schema.enum !== undefined && !(schema.enum as unknown[]).some((e) => e === v)) {
      errors.push({ path: at, message: `must be one of ${(schema.enum as unknown[]).map((e) => JSON.stringify(e)).join(', ')}; got ${JSON.stringify(v)}` });
    }
    if (schema.const !== undefined && schema.const !== v) {
      errors.push({ path: at, message: `must equal ${JSON.stringify(schema.const)}` });
    }

    if (typeof v === 'number') {
      if (typeof schema.minimum === 'number' && v < schema.minimum) errors.push({ path: at, message: `must be ≥ ${schema.minimum}` });
      if (typeof schema.maximum === 'number' && v > schema.maximum) errors.push({ path: at, message: `must be ≤ ${schema.maximum}` });
      if (typeof schema.exclusiveMinimum === 'number' && v <= schema.exclusiveMinimum) errors.push({ path: at, message: `must be > ${schema.exclusiveMinimum}` });
      if (!Number.isFinite(v)) errors.push({ path: at, message: 'must be finite' });
    }
    if (typeof v === 'string') {
      if (typeof schema.minLength === 'number' && [...v].length < schema.minLength) errors.push({ path: at, message: `length must be ≥ ${schema.minLength}` });
      if (typeof schema.maxLength === 'number' && [...v].length > schema.maxLength) errors.push({ path: at, message: `length must be ≤ ${schema.maxLength}` });
      if (typeof schema.pattern === 'string' && !this.regex(schema.pattern).test(v)) errors.push({ path: at, message: `must match /${schema.pattern}/` });
    }
    if (Array.isArray(v)) {
      if (typeof schema.minItems === 'number' && v.length < schema.minItems) errors.push({ path: at, message: `needs ≥ ${schema.minItems} items` });
      if (typeof schema.maxItems === 'number' && v.length > schema.maxItems) errors.push({ path: at, message: `allows ≤ ${schema.maxItems} items` });
      const prefix = schema.prefixItems as JsonSchema[] | undefined;
      v.forEach((item, i) => {
        if (prefix && i < prefix.length) this.check(prefix[i], root, item, `${path}[${i}]`, errors);
        else if (schema.items && typeof schema.items === 'object') this.check(schema.items as JsonSchema, root, item, `${path}[${i}]`, errors);
      });
    }
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      const props = (schema.properties ?? {}) as Record<string, JsonSchema>;
      for (const req of (schema.required ?? []) as string[]) {
        if (obj[req] === undefined) errors.push({ path: at, message: `missing required '${req}'` });
      }
      for (const [k, val] of Object.entries(obj)) {
        const sub = path ? `${path}.${k}` : k;
        if (props[k]) this.check(props[k], root, val, sub, errors);
        else if (schema.additionalProperties === false) errors.push({ path: sub, message: 'unknown property' });
        else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
          this.check(schema.additionalProperties as JsonSchema, root, val, sub, errors);
        }
      }
    }

    if (Array.isArray(schema.allOf)) for (const s of schema.allOf as JsonSchema[]) this.check(s, root, v, path, errors);
    if (Array.isArray(schema.anyOf)) {
      const ok = (schema.anyOf as JsonSchema[]).some((s) => { const e: SchemaError[] = []; this.check(s, root, v, path, e); return e.length === 0; });
      if (!ok) errors.push({ path: at, message: 'matches none of anyOf' });
    }
    if (Array.isArray(schema.oneOf)) {
      let matches = 0;
      let best: SchemaError[] | null = null;
      for (const s of schema.oneOf as JsonSchema[]) {
        const e: SchemaError[] = [];
        this.check(s, root, v, path, e);
        if (e.length === 0) matches++;
        else if (!best || e.length < best.length) best = e;
      }
      if (matches === 0) errors.push(...(best ?? [{ path: at, message: 'matches none of oneOf' }]));
      else if (matches > 1) errors.push({ path: at, message: 'matches more than one of oneOf' });
    }
  }
}
