# BFTD Bot — moderation & administration for Blox Fruits Trading Discord

Prefix commands (default `?`, change with `?prefix`), full case-based moderation, 9-category logging, AFK, and embed/webhook tools. SQLite storage (Node's built-in `node:sqlite`, no native builds). Phase 1 (plus slash commands and jail) of a larger roadmap — see `ROADMAP.md`.

## Deploy on Railway
1. Push this folder to a GitHub repo and create a Railway service from it (Node 22+ is required; `.node-version` is included).
2. **Add a Volume** to the service, mount path `/data`.
3. Variables: `DISCORD_TOKEN`, `DATA_DIR=/data`, optional `OWNER_IDS` (comma-separated user IDs), `GUILD_ID`, `MESSAGE_CACHE_HOURS` (default 48).
   The bot refuses to start on Railway without `DATA_DIR`, so a redeploy can never wipe your cases.
4. Discord Developer Portal → Bot → enable **Server Members Intent** and **Message Content Intent**.
5. Invite with permissions: Administrator (simplest) or View Channels, Send Messages, Embed Links, Manage Messages, Manage Channels, Manage Roles, Manage Nicknames, Kick, Ban, Moderate Members, View Audit Log, Manage Webhooks. Keep the bot's role **above** the roles it should moderate.

## First-time setup (in Discord)
```
?logs set all #server-logs          (or per category: moderation, message, member, channel, role, server, voice, invite, command)
?modlog #mod-log                    (where cases are posted)
?modrole add @Moderator
?adminrole add @Admin
?prefix !                           (optional)
```
Anyone with Discord Administrator, or the server owner, is already treated as admin; Ban/Kick/Manage Messages/Timeout permissions count as mod.

## Slash commands
Every prefix command also exists as a slash command (same code underneath). They register automatically on startup and only re-register when something changed (`FORCE_DEPLOY=1` forces it). Set `GUILD_ID` to register to one server instantly instead of globally. Members without permission get an ephemeral denial.

## Jail
`?jailsetup` (admin, once) creates the **Jailed** role and a **#jail** channel and hides every other channel from the role (new channels are hidden automatically). Then `?jail <user> [duration] [reason]` saves and strips the member's roles, and `?unjail` restores them. Timed jails auto-release, and leaving and rejoining does not escape it. `?jailed` lists everyone jailed. Keep the bot's role above **Jailed**.

## Staff ranks (custom permissions per staff role)
Instead of one broad "mod" level, make ranks and choose exactly what each can do:
```
?ranks create trialmod
?ranks addrole trialmod @Trial Mod        (your real Discord staff role)
?ranks preset trialmod trial              (warns, mutes, cases)
?ranks grant trialmod purge slowmode      (add single commands or groups)
?ranks create headmod
?ranks addrole headmod @Head Mod
?ranks preset headmod head
?ranks revoke headmod jail
?ranks perms                              (all groups and what's in them)
?ranks mode ranks                         (ONLY ranks decide; see below)
```
Groups: warns, mutes, kicks, bans, jail, cases, delcases, channels, members, embeds, automod, config (or any single command name, or `all`). Presets: trial, mod, senior, head. A member with several staff roles gets the union.
Modes: **legacy** (default) = ranks work on top of the old modrole/adminrole and anyone with Ban/Kick/Manage Messages/Timeout counting as a mod. **ranks** = only ranks decide who can use staff commands (Discord Administrators, the server owner and `OWNER_IDS` always can) — use this once all your staff roles are attached to ranks. Only the owner/Administrators can edit ranks. Discord's role hierarchy still applies on top (a Trial Mod can never act on someone above them).

## Automod
Off until you enable it. `?automod preset basic` (spam, duplicates, mass mentions, invites, zalgo, newlines, repeats) or `strict` (everything), then tune: `?automod status`, `?automod enable|disable <rule>`, `?automod action <rule> <delete|warn|mute|kick|ban> [duration]`, `?automod set <rule> <setting> <value>`.
Rules: spam, duplicates, mentions, invites, links, words, caps, emoji, zalgo, newlines, repeat. The message is always deleted first; the action is the extra punishment (a case is logged, DM sent).
- `?badwords add fuck, kill yourself, ~nigg` — case, leetspeak (`f4ck`), lookalike letters (`fυck`), zero-width characters, `f u c k`, `fuuuck` and fullwidth text are all caught. `~word` also matches inside other words.
- `?automodlist add inviteallow bloxfruity` (your own invite), `linkallow roblox.com`, `linkblock evil.com`; set `?automod set links mode blockall` to block every link except the allow list.
- `?automodexempt add @role|#channel`, and `?automod staff on|off` (default on: moderators/admins aren't filtered; **off = everyone is filtered**).
- `?warnthreshold set 3 mute 1h` — punish automatically when someone reaches N warnings (works for manual and automod warns).
- Log to a channel with `?logs set automod #automod-log` (falls back to the mod log).
**DMs and notices:** every automod trigger DMs the user (what rule, what they said, which channel, the action and case #) — even delete-only rules, and even if the DM-on-action setting is off. A short notice also appears in the channel (`@user, … Your message was removed / You have been warned`) and deletes itself after 5 seconds. Manual punishments (commands, slash commands, jail, warn thresholds) DM the user too, controlled by `?settings dm on|off` (default on). Punishments done by hand in Discord's UI are captured as cases and DMed best-effort — a banned or kicked user can no longer be messaged by then, because they no longer share a server with the bot.
**Customise what people see** with `?automsg`: `?automsg set notice <default|channelrules|rule|#channel> <text>`, `?automsg set dm …`, `off`, `reset`, `preview`, `time <seconds>`. Placeholders: `{user} {username} {server} {channel} {message} {rule} {why} {trigger} {action} {outcome} {duration}`; `\n` = new line. Most specific wins (a #channel beats channelrules; a rule name beats default). Scopes also include a channel-rule mode, so each rule in your trading channel can have its own text: `?automsg set notice #trading emojionly …`, `?automsg set notice #trading maxlines … {limit} lines …`, or `?automsg set dm emojionly …` for every channel using that rule. Most specific wins: #channel+mode → #channel → mode → channelrules → default. Example for your trading channel:
`?automsg set notice #trading {user} this channel is emojis only — no text, please.`
`?automsg set dm #trading Hey {username}, #trading only allows emojis, so I removed your message. {outcome}`
The default DM is short and friendly (what was removed, why in plain English, what happened to you, your message quoted), not an incident report.
Edited messages are re-checked, so "post clean, edit in the bad text" doesn't work. Checks run in-memory in well under a millisecond per message.

## Channel rules (e.g. emoji-only trading channel)
`?channelrule set #trading emojionly` — anything that isn't purely emojis (text, attachments, stickers) is deleted instantly, with a short notice.
Modes: emojionly, mediaonly, textonly, nolinks, linksonly, noinvites, nomentions, noemoji, nocaps, minlength N, maxlength N, maxlines N (max lines per message), contains TEXT, notcontains TEXT, regex PATTERN (e.g. `^(wtt|lf)\b`), blockregex, and `action delete|warn|mute`. Combine several on one channel; rules on a category cover all its channels (and threads/forum posts). `?channelrule list`, `remove #chan [mode]`, `modes`.

## Message counter (`?messages`, `?m`)
`?messages [user]` (alias `?m`) shows total messages sent in the server, plus today / 7 days / 30 days, server rank and favourite channels. `?msgtop [today|week|month|all]` is the leaderboard.
- **Live and 24/7:** every message is counted as it is sent. The count never double-counts: each channel keeps a cursor (newest counted message) saved in the same database transaction as the counts. On every start, every reconnect and every hour the bot re-reads everything after that cursor, so downtime, restarts and dropped gateway events can't leave gaps.
- **Before the counter existed:** run `?msgbackfill start` once. It walks every channel, thread and forum post backwards through history in the background (resumable, survives restarts) and adds old messages without ever overlapping the live range. `?msgbackfill status` shows progress, `pause` stops it. On a big server this takes hours (Discord limits history reads); the bot keeps working meanwhile. Messages that were already deleted before the import can't be counted, bot messages are never counted, and channels the bot can't read are skipped (shown in status; give it View Channel + Read Message History).

## Moderator stats (`?modstats`, `?ms`)
`?ms [moderator]` shows a table of that moderator's warns, mutes, kicks, bans, jails, unbans, unmutes and notes for the past 7 days, past 30 days and all time, with totals. `?ms top [week|month|all]` ranks every moderator. It is counted live from the case log (including bans/kicks/timeouts done in Discord's UI), so it's always current, but it only covers actions since the bot started logging. `?modcases [mod]` lists the individual cases a moderator handled.

`?w` is the same as `?userinfo`. (`?w` used to be a shortcut for `?warn`; use `?warn`.)

## Commands (63)
**Moderation:** jail, unjail, jailed, jailsetup, ban (`-d 0-7`), tempban, unban, kick, softban, mute/timeout, unmute, warn, note, massban, purge (filters: @user, bots, links, attachments, contains), slowmode, lock/unlock (timed), nick, role
**Cases:** cases/modlogs, warnings, notes, modstats, case, reason, delcase, clearwarnings, modlog
**Automod/admin:** ranks, automsg, automod, automodexempt, badwords, automodlist, warnthreshold, channelrule, prefix, modrole, adminrole, logs, settings
**Embeds/webhooks:** embed (interactive builder), embedjson (Discohook JSON), webhook (custom name/avatar), say, embedsave/embedpost/embedlist/embeddelete, editembed
**Utility:** afk, help, ping, userinfo, avatar, serverinfo, roleinfo, botinfo

Unauthorised members get no response to staff commands. Bans/kicks/timeouts done manually in Discord are captured into cases too (needs View Audit Log).

## Adding features
Drop a file in `src/commands/<category>/` exporting `{ name, aliases, level, usage, description, run(ctx) }` (or an array). It is auto-loaded. Event features go in `src/modules/` and are started from `src/index.js`. Schema changes: append to `src/db/migrations.js` (never edit old entries).

## Tests
`NODE_PATH=tests/stub/node_modules npm test` runs offline with a discord.js stub and a real SQLite.
