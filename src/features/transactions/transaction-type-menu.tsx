import { Segmented, typeMeta } from "../../components/ui";
import type { TxType } from "../../types";

export function TransactionTypeMenu({
  value,
  onChange,
  types = ["expense", "income", "transfer", "split"],
}: {
  value: TxType;
  types?: TxType[];
  onChange: (type: TxType) => void;
}) {
  return (
    <Segmented
      label="Transaction type"
      className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto"
      value={value}
      onChange={onChange}
      options={types.map((type) => ({
        value: type,
        label: typeMeta[type].label,
        icon: typeMeta[type].icon,
      }))}
    />
  );
}
