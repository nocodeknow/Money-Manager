# UI conventions

Use shared UI components from `src/components/ui` throughout the app. Extend an existing shared component before introducing a new one; do not duplicate component implementations or calendar styling in individual pages.

Use the shared `DatePicker` and `DateRangePicker` with native browser date inputs. Do not add a custom calendar. Browser locale controls the native input display; display dates elsewhere as DD-MM-YYYY and keep ISO dates for storage and API values.

Use the shared `Select` or `Combobox` for every dropdown. Both use the Category/Account dropdown appearance and behavior; do not introduce native browser selects or separate dropdown designs.

Date inputs must reject future dates and respect field minimum/maximum dates.
