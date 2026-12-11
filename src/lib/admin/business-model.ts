/**
 * Loki's money model, loaded for Business (redesign PRD 9.2 point 4). Reads
 * Finance's inputs from the file the operator named (config/business/model)
 * and builds the model and its checks (lib/business). Server only: it reads
 * a file. It never throws: no file, an unreadable one and a wrong one are
 * each said in words, and no figure is shown for them.
 */
import fs from "node:fs";
import { BUSINESS_MODEL } from "@/config/business/model";
import { fromFinanceInputs } from "@/lib/business/finance-inputs";
import {
  buildModel,
  checkModel,
  type Check,
  type Model,
  type ModelInputs,
} from "@/lib/business/model";

export type LoadedBusinessModel =
  | { state: "ready"; inputs: ModelInputs; model: Model; checks: Check[] }
  /** No file is named on this server. */
  | { state: "not-set" }
  /** A file is named and could not be used. */
  | { state: "unusable"; why: string };

/** Never larger than this: the inputs are a page of numbers. */
const MAX_BYTES = 512 * 1024;

export function loadBusinessModel(
  env: Record<string, string | undefined> = process.env,
  read: (file: string) => string = (file) => {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error("too large");
    return fs.readFileSync(file, "utf8");
  },
): LoadedBusinessModel {
  const file = env.LOKI_BUSINESS_INPUTS_FILE?.trim();
  if (!file) return { state: "not-set" };
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch {
    // The path is the operator's; it is not shown on a page.
    return { state: "unusable", why: "The inputs file could not be read as JSON." };
  }
  const parsed = fromFinanceInputs(raw, {
    app: BUSINESS_MODEL.app,
    hostingCostId: BUSINESS_MODEL.hostingCostId,
  });
  if ("error" in parsed) return { state: "unusable", why: parsed.error };
  const model = buildModel(parsed.inputs);
  return { state: "ready", inputs: parsed.inputs, model, checks: checkModel(parsed.inputs, model) };
}
