import js from "@eslint/js";
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
import refresh from "eslint-plugin-react-refresh";
export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "dist-demo/**",
      "coverage/**",
      "**/.wrangler/**",
      "private/**",
      "data/**",
      "cloudflare-bindings.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": hooks, "react-refresh": refresh },
    rules: {
      ...hooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: [
            "useStore",
            "useStoreActions",
            "useLedgerStore",
            "useImportStore",
            "useUI",
            "useDialogs",
            "useNotifications",
            "useFeedDrafts",
            "useAccountLabel",
            "typeMeta",
            "accountIcons",
            "accountKindLabel",
          ],
        },
      ],
    },
  },
);
