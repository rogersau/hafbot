import changelog from "../../changelog.json";
import { SUPPORT_DISCORD_URL } from "./community";
import { MAIN_CONTENT_ID, SkipLink } from "../accessibility/skip-link";

const CHANGE_GROUPS = [
  ["new", "New"],
  ["improved", "Improved"],
  ["fixed", "Fixed"],
] as const;

const RELEASE_DATE = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function ChangelogPage() {
  return (
    <div className="landing-page changelog-page">
      <SkipLink />
      <header className="site-header">
        <nav className="landing-shell site-nav" aria-label="Main navigation">
          <a className="brand" href="/" aria-label="HAF Bot home">
            <img src="/logo.png" alt="" width={42} height={42} />
            <span>HAF BOT</span>
          </a>
          <a className="login-link" href="/">
            Home
          </a>
          <a className="login-link" href="https://docs.hafbot.xyz/">
            Docs
          </a>
          <a className="login-link" href="/changelog" aria-current="page">
            What's New
          </a>
          <a className="login-link" href="/admin">
            Login
          </a>
          <a className="install-link" href="/install?continue=discord">
            Add to Discord <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="changelog-shell">
        <header className="changelog-hero">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true"></span>PRODUCT UPDATES
          </p>
          <h1>What's new in HAF Bot</h1>
          <p className="changelog-intro">
            New features, practical improvements, and important fixes for the gaming communities
            running HAF Bot.
          </p>
          <aside className="changelog-note" aria-label="Release notes context">
            <p>
              Entries describe features at their release date. Check{" "}
              <a href="https://docs.hafbot.xyz/plans">current plans and limits</a> before choosing a
              subscription, or <a href="/changelog.xml">subscribe to the Atom feed</a>.
            </p>
          </aside>
        </header>

        <div className="changelog-releases">
          {changelog.releases.map((release) => (
            <Release key={release.version} release={release} />
          ))}
        </div>
      </main>

      <footer className="site-footer">
        <div className="landing-shell">
          <a className="footer-brand" href="/" aria-label="HAF Bot home">
            <img src="/logo.png" alt="" width={30} height={30} />
            <span>HAF BOT</span>
            <small>· HELPFUL AS F**K</small>
          </a>
          <nav aria-label="Footer navigation">
            <a href="/">Home</a>
            <a href="https://docs.hafbot.xyz/">Docs</a>
            <a href="/changelog.xml">Subscribe to updates</a>
            <a href="https://docs.hafbot.xyz/self-hosting">Self-host</a>
            <a href={SUPPORT_DISCORD_URL}>Support</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Release({ release }: { release: (typeof changelog.releases)[number] }) {
  return (
    <article className="changelog-card" id={`release-${encodeURIComponent(release.version)}`}>
      <div className="changelog-card-header">
        <div>
          <p className="changelog-version">Version {release.version}</p>
          <h2>{release.title}</h2>
        </div>
        <time className="changelog-date" dateTime={release.date}>
          {RELEASE_DATE.format(new Date(`${release.date}T00:00:00Z`))}
        </time>
      </div>
      <p className="changelog-summary">{release.summary}</p>
      <div className="changelog-groups">
        {CHANGE_GROUPS.map(([type, label]) => {
          const changes = release.changes.filter((change) => change.type === type);
          if (changes.length === 0) return null;
          return (
            <section key={type} className="changelog-group">
              <h3>{label}</h3>
              <ul className={`changelog-list changelog-list-${type}`}>
                {changes.map((change, index) => (
                  <li key={index}>{change.text}</li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </article>
  );
}
