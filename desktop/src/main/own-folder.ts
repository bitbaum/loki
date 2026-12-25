/**
 * The folder of something new a person began on this computer
 * (lib/agent-execution/own-folder): made here the first time work arrives for
 * it, with git in it so nothing an agent does is ever lost. Every other folder
 * comes back as it was given.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ownFolderName } from '@/lib/agent-execution/own-folder'

/** Where it is on this computer; nothing is made. */
export function ownFolderHere(dir: string, home = os.homedir()): string {
  const name = ownFolderName(dir)
  return name ? path.join(home, 'Loki', name) : dir
}

/** No name, hook or signature of the person's own git settings is needed for it. */
const PLAIN = ['-c', 'user.name=Loki', '-c', 'user.email=loki@localhost', '-c', 'core.hooksPath=/dev/null']

export function makeOwnFolder(dir: string, home = os.homedir()): string {
  const here = ownFolderHere(dir, home)
  if (here === dir || fs.existsSync(here)) return here
  fs.mkdirSync(here, { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', [...PLAIN, ...args], {
      cwd: here,
      stdio: 'ignore',
      timeout: 10_000,
    })
  try {
    git('init')
    // A first commit, so a second session can have a copy of its own.
    git('commit', '--allow-empty', '--no-gpg-sign', '-m', 'Start')
  } catch {
    // No git on this computer: the folder is still a place to work.
  }
  return here
}
