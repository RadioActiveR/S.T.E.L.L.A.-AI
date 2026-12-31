import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { makeBackup, restoreBackup } from "./backup";
import { DEFAULTS, type Settings } from "./Extras";

export function useBackup(settings: Settings, change: (s: Settings) => void, refresh: () => Promise<unknown>) {
  const [status, setStatus] = useState("");

  async function exportBackup() {
    try {
      const path = await invoke<string>("save_backup", { text: await makeBackup(settings) });
      setStatus(`Saved to ${path}`);
    } catch (e) {
      setStatus(`Export failed: ${e}`);
    }
  }

  async function importBackup(file: File) {
    try {
      const result = await restoreBackup(await file.text());
      change({ ...DEFAULTS, ...settings, ...result.settings });
      await refresh();
      setStatus(`Imported ${result.added} chats, your intelligence files and settings`);
    } catch (e) {
      setStatus(`Import failed: ${e}`);
    }
  }

  return { status, exportBackup, importBackup };
}
