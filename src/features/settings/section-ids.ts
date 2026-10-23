export const settingsSectionIds = [
  "general",
  "security",
  "accounts",
  "people",
  "categories",
  "checkpoints",
  "backup",
  "imports",
] as const;
export type SettingsSectionId = (typeof settingsSectionIds)[number];
