// Close-to-background and tray fallback (ADR 0046 §5): the settings file, the close decision, notification clicks, and the
// resident module against fake Electron objects (no window, tray or D-Bus is created).
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { decideClose, probeTray, readSettings, startResident, writeSettings } from "../../desktop/resident.mjs";

const dirs = [];
function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cgs-resident-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("settings default to asking and survive a damaged file", () => {
  const file = path.join(tempDir(), "desktop.json");
  expect(readSettings(file)).toEqual({ closeBehavior: "ask", autoCheck: true });
  writeFileSync(file, "{not json");
  expect(readSettings(file)).toEqual({ closeBehavior: "ask", autoCheck: true });
  writeFileSync(file, JSON.stringify({ closeBehavior: "sideways", autoCheck: "yes" }));
  expect(readSettings(file)).toEqual({ closeBehavior: "ask", autoCheck: true });
});

test("writing one setting keeps the others", () => {
  const file = path.join(tempDir(), "desktop.json");
  writeSettings(file, { autoCheck: false });
  const merged = writeSettings(file, { closeBehavior: "background" });
  expect(merged).toEqual({ closeBehavior: "background", autoCheck: false });
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ closeBehavior: "background", autoCheck: false });
});

test("close: ask only with a tray; otherwise minimize unless quitting was chosen", () => {
  expect(decideClose({ behavior: "ask", trayAvailable: true })).toBe("ask");
  expect(decideClose({ behavior: "ask", trayAvailable: false })).toBe("minimize");
  expect(decideClose({ behavior: "background", trayAvailable: true })).toBe("hide");
  expect(decideClose({ behavior: "background", trayAvailable: false })).toBe("minimize");
  expect(decideClose({ behavior: "quit", trayAvailable: true })).toBe("quit");
  expect(decideClose({ behavior: "quit", trayAvailable: false })).toBe("quit");
  expect(decideClose({ behavior: "ask", trayAvailable: true, quitting: true })).toBe("quit");
});

test("one silent OS notification brings the sending window and its remote tab back", async () => {
  const electron = fakeElectron({ root: tempDir() });
  const origin = new electron.FakeWindow();
  const send = vi.spyOn(origin.webContents, "send");
  const shown = [];
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; }
    show() { shown.push(this); }
  }
  const resident = startResident({ ...electron, Notification, probe: async () => false, windowFromSender: () => origin });
  await resident.start();
  resident.attach(new electron.FakeWindow());
  origin.minimize();
  origin.hide();
  electron.handlers.get("cgs:shell:notify-attention")({ sender: origin.webContents }, {
    title: "Review", body: "Build", deviceKey: "remote", tabId: "view", childId: "session",
  });
  expect(shown.map((n) => n.options)).toEqual([{ title: "Review", body: "Build", silent: true }]);
  shown[0].emit("click");
  expect(origin.isVisible()).toBe(true);
  expect(origin.isMinimized()).toBe(false);
  expect(send).toHaveBeenCalledWith("cgs:shell:open-child", { id: "session", tabId: "view", deviceKey: "remote" });
});

test("a native notification failure does not prevent the next alert", async () => {
  const electron = fakeElectron({ root: tempDir() });
  const failure = new Error("notification service unavailable");
  const shown = [];
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; }
    show() {
      if (this.options.title === "First") throw failure;
      shown.push(this.options.title);
    }
  }
  const resident = startResident({ ...electron, Notification, probe: async () => false });
  await resident.start();
  const notify = electron.handlers.get("cgs:shell:notify-attention");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    notify({}, { title: "First" });
    notify({}, { title: "Second" });
    expect(shown).toEqual(["Second"]);
    expect(warn).toHaveBeenCalledWith(expect.any(String), failure);
  } finally {
    warn.mockRestore();
  }
});

test("the tray probe follows CICORI_TRAY and the D-Bus tools", async () => {
  expect(await probeTray({ env: { CICORI_TRAY: "1" }, platform: "linux" })).toBe(true);
  expect(await probeTray({ env: { CICORI_TRAY: "0" }, platform: "linux" })).toBe(false);
  expect(await probeTray({ env: {}, platform: "darwin" })).toBe(true);
});

function fakeElectron({ root }) {
  const quit = vi.fn();
  const app = {
    whenReady: async () => {},
    on: vi.fn(),
    quit,
    getPath: () => root,
    getPreferredSystemLanguages: () => ["en"],
  };
  class Tray extends EventEmitter {
    setToolTip() {}
    setContextMenu() {}
    destroy() {}
  }
  const windows = [];
  class FakeWindow extends EventEmitter {
    destroyed = false;
    minimized = false;
    visible = true;
    focused = true;
    sent = [];
    constructor() {
      super();
      windows.push(this);
    }
    isDestroyed() {
      return this.destroyed;
    }
    isMinimized() {
      return this.minimized;
    }
    isVisible() {
      return this.visible;
    }
    isFocused() {
      return this.focused;
    }
    hide() {
      this.visible = false;
    }
    show() {
      this.visible = true;
    }
    minimize() {
      this.minimized = true;
    }
    restore() {
      this.minimized = false;
    }
    focus() {
      this.focused = true;
    }
    contents = Object.assign(new EventEmitter(), {
      send: (channel) => this.sent.push(channel),
      isDestroyed: () => this.destroyed,
      isCrashed: () => this.crashed ?? false,
      mainFrame: { isDestroyed: () => false },
    });
    get webContents() {
      if (this.destroyed) throw new TypeError("Object has been destroyed");
      return this.contents;
    }
  }
  const handlers = new Map();
  const ipcMain = { on: (channel, handler) => handlers.set(channel, handler) };
  const Menu = { buildFromTemplate: (template) => ({ template }), setApplicationMenu: vi.fn() };
  return { app, Tray, FakeWindow, Menu, ipcMain, handlers, quit, windows };
}

test("with a tray, the close prompt can put the window in the background and remember it", async () => {
  const root = tempDir();
  const electron = fakeElectron({ root });
  const resident = startResident({
    app: electron.app,
    Tray: electron.Tray,
    Menu: electron.Menu,
    Notification: { isSupported: () => false },
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    ipcMain: electron.ipcMain,
    nativeImage: { createFromDataURL: () => ({}) },
    requestHost: async () => ({ status: 200, body: { children: [] } }),
    platform: "linux",
    env: { CICORI_TRAY: "1" },
  });
  await resident.start();
  expect(resident.trayAvailable()).toBe(true);
  const win = new electron.FakeWindow();
  resident.attach(win);
  win.emit("close", { preventDefault() {} });
  expect(win.sent).toContain("cgs:shell:close-prompt");
  expect(win.visible).toBe(true);
  electron.handlers.get("cgs:shell:close-answer")(null, { action: "background", remember: true });
  expect(win.visible).toBe(false);
  expect(readSettings(path.join(root, "desktop.json")).closeBehavior).toBe("background");
});

test("without a tray, close minimizes and the explicit quit entry remains", async () => {
  const root = tempDir();
  const electron = fakeElectron({ root });
  const resident = startResident({
    app: electron.app,
    Tray: electron.Tray,
    Menu: electron.Menu,
    Notification: { isSupported: () => false },
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    ipcMain: electron.ipcMain,
    nativeImage: { createFromDataURL: () => ({}) },
    requestHost: async () => ({ status: 200, body: { children: [] } }),
    platform: "linux",
    env: { CICORI_TRAY: "0" },
  });
  await resident.start();
  expect(resident.trayAvailable()).toBe(false);
  const win = new electron.FakeWindow();
  resident.attach(win);
  win.emit("close", { preventDefault() {} });
  expect(win.minimized).toBe(true);
  expect(win.sent).not.toContain("cgs:shell:close-prompt");
  expect(resident.stayResident()).toBe(false);
  const menu = electron.Menu.setApplicationMenu.mock.calls[0][0];
  expect(JSON.stringify(menu.template)).toContain("CmdOrCtrl+Q");
  resident.quit();
  expect(electron.quit).toHaveBeenCalled();
});

test.each(["disabled", "probe failure", "creation failure"])("macOS Dock works with tray %s", async (failure) => {
  const electron = fakeElectron({ root: tempDir() });
  const createWindow = vi.fn(() => new electron.FakeWindow());
  const resident = startResident({
    ...electron,
    platform: "darwin",
    createWindow,
    probe() {
      if (failure === "probe failure") throw new Error(failure);
      return failure !== "disabled";
    },
    Tray: class { constructor() { throw new Error(failure); } },
    requestHost: async () => ({ body: { children: [] } }),
  });
  await resident.start();
  expect(resident.trayAvailable()).toBe(false);
  expect(resident.stayResident()).toBe(true);
  const win = new electron.FakeWindow();
  resident.attach(win);
  win.crashed = true;
  win.focused = false;
  win.emit("close", { preventDefault() {} });
  expect(win.visible).toBe(false);
  expect(electron.quit).not.toHaveBeenCalled();
  const activate = electron.app.on.mock.calls.find(([event]) => event === "activate")[1];
  activate();
  expect(win.visible).toBe(true);
  expect(win.focused).toBe(true);
  expect(createWindow).not.toHaveBeenCalled();
  win.destroyed = true;
  activate();
  expect(createWindow).toHaveBeenCalledOnce();
  resident.stop();
});

test("tray show recreates and attaches a window after the previous window was destroyed", async () => {
  const electron = fakeElectron({ root: tempDir() });
  const createWindow = vi.fn(() => new electron.FakeWindow());
  const resident = startResident({
    ...electron,
    platform: "linux",
    env: { CICORI_TRAY: "1" },
    probe: async () => true,
    createWindow,
    nativeImage: { createFromDataURL: () => ({}) },
    requestHost: async () => ({ status: 200, body: { children: [] } }),
  });
  await resident.start();
  const first = new electron.FakeWindow();
  resident.attach(first);
  first.destroyed = true;
  resident.showWindow();
  expect(createWindow).toHaveBeenCalledOnce();
  const second = electron.windows.at(-1);
  expect(second).not.toBe(first);
  second.visible = false;
  second.focused = false;
  resident.showWindow();
  expect(second.visible).toBe(true);
  expect(second.focused).toBe(true);
  second.emit("close", { preventDefault() {} });
  expect(second.sent).toContain("cgs:shell:close-prompt");
  resident.stop();
});

test("tray uses the product logo and switches it with the mainland palette", async () => {
  const electron = fakeElectron({ root: tempDir() });
  const urls = [];
  class Tray extends electron.Tray {
    image;
    constructor(image) {
      super();
      this.image = image;
    }
    setImage(image) {
      this.image = image;
    }
  }
  const resident = startResident({
    ...electron,
    Tray,
    platform: "win32",
    env: { CICORI_TRAY: "1" },
    probe: async () => true,
    nativeImage: { createFromDataURL: (url) => { urls.push(url); return {}; } },
  });
  await resident.start();
  expect(urls).toHaveLength(1);
  expect(urls[0]).toMatch(/^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAg/);
  resident.setMainland(true);
  expect(urls).toHaveLength(2);
  expect(urls[1]).not.toBe(urls[0]);
  resident.setMainland(false);
  expect(urls).toHaveLength(3);
  expect(urls[2]).toBe(urls[0]);
  resident.stop();
});

test("macOS uses native menu roles and a template tray image", async () => {
  const electron = fakeElectron({ root: tempDir() });
  const setTemplateImage = vi.fn();
  const resident = startResident({
    ...electron,
    platform: "darwin",
    probe: async () => true,
    nativeImage: { createFromDataURL: () => ({ setTemplateImage }) },
  });
  await resident.start();
  expect(setTemplateImage).toHaveBeenCalledExactlyOnceWith(true);
  expect(resident.trayAvailable()).toBe(true);
  const [{ template }] = electron.Menu.setApplicationMenu.mock.calls[0];
  const roles = (role) => template.find((item) => item.role === role).submenu.map((item) => item.role).filter(Boolean);
  expect(roles("appMenu")).toEqual(expect.arrayContaining(["about", "hide", "hideOthers", "quit"]));
  expect(roles("windowMenu")).toEqual(expect.arrayContaining(["minimize", "zoom"]));
  expect(template).toContainEqual({ role: "editMenu" });
  resident.stop();
});

test("unresponsive or crashed window skips close-prompt and resets promptOpen on timeout or render-process-gone", async () => {
  vi.useFakeTimers();
  try {
    const root = tempDir();
    const electron = fakeElectron({ root });
    let unresponsive = true;
    const resident = startResident({
      app: electron.app,
      Tray: electron.Tray,
      Menu: electron.Menu,
      Notification: { isSupported: () => false },
      dialog: { showMessageBox: async () => ({ response: 1 }) },
      ipcMain: electron.ipcMain,
      nativeImage: { createFromDataURL: () => ({}) },
      requestHost: async () => ({ status: 200, body: { children: [] } }),
      platform: "linux",
      env: { CICORI_TRAY: "1" },
      isWindowUnresponsive: () => unresponsive,
    });
    await resident.start();
    const win = new electron.FakeWindow();
    resident.attach(win);

    // Unresponsive renderer: never blocks on a prompt; hides directly to tray.
    win.emit("close", { preventDefault() {} });
    expect(win.sent).not.toContain("cgs:shell:close-prompt");
    expect(win.visible).toBe(false);

    // Responsive renderer that never replies to close-prompt: falls back after 5s instead of wedging close forever.
    // Responsive renderer that freezes mid-prompt: timeout clears promptOpen when unresponsive, and re-closing hides immediately.
    unresponsive = false;
    win.show();
    win.emit("close", { preventDefault() {} });
    expect(win.sent.filter((c) => c === "cgs:shell:close-prompt")).toHaveLength(1);
    expect(win.visible).toBe(true);
    unresponsive = true;
    await vi.advanceTimersByTimeAsync(5000);
    unresponsive = false;
    // promptOpen was cleared by the timeout, so closing again opens a new prompt instead of wedging.
    win.emit("close", { preventDefault() {} });
    expect(win.sent.filter((c) => c === "cgs:shell:close-prompt")).toHaveLength(2);

    // Crashed/render-process-gone clears promptOpen and bypasses prompt.
    win.webContents.emit("render-process-gone");
    win.crashed = true;
    win.emit("close", { preventDefault() {} });
    expect(win.sent.filter((c) => c === "cgs:shell:close-prompt")).toHaveLength(2);
    expect(win.visible).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
