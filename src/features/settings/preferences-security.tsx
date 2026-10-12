import { Badge, Select } from "../../components/ui";
import { useTheme } from "../../theme-context";
import { parseTheme } from "../../lib/theme";
import { SettingRow, SettingsGroup, SettingsSection } from "./settings-section";

export function PreferencesCard() {
  const { preference, setPreference } = useTheme();
  return (
    <SettingsSection title="General">
      <div className="divide-y divide-sand-5">
        <SettingsGroup title="Currency" description="Amounts are displayed in Indian rupees.">
          <div className="max-w-xs">
            <Select
              id="pref-currency"
              value="INR"
              disabled
              aria-label="Currency"
              onValueChange={() => undefined}
            >
              <option value="INR">INR · Indian rupee (₹)</option>
            </Select>
          </div>
        </SettingsGroup>
        <SettingsGroup
          title="Appearance"
          description="Choose a theme. System default follows your device’s appearance. Liquid Glass is an optional light theme with frosted surfaces. Your choice is saved in this browser."
        >
          <div className="max-w-xs">
            <Select
              id="pref-theme"
              aria-label="Appearance"
              value={preference}
              onValueChange={(value) => setPreference(parseTheme(value))}
            >
              <option value="system">System default</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="glass">Liquid Glass</option>
            </Select>
          </div>
        </SettingsGroup>
      </div>
    </SettingsSection>
  );
}

export function SecurityCard() {
  return (
    <SettingsSection
      title="Security"
      description="Passcode protection and remembered browser sessions are planned for v2."
      action={<Badge tone="sand">Planned for v2</Badge>}
    >
      <div className="divide-y divide-sand-5">
        <SettingRow
          label="Passcode lock"
          htmlFor="pref-passcode"
          description="Require a passcode when opening the app on a new browser."
        >
          <label className="inline-flex cursor-not-allowed items-center gap-2.5 text-sm text-sand-11">
            <input
              id="pref-passcode"
              type="checkbox"
              role="switch"
              checked={false}
              readOnly
              disabled
              className="peer sr-only"
              aria-label="Passcode lock"
            />
            <span
              aria-hidden
              className="relative inline-flex h-6 w-11 shrink-0 rounded-full bg-sand-6 transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-teal-9 peer-checked:after:translate-x-5 peer-disabled:opacity-60 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal-9"
            />
            Not active
          </label>
        </SettingRow>
        <SettingRow
          label="Browser session"
          htmlFor="pref-session"
          description="How long this browser stays signed in."
        >
          <Select
            id="pref-session"
            aria-label="Browser session"
            value="90"
            disabled
            onValueChange={() => undefined}
            className="w-full sm:w-48"
          >
            <option value="90">90 days</option>
          </Select>
        </SettingRow>
      </div>
    </SettingsSection>
  );
}
