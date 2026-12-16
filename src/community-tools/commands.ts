import type { DiscordCommandDefinition } from "../discord-commands";
export const COMMUNITY_COMMAND_DEFINITIONS: DiscordCommandDefinition[] = [
  {
    name: "custom",
    description: "Use one of this server's custom replies",
    options: [
      {
        type: 3,
        name: "name",
        description: "Custom command name shown by the server admins",
        required: true,
        max_length: 40,
      },
    ],
  },
];
