import { createContext, useContext } from "react";
import type { InboxItem } from "../shared/inbox";

export interface InboxState {
  items: InboxItem[];
  loading: boolean;
  error: string;
}
export const InboxContext = createContext<(InboxState & { refresh: () => Promise<InboxItem[]> }) | null>(
  null,
);
export function useInbox() {
  const inbox = useContext(InboxContext);
  if (!inbox) throw new Error("StoreProvider is missing");
  return inbox;
}
