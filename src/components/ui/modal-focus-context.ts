import { createContext, type RefObject } from "react";
/** Preserve the original opener across lazy dialog loading and review queue transitions. */
export const ModalFocusContext = createContext<RefObject<HTMLElement | null> | null>(null);
