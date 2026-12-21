import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const names = ['Cicori Canvas', '画卷智能体', 'CGS Desktop'];

// Retire redundant installer launchers without destroying their metadata or
// touching a different installation. Never replace an unrelated destination.
function archiveDuplicates(app, files) {
  if (!files.length) return;
  const dir = fs.mkdtempSync(path.join(app.getPath('userData'), 'previous-shortcuts-'));
  for (const file of files) {
    const dest = path.join(dir, path.basename(file));
    try { fs.renameSync(file, dest); }
    catch (error) {
      if (error.code !== 'EXDEV') throw error;
      fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
      fs.unlinkSync(file);
    }
  }
}

// Finder aliases are regular files. Never apply a custom icon to a symlink:
// Finder would change the installed application instead of the shortcut.
const aliasScript = `ObjC.import('AppKit');
function run(args) {
  const [bundle, icon, ...files] = args;
  const matches = files.filter(file => {
    const url = $.NSURL.fileURLWithPath(file);
    const dest = $.NSURL.URLByResolvingAliasFileAtURLOptionsError(url, 256 | 512, null);
    return dest && !dest.isNil() && ObjC.unwrap(dest.path) === bundle;
  });
  if (matches.length) {
    const image = $.NSImage.alloc.initWithContentsOfFile(icon);
    if (image.isNil() || !$.NSWorkspace.sharedWorkspace.setIconForFileOptions(image, matches[0], 0))
      throw Error('Could not update Canvas alias icon');
  }
  return JSON.stringify(matches);
}`;

// Do not create a shortcut on a desktop where the user removed it. Only touch
// launchers that still point at this installation, not similarly named files.
export function updateShortcut({ app, shell, mainland, platform = process.platform, appImage = process.env.APPIMAGE }) {
  const desktop = app.getPath('desktop');
  const target = appImage || app.getPath('exe');
  const palette = mainland ? 'cubegarden' : 'cicori';
  const name = names[Number(mainland)];
  if (platform === 'win32' || platform === 'darwin') {
    const windows = platform === 'win32';
    const ext = windows ? '.lnk' : '';
    const dest = path.join(desktop, name + ext);
    const candidates = [name, ...names.filter(n => n !== name)].map(n => path.join(desktop, n + ext))
      .filter(file => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile());
    if (!candidates.length) return;
    const icon = path.join(process.resourcesPath, 'canvas-' + palette + (windows ? '.ico' : '.svg'));
    const links = windows ? candidates.filter(file => {
      try {
        const link = shell.readShortcutLink(file);
        return !link.args && path.resolve(link.target).toLowerCase() === path.resolve(target).toLowerCase();
      } catch { return false; }
    }) : JSON.parse(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', aliasScript, '--',
      path.resolve(target, '../../..'), icon, ...candidates], { encoding: 'utf8', timeout: 5000 }));
    const [file, ...duplicates] = links;
    if (!file || (file !== dest && fs.lstatSync(dest, { throwIfNoEntry: false }))) return;
    if (windows && !shell.writeShortcutLink(file, 'update', { icon, iconIndex: 0 })) throw new Error('Shortcut update failed');
    if (file !== dest) fs.renameSync(file, dest);
    archiveDuplicates(app, duplicates);
  } else if (platform === 'linux') {
    const launchers = new Set();
    const duplicates = [];
    for (const id of ['cgs-desktop', ...names]) {
      const file = path.join(desktop, id + '.desktop');
      if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) continue;
      const text = fs.readFileSync(file, 'utf8');
      const section = text.replace(/\n\[[^\]]+\][\s\S]*$/, '');
      const exec = /^Exec=(?:"([^"]+)"|([^ \n]+))/m.exec(section);
      if ((exec?.[1] || exec?.[2]) !== target) continue;
      const command = /^Exec=.*$/m.exec(section)[0];
      if (launchers.has(command)) { duplicates.push(file); continue; }
      launchers.add(command);
      const icon = path.join(app.getPath('userData'), 'canvas-' + palette + '.svg');
      fs.copyFileSync(path.join(app.getAppPath(), 'dist', path.basename(icon)), icon);
      const labeled = section.replace(/^(Name(?:\[[^\]]+\])?)=.*$/gm, (_, key) => key + '=' + name);
      const next = (/^Icon=/m.test(labeled) ? labeled.replace(/^Icon=.*$/m, () => 'Icon=' + icon)
        : labeled.replace(/^Exec=/m, () => 'Icon=' + icon + '\nExec=')) + text.slice(section.length);
      if (next !== text) fs.writeFileSync(file, next);
    }
    archiveDuplicates(app, duplicates);
  }
}
