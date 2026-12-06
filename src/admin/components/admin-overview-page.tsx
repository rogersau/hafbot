import { useMemo, useRef, useState } from "react";

import { buildAdminDashboardHref } from "../lib/dashboard-urls";
import {
  buildPlayerLinkPlatformHref,
  buildReactionRulesTabHref,
  buildTicketsTabHref,
} from "../lib/admin-route-state";
import type { AdminGuildOverviewCard, RecommendedNextStep } from "../../runtime/admin-types";
import type { GuildEntitlementTier } from "../../types";
import type { EntitlementInfo } from "../hooks/use-entitlement";
import { ONBOARDING_GOALS } from "../../onboarding-goals";
import { withFirstWorkflow, type FirstWorkflowId } from "../../first-workflow-intent";
import { findFirstWorkflow, type FirstWorkflow } from "../../first-workflows";
import { reportDashboardMilestone } from "../lib/product-analytics";
import type { OperationalIncidentView } from "../../operations/incidents";
import { describeError, readJsonOrThrow } from "../lib/api";
import { cn } from "../lib/utils";
import { AdminErrorNotice } from "./admin-error-notice";
import { AdminFeatureIcon } from "./admin-feature-icons";
import { AdminPageHeader } from "./admin-page-header";
import { useToast } from "./toast";
import { Badge, StatusDot, type StatusDotVariant } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { AlertTriangleIcon, CheckIcon, SparklesIcon } from "./ui/icons";

interface AdminOverviewPageProps {
  selectedWorkspaceId: string;
  selectedGuildId: string;
  tier: GuildEntitlementTier | null;
  cards: AdminGuildOverviewCard[];
  recommendedNextStep?: RecommendedNextStep | null;
  r2Usage?: EntitlementInfo["r2Usage"] | null;
  openIncidents?: OperationalIncidentView[];
  canRemediate?: boolean;
  firstWorkflowId?: FirstWorkflowId;
  onRouteDataRefresh?: () => Promise<void>;
}

type OverviewItem = {
  card: AdminGuildOverviewCard;
  href: string;
  workspaceId?: string;
  guildId?: string;
};

type FeatureState = "configured" | "attention" | "not-set-up" | "inactive" | "paid";

const ACTIONABLE_READINESS = new Set([
  "needs_attention",
  "setup_incomplete",
  "ready_disabled",
  "dormant",
]);
const STORAGE_WARNING_THRESHOLD = 0.8;

/* Review rows stack their status and action under the text on narrow screens. */
const REVIEW_ROW_CLASS =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex sm:flex-wrap sm:gap-3 [&+article]:border-t [&+article]:border-border";

const FEATURE_STATE_LABELS: Record<FeatureState, string> = {
  configured: "Configured",
  attention: "Needs attention",
  "not-set-up": "Not set up",
  inactive: "Inactive",
  paid: "Paid plan",
};

const FEATURE_STATE_DOTS: Record<FeatureState, StatusDotVariant> = {
  configured: "success",
  attention: "warning",
  "not-set-up": "default",
  inactive: "warning",
  paid: "default",
};

export function AdminOverviewPage({
  selectedWorkspaceId,
  selectedGuildId,
  tier,
  cards,
  recommendedNextStep = null,
  r2Usage = null,
  openIncidents = [],
  canRemediate = false,
  firstWorkflowId,
  onRouteDataRefresh,
}: AdminOverviewPageProps) {
  const firstWorkflow = findFirstWorkflow(firstWorkflowId);
  const [retrying, setRetrying] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const items = cards.map((card) => ({
    card,
    href: buildFeatureCardHref(card, selectedWorkspaceId, selectedGuildId),
    workspaceId: selectedWorkspaceId,
    guildId: selectedGuildId,
  }));
  const attentionItems = getOverviewAttentionItems(items);
  const storageWarning = r2Usage ? getStorageWarning(r2Usage) : null;
  const hasAttention =
    openIncidents.length > 0 || attentionItems.length > 0 || storageWarning !== null;
  const attentionCount = openIncidents.length + attentionItems.length + (storageWarning ? 1 : 0);

  return (
    <section className="admin-feature-page admin-page-settings admin-ops-overview space-y-5">
      <AdminPageHeader
        eyebrow="Guild operations"
        title="What needs your attention"
        description={
          attentionCount > 0
            ? `${attentionCount} ${attentionCount === 1 ? "item needs" : "items need"} review.`
            : "No configuration issues need your attention."
        }
        actions={
          tier ? (
            <Badge variant="accent" className="admin-plan-chip">
              {formatTier(tier)} plan
            </Badge>
          ) : null
        }
      />
      {firstWorkflow ? (
        <FirstWorkflowPanel
          workflow={firstWorkflow}
          item={items.find(({ card }) => card.id === firstWorkflow.id)}
          overviewHref={buildAdminDashboardHref("/admin", selectedWorkspaceId, selectedGuildId)}
        />
      ) : null}
      {items.length === 0 ? (
        <DirectoryUnavailable
          loadError={loadError}
          retrying={retrying}
          onRetry={() => {
            setRetrying(true);
            setLoadError(null);
            void onRouteDataRefresh?.()
              .catch(setLoadError)
              .finally(() => setRetrying(false));
          }}
          canRetry={Boolean(onRouteDataRefresh)}
        />
      ) : (
        <SetupProgress items={items} />
      )}
      {hasAttention ? (
        <AttentionQueue
          items={attentionItems}
          storageWarning={storageWarning}
          billingHref={buildAdminDashboardHref(
            "/admin/billing",
            selectedWorkspaceId,
            selectedGuildId,
          )}
        />
      ) : items.length > 0 ? (
        <HealthyState />
      ) : null}
      {openIncidents.length > 0 ? (
        <OperationsInbox
          incidents={openIncidents}
          canRemediate={canRemediate}
          workspaceId={selectedWorkspaceId}
          onRouteDataRefresh={onRouteDataRefresh}
        />
      ) : null}
      {!firstWorkflow && !hasAttention && recommendedNextStep ? (
        <RecommendedNextStepPanel step={recommendedNextStep} />
      ) : null}
      <AllFeatures items={items} />
      {!firstWorkflow && !hasAttention && items.length > 0 ? (
        <GoalOnboardingPanel
          items={items}
          workspaceId={selectedWorkspaceId}
          guildId={selectedGuildId}
        />
      ) : null}
    </section>
  );
}

function DirectoryUnavailable({
  loadError,
  retrying,
  canRetry,
  onRetry,
}: {
  loadError: unknown;
  retrying: boolean;
  canRetry: boolean;
  onRetry: () => void;
}) {
  return (
    <Card role="status">
      <CardContent className="space-y-3 p-5">
        <p className="text-sm">
          The feature directory is unavailable. Reload it to see feature status and Guided setup.
        </p>
        {loadError ? <AdminErrorNotice error={loadError} /> : null}
        <Button
          type="button"
          variant="outline"
          disabled={!canRetry || retrying}
          loading={retrying}
          onClick={onRetry}
        >
          Reload feature directory
        </Button>
      </CardContent>
    </Card>
  );
}

function SetupProgress({ items }: { items: OverviewItem[] }) {
  const counts = useMemo(() => countFeatureStates(items), [items]);
  const total = counts.configured + counts.attention + counts.inactive + counts.notSetUp;
  if (total === 0) return null;

  const segments = [
    ...Array.from({ length: counts.configured }, () => "bg-success"),
    ...Array.from({ length: counts.attention }, () => "bg-warning"),
    ...Array.from({ length: counts.inactive }, () => "bg-info/70"),
    ...Array.from({ length: counts.notSetUp }, () => "bg-raised"),
  ];

  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card"
      aria-labelledby="setup-progress-heading"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3">
        <h2 id="setup-progress-heading" className="text-[15px] font-semibold">
          Setup progress
        </h2>
        <span className="text-[13px] text-muted-foreground">
          {counts.configured} of {total} features ready
        </span>
        {counts.paid > 0 ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {counts.paid} on a paid plan
          </span>
        ) : null}
      </div>
      <div className="px-4 py-3.5">
        <div
          className="flex gap-1"
          role="img"
          aria-label={`${counts.configured} of ${total} features ready`}
        >
          {segments.map((tone, index) => (
            <span key={index} className={cn("h-2 flex-1 rounded-full", tone)} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-muted-foreground">
          <ProgressLegend dotClassName="bg-success" label="Ready" count={counts.configured} />
          <ProgressLegend
            dotClassName="bg-warning"
            label="Needs attention"
            count={counts.attention}
          />
          <ProgressLegend dotClassName="bg-info/70" label="Inactive" count={counts.inactive} />
          <ProgressLegend
            dotClassName="border border-border bg-raised"
            label="Not set up"
            count={counts.notSetUp}
          />
        </div>
      </div>
    </section>
  );
}

function ProgressLegend({
  dotClassName,
  label,
  count,
}: {
  dotClassName: string;
  label: string;
  count: number;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <span
        className={cn("inline-block h-2 w-2 shrink-0 rounded-full", dotClassName)}
        aria-hidden="true"
      />
      {label} {count}
    </span>
  );
}

function countFeatureStates(items: OverviewItem[]) {
  const counts = { configured: 0, attention: 0, inactive: 0, notSetUp: 0, paid: 0 };
  for (const { card } of items) {
    const state = getFeatureState(card);
    if (state === "paid") counts.paid += 1;
    else if (state === "attention" || card.readiness === "setup_incomplete") counts.attention += 1;
    else if (state === "inactive") counts.inactive += 1;
    else if (state === "not-set-up") counts.notSetUp += 1;
    else counts.configured += 1;
  }
  return counts;
}

function OperationsInbox({
  incidents,
  canRemediate,
  workspaceId,
  onRouteDataRefresh,
}: {
  incidents: OperationalIncidentView[];
  canRemediate: boolean;
  workspaceId: string;
  onRouteDataRefresh?: () => Promise<void>;
}) {
  const [severity, setSeverity] = useState("all");
  const [feature, setFeature] = useState("all");
  const [pendingIncidentIds, setPendingIncidentIds] = useState<Set<string>>(() => new Set());
  const [remediationErrors, setRemediationErrors] = useState<Map<string, unknown>>(() => new Map());
  const pendingIncidentIdsRef = useRef<Set<string>>(new Set());
  const toast = useToast();
  const features = useMemo(
    () => [...new Set(incidents.map((incident) => incident.feature))].sort(),
    [incidents],
  );
  const filtered = incidents.filter(
    (incident) =>
      (severity === "all" || incident.severity === severity) &&
      (feature === "all" || incident.feature === feature),
  );
  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card"
      aria-labelledby="operations-inbox-heading"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <h2 id="operations-inbox-heading" className="text-[15px] font-semibold">
          Actionable failures
        </h2>
        <span className="ml-auto inline-grid h-5 min-w-5 place-items-center rounded-full border border-border bg-raised px-1.5 text-xs font-semibold text-muted-foreground">
          {incidents.length}
        </span>
      </div>
      <div className="flex flex-wrap gap-3 px-4 py-3" aria-label="Operations filters">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Severity
          <select
            className="h-8 rounded-md border border-input bg-raised px-2 text-[13px] text-foreground"
            value={severity}
            onChange={(event) => setSeverity(event.target.value)}
          >
            <option value="all">All</option>
            <option value="critical">Critical</option>
            <option value="error">Error</option>
            <option value="warning">Warning</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Feature
          <select
            className="h-8 rounded-md border border-input bg-raised px-2 text-[13px] text-foreground"
            value={feature}
            onChange={(event) => setFeature(event.target.value)}
          >
            <option value="all">All</option>
            {features.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        {filtered.map((incident) => (
          <article className={REVIEW_ROW_CLASS} key={incident.id}>
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-destructive/15 text-destructive"
              aria-hidden="true"
            >
              <AlertTriangleIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 sm:flex-1">
              <h3 className="text-sm font-semibold">{incident.feature}</h3>
              <p className="text-[13px] text-muted-foreground">{incident.summary}</p>
              <small className="text-xs text-muted-foreground">{incident.impact}</small>
            </div>
            <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-2 sm:contents">
              <span className="text-xs text-muted-foreground">
                {incident.severity} · {incident.occurrenceCount} observed · first seen{" "}
                {formatIncidentAge(incident.firstSeenAtMs)} · last seen{" "}
                {formatIncidentAge(incident.lastSeenAtMs)}
              </span>
              <a className="text-[13px] font-semibold text-accent" href={incident.deepLink}>
                Review ↗
              </a>
            </div>
            {incident.remediation.executable ? (
              <Button
                type="button"
                size="sm"
                className="col-span-2 sm:col-span-1"
                disabled={!canRemediate || pendingIncidentIds.has(incident.id)}
                title={!canRemediate ? "Write access is required" : undefined}
                onClick={() => {
                  if (!canRemediate || pendingIncidentIdsRef.current.has(incident.id)) return;
                  pendingIncidentIdsRef.current.add(incident.id);
                  setRemediationErrors((current) => {
                    const next = new Map(current);
                    next.delete(incident.id);
                    return next;
                  });
                  setPendingIncidentIds((current) => {
                    const next = new Set(current);
                    next.add(incident.id);
                    return next;
                  });
                  void (async () => {
                    let successMessage: string;
                    try {
                      const result = await readJsonOrThrow<{ message: string }>(
                        `/admin/api/operations/incidents/${encodeURIComponent(incident.id)}/remediate`,
                        {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({
                            guildId: incident.guildId,
                            workspaceId,
                            incidentId: incident.id,
                            expectedVersion: incident.version,
                            action: incident.remediation.code,
                          }),
                        },
                      );
                      successMessage = result.message;
                    } catch (error) {
                      setRemediationErrors((current) => {
                        const next = new Map(current);
                        next.set(incident.id, error);
                        return next;
                      });
                      pendingIncidentIdsRef.current.delete(incident.id);
                      setPendingIncidentIds((current) => {
                        const next = new Set(current);
                        next.delete(incident.id);
                        return next;
                      });
                      return;
                    }

                    toast.success(successMessage);
                    try {
                      await onRouteDataRefresh?.();
                    } catch (error) {
                      toast.error(
                        "Repair succeeded, but the dashboard could not refresh. " +
                          describeError(error),
                      );
                    } finally {
                      pendingIncidentIdsRef.current.delete(incident.id);
                      setPendingIncidentIds((current) => {
                        const next = new Set(current);
                        next.delete(incident.id);
                        return next;
                      });
                    }
                  })();
                }}
              >
                {pendingIncidentIds.has(incident.id)
                  ? `${incident.remediation.label}…`
                  : incident.remediation.label}
              </Button>
            ) : null}
            {remediationErrors.has(incident.id) ? (
              <div className="w-full">
                <AdminErrorNotice error={remediationErrors.get(incident.id)} />
              </div>
            ) : null}
          </article>
        ))}
        {filtered.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            No incidents match these filters.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function formatIncidentAge(timestampMs: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestampMs) / 60_000));
  if (minutes < 1) return "now";
  if (minutes === 1) return "1m ago";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function getOverviewAttentionItems(items: OverviewItem[]): OverviewItem[] {
  return items
    .filter(
      ({ card }) =>
        !card.locked &&
        ((card.readiness && ACTIONABLE_READINESS.has(card.readiness)) ||
          isWhiteLabelBotAttention(card)),
    )
    .sort((left, right) => attentionPriority(left.card) - attentionPriority(right.card));
}

function isWhiteLabelBotAttention(card: AdminGuildOverviewCard) {
  return (
    card.id === "white-label-bot" &&
    card.status === "configured" &&
    card.detail !== "Active" &&
    card.detail !== "Decommissioned"
  );
}

function attentionPriority(card: AdminGuildOverviewCard) {
  if (card.readiness === "needs_attention") return 0;
  if (card.readiness === "setup_incomplete") return 1;
  if (isWhiteLabelBotAttention(card)) return 2;
  if (card.readiness === "dormant") return 3;
  return 4;
}

export function getStorageWarning(usage: EntitlementInfo["r2Usage"]) {
  const accountedBytes = usage.usedBytes + usage.reservedBytes;
  if (usage.maxBytes <= 0 || accountedBytes / usage.maxBytes < STORAGE_WARNING_THRESHOLD) {
    return null;
  }
  return {
    accountedBytes,
    percentage: Math.min(100, Math.round((accountedBytes / usage.maxBytes) * 100)),
    usage,
  };
}

function AttentionQueue({
  items,
  storageWarning,
  billingHref,
}: {
  items: OverviewItem[];
  storageWarning: ReturnType<typeof getStorageWarning>;
  billingHref: string;
}) {
  return (
    <section
      className="admin-attention-section overflow-hidden rounded-xl border border-border bg-card"
      aria-labelledby="admin-attention-heading"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <h2 id="admin-attention-heading" className="text-[15px] font-semibold">
          Needs review
        </h2>
        <span className="ml-auto inline-grid h-5 min-w-5 place-items-center rounded-full border border-border bg-raised px-1.5 text-xs font-semibold text-muted-foreground">
          {items.length + (storageWarning ? 1 : 0)}
        </span>
      </div>
      <div>
        {items.map((item) => (
          <AttentionRow item={item} key={item.card.id} />
        ))}
        {storageWarning ? (
          <StorageWarningRow warning={storageWarning} billingHref={billingHref} />
        ) : null}
      </div>
    </section>
  );
}

function AttentionRow({ item }: { item: OverviewItem }) {
  const label = getAttentionLabel(item.card);
  return (
    <article className={REVIEW_ROW_CLASS}>
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-warning/15 text-warning"
        aria-hidden="true"
      >
        <AdminFeatureIcon path={item.card.path} className="h-4 w-4" />
      </span>
      <div className="min-w-0 sm:flex-1">
        <h3 className="text-sm font-semibold">{item.card.label}</h3>
        <p className="text-[13px] text-muted-foreground">{item.card.detail ?? label}</p>
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:contents">
        <Badge variant="warning">
          <StatusDot variant="warning" />
          {label}
        </Badge>
        {item.href ? (
          <Button
            asChild
            size="sm"
            variant={item.card.readiness === "needs_attention" ? "default" : "secondary"}
          >
            <a href={item.href}>Review</a>
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function getAttentionLabel(card: AdminGuildOverviewCard) {
  if (card.readiness === "needs_attention") return "Needs attention";
  if (card.readiness === "setup_incomplete") return "Setup incomplete";
  if (card.readiness === "ready_disabled") return "Ready but inactive";
  if (card.readiness === "dormant") return "Not currently effective";
  return "Status review";
}

function StorageWarningRow({
  warning,
  billingHref,
}: {
  warning: NonNullable<ReturnType<typeof getStorageWarning>>;
  billingHref: string;
}) {
  const { usage, accountedBytes, percentage } = warning;
  return (
    <article className={REVIEW_ROW_CLASS}>
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-warning/15 text-warning"
        aria-hidden="true"
      >
        <AlertTriangleIcon className="h-4 w-4" />
      </span>
      <div className="min-w-0 sm:flex-1">
        <h3 className="text-sm font-semibold">Managed storage</h3>
        <p className="text-[13px] text-muted-foreground">
          {formatBytes(accountedBytes)} of {formatBytes(usage.maxBytes)} is in use
          {usage.reservedBytes > 0
            ? `, including ${formatBytes(usage.reservedBytes)} reserved`
            : ""}
          .
        </p>
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:contents">
        <Badge variant="warning">
          <StatusDot variant="warning" />
          {percentage}% used
        </Badge>
        <Button asChild size="sm" variant="secondary">
          <a href={billingHref}>Review plan</a>
        </Button>
      </div>
    </article>
  );
}

function HealthyState() {
  return (
    <section
      className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
      aria-label="Guild configuration status"
    >
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-success/15 text-success"
        aria-hidden="true"
      >
        <CheckIcon className="h-4 w-4" />
      </span>
      <div>
        <strong className="block text-sm font-semibold">
          Everything configured is operating normally
        </strong>
        <p className="text-[13px] text-muted-foreground">
          Healthy features stay out of the way. We will surface them here if they need review.
        </p>
      </div>
    </section>
  );
}

function AllFeatures({ items }: { items: OverviewItem[] }) {
  return (
    <section
      className="space-y-3"
      aria-labelledby="all-features-heading"
      data-section="all-features"
    >
      <div className="space-y-1">
        <h2 id="all-features-heading" className="text-[15px] font-semibold">
          All features
        </h2>
        <p className="max-w-3xl text-[13px] text-muted-foreground">
          Every feature HAF can run for this community, with its current state.
        </p>
      </div>
      <ul className="grid list-none grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.card.id} className="min-w-0">
            <AllFeatureItem item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AllFeatureItem({ item }: { item: OverviewItem }) {
  const { card, href } = item;
  const state = getFeatureState(card);
  const label = FEATURE_STATE_LABELS[state];
  const locked = state === "paid";
  const attention = state === "attention";
  const className = cn(
    "flex h-full min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3.5 no-underline transition-colors hover:border-accent/50 hover:bg-raised/50",
    attention && "border-warning/40",
    locked && "border-dashed",
  );
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-raised text-muted-foreground"
          aria-hidden="true"
        >
          <AdminFeatureIcon path={card.path} className="h-4 w-4" />
        </span>
        <strong className="min-w-0 flex-1 truncate text-sm font-semibold">{card.label}</strong>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <StatusDot variant={FEATURE_STATE_DOTS[state]} />
          {label}
        </span>
      </span>
      {locked ? (
        <span className="line-clamp-2 text-[12.5px] leading-5 text-muted-foreground">
          {getLockedFeatureDescription(card)}
        </span>
      ) : (
        <span className="line-clamp-2 text-[12.5px] leading-5 text-muted-foreground">
          {card.detail || getFeatureDescription(card)}
        </span>
      )}
    </>
  );

  if (locked) {
    const upgradeHref = buildBillingUpgradeHref(
      card,
      buildAdminDashboardHref("/admin/billing", item.workspaceId ?? "", item.guildId ?? ""),
    );
    return (
      <a
        href={upgradeHref}
        className={className}
        data-feature-id={card.id}
        data-feature-state={label}
        aria-label={`${card.label}: view plan options`}
      >
        {content}
        <span className="mt-auto text-xs font-semibold text-accent">View plan options ↗</span>
      </a>
    );
  }
  return href ? (
    <a href={href} className={className} data-feature-id={card.id} data-feature-state={label}>
      {content}
    </a>
  ) : (
    <article className={className} data-feature-id={card.id} data-feature-state={label}>
      {content}
    </article>
  );
}

const FEATURE_DESCRIPTIONS: Record<string, string> = {
  blocklist: "Block unwanted emoji reactions and enforce reaction limits.",
  tickets: "Manage member support panels, ticket categories, and transcripts.",
  lfg: "Publish looking-for-group noticeboards and match members.",
  events: "Publish community events, collect sign-ups, and keep members informed.",
  "image-rules": "Review image content against your community's configured topics.",
  "bot-defense": "Detect automated accounts with honeypot and rate signals for staff review.",
  marketplace: "Run a structured marketplace with listings, trades, and audit history.",
  "evidence-vault": "Archive moderation evidence and audit attachments securely.",
  "mention-protection": "Guard protected roles and members from unwanted mass mentions.",
  "member-verification": "Screen new members with verification gates before granting access.",
  "player-count": "Display live game server player counts in Discord channels.",
  playercount: "Display live game server player counts in Discord channels.",
  "ban-cases": "Track cross-channel ban cases, reasons, and staff records.",
  clans: "Give members persistent teams with private channels and managed roles.",
  "white-label-bot": "Operate a dedicated branded bot identity for this community.",
};

function getFeatureDescription(card: AdminGuildOverviewCard): string {
  return FEATURE_DESCRIPTIONS[card.id] ?? `Configure ${card.label} for this community.`;
}

export function getLockedFeatureDescription(card: AdminGuildOverviewCard): string {
  return (
    FEATURE_DESCRIPTIONS[card.id] ?? card.detail ?? `${card.label} is available on a paid plan.`
  );
}

export function buildBillingUpgradeHref(
  card: AdminGuildOverviewCard,
  fallbackHref: string,
): string {
  const params = new URLSearchParams();
  params.set("feature", card.id);
  params.set("plan", "premium");
  if (fallbackHref.includes("workspaceId=")) {
    const existing = new URLSearchParams(fallbackHref.split("?")[1] ?? "");
    const workspaceId = existing.get("workspaceId");
    const guildId = existing.get("guildId");
    if (workspaceId) params.set("workspaceId", workspaceId);
    if (guildId) params.set("guildId", guildId);
  }
  return `/admin/billing?${params.toString()}`;
}

function getFeatureState(card: AdminGuildOverviewCard): FeatureState {
  if (card.locked || card.status === "requires-paid-plan") return "paid";
  if (card.status === "attention" || card.readiness === "needs_attention") return "attention";
  if (
    card.status === "not-set-up" ||
    card.readiness === "not_setup" ||
    card.readiness === "setup_incomplete"
  ) {
    return "not-set-up";
  }
  if (
    card.status === "configured" &&
    (card.readiness === "ready_disabled" || card.readiness === "dormant")
  ) {
    return "inactive";
  }
  return "configured";
}

function RecommendedNextStepPanel({ step }: { step: RecommendedNextStep }) {
  return (
    <aside className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"
        aria-hidden="true"
      >
        <SparklesIcon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-accent">
          Recommended next improvement
        </span>
        <strong className="block text-sm font-semibold">{step.title}</strong>
        <p className="text-[13px] text-muted-foreground">{step.description}</p>
      </div>
      <Button asChild size="sm">
        <a href={step.ctaHref}>Set up</a>
      </Button>
    </aside>
  );
}

function FirstWorkflowPanel({
  workflow,
  item,
  overviewHref,
}: {
  workflow: FirstWorkflow;
  item?: OverviewItem;
  overviewHref: string;
}) {
  const setupHref =
    item?.card.locked || item?.card.status === "requires-paid-plan" ? "" : item?.href;
  return (
    <section
      className="rounded-xl border border-border bg-card p-5"
      aria-labelledby="first-workflow-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="admin-eyebrow">First workflow</p>
          <h2 id="first-workflow-heading" className="text-lg font-semibold">
            {workflow.feature}
          </h2>
        </div>
        <Button asChild variant="ghost" size="sm">
          <a href={overviewHref}>Dismiss first workflow</a>
        </Button>
      </div>
      <p className="mt-2 text-sm">{workflow.outcome}</p>
      <ul className="my-3 list-disc space-y-1 pl-5 text-sm">
        {workflow.requirements.map((requirement) => (
          <li key={requirement}>{requirement}</li>
        ))}
      </ul>
      <p className="text-sm">
        <strong>Set up one feature.</strong> {workflow.completion}
      </p>
      <p className="mt-2 text-sm">
        <strong>Test as a member.</strong> {workflow.memberTest}
      </p>
      {setupHref ? (
        <Button className="mt-4" asChild>
          <a href={setupHref}>{`Open ${workflow.feature} setup`}</a>
        </Button>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Setup is not available for this server. Try a different server or check its feature
          directory.
        </p>
      )}
    </section>
  );
}

function GoalOnboardingPanel({
  items,
  workspaceId,
  guildId,
}: {
  items: OverviewItem[];
  workspaceId: string;
  guildId: string;
}) {
  const itemsById = new Map(items.map((item) => [item.card.id, item]));

  return (
    <section
      className="rounded-xl border border-border bg-card p-5"
      aria-labelledby="goal-onboarding-title"
    >
      <header className="max-w-3xl">
        <p className="admin-eyebrow">Guided setup</p>
        <h2 id="goal-onboarding-title" className="text-lg font-semibold">
          Set up HAF around your goal
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Choose what you want to improve. HAF will recommend a sensible starting point, then send
          you to the feature that owns the setup.
        </p>
      </header>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {ONBOARDING_GOALS.map((goal) => {
          const recommendations = goal.recommendations.flatMap((recommendation) => {
            const item = itemsById.get(recommendation.featureId);
            return item ? [{ item, recommendation }] : [];
          });
          return (
            <details
              key={goal.key}
              className="group rounded-xl border border-border bg-raised/40 p-4"
              onToggle={(event) => {
                if (!event.currentTarget.open) return;
                void reportDashboardMilestone({
                  guildId,
                  workspaceId,
                  action: "onboarding_goal_selected",
                }).catch(() => undefined);
              }}
            >
              <summary className="cursor-pointer text-sm font-semibold">{goal.label}</summary>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{goal.prompt}</p>
              <p className="mt-3 text-xs text-muted-foreground">
                <strong className="text-foreground">First success:</strong> {goal.firstSuccess}
              </p>
              <ol className="mt-4 space-y-3">
                {recommendations.map(({ item, recommendation }, index) => (
                  <li
                    key={item.card.id}
                    className="grid grid-cols-[auto_1fr_auto] items-start gap-3 rounded-lg border border-border bg-card p-3"
                  >
                    <span className="text-xs font-semibold text-accent">{index + 1}</span>
                    <div>
                      <strong className="text-sm font-semibold">{item.card.label}</strong>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {recommendation.reason}
                      </p>
                    </div>
                    {item.card.locked || item.card.status === "requires-paid-plan" ? (
                      <a
                        className="text-xs font-semibold text-accent"
                        href={buildBillingUpgradeHref(
                          item.card,
                          buildAdminDashboardHref("/admin/billing", workspaceId, guildId),
                        )}
                        aria-label={`${item.card.label}: view plan options`}
                      >
                        View plan options ↗
                      </a>
                    ) : item.href ? (
                      <a className="text-xs font-semibold text-accent" href={item.href}>
                        {item.card.status === "not-set-up" ? "Set up ↗" : "Review ↗"}
                      </a>
                    ) : null}
                  </li>
                ))}
              </ol>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = units[0]!;
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index]!;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}

function formatTier(tier: GuildEntitlementTier) {
  return tier === "premium_plus" ? "Premium Plus" : tier === "premium" ? "Premium" : "Free";
}

function buildFeatureCardHref(
  card: AdminGuildOverviewCard,
  workspaceId: string,
  guildId: string,
): string {
  if (!card.path) return "";

  const base = buildAdminDashboardHref(card.path, workspaceId, guildId);
  if (card.id === "reaction-rules") {
    const reactionRulesHref = buildReactionRulesTabHref(base, "blocklist");
    return card.status === "not-set-up" ? `${reactionRulesHref}&wizard=1` : reactionRulesHref;
  }
  if (card.id === "tickets") {
    const ticketsHref = buildTicketsTabHref(base, "panel");
    return card.status === "not-set-up" ? `${ticketsHref}&wizard=1` : ticketsHref;
  }
  if (card.id === "player-link") return buildPlayerLinkPlatformHref(base, "steam");
  return base;
}

export function GuildDirectoryEmptyCard({
  hasGuilds = false,
  allGuildsHidden,
  lookupError,
  workspaceId,
  onRefresh,
  firstWorkflowId,
}: {
  hasGuilds?: boolean;
  allGuildsHidden: boolean;
  lookupError: string | null;
  workspaceId: string;
  onRefresh: () => Promise<void>;
  firstWorkflowId?: FirstWorkflowId;
}) {
  const [refreshing, setRefreshing] = useState(false);

  return (
    <Card>
      <CardContent className="space-y-4 px-6 py-10">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold" role="status">
            {lookupError
              ? "Could not load your servers"
              : allGuildsHidden
                ? "Your servers are hidden"
                : hasGuilds
                  ? "Choose a server"
                  : "No servers available"}
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            {lookupError ||
              (allGuildsHidden
                ? "Your servers are hidden from the dashboard. Restore a server in Profile to continue."
                : hasGuilds
                  ? "Choose a server from Current guild. If you have hidden your servers, restore them in your profile."
                  : "Use the Discord account that owns the server or has Administrator or Manage Server permission. Add HAF to that server, then refresh this list.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {!lookupError && (
            <Button asChild>
              {allGuildsHidden ? (
                <a href={buildAdminDashboardHref("/admin/profile", workspaceId, "")}>
                  Restore hidden servers
                </a>
              ) : (
                <a
                  href={withFirstWorkflow("/install", firstWorkflowId)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Add HAF to a server
                </a>
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            loading={refreshing}
            loadingLabel="Refreshing…"
            onClick={() => {
              setRefreshing(true);
              void onRefresh()
                .catch(() => undefined)
                .finally(() => setRefreshing(false));
            }}
          >
            Refresh servers
          </Button>
          {hasGuilds && !allGuildsHidden && !lookupError ? (
            <a
              className="text-sm text-accent underline underline-offset-4"
              href={buildAdminDashboardHref("/admin/profile", workspaceId, "")}
            >
              Manage hidden servers
            </a>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
