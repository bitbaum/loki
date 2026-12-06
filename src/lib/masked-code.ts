/**
 * A secret a screen holds but does not show until asked (a preview's access
 * code on /approvals): what is drawn, and what the button says and announces.
 *
 * The mask is a fixed run of dots, so it does not give the code's length
 * away, and while it is hidden nothing returned here carries the code: a
 * `title` or `aria-label` holding it would hand it to a screen share's
 * tooltip and to the page source's reader all the same.
 */
export const MASKED_CODE = "••••••";

export type MaskedCodeView = {
  /** What stands where the code is. */
  text: string;
  /** Read out for `text`; a row of dots is not words. */
  textLabel: string | undefined;
  /** The toggle's word, and what it does for someone who cannot see it. */
  button: "Show" | "Hide";
  buttonLabel: string;
  /** Only a shown code can be selected and copied. */
  copyable: boolean;
};

export function maskedCodeView(code: string, shown: boolean, what = "code"): MaskedCodeView {
  return shown
    ? {
        text: code,
        textLabel: undefined,
        button: "Hide",
        buttonLabel: `Hide the ${what}`,
        copyable: true,
      }
    : {
        text: MASKED_CODE,
        textLabel: `The ${what} is hidden`,
        button: "Show",
        buttonLabel: `Show the ${what}`,
        copyable: false,
      };
}
