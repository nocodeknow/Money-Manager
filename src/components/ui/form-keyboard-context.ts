import { createContext, useContext } from "react";

function blankFields(scope: HTMLElement) {
  return Array.from(scope.querySelectorAll<HTMLElement>("input,textarea,button[data-field-value]")).filter(
    (element) =>
      !element.matches(":disabled,[readonly]") &&
      !element.closest("[hidden],[inert]") &&
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? !["radio", "checkbox", "hidden"].includes(element.type) && !element.value.trim()
        : !element.dataset.fieldValue),
  );
}

export function focusFirstBlank(scope: HTMLElement | null) {
  if (scope) blankFields(scope)[0]?.focus();
}

export const FormKeyboardContext = createContext<((field: HTMLElement) => void) | null>(null);

export const useFormKeyboard = () => useContext(FormKeyboardContext);

export function focusNextBlank(scope: HTMLElement, field: HTMLElement) {
  blankFields(scope)
    .find((candidate) => !!(field.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING))
    ?.focus();
}
