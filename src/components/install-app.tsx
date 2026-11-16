import { Download } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { clearInstallPrompt, getInstallState, subscribeInstall } from "../lib/pwa";
import { Button } from "./ui/button";
import { Modal } from "./ui/modal";

export function InstallApp() {
  const { prompt, installed } = useSyncExternalStore(subscribeInstall, getInstallState);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  if (installed) return null;
  const install = async () => {
    if (!prompt) {
      setHelp(true);
      return;
    }
    setBusy(true);
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setHelp(true);
    } finally {
      clearInstallPrompt();
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        size="icon"
        icon={Download}
        className="size-11"
        aria-label="Install app"
        title="Install app"
        loading={busy}
        onClick={() => void install()}
      />
      {help && (
        <Modal title="Install Money Manager" onClose={() => setHelp(false)} width="max-w-sm">
          <div className="space-y-3 text-sm leading-6 text-sand-11">
            {!window.isSecureContext && (
              <p>Installation requires HTTPS. Open the secure app address to install it on your phone.</p>
            )}
            <p>On iPhone or iPad, open this app in Safari, tap Share, then Add to Home Screen.</p>
            <p>
              On Android or desktop, open your browser’s menu and choose Install app or Add to Home screen. If
              that option is missing, try Chrome or Edge.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
