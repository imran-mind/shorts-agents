// E49: draws one card: node scripts/card.mjs <props.json> <out.jpg>. The bundle of src/cards is made once and reused.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { remotion, VIDEO } from "./remotion.mjs";

const [props, out] = process.argv.slice(2);
try {
  const key = createHash("sha256").update(readFileSync(join(VIDEO, "src", "cards", "index.tsx"))).digest("hex").slice(0, 12);
  const dir = join(VIDEO, ".bundle-cards", key);
  if (!existsSync(join(dir, "index.html"))) {
    const tmp = `${dir}.tmp-${process.pid}`;
    await remotion(["bundle", "src/cards/index.tsx", "--out-dir", tmp, "--log=error"], { quiet: true });
    try {
      renameSync(tmp, dir);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // drawn at the same time: the other one won
    }
  }
  const browser = process.env.CARD_BROWSER ? [`--browser-executable=${process.env.CARD_BROWSER}`] : [];
  await remotion(["still", dir, "Card", out, `--props=${props}`, "--image-format=jpeg", "--jpeg-quality=92", "--log=error", ...browser], { quiet: true });
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
