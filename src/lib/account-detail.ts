/** Suppress generated migration narration while keeping user-written account details. */
export function accountDetail(detail?: string): string {
  return detail && !/^opening master account for\b/i.test(detail.trim()) ? detail : "";
}
