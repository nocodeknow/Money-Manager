import { KeyboardShortcutsButton } from "../../components/keyboard-shortcuts";
import { ClientAccessCard } from "./client-access";
import { ImportMethodsCard } from "./import-methods";
import { useNavigate } from "@tanstack/react-router";
import { Archive, Wallet, Users, Tags, ShieldCheck, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useId, useRef, type ComponentType, type KeyboardEvent } from "react";
import { Card, PageHeader } from "../../components/ui";
import { usePageSearch } from "../../navigation";
import { cn } from "../../utils/cn";
import { AccountSettings, PeopleSettings, CategorySettings } from "./ledger-management";
import { BackupCard } from "./backup-card";
import { PreferencesCard, SecurityCard } from "./preferences-security";
import { type SettingsSectionId } from "./section-ids";

const sections: {
  id: SettingsSectionId;
  label: string;
  group: string;
  icon: LucideIcon;
  panel: ComponentType;
}[] = [
  { id: "general", label: "General", group: "Preferences", icon: SlidersHorizontal, panel: PreferencesCard },
  { id: "security", label: "Security", group: "Preferences", icon: ShieldCheck, panel: SecurityCard },
  { id: "clients", label: "Client access", group: "Preferences", icon: Users, panel: ClientAccessCard },
  { id: "accounts", label: "Accounts", group: "Ledger", icon: Wallet, panel: AccountSettings },
  { id: "people", label: "People", group: "Ledger", icon: Users, panel: PeopleSettings },
  { id: "categories", label: "Categories", group: "Ledger", icon: Tags, panel: CategorySettings },
  {
    id: "imports",
    label: "Agent imports",
    group: "Data",
    icon: SlidersHorizontal,
    panel: ImportMethodsCard,
  },
  { id: "backup", label: "Backup and restore", group: "Data", icon: Archive, panel: BackupCard },
];
const groups = [...new Set(sections.map((section) => section.group))];

export function SettingsWorkspace() {
  const { params } = usePageSearch();
  const navigate = useNavigate();
  const selected = params.section ?? "general";
  const uid = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const select = (section: SettingsSectionId) => {
    void navigate({ to: "/settings", search: (previous) => ({ ...previous, section }), resetScroll: false });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const index = sections.findIndex((section) => section.id === selected);
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % sections.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
      next = (index + sections.length - 1) % sections.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = sections.length - 1;
    else return;
    event.preventDefault();
    select(sections[next].id);
    refs.current[sections[next].id]?.focus();
  };

  return (
    <>
      <PageHeader title="Settings" actions={<KeyboardShortcutsButton />} />
      <div className="grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
        <Card className="rounded-2xl p-2 shadow-none lg:sticky lg:top-8 lg:p-3">
          <div
            role="tablist"
            aria-label="Settings sections"
            aria-orientation="vertical"
            onKeyDown={onKeyDown}
            className="flex gap-1.5 overflow-x-auto scroll-thin pb-0.5 lg:grid lg:grid-cols-1 lg:content-start lg:gap-4 lg:overflow-visible lg:pb-0"
          >
            {groups.map((group) => (
              <div key={group} role="presentation" className="flex shrink-0 gap-1.5 lg:block">
                <p className="mb-1.5 hidden px-2 text-[11px] font-medium tracking-wide text-sand-11 uppercase lg:block">
                  {group}
                </p>
                <div className="flex gap-1.5 lg:block lg:space-y-1" role="presentation">
                  {sections
                    .filter((section) => section.group === group)
                    .map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        id={`${uid}-tab-${id}`}
                        aria-selected={selected === id}
                        aria-controls={`${uid}-panel-${id}`}
                        tabIndex={selected === id ? 0 : -1}
                        ref={(element) => {
                          refs.current[id] = element;
                        }}
                        onClick={() => select(id)}
                        className={cn(
                          "flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-sm whitespace-nowrap transition-colors lg:h-10 lg:w-full lg:gap-2.5 lg:px-2.5 lg:py-2",
                          selected === id
                            ? "border-teal-6 bg-teal-3 font-medium text-teal-12"
                            : "border-transparent text-sand-11 hover:bg-sand-2 hover:text-sand-12",
                        )}
                      >
                        <Icon
                          className={cn("size-4 shrink-0", selected === id && "text-teal-11")}
                          aria-hidden
                        />
                        {label}
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card className="min-w-0 overflow-hidden rounded-2xl shadow-none">
          {sections
            .filter(({ id }) => id === selected)
            .map(({ id, panel: Panel }) => (
              <div
                key={id}
                role="tabpanel"
                id={`${uid}-panel-${id}`}
                aria-labelledby={`${uid}-tab-${id}`}
                tabIndex={0}
                className="rounded-2xl"
              >
                <Panel />
              </div>
            ))}
        </Card>
      </div>
    </>
  );
}
