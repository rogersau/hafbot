import { Badge, StatusDot } from "./ui/badge";

export function UnsavedChangesIndicator({ hasChanges }: { hasChanges: boolean }) {
  if (!hasChanges) return null;

  return (
    <Badge variant="warning">
      <StatusDot variant="warning" />
      Unsaved changes
    </Badge>
  );
}
