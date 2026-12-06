export function UpgradeBanner({
  supportInvite,
  message,
}: {
  supportInvite: string | null;
  message?: string;
}) {
  const text = message ?? "You have reached the free-tier limit.";
  const suffix = message ? "" : " for unlimited entries.";
  return (
    <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
      <p>
        {text}{" "}
        {supportInvite ? (
          <a
            href={supportInvite}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline hover:text-foreground"
          >
            Upgrade to premium
          </a>
        ) : (
          "Upgrade to premium"
        )}{" "}
        {suffix}
      </p>
    </div>
  );
}
