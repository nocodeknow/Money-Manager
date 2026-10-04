import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { Combobox, type ComboboxOption } from "./combobox";
import { useField } from "./field-context";

// Preserve declarative options while sharing the Category/Account dropdown implementation.
function collectOptions(children: ReactNode, group?: string, disabled = false): ComboboxOption[] {
  const options: ComboboxOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: string; label?: string; disabled?: boolean; children?: ReactNode }>(child))
      return;
    if (child.type === Fragment) {
      options.push(...collectOptions(child.props.children, group, disabled));
    } else if (child.type === "optgroup") {
      options.push(
        ...collectOptions(child.props.children, child.props.label, disabled || !!child.props.disabled),
      );
    } else if (child.type === "option") {
      const label = Children.toArray(child.props.children).join("");
      options.push({
        value: String(child.props.value ?? label),
        label,
        group,
        disabled: disabled || child.props.disabled,
      });
    }
  });
  return options;
}

export function Select({
  id,
  value,
  onValueChange,
  children,
  disabled,
  className,
  "aria-label": label,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const field = useField();
  return (
    <Combobox
      id={id}
      label={label ?? field?.label ?? "Select"}
      value={value}
      options={collectOptions(children)}
      onChange={onValueChange}
      disabled={disabled}
      className={className}
      invalid={invalid}
      describedBy={describedBy}
      clearable={false}
    />
  );
}
