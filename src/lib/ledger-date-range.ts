import { addDays } from "./format";

export const ledgerDatePresets = [
  { value: "all", label: "All time" },
  { value: "7", label: "7 Days" },
  { value: "15", label: "15 Days" },
  { value: "30", label: "30 Days" },
  { value: "custom", label: "Custom" },
] as const;

/** Presets include today; native inputs and URL ranges never extend beyond today. */
export function ledgerDateRange(period: string, from: string, to: string, today: string): [string, string] {
  switch (period) {
    case "7":
    case "15":
    case "30":
      return [addDays(today, -(Number(period) - 1)), today];
    case "custom":
      return [from > today ? today : from, to > today ? today : to];
    default:
      return ["", ""];
  }
}
