import { execFile } from "child_process";
import os from "os";
import path from "path";

export type ToolModelCatalog = {
  models: string[];
  defaultModel: string | null;
};

export function isModelId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9._:/@+-]{0,119}$/i.test(value);
}

/** Cursor has printed both bullet rows and "id - Label" rows. Grok uses
 * bullets and prints its default above the list. Neither prints JSON. */
export function parseCliModelList(output: string): ToolModelCatalog | null {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, "");
  if (/not (?:logged in|authenticated)|authentication required|sign in to/i.test(clean)) {
    return null;
  }
  const lines = clean.split(/\r?\n/);
  const heading = lines.findIndex((line) => /^\s*Available models\s*:\s*$/i.test(line));
  if (heading < 0) return null;
  const models = new Set<string>();
  let markedDefault: string | null = null;
  for (const line of lines.slice(heading + 1)) {
    if (!line.trim()) {
      if (models.size) break;
      continue;
    }
    const row = line.match(/^\s*([-*])\s+(\S+)(?:\s|$)/) ?? line.match(/^\s*()(\S+)\s+-\s+/);
    const id = row?.[2];
    if (!isModelId(id)) break;
    models.add(id);
    if (/\([^)]*\bdefault\b[^)]*\)\s*$/i.test(line)) markedDefault = id;
  }
  if (!models.size) return null;
  const namedDefault = clean.match(/^\s*Default model:\s*(\S+)\s*$/im)?.[1];
  return {
    models: [...models],
    defaultModel: namedDefault && models.has(namedDefault) ? namedDefault : markedDefault,
  };
}

export function readModelCommand(bin: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = execFile(
      bin,
      args,
      {
        cwd: os.tmpdir(),
        env: { ...process.env, PATH: `${path.dirname(bin)}:${process.env.PATH ?? ""}` },
        timeout: 5000,
        maxBuffer: 1 << 20,
      },
      (error, stdout) => resolve(error ? null : stdout),
    );
    child.stdin?.end();
  });
}

const cliCatalogs = new Map<
  string,
  { expiresAt: number; read: Promise<ToolModelCatalog | null> }
>();

/** The last list each CLI answered, for a launch, which cannot wait for one. */
const lastCatalogs = new Map<string, ToolModelCatalog>();

export function lastCliModelCatalog(bin: string | null | undefined): ToolModelCatalog | null {
  return bin ? (lastCatalogs.get(bin) ?? null) : null;
}

/**
 * The model to hand this AI tool, or undefined for its own default (R34). A
 * project keeps one stored model, so another tool's name can arrive here and
 * the tool then fails at launch. The tool's own list decides; without one,
 * the names its family uses.
 */
export function modelForTool(
  model: string | null | undefined,
  catalog: ToolModelCatalog | null,
  family?: RegExp,
): string | undefined {
  const m = model?.trim();
  if (!m || !isModelId(m)) return undefined;
  if (catalog) return catalog.models.includes(m) ? m : undefined;
  return !family || family.test(m) ? m : undefined;
}

/** Coalesce reads from heartbeats and pickers. A CLI outage returns no catalog. */
export function readCliModelCatalog(bin: string): Promise<ToolModelCatalog | null> {
  const now = Date.now();
  const cached = cliCatalogs.get(bin);
  if (cached && cached.expiresAt > now) return cached.read;
  const read = readModelCommand(bin, ["models"]).then((output) => {
    const catalog = output ? parseCliModelList(output) : null;
    if (catalog) lastCatalogs.set(bin, catalog);
    return catalog;
  });
  cliCatalogs.set(bin, { expiresAt: now + 60_000, read });
  return read;
}
