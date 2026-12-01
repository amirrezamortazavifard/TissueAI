/**
 * Joins an optional configured export/reports directory with a default filename
 * for Tauri `save({ defaultPath })` dialogs.
 */
export function defaultExportPath(
  reportsDir: string | undefined | null,
  filename: string
): string {
  const dir = (reportsDir || "").trim();
  if (!dir) return filename;
  const cleanDir = dir.replace(/[\\/]+$/, "");
  const sep = cleanDir.includes("\\") ? "\\" : "/";
  return `${cleanDir}${sep}${filename}`;
}
