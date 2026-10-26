import { useState } from "react";
import { Button, Card, CardHeader, Field, Input, Modal, PageHeader } from "../components/ui";
import { Combobox } from "../components/ui/combobox";
import { DateRangePicker } from "../components/ui/date-range-picker";
import { DatePicker } from "../components/ui/date-picker";
import { useLedgerStore } from "../store";
import { TODAY } from "../lib/format";
export default function Components() {
  const {
    state: { accounts: seedAccounts, categories: seedCategories },
  } = useLedgerStore();
  const [category, setCategory] = useState("");
  const [account, setAccount] = useState("");
  const [date, setDate] = useState(TODAY);
  const [range, setRange] = useState({ from: "", to: "" });
  const [dialog, setDialog] = useState(false);
  return (
    <>
      <PageHeader
        title="Component preview"
        subtitle="Reusable controls and form states. Check keyboard behavior, long labels, errors, and narrow layouts."
      />
      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <CardHeader title="Shared controls" />
          <div className="space-y-4 px-5 pb-5">
            <Field label="Category" htmlFor="preview-category">
              <Combobox
                id="preview-category"
                label="Category"
                value={category}
                onChange={setCategory}
                placeholder="Select a category…"
                options={seedCategories
                  .filter((c) => c.parentId && c.kind === "expense")
                  .map((c) => ({
                    value: c.id,
                    label: c.name,
                    group: seedCategories.find((p) => p.id === c.parentId)?.name,
                  }))}
              />
            </Field>
            <Field label="Account" htmlFor="preview-account">
              <Combobox
                id="preview-account"
                label="Account"
                value={account}
                onChange={setAccount}
                placeholder="Select an account…"
                options={seedAccounts.map((a) => ({ value: a.id, label: a.name }))}
              />
            </Field>
            <Field label="Date" htmlFor="preview-date">
              <DatePicker id="preview-date" label="Date" value={date} onChange={setDate} max={TODAY} />
            </Field>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-sand-12">Date range</p>
              <DateRangePicker {...range} onChange={setRange} />
            </div>
            <Button onClick={() => setDialog(true)}>Preview dialog</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="Form states" />
          <div className="space-y-4 px-5 pb-5">
            <Field label="Long label example" htmlFor="preview-long">
              <Input id="preview-long" value="A long description to check truncation and layout" readOnly />
            </Field>
            <Field
              label="Validation example"
              htmlFor="preview-error"
              error="Choose a value before continuing."
            >
              <Input id="preview-error" aria-invalid aria-describedby="preview-error-err" />
            </Field>
            <Field label="Disabled field" htmlFor="preview-disabled">
              <Input id="preview-disabled" disabled placeholder="Unavailable" />
            </Field>
            <Button loading>Saving…</Button>
          </div>
        </Card>
      </div>
      {dialog && (
        <Modal
          title="Dialog preview"
          description="Check focus, Escape, and the controls together."
          onClose={() => setDialog(false)}
          footer={<Button onClick={() => setDialog(false)}>Close</Button>}
        >
          <Field label="Category" htmlFor="modal-category">
            <Combobox
              id="modal-category"
              label="Category"
              value={category}
              onChange={setCategory}
              options={seedCategories.filter((c) => c.parentId).map((c) => ({ value: c.id, label: c.name }))}
            />
          </Field>
        </Modal>
      )}
    </>
  );
}
