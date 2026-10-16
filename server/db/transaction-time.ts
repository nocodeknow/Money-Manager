/** Historical imports have a date, but no original creation time. Use midnight in India. */
export function transactionDateTimestamp(date: string) {
  return new Date(`${date}T00:00:00+05:30`).toISOString();
}
