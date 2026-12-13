import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function cadenceHomeImage() {
  // Rendered offline by scripts/brand-assets.mjs with the same variable fonts as the page.
  const image = await readFile(join(process.cwd(), "public", "brand", "cadence", "home.png"));
  return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/png" } });
}
