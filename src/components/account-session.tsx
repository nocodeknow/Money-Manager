import { useState } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "../auth-context";
import { Button } from "./ui";
import { SettingRow } from "../features/settings/settings-section";

export function AccountSession() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!auth || auth.status.mode !== "cloud" || !auth.status.user) return null;
  return (
    <SettingRow label="Sign out" description="End your session in this browser.">
      <div>
        <Button
          variant="secondary"
          icon={LogOut}
          loading={busy}
          aria-label="Sign out"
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
          Sign out
        </Button>
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-11">
            {error}
          </p>
        )}
      </div>
    </SettingRow>
  );
}
