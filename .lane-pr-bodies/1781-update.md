# Update for #1781 (fix/terminal-page-ux): terminal-page-browser failure

Fast-forward `fix/terminal-page-ux` to `59cccefd` (local branch `fix/terminal-page-ux-verify`; 0056370e is its ancestor; origin/main already merged, nothing to merge).

Root cause (reproduced under headless Chromium): the terminal view mounts xterm, which adds its own hidden `textarea.xterm-helper-textarea`. The test's `locator("textarea")` matched two elements, so "still one box" failed at every width (`2 !== 1`), and `.fill`/`.inputValue` would have hit a strict-mode violation. The page does hold one message box. The test now asserts one textarea besides the xterm sink, that it is the `.ui-session-box` one, and drives the box through that locator. The terminal-height check also reads the host once its link bar and first screen have settled (one run read 383px of 384px).

Verified: passed three runs in a row at 390/768/1024/1440 px, light and dark. This box has no system fonts, so the local run injected a font through the FontFace API; CI is unchanged in that respect. No product code changed.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
