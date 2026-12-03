/** Consumer-facing copy. Vendor-neutral: never mention the AI provider or model. */

import type { QualityHintId } from "./quality";

export const NOTICE_VERSION = "2026-12-01";

export const COPY = {
  heading: "AI skin analysis",
  subheading: "Get a personalised routine in under a minute.",
  start: "Analyse my skin",
  consentTitle: "Before we start",
  consentBody: [
    "We analyse a selfie to describe visible skin characteristics like pores, pigmentation, lines and hydration, and suggest products.",
    "This is a cosmetic analysis, not a medical diagnosis.",
    "Your photo is deleted right after the analysis unless you choose to keep it.",
  ],
  ageCheck: "I am 18 or older",
  consentCheck: "I agree to my photo being analysed for this purpose",
  retainCheck: "Keep my photo for 30 days so I can compare later (optional)",
  continue: "Continue",
  cameraTitle: "Take a selfie",
  cameraHelp: "Face the camera in soft, even light. Remove glasses and pull hair back.",
  upload: "Upload a photo instead",
  capture: "Take photo",
  cameraDenied: "Camera access is off. You can upload a photo instead.",
  loadingCamera: "Starting camera…",
  loadingModel: "Getting ready…",
  noWebGl:
    "This browser can't run the face scanner because graphics acceleration (WebGL) is turned off. Turn it on in your browser settings, or open this page on your phone.",
  scannerTimeout:
    "The face scanner is taking too long to load. Check your connection and try again.",
  analysing: "Analysing your skin…",
  resultsTitle: "Your skin analysis",
  overall: "Skin score",
  skinType: "Skin type",
  doingWell: "Doing well",
  concerns: "What we noticed",
  treat: "Treat these issues",
  retake: "Retake",
  close: "Close",
  tryAgain: "Try again",
  dermTitle: "Please consult a dermatologist",
  dermBody:
    "We noticed something that's worth having a dermatologist look at. We haven't suggested products for it.",
  disclaimer: "This is a cosmetic analysis, not a medical diagnosis.",
  demoBadge: "Demo result",
  lookFor: "Look for",
  helpfulIngredients: "Ingredients that help",
  deleteData: "Delete my scan",
  deleted: "Your scan has been deleted.",
  routineTitle: "Your routine",
  addToCart: "Add to cart",
  addAll: "Add full routine",
  added: "Added",
  noProducts: "No matching products yet. Look for these ingredients:",
  resultsHeading: "Free Skin Analysis",
  resultsSubheading:
    "Use your camera to capture a photo and get an instant AI skin analysis with personalised recommendations.",
  downloadPdf: "Download PDF",
  preparingPdf: "Preparing…",
  pdfFailed: "We couldn't create the PDF on this device.",
  overviewTab: "Overview",
  allTogether: "All conditions together",
  grade: "Grade",
  recommendation: "Our Recommendation",
  categories: "Skin categories",
  previous: "Previous",
  next: "Next",
  skinAge: "skin age",
  sensitivity: "Signs of sensitivity",
  photoAlt: "Your photo highlighting",
  photoAltOverview: "Your photo with all highlighted areas",
  reportTitle: "Skin Analysis Report",
  reportRoutine: "Your routine",
  bestMatch: "Best match",
  pickedFor: "Picked from our catalogue for your",
  priorityHint: "Numbered in the order we'd buy them; start with #1.",
  buildingRoutine: "Picking the best products for your skin…",
  buildingRoutineHint:
    "We're matching your results against the whole catalogue. This can take up to half a minute.",
  routineFailed: "We couldn't build your routine right now. Please try again.",
} as const;

export const HINTS: Record<QualityHintId, string> = {
  no_face: "Position your face in the oval",
  multiple_faces: "Only one face, please",
  move_closer: "Move closer",
  move_back: "Move a little further away",
  center_face: "Centre your face in the oval",
  face_forward: "Look straight at the camera",
  more_light: "Find more light",
  less_light: "Too bright — avoid direct light",
  even_light: "Face the light so it's even on both sides",
  hold_still: "Hold still",
};

export const SKIN_TYPE_LABELS: Record<string, string> = {
  oily: "Oily",
  dry: "Dry",
  combination: "Combination",
  normal: "Normal",
};

export const SEVERITY_LABELS: Record<string, string> = {
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe",
};
