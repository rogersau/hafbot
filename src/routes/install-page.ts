import { withFirstWorkflow } from "../first-workflow-intent";
import { readFirstWorkflow } from "../first-workflows";
import { escapeHtml } from "./commerce-branding";

export const DISCORD_INSTALL_CONTINUATION = "discord";

const PERMISSION_GROUPS = [
  {
    outcome: "Publish panels and messages",
    reason: "Post welcome panels, noticeboards, announcements and transcripts.",
    flags: [
      [10n, "View Channels"],
      [11n, "Send Messages"],
      [14n, "Embed Links"],
      [15n, "Attach Files"],
      [16n, "Read Message History"],
      [6n, "Add Reactions"],
    ],
  },
  {
    outcome: "Create support channels and threads",
    reason: "Create and maintain channels for Tickets, or use threads in workflows that need them.",
    flags: [
      [4n, "Manage Channels"],
      [34n, "Manage Threads"],
      [35n, "Create Public Threads"],
      [36n, "Create Private Threads"],
      [38n, "Send Messages in Threads"],
    ],
  },
  {
    outcome: "Assign member roles",
    reason:
      "Grant or remove roles for member verification, player linking and other role workflows.",
    flags: [[28n, "Manage Roles"]],
  },
  {
    outcome: "Run configured moderation",
    reason: "Take the moderation actions you enable, such as removing messages.",
    flags: [
      [13n, "Manage Messages"],
      [1n, "Kick Members"],
      [2n, "Ban Members"],
      [40n, "Timeout Members"],
    ],
  },
  {
    outcome: "Administrator",
    reason: "This permission grants all permissions and bypasses channel restrictions.",
    flags: [[3n, "Administrator"]],
  },
] as const;

function describeRequestedPermissions(value: string): string {
  if (!/^\d{1,20}$/.test(value)) {
    return "<p>Check the final list of requested permissions in Discord before authorising.</p>";
  }
  const permissions = BigInt(value);
  if (permissions === 0n) {
    return "<p>This invite requests no extra permissions for the bot role. Features may need you to grant permissions in Discord after installation.</p>";
  }

  let described = 0n;
  const groups = PERMISSION_GROUPS.flatMap(({ outcome, reason, flags }) => {
    const names = flags.flatMap(([bit, name]) => {
      const flag = 1n << bit;
      if ((permissions & flag) === 0n) return [];
      described |= flag;
      return [name];
    });
    return names.length
      ? [`<li><strong>${outcome}.</strong> ${reason} <span>${names.join(", ")}.</span></li>`]
      : [];
  });
  return `${groups.length ? `<ul class="permission-groups">${groups.join("")}</ul>` : ""}
${permissions !== described ? "<p>Discord will also list additional permissions requested by this invite.</p>" : ""}`;
}

export function renderInstallPage(permissions: string, search: string): string {
  const workflow = readFirstWorkflow(search);
  const workflowDetails = workflow
    ? `<p><strong>${escapeHtml(workflow.feature)}</strong> — ${escapeHtml(workflow.outcome)}</p>
<ul>${workflow.requirements.map((requirement) => `<li>${escapeHtml(requirement)}</li>`).join("")}</ul>`
    : `<p>Start with one workflow. <a href="/#consolidation-title">Browse features and setup guides</a> to see what HAF can do.</p>`;

  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Review Discord permissions — HAF Bot</title>
<link rel="icon" href="/favicon.ico">
<style>
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: dark;
  --ink: oklch(0.97 0.008 255);
  --muted: oklch(0.74 0.02 262);
  --faint: oklch(0.6 0.025 262);
  --accent: #aeb9ff;
  --eyebrow: #92a0ef;
  --line: #313c51;
  --line-soft: #2b3548;
  --surface: #101624;
  --font-display: "Oxanium Variable", "Oxanium", ui-sans-serif, system-ui, sans-serif;
  --font-body: "DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
}
html, body { min-height: 100%; }
body {
  margin: 0;
  color: var(--muted);
  background:
    radial-gradient(circle at 72% -14%, rgb(114 137 251 / 0.16), transparent 34rem),
    linear-gradient(105deg, #070b12 8%, #0a101d 56%, #080c15 100%);
  background-attachment: fixed;
  font: 1rem/1.68 var(--font-body);
  text-rendering: optimizeLegibility;
}
::selection { color: #0b1019; background: var(--accent); }
a { color: var(--accent); text-underline-offset: 3px; }
a:hover { color: #dce1ff; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
.skip-link:not(:focus) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.skip-link:focus { position: fixed; z-index: 60; inset: .75rem auto auto .75rem; padding: .75rem 1rem; border: 1px solid var(--accent); border-radius: 8px; background: #0d131e; color: var(--ink); font-weight: 600; text-decoration: none; }
header { position: sticky; top: 0; z-index: 50; border-bottom: 1px solid #20283766; background: #090d15c9; -webkit-backdrop-filter: blur(14px) saturate(1.3); backdrop-filter: blur(14px) saturate(1.3); }
header nav, main, footer .footer-inner { width: min(65ch, calc(100% - 2rem)); margin-inline: auto; }
header nav { min-height: 68px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem 1.5rem; }
.brand-link { color: #f5f6fa; font: 700 15px var(--font-display); letter-spacing: .04em; text-transform: uppercase; text-decoration: none; }
.nav-links { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem 1.25rem; }
.nav-links a { color: #bdc4d1; font: 600 12px var(--font-display); letter-spacing: .03em; text-decoration: none; }
.nav-links a:hover { color: #f3f5fa; }
header a, .dashboard-link { display: inline-flex; min-height: 44px; align-items: center; }
main { padding-block: 3rem 4.5rem; }
.eyebrow { margin: 0 0 .9rem; color: var(--eyebrow); font: 700 10.5px var(--font-display); letter-spacing: .14em; text-transform: uppercase; }
h1, h2, strong { color: var(--ink); }
h1 { margin: 0 0 1rem; font: 800 italic clamp(1.9rem, 5vw, 2.75rem)/1.02 var(--font-display); letter-spacing: -.035em; text-transform: uppercase; text-shadow: 0 0 24px rgb(114 137 251 / 0.16); text-wrap: balance; }
h2 { margin: 0 0 .6rem; font: 700 1.15rem/1.3 var(--font-display); letter-spacing: -.01em; }
p { margin: .7rem 0; text-wrap: pretty; }
.panel { margin-top: 1.5rem; padding: 1.25rem 1.4rem; border: 1px solid var(--line); border-radius: 12px; background: linear-gradient(180deg, #10172680, transparent 42%), #0d131ee8; box-shadow: inset 0 1px 0 #ffffff08; }
.callout { margin-top: 1.5rem; padding: 1rem 1.25rem; border: 1px solid var(--line-soft); border-left: 3px solid var(--accent); border-radius: 10px; background: var(--surface); }
ul { margin: .65rem 0; padding-inline-start: 1.35rem; }
li + li { margin-top: .5rem; }
.permission-groups span { display: block; margin-top: .15rem; color: var(--accent); font-size: .92rem; }
.actions { margin-top: 2rem; }
.continue { display: inline-flex; min-height: 48px; align-items: center; justify-content: center; gap: .5rem; padding: .8rem 1.35rem; border: 1px solid #7480ff; border-radius: 10px; background: #5865f2; color: #fff; text-decoration: none; font: 700 12px var(--font-display); letter-spacing: .05em; text-transform: uppercase; box-shadow: inset 0 1px 0 #ffffff26, 0 12px 34px -10px #5865f2b3; transition: translate .18s ease, background .2s ease, box-shadow .25s ease; }
.continue:hover { translate: 0 -2px; background: #4752c4; color: #fff; box-shadow: inset 0 1px 0 #ffffff2e, 0 18px 44px -10px #5865f2cc; }
.footer-meta { margin-top: 1.25rem; font-size: .92rem; color: var(--faint); }
footer { border-top: 1px solid #202837; background: #080b12d9; padding-block: 1.5rem; color: var(--faint); font: 600 11px var(--font-display); letter-spacing: .05em; }
footer .footer-inner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem 1.5rem; }
footer a { color: #bdc4d1; text-decoration: none; }
footer a:hover { color: #f4f6fb; }
@media (prefers-reduced-motion: reduce) {
  .continue { transition: none; }
  .continue:hover { translate: none; }
}
</style>
</head>
<body>
<a class="skip-link" href="#main-content">Skip to main content</a>
<header>
  <nav aria-label="Main navigation">
    <a class="brand-link" href="/">HAF Bot home</a>
    <div class="nav-links">
      <a href="https://docs.hafbot.xyz/">Docs</a>
      <a href="/admin">Dashboard</a>
    </div>
  </nav>
</header>
<main id="main-content" tabindex="-1">
<p class="eyebrow">Discord installation</p>
<h1>Review Discord permissions</h1>
<p>This invite adds HAF Bot and its slash commands. On Discord, choose a server where you can add apps and review the requested permissions.</p>
<section class="panel">
<h2>What your first workflow needs</h2>
${workflowDetails}
</section>
<section class="panel">
<h2>What this invitation requests</h2>
<p>The invite can request more than your chosen workflow needs. These permissions support different features, and your server’s roles and channel permissions determine the bot’s actual access.</p>
${describeRequestedPermissions(permissions)}
<p>Place the HAF Bot role above any roles you want it to assign or remove. Check the final permission list in Discord before authorising.</p>
</section>
<aside class="callout">
<h2>What installation does not do</h2>
<p>Adding the bot does not let HAF act as you or read your private DMs with other people. It does not configure features, publish panels, or link external accounts.</p>
</aside>
<p class="actions"><a class="continue" href="/install?continue=${DISCORD_INSTALL_CONTINUATION}" target="_blank" rel="noopener noreferrer">Continue to Discord (opens in a new tab)</a></p>
<p>After adding the bot, return here to <a class="dashboard-link" href="${escapeHtml(withFirstWorkflow("/admin", workflow?.id))}">open dashboard setup</a>. Then configure and test one feature.</p>
<p class="footer-meta"><a href="https://docs.hafbot.xyz/getting-started#before-you-start">HAF setup and feature guide</a> · <a href="https://docs.discord.com/developers/topics/permissions">Discord permission reference</a></p>
</main>
<footer>
  <div class="footer-inner">
    <span>HAF BOT · HELPFUL AS F**K</span>
    <div><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></div>
  </div>
</footer>
</body>
</html>`;
}
