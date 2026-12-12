import type { Model } from "@earendil-works/pi-ai";

import { relaysByProvider } from "./types.ts";
import { asRecord } from "./util.ts";

// Keywords whose value is a map of schemas: its keys are names, never keywords.
const SCHEMA_MAP_KEYWORDS = [
  "properties",
  "patternProperties",
  "dependentSchemas",
  "$defs",
  "definitions",
] as const;
// Keywords whose value is a schema or a list of schemas.
const SCHEMA_KEYWORDS = [
  "items",
  "prefixItems",
  "additionalItems",
  "contains",
  "additionalProperties",
  "unevaluatedItems",
  "unevaluatedProperties",
  "propertyNames",
  "anyOf",
  "oneOf",
  "allOf",
  "not",
  "if",
  "then",
  "else",
] as const;

function mapPreservingIdentity(
  list: readonly unknown[],
  transform: (item: unknown) => unknown,
): readonly unknown[] {
  let result: unknown[] | undefined;
  for (let i = 0; i < list.length; i += 1) {
    const next = transform(list[i]);
    if (next !== list[i]) {
      result ??= list.slice();
      result[i] = next;
    }
  }
  return result ?? list;
}

function mapSchemaMap(value: unknown): unknown {
  const map = asRecord(value);
  if (!map) return value;
  let result: Record<string, unknown> | undefined;
  for (const key in map) {
    if (!Object.hasOwn(map, key)) continue;
    const next = withStringEnumTypes(map[key]);
    if (next !== map[key]) {
      result ??= { ...map };
      result[key] = next;
    }
  }
  return result ?? map;
}

/**
 * Add `type: "string"` to every enum of only strings that has no type.
 *
 * Kimi's validator rejects a request over one such enum. The enum already limits the values, so
 * the type accepts exactly what it did before, which is why every relay model can receive it.
 * Other enums stay as they are: not every provider accepts a typed enum of numbers or a list of
 * types. Unchanged schemas keep their identity, so a caller can tell whether anything changed.
 */
export function withStringEnumTypes(schema: unknown): unknown {
  if (Array.isArray(schema)) return mapPreservingIdentity(schema, withStringEnumTypes);
  const node = asRecord(schema);
  if (!node) return schema;

  const isUntypedStringEnum =
    node.type === undefined &&
    Array.isArray(node.enum) &&
    node.enum.length > 0 &&
    node.enum.every((value) => typeof value === "string");
  let result = isUntypedStringEnum ? { type: "string", ...node } : node;

  const apply = (keywords: readonly string[], transform: (value: unknown) => unknown) => {
    for (const keyword of keywords) {
      const raw = node[keyword];
      if (raw === undefined) continue;
      const next = transform(raw);
      if (next !== raw) {
        if (result === node) result = { ...node };
        result[keyword] = next;
      }
    }
  };
  apply(SCHEMA_MAP_KEYWORDS, mapSchemaMap);
  apply(SCHEMA_KEYWORDS, withStringEnumTypes);
  return result;
}

function toolWithStringEnumTypes(tool: unknown): unknown {
  const record = asRecord(tool);
  if (!record) return tool;
  // Chat Completions wraps the tool in `function`; Anthropic calls the schema `input_schema`.
  const wrapped = asRecord(record.function);
  if (wrapped) {
    const parameters = withStringEnumTypes(wrapped.parameters);
    return parameters === wrapped.parameters
      ? tool
      : { ...record, function: { ...wrapped, parameters } };
  }
  const keyword = record.input_schema === undefined ? "parameters" : "input_schema";
  const schema = withStringEnumTypes(record[keyword]);
  return schema === record[keyword] ? tool : { ...record, [keyword]: schema };
}

export function addStringEnumTypes(payload: unknown, model: Model<any> | undefined) {
  if (!model || !relaysByProvider.has(model.provider)) return undefined;
  const request = asRecord(payload);
  if (!request || request.model !== model.id || !Array.isArray(request.tools)) return undefined;
  const typed = mapPreservingIdentity(request.tools, toolWithStringEnumTypes);
  return typed === request.tools ? undefined : { ...request, tools: typed };
}
