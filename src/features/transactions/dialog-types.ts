import type { InboxItem } from "../../../shared/inbox";
export type ToastTone = "success" | "info" | "error";
export type ToastFn = (message: string, tone?: ToastTone) => void;

export interface InboxReview {
  item: InboxItem;
  onApproved: () => void;
}
