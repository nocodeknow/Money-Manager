import type { InboxItem } from "../../../shared/inbox";
export type ToastTone = "success" | "info" | "error";
export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}
export type ToastFn = (message: string, tone?: ToastTone, options?: { action?: ToastAction }) => void;

export interface InboxReview {
  item: InboxItem;
  onApproved: () => void;
}
