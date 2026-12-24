import { conventionalFrom, fromAddress, isMailConfigured, sendMail } from "@bitbaum/mail-kit";
import { ROLE_LABELS } from "@/lib/project-capabilities";
import type { ProjectRole } from "@/db/schema/project-memberships";
import { ROUTES } from "@/config/auth";
import { APP_NAME, APP_TAGLINE, LOCAL_DEV_URL } from "@/config/brand";
import {
  BUILD_REQUEST_COPY,
  buildRequestBody,
  type BuildRequestStatus,
} from "@/config/build-requests";
import { EMAIL_THEME, mailSubject } from "@/config/comms";
import { escapeHtml, escapeHtmlWithBreaks } from "@/lib/escape-html";

// Record every send outcome to debug_logs so "did the reset/verify email
// actually go out?" is answerable. No body/PII logged — just recipient,
// subject, the Resend id, and any error. Fire-and-forget (never blocks send).
//
// The debug-logs import is deferred rather than top-level: it opens a DB
// client at module load, which every *template* in this file would otherwise
// inherit. Templates are pure string builders with no business touching a
// database, and a static import made them unloadable (and so untestable)
// without DATABASE_URL set. Sending still logs exactly as before.
function logSend(to: string, subject: string, id: string | null, error: string | null): void {
  void import("@/db/queries/debug-logs")
    .then(({ logDebug }) =>
      logDebug({
        source: "email",
        level: error ? "error" : "info",
        message: `${error ? "failed" : "sent"}: ${subject}`,
        meta: { to, subject, id, error },
      }),
    )
    .catch(() => {});
}

// Sender SSOT: RESEND_FROM (fleet env contract, read by mail-kit). Fallback is
// the fleet-conventional sender on the one Resend-verified domain.
function senderFrom(): string {
  return fromAddress() ?? conventionalFrom(APP_NAME);
}

export function appUrl(): string {
  return process.env.NEXTAUTH_URL ?? process.env.APP_URL ?? LOCAL_DEV_URL;
}

// Fire-and-forget — callers don't await
export function sendEmailFire(to: string, subject: string, html: string, text: string): void {
  if (!isMailConfigured()) {
    // NEVER log `text`/`html` here — reset-password and verify-email bodies carry
    // a live one-time token URL; stdout is not a safe place for a credential.
    // The recipient + subject are captured structurally by logSend (debug_logs).
    console.log(`[email] mail not configured — skipping send: "${subject}" → ${to}`);
    logSend(to, subject, null, "mail not configured — skipped");
    return;
  }
  // sendMail never throws — failures come back as { sent: false }.
  void sendMail({ from: senderFrom(), to, subject, html, text }).then((res) => {
    if (!res.sent) console.error("[email] send error:", res.error);
    logSend(to, subject, res.sent ? res.id : null, res.sent ? null : res.error);
  });
}

// Awaitable version for flows that need to know the email was accepted
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string,
  options?: { idempotencyKey?: string; headers?: Record<string, string> },
): Promise<void> {
  if (!isMailConfigured()) {
    console.log("[email] mail not configured — skipping send");
    return;
  }
  const { headers, ...send } = options ?? {};
  const res = await sendMail(
    { from: senderFrom(), to, subject, html, text, ...(headers ? { headers } : {}) },
    send,
  );
  logSend(to, subject, res.sent ? res.id : null, res.sent ? null : res.error);
  if (!res.sent) throw new Error(`Resend error: ${res.error}`);
}

// ─── Shared HTML shell ────────────────────────────────────────────────────────

function emailShell(content: string, unsubscribeUrl?: string | null): string {
  const url = appUrl();
  const t = EMAIL_THEME;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>${APP_NAME}</title>
</head>
<body style="margin:0;padding:0;background:${t.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${t.page};padding:40px 16px;">
    <tr><td align="center">
      <table width="540" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;">
        <tr><td style="background:${t.header};padding:20px 32px;border-radius:8px 8px 0 0;text-align:center;">
          <span style="color:${t.headerInk};font-size:17px;font-weight:700;letter-spacing:-0.3px;">${APP_NAME}</span>
        </td></tr>
        <tr><td style="background:${t.card};padding:40px 32px;border-radius:0 0 8px 8px;color:${t.ink};">
          ${content}
        </td></tr>
      </table>
      <table width="540" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;margin-top:20px;">
        <tr><td style="text-align:center;color:${t.muted};font-size:12px;line-height:1.6;">
          ${APP_NAME} &mdash; ${APP_TAGLINE}<br>
          <a href="${url}" style="color:${t.muted};text-decoration:underline;">${url.replace(/^https?:\/\//, "")}</a>${
            unsubscribeUrl
              ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:${t.muted};text-decoration:underline;">Stop these emails</a>`
              : ""
          }
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function btn(href: string, label: string): string {
  const t = EMAIL_THEME;
  return `<a href="${href}" style="display:inline-block;background:${t.button};color:${t.buttonInk};font-size:14px;font-weight:600;text-decoration:none;padding:12px 28px;border-radius:8px;margin:24px 0;">${label}</a>`;
}

function p(text: string): string {
  return `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:${EMAIL_THEME.body};">${text}</p>`;
}

function small(text: string): string {
  return `<p style="margin:24px 0 0 0;font-size:12px;line-height:1.6;color:${EMAIL_THEME.muted};">${text}</p>`;
}

/** The same way out in the plain-text part. */
function stopLine(unsubscribeUrl?: string | null): string {
  return unsubscribeUrl ? `\n\nStop these emails: ${unsubscribeUrl}` : "";
}

// ─── Templates ───────────────────────────────────────────────────────────────

export function verifyEmailTemplate(verifyUrl: string, name: string) {
  const subject = mailSubject("verify");
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Verify your email</h2>
    ${p(`Hi ${name}, welcome to ${APP_NAME}. Verifying your email is optional but helps with account recovery and password reset.`)}
    <div style="text-align:center;">${btn(verifyUrl, "Verify email →")}</div>
    ${small(`Or paste this link in your browser:<br><a href="${verifyUrl}" style="color:${EMAIL_THEME.muted};word-break:break-all;">${verifyUrl}</a>`)}
    ${small(`This link expires in 24 hours. If you didn't create a ${APP_NAME} account, you can safely ignore this email.`)}
  `);
  const text = `Hi ${name}, verify your ${APP_NAME} email:\n\n${verifyUrl}\n\nThis link expires in 24 hours.`;
  return { subject, html, text };
}

/**
 * The waitlist's one mail: the double opt-in. Like every waitlist mail it
 * carries the delete link, which removes the entry at once (lib/waitlist.ts).
 */
export function waitlistConfirmTemplate(input: {
  confirmUrl: string;
  leaveUrl: string;
  name: string | null;
}) {
  const subject = mailSubject("waitlist_confirm");
  const hi = input.name ? `Hi ${escapeHtml(input.name)},` : "Hi,";
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">One click to join the waitlist</h2>
    ${p(`${hi} you asked to be invited to ${APP_NAME} when sign-up reopens. Confirm it's your address and you're on the list.`)}
    <div style="text-align:center;">${btn(input.confirmUrl, "Confirm my address →")}</div>
    ${small(`Or paste this link in your browser:<br><a href="${input.confirmUrl}" style="color:${EMAIL_THEME.muted};word-break:break-all;">${input.confirmUrl}</a>`)}
    ${small(`Didn't ask for this? Ignore this email and we'll delete your address within 30 days. Changed your mind later? <a href="${input.leaveUrl}" style="color:${EMAIL_THEME.muted};">Delete my address from the waitlist</a>.`)}
  `);
  const text = [
    `${input.name ? `Hi ${input.name},` : "Hi,"} you asked to be invited to ${APP_NAME} when sign-up reopens.`,
    "",
    `Confirm your address: ${input.confirmUrl}`,
    "",
    "Didn't ask for this? Ignore this email and we'll delete your address within 30 days.",
    `Delete my address from the waitlist: ${input.leaveUrl}`,
  ].join("\n");
  return { subject, html, text };
}

/**
 * A sign-up invitation (lib/auth/signup-invites.ts). The link is the only
 * place the raw token exists; it works for this address only.
 */
export function signupInviteTemplate(input: { inviteUrl: string; expiresHours: number }) {
  const subject = mailSubject("signup_invite");
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">You're invited to ${APP_NAME}</h2>
    ${p(`${APP_NAME} is open by invitation for now, and this one is yours. Make your account with this email address.`)}
    <div style="text-align:center;">${btn(input.inviteUrl, "Make my account →")}</div>
    ${small(`Or paste this link in your browser:<br><a href="${input.inviteUrl}" style="color:${EMAIL_THEME.muted};word-break:break-all;">${input.inviteUrl}</a>`)}
    ${small(`The link works once, for this address only, and expires in ${input.expiresHours} hours. Didn't expect it? Ignore this email.`)}
  `);
  const text = [
    `${APP_NAME} is open by invitation for now, and this one is yours.`,
    "",
    `Make your account: ${input.inviteUrl}`,
    "",
    `The link works once, for this address only, and expires in ${input.expiresHours} hours.`,
  ].join("\n");
  return { subject, html, text };
}

export function welcomeEmailTemplate(name: string) {
  const url = appUrl();
  const subject = mailSubject("welcome");
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">You're in, ${name}</h2>
    ${p(`${APP_NAME} is your command center — projects, goals, and the agents that work on them.`)}
    ${p("Start with a project. Loki will take it from there.")}
    <div style="text-align:center;">${btn(url + ROUTES.APP_HOME, `Open ${APP_NAME} →`)}</div>
  `);
  const text = `Welcome to ${APP_NAME}, ${name}!\n\nOpen your dashboard: ${url}${ROUTES.APP_HOME}`;
  return { subject, html, text };
}

export function resetPasswordEmailTemplate(resetUrl: string) {
  const subject = mailSubject("reset");
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Reset your password</h2>
    ${p(`Someone requested a password reset for your ${APP_NAME} account. Click the button below to set a new password.`)}
    <div style="text-align:center;">${btn(resetUrl, "Reset password →")}</div>
    ${small(`Or paste this link in your browser:<br><a href="${resetUrl}" style="color:${EMAIL_THEME.muted};word-break:break-all;">${resetUrl}</a>`)}
    ${small("This link expires in 2 hours. If you didn't request this, you can safely ignore this email — your password won't change.")}
  `);
  const text = `Reset your ${APP_NAME} password:\n\n${resetUrl}\n\nThis link expires in 2 hours. If you didn't request this, ignore it.`;
  return { subject, html, text };
}

export function feedbackShippedTemplate(input: {
  site: string;
  excerpt: string;
  page?: string | null;
  /** Their report's own page (no account): "Watch your fix" lives there. */
  trackUrl?: string | null;
}) {
  const subject = mailSubject("feedback_shipped", input.site);
  const where = input.page ? ` on ${input.page}` : "";
  // `excerpt` and `page` are visitor-authored: excerpt is the raw suggestion
  // body from the widget, page is location.pathname off the customer's site.
  // Both land in an email we send from our own domain to an address the same
  // visitor chose, so unescaped they are an injection path into our mail.
  const safeExcerpt = escapeHtml(input.excerpt);
  const safeWhere = input.page ? ` on ${escapeHtml(input.page)}` : "";
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Your feedback shipped</h2>
    ${p(`You reported: “${safeExcerpt}”`)}
    ${p(`A fix just went live${safeWhere}. Thanks for pointing it out.`)}
    ${input.trackUrl ? small(`See it, and tell us if it is still wrong: <a href="${escapeHtml(input.trackUrl)}" style="color:${EMAIL_THEME.muted};">your report</a>.`) : ""}
  `);
  // The text/plain alternative is not markup, so it keeps the raw values.
  const text = `You reported: "${input.excerpt}"\n\nA fix just went live${where}. Thanks for pointing it out.${input.trackUrl ? `\n\nYour report: ${input.trackUrl}` : ""}`;
  return { subject, html, text };
}

/** To the address in use now, when another one is asked for. */
export function emailChangeAskedTemplate() {
  const subject = mailSubject("email_change");
  const line = `Someone signed in to your ${APP_NAME} account asked to use another email address. It changes once the link sent to that address is opened.`;
  const alarm = "If this was not you, change your password now: that signs everyone else out.";
  const url = `${appUrl()}/settings`;
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Changing your email</h2>
    ${p(line)}
    ${p(alarm)}
    <div style="text-align:center;">${btn(url, "Open Settings")}</div>
  `);
  return { subject, html, text: `${line}\n\n${alarm}\n\n${url}` };
}

/**
 * A visitor left their email with a note: the one link back to it, since
 * they have no account. Everything they wrote is escaped, as above.
 */
export function feedbackReceivedTemplate(input: {
  site: string;
  excerpt: string;
  trackUrl: string;
}) {
  const subject = mailSubject("feedback_received", input.site);
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">We got your note</h2>
    ${p(`You wrote about ${escapeHtml(input.site)}: “${escapeHtml(input.excerpt)}”`)}
    ${p(`Follow it here — no account needed: <a href="${escapeHtml(input.trackUrl)}" style="color:${EMAIL_THEME.ink};">your report</a>. We also write when it is fixed.`)}
  `);
  const text = `You wrote about ${input.site}: "${input.excerpt}"\n\nFollow it here — no account needed: ${input.trackUrl}\nWe also write when it is fixed.`;
  return { subject, html, text };
}

/**
 * The private link to a studio request on bitbaum. The link is the whole
 * credential — there is no account — so this mail is the only way back once a
 * tab is closed. `fresh` is the recovery door: the old link no longer works.
 */
export function studioLinkTemplate(input: {
  url: string;
  kind: "website" | "partner";
  fresh: boolean;
}) {
  const subject = mailSubject("studio_link", input.fresh ? "fresh" : undefined);
  const what = input.kind === "partner" ? "partner application" : "studio request";
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Your ${what}, kept private</h2>
    ${p(`This link opens your ${what} at the bitbaum studio: replies, status${input.kind === "partner" ? ", the course evidence you submit" : " and previews"} all live there. There is no account and no password — the link is the key, so keep this mail.`)}
    <div style="text-align:center;">${btn(input.url, `Open your ${input.kind === "partner" ? "application" : "portal"} →`)}</div>
    ${small(`Or paste this link in your browser:<br><a href="${input.url}" style="color:${EMAIL_THEME.muted};word-break:break-all;">${input.url}</a>`)}
    ${small(input.fresh ? "You asked for a new link, so the previous one no longer works. If you did not ask, someone entered your address on the studio site; nothing of yours was shown to them, and this mail is the only place the link exists." : "Anyone holding this link can read and add to the request, so do not forward it. Lost it? The portal page can send a new one to this address.")}
  `);
  const text = `Your ${what} at the bitbaum studio:

${input.url}

${input.fresh ? "You asked for a new link; the previous one no longer works." : "There is no account — the link is the key. Keep this mail and do not forward it."}`;
  return { subject, html, text };
}

/**
 * The studio said something on a request: a decision, a review, a note. The
 * applicant used to learn only by coming back and pressing "Refresh status".
 * The private link cannot be in this mail — only its hash is stored — so it
 * points at the first mail's link and at the portal's way to get a new one.
 * The note is the studio owner's own words to this person, escaped.
 */
export function studioUpdateTemplate(input: {
  kind: "website" | "partner";
  note: string;
  portalUrl: string;
}) {
  const subject = mailSubject("studio_update", input.kind);
  const what = input.kind === "partner" ? "partner application" : "studio request";
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">News on your ${what}</h2>
    ${p("The studio wrote:")}
    ${p(escapeHtmlWithBreaks(input.note))}
    ${p(`Open your ${what} with the private link from the first mail we sent you to read everything and reply.`)}
    ${small(`Lost that link? <a href="${input.portalUrl}" style="color:${EMAIL_THEME.muted};">The portal page</a> sends a new one to this address.`)}
  `);
  const text = `News on your ${what} at the bitbaum studio. The studio wrote:

${input.note}

Open it with the private link from the first mail we sent you. Lost that link? ${input.portalUrl} sends a new one to this address.`;
  return { subject, html, text };
}

/**
 * A new account's build request was decided (config/build-requests). The
 * address and code are the preview's own, never the operator's; the note and
 * website are user-authored or operator-authored text, so both are escaped.
 */
export function buildRequestTemplate(input: {
  status: Exclude<BuildRequestStatus, "waiting">;
  website: string;
  pageUrl: string;
  previewUrl?: string | null;
  accessCode?: string | null;
  /** The operator's reason when declined; why it failed when failed. */
  note?: string | null;
}) {
  const copy = BUILD_REQUEST_COPY[input.status];
  const subject = mailSubject("build_request", input.status);
  const heading = copy.mail!.heading(input.website);
  const said = buildRequestBody(input.status, !!input.accessCode);
  const note = input.note?.trim();
  const opens = input.status === "ready" && input.previewUrl;
  const body = `
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">${escapeHtml(heading)}</h2>
    ${p(escapeHtml(said))}
    ${note ? p(escapeHtmlWithBreaks(note)) : ""}
    ${opens ? p(`Open it at <a href="${escapeHtml(input.previewUrl!)}" style="color:${EMAIL_THEME.ink};">${escapeHtml(input.previewUrl!)}</a>${input.accessCode ? ` with the code <strong>${escapeHtml(input.accessCode)}</strong>` : ""}.`) : ""}
    ${small(`Your request: <a href="${input.pageUrl}" style="color:${EMAIL_THEME.muted};">${input.pageUrl}</a>`)}`;
  const text = `${heading}. ${said}${note ? `\n\n${note}` : ""}${opens ? `\n\nOpen it: ${input.previewUrl}${input.accessCode ? ` (code: ${input.accessCode})` : ""}` : ""}\n\nYour request: ${input.pageUrl}`;
  return { subject, html: emailShell(body), text };
}

/**
 * The code to a private site, sent because the visitor asked for it at the
 * site's gate and the owner tapped Send (lib/previews/code-request). The
 * button opens the site with the code already in it; the code is written out
 * as well, for a browser that drops the link's fragment.
 */
export function siteCodeTemplate(input: { name: string; openUrl: string; code: string }) {
  const subject = `Your code for ${input.name}`;
  const body = `
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">Here you go</h2>
    ${p(`You asked to see <strong>${escapeHtml(input.name)}</strong>. This opens it:`)}
    ${btn(escapeHtml(input.openUrl), "Open the site")}
    ${p(`If it asks for a code, it is <strong>${escapeHtml(input.code)}</strong>.`)}`;
  const text = `You asked to see ${input.name}.\n\nOpen it: ${input.openUrl}\nIf it asks for a code, it is: ${input.code}`;
  return { subject, html: emailShell(body), text };
}

/**
 * An invitation into one project. The project and inviter names are
 * user-authored, so they are escaped exactly like the feedback template's.
 */
export function projectInviteTemplate(input: {
  projectName: string;
  inviterName: string | null;
  role: ProjectRole;
  inviteUrl: string;
  expiresDays: number;
  /** They already had an account and are IN: no invitation to accept, the
   *  button opens the project. Until 2026-10-19 such a person was added in
   *  silence and never told. */
  added?: boolean;
}) {
  const subject = mailSubject("project_invite", input.projectName);
  if (input.added) {
    const who = input.inviterName?.trim() || "A project owner";
    const can = ROLE_LABELS[input.role].can;
    const name = escapeHtml(input.projectName);
    const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">You're in ${name}</h2>
    ${p(`${escapeHtml(who)} added you to ${name} on ${APP_NAME}, so you can ${can}.`)}
    ${btn(input.inviteUrl, `Open ${input.projectName}`)}
    ${p("Say what you would like changed right there, typed or spoken, on your phone or your computer.")}
  `);
    const text = `${who} added you to ${input.projectName} on ${APP_NAME}, so you can ${can}.\n\nOpen it: ${input.inviteUrl}\n\nSay what you would like changed right there, typed or spoken.`;
    return { subject, html, text };
  }
  const who = input.inviterName?.trim() || "A project owner";
  // The same sentence the roster shows for the role, so the label a person is
  // invited under is the label they find inside.
  const can = ROLE_LABELS[input.role].can;
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">You're invited to ${escapeHtml(input.projectName)}</h2>
    ${p(`${escapeHtml(who)} invited you to ${escapeHtml(input.projectName)} on ${APP_NAME}, so you can ${can}.`)}
    ${p(`You sign in with your OrangeCat account. If you don't have one yet, you create it on the way. There is no separate ${APP_NAME} password.`)}
    ${btn(input.inviteUrl, "Accept the invitation")}
    ${p(`The link works for this email address only, and expires in ${input.expiresDays} days.`)}
  `);
  const text = `${who} invited you to ${input.projectName} on ${APP_NAME}, so you can ${can}.\n\nAccept: ${input.inviteUrl}\n\nYou sign in with your OrangeCat account (create one on the way if needed). The link works for this email address only and expires in ${input.expiresDays} days.`;
  return { subject, html, text };
}

/** A status mail to the person who sent a report, in their language (config/feedback-status.ts). */
export function feedbackStatusTemplate(input: {
  subject: string;
  heading: string;
  body: string;
  reason?: string | null;
  reasonLabel: string;
  excerpt: string;
  openLabel: string;
  openUrl: string;
  deleteLabel: string;
  deleteUrl: string;
}) {
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">${escapeHtml(input.heading)}</h2>
    ${p(escapeHtml(input.body))}
    ${input.reason ? p(`${escapeHtml(input.reasonLabel)}: ${escapeHtml(input.reason)}`) : ""}
    ${p(`“${escapeHtml(input.excerpt)}”`)}
    ${btn(escapeHtml(input.openUrl), escapeHtml(input.openLabel))}
    ${small(`<a href="${escapeHtml(input.deleteUrl)}" style="color:${EMAIL_THEME.muted};">${escapeHtml(input.deleteLabel)}</a>`)}
  `);
  const text = [
    input.heading,
    input.body,
    input.reason ? `${input.reasonLabel}: ${input.reason}` : "",
    `“${input.excerpt}”`,
    `${input.openLabel}: ${input.openUrl}`,
    `${input.deleteLabel}: ${input.deleteUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject: input.subject, html, text };
}

/**
 * A decision notice by mail — the third channel when push has no device and
 * Telegram is held or unlinked (lib/notify/decision.ts). The same signed
 * buttons as the Telegram card, as links; nothing else to sign in to.
 */
export function decisionMailTemplate(input: {
  subject: string;
  lines: string[];
  buttons: { label: string; url: string }[];
  unsubscribeUrl?: string | null;
}) {
  const subject = input.subject;
  const buttons = input.buttons
    .map(
      (b, i) =>
        `<a href="${escapeHtml(b.url)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:8px;background:${i === 0 ? EMAIL_THEME.button : "transparent"};color:${i === 0 ? EMAIL_THEME.buttonInk : EMAIL_THEME.ink};border:1px solid ${EMAIL_THEME.ink};font-size:14px;font-weight:600;text-decoration:none;">${escapeHtmlWithBreaks(b.label)}</a>`,
    )
    .join("");
  const html = emailShell(
    `
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">${escapeHtmlWithBreaks(subject)}</h2>
    ${input.lines.map((l) => p(escapeHtmlWithBreaks(l))).join("")}
    <div style="margin:20px 0 0 0;">${buttons}</div>
  `,
    input.unsubscribeUrl,
  );
  const text = `${input.lines.join("\n\n")}\n\n${input.buttons.map((b) => `${b.label}: ${b.url}`).join("\n")}${stopLine(input.unsubscribeUrl)}`;
  return { subject, html, text };
}

/** Operator-approved outbound mail — same chrome as every other Loki email. */
export function operatorMailTemplate(input: { subject: string; body: string }) {
  const subject = mailSubject("operator", input.subject);
  const escaped = escapeHtmlWithBreaks(input.body);
  const html = emailShell(`
    <h2 style="margin:0 0 8px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">${subject}</h2>
    <div style="font-size:15px;line-height:1.6;color:${EMAIL_THEME.body};">${escaped}</div>
  `);
  return { subject, html, text: input.body };
}

// ─── Activity digest ────────────────────────────────────────────────────────

// Render the Groq-produced digest markdown into the shared email shell.
// Same paragraphs/bullets/headings/bold subset MarkdownText renders in the UI
// so the email and the on-screen report stay visually consistent.
function renderDigestMarkdown(markdown: string): string {
  const blocks: string[] = [];
  let listOpen = false;
  const closeList = () => {
    if (listOpen) {
      blocks.push("</ul>");
      listOpen = false;
    }
  };
  const inline = (text: string) =>
    text.replace(/\*\*([^*]+)\*\*/g, `<strong style="color:${EMAIL_THEME.ink};">$1</strong>`);
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!listOpen) {
        blocks.push(
          `<ul style="margin:0 0 16px 0;padding-left:20px;color:${EMAIL_THEME.body};font-size:15px;line-height:1.7;">`,
        );
        listOpen = true;
      }
      blocks.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (/^#{1,3} /.test(line)) {
      closeList();
      blocks.push(
        `<h3 style="margin:20px 0 8px 0;font-size:16px;font-weight:600;color:${EMAIL_THEME.ink};">${inline(line.replace(/^#+\s+/, ""))}</h3>`,
      );
    } else {
      closeList();
      blocks.push(
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.7;color:${EMAIL_THEME.body};">${inline(line)}</p>`,
      );
    }
  }
  closeList();
  return blocks.join("\n");
}

/** One stat in the digest's header strip. Colour is always paired with the
 *  label beside it — never the sole carrier of meaning. */
function digestStat(value: number, label: string, color: string): string {
  return `<td style="padding:0 14px 0 0;white-space:nowrap;">
      <span style="font-size:22px;font-weight:700;color:${color};">${value}</span>
      <span style="font-size:13px;color:${EMAIL_THEME.muted};padding-left:5px;">${label}</span>
    </td>`;
}

/**
 * The digest email.
 *
 * It used to be the report markdown under a generic "Daily digest" heading,
 * with the subject line "Loki daily digest" — identical every single day.
 * An inbox shows you a subject and maybe a preview line, so a recurring email
 * whose subject never changes teaches you to archive it unread, no matter how
 * good the body is.
 *
 * Now the subject carries the actual state ("1 needs you · 3 shipped"), and the
 * body opens with the same numbers as a stat strip so the answer survives the
 * two seconds someone gives an email on a phone. The report follows, for the
 * ones who read on.
 */
export function digestEmailTemplate({
  markdown,
  cadenceLabel,
  windowLabel,
  activityUrl,
  stats,
  unsubscribeUrl,
}: {
  markdown: string;
  cadenceLabel: string; // "daily" | "weekly" | "monthly"
  windowLabel: string; // "the last 24 hours" / "the last 7 days" / "the last 30 days"
  activityUrl: string;
  /** Headline counts. Omitted for callers that only have markdown — the email
   *  then degrades to its previous shape rather than inventing numbers. */
  stats?: { attention: number; shipped: number; running: number; agentLabel: string | null };
  unsubscribeUrl?: string | null;
}) {
  // A subject that changes with reality. Ordered worst-first, same as the page.
  const subjectFacts: string[] = [];
  if (stats) {
    if (stats.attention > 0) subjectFacts.push(`${stats.attention} needs you`);
    if (stats.shipped > 0) subjectFacts.push(`${stats.shipped} shipped`);
    if (subjectFacts.length === 0 && stats.running > 0)
      subjectFacts.push(`${stats.running} running`);
  }
  const subject = mailSubject(
    "digest",
    subjectFacts.length > 0 ? subjectFacts.join(" · ") : `${cadenceLabel} digest`,
  );

  const statStrip = stats
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;"><tr>
        ${stats.attention > 0 ? digestStat(stats.attention, "needs you", EMAIL_THEME.alert) : ""}
        ${stats.shipped > 0 ? digestStat(stats.shipped, "shipped", EMAIL_THEME.good) : ""}
        ${stats.running > 0 ? digestStat(stats.running, "running", EMAIL_THEME.ink) : ""}
      </tr></table>`
    : "";

  const agentLine = stats?.agentLabel
    ? p(
        `Your agents worked <strong style="color:${EMAIL_THEME.ink};">${stats.agentLabel}</strong> in ${windowLabel}.`,
      )
    : p(`What your fleet did in ${windowLabel}.`);

  const html = emailShell(
    `
    <h2 style="margin:0 0 4px 0;font-size:22px;font-weight:700;color:${EMAIL_THEME.ink};">${cadenceLabel.charAt(0).toUpperCase() + cadenceLabel.slice(1)} report</h2>
    ${agentLine}
    ${statStrip}
    ${renderDigestMarkdown(markdown)}
    <div style="text-align:center;">${btn(activityUrl, "Open Activity →")}</div>
    ${small(`You're receiving this because you opted in to ${cadenceLabel} digests in your ${APP_NAME} notification preferences.`)}
  `,
    unsubscribeUrl,
  );

  const textStats = subjectFacts.length > 0 ? `${subjectFacts.join(" · ")}\n\n` : "";
  const text = `${APP_NAME} ${cadenceLabel} report — ${windowLabel}.\n\n${textStats}${markdown}\n\nOpen Activity: ${activityUrl}${stopLine(unsubscribeUrl)}`;
  return { subject, html, text };
}
