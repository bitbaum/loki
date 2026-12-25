/** The freedesktop autostart file: Exec quoted by its rules, since the program's folder has a space. */
export function autostartEntry(program: string, args: readonly string[]): string {
  const quoted = `"${program.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\').replace(/%/g, '%%')}"`
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Loki Desktop',
    `Exec=${[quoted, ...args].join(' ')}`,
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}
