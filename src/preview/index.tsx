import { createRoot } from "react-dom/client";
import { applyDocumentLocale, getLocale } from "../i18n";
import "../ui/styles/base.css";
import "../ui/styles/rtl.css";
import { ImagePreviewApp } from "./main";

applyDocumentLocale(getLocale());
createRoot(document.getElementById("root")!).render(<ImagePreviewApp />);
