import { createContext } from "react";

export const FullScreenLoadingContext = createContext<((label: string) => () => void) | null>(null);
