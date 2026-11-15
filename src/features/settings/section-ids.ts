export const settingsSectionIds = [
  "general",
  "security",
  "clients",
  "accounts",
  "people",
  "categories",
  "backup",
  "imports",
] as const;
export type SettingsSectionId = (typeof settingsSectionIds)[number];
