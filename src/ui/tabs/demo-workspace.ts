import { createContext, type ReactNode } from "react";
import type { ImageRef } from "../../core/types";

/** Local Electron media tabs; the developer demo supplies the same workspace contract. */
export const DemoWorkspace = createContext<{
  pin: ReactNode;
  title(tabId: string): string | undefined;
  view(tabId: string, active: boolean, right: boolean, setRight: (open: boolean) => void): ReactNode;
  submit(text: string, auto: boolean, refs: string[], images: ImageRef[]): boolean;
  remember(path: string, file: File): void;
} | null>(null);
