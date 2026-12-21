import { parseHTML } from "linkedom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { createDemoUpdates } from "../../src/demo/updates";
import { demoSettings } from "../../src/demo/settings";
import { createClient } from "../../src/core/client";
import { fakeHost, fakeTransport } from "../core/fake";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("pending updates lead from the gear to the exact rows until the last update is handled", async () => {
  const updates = createDemoUpdates();
  const { window, document } = parseHTML("<html><body><div id='root'></div></body></html>");
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.doMock("../../src/ui/desktop", () => ({ desktop: { ...updates, platform: "linux" } }));
  const { ClientProvider } = await import("../../src/ui/client-context");
  const { default: Footer } = await import("../../src/desktop/AccountFooter");
  const { SettingsPage } = await import("../../src/desktop/settings/SettingsPage");
  const client = createClient(() => fakeTransport().transport, fakeHost);
  const root = createRoot(document.getElementById("root") as unknown as HTMLElement);
  const api = demoSettings(() => {});
  const read = api.device.read;
  api.device.read = async () => ({ ...await read(), packageVersion: "0.4.4" });
  const late = Promise.withResolvers<Awaited<ReturnType<typeof updates.updater.status>>>();
  vi.spyOn(updates.updater, "status").mockImplementationOnce(() => late.promise);
  const dot = (parent: string) => document.querySelector(`${parent} [data-update-badge]`);
  try {
    await act(async () => {
      root.render(<ClientProvider client={client}>
        <Footer now={0} onOpenSettings={() => {}} account={undefined} providerQuotas={undefined} />
        <SettingsPage onClose={() => {}} api={api} />
      </ClientProvider>);
    });
    expect(dot(".gear")).not.toBeNull();
    const device = dot(".set-nav-item")!.closest("button") as unknown as HTMLButtonElement;
    await act(async () => { device.click(); });
    expect(dot(".set-sec")).not.toBeNull();
    expect(dot("[data-core-update]")).not.toBeNull();
    expect(dot("[data-package-update]")).toBeNull();
    await act(async () => {
      await updates.updater.download();
      late.resolve({ phase: "idle" });
    });
    expect(dot("[data-package-update]")).not.toBeNull();
    expect(dot("[data-core-update]")).not.toBeNull();
    await act(async () => { await updates.core.upgrade(); });
    expect(dot("[data-core-update]")).toBeNull();
    expect(dot("[data-package-update]")).not.toBeNull();
    expect(dot(".set-nav-item")).not.toBeNull();
    await act(async () => { await updates.updater.install(); });
    expect(document.querySelector("[data-update-badge]")).toBeNull();
    expect(document.querySelector("[data-core-update]")?.textContent).toContain((await updates.core.status()).current);
  } finally {
    await act(async () => root.unmount());
    client.close();
    vi.doUnmock("../../src/ui/desktop");
  }
});
