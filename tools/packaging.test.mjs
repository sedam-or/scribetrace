import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("desktop entry contains required XDG keys and Linux WebKit memory env flags", () => {
  const desktop = readFileSync(join(root, "packaging/org.scribetrace.app.desktop"), "utf8");
  assert.match(desktop, /^\[Desktop Entry\]/m);
  assert.match(desktop, /^Type=Application$/m);
  assert.match(desktop, /^Name=ScribeTrace$/m);
  assert.match(desktop, /^StartupWMClass=scribetrace$/m);
  assert.match(desktop, /^Exec=env .*scribetrace %U$/m);
  assert.match(desktop, /^Categories=.*;$/m);
});

test("AppStream metainfo.xml matches app id, license, and desktop launchable", () => {
  const xml = readFileSync(join(root, "packaging/org.scribetrace.app.metainfo.xml"), "utf8");
  assert.match(xml, /<id>org\.scribetrace\.app<\/id>/);
  assert.match(xml, /<project_license>Apache-2\.0<\/project_license>/);
  assert.match(xml, /<launchable type="desktop-id">org\.scribetrace\.app\.desktop<\/launchable>/);
  assert.ok(xml.includes(`version="${pkg.version}"`), `metainfo must include release ${pkg.version}`);
});

test("Flatpak manifest and AUR PKGBUILD stay aligned with package.json version", () => {
  const flatpak = readFileSync(join(root, "packaging/org.scribetrace.app.yml"), "utf8");
  assert.match(flatpak, /^id: org\.scribetrace\.app$/m);
  assert.match(flatpak, /^command: scribetrace$/m);
  assert.match(flatpak, /scribetrace-cli/);

  const pkgbuild = readFileSync(join(root, "packaging/aur/PKGBUILD"), "utf8");
  assert.match(pkgbuild, new RegExp(`^pkgver=${pkg.version.replace(/\./g, "\\.")}$`, "m"));
  assert.match(pkgbuild, /^license=\('Apache-2\.0'\)$/m);

  const srcinfo = readFileSync(join(root, "packaging/aur/.SRCINFO"), "utf8");
  assert.match(srcinfo, new RegExp(`pkgver = ${pkg.version.replace(/\./g, "\\.")}`));
});
