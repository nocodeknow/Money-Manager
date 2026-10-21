export const settingsSectionIds = [
  "general",
  "security",
  "accounts",
  "people",
  "categories",
  "backup",
  "imports",
] as const;
export type SettingsSectionId = (typeof settingsSectionIds)[number];
