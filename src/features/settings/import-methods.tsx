import { AgentImportControls } from "./agent-import";
import { useEffect, useState } from "react";
import type { ImportSettings, ImportPreferences } from "../../../shared/inbox";
import { Button } from "../../components/ui";
import { useLedgerStore } from "../../store";
import { SettingsSection, SettingRow } from "./settings-section";

export function ImportMethodsCard() {
  const { loadImportSettings, saveImportSettings } = useLedgerStore();
  const [settings, setSettings] = useState<ImportSettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void loadImportSettings()
      .then((value) => {
        if (active) {
          setSettings(value);
          setError("");
        }
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load import methods.");
      });
    return () => {
      active = false;
    };
  }, [loadImportSettings, attempt]);
  const toggle = async (method: ImportPreferences["enabledMethods"][number]) => {
    if (!settings || busy) return;
    setBusy(true);
    setError("");
    try {
      setSettings(
        await saveImportSettings({
          enabledMethods: settings.enabledMethods.includes(method) ? [] : [method],
        }),
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save import method.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsSection
      title="Import methods"
      description="Imported entries need Inbox approval before affecting balances."
    >
      <AgentImportControls />
      <p className="pt-4 text-sm font-medium text-sand-12">Manual imports</p>
      {error && (
        <div role="alert" className="py-3 text-sm text-red-11">
          {error}{" "}
          <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
            Retry
          </Button>
        </div>
      )}
      {!settings ? (
        <p className="py-4 text-sm text-sand-11">Loading import methods…</p>
      ) : (
        <>
          <SettingRow label="JSON upload" description="Every upload imports all entries again.">
            <Button
              role="switch"
              aria-label="JSON upload"
              aria-checked={settings.enabledMethods.includes("local-json")}
              disabled={busy}
              variant="secondary"
              onClick={() => void toggle("local-json")}
            >
              {settings.enabledMethods.includes("local-json") ? "On" : "Off"}
            </Button>
          </SettingRow>
          <SettingRow
            label="Google Sheets"
            description={
              settings.sheetsConfigured
                ? undefined
                : "Set up the Sheets connection on the server to enable syncing."
            }
          >
            <Button
              role="switch"
              aria-label="Google Sheets"
              aria-checked={settings.enabledMethods.includes("google-sheets")}
              disabled={busy || !settings.sheetsConfigured}
              variant="secondary"
              onClick={() => void toggle("google-sheets")}
            >
              {settings.enabledMethods.includes("google-sheets") ? "On" : "Off"}
            </Button>
          </SettingRow>
        </>
      )}
    </SettingsSection>
  );
}
