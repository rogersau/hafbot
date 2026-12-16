import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

export type ProductDialogRequest =
  | { kind: "unsaved"; continueAction: () => void }
  | {
      kind: "confirm";
      title: string;
      description: string;
      confirmLabel: string;
      action: () => void;
    };

export default function ManagedMessageDialog({
  request,
  returnFocus,
  loading,
  onClose,
  onConfirm,
  onUnsavedSave,
}: {
  request: ProductDialogRequest;
  returnFocus: HTMLButtonElement | null;
  loading: boolean;
  onClose: () => void;
  onConfirm: (request: ProductDialogRequest) => void;
  onUnsavedSave: () => Promise<void>;
}) {
  const unsaved = request.kind === "unsaved";
  const title = unsaved ? "Unsaved changes" : request.title;
  const actionLabel = unsaved ? "Discard and continue" : request.confirmLabel;

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            if (returnFocus?.isConnected && !returnFocus.disabled) {
              event.preventDefault();
              returnFocus.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {unsaved
                ? "Your editor contains unsaved changes. Choose how to continue."
                : request.description}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={onClose}>
              {unsaved ? "Keep editing" : "Cancel"}
            </Button>
            {unsaved ? (
              <Button
                type="button"
                variant="outline"
                loading={loading}
                onClick={() => void onUnsavedSave()}
              >
                Save and continue
              </Button>
            ) : null}
            <Button
              type="button"
              variant={
                unsaved ||
                (request.kind === "confirm" &&
                  request.confirmLabel.toLowerCase().includes("delete"))
                  ? "destructive"
                  : "default"
              }
              loading={loading}
              onClick={() => onConfirm(request)}
            >
              {actionLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="sr-only" aria-hidden="true">
        <span>{title}</span>
        <button type="button" onClick={() => onConfirm(request)}>
          {actionLabel}
        </button>
      </div>
    </>
  );
}
