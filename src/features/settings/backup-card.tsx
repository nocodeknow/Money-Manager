import { Download, Upload } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent } from "react";
import {
  MAX_BACKUP_BYTES,
  parseBackup,
  type LedgerBackup,
  type RestorePreview,
} from "../../../shared/backup";
import { Button, Field, Input, Modal } from "../../components/ui";
import { useStore } from "../../store";
import { SettingRow, SettingsSection } from "./settings-section";

function downloadBackup(backup: LedgerBackup) {
  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  if (blob.size > MAX_BACKUP_BYTES) throw new Error("This backup exceeds the 8 MiB restore limit.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = `money-manager-backup-${backup.exportedOn}.json`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
interface Review {
  backup: LedgerBackup;
  preview: RestorePreview;
  filename: string;
  requestId: string;
}
export function BackupCard() {
  const { exportBackup, previewRestore, restoreBackup } = useStore();
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef(false);
  const [busy, setBusy] = useState<"export" | "preview" | "restore" | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [hasCopy, setHasCopy] = useState(false);
  const uid = useId();
  const exportData = async () => {
    if (operation.current) return;
    operation.current = true;
    setBusy("export");
    setError("");
    setStatus("");
    try {
      const backup = await exportBackup();
      downloadBackup(backup);
      setStatus(`Backup download started · ${backup.data.transactions.length} saved transactions.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not download your backup.");
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || operation.current) return;
    operation.current = true;
    setBusy("preview");
    setError("");
    setStatus("");
    setReview(null);
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error("Choose a backup no larger than 8 MiB.");
      let input: unknown;
      try {
        input = JSON.parse(await file.text());
      } catch {
        throw new Error("This file does not contain valid JSON.");
      }
      let backup: LedgerBackup;
      try {
        backup = parseBackup(input);
      } catch {
        throw new Error(
          "This file is not a valid supported Money Manager backup. Your ledger has not changed.",
        );
      }
      const preview = await previewRestore(backup);
      setConfirmation("");
      setHasCopy(false);
      setReview({ backup, preview, filename: file.name, requestId: crypto.randomUUID() });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not review your backup.");
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const restore = async () => {
    if (!review || confirmation !== "REPLACE" || !hasCopy || operation.current) return;
    operation.current = true;
    setBusy("restore");
    setError("");
    try {
      await restoreBackup({
        backup: review.backup,
        expectedRevision: review.preview.revision,
        requestId: review.requestId,
        confirm: "REPLACE",
      });
      setStatus(`Ledger restored · ${review.preview.incoming.transactions} transactions.`);
      setReview(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not restore your backup.");
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const refreshReview = async () => {
    if (!review || operation.current) return;
    operation.current = true;
    setBusy("preview");
    setError("");
    try {
      const preview = await previewRestore(review.backup);
      setReview({ ...review, preview, requestId: crypto.randomUUID() });
      setConfirmation("");
      setHasCopy(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not review your backup.");
    } finally {
      operation.current = false;
      setBusy(null);
    }
  };
  const close = () => {
    if (!operation.current) {
      setReview(null);
      setError("");
    }
  };
  return (
    <SettingsSection
      title="Backup and restore"
      description="Keep a complete copy of your ledger and restore it when needed."
    >
      {!review && error && (
        <p role="alert" className="pt-4 text-sm text-red-11">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="pt-4 text-sm text-teal-11">
          {status}
        </p>
      )}
      <SettingRow
        label="Download full backup"
        description="Fetches the latest saved accounts, people, nested categories, opening balances, archive flags, notes and transactions from your database."
      >
        <Button
          icon={Download}
          loading={busy === "export"}
          disabled={!!busy || !!review}
          onClick={() => void exportData()}
        >
          Download backup
        </Button>
      </SettingRow>
      <div className="border-t border-sand-5">
        <SettingRow
          label="Restore full backup"
          description="Replaces your entire ledger. Choose a Money Manager JSON backup (up to 8 MiB), review its contents, then confirm."
        >
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            aria-label="Backup file"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => void chooseFile(event)}
            disabled={!!busy || !!review}
          />
          <Button
            icon={Upload}
            loading={busy === "preview"}
            disabled={!!busy || !!review}
            onClick={() => fileInput.current?.click()}
          >
            Choose backup
          </Button>
        </SettingRow>
      </div>
      {review && (
        <Modal
          title="Review ledger restore"
          description="Your current ledger will be replaced and pending Inbox entries cleared after you confirm."
          onClose={close}
          busy={!!busy}
          scrollBody
          footer={
            <>
              <Button variant="ghost" disabled={!!busy} onClick={close}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={busy === "restore"}
                disabled={!!busy || confirmation !== "REPLACE" || !hasCopy}
                onClick={() => void restore()}
              >
                Replace ledger
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="break-words text-sm text-sand-12">
              {review.filename}
              <span className="mt-1 block text-xs text-sand-11">
                Exported {review.backup.exportedOn} · INR · India
              </span>
            </p>
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">Current ledger compared with the backup</caption>
              <thead>
                <tr className="border-b border-sand-5 text-sand-11">
                  <th className="py-2 text-left font-medium" scope="col">
                    Contents
                  </th>
                  <th className="py-2 text-right font-medium" scope="col">
                    Current
                  </th>
                  <th className="py-2 text-right font-medium" scope="col">
                    Backup
                  </th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["accounts", "Accounts"],
                    ["people", "People"],
                    ["categories", "Categories"],
                    ["transactions", "Transactions"],
                    ["allocations", "Journal allocations"],
                    ["archived", "Archived ledgers"],
                  ] as const
                ).map(([key, label]) => (
                  <tr key={key} className="border-b border-sand-4">
                    <th scope="row" className="py-2 text-left font-normal text-sand-12">
                      {label}
                    </th>
                    <td className="py-2 text-right">{review.preview.current[key]}</td>
                    <td className="py-2 text-right">{review.preview.incoming[key]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {review.preview.incoming.transactions === 0 && (
              <p className="text-sm text-amber-11">
                This backup contains no transactions. Restoring it will remove all current entries.
              </p>
            )}
            {error && (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-red-11">
                  {error}
                </p>
                <Button size="sm" disabled={!!busy} onClick={() => void refreshReview()}>
                  Review again
                </Button>
              </div>
            )}
            <Button
              size="sm"
              icon={Download}
              loading={busy === "export"}
              disabled={!!busy}
              onClick={() => void exportData()}
            >
              Download current backup
            </Button>
            {status && (
              <p role="status" className="text-sm text-teal-11">
                {status}
              </p>
            )}
            <fieldset disabled={!!busy} className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-sand-12">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={hasCopy}
                  onChange={(event) => setHasCopy(event.target.checked)}
                />
                I have a backup of my current ledger and understand it will be replaced.
              </label>
              <Field label="Type REPLACE to confirm" htmlFor={`${uid}-confirm`}>
                <Input
                  id={`${uid}-confirm`}
                  autoComplete="off"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </Field>
            </fieldset>
          </div>
        </Modal>
      )}
    </SettingsSection>
  );
}
