/** An approval that moves a held start to this computer (R76). Pure. */
export type MoveStartPayload = { kind: "move_start"; commandId: string };

export function parseMoveStartPayload(raw: unknown): MoveStartPayload | null {
  const p = (raw ?? {}) as Partial<MoveStartPayload>;
  return p.kind === "move_start" && typeof p.commandId === "string"
    ? { kind: "move_start", commandId: p.commandId }
    : null;
}
