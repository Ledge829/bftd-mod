# Roadmap

## Phase 1 — done
Case system, moderation commands, logging (9 categories), AFK, embed/webhook tools, prefix config, staff roles, slash commands for everything, jail.

## Phase 2 — protection
Done: automod (11 rules), per-channel rules, warn thresholds, exemptions.
Still to do:
- Anti-raid: join-rate detection, new-account gate, auto-lockdown, `?lockdown` server-wide
- Warn expiry
- Invite tracking, join/leave audit with inviter
- Muted-role fallback and verification gate

## Phase 3 — community
Autoroles, reaction/button roles, custom commands/tags, announcements, scheduled messages, reminders, polls, starboard, welcome/leave messages, sticky messages, leveling (optional), ticket system, web dashboard.

Each item is one new file in `src/commands` or `src/modules` plus an optional migration.
