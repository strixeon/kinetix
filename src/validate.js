// Checks a value against the JSON Schema subset we use. Returns null when valid,
// otherwise a message. Ollama constrains shape while decoding, but not ranges or
// lengths, and output cut off by the token limit can still be malformed.

export function validate(schema, value, path = "$") {
  if (schema.enum && !schema.enum.includes(value)) return `${path}: not an allowed value`;

  if (Array.isArray(schema.type)) {
    const errors = schema.type.map((type) => validate({ ...schema, type }, value, path));
    return errors.includes(null) ? null : errors[0];
  }

  switch (schema.type) {
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return `${path}: expected object`;
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key)) return `${path}.${key}: missing`;
      }
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (!Object.hasOwn(value, key)) continue;
        const error = validate(child, value[key], `${path}.${key}`);
        if (error) return error;
      }
      return null;
    }
    case "array": {
      if (!Array.isArray(value)) return `${path}: expected array`;
      if (value.length < (schema.minItems ?? 0)) return `${path}: too few items`;
      if (value.length > (schema.maxItems ?? Infinity)) return `${path}: too many items`;
      for (const [i, item] of value.entries()) {
        const error = schema.items && validate(schema.items, item, `${path}[${i}]`);
        if (error) return error;
      }
      return null;
    }
    case "string":
      if (typeof value !== "string") return `${path}: expected string`;
      if (value.trim().length < (schema.minLength ?? 0)) return `${path}: too short`;
      if (value.length > (schema.maxLength ?? Infinity)) return `${path}: too long`;
      return null;
    case "integer":
    case "number":
      if (!Number.isFinite(value)) return `${path}: expected number`;
      if (schema.type === "integer" && !Number.isInteger(value)) return `${path}: expected integer`;
      if (value < (schema.minimum ?? -Infinity)) return `${path}: below minimum`;
      if (value > (schema.maximum ?? Infinity)) return `${path}: above maximum`;
      return null;
    case "null":
      return value === null ? null : `${path}: expected null`;
    case "boolean":
      return typeof value === "boolean" ? null : `${path}: expected boolean`;
    default:
      return `${path}: unsupported schema type ${schema.type}`;
  }
}
