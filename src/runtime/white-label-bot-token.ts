/**
 * Canonical White-Label Bot token secret-reference resolution.
 *
 * Stored token references are either a plain environment binding name
 * (`WHITE_LABEL_BOT_GUILD_1_TOKEN`) or a Secrets Store reference
 * (`secrets-store:<store>:<binding>`); both resolve to the binding named by
 * the final segment. This is the single parser shared by the Node
 * composition roots and Gateway identity resolution.
 */
export function whiteLabelBotTokenBindingName(secretRef: string): string {
  const binding = secretRef.startsWith("secrets-store:") ? secretRef.split(":").at(-1) : secretRef;
  if (!binding) {
    throw new Error("White-Label Bot token secret reference is invalid.");
  }
  return binding;
}

export function resolveWhiteLabelBotToken(env: Record<string, unknown>, secretRef: string): string {
  const bindingName = whiteLabelBotTokenBindingName(secretRef);
  const token = env[bindingName];
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new Error(`White-Label Bot token binding ${bindingName} is not configured.`);
  }
  return token;
}
