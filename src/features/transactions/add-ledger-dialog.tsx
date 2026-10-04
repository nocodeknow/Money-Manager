import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button, Field, Input, Modal, Select, accountKindLabel } from "../../components/ui";
import { nextId } from "../../state/store-model";
import { useLedgerStore } from "../../store";
import type { AccountKind } from "../../types";
import { ledgerSchema, parseAmount } from "./form-schemas";

import type { ToastFn } from "./dialog-types";

export function AddLedgerDialog({
  mode,
  onClose,
  toast,
}: {
  mode: "account" | "person";
  onClose: () => void;
  toast: ToastFn;
}) {
  const { state, addAccount, addPerson } = useLedgerStore();
  const uid = useId();
  const [newId] = useState(() => nextId(mode === "account" ? "acc" : "per"));
  const [posting, setPosting] = useState(false);
  const f = (n: string) => `${uid}-${n}`;
  const {
    control,
    setValue,
    clearErrors,
    handleSubmit,
    setError: setFormError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(
      ledgerSchema(mode, [...state.accounts.map((a) => a.name), ...state.people.map((p) => p.name)]),
    ),
    defaultValues: { name: "", kind: "bank" as AccountKind, opening: "0" },
  });
  const { name, kind, opening } = useWatch({ control }) as {
    name: string;
    kind: AccountKind;
    opening: string;
  };
  const error = errors.name?.message ?? "";
  const openErr = errors.opening?.message ?? "";
  const setName = (name: string) => setValue("name", name);
  const setKind = (kind: AccountKind) => setValue("kind", kind);
  const setOpening = (opening: string) => setValue("opening", opening);
  const setError = () => clearErrors("name");
  const setOpenErr = () => clearErrors("opening");
  const submit = handleSubmit(
    async (values) => {
      setPosting(true);
      try {
        const n = values.name.trim();
        if (mode === "account") {
          await addAccount(n, values.kind, parseAmount(values.opening), undefined, newId);
          toast(`Account added · ${n}`, "success");
        } else {
          await addPerson(n, newId);
          toast(`Person added · ${n}. Their balance starts at ₹0.`, "success");
        }
        onClose();
      } catch (error) {
        setFormError("root", {
          message: error instanceof Error ? error.message : "Could not save the ledger.",
        });
      } finally {
        setPosting(false);
      }
    },
    (errors) => {
      document.getElementById(f(Object.keys(errors)[0] === "opening" ? "open" : "name"))?.focus();
    },
  );

  return (
    <Modal
      title={mode === "account" ? "Add account" : "Add person"}
      description="Saved to your ledger and available after reloading."
      onClose={onClose}
      busy={isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant="primary" loading={isSubmitting} type="submit" form={f("form")}>
            {mode === "account" ? "Add account" : "Add person"}
          </Button>
        </>
      }
    >
      <form id={f("form")} onSubmit={submit} noValidate className="space-y-4">
        {errors.root?.message && (
          <p role="alert" className="text-sm text-red-11">
            {errors.root.message}
          </p>
        )}
        <fieldset disabled={posting} className="space-y-4">
          <Field label="Name" htmlFor={f("name")} error={error}>
            <Input
              id={f("name")}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError();
              }}
              placeholder={mode === "account" ? "e.g. Kotak Savings" : "e.g. Ananya Rao"}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? `${f("name")}-err` : undefined}
              autoComplete="off"
            />
          </Field>
          {mode === "account" ? (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Type" htmlFor={f("kind")}>
                <Select id={f("kind")} value={kind} onValueChange={(value) => setKind(value as AccountKind)}>
                  {(Object.keys(accountKindLabel) as AccountKind[]).map((k) => (
                    <option key={k} value={k}>
                      {accountKindLabel[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Opening balance (₹)" htmlFor={f("open")} error={openErr}>
                <Input
                  id={f("open")}
                  inputMode="decimal"
                  value={opening}
                  onChange={(e) => {
                    setOpening(e.target.value);
                    setOpenErr();
                  }}
                  className="tabular-nums"
                  aria-invalid={!!openErr || undefined}
                  aria-describedby={openErr ? `${f("open")}-err` : undefined}
                />
              </Field>
            </div>
          ) : (
            <p className="text-[13px] text-sand-11">
              A person’s balance is derived from transfers: if it’s positive they owe you, if it’s negative
              you owe them.
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
