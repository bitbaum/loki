import { z } from "zod";
import { MACHINE_NAME_MAX, MACHINE_NOTE_MAX } from "./names";

const text = z.string().max(120);

/** The form of a server at another company; readServerForm says what is wrong with it. */
export const OwnServerBody = z.object({
  name: text,
  note: z.string().max(MACHINE_NOTE_MAX),
  company: text,
  place: text,
  cores: text,
  memoryGb: text,
  diskGb: text,
  graphics: text,
  price: text,
  currency: text,
});

/** A name and note for a server Loki reads. Null or empty: its own name again. */
export const DescribeServerBody = z.object({
  name: z.string().max(MACHINE_NAME_MAX).nullable(),
  note: z.string().max(MACHINE_NOTE_MAX).nullable(),
});
