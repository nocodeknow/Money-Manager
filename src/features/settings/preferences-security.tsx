import { Check } from "lucide-react";
import { backgrounds, DEFAULT_BACKGROUND_OPACITY } from "../../lib/background";
import { cn } from "../../utils/cn";
import { Badge, Button, Select } from "../../components/ui";
import { useTheme } from "../../theme-context";
import { parseTheme } from "../../lib/theme";
import { SettingRow, SettingsGroup, SettingsSection } from "./settings-section";

export function PreferencesCard() {
  const { preference, setPreference, background, setBackground, backgroundOpacity, setBackgroundOpacity } =
    useTheme();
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
          description="Choose a theme and background. System default follows your device’s appearance. Liquid Glass is an optional light theme with frosted surfaces. Your choice is saved in this browser."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="pref-theme" className="mb-2 block text-sm font-medium text-sand-12">
                Theme
              </label>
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
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-sand-12">Background</legend>
              <div className="grid grid-cols-2 gap-3">
                {backgrounds.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={background === option.value}
                    onClick={() => setBackground(option.value)}
                    className={cn(
                      "overflow-hidden rounded-lg border bg-surface text-left motion-interactive hover:border-teal-8",
                      background === option.value ? "border-teal-9 ring-1 ring-teal-9" : "border-sand-6",
                    )}
                  >
                    <span
                      aria-hidden
                      className="background-preview block h-20 border-b border-sand-5"
                      data-background={option.value}
                    />
                    <span className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-sand-12">
                      {option.label}
                      {background === option.value && (
                        <Check className="size-4 shrink-0 text-teal-11" aria-hidden />
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="background-opacity" className="text-sm font-medium text-sand-12">
                    Background opacity
                  </label>
                  <output htmlFor="background-opacity" className="text-sm tabular-nums text-sand-12">
                    {backgroundOpacity}%
                  </output>
                </div>
                <input
                  id="background-opacity"
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={backgroundOpacity}
                  disabled={background === "plain"}
                  onChange={(event) => setBackgroundOpacity(Number(event.target.value))}
                  aria-describedby="background-opacity-help"
                  className="h-6 w-full cursor-pointer accent-teal-9 disabled:cursor-not-allowed disabled:opacity-40"
                />
                <div className="flex items-start justify-between gap-3">
                  <p id="background-opacity-help" className="text-xs text-sand-11">
                    {background === "plain"
                      ? "Choose a pattern to try the live preview."
                      : "Adjust live: 0% hides the pattern, 100% shows its full colour."}
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={background === "plain" || backgroundOpacity === DEFAULT_BACKGROUND_OPACITY}
                    onClick={() => setBackgroundOpacity(DEFAULT_BACKGROUND_OPACITY)}
                  >
                    Reset
                  </Button>
                </div>
              </div>
            </fieldset>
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
