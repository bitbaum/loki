/**
 * `loki-desktop --version` prints the version and ends. Imported first, so
 * nothing of the app has started. The .deb and the AppImage answer it in
 * their launcher already (desktop/scripts/linux-launcher.sh); this is for
 * NixOS, macOS and Windows.
 */
import { app } from 'electron'
import { writeSync } from 'fs'

if (process.argv.includes('--version')) {
  try {
    writeSync(1, `${app.getVersion()}\n`)
  } catch {
    // A Windows app started without a console has nowhere to print.
  }
  process.exit(0)
}
