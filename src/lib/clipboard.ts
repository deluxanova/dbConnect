import { writeText, readText } from "@tauri-apps/plugin-clipboard-manager";

const CLEAR_DELAY_MS = 30_000;

export async function copyWithAutoClear(value: string, isSecret: boolean): Promise<void> {
  await writeText(value);
  if (!isSecret) return;
  setTimeout(async () => {
    try {
      const current = await readText();
      if (current === value) {
        await writeText("");
      }
    } catch {
      // clipboard read may fail if permission was revoked; nothing to clean up in that case
    }
  }, CLEAR_DELAY_MS);
}
