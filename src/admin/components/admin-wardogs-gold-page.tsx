import { useState } from "react";
import type { WardogsGoldDashboard } from "../../runtime/admin-routes/wardogs-gold";
import type { WardogsGoldStatus } from "../../wardogs/gold-data";
import {
  GOLD_POST_FORMATS,
  GOLD_VOICE_FORMAT_LIMIT,
  formatWardogsGoldChannelName,
  isGoldVoiceFormat,
  type GoldPostFormat,
} from "../../wardogs/gold-status";
import { useAdminApi } from "../hooks/use-admin-api";
import { useGuildResources } from "../hooks/use-guild-resources";
import { createAdminLoaderClient } from "../lib/admin-loader-client";
import { AdminPageHeader } from "./admin-page-header";
import { FormField, SectionHeader, SettingsBlock } from "./admin-form-layout";
import { ChannelSelect } from "./guild-resource-select";
import { NavigationGuard } from "./navigation-guard";
import { NoGuildSelected } from "./no-guild-selected";
import { PageFeedback } from "./page-feedback";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const endpoint = "/admin/api/wardogs/gold";
const number = new Intl.NumberFormat("en-US");
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const goldPostLabels: Record<GoldPostFormat, string> = {
  full: "Price and history",
  chart: "Price and bar chart",
  image: "Price and chart image",
  summary: "Price summary",
};

interface Props {
  selectedGuildId: string;
  initialData?: WardogsGoldDashboard | null;
}

export function AdminWardogsGoldPage({ selectedGuildId, initialData }: Props) {
  if (!selectedGuildId) return <NoGuildSelected feature="WARDOGS Gold" />;
  return (
    <main className="admin-feature-page space-y-6">
      <AdminPageHeader
        title="WARDOGS Gold"
        description="Track the WARDOGS Gold Exchange rate and schedule daily text or voice channel updates."
      />
      {initialData?.enabled ? (
        <WardogsGoldSettings
          key={selectedGuildId}
          guildId={selectedGuildId}
          initialData={initialData}
        />
      ) : (
        <PageFeedback
          error={
            initialData
              ? "WARDOGS gold updates are disabled for this installation."
              : "Could not load WARDOGS gold settings."
          }
        />
      )}
    </main>
  );
}

function WardogsGoldSettings({
  guildId,
  initialData,
}: {
  guildId: string;
  initialData: WardogsGoldDashboard;
}) {
  const scope = { guildId };
  const { resources, loading: channelsLoading, error: channelsError } = useGuildResources(guildId);
  const channels = resources?.textChannels ?? [];
  const voiceChannels = resources?.voiceChannels ?? [];
  const [gold, setGold] = useState(initialData.gold);
  const [goldAvailable, setGoldAvailable] = useState(initialData.goldAvailable);
  const [savedGoldChannel, setSavedGoldChannel] = useState(initialData.goldChannelId ?? "");
  const [goldChannel, setGoldChannel] = useState(savedGoldChannel);
  const [savedGoldVoiceChannel, setSavedGoldVoiceChannel] = useState(
    initialData.goldVoiceChannelId ?? "",
  );
  const [goldVoiceChannel, setGoldVoiceChannel] = useState(savedGoldVoiceChannel);
  const [savedVoiceFormat, setSavedVoiceFormat] = useState(initialData.goldVoiceFormat);
  const [voiceFormat, setVoiceFormat] = useState(savedVoiceFormat);
  const [savedPostFormat, setSavedPostFormat] = useState(initialData.goldPostFormat);
  const [postFormat, setPostFormat] = useState(savedPostFormat);
  const [goldSaved, setGoldSaved] = useState(false);
  const goldRequest = useAdminApi();
  const goldSave = useAdminApi();
  const voiceFormatValid = isGoldVoiceFormat(voiceFormat);
  const goldDirty =
    goldChannel !== savedGoldChannel ||
    goldVoiceChannel !== savedGoldVoiceChannel ||
    voiceFormat.trim() !== savedVoiceFormat ||
    postFormat !== savedPostFormat;
  const goldNeedsFeed =
    (goldChannel && goldChannel !== savedGoldChannel) ||
    (goldVoiceChannel && goldVoiceChannel !== savedGoldVoiceChannel);

  return (
    <>
      <NavigationGuard hasChanges={initialData.canWrite && goldDirty} />
      {channelsError && initialData.canWrite ? (
        <PageFeedback
          error={
            channelsError instanceof Error
              ? channelsError.message
              : "Could not load Discord channels."
          }
        />
      ) : null}
      <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
        <SettingsBlock>
          <SectionHeader
            title="Gold Exchange"
            actions={
              <Button
                variant="outline"
                size="sm"
                disabled={goldRequest.loading}
                onClick={() => {
                  void goldRequest.run(
                    () => createAdminLoaderClient().getJson<WardogsGoldDashboard>(endpoint, scope),
                    (data) => {
                      setGold(data.gold);
                      setGoldAvailable(data.goldAvailable);
                    },
                  );
                }}
              >
                {goldRequest.loading ? "Refreshing…" : "Refresh price"}
              </Button>
            }
          />
          <PageFeedback error={goldRequest.error} />
          {gold ? (
            <GoldPriceHistory gold={gold} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {goldAvailable
                ? "The price feed is temporarily unavailable."
                : "The bot operator needs to configure the gold price feed."}
            </p>
          )}
          <a
            className="inline-block text-sm text-primary underline"
            href="https://wardogserverlist.com/gold-bars"
            target="_blank"
            rel="noreferrer"
          >
            Data from WARDOGS Server List
          </a>
        </SettingsBlock>
        <SettingsBlock>
          <SectionHeader
            title="Daily gold updates"
            description="Posts the rate and recent history in a text channel, and displays the price in a voice channel name."
          />
          <p className="text-sm text-muted-foreground">
            {savedGoldChannel
              ? `Posting in #${channels.find(({ id }) => id === savedGoldChannel)?.name ?? savedGoldChannel}`
              : "Daily posts are off."}
          </p>
          {savedGoldVoiceChannel ? (
            <p className="text-sm text-muted-foreground">
              Price display in{" "}
              {voiceChannels.find(({ id }) => id === savedGoldVoiceChannel)?.name ??
                savedGoldVoiceChannel}
            </p>
          ) : null}
          {initialData.canWrite ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void goldSave.run(
                  () =>
                    createAdminLoaderClient().postJson<
                      Pick<
                        WardogsGoldDashboard,
                        | "goldChannelId"
                        | "goldVoiceChannelId"
                        | "goldVoiceFormat"
                        | "goldPostFormat"
                      >
                    >(
                      endpoint,
                      {
                        ...(goldChannel !== savedGoldChannel
                          ? { channelId: goldChannel || null }
                          : {}),
                        ...(goldVoiceChannel !== savedGoldVoiceChannel
                          ? { voiceChannelId: goldVoiceChannel || null }
                          : {}),
                        ...(voiceFormat.trim() !== savedVoiceFormat ? { voiceFormat } : {}),
                        ...(postFormat !== savedPostFormat ? { postFormat } : {}),
                      },
                      scope,
                    ),
                  ({ goldChannelId, goldVoiceChannelId, goldVoiceFormat, goldPostFormat }) => {
                    setSavedGoldChannel(goldChannelId ?? "");
                    setGoldChannel(goldChannelId ?? "");
                    setSavedGoldVoiceChannel(goldVoiceChannelId ?? "");
                    setGoldVoiceChannel(goldVoiceChannelId ?? "");
                    setSavedVoiceFormat(goldVoiceFormat);
                    setVoiceFormat(goldVoiceFormat);
                    setSavedPostFormat(goldPostFormat);
                    setPostFormat(goldPostFormat);
                    setGoldSaved(true);
                  },
                );
              }}
            >
              <FormField label="Daily update channel" htmlFor="wardogs-gold-channel">
                <ChannelSelect
                  id="wardogs-gold-channel"
                  channels={channels}
                  value={goldChannel}
                  allowClear
                  placeholder="Daily posts are off"
                  disabled={
                    channelsLoading || goldSave.loading || (!goldAvailable && !savedGoldChannel)
                  }
                  onChange={(value) => {
                    setGoldChannel(value);
                    setGoldSaved(false);
                  }}
                  creation={
                    goldAvailable
                      ? {
                          guildId,
                          surfaceKey: "wardogs_gold",
                          dependencyKey: "gold_channel",
                          label: "gold update channel",
                          recommendedName: "wardogs-gold",
                        }
                      : undefined
                  }
                />
              </FormField>
              <FormField label="Daily post format" htmlFor="wardogs-gold-post-format">
                <select
                  id="wardogs-gold-post-format"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={postFormat}
                  disabled={goldSave.loading}
                  onChange={(event) => {
                    setPostFormat(event.target.value as GoldPostFormat);
                    setGoldSaved(false);
                  }}
                >
                  {GOLD_POST_FORMATS.map((format) => (
                    <option key={format} value={format}>
                      {goldPostLabels[format]}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField
                label="Gold price voice channel"
                htmlFor="wardogs-gold-voice-channel"
                hint="Updates the channel name when the new UTC day's price is available."
              >
                <ChannelSelect
                  id="wardogs-gold-voice-channel"
                  channels={voiceChannels}
                  value={goldVoiceChannel}
                  allowClear
                  placeholder="Voice price display is off"
                  disabled={
                    channelsLoading ||
                    goldSave.loading ||
                    (!goldAvailable && !savedGoldVoiceChannel)
                  }
                  onChange={(value) => {
                    setGoldVoiceChannel(value);
                    setGoldSaved(false);
                  }}
                  creation={
                    goldAvailable
                      ? {
                          guildId,
                          surfaceKey: "wardogs_gold",
                          dependencyKey: "gold_voice_channel",
                          label: "gold price voice channel",
                          recommendedName: "Gold price",
                        }
                      : undefined
                  }
                />
              </FormField>
              <FormField
                label="Voice channel name template"
                htmlFor="wardogs-gold-voice-format"
                hint="Edit the whole name. Use {price} on its own to show only the number. Add your own text, {change} for the daily percentage change, or {date} for the UTC price date."
              >
                <Input
                  id="wardogs-gold-voice-format"
                  value={voiceFormat}
                  maxLength={GOLD_VOICE_FORMAT_LIMIT}
                  required
                  aria-invalid={!voiceFormatValid}
                  disabled={goldSave.loading}
                  onChange={(event) => {
                    setVoiceFormat(event.target.value);
                    setGoldSaved(false);
                  }}
                />
              </FormField>
              {!voiceFormatValid ? (
                <p className="text-sm text-destructive">
                  Enter a single-line name. Supported placeholders are{" "}
                  {"{price}, {change}, and {date}"}.
                </p>
              ) : gold ? (
                <p className="break-all text-sm text-muted-foreground">
                  Preview · {formatWardogsGoldChannelName(gold, voiceFormat)}
                </p>
              ) : null}
              <Button
                type="submit"
                disabled={
                  goldSave.loading ||
                  !goldDirty ||
                  !voiceFormatValid ||
                  Boolean(goldNeedsFeed && !goldAvailable)
                }
              >
                {goldSave.loading ? "Saving…" : "Save daily updates"}
              </Button>
              <PageFeedback
                error={goldSave.error}
                message={goldSaved ? "Daily update settings saved." : null}
              />
            </form>
          ) : null}
        </SettingsBlock>
      </div>
    </>
  );
}

function GoldPriceHistory({ gold: { latest, history } }: { gold: WardogsGoldStatus }) {
  const yesterday = history.find(({ ts }) => ts === latest.ts - 86_400_000);
  const high = Math.max(latest.price, ...history.map(({ price }) => price));
  return (
    <div className="space-y-4">
      <div>
        <p className="text-3xl font-semibold tabular-nums tracking-tight text-foreground sm:text-4xl">
          {number.format(latest.price)}
        </p>
        <p className="text-sm text-muted-foreground">
          Cash per gold bar · {day.format(latest.ts)} UTC
        </p>
        {yesterday ? (
          <p className="mt-1 text-sm tabular-nums">
            {percent.format(latest.price / yesterday.price - 1)} vs. yesterday
          </p>
        ) : null}
      </div>
      {history.length > 1 ? (
        <figure className="space-y-2">
          <figcaption className="text-sm font-medium">Price history (UTC)</figcaption>
          <ul className="space-y-1.5" aria-label="Cash per gold bar by UTC date">
            {history.map(({ ts, price }) => (
              <li
                key={ts}
                className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-2 text-xs tabular-nums"
              >
                <time dateTime={new Date(ts).toISOString()}>{day.format(ts)}</time>
                <div className="h-2 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                  <div
                    className="h-full rounded-sm bg-warning"
                    style={{ width: `${(price / high) * 100}%` }}
                  />
                </div>
                <span className="min-w-14 text-right">{number.format(price)}</span>
              </li>
            ))}
          </ul>
        </figure>
      ) : null}
    </div>
  );
}
