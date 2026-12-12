# KRR GLOBAL WordPress Updates & Safe Uninstall Policy

## Upgrading the Plugin or Theme
1. Create a database + `krr-private/` backup before uploading new packages.
2. Upload the new `krr-global-school-management.zip` via **Plugins -> Add New Plugin -> Upload Plugin** and click **Replace current with uploaded**.
3. `Installer::maybe_upgrade()` automatically checks `krr_global_db_version` and applies only unapplied versioned migrations without overwriting existing tables or records.
4. Theme updates (`krr-global-theme.zip`) affect only presentation templates; all schools, students, marks, payments, and receipts remain untouched inside the Core Plugin.

## Safe Uninstall Guarantee
Deactivating or deleting the plugin via WordPress **preserves all database tables and private files by default** (`krr_global_purge_on_uninstall` defaults to `false`). Data is removed only if an administrator explicitly enables purge before deleting.
