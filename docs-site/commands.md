---
description: "HAF Bot's Discord command reference for members and staff, including player links, tickets, LFG, evidence, and timed roles."
---

# Discord Commands

This page lists the commands available to members and Guild staff. Discord only shows commands that are registered for the current HAF Bot installation.

## Help

Use `/help` inside your Discord server to get a private response with the command reference,
documentation, first Ticket setup guide and dashboard links. Every member can use it; configuring
the server in the dashboard still requires the appropriate admin access.

## Custom Replies

Use `/custom name:<command-name>` to run a server's configured reply. Replies can also respond to configured message triggers. Channel restrictions, required roles and member cooldowns apply. See [Custom Replies and Schedules](/features/automation).

## Reaction Rules

These commands require server-management access.

| Command             | Parameters | Result                                          |
| ------------------- | ---------- | ----------------------------------------------- |
| `/blocklist add`    | `emoji`    | Adds a Unicode or server emoji to the Blocklist |
| `/blocklist remove` | `emoji`    | Removes an emoji from the Blocklist             |
| `/blocklist list`   | None       | Shows the server's blocked emojis               |

Example: `/blocklist add emoji:🤡`

## Timed Roles

These commands require server-management access. HAF Bot's highest Discord role must be above the role being assigned or removed.

| Command             | Parameters                 | Result                                             |
| ------------------- | -------------------------- | -------------------------------------------------- |
| `/timedrole add`    | `user`, `role`, `duration` | Gives the member a role until the duration expires |
| `/timedrole remove` | `user`, `role`             | Removes the role and its timed assignment          |
| `/timedrole list`   | None                       | Lists active timed assignments                     |

Duration values accept one positive whole number followed by:

- `h` — hours, such as `24h`;
- `w` — weeks, such as `2w`; or
- `m` — calendar months, such as `1m`.

Minutes, days, seconds, decimals, and combined values are not accepted.

Example: `/timedrole add user:@Player role:@Muted duration:24h`

## Tickets

Ticket commands must be used inside an active Ticket channel.

| Command                 | Audience        | Parameters      | Result                                                                             |
| ----------------------- | --------------- | --------------- | ---------------------------------------------------------------------------------- |
| `/ticket close`         | Member or staff | None            | Closes the current Ticket                                                          |
| `/ticket request-close` | Member or staff | None            | Asks the opener to confirm closure                                                 |
| `/ticket claim`         | Staff           | None            | Assigns the Ticket to the staff member                                             |
| `/ticket history`       | Staff           | Optional `user` | Shows previous Tickets for the selected member, or the current opener when omitted |
| `/ticket add-user`      | Staff           | `user`          | Grants a Guild member access to the current Ticket                                 |
| `/ticket remove-user`   | Staff           | `user`          | Revokes access previously granted to an added participant                          |

## Events and Event Teams

Events require a paid plan. Participant actions are private; Event Team IDs are shown by `/event manage` and `/event list-teams`. Teams are managed manually by organizers in the dashboard.

| Command              | Result                                             |
| -------------------- | -------------------------------------------------- |
| `/event manage`      | Opens the current private Event management view    |
| `/event list-teams`  | Lists Event Teams, openings, and readiness         |
| `/event view-team`   | Shows one Event Team roster                        |
| `/event leave`       | Withdraws from the Event                           |
| `/event leave-team`  | Leaves the Event Team but keeps the Event Signup   |
| `/event create-team` | Creates an Event Team in the selected Signup Group |

## Player Count

These commands require server-management access. Player Count requires a paid plan.

| Command               | Parameters                                                                                                               | Result                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| `/playercount add`    | `name`, `steam_host`; optional `steam_port`, `channel`, `alert_channel`, `refresh_interval_minutes`, `failure_threshold` | Adds a Steam-query server      |
| `/playercount remove` | `name`                                                                                                                   | Removes a tracked server       |
| `/playercount list`   | None                                                                                                                     | Lists configured servers       |
| `/playercount show`   | None                                                                                                                     | Shows the latest player counts |

The query port must be between `1` and `65535`. Refresh intervals can be `5` to `60` minutes. The failure threshold can be `1` to `20` consecutive failed checks.

## Player Link

Member-facing `request` commands post a link button in the current channel. Lookup, manual-link, count, setup, panel, and role-sync commands are staff tools.

### Steam

| Command                  | Parameters                                                             |
| ------------------------ | ---------------------------------------------------------------------- |
| `/steamlink request`     | None                                                                   |
| `/steamlink whois`       | Optional `user` or `steamid`                                           |
| `/steamlink manual-link` | `user`, `steamid`                                                      |
| `/steamlink unlink`      | Optional `user`; optional `steamid` when the member has multiple links |
| `/steamlink linkedcount` | None                                                                   |

Steam IDs must be 17-digit SteamID64 values.

### Xbox

| Command                 | Parameters                                                          |
| ----------------------- | ------------------------------------------------------------------- |
| `/xboxlink request`     | None                                                                |
| `/xboxlink whois`       | Optional `user` or `xuid`                                           |
| `/xboxlink manual-link` | `user`, `xuid`                                                      |
| `/xboxlink unlink`      | Optional `user`; optional `xuid` when the member has multiple links |
| `/xboxlink linkedcount` | None                                                                |

## Evidence Vault

These actions require Guild Administrator, **Manage Guild**, or a configured Evidence Vault access role.

| Command or action        | Parameters                                                        | Result                                                                          |
| ------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Apps → Hide Evidence** | Select a Discord message                                          | Stores the message, deletes the original when possible, and posts a placeholder |
| `/evidence-vault search` | At least one of `user`, `source_text`, or configured field values | Searches records in the current Guild                                           |
| `/evidence-vault amend`  | `record_id`, `action`, `identifier`                               | Adds or removes a subject identifier                                            |

## WARDOGS

Replies are visible only to the member who ran the command. WARDOGS Server List supplies the
game-wide Gold Exchange price.

| Command               | Parameters                           | Result                                                                         |
| --------------------- | ------------------------------------ | ------------------------------------------------------------------------------ |
| `/wardogs gold`       | None                                 | Shows the latest UTC cash price per gold bar and recent daily history          |
| `/wardogs gold-daily` | Optional `channel` or `off` (admins) | Shows, sets, or disables the server's daily Gold Exchange announcement channel |

In the dashboard, open **Integrations → WARDOGS Gold** to configure daily posts (price summary,
price and history, text bar chart, or **Price and chart image** — requires **Attach Files** in the
target channel, falling back to text otherwise) and an optional voice channel name template using
`{price}`, `{change}`, and `{date}`.

## Common Problems

- **Command is missing:** Confirm the feature is enabled and the bot commands have been synced for the server.
- **Missing access:** Use the required staff role or Discord permission.
- **Role cannot be assigned:** Move HAF Bot above the target role and grant **Manage Roles**.
- **Invalid Timed Role duration:** Use a single hours, weeks, or months value such as `12h`, `2w`, or `1m`.
- **Ticket command fails:** Run it inside an active HAF Ticket channel.
- **Lookup returns nothing:** Check the identifier format and confirm the member is linked in the current Discord server.
