import { useId, useRef, useState, type FormEvent } from "react";
import { categoryIsArchived, categoryIsWithin } from "../../../shared/categories";
import { accountWriteSchema, categoryWriteSchema, personWriteSchema } from "../../../shared/contracts";
import {
  AccountChip,
  PersonChip,
  CategoryChip,
  Switch,
  Button,
  Field,
  Input,
  Modal,
  Select,
  accountKindLabel,
} from "../../components/ui";
import { DatePicker } from "../../components/ui/date-picker";
import { TODAY } from "../../lib/format";
import { accountDetail } from "../../lib/account-detail";
import { balancesAsOf, categoryPath } from "../../lib/ledger";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { Account, AccountKind, Category, Person } from "../../types";
import { SettingsSection } from "./settings-section";

type Mode = "account" | "person" | "category";
type RecordType = Account | Person | Category;
const labels = { account: "Accounts", person: "People", category: "Categories" };

export function AccountSettings() {
  return <LedgerManagement mode="account" />;
}
export function PeopleSettings() {
  return <LedgerManagement mode="person" />;
}
export function CategorySettings() {
  return <LedgerManagement mode="category" />;
}

export function LedgerManagement({ mode }: { mode: Mode }) {
  const { state, setLedgerArchived } = useLedgerStore();
  const records: RecordType[] =
    mode === "account" ? state.accounts : mode === "person" ? state.people : state.categories;
  const balances = balancesAsOf(state.accounts, state.people, state.transactions, "9999-12-31");
  const [editor, setEditor] = useState<{ record?: RecordType } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const toggleArchive = async (record: RecordType) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(record.id);
    setError("");
    setStatus("");
    try {
      await setLedgerArchived(record.id, !record.archived);
      setStatus(`${record.name} ${record.archived ? "restored" : "archived"}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update the ledger.");
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };
  const visible = records.filter((record) =>
    mode === "category" ? showArchived || !record.archived : !!record.archived === showArchived,
  );
  const renderActions = (record: RecordType) => (
    <div className="flex justify-end gap-1">
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Edit ${"parentId" in record ? categoryPath(record.id, state.categories) : record.name}`}
        disabled={!!pending}
        onClick={() => setEditor({ record })}
      >
        Edit
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`${record.archived ? "Restore" : "Archive"} ${"parentId" in record ? categoryPath(record.id, state.categories) : record.name}`}
        disabled={!!pending || (mode !== "category" && !record.archived && balances.get(record.id) !== 0)}
        title={
          mode !== "category" && !record.archived && balances.get(record.id) !== 0
            ? mode === "account"
              ? "An account must have a zero balance before it can be archived."
              : "A person must have a zero balance before they can be archived."
            : undefined
        }
        loading={pending === record.id}
        onClick={() => void toggleArchive(record)}
      >
        {record.archived ? "Restore" : "Archive"}
      </Button>
    </div>
  );
  return (
    <SettingsSection
      title={labels[mode]}
      action={
        <Button size="sm" onClick={() => setEditor({})} disabled={!!pending}>
          Add {mode}
        </Button>
      }
    >
      <div className="flex items-center justify-between gap-3 py-4">
        <p className="text-sm text-sand-11">
          {records.filter((record) => !record.archived).length} active ·{" "}
          {records.filter((record) => record.archived).length} archived
        </p>
        <Switch label="Show archived" checked={showArchived} onCheckedChange={setShowArchived} />
      </div>
      {error && (
        <p role="alert" className="pb-3 text-sm text-red-11">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="pb-3 text-sm text-teal-11">
          {status}
        </p>
      )}
      {mode === "category" ? (
        <div className="divide-y divide-sand-5">
          {(["expense", "income"] as const).map((kind) => {
            const categories = state.categories
              .filter((category) => category.kind === kind && (showArchived || !category.archived))
              .sort((a, b) =>
                categoryPath(a.id, state.categories).localeCompare(categoryPath(b.id, state.categories)),
              );

            return (
              <section key={kind} aria-label={kind === "expense" ? "Expense" : "Income"} className="py-4">
                <h3 className="mb-2 text-sm font-semibold text-sand-12">
                  {kind === "expense" ? "Expense" : "Income"}
                </h3>
                <ul className="divide-y divide-sand-4">
                  {categories.map((category) => (
                    <li
                      key={category.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                      style={{
                        paddingLeft: `${categoryPath(category.id, state.categories).split(" › ").length * 16 - 16}px`,
                      }}
                    >
                      <CategoryChip category={category} className="size-7" />
                      <p className="min-w-0 flex-1 break-words text-sm font-medium text-sand-12">
                        {category.name}
                        {state.categories.some((child) => child.parentId === category.id) && (
                          <span className="ml-2 text-xs font-normal text-sand-11">
                            Group · subcategories only
                          </span>
                        )}
                        {category.archived && (
                          <span className="ml-2 text-xs font-normal text-sand-11">Archived</span>
                        )}
                      </p>
                      {renderActions(category)}
                    </li>
                  ))}
                </ul>
                {!categories.length && (
                  <p className="py-3 text-sm text-sand-11">No {kind} categories to show.</p>
                )}
              </section>
            );
          })}
        </div>
      ) : visible.length > 0 ? (
        <div className="overflow-x-auto pb-4">
          <table className="w-full text-left text-sm" aria-label={labels[mode]}>
            <thead>
              <tr className="border-b border-sand-5 text-xs text-sand-11">
                <th scope="col" className="px-3 py-3 font-medium">
                  Name
                </th>
                {mode === "account" && (
                  <th scope="col" className="px-3 py-3 font-medium">
                    Account type
                  </th>
                )}
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id} className="border-b border-sand-4 transition-colors hover:bg-sand-2">
                  <th scope="row" className="px-3 py-3 font-medium text-sand-12">
                    <span className="inline-flex items-center gap-2.5">
                      {"kind" in record && "openingBalance" in record ? (
                        <AccountChip kind={record.kind} account={record} className="size-7" />
                      ) : (
                        <PersonChip name={record.name} balance={balances.get(record.id)} className="size-7" />
                      )}
                      <span>{record.name}</span>
                    </span>
                  </th>
                  {mode === "account" && "kind" in record && "openingBalance" in record && (
                    <td className="px-3 py-3 text-sand-11">
                      <span className="inline-flex items-center gap-2 whitespace-nowrap">
                        <span className="text-xs">{accountKindLabel[record.kind]}</span>
                      </span>
                    </td>
                  )}
                  <td className="px-3 py-3">{renderActions(record)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!visible.length && (
        <p className="py-6 text-sm text-sand-11">
          No {mode !== "category" ? (showArchived ? "archived " : "active ") : ""}
          {labels[mode].toLowerCase()} to show.
        </p>
      )}
      {editor && (
        <LedgerEditor
          mode={mode}
          record={editor.record}
          onClose={() => setEditor(null)}
          onDeleted={(name) => {
            setStatus(`${name} deleted.`);
            setError("");
            setEditor(null);
          }}
          onSaved={(name) => {
            setStatus(`${name} saved.`);
            setError("");
            setEditor(null);
          }}
        />
      )}
    </SettingsSection>
  );
}

function LedgerEditor({
  mode,
  record,
  onClose,
  onSaved,
  onDeleted,
}: {
  mode: Mode;
  record?: RecordType;
  onClose: () => void;
  onSaved: (name: string) => void;
  onDeleted: (name: string) => void;
}) {
  const { state, saveAccount, savePerson, saveCategory, deleteLedger } = useLedgerStore();
  const uid = useId();
  const [stableId] = useState(() => nextId(mode === "account" ? "acc" : mode === "person" ? "per" : "exp"));
  const [name, setName] = useState(record?.name ?? "");
  const [kind, setKind] = useState<AccountKind | "expense" | "income">(
    record && "kind" in record ? record.kind : mode === "category" ? "expense" : "bank",
  );
  const [opening, setOpening] = useState(
    record && "openingBalance" in record ? String(record.openingBalance) : "0",
  );
  const [openedOn, setOpenedOn] = useState(record && "openedOn" in record ? record.openedOn : TODAY);
  const [detail, setDetail] = useState(record && "detail" in record ? accountDetail(record.detail) : "");
  const [parentId, setParentId] = useState(record && "parentId" in record ? (record.parentId ?? "") : "");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const id =
    record?.id ?? (mode === "category" && kind === "income" ? stableId.replace(/^exp_/, "inc_") : stableId);
  const parents = state.categories.filter(
    (category) =>
      category.kind === kind &&
      !categoryIsWithin(category.id, id, state.categories) &&
      (!state.transactions.some((tx) => tx.lines.some((line) => line.ledgerId === category.id)) ||
        (record && "parentId" in record && record.parentId === category.id)) &&
      (!categoryIsArchived(category.id, state.categories) ||
        (record?.archived && "parentId" in record && category.id === record.parentId)),
  );
  const hasEntries =
    !!record &&
    state.transactions.some(
      (tx) =>
        tx.accountId === id ||
        tx.toAccountId === id ||
        tx.categoryId === id ||
        tx.categoryIds?.includes(id) ||
        tx.lines.some((line) => line.ledgerId === id),
    );
  const hasChildren = state.categories.some((category) => category.parentId === id);
  const deleteReason = hasEntries
    ? "This has entries and cannot be deleted."
    : hasChildren
      ? "Move or delete child categories first."
      : undefined;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = async () => {
    if (!record || saving.current || deleteReason) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await deleteLedger(id);
      onDeleted(record.name);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete this item.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    setError("");
    if (!name.trim()) {
      setError("Enter a name.");
      document.getElementById(`${uid}-name`)?.focus();
      return;
    }
    if (mode !== "category" && !/^-?\d+(\.\d{1,2})?$/.test(opening.trim())) {
      setError("Opening balance must be a number with at most two decimal places.");
      document.getElementById(`${uid}-opening`)?.focus();
      return;
    }
    const base = { id, name };
    const balance = /^-?\d+(\.\d{1,2})?$/.test(opening.trim()) ? Number(opening) : NaN;
    const parsed =
      mode === "category"
        ? categoryWriteSchema.safeParse({ ...base, kind, parentId: parentId || null })
        : mode === "account"
          ? accountWriteSchema.safeParse({
              ...base,
              kind,
              openingBalance: balance,
              openedOn,
              detail: detail.trim() || undefined,
            })
          : personWriteSchema.safeParse({ ...base, openingBalance: balance, openedOn });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the form values.");
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      if (mode === "account") await saveAccount(accountWriteSchema.parse(parsed.data), !record);
      else if (mode === "person") await savePerson(personWriteSchema.parse(parsed.data), !record);
      else await saveCategory(categoryWriteSchema.parse(parsed.data), !record);
      onSaved(parsed.data.name);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save changes.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`${record ? "Edit" : "Add"} ${mode}`}
      description="Changes are saved to your ledger."
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {record && (
            <Button
              variant="ghost"
              className="mr-auto text-red-11 hover:text-red-11"
              disabled={busy || !!deleteReason}
              title={deleteReason}
              onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}
            >
              {confirmDelete ? "Confirm delete" : "Delete"}
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => (confirmDelete ? setConfirmDelete(false) : onClose())}
          >
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={`${uid}-form`} loading={busy}>
            Save changes
          </Button>
        </>
      }
    >
      <form id={`${uid}-form`} noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm text-red-11">
            {error}
          </p>
        )}
        <fieldset disabled={busy} className="space-y-4">
          <Field label="Name" htmlFor={`${uid}-name`}>
            <Input
              id={`${uid}-name`}
              data-autofocus
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
            />
          </Field>
          {mode !== "person" && (
            <Field label={mode === "account" ? "Account type" : "Type"} htmlFor={`${uid}-kind`}>
              <Select
                id={`${uid}-kind`}
                value={kind}
                disabled={mode === "category" && !!record}
                onValueChange={(value) => {
                  setKind(value as typeof kind);
                  if (mode === "category") setParentId("");
                }}
              >
                {mode === "category" ? (
                  <>
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </>
                ) : (
                  (Object.keys(accountKindLabel) as AccountKind[]).map((value) => (
                    <option key={value} value={value}>
                      {accountKindLabel[value]}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          )}
          {mode === "category" ? (
            <Field label="Parent category" htmlFor={`${uid}-parent`}>
              <Select id={`${uid}-parent`} value={parentId} onValueChange={(value) => setParentId(value)}>
                <option value="">None (top level)</option>
                {parents.map((category) => (
                  <option key={category.id} value={category.id}>
                    {categoryPath(category.id, state.categories)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Opening balance (₹)" htmlFor={`${uid}-opening`}>
                  <Input
                    id={`${uid}-opening`}
                    inputMode="decimal"
                    value={opening}
                    onChange={(e) => setOpening(e.target.value)}
                  />
                </Field>
                <Field label="Opening date" htmlFor={`${uid}-date`}>
                  <DatePicker
                    id={`${uid}-date`}
                    label="Opening date"
                    value={openedOn}
                    onChange={setOpenedOn}
                  />
                </Field>
              </div>
              <p className="text-xs leading-5 text-sand-11">
                Opening corrections change balances from this date. The date must be on or before the first
                transaction.
                {mode === "person" &&
                  " A positive balance means they owe you; a negative balance means you owe them."}
              </p>
              {mode === "account" && (
                <Field label="Details (optional)" htmlFor={`${uid}-detail`}>
                  <Input
                    id={`${uid}-detail`}
                    value={detail}
                    maxLength={1000}
                    onChange={(e) => setDetail(e.target.value)}
                  />
                </Field>
              )}
            </>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
