"use client";

import { SettingRow, SettingRows } from "@/components/ui/setting-rows";
import { useFeedbackButton } from "@/hooks/use-feedback-button";

/**
 * Settings → You → Look: the feedback spiral in the top bar, on or off. The
 * widget's own menu flips the same stored choice. Nothing while there is no
 * widget to switch, and nothing on a phone, whose bar never shows it.
 */
export function FeedbackButtonSetting() {
  const { hidden, setHidden } = useFeedbackButton();
  if (hidden === null) return null;
  return (
    <div className="hidden md:block">
      <SettingRows>
        <SettingRow
          title="Feedback button"
          note={
            hidden
              ? "The spiral is not in the top bar. You can still report a problem under Help."
              : "The spiral in the top bar, to report what you see on a page."
          }
        >
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? "Show it" : "Hide it"}
          </button>
        </SettingRow>
      </SettingRows>
    </div>
  );
}
