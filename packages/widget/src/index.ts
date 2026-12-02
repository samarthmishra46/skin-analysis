import { SkinScanElement } from "./element";

if (typeof customElements !== "undefined" && !customElements.get("skin-scan")) {
  customElements.define("skin-scan", SkinScanElement);
}

export { SkinScanElement };
