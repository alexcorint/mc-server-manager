export type ConfigFieldType = "bool" | "number" | "string" | "raw";

export interface ConfigEntry {
  id: string;
  section: string;
  key: string;
  value: string;
  type: ConfigFieldType;
  comment: string;
  /** For line-based formats (toml, properties) */
  lineIndex?: number;
  /** Original quote style for TOML strings */
  quote?: '"' | "'" | null;
  /** Inline trailing comment preserved on write */
  trailingComment?: string;
  /** Exact key path segments for nested JSON configs */
  path?: string[];
}

export function isInvalidNumberValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return !/^-?\d+(\.\d+)?$/.test(trimmed) || !Number.isFinite(Number(trimmed));
}

export function validateConfigEntries(entries: ConfigEntry[]): string | null {
  for (const e of entries) {
    if (e.type === "number" && isInvalidNumberValue(e.value)) {
      return `Valor numérico inválido en "${e.section} › ${e.key}": "${e.value}".`;
    }
  }
  return null;
}

export function canUseFormMode(format: string): boolean {
  return format === "toml" || format === "properties" || format === "json";
}

function stripInlineComment(rawVal: string): { value: string; comment: string } {
  let inSingle = false;
  let inDouble = false;
  let inBracket = 0;
  for (let i = 0; i < rawVal.length; i++) {
    const ch = rawVal[i];
    if (ch === "\\" && inDouble) {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "[") inBracket++;
      else if (ch === "]" && inBracket > 0) inBracket--;
      else if (ch === "#" && inBracket === 0) {
        return {
          value: rawVal.slice(0, i).trim(),
          comment: rawVal.slice(i).trimEnd(),
        };
      }
    }
  }
  return { value: rawVal.trim(), comment: "" };
}

function inferTomlType(val: string): {
  type: ConfigFieldType;
  display: string;
  quote: '"' | "'" | null;
} {
  if (val === "true" || val === "false") {
    return { type: "bool", display: val, quote: null };
  }
  if (/^-?\d+(\.\d+)?$/.test(val)) {
    return { type: "number", display: val, quote: null };
  }
  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    return { type: "string", display: val.slice(1, -1), quote: '"' };
  }
  if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
    return { type: "string", display: val.slice(1, -1), quote: "'" };
  }
  return { type: "raw", display: val, quote: null };
}

export function parseTomlEntries(raw: string): ConfigEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ConfigEntry[] = [];
  let section = "General";
  let pendingComments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      pendingComments = [];
      continue;
    }
    if (trimmed.startsWith("#")) {
      const c = trimmed.replace(/^#+\s?/, "").trim();
      if (c && !c.startsWith("Default:") && !c.startsWith("Range:")) {
        pendingComments.push(c);
      } else if (c) {
        pendingComments.push(c);
      }
      continue;
    }
    const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim();
      pendingComments = [];
      continue;
    }
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) {
      pendingComments = [];
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    if (!key || key.includes("[") || key.includes("{")) {
      pendingComments = [];
      continue;
    }
    const { value: cleaned, comment: trailingComment } = stripInlineComment(
      trimmed.slice(eqIdx + 1)
    );
    // Skip multi-line arrays/tables in Form view (still editable in Raw view)
    if (
      (cleaned.startsWith("[") && !cleaned.endsWith("]")) ||
      (cleaned.startsWith("{") && !cleaned.endsWith("}"))
    ) {
      pendingComments = [];
      continue;
    }
    const parsed = inferTomlType(cleaned);
    entries.push({
      id: `${section}::${key}::${i}`,
      section,
      key,
      value: parsed.display,
      type: parsed.type,
      comment: pendingComments.join(" "),
      lineIndex: i,
      quote: parsed.quote,
      trailingComment,
    });
    pendingComments = [];
  }
  return entries;
}

export function applyTomlEntries(raw: string, entries: ConfigEntry[]): string {
  const lineEnding = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);

  for (const e of entries) {
    if (e.lineIndex === undefined || e.lineIndex < 0 || e.lineIndex >= lines.length) {
      continue;
    }
    const origLine = lines[e.lineIndex];
    const eqIdx = origLine.indexOf("=");
    if (eqIdx === -1) continue;
    const prefix = origLine.slice(0, eqIdx + 1);
    const afterEq = origLine.slice(eqIdx + 1);
    const leadingWs = afterEq.match(/^\s*/)?.[0] ?? " ";

    let serialized: string;
    if (e.type === "string") {
      const q = e.quote ?? '"';
      const escaped =
        q === '"' ? e.value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') : e.value;
      serialized = `${q}${escaped}${q}`;
    } else {
      serialized = e.value;
    }

    const trail = e.trailingComment ? ` ${e.trailingComment}` : "";
    lines[e.lineIndex] = `${prefix}${leadingWs}${serialized}${trail}`;
  }

  return lines.join(lineEnding);
}

export function parsePropertiesEntries(raw: string): ConfigEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ConfigEntry[] = [];
  let pendingComments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      pendingComments = [];
      continue;
    }
    if (trimmed.startsWith("#") || trimmed.startsWith("!")) {
      const c = trimmed.replace(/^[#!]+\s?/, "").trim();
      if (c) pendingComments.push(c);
      continue;
    }
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) {
      pendingComments = [];
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    const type: ConfigFieldType =
      val === "true" || val === "false"
        ? "bool"
        : /^-?\d+(\.\d+)?$/.test(val)
          ? "number"
          : "string";
    entries.push({
      id: `General::${key}::${i}`,
      section: "General",
      key,
      value: val,
      type,
      comment: pendingComments.join(" "),
      lineIndex: i,
    });
    pendingComments = [];
  }
  return entries;
}

export function applyPropertiesEntries(
  raw: string,
  entries: ConfigEntry[]
): string {
  const lineEnding = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  for (const e of entries) {
    if (e.lineIndex === undefined || e.lineIndex < 0 || e.lineIndex >= lines.length) {
      continue;
    }
    const origLine = lines[e.lineIndex];
    const eqIdx = origLine.indexOf("=");
    if (eqIdx === -1) continue;
    lines[e.lineIndex] = `${origLine.slice(0, eqIdx + 1)}${e.value}`;
  }
  return lines.join(lineEnding);
}

export function parseJsonEntries(raw: string): {
  entries: ConfigEntry[];
  error: string | null;
} {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    return { entries: [], error: String(err) };
  }

  const entries: ConfigEntry[] = [];
  const walk = (node: unknown, pathParts: string[]) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const section = pathParts.join(".") || "General";
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const nextPath = [...pathParts, k];
      const id = JSON.stringify(nextPath);
      if (typeof v === "boolean") {
        entries.push({
          id,
          section,
          key: k,
          value: String(v),
          type: "bool",
          comment: "",
          path: nextPath,
        });
      } else if (typeof v === "number") {
        entries.push({
          id,
          section,
          key: k,
          value: String(v),
          type: "number",
          comment: "",
          path: nextPath,
        });
      } else if (typeof v === "string") {
        entries.push({
          id,
          section,
          key: k,
          value: v,
          type: "string",
          comment: "",
          path: nextPath,
        });
      } else if (Array.isArray(v)) {
        entries.push({
          id,
          section,
          key: k,
          value: JSON.stringify(v),
          type: "raw",
          comment: "",
          path: nextPath,
        });
      } else if (v && typeof v === "object") {
        walk(v, nextPath);
      }
    }
  };
  walk(obj, []);
  return { entries, error: null };
}

export function applyJsonEntries(
  raw: string,
  entries: ConfigEntry[]
): { raw: string; error: string | null } {
  let root: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { raw, error: "El JSON raíz no es un objeto." };
    }
    root = parsed as Record<string, unknown>;
  } catch (err) {
    return { raw, error: String(err) };
  }

  for (const e of entries) {
    const parts = e.path ?? e.id.split(".");
    if (parts.length === 0) {
      return { raw, error: `Ruta JSON vacía en "${e.key}".` };
    }
    let cur: Record<string, unknown> = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const next = cur[parts[i]];
      if (!next || typeof next !== "object" || Array.isArray(next)) {
        return {
          raw,
          error: `No se encontró el objeto padre para "${parts.join(".")}".`,
        };
      }
      cur = next as Record<string, unknown>;
    }
    const leaf = parts[parts.length - 1];
    if (e.type === "bool") {
      cur[leaf] = e.value === "true";
    } else if (e.type === "number") {
      if (isInvalidNumberValue(e.value)) {
        return {
          raw,
          error: `Valor numérico inválido en "${parts.join(".")}": "${e.value}".`,
        };
      }
      cur[leaf] = Number(e.value);
    } else if (e.type === "string") {
      cur[leaf] = e.value;
    } else {
      try {
        cur[leaf] = JSON.parse(e.value);
      } catch {
        return { raw, error: `Valor JSON inválido en "${parts.join(".")}".` };
      }
    }
  }

  return { raw: JSON.stringify(root, null, 2) + "\n", error: null };
}

export function parseConfigEntries(
  format: string,
  raw: string
): { entries: ConfigEntry[]; error: string | null } {
  if (format === "toml") {
    return { entries: parseTomlEntries(raw), error: null };
  }
  if (format === "properties") {
    return { entries: parsePropertiesEntries(raw), error: null };
  }
  if (format === "json") {
    return parseJsonEntries(raw);
  }
  return { entries: [], error: null };
}

export function applyConfigEntries(
  format: string,
  baseRaw: string,
  entries: ConfigEntry[]
): { raw: string; error: string | null } {
  if (format === "toml") {
    return { raw: applyTomlEntries(baseRaw, entries), error: null };
  }
  if (format === "properties") {
    return { raw: applyPropertiesEntries(baseRaw, entries), error: null };
  }
  if (format === "json") {
    return applyJsonEntries(baseRaw, entries);
  }
  return { raw: baseRaw, error: null };
}
