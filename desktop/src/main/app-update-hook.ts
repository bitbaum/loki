/**
 * Between the command loop, which also runs where there is no Electron, and
 * the app that can replace itself. A runner without the app has no updater
 * here: its system updates it.
 */
import type { UpdateAnswer } from '@/lib/machines/app-update'

/** The answer goes to Loki first; `then` installs, and ends this app. */
export type UpdateStep = { answer: UpdateAnswer; then?: () => void }
type Updater = (anyway: boolean) => Promise<UpdateStep>

let updater: Updater | null = null
export const setAppUpdater = (fn: Updater): void => {
  updater = fn
}
export const updateApp = async (anyway: boolean): Promise<UpdateStep> =>
  updater ? updater(anyway) : { answer: { state: 'by-hand', why: 'system' } }
