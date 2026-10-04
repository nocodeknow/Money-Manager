export const settingsSectionIds = [
  "general",
  "security",
  "accounts",
  "people",
  "categories",
  "backup",
] as const;
export type SettingsSectionId = (typeof settingsSectionIds)[number];
