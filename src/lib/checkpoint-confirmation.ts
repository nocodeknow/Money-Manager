import type { CheckpointWarning } from "../../shared/checkpoints";
export const CHECKPOINT_CONFIRM_EVENT = "money-manager:confirm-checkpoint";
export const CHECKPOINT_CHANGED_EVENT = "money-manager:checkpoints-changed";
export interface CheckpointConfirmationRequest {
  warning: CheckpointWarning;
  resolve: (confirmed: boolean) => void;
}
export function confirmCheckpoint(warning: CheckpointWarning): Promise<boolean> {
  return new Promise((resolve) => {
    const event = new CustomEvent<CheckpointConfirmationRequest>(CHECKPOINT_CONFIRM_EVENT, {
      detail: { warning, resolve },
      cancelable: true,
    });
    // Fail closed if a caller has no confirmation UI mounted.
    if (window.dispatchEvent(event)) resolve(false);
  });
}
