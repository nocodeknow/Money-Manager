import { createContext, useContext } from "react";
import type { BackgroundPreference } from "./lib/background";
import type { ThemePreference } from "./lib/theme";

export const ThemeContext = createContext<{
  backgroundOpacity: number;
  setBackgroundOpacity: (opacity: number) => void;
  background: BackgroundPreference;
  setBackground: (background: BackgroundPreference) => void;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
} | null>(null);

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeProvider is missing");
  return context;
}
