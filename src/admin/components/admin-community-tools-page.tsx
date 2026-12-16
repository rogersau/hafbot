import { useRef, useState } from "react";
import {
  customReplySchema,
  recurringMessageSchema,
  type AutomationConfig,
  type ConfigSnapshot,
} from "../../community-tools/config";
import { createAdminLoaderClient } from "../lib/admin-loader-client";
import { useAdminApi } from "../hooks/use-admin-api";
import { useGuildResources } from "../hooks/use-guild-resources";
import { AdminPageHeader } from "./admin-page-header";
import { FormField, SectionHeader, SettingsBlock } from "./admin-form-layout";
import { ChannelSelect, MultiRoleSelect } from "./guild-resource-select";
import { NavigationGuard } from "./navigation-guard";
import { UnsavedChangesIndicator } from "./unsaved-changes-indicator";
import { NoGuildSelected } from "./no-guild-selected";
import { PageFeedback } from "./page-feedback";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Textarea } from "./ui/textarea";

export interface CommunityToolsLoaderData extends ConfigSnapshot {
  guildId: string;
  status?: { deliveries: Array<Record<string, unknown>> };
}
interface Props {
  selectedGuildId: string;
  selectedWorkspaceId: string;
  initialData?: CommunityToolsLoaderData | null;
}
const FEATURE_LABEL = "Custom Replies and Schedules";
const FEATURE_DESCRIPTION = "Answer common questions and repeat announcements on a schedule.";
export const AdminAutomationPage = (props: Props) => <CommunityToolsPage {...props} />;
function CommunityToolsPage(props: Props & { feature?: "automation" }) {
  if (!props.selectedGuildId) return <NoGuildSelected feature={FEATURE_LABEL} />;
  if (!props.initialData || props.initialData.guildId !== props.selectedGuildId)
    return <PageFeedback error="Settings could not be loaded. Refresh this page to try again." />;
  return (
    <CommunityToolsEditor
      key={`${props.selectedWorkspaceId}:${props.selectedGuildId}:automation`}
      {...props}
      initialData={props.initialData}
    />
  );
}
function CommunityToolsEditor({
  selectedGuildId,
  selectedWorkspaceId,
  initialData,
}: Props & { initialData: CommunityToolsLoaderData }) {
  const [config, setConfigState] = useState<AutomationConfig>(initialData.config);
  const [saved, setSaved] = useState(initialData.config);
  const [revision, setRevision] = useState(initialData.revision);
  const [message, setMessage] = useState<string | null>(null);
  const setConfig = (value: AutomationConfig) => {
    setConfigState(value);
    setMessage(null);
  };
  const api = useAdminApi();
  const saving = useRef(false);
  const { resources, loading: resourcesLoading } = useGuildResources(
    selectedWorkspaceId,
    selectedGuildId,
  );
  const channels = resources?.textChannels ?? [];
  const roles = resources?.roles ?? [];
  const dirty = JSON.stringify(config) !== JSON.stringify(saved);
  const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  async function save() {
    if (saving.current) return;
    saving.current = true;
    const snapshot = config;
    try {
      await api.run(async () => {
        const result = await createAdminLoaderClient().postJson<ConfigSnapshot>(
          `/admin/api/community-automation`,
          { config: snapshot, revision },
          { guildId: selectedGuildId, workspaceId: selectedWorkspaceId },
        );
        setConfig(result.config);
        setSaved(result.config);
        setRevision(result.revision);
        setMessage("Settings saved.");
      });
    } finally {
      saving.current = false;
    }
  }
  const enabled = (label: string, value: boolean, onChange: (value: boolean) => void) => (
    <label className="flex items-center gap-2">
      <Switch aria-label={label} checked={value} onCheckedChange={onChange} />
      {label}
    </label>
  );
  return (
    <section className="admin-feature-page space-y-6">
      <AdminPageHeader title={FEATURE_LABEL} description={FEATURE_DESCRIPTION} />
      <NavigationGuard hasChanges={dirty} />
      <UnsavedChangesIndicator hasChanges={dirty} />
      <PageFeedback error={api.error} message={message} />
      <fieldset disabled={api.loading} className="space-y-6">
        {enabled(`Enable ${FEATURE_LABEL}`, config.enabled, (value) =>
          setConfig({ ...config, enabled: value }),
        )}
        <SectionHeader
          title="Custom replies"
          description="Match member messages or invoke a reply with /custom name. Use {user} for the member mention."
        />
        {config.commands.map((command, index) => {
          const update = (change: Partial<typeof command>) =>
            setConfig({
              ...config,
              commands: config.commands.map((item, i) =>
                i === index ? { ...item, ...change } : item,
              ),
            });
          return (
            <SettingsBlock key={index}>
              <div className="flex justify-between gap-3">
                {enabled(`Enable reply ${index + 1}`, command.enabled, (value) =>
                  update({ enabled: value }),
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setConfig({
                      ...config,
                      commands: config.commands.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove reply
                </Button>
              </div>
              <FormField label="Command name">
                <Input
                  value={command.id}
                  maxLength={40}
                  onChange={(event) => update({ id: event.target.value })}
                />
              </FormField>
              <FormField label="Message trigger">
                <Input
                  value={command.trigger}
                  maxLength={100}
                  onChange={(event) => update({ trigger: event.target.value })}
                />
              </FormField>
              <FormField label="Match">
                <select
                  className="admin-input"
                  value={command.match}
                  onChange={(event) =>
                    update({ match: event.target.value as typeof command.match })
                  }
                >
                  <option value="exact">Exact message</option>
                  <option value="prefix">Starts with</option>
                  <option value="contains">Contains</option>
                </select>
              </FormField>
              <FormField label="Reply">
                <Textarea
                  value={command.response}
                  maxLength={1800}
                  onChange={(event) => update({ response: event.target.value })}
                />
              </FormField>
              <FormField label="Allowed channels (empty means all)">
                <MultiChannelPicker
                  channels={channels}
                  value={command.channelIds}
                  onChange={(channelIds) => update({ channelIds })}
                />
              </FormField>
              <FormField label="Required roles (any selected role)">
                <MultiRoleSelect
                  roles={roles}
                  value={command.requiredRoleIds}
                  onChange={(requiredRoleIds) => update({ requiredRoleIds })}
                />
              </FormField>
              <FormField label="Member cooldown in seconds">
                <Input
                  type="number"
                  min={5}
                  max={86400}
                  value={command.cooldownSeconds}
                  onChange={(event) => update({ cooldownSeconds: Number(event.target.value) })}
                />
              </FormField>
            </SettingsBlock>
          );
        })}
        <Button
          type="button"
          variant="outline"
          disabled={config.commands.length >= 50}
          onClick={() =>
            setConfig({
              ...config,
              commands: [
                ...config.commands,
                customReplySchema.parse({
                  id: newId("reply"),
                  trigger: "!connect",
                  response: "Ask a server admin to add your connection details.",
                }),
              ],
            })
          }
        >
          Add custom reply
        </Button>
        <SectionHeader
          title="Recurring messages"
          description="Publish once per interval from the chosen start time. Missed intervals are skipped rather than replayed. Role notifications are opt in."
        />
        {config.schedules.map((schedule, index) => {
          const update = (change: Partial<typeof schedule>) =>
            setConfig({
              ...config,
              schedules: config.schedules.map((item, i) =>
                i === index ? { ...item, ...change } : item,
              ),
            });
          return (
            <SettingsBlock key={schedule.id}>
              <div className="flex justify-between gap-3">
                {enabled(`Enable schedule ${index + 1}`, schedule.enabled, (value) =>
                  update({ enabled: value }),
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setConfig({
                      ...config,
                      schedules: config.schedules.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove schedule
                </Button>
              </div>
              <FormField label="Destination">
                <ChannelSelect
                  channels={channels}
                  value={schedule.channelId}
                  onChange={(channelId) => update({ channelId })}
                />
              </FormField>
              <FormField label="Message">
                <Textarea
                  value={schedule.content}
                  maxLength={1800}
                  onChange={(event) => update({ content: event.target.value })}
                />
              </FormField>
              <FormField label="Repeat every (minutes)">
                <Input
                  type="number"
                  min={15}
                  max={43200}
                  value={schedule.intervalMinutes}
                  onChange={(event) => update({ intervalMinutes: Number(event.target.value) })}
                />
              </FormField>
              <FormField label="First publication (UTC)">
                <Input
                  type="datetime-local"
                  value={new Date(schedule.startsAtMs).toISOString().slice(0, 16)}
                  onChange={(event) => {
                    const startsAtMs = Date.parse(`${event.target.value}:00Z`);
                    if (Number.isFinite(startsAtMs)) update({ startsAtMs });
                  }}
                />
              </FormField>
              <FormField label="Notify roles">
                <MultiRoleSelect
                  roles={roles}
                  value={schedule.notifyRoleIds}
                  onChange={(notifyRoleIds) => update({ notifyRoleIds })}
                />
              </FormField>
            </SettingsBlock>
          );
        })}
        <Button
          type="button"
          variant="outline"
          disabled={config.schedules.length >= 10}
          onClick={() =>
            setConfig({
              ...config,
              schedules: [
                ...config.schedules,
                recurringMessageSchema.parse({
                  id: newId("schedule"),
                  channelId: channels[0]?.id ?? "1",
                  content: "Your community announcement",
                  intervalMinutes: 1440,
                  startsAtMs: Date.now() + 60000,
                }),
              ],
            })
          }
        >
          Add recurring message
        </Button>
        <Button
          type="button"
          disabled={!dirty || api.loading || resourcesLoading}
          onClick={() => void save()}
        >
          {api.loading ? "Saving…" : "Save settings"}
        </Button>
      </fieldset>
      {initialData.status && (
        <div>
          <SectionHeader title="Recent deliveries" />
          {initialData.status.deliveries
            .filter((entry) => entry.feature === "automation")
            .slice(0, 10)
            .map((entry) => (
              <p key={String(entry.id)}>
                {String(entry.status)}
                {entry.last_error ? ` — ${String(entry.last_error)}` : ""}
              </p>
            ))}
        </div>
      )}
    </section>
  );
}
function MultiChannelPicker({
  channels,
  value,
  onChange,
}: {
  channels: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <select
      className="admin-input"
      multiple
      aria-label="Selected channels"
      value={value}
      onChange={(event) =>
        onChange(Array.from(event.target.selectedOptions).map((option) => option.value))
      }
    >
      {channels.map((channel) => (
        <option key={channel.id} value={channel.id}>
          #{channel.name}
        </option>
      ))}
    </select>
  );
}
