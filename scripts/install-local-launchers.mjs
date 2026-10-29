import { mkdir, writeFile, rm, copyFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import process from "node:process";
import console from "node:console";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(project, "scripts/local-app.sh");
const boot = process.argv.includes("--boot");
const development = process.argv.includes("--dev");
if (boot && development) throw new Error("Choose --dev for development or --boot for production.");
const args = process.argv.slice(2).filter((value) => value !== "--boot" && value !== "--dev");
if (args.length > 1) throw new Error("Expected one optional staging directory and --dev or --boot.");
const staging = args[0];
const config = staging || process.env.XDG_CONFIG_HOME || join(process.env.HOME, ".config");
const data = staging || process.env.XDG_DATA_HOME || join(process.env.HOME, ".local/share");
const serviceDir = join(config, "systemd/user");
const applications = join(data, "applications");
const icons = join(data, "icons/hicolor/scalable/apps");

// systemd and desktop entries have different quoting rules from shell commands.
const systemdQuote = (value) =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$")}"`;
const desktopQuote = (value) =>
  `"${value.replaceAll("\\", "\\\\\\\\").replaceAll('"', '\\\\"').replaceAll("`", "\\\\`").replaceAll("$", "\\\\$").replaceAll("%", "%%")}"`;
if ([project, config, data, process.execPath].some((value) => /[\r\n]/.test(value))) {
  throw new Error("Launcher paths cannot contain line breaks.");
}
await mkdir(serviceDir, { recursive: true });
await mkdir(applications, { recursive: true });
await mkdir(icons, { recursive: true });
await copyFile(join(project, "src/assets/logo.svg"), join(icons, "money-manager-local.svg"));
await writeFile(
  join(serviceDir, "money-manager-local.service"),
  `[Unit]
Description=Money Manager local app
${boot ? "After=network.target" : "PartOf=graphical-session.target"}

[Service]
Type=exec
Environment=${systemdQuote(`PATH=${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`)}
ExecStart=/bin/bash ${systemdQuote(script)} ${development ? "develop" : "serve"}
KillMode=control-group
KillSignal=SIGTERM
SuccessExitStatus=143
TimeoutStopSec=30
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`,
);

await writeFile(
  join(applications, "money-manager.desktop"),
  `[Desktop Entry]
Version=1.0
Type=Application
Name=Money Manager
Comment=Open or stop your local ledger
Exec=/bin/bash ${desktopQuote(script)} manage${development ? " --dev" : ""}
Icon=money-manager-local
Terminal=false
Categories=Office;Finance;
StartupNotify=false
StartupWMClass=money-manager
`,
);
await rm(join(applications, "money-manager-stop.desktop"), { force: true });
if (!staging) {
  execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
  if (boot)
    execFileSync("systemctl", ["--user", "enable", "money-manager-local.service"], { stdio: "inherit" });
  if (!boot)
    execFileSync("gtk-update-icon-cache", ["--force", "--ignore-theme-index", join(data, "icons/hicolor")], {
      stdio: "inherit",
    });
}
console.log(`Installed the Money Manager launcher in ${applications}`);
