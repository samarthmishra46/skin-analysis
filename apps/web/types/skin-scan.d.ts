import type { DetailedHTMLProps, HTMLAttributes } from "react";

type SkinScanAttributes = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
  key?: string;
  "api-base"?: string;
  layout?: "inline" | "modal";
  heading?: string;
  subheading?: string;
  /** "off" hides the results Download PDF button. */
  pdf?: "on" | "off";
  /** Six comma-separated skin-tone words for Fitzpatrick I–VI. */
  "tone-labels"?: string;
  "button-text"?: string;
  "accent-color"?: string;
  "show-skin-age"?: "true" | "false";
  tiers?: string;
  "publishable-key"?: string;
  "dev-fake-face"?: boolean | "";
  "turnstile-sitekey"?: string;
  "privacy-url"?: string;
};

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "skin-scan": SkinScanAttributes;
    }
  }
}
