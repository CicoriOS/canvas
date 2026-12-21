import { expect, test } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { updateShortcut } from '../../desktop/shortcut.mjs';

test.skipIf(process.platform !== 'linux')('Linux updates only the matching desktop entry and restores its default name on logout', () => {
  const desktop = mkdtempSync(path.join(tmpdir(), 'canvas-shortcut-'));
  const app = { getPath: key => key === 'exe' ? '/opt/Canvas' : desktop, getAppPath: () => desktop };
  try {
    const file = path.join(desktop, 'cgs-desktop.desktop');
    const entry = '[Desktop Entry]\nName=Cicori Canvas\nName[zh_CN]=Cicori Canvas\nIcon=old\nExec=/opt/Canvas %U\n';
    writeFileSync(file, entry.replace('/opt/Canvas', '/other'));
    const update = mainland => updateShortcut({ app, mainland, platform: 'linux', appImage: '' });
    update(true);
    expect(readFileSync(file, 'utf8')).toContain('Icon=old');
    writeFileSync(file, entry);
    const duplicate = path.join(desktop, 'CGS Desktop.desktop');
    writeFileSync(duplicate, entry);
    const unrelated = path.join(desktop, 'Cicori Canvas.desktop');
    writeFileSync(unrelated, entry.replace('/opt/Canvas', '/other'));
    mkdirSync(path.join(desktop, 'dist'));
    for (const palette of ['cubegarden', 'cicori']) writeFileSync(path.join(desktop, 'dist', 'canvas-' + palette + '.svg'), palette);
    update(true);
    expect(readFileSync(file, 'utf8')).toContain('Name[zh_CN]=画卷智能体\nIcon=' + desktop + '/canvas-cubegarden.svg');
    expect(existsSync(duplicate)).toBe(false);
    expect(readFileSync(unrelated, 'utf8')).toContain('Exec=/other');
    update(false);
    expect(readFileSync(file, 'utf8')).toBe(entry.replace('Icon=old', 'Icon=' + desktop + '/canvas-cicori.svg'));
  } finally {
    rmSync(desktop, { recursive: true, force: true });
  }
});
