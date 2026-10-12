import type { ReactNode } from "react";
import { FormKeyboardContext, focusNextBlank } from "./form-keyboard-context";
export function FormKeyboardProvider({
  children,
  scope,
}: {
  children: ReactNode;
  scope: { current: HTMLElement | null };
}) {
  return (
    <FormKeyboardContext.Provider
      value={(field) => {
        if (scope.current) focusNextBlank(scope.current, field);
      }}
    >
      {children}
    </FormKeyboardContext.Provider>
  );
}
