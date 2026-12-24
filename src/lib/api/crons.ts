import { postJson } from "./fetch";
import type { CreateCronJobBody } from "@/lib/crons-shared";

export type { CreateCronJobBody };

/** Create a new cron job via POST /api/crons */
export function createCronJob(body: CreateCronJobBody) {
  return postJson("/api/crons", body);
}
