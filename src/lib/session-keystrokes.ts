/**
 * How a message is TYPED into a live agent session: as a bracketed paste, so
 * newlines stay inside the message instead of submitting it early, then Enter
 * after a beat (Claude Code's TUI needs one between a paste and the Enter).
 *
 * The conversation view and the terminal view both send this way — one box,
 * one path (components/terminal/SessionComposer).
 */
import { terminalInputChunks } from "@/lib/terminal-input";
export const PASTE_START = "\x1b[200~";
export const PASTE_END = "\x1b[201~";
export const ENTER = "\r";
export const ESC = "\x1b";
const SUBMIT_DELAY_MS = 150;

/**
 * One at a time. A message or command is two writes with a beat between,
 * so two sent within that beat would interleave: Sonnet then High, tapped
 * quickly, typed "/model sonnet/effort high" and two Enters. Each waits for
 * the one before it to finish its Enter.
 */
let queue: Promise<void> = Promise.resolve();
function inTurn(run: () => Promise<void>): Promise<void> {
  const turn = queue.then(run);
  queue = turn.catch(() => {});
  return turn;
}

export function typeMessage(
  onKey: (bytes: string) => void | Promise<void>,
  text: string,
): Promise<void> {
  return inTurn(async () => {
    await onKey(`${PASTE_START}${text}${PASTE_END}`);
    await new Promise<void>((resolve) => setTimeout(resolve, SUBMIT_DELAY_MS));
    await onKey(ENTER);
  });
}

/**
 * A COMMAND typed as a person types it: the words, a beat, then Enter as its
 * own keystroke.
 *
 * "/model opus\r" in one write is not what a person types: Claude Code reads
 * a multi-character write as pasted text, and a carriage return inside a
 * paste is a newline, not a submit. The command then sat in its composer,
 * and the owner's next message was typed after it and submitted as one
 * line — "/model opusWhy is the name of the repo…" → "Model 'opusWhy is the
 * name…' not found" (2026-10-19). The runner's own injectPty learned the
 * same lesson on long prompts (desktop/src/main/pty-runtime.ts); this is the
 * one path every command button in the browser takes.
 */
export function typeCommand(
  onKey: (bytes: string) => void | Promise<void>,
  command: string,
): Promise<void> {
  return inTurn(async () => {
    await onKey(command.replace(/[\r\n]+$/, ""));
    await new Promise<void>((resolve) => setTimeout(resolve, SUBMIT_DELAY_MS));
    await onKey(ENTER);
  });
}

/**
 * Pasted lines for an AI tool, as one block (R38). xterm marks a paste for a
 * tool that asked for it, but only when it saw the tool ask: joining a session
 * that already runs, it did not, and three pasted lines went in as three
 * messages. One event with a line break among its characters is a paste; a
 * keyboard sends Enter alone. An AI tool reads the marks; a plain shell may
 * not, so the caller never uses this there.
 */
export function pasteAsBlock(data: string): string {
  if (data.length < 2 || data.startsWith(ESC) || !/[\r\n]/.test(data)) return data;
  return `${PASTE_START}${data}${PASTE_END}`;
}

/**
 * Keys typed in the terminal, one write each.
 *
 * The terminal view sends keys one request at a time, and whatever was typed
 * while a request was in flight went out together as the next one. So under
 * any delay "←←←" reached the PTY as one write of nine bytes, and "y" then
 * Enter as "y\r". A TUI reads a multi-character write as pasted text (the
 * lesson above, and the runner's own injectPty): the arrows did nothing or
 * left "[D[D" in the composer, and the Enter became a newline instead of a
 * submit. Reported as "the left arrow does not work" (10 Dec 2026).
 *
 * This splits what is to be sent into what a keyboard would have produced:
 * each escape sequence (an arrow, a function key, Alt and a letter, a mouse
 * report) and each control key (Enter, Tab, Backspace, Ctrl and a letter) on
 * its own; a run of ordinary characters together, since typing "ab" as one
 * write only pastes "ab"; a bracketed paste whole, however long.
 */
// CSI: ESC [ parameters, intermediates, one final byte. SS3: ESC O and one
// byte (arrows in application mode, F1 to F4). The old mouse report is ESC [ M
// and three bytes. OSC and DCS end at BEL or ST. Otherwise ESC and one
// character is Alt and that key.
const ESC_SEQUENCE_RE =
  /^\x1b(?:\[M[\s\S]{3}|\[[0-9:;<=>?]*[ -/]*[@-~]|O[\s\S]|[\]P][\s\S]*?(?:\x07|\x1b\\)|[\s\S])?/;
const isControl = (ch: string) => ch < " " || ch === "\x7f";

/**
 * What is typed, as the writes that carry it (PRD 6.5.1 point 3). Each key is
 * its own write (`splitKeystrokes`), and a write too long for the route is
 * cut into pieces that fit, never inside a character. A paste of more than
 * 4,000 characters typed straight into the terminal went out as one write,
 * was refused whole, and nothing arrived.
 */
export function keystrokeWrites(data: string): string[] {
  return splitKeystrokes(data).flatMap((key) => [...terminalInputChunks(key)]);
}

export function splitKeystrokes(data: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < data.length) {
    if (data.startsWith(PASTE_START, i)) {
      const end = data.indexOf(PASTE_END, i);
      const stop = end === -1 ? data.length : end + PASTE_END.length;
      out.push(data.slice(i, stop));
      i = stop;
    } else if (data[i] === ESC) {
      const seq = data.slice(i).match(ESC_SEQUENCE_RE)![0];
      out.push(seq);
      i += seq.length;
    } else if (isControl(data[i]!)) {
      out.push(data[i]!);
      i += 1;
    } else {
      let j = i + 1;
      while (j < data.length && !isControl(data[j]!)) j += 1;
      out.push(data.slice(i, j));
      i = j;
    }
  }
  return out;
}
