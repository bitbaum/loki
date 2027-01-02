"use client";

import { createContext, useContext } from "react";
import { FeedbackLauncher } from "./FeedbackLauncher";

/** Whether Loki's own feedback widget is loaded (server fact, from AppShell). */
const FeedbackWidgetContext = createContext(false);

export const FeedbackWidgetProvider = FeedbackWidgetContext.Provider;

/**
 * The feedback spiral for a page's own header, where the app's top bar steps
 * aside (an open session or conversation on a phone). Without it the widget
 * drew its "Watching" / "Paused" edge tab over the transcript (owner,
 * 6 Dec 2026). Drawn here it is one more round icon in the header row, and
 * `data-fc-place="host"` keeps the widget's own launcher off the page.
 */
export function HeaderFeedbackLauncher({ inMenu }: { inMenu?: boolean }) {
  return <FeedbackLauncher enabled={useContext(FeedbackWidgetContext)} inMenu={inMenu} />;
}
