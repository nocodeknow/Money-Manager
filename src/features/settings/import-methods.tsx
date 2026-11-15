import { AgentImportControls } from "./agent-import";
import { SettingsSection } from "./settings-section";

export function ImportMethodsCard() {
  return (
    <SettingsSection
      title="Agent imports"
      description="Your agent delivers entries to Inbox. Review and approve them before they affect balances."
    >
      <AgentImportControls />
    </SettingsSection>
  );
}
