/**
 * The navigation's words in the page's language (redesign PRD 2.10, R3.1).
 * A place is named by its id in the catalogue ("nav.today"); the English in
 * config/navigation is read from the same catalogue, so there is one source.
 * An entry the catalogue does not know (one built from data) keeps its own
 * label.
 */
import type { Translate } from "./messages";

export const navLabel = (t: Translate, item: { id: string; label: string }) =>
  t.maybe(`nav.${item.id}`) ?? item.label;

export const navDescription = (t: Translate, item: { id: string; description: string }) =>
  t.maybe(`navDescription.${item.id}`) ?? item.description;

export const navSectionLabel = (t: Translate, section: { id: string; label: string }) =>
  t.maybe(`navSection.${section.id}`) ?? section.label;

export const navSectionQuestion = (t: Translate, section: { id: string; question: string }) =>
  t.maybe(`navSectionQuestion.${section.id}`) ?? section.question;

/** A row of the account menu and the phone's More sheet. A place of the navigation is named as there. */
export const menuLabel = (t: Translate, entry: { id: string; label: string }) =>
  t.maybe(`menu.${entry.id}`) ?? t.maybe(`nav.${entry.id}`) ?? entry.label;
