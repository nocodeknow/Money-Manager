import { useState } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "../auth-context";
import { Button } from "./ui";
import { cn } from "../utils/cn";

export function AccountSession({ collapsed }: { collapsed: boolean }) {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!auth || auth.status.mode !== "cloud" || !auth.status.user) return null;
  return (
    <div className="mt-auto border-t border-sand-5 pt-4">
      <p className={cn("mb-2 break-all px-3 text-xs text-sand-11 max-lg:hidden", collapsed && "hidden")}>
        {auth.status.user.email}
      </p>
      <Button
        variant="ghost"
        icon={LogOut}
        loading={busy}
        aria-label="Sign out"
        title="Sign out"
        className={cn(
          "w-full justify-start max-lg:justify-center max-lg:px-0",
          collapsed && "justify-center px-0",
        )}
        onClick={() => {
          if (busy) return;
          setBusy(true);
          setError("");
          void auth.signOut().catch(() => {
            setBusy(false);
            setError("Could not sign out. Please retry.");
          });
        }}
      >
        <span className={cn("max-lg:hidden", collapsed && "hidden")}>Sign out</span>
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-11">
          {error}
        </p>
      )}
    </div>
  );
}
