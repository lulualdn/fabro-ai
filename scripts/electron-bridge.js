// Writes latest.yml / latest-linux.yml (electron-builder format) pointing at the 0.3 Tauri packages, so 0.1/0.2
// (Electron) find the update. Windows 0.1.66 then runs Fabro-Installer.exe --update, which reads latest.yml,
// downloads the Tauri setup, uninstalls the Electron app (data kept) and installs 0.3.
// Usage: node scripts/electron-bridge.js <version> <dir with the downloaded release files>
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const [version, dir] = process.argv.slice(2);
const sha512 = (f) => crypto.createHash('sha512').update(fs.readFileSync(f)).digest('base64');
const files = fs.readdirSync(dir);
function yml(file) {
  const p = path.join(dir, file); const size = fs.statSync(p).size; const h = sha512(p);
  return `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${h}\n    size: ${size}\npath: ${file}\nsha512: ${h}\nreleaseDate: '${new Date().toISOString()}'\n`;
}
const win = files.find((f) => /_x64-setup\.exe$/.test(f));
const lin = files.find((f) => /_amd64\.AppImage$/.test(f));
if (!win) throw new Error('setup Windows introuvable');
fs.writeFileSync(path.join(dir, 'latest.yml'), yml(win));
if (lin) fs.writeFileSync(path.join(dir, 'latest-linux.yml'), yml(lin));
console.log('bridge:', win, lin || '(pas d\'AppImage)');
