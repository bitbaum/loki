#!/usr/bin/env bash
# GENERATED FILE — DO NOT EDIT BY HAND.
# Source of truth: src/lib/control-states.ts (STATE_DEFINITIONS).
# Regenerate: npx tsx scripts/generate-bash-state-vocab.ts
#
# Variables exposed:
#   FC_STATE_KEYS              — space-separated list of all state keys
#   FC_LABEL_<KEY>             — short human label (badge text)
#   FC_DESCRIPTION_<KEY>       — one-line WHY this state is true
#   FC_COUNTER_CATEGORY_<KEY>  — chip bucket: working|waiting|idle|offline
#
# Usage from bash:
#   source "$(dirname "$0")/control-states.generated.sh"
#   echo "$FC_LABEL_OFFLINE"          # → "Offline"
#   echo "$FC_DESCRIPTION_OPEN_IDLE"  # → "Agent process detected …"


FC_STATE_KEYS='offline not_running recently_active tab_open open_idle working ready awaiting_you orchestration_ready closing completed'

FC_LABEL_OFFLINE='Offline'
FC_DESCRIPTION_OFFLINE='This project'\''s computer has not reported lately, so Loki does not know what is happening there.'
FC_COUNTER_CATEGORY_OFFLINE='offline'

FC_LABEL_NOT_RUNNING='Not running'
FC_DESCRIPTION_NOT_RUNNING='No AI tool is running for this project.'
FC_COUNTER_CATEGORY_NOT_RUNNING='idle'

FC_LABEL_RECENTLY_ACTIVE='Active recently'
FC_DESCRIPTION_RECENTLY_ACTIVE='Loki sees no AI tool running now, but work was done here recently, probably in a terminal Loki cannot see.'
FC_COUNTER_CATEGORY_RECENTLY_ACTIVE='idle'

FC_LABEL_TAB_OPEN='Tab open'
FC_DESCRIPTION_TAB_OPEN='A terminal is open for this project, but no AI tool is running in it.'
FC_COUNTER_CATEGORY_TAB_OPEN='idle'

FC_LABEL_OPEN_IDLE='Agent idle'
FC_DESCRIPTION_OPEN_IDLE='An AI tool is open but quiet. It may be waiting or stuck; it has not asked you anything that Loki knows of.'
FC_COUNTER_CATEGORY_OPEN_IDLE='idle'

FC_LABEL_WORKING='Working'
FC_DESCRIPTION_WORKING='The agent is working: reading, running something or writing.'
FC_COUNTER_CATEGORY_WORKING='working'

FC_LABEL_READY='Ready for next step'
FC_DESCRIPTION_READY='The agent has finished and is ready for the next task. Its notes suggest what to do next.'
FC_COUNTER_CATEGORY_READY='waiting'

FC_LABEL_AWAITING_YOU='Waiting for you'
FC_DESCRIPTION_AWAITING_YOU='The agent stopped and needs an answer from you. It goes on when you reply.'
FC_COUNTER_CATEGORY_AWAITING_YOU='waiting'

FC_LABEL_ORCHESTRATION_READY='Ready for next step'
FC_DESCRIPTION_ORCHESTRATION_READY='The last run finished with a result. Choose what comes next, or take the suggestion.'
FC_COUNTER_CATEGORY_ORCHESTRATION_READY='waiting'

FC_LABEL_CLOSING='Closing'
FC_DESCRIPTION_CLOSING='The agent is closing.'
FC_COUNTER_CATEGORY_CLOSING='idle'

FC_LABEL_COMPLETED='Completed'
FC_DESCRIPTION_COMPLETED='The agent finished and closed.'
FC_COUNTER_CATEGORY_COMPLETED='idle'

# Returns 0 if the generated file looks structurally sane,
# 1 if the FC_STATE_KEYS variable is missing or empty.
fc_state_vocab_sanity_check() {
  [ -n "${FC_STATE_KEYS:-}" ] || return 1
  return 0
}
