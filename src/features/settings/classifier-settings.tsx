import { useEffect, useState } from "react";
import type { ClassifierSettings, ClassifierSettingsWrite } from "../../../shared/live-classification";
import { Button, Field, Input, Switch } from "../../components/ui";
import { apiRepository } from "../../data/repository";
import { SettingsGroup } from "./settings-section";

const api = apiRepository.classification;

export function ClassifierSettingsForm() {
  const [settings, setSettings] = useState<ClassifierSettings | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void api.loadSettings().then(
      (result) => {
        if (active) setSettings(result);
      },
      (failure: Error) => {
        if (active) setError(failure.message);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const update = (patch: Partial<ClassifierSettings>) => {
    setSettings((current) => current && { ...current, ...patch });
    setMessage("");
    setError("");
  };

  async function submit(action: "save" | "test") {
    if (!settings || busy) return;
    const input: ClassifierSettingsWrite = {
      enabled: settings.enabled,
      model: settings.model,
      baseUrl: settings.baseUrl,
      ...(key.trim() ? { apiKey: key.trim() } : {}),
    };
    setBusy(action);
    setError("");
    setMessage("");
    try {
      if (action === "save") {
        setSettings(await api.saveSettings(input));
        setKey("");
        setMessage("Classification settings saved.");
      } else {
        await api.testConnection(input);
        setMessage("Connection succeeded.");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update classification settings.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsGroup
      title="Live classification"
      description="Your AI provider receives the alert, active accounts, reconciliation checkpoint, pending Inbox entries, and up to 100 recent ledger transactions."
    >
      {!settings ? (
        error ? (
          <div role="alert" className="flex items-center gap-3 text-sm text-red-11">
            {error}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </Button>
          </div>
        ) : (
          <p className="text-sm text-sand-11">Loading classification settings…</p>
        )
      ) : (
        <form
          className="grid max-w-2xl gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit("save");
          }}
        >
          <Switch
            label="Enable live classification"
            checked={settings.enabled}
            disabled={Boolean(busy)}
            onCheckedChange={(enabled) => update({ enabled })}
          />
          <Field
            htmlFor="classifier-base-url"
            label="API base URL"
            hint="Use the HTTPS base URL of an OpenAI-compatible Chat Completions provider."
          >
            <Input
              type="url"
              maxLength={512}
              disabled={Boolean(busy)}
              value={settings.baseUrl}
              onChange={(event) => update({ baseUrl: event.target.value })}
            />
          </Field>
          <Field htmlFor="classifier-model" label="Model">
            <Input
              maxLength={200}
              disabled={Boolean(busy)}
              value={settings.model}
              onChange={(event) => update({ model: event.target.value })}
            />
          </Field>
          <Field
            htmlFor="classifier-api-key"
            label="API key"
            hint={
              settings.maskedKey
                ? "Enter a key to replace the saved key or when switching endpoints."
                : undefined
            }
          >
            <Input
              type="password"
              autoComplete="new-password"
              maxLength={512}
              value={key}
              placeholder={settings.maskedKey ?? ""}
              disabled={Boolean(busy)}
              onChange={(event) => {
                setKey(event.target.value);
                update({});
              }}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-11">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="text-sm text-sand-11">
              {message}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={Boolean(busy)} loading={busy === "save"}>
              Save settings
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(busy)}
              loading={busy === "test"}
              onClick={() => void submit("test")}
            >
              Test connection
            </Button>
          </div>
        </form>
      )}
    </SettingsGroup>
  );
}
