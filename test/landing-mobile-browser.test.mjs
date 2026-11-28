import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "@playwright/test";
import { serveLanding } from "../scripts/admin-qa/server.mjs";

test("mobile landing keeps pricing and the primary action reachable with usable navigation targets", async (t) => {
  const prices = [
    ["premium", "monthly", 499],
    ["premium", "yearly", 4500],
    ["premium_plus", "monthly", 899],
    ["premium_plus", "yearly", 8000],
  ].map(([plan, frequency, unitAmount]) => {
    const decimalAmount = (unitAmount / 100).toFixed(2);
    return {
      plan,
      frequency,
      unitAmount,
      currency: "aud",
      decimalAmount,
      formattedAmount: `$${decimalAmount}`,
    };
  });
  const server = await serveLanding({ prices });
  const { origin } = server;
  let browser;
  try {
    browser = await chromium.launch();
    for (const reducedMotion of ["no-preference", "reduce"]) {
      for (const width of [320, 375, 390]) {
        const viewport = { width, height: 667 };
        const page = await browser.newPage({ viewport, reducedMotion });
        page.setDefaultTimeout(5_000);
        const browserErrors = [];
        page.on("pageerror", (error) => browserErrors.push(error.message));
        await page.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
        );
        try {
          await openLanding(page, origin);

          const dimensions = await page.evaluate(() => ({
            documentWidth: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
            planTop: Math.round(document.querySelector("#plans").getBoundingClientRect().top),
            firstPlanTop: Math.round(
              document.querySelector(".plan-grid article").getBoundingClientRect().top,
            ),
            heroHeight: Math.round(document.querySelector(".hero").getBoundingClientRect().height),
          }));
          assert.equal(dimensions.documentWidth, width, "page has horizontal overflow");

          const links = await page.locator(".site-nav a, .site-footer a").evaluateAll((items) =>
            items.map((link) => {
              const { left, right, width, height } = link.getBoundingClientRect();
              return {
                name: link.getAttribute("aria-label") || link.textContent.trim(),
                left,
                right,
                width,
                height,
                fontSize: Number.parseFloat(getComputedStyle(link).fontSize),
              };
            }),
          );
          for (const link of links) {
            assert.ok(link.width >= 44 && link.height >= 44, `${link.name} is too small to tap`);
            assert.ok(link.fontSize >= 13, `${link.name} text is too small`);
            assert.ok(link.left >= 0 && link.right <= width, `${link.name} goes off screen`);
          }

          assert.ok(await page.getByText("Sample server preview").isVisible());
          const primary = await page.locator(".hero .button-primary").evaluate((link) => {
            const { left, width, top, height, bottom } = link.getBoundingClientRect();
            const hit = document.elementFromPoint(left + width / 2, top + height / 2);
            return { top: Math.round(top), bottom, acceptsTap: link.contains(hit) };
          });
          assert.ok(primary.top >= 0 && primary.bottom <= viewport.height);
          assert.ok(primary.acceptsTap, "hero action is obscured");

          const navigation = page.getByRole("navigation", { name: "Main navigation" });
          await navigation.getByRole("link", { name: "HAF Bot home" }).focus();
          await page.keyboard.press("Tab");
          const pricing = navigation.locator('a[href="#plans"]');
          assert.equal(await pricing.evaluate((link) => link === document.activeElement), true);
          assert.notEqual(
            await pricing.evaluate((link) => getComputedStyle(link).outlineStyle),
            "none",
          );
          await page.keyboard.press("Enter");
          await page.waitForFunction(() => {
            const heading = document.querySelector("#plans-title").getBoundingClientRect();
            return location.hash === "#plans" && heading.top >= 0 && heading.bottom <= innerHeight;
          });
          t.diagnostic(
            `${width}px (${reducedMotion}): ${JSON.stringify({ ...dimensions, primaryTop: primary.top })}`,
          );
          if (width === 375 && reducedMotion === "reduce") {
            await checkFirstUse(page, origin);
          }
          assert.deepEqual(browserErrors, [], "built landing page should load without errors");
        } catch (error) {
          if (browserErrors.length) {
            throw new Error(`${error.message}\nBrowser errors: ${browserErrors.join("; ")}`, {
              cause: error,
            });
          }
          throw error;
        } finally {
          await page.close();
        }
      }
    }
    const noScript = await browser.newPage({ javaScriptEnabled: false });
    try {
      await openLanding(noScript, origin);
      assert.equal(
        await noScript.getByRole("group", { name: "Billing frequency" }).isVisible(),
        false,
      );
      for (const [plan, name] of [
        ["premium", "Premium monthly: $4.99 AUD"],
        ["premium_plus", "Premium Plus monthly: $8.99 AUD"],
      ]) {
        const link = noScript.getByRole("link", { name, exact: true });
        assert.equal(await link.isVisible(), true);
        assert.equal(
          await link.getAttribute("href"),
          `/admin/billing?plan=${plan}&frequency=monthly`,
        );
      }
    } finally {
      await noScript.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

async function openLanding(page, origin) {
  const response = await page.goto(origin);
  assert.equal(response?.status(), 200, "the built landing route should respond successfully");
  await page.locator(".hero h1").waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function checkFirstUse(page, origin) {
  await openLanding(page, origin);
  const billing = page.getByRole("group", { name: "Billing frequency" });
  const yearly = billing.getByRole("button", { name: "Yearly (Save up to 26%)", exact: true });
  const monthly = billing.getByRole("button", { name: "Monthly", exact: true });
  const currency = page.getByRole("combobox", { name: "Show prices in" });
  assert.equal(await currency.inputValue(), "AUD");
  const paidPrices = page.locator(".plan-grid article:not(:first-child) .plan-price");
  const checkBilling = async (button, frequency, prices) => {
    await page.waitForFunction(
      ({ name }) =>
        [...document.querySelectorAll('.billing-period button[aria-pressed="true"]')].some(
          (item) => item.textContent.trim() === name,
        ),
      { name: (await button.innerText()).trim() },
    );
    assert.deepEqual(await paidPrices.allTextContents(), prices);
    for (const [name, plan] of [
      ["Choose Premium", "premium"],
      ["Choose Premium Plus", "premium_plus"],
    ]) {
      assert.equal(
        await page.getByRole("link", { name, exact: true }).getAttribute("href"),
        `/admin/billing?plan=${plan}&frequency=${frequency}`,
      );
    }
  };
  await checkBilling(yearly, "yearly", ["$45.00AUD / year", "$80.00AUD / year"]);
  await monthly.focus();
  await page.keyboard.press("Enter");
  await checkBilling(monthly, "monthly", ["$4.99AUD / month", "$8.99AUD / month"]);
  await yearly.click();
  await checkBilling(yearly, "yearly", ["$45.00AUD / year", "$80.00AUD / year"]);

  const goal = page.locator(".goals details").nth(3);
  assert.equal(await goal.getAttribute("open"), null);
  await goal.locator("summary").click();
  assert.doesNotMatch(await goal.innerText(), /WARDOGS/i);
  assert.equal(
    await goal.getByRole("link", { name: "Game Server Integrations" }).getAttribute("href"),
    "https://docs.hafbot.xyz/#game-server-integrations",
  );

  const faq = page.locator("#faq details").nth(2);
  assert.equal(await faq.getAttribute("open"), null);
  await faq.getByText("Can I test HAF before adding it to my live server?").click();
  const testServer = faq.getByRole("link", { name: "Add HAF to your test server" });
  assert.equal(await testServer.getAttribute("href"), "/install");
  assert.doesNotMatch(await faq.innerText(), /\[[^\]]+\]/);

  const openChannels = page.getByRole("button", { name: "Open channel list" });
  assert.match(await openChannels.innerText(), /Channel list/);
  await openChannels.click();
  assert.equal(await page.getByRole("tab").count(), 6);
  await page.keyboard.press("ArrowDown");
  const welcome = page.getByRole("tab", { name: "# welcome" });
  assert.equal(await welcome.evaluate((tab) => tab === document.activeElement), true);
  await page.keyboard.press("Escape");
  assert.equal(await openChannels.evaluate((button) => button === document.activeElement), true);
  const preview = page.getByRole("tabpanel");
  assert.match(
    (await preview.innerText()).replace(/\s+/g, " "),
    /When they hit Verify, HAF gives them the role you picked/,
  );
  assert.equal(
    await preview.getByRole("link").getAttribute("href"),
    "https://docs.hafbot.xyz/features/member-verification#verification-methods",
  );
}
