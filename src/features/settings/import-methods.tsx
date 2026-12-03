import { useAuth } from "../../auth-context";
import { ClassifierSettingsForm } from "./classifier-settings";
import { AgentImportControls } from "./agent-import";
import { SettingsSection } from "./settings-section";

export function ImportMethodsCard() {
  const auth = useAuth();
  return (
    <SettingsSection title="Agent imports">
      <AgentImportControls />
      {auth?.status.mode === "cloud" && auth.status.user?.role === "admin" && <ClassifierSettingsForm />}
    </SettingsSection>
  );
}
