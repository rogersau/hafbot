<script setup>
import DefaultTheme from "vitepress/theme";
const { Layout } = DefaultTheme;
</script>

<template>
  <Layout>
    <template #home-hero-info-before>
      <p class="haf-eyebrow">
        <span class="haf-eyebrow-dot" aria-hidden="true"></span>BUILT FOR DISCORD GAMING COMMUNITIES
      </p>
    </template>
    <template #layout-bottom>
      <footer class="haf-footer">
        <div class="haf-footer-shell">
          <a class="haf-footer-brand" href="https://hafbot.xyz" aria-label="HAF Bot home">
            <img src="/logo.png" alt="" width="30" height="30" />
            <span>HAF BOT</span>
            <small>· HELPFUL AS F**K</small>
          </a>
          <nav class="haf-footer-links" aria-label="Footer navigation">
            <a href="https://hafbot.xyz">Home</a>
            <a href="https://hafbot.xyz/changelog">What's New</a>
            <a href="/self-hosting">Self-host</a>
            <a href="https://hafbot.xyz/terms">Terms</a>
            <a href="https://hafbot.xyz/privacy">Privacy</a>
            <a href="https://hafbot.xyz/admin">Dashboard</a>
          </nav>
        </div>
      </footer>
    </template>
  </Layout>
</template>

<style>
/* Canonical landing .site-footer treatment (design.md) */
.haf-footer {
  border-top: 1px solid #202837;
  color: var(--haf-ops-faint);
  background: #080b12d9;
}
.haf-footer-shell {
  width: min(1160px, calc(100% - 48px));
  min-height: 92px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-inline: auto;
  padding-block: 18px;
  font: 600 11px var(--haf-font-display);
  letter-spacing: 0.06em;
}
.haf-footer-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: #c3cad8;
  text-decoration: none;
}
.haf-footer-brand img {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: contain;
}
.haf-footer-brand small {
  color: var(--haf-ops-faint);
  font-size: 10px;
  letter-spacing: 0.12em;
}
.haf-footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 24px;
}
.haf-footer-links a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: inherit;
  text-decoration: none;
  transition: color 0.15s;
}
.haf-footer-links a:hover {
  color: #f4f6fb;
}
@media (max-width: 700px) {
  .haf-footer-shell {
    width: min(1160px, calc(100% - 30px));
    min-height: 120px;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
  }
  .haf-footer-brand {
    min-height: 44px;
  }
  .haf-footer-links {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 12px;
  }
}
</style>
