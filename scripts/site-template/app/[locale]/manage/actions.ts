"use server";

/**
 * The back office's form actions. Each reads who is asking again: an action
 * is an address anybody can post to, whatever page showed the form.
 */
import { accessForms } from "@bitbaum/adminkit";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { toLocale } from "@/i18n/routing";
import { access, caller, signedIn } from "@/lib/manage/access";
import { localPath, ROUTES } from "@/lib/routes";

const PEOPLE = `${ROUTES.manage}/people`;
const refresh = (locale: string) => revalidatePath(localPath(PEOPLE, toLocale(locale)));

export async function invite(locale: string, form: FormData) {
  const token = await accessForms(access, await caller()).invite(form);
  // Shown once, on the next screen; only its hash is stored.
  if (token)
    redirect({ href: `${PEOPLE}?invite=${encodeURIComponent(token)}`, locale: toLocale(locale) });
}

export async function revoke(locale: string, form: FormData) {
  await accessForms(access, await caller()).revoke(form);
  refresh(locale);
}

export async function remove(locale: string, form: FormData) {
  await accessForms(access, await caller()).remove(form);
  refresh(locale);
}

/** Accept an invitation for the account that is signed in now. */
export async function accept(asked: string, token: string) {
  const locale = toLocale(asked);
  const here = `${ROUTES.manageJoin}?t=${encodeURIComponent(token)}`;
  const me = await signedIn();
  if (!me) return redirect({ href: `${ROUTES.signIn}?next=${encodeURIComponent(here)}`, locale });
  const joined = await access.accept(token, me.id);
  redirect({ href: joined ? `${ROUTES.manage}?welcome=1` : here, locale });
}
