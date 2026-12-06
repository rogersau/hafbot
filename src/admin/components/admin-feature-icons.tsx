import type { JSX } from "react";

import {
  ActivityIcon,
  AtSignIcon,
  BanIcon,
  BadgeDollarSignIcon,
  BotOffIcon,
  CalendarClockIcon,
  CircleUserRoundIcon,
  ClipboardListIcon,
  ImageIcon,
  LayoutDashboardIcon,
  Link2Icon,
  ListFilterIcon,
  LockIcon,
  MessagesSquareIcon,
  RadioIcon,
  SettingsIcon,
  ShieldIcon,
  StoreIcon,
  TicketIcon,
  TimerIcon,
  UserLockIcon,
  UsersIcon,
  UsersRoundIcon,
  VaultIcon,
  WebhookIcon,
  WrenchIcon,
} from "./ui/icons";

type FeatureIcon = (props: { className?: string }) => JSX.Element;

/** Icon for an admin route path, shared by the sidebar and feature directories. */
export const ADMIN_FEATURE_ICONS: Record<string, FeatureIcon> = {
  "/admin": (props) => <LayoutDashboardIcon {...props} />,
  "/admin/billing": (props) => <BadgeDollarSignIcon {...props} />,
  "/admin/troubleshooting": (props) => <WrenchIcon {...props} />,
  "/admin/channel-permissions": (props) => <LockIcon {...props} />,
  "/admin/profile": (props) => <CircleUserRoundIcon {...props} />,
  "/admin/blocklist": (props) => <ListFilterIcon {...props} />,
  "/admin/timed-roles": (props) => <TimerIcon {...props} />,
  "/admin/reaction-roles": (props) => <UserLockIcon {...props} />,
  "/admin/tickets": (props) => <TicketIcon {...props} />,
  "/admin/managed-messages": (props) => <MessagesSquareIcon {...props} />,
  "/admin/commerce": (props) => <BadgeDollarSignIcon {...props} />,
  "/admin/marketplace": (props) => <StoreIcon {...props} />,
  "/admin/lfg": (props) => <UsersIcon {...props} />,
  "/admin/clans": (props) => <UsersRoundIcon {...props} />,
  "/admin/suggestions": (props) => <MessagesSquareIcon {...props} />,
  "/admin/events": (props) => <CalendarClockIcon {...props} />,
  "/admin/wardogs": (props) => <RadioIcon {...props} />,
  "/admin/playercount": (props) => <UsersRoundIcon {...props} />,
  "/admin/player-link": (props) => <Link2Icon {...props} />,
  "/admin/evidence-vault": (props) => <VaultIcon {...props} />,
  "/admin/ban-cases": (props) => <BanIcon {...props} />,
  "/admin/audit-log": (props) => <ClipboardListIcon {...props} />,
  "/admin/guild-settings": (props) => <SettingsIcon {...props} />,
  "/admin/webhooks": (props) => <WebhookIcon {...props} />,
  "/admin/image-rules": (props) => <ImageIcon {...props} />,
  "/admin/bot-defense": (props) => <BotOffIcon {...props} />,
  "/admin/mention-protection": (props) => <AtSignIcon {...props} />,
  "/admin/member-verification": (props) => <UserLockIcon {...props} />,
  "/admin/automation": (props) => <ActivityIcon {...props} />,
  "/admin/content-feeds": (props) => <ActivityIcon {...props} />,
  "/admin/reputation": (props) => <ActivityIcon {...props} />,
  "/admin/chat-moderation": (props) => <MessagesSquareIcon {...props} />,
  "/admin/wardogs-community": (props) => <RadioIcon {...props} />,
  "/admin/server-levels": (props) => <ActivityIcon {...props} />,
};

export function AdminFeatureIcon({ path, className }: { path: string; className?: string }) {
  const Icon = ADMIN_FEATURE_ICONS[path] ?? ShieldIcon;
  return <Icon className={className} />;
}
