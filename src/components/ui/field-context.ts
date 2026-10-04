import { createContext, useContext } from "react";
export interface FieldContextValue {
  id: string;
  label: string;
  invalid: boolean;
  describedBy?: string;
}
export const FieldContext = createContext<FieldContextValue | null>(null);
export const useField = () => useContext(FieldContext);
