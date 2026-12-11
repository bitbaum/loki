/**
 * Where Loki's money model gets its inputs (redesign PRD 9.2 point 4, R16).
 *
 * The PRD puts Finance's inputs in this file. They are the company's costs
 * and its fees, and this repository can be read by people outside the
 * company, so they are NOT here (provisional, owner to confirm: decision 7
 * in docs/walks/2026-12-redesign/README.md). Here is only how to find them:
 * Finance's own inputs file, as JSON, on the server, at the path the
 * operator sets in LOKI_BUSINESS_INPUTS_FILE. Business reads it and shows the model; without it Business
 * says the inputs are not on this server and shows no figure.
 *
 * To make the file from Finance's `inputs.yaml`:
 *   python3 -c "import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1])), default=str))" inputs.yaml > inputs.json
 */
export const BUSINESS_MODEL = {
  /**
   * What the AI a pass includes costs beyond its list price: the fee
   * OpenRouter takes on credits (lib/plan.ts states it; read 7 Dec 2026).
   * A vendor's public fee, not a figure of the company's.
   */
  aiCreditFeePct: 0.055,
  /** The cost line that is the server's bill, spread over the paying accounts. */
  hostingCostId: "hetzner_bitbaum",
} as const;
