import { ROUTES } from "./auth";

export const APP_HOME_HREF = ROUTES.APP_HOME;
/**
 * The person's choice, in a cookie, so the SERVER draws the sidebar at the width
 * they left it and nothing slides after hydration. "true" or "false"; anything
 * else, or no cookie, is the default. Written only when they choose: the older
 * name was written on every load, so it says nothing about what anyone wants.
 */
export const SIDEBAR_COLLAPSE_COOKIE = "loki-sidebar-folded";
/** Open unless the person folded it: names are read faster than icons. */
export const SIDEBAR_COLLAPSED_BY_DEFAULT = false;
