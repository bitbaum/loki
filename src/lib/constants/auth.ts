/**
 * SSOT for the private-zone PIN digit cap. Client inputs (maxLength) and the
 * server validator (/api/auth/pin/setup) must agree, so both import from here.
 */
export const PIN_MAX_DIGITS = 12;

/**
 * The fewest digits a NEW or changed PIN may have. A PIN set before this rule
 * keeps working until it is changed. Same pairing as the cap: the Settings
 * form and the server validator (lib/pin-handlers.ts) both read it here.
 */
export const PIN_MIN_LENGTH = 6;
