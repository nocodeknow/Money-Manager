import type { ReactNode } from "react";
import { NavigationProvider, useNavigation } from "./navigation";
import { DialogProvider, useDialogs } from "./providers/dialogs";
import { NotificationProvider, useNotifications } from "./providers/notifications";
export type { RouteParams } from "./navigation";
export function UIProvider({ children }: { children: ReactNode }) {
  return (
    <NavigationProvider>
      <NotificationProvider>
        <DialogProvider>{children}</DialogProvider>
      </NotificationProvider>
    </NavigationProvider>
  );
}
/** Compatibility facade; each responsibility is owned by its own provider. */
export function useUI() {
  return { ...useNavigation(), ...useDialogs(), toast: useNotifications() };
}
