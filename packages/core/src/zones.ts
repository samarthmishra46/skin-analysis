/**
 * Named face zones as polygons of MediaPipe Face Landmarker indices (478-point mesh:
 * 0–467 face mesh, 468–477 irises).
 *
 * Conventions
 * - "left" / "right" are the SUBJECT's anatomical left/right, not the viewer's. In an
 *   unmirrored photo the subject's right side appears on the image's left.
 * - Each polygon is an ordered, simple (non-self-intersecting) ring. `holes` are cut out
 *   with the even-odd rule (e.g. the lips inside `perioral`).
 * - Left-side polygons are exact mirrors of the right-side ones, generated from the
 *   canonical face model. `test/zones.test.ts` checks validity and symmetry against
 *   that model (fixture: test/fixtures/canonical_face_model.obj).
 */

export const ZONE_IDS = [
  "forehead",
  "glabella",
  "left_temple",
  "right_temple",
  "left_upper_eyelid",
  "right_upper_eyelid",
  "left_under_eye",
  "right_under_eye",
  "left_crows_feet",
  "right_crows_feet",
  "nose_bridge",
  "nose_tip",
  "left_cheek",
  "right_cheek",
  "left_nasolabial",
  "right_nasolabial",
  "perioral",
  "chin",
  "left_jawline",
  "right_jawline",
  "full_face",
] as const;

export type ZoneId = (typeof ZONE_IDS)[number];

export interface FaceZone {
  id: ZoneId;
  /** Consumer-facing label. */
  label: string;
  /** Ordered landmark indices forming the outer ring. */
  polygon: readonly number[];
  /** Optional rings cut out of the polygon (even-odd). */
  holes?: readonly (readonly number[])[];
  /** Mirror zone on the other side of the face, if any. */
  mirror?: ZoneId;
}

/** Outer lip contour; cut out of `perioral` so lip colour is not read as darkening. */
export const LIPS_OUTER = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
] as const;

/** MediaPipe face oval (silhouette), clockwise from the top of the forehead. */
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;

export const LEFT_EYE_CONTOUR = [
  263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
] as const;
export const RIGHT_EYE_CONTOUR = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
] as const;

export const FACE_ZONES: Record<ZoneId, FaceZone> = {
  forehead: {
    id: "forehead",
    label: "Forehead",
    polygon: [
      54, 103, 67, 109, 10, 338, 297, 332, 284, 300, 293, 334, 296, 336, 9, 107, 66, 105, 63, 70,
    ],
  },
  glabella: {
    id: "glabella",
    label: "Between the brows",
    polygon: [107, 9, 336, 285, 417, 168, 193, 55],
  },
  right_temple: {
    id: "right_temple",
    label: "Right temple",
    polygon: [162, 21, 54, 70, 156, 139],
    mirror: "left_temple",
  },
  left_temple: {
    id: "left_temple",
    label: "Left temple",
    polygon: [389, 251, 284, 300, 383, 368],
    mirror: "right_temple",
  },
  right_upper_eyelid: {
    id: "right_upper_eyelid",
    label: "Right upper eyelid",
    polygon: [
      33, 246, 161, 160, 159, 158, 157, 173, 133, 243, 244, 189, 221, 222, 223, 224, 225, 113, 130,
    ],
    mirror: "left_upper_eyelid",
  },
  left_upper_eyelid: {
    id: "left_upper_eyelid",
    label: "Left upper eyelid",
    polygon: [
      263, 466, 388, 387, 386, 385, 384, 398, 362, 463, 464, 413, 441, 442, 443, 444, 445, 342, 359,
    ],
    mirror: "right_upper_eyelid",
  },
  right_under_eye: {
    id: "right_under_eye",
    label: "Right under-eye",
    polygon: [
      130, 33, 7, 163, 144, 145, 153, 154, 155, 133, 243, 244, 233, 232, 231, 230, 229, 228, 31,
      226,
    ],
    mirror: "left_under_eye",
  },
  left_under_eye: {
    id: "left_under_eye",
    label: "Left under-eye",
    polygon: [
      359, 263, 249, 390, 373, 374, 380, 381, 382, 362, 463, 464, 453, 452, 451, 450, 449, 448, 261,
      446,
    ],
    mirror: "right_under_eye",
  },
  right_crows_feet: {
    id: "right_crows_feet",
    label: "Right outer eye",
    polygon: [139, 156, 124, 113, 226, 31, 35, 143, 34],
    mirror: "left_crows_feet",
  },
  left_crows_feet: {
    id: "left_crows_feet",
    label: "Left outer eye",
    polygon: [368, 383, 353, 342, 446, 261, 265, 372, 264],
    mirror: "right_crows_feet",
  },
  nose_bridge: {
    id: "nose_bridge",
    label: "Nose bridge",
    polygon: [168, 417, 351, 419, 248, 281, 5, 51, 3, 196, 122, 193],
  },
  nose_tip: {
    id: "nose_tip",
    label: "Nose",
    polygon: [5, 281, 275, 440, 344, 278, 294, 327, 326, 2, 97, 98, 64, 48, 115, 220, 45, 51],
  },
  right_cheek: {
    id: "right_cheek",
    label: "Right cheek",
    polygon: [
      34, 143, 35, 31, 228, 229, 230, 231, 232, 233, 128, 47, 126, 142, 203, 205, 187, 147, 123,
      116, 227,
    ],
    mirror: "left_cheek",
  },
  left_cheek: {
    id: "left_cheek",
    label: "Left cheek",
    polygon: [
      264, 372, 265, 261, 448, 449, 450, 451, 452, 453, 357, 277, 355, 371, 423, 425, 411, 376, 352,
      345, 447,
    ],
    mirror: "right_cheek",
  },
  right_nasolabial: {
    id: "right_nasolabial",
    label: "Right smile line",
    polygon: [129, 203, 206, 216, 212, 57, 186, 92, 165, 98, 64],
    mirror: "left_nasolabial",
  },
  left_nasolabial: {
    id: "left_nasolabial",
    label: "Left smile line",
    polygon: [358, 423, 426, 436, 432, 287, 410, 322, 391, 327, 294],
    mirror: "right_nasolabial",
  },
  perioral: {
    id: "perioral",
    label: "Around the mouth",
    polygon: [
      164, 393, 391, 322, 410, 287, 273, 335, 406, 313, 18, 83, 182, 106, 43, 57, 186, 92, 165, 167,
    ],
    holes: [LIPS_OUTER],
  },
  chin: {
    id: "chin",
    label: "Chin",
    polygon: [
      18, 313, 406, 335, 273, 422, 430, 394, 379, 378, 400, 377, 152, 148, 176, 149, 150, 169, 210,
      202, 43, 106, 182, 83,
    ],
  },
  right_jawline: {
    id: "right_jawline",
    label: "Right jawline",
    polygon: [227, 123, 147, 187, 207, 214, 210, 169, 150, 136, 172, 58, 132, 93, 234],
    mirror: "left_jawline",
  },
  left_jawline: {
    id: "left_jawline",
    label: "Left jawline",
    polygon: [447, 352, 376, 411, 427, 434, 430, 394, 379, 365, 397, 288, 361, 323, 454],
    mirror: "right_jawline",
  },
  full_face: {
    id: "full_face",
    label: "Whole face",
    polygon: FACE_OVAL,
    holes: [LEFT_EYE_CONTOUR, RIGHT_EYE_CONTOUR, LIPS_OUTER],
  },
};

/** Zones shown to the model as a numbered/labelled overlay (excludes `full_face`). */
export const OVERLAY_ZONE_IDS = ZONE_IDS.filter((id) => id !== "full_face");
