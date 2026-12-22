import type { SelfHostedSite } from "../runtime/self-hosted-site";

const DISCORD_INVITE = "https://discord.gg/HpRPkdm6dv";

const LEGAL_STYLES = `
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
  --font-body: "DM Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
html, body { min-height: 100%; }
body {
  font-family: var(--font-body);
  background:
    radial-gradient(circle at 72% -18%, rgb(114 137 251 / 0.16), transparent 34rem),
    linear-gradient(105deg, #070b12 8%, #0a101d 56%, #080c15 100%);
  background-attachment: fixed;
  color: var(--muted);
  line-height: 1.7;
  margin: 0;
  text-rendering: optimizeLegibility;
}
::selection { color: #0b1019; background: var(--accent); }
a { color: var(--accent); text-decoration: none; text-underline-offset: 3px; }
a:hover { color: #dce1ff; text-decoration: underline; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
.skip-link { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.skip-link:focus { position: fixed; inset: 0.75rem auto auto 0.75rem; z-index: 60; width: auto; height: auto; clip-path: none; border: 1px solid var(--accent); border-radius: 8px; padding: 0.75rem 1rem; background: #0d131e; color: var(--ink); font-weight: 600; text-decoration: none; }
header { position: sticky; top: 0; z-index: 50; background: #090d15c9; border-bottom: 1px solid #20283766; -webkit-backdrop-filter: blur(14px) saturate(1.3); backdrop-filter: blur(14px) saturate(1.3); }
.header-inner { width: min(1160px, calc(100% - 48px)); min-height: 78px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.brand-wrap { display: inline-flex; align-items: center; gap: 11px; text-decoration: none; color: #f5f6fa; }
.brand-wrap img { width: 38px; height: 38px; border-radius: 50%; object-fit: contain; transition: rotate 0.5s cubic-bezier(0.2, 0.7, 0.2, 1); }
.brand-wrap:hover { text-decoration: none; }
.brand-wrap:hover img { rotate: -8deg; }
.brand-text { display: flex; flex-direction: column; line-height: 1.15; }
.brand-name { font: 700 15px var(--font-display); letter-spacing: 0.04em; text-transform: uppercase; color: #f5f6fa; }
.brand-eyebrow { font: 600 10px var(--font-display); text-transform: uppercase; letter-spacing: 0.14em; color: var(--faint); }
nav { display: flex; align-items: center; gap: 1.5rem; font: 600 12px var(--font-display); letter-spacing: 0.03em; }
nav a { display: inline-flex; align-items: center; min-height: 44px; color: #bdc4d1; }
nav a:hover { color: #f3f5fa; text-decoration: none; }
main { max-width: 65ch; margin: 0 auto; padding: 3.5rem 1.5rem 5rem; }
main a { text-decoration: underline; overflow-wrap: anywhere; }
.eyebrow { margin: 0 0 0.75rem; color: var(--eyebrow); font: 700 10.5px var(--font-display); letter-spacing: 0.14em; text-transform: uppercase; }
h1 { font: 800 italic clamp(2rem, 4.5vw, 2.75rem)/1.02 var(--font-display); color: var(--ink); margin: 0 0 0.65rem; letter-spacing: -0.035em; text-transform: uppercase; text-shadow: 0 0 24px rgb(114 137 251 / 0.16); text-wrap: balance; }
.subtitle { font: 600 12px var(--font-display); letter-spacing: 0.05em; color: var(--faint); margin: 0 0 2.25rem; }
h2 { font: 700 1.2rem/1.3 var(--font-display); margin-top: 2.5rem; margin-bottom: 0.75rem; color: var(--ink); letter-spacing: -0.01em; padding-top: 1.25rem; border-top: 1px solid var(--line-soft); }
p { margin: 0.75rem 0; text-wrap: pretty; }
ul { margin: 0.5rem 0; padding-left: 1.25rem; color: var(--muted); }
li { margin: 0.35rem 0; }
strong { color: var(--ink); }
code { padding: 2px 6px; border: 1px solid rgb(114 137 251 / 0.22); border-radius: 6px; background: rgb(114 137 251 / 0.1); color: #cdd5ff; font-size: 0.875em; }
hr { border: 0; border-top: 1px solid var(--line-soft); margin: 2.5rem 0; }
.callout { background: var(--surface); border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 10px; padding: 1rem 1.25rem; margin: 1.5rem 0; }
footer { border-top: 1px solid #202837; background: #080b12d9; padding: 1.5rem 0; }
.footer-inner { width: min(1160px, calc(100% - 48px)); margin: 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 1rem; font: 600 11px var(--font-display); letter-spacing: 0.05em; color: var(--faint); }
.footer-brand { display: inline-flex; align-items: center; gap: 10px; color: #c3cad8; text-decoration: none; }
.footer-brand img { width: 30px; height: 30px; border-radius: 50%; object-fit: contain; }
.footer-brand small { color: var(--faint); font-size: 10px; letter-spacing: 0.12em; }
.footer-links { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.5rem; }
.footer-links a { display: inline-flex; align-items: center; min-height: 44px; color: #bdc4d1; }
.footer-links a:hover { color: #f4f6fb; text-decoration: none; }
@media (min-width: 640px) { .footer-inner { flex-direction: row; } }
@media (max-width: 639px) { .header-inner, .footer-inner { width: min(1160px, calc(100% - 30px)); } .header-inner { align-items: flex-start; flex-direction: column; padding-block: 0.75rem; } nav, .footer-links { flex-wrap: wrap; gap: 0.25rem 1rem; } }
@media (prefers-reduced-motion: reduce) { .brand-wrap img { transition: none; } }
`;

function legalHead(
  title: "Terms of Service" | "Privacy Policy",
  publicUrl = "https://hafbot.xyz",
  descriptionOverride?: string,
): string {
  const privacy = title === "Privacy Policy";
  const url = new URL(privacy ? "/privacy" : "/terms", publicUrl).href;
  const description =
    descriptionOverride ??
    (privacy
      ? "How HAF Bot handles Discord and platform-link data, support transcripts, evidence, analytics and privacy requests."
      : "HAF Bot service terms for Discord community administrators, including paid features, responsibilities, limitations and support.");
  return `<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} - HAF Bot</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title} - HAF Bot">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${new URL("/banner.png", publicUrl).href}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/x-icon" href="/favicon.ico" />
<style>${LEGAL_STYLES}</style>
</head>`;
}

function legalHeader(crossLink: { href: string; label: string }): string {
  return `<a class="skip-link" href="#main-content">Skip to main content</a>
<header>
  <div class="header-inner">
    <a href="/" class="brand-wrap" aria-label="HAF Bot home">
      <img src="/logo.png" alt="" width="38" height="38" />
      <span class="brand-text">
        <span class="brand-name">HAF BOT</span>
        <span class="brand-eyebrow">Helpful as F**K</span>
      </span>
    </a>
    <nav aria-label="Main navigation">
      <a href="/">Home</a>
      <a href="/admin">Dashboard</a>
      <a href="${crossLink.href}">${crossLink.label}</a>
    </nav>
  </div>
</header>`;
}

const LEGAL_FOOTER = `<footer>
  <div class="footer-inner">
    <a href="/" class="footer-brand" aria-label="HAF Bot home">
      <img src="/logo.png" alt="" width="30" height="30" />
      <span>HAF BOT</span>
      <small>· HELPFUL AS F**K</small>
    </a>
    <div class="footer-links">
      <a href="/terms">Terms of Service</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/admin">Admin Dashboard</a>
    </div>
  </div>
</footer>`;

export const TERMS_OF_SERVICE_HTML = `<!DOCTYPE html>
<html lang="en">
${legalHead("Terms of Service")}
<body>
${legalHeader({ href: "/privacy", label: "Privacy Policy" })}
<main id="main-content" tabindex="-1">
<h1>Terms of Service</h1>
<p class="subtitle">Last updated: July 30, 2026</p>

<h2>1. Acceptance of Terms</h2>
<p>By inviting or using HAF Bot ("Helpful as F**K", the "Bot"), you agree to be bound by these Terms of Service. If you do not agree, you may not use the Bot.</p>

<h2>2. Description of Service</h2>
<p>The Bot is a community Discord management system that provides the following features, configurable per server (guild):</p>
<ul>
  <li><strong>Reaction Rules</strong> — blocklist of forbidden emoji and per-user reaction limits, enforced automatically.</li>
  <li><strong>Image Rules</strong> — classification of image attachments against a guild-defined topic, with auto-deletion, a staff review queue, and dry-run tuning.</li>
  <li><strong>LFG</strong> — a looking-for-group noticeboard with auto-expiring posts, renewals, notification roles, and optional poster approval.</li>
  <li><strong>Marketplace</strong> — a member-authored trade offer board with have/want listings.</li>
  <li><strong>Tickets</strong> — private support channels with ticket panels, transcripts, and AI transcript summaries.</li>
  <li><strong>Timed Roles</strong> — time-limited role assignments that expire automatically.</li>
  <li><strong>Evidence Vault</strong> — auditable storage for sensitive staff evidence with restricted access.</li>
  <li><strong>Player Link</strong> — linking of Discord accounts to Steam and Xbox identities, with optional Steam game-ownership checks.</li>
  <li><strong>Player Count</strong> — live game server player counts mirrored into Discord voice channel names via the Steam Web API.</li>
  <li><strong>Webhooks</strong> — inbound webhook proxying with routing and payload rules.</li>
  <li><strong>Guild Audit Log</strong> — a guild-wide audit destination for HAF workflows and Discord events.</li>
</ul>
<p>The Bot also provides an admin dashboard for guild configuration. Platform operator actions are restricted to the configured private Admin Discord guild.</p>

<h2>3. User Obligations</h2>
<p>You must comply with the Discord Terms of Service and Community Guidelines. You must have the necessary permissions (Administrator or Manage Guild, unless otherwise indicated) in any Discord server where you add or configure the Bot. You are responsible for the content your members post and for configuring the Bot's features in accordance with applicable law and your community's rules.</p>

<h2>4. Prohibited Uses</h2>
<p>You may not use the Bot to harass, abuse, or violate the rights of others. You may not attempt to exploit, reverse-engineer, or interfere with the Bot's operation. The Evidence Vault and other moderation features must not be used to store or distribute unlawful content.</p>

<h2>5. Paid Features and Billing</h2>
<p>Some features are gated behind paid plans. Payments are processed by Stripe; HAF does not store complete payment-card details. Billing projects each assigned Guild's effective Free, Premium, or Premium Plus plan. Access may enter a time-limited Grace state after a payment failure and can be restricted or ended under the subscription terms shown in Billing.</p>

<h2>6. Intellectual Property</h2>
<p>The Bot's source code is provided under the MIT open-source license. All rights not expressly granted are reserved. Discord and Steam are trademarks of their respective owners and are not affiliated with this project.</p>

<h2>7. Termination</h2>
<p>We reserve the right to disable or restrict access to the Bot for any server or user at our sole discretion, without prior notice. You may stop using the Bot and remove it from your server at any time.</p>

<h2>8. Disclaimer of Warranties</h2>
<p>The Bot is provided "as is" without warranties of any kind. We do not guarantee uninterrupted or error-free service. Automated moderation (including Image Rules classification) may produce false positives or false negatives and is an aid to, not a replacement for, human judgment.</p>

<h2>9. Limitation of Liability</h2>
<p>To the maximum extent permitted by law, we shall not be liable for any indirect, incidental, or consequential damages arising from the use of the Bot.</p>

<h2>10. Changes to Terms</h2>
<p>We may update these Terms at any time. Continued use of the Bot after changes constitutes acceptance of the revised Terms.</p>

<h2>11. Contact</h2>
<p>For questions about these Terms, please join our <a href="${DISCORD_INVITE}">support server</a>.</p>
</main>
${LEGAL_FOOTER}
</body>
</html>`;

export const PRIVACY_POLICY_HTML = `<!DOCTYPE html>
<html lang="en">
${legalHead("Privacy Policy")}
<body>
${legalHeader({ href: "/terms", label: "Terms of Service" })}
<main id="main-content" tabindex="-1">
<h1>Privacy Policy</h1>
<p class="subtitle">Last updated: November 10, 2026</p>

<h2>1. Introduction</h2>
<p>This Privacy Policy explains how HAF Bot ("Helpful as F**K", the "Bot", "we", "us", "our") collects, uses, and protects information. "We" and "us" refer to the HAF Bot operator, who is the data controller for information processed by the Bot.</p>

<h2>2. Information We Collect</h2>
<p>We collect and process the following categories of data, which are necessary to operate the Bot:</p>
<ul>
  <li><strong>Discord identifiers</strong> — user IDs, guild IDs, channel IDs, role IDs, and message IDs, used to apply configuration and enforce rules.</li>
  <li><strong>Discord profile data</strong> — when you sign in to the admin dashboard with Discord, we receive your display name, email address, and avatar URL (via Discord OAuth with the <code>identify</code>, <code>email</code>, and <code>guilds</code> scopes).</li>
  <li><strong>Authentication and session data</strong> — OAuth access and refresh tokens, session tokens, IP address, and user agent, stored to keep you signed in.</li>
  <li><strong>User-generated content</strong> — LFG posts, marketplace listings, and the answers and messages your members post in tickets.</li>
  <li><strong>Ticket transcripts</strong> — the full message content and attachments from a ticket channel, rendered as an HTML transcript and archived (including attachments) in configured private object storage when a ticket is closed.</li>
  <li><strong>Evidence Vault records</strong> — when staff hide a message, the Bot stores the source message text, extracted links, attached images (archived in R2), author and hider identifiers, and any inferred subject identifiers (Discord, Steam, Xbox, PlayStation, or CfTools IDs).</li>
  <li><strong>Platform link data</strong> — SteamID64 (via Steam OpenID) and Xbox gamertag/XUID (via Microsoft OAuth). For Steam links, optional game ownership data (game names and playtime) may also be stored.</li>
  <li><strong>Image Rules metadata</strong> — confidence scores and the Discord CDN URL for classified images. Image files themselves are not stored by Image Rules; only the Discord-hosted URL is retained.</li>
  <li><strong>Configuration data</strong> — the settings you submit through the admin dashboard for each feature.</li>
  <li><strong>Product analytics</strong> — cookieless public page views and pseudonymous Guild-level setup and feature outcomes. Public events may include a canonical page path, referrer domain, allowlisted campaign values, coarse device and browser family, and country. Guild events use an HMAC-derived identifier and never include Discord content or raw Discord identifiers.</li>
</ul>

<h2>3. How We Use Your Information</h2>
<p>We use this information to operate and provide the Bot's features, authenticate administrators, enforce guild rules, generate transcripts, link external platform identities, display live game server stats, and understand aggregate product adoption and friction. We do not use your information for advertising.</p>

<h2>4. Data Sharing and Sub-Processors</h2>
<p>We do not sell your data. To provide the Bot's features, information is shared with the following third parties:</p>
<ul>
  <li><strong>Discord</strong> — via the Discord API and Gateway, as required for all bot functionality.</li>
  <li><strong>Steam / Valve</strong> — via Steam OpenID (to verify SteamID64 ownership) and the Steam Web API (for player counts, optional game ownership checks, and ban lookups).</li>
  <li><strong>Microsoft / Xbox Live</strong> — via OAuth and Xbox Live APIs, to verify and resolve Xbox identities when a member links an Xbox account.</li>
  <li><strong>AI classifier service</strong> — when Image Rules is enabled, the Discord CDN URL of an image is sent to the operator-configured classifier endpoint. The image file itself is not uploaded by the Bot; the CDN URL is sent for classification.</li>
  <li><strong>AI transcript summarizer</strong> — when AI Transcript Summary is enabled, the text of a closed ticket's transcript is sent to the operator-configured summarizer endpoint to produce a short summary.</li>
  <li><strong>Sentry</strong> — if the operator has enabled error tracking, error reports may include request metadata such as IP addresses or user identifiers.</li>
  <li><strong>PostHog</strong> — managed product analytics receives only the bounded cookieless and pseudonymous events described above. Autocapture, session replay, surveys, and person profiles are disabled. Processing occurs in the explicitly selected PostHog region.</li>
  <li><strong>Google Fonts</strong> — the admin dashboard and landing page load the Oxanium font in your browser, which sends your IP address and user agent to Google. This is a browser-side request and no Bot data is transmitted.</li>
</ul>
<p>Steam and Xbox are third-party services with their own privacy policies; linking an account is subject to those services' terms.</p>

<h2>5. Data Retention</h2>
<p>Feature configuration and platform link records are retained until you delete them through the admin dashboard or remove the Bot from your guild. Pending (uncompleted) platform links expire automatically. Timed role assignments expire on schedule.</p>
<div class="callout">
  <p>Ticket transcript links expire automatically after <strong>30 days</strong>. The archived transcript and its attachments are automatically deleted from R2 after <strong>365 days</strong>. Evidence Vault records are not automatically deleted and must be removed manually by an administrator or via a request to our support server.</p>
</div>
<p>We do not currently offer an automated account-wide data export or erasure endpoint. To request access, correction, or deletion of your data, please contact us through the support server (see Contact below).</p>
<p>Product analytics events expire after <strong>13 months</strong>. A Guild administrator may disable future Guild product analytics using the <strong>Share anonymous product usage</strong> setting. Earlier analytics deletion may be requested through the same support privacy-request process.</p>

<h2>6. Security</h2>
<p>We take reasonable measures to protect your data, including signed session cookies and restricted access controls for the Evidence Vault. However, no internet transmission or storage is entirely secure, and we cannot guarantee absolute security. Discord bot tokens are supplied through operator-controlled environment configuration.</p>

<h2>7. Your Rights</h2>
<p>Depending on your jurisdiction, you may have the right to access, rectify, or request deletion of your personal data. Because the Bot does not provide a self-service erasure endpoint, please exercise these rights by joining our <a href="${DISCORD_INVITE}">support server</a> and contacting staff. We will respond within a reasonable timeframe.</p>

<h2>8. Cookies</h2>
<p>The admin dashboard uses essential session cookies to maintain your login state: an HMAC-signed operator session cookie and Better Auth session cookies. These cookies are HTTP-only and used solely for authentication. Product analytics sets no cookies, uses no browser storage or fingerprinting, and honors Global Privacy Control and Do Not Track for browser-originated events. No advertising or tracking cookies are set by the Bot. The Google Fonts request made by your browser may set its own cache headers, but the Bot does not control these.</p>

<h2>9. International Data Transfers</h2>
<p>The operator selects the Bot's hosting and storage regions. PostHog analytics is processed in the region selected by the operator. Data may be processed and stored in countries other than your own. By using the Bot, you consent to these transfers in accordance with this Privacy Policy.</p>

<h2>10. Children's Privacy</h2>
<p>Discord requires users to be at least 13 years old (or the minimum age required in their country). The Bot is not directed at children and does not knowingly collect data from anyone under that age.</p>

<h2>11. Changes to This Policy</h2>
<p>We may update this Privacy Policy from time to time. We encourage you to review it periodically. Continued use of the Bot after changes constitutes acceptance of the revised policy.</p>

<h2>12. Contact</h2>
<p>If you have any questions about this Privacy Policy, please join our <a href="${DISCORD_INVITE}">support server</a>.</p>
</main>
${LEGAL_FOOTER}
</body>
</html>`;

export function renderSelfHostedPolicyUnavailable(
  site: SelfHostedSite,
  policy: "terms" | "privacy",
  requestOrigin: string,
): string {
  const title = policy === "privacy" ? "Privacy Policy" : "Terms of Service";
  const operator = escapeSelfHostedText(site.operatorName);
  const support = site.supportUrl
    ? `<p><a href="${escapeSelfHostedText(site.supportUrl)}">Contact this installation's operator</a></p>`
    : "<p>Contact this installation's operator or your server administrator for its policies.</p>";
  return `<!DOCTYPE html><html lang="en">
${legalHead(title, site.publicUrl ?? requestOrigin, "This independent installation's operator has not configured this policy.")}
<body>${legalHeader({ href: "/admin", label: "Dashboard" })}
<main id="main-content" tabindex="-1"><h1>${title} unavailable</h1>
<p>This self-hosted HAF Bot installation is managed by <strong>${operator}</strong>.</p>
<p>Its operator has not configured this policy. The hosted HAF service's policies do not describe this installation.</p>
${support}</main>${LEGAL_FOOTER}</body></html>`;
}

function escapeSelfHostedText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
