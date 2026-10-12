import type { SimpleTxType } from "../../types";

export interface TransactionAccountDraft {
  from: string;
  to: string;
}

export interface TransactionAccountDraftHandle {
  read: () => TransactionAccountDraft;
  write: (draft: TransactionAccountDraft, type: SimpleTxType) => void;
}
