import { AgentImportControls } from "./agent-import";
import { SettingsSection } from "./settings-section";

export function ImportMethodsCard() {
  return (
    <SettingsSection
      title="Agent imports"
    >
      <AgentImportControls />
    </SettingsSection>
  );
}
