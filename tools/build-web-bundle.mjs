// Packages the static official website (website/) at `/` and the Web Sandbox (dist/) at `/app/`
// into `dist-pages/` for zero-runtime static hosting (Cloudflare Pages, GitHub Pages, Netlify).
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = join(root, "dist-pages");
const websiteDir = join(root, "website");
const appDistDir = join(root, "dist");

if (!existsSync(websiteDir)) {
  console.error("Missing website/ directory.");
  process.exit(1);
}
if (!existsSync(appDistDir)) {
  console.error("Missing dist/ directory. Run `pnpm build` first.");
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
cpSync(websiteDir, outDir, { recursive: true });
cpSync(appDistDir, join(outDir, "app"), { recursive: true });
console.log("Built unified web deployment bundle at dist-pages/");
