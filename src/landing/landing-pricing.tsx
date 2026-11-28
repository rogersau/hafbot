import { useRef, useState } from "react";
import type { PublicLandingPrice } from "./landing-prices";

type BillingFrequency = PublicLandingPrice["frequency"];
type DisplayCurrency = "AUD" | "USD" | "EUR";
type Conversion = { currency: DisplayCurrency; rate: number };

export function LandingPricing({ prices }: { prices: readonly PublicLandingPrice[] }) {
  const [frequency, setFrequency] = useState<BillingFrequency>("yearly");
  const [currency, setCurrency] = useState<DisplayCurrency>("AUD");
  const [rates, setRates] = useState<{ USD: number; EUR: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const canConvert = prices.length > 0 && prices.every((price) => price.currency === "aud");
  const loadingRates = useRef(false);

  async function changeCurrency(next: DisplayCurrency) {
    setCurrency(next);
    if (next === "AUD" || rates || loadingRates.current) return;
    loadingRates.current = true;
    setFailed(false);
    try {
      const { getLandingExchangeRates } = await import("./landing-prices");
      const value = await getLandingExchangeRates();
      setRates(value);
      setFailed(!value);
    } catch {
      setFailed(true);
    } finally {
      loadingRates.current = false;
    }
  }
  const conversion =
    currency !== "AUD" && rates && canConvert ? { currency, rate: rates[currency] } : null;
  const maxSavings = maximumYearlySavings(prices);
  return (
    <section className="pricing landing-shell" id="plans" aria-labelledby="plans-title">
      <header className="section-heading reveal">
        <div>
          <p className="eyebrow">HOSTED HAF PLANS</p>
          <h2 id="plans-title">Start free. Only pay if your server outgrows it.</h2>
        </div>
        <div className="pricing-summary">
          <p>
            Managed bot, hosting, and web dashboard—assign Premium to one server or cover up to
            three with Premium Plus.
          </p>
          <a href="https://docs.hafbot.xyz/plans">See which features each plan includes ↗</a>
        </div>
      </header>
      <div className="price-controls">
        <div className="billing-period" role="group" aria-label="Billing frequency">
          <button
            type="button"
            aria-pressed={frequency === "monthly"}
            onClick={() => setFrequency("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={frequency === "yearly"}
            onClick={() => setFrequency("yearly")}
          >
            Yearly{maxSavings > 0 ? ` (Save up to ${maxSavings}%)` : ""}
          </button>
        </div>
        {canConvert && (
          <>
            <label>
              Show prices in{" "}
              <select
                value={currency}
                onChange={(event) => void changeCurrency(event.target.value as DisplayCurrency)}
              >
                <option>AUD</option>
                <option>USD</option>
                <option>EUR</option>
              </select>
            </label>
            <span role="status">
              {currency === "AUD"
                ? ""
                : conversion
                  ? `Approximate ${currency} prices. Stripe confirms your exchange rate at checkout.`
                  : failed
                    ? "Exchange rates are unavailable. Showing AUD prices."
                    : "Loading exchange rates. Showing AUD prices."}
            </span>
          </>
        )}
      </div>
      <div className="plan-grid reveal">
        <article>
          <small>FREE</small>
          <h3>Get started</h3>
          <p className="plan-price">
            <strong>$0</strong>
            <span>forever</span>
          </p>
          <ul>
            <li>1 ticket panel &amp; type with standard transcripts</li>
            <li>Up to 100 player links (Steam, Xbox &amp; PS)</li>
            <li>LFG, Marketplace, Suggestions and Timed Roles</li>
            <li>Up to 3 Managed Messages (drafts + live)</li>
            <li>100 MB managed storage</li>
          </ul>
          <a href="/install?continue=discord">Add to Discord</a>
        </article>
        <article className="recommended">
          <b className="recommended-label">RECOMMENDED</b>
          <small>PREMIUM</small>
          <h3>For one growing community</h3>
          <PlanPrice
            price={prices.find(
              (price) => price.plan === "premium" && price.frequency === frequency,
            )}
            conversion={conversion}
          />
          <ul>
            <li>Unlimited ticket panels &amp; types, auto-replies and anonymous reports</li>
            <li>Scheduled Events, Image Rules and Mention Spam Protection</li>
            <li>Live player counts and webhooks</li>
            <li>Unlimited player links and managed messages</li>
            <li>1 GB managed storage</li>
          </ul>
          <a href={`/admin/billing?plan=premium&frequency=${frequency}`}>Choose Premium</a>
        </article>
        <article>
          <small>PREMIUM PLUS</small>
          <h3>Run a bigger network</h3>
          <PlanPrice
            price={prices.find(
              (price) => price.plan === "premium_plus" && price.frequency === frequency,
            )}
            conversion={conversion}
          />
          <ul>
            <li>Paid features for up to 3 assigned Discord servers</li>
            <li>Same per-server features as Premium</li>
            <li>1 shared white-label bot name and brand</li>
            <li>1 GB managed storage per assigned server</li>
          </ul>
          <a href={`/admin/billing?plan=premium_plus&frequency=${frequency}`}>
            Choose Premium Plus
          </a>
        </article>
      </div>
      <noscript>
        <div className="monthly-fallback">
          {prices
            .filter((price) => price.frequency === "monthly")
            .map((price) => (
              <a key={price.plan} href={`/admin/billing?plan=${price.plan}&frequency=monthly`}>
                {price.plan === "premium" ? "Premium" : "Premium Plus"} monthly:{" "}
                {price.formattedAmount} {price.currency.toUpperCase()}
              </a>
            ))}
        </div>
      </noscript>
      <p className="pricing-note">
        Billed via Stripe in local currency where available (base prices in AUD). Normal Discord API
        and fair-use limits apply. <a href="/terms">See Terms</a>.
      </p>
      <aside className="community-proof" aria-labelledby="open-source-title">
        <h3 id="open-source-title">Open source &amp; self-hostable</h3>
        <p>
          Inspect the MIT-licensed codebase or run HAF on your own box with Docker, including all
          core features.
        </p>
        <div>
          <a href="https://docs.hafbot.xyz/self-hosting">Self-hosting guide →</a>
          <a href="https://github.com/rogersau/hafbot">View source on GitHub ↗</a>
        </div>
      </aside>
    </section>
  );
}

function PlanPrice({
  price,
  conversion,
}: {
  price: PublicLandingPrice | undefined;
  conversion: Conversion | null;
}) {
  if (!price) return <p className="price-fallback">View current price in Billing</p>;

  const formattedAmount = conversion
    ? new Intl.NumberFormat("en-AU", {
        style: "currency",
        currency: conversion.currency,
        currencyDisplay: "narrowSymbol",
      }).format(Number(price.decimalAmount) * conversion.rate)
    : price.formattedAmount;

  return (
    <p className="plan-price">
      <strong>{formattedAmount}</strong>
      <span>{`${conversion?.currency ?? price.currency.toUpperCase()} / ${price.frequency === "monthly" ? "month" : "year"}`}</span>
    </p>
  );
}

function maximumYearlySavings(prices: readonly PublicLandingPrice[]) {
  let maxSavings = 0;
  for (const yearly of prices) {
    if (yearly.frequency !== "yearly") continue;
    const monthly = prices.find(
      (price) =>
        price.plan === yearly.plan &&
        price.frequency === "monthly" &&
        price.currency === yearly.currency,
    );
    const monthlyAmount = Number(monthly?.decimalAmount);
    if (monthlyAmount > 0) {
      const savings = Math.round(100 * (1 - Number(yearly.decimalAmount) / (monthlyAmount * 12)));
      maxSavings = Math.max(maxSavings, savings);
    }
  }
  return maxSavings;
}
