/**
 * Minimal PDF 1.4 writer for the results report: A4 pages, JPEG images (DCTDecode, embedded
 * as-is), Helvetica / Helvetica-Bold text (WinAnsi), filled/stroked rectangles and lines.
 * No dependencies; coordinates are top-left based points (1/72 in).
 */

export const A4 = { width: 595.28, height: 841.89 };

export type Rgb = [number, number, number];

/** Helvetica advance widths (1/1000 em) for ASCII 32–126. */
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/** Unicode → WinAnsi byte for the punctuation our copy uses; others fall back to "?". */
const WIN_ANSI: Record<string, number> = {
  "–": 0x96,
  "—": 0x97,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "…": 0x85,
  "·": 0xb7,
  "€": 0x80,
};

/** Text → WinAnsi bytes (as a latin1 string). */
export function toWinAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (WIN_ANSI[ch] !== undefined) out += String.fromCharCode(WIN_ANSI[ch]);
    else if (ch === "₹") out += "Rs.";
    else if (code >= 32 && code <= 255 && code !== 127) out += ch;
    else if (ch === "\n" || ch === "\t") out += " ";
    else out += "?";
  }
  return out;
}

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of toWinAnsi(text)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? HELVETICA[c - 32]! : 556;
  }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}

/** Greedy word wrap to a max width. */
export function wrapText(text: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tryLine = line ? `${line} ${word}` : word;
    if (textWidth(tryLine, size, bold) <= maxWidth || !line) line = tryLine;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: Rgb) => c.map((v) => n(v / 255)).join(" ");

export interface PdfImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export class PdfDoc {
  private pages: string[] = [];
  private images: PdfImage[] = [];
  private cur = "";

  constructor() {
    this.addPage();
  }

  addPage() {
    if (this.cur || this.pages.length) this.pages.push(this.cur);
    this.cur = "";
    return this;
  }

  get pageHeight() {
    return A4.height;
  }

  private y(top: number) {
    return A4.height - top;
  }

  /** Register a JPEG; returns its handle for `image()`. */
  addJpeg(img: PdfImage): number {
    this.images.push(img);
    return this.images.length - 1;
  }

  image(handle: number, x: number, top: number, w: number, h: number) {
    this.cur += `q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.y(top + h))} cm /Im${handle} Do Q\n`;
  }

  text(
    str: string,
    x: number,
    top: number,
    size: number,
    opts: { bold?: boolean; color?: Rgb } = {},
  ) {
    const font = opts.bold ? "F2" : "F1";
    this.cur += `BT /${font} ${n(size)} Tf ${rgb(opts.color ?? [24, 24, 27])} rg ${n(x)} ${n(this.y(top + size * 0.8))} Td (${esc(toWinAnsi(str))}) Tj ET\n`;
  }

  rect(
    x: number,
    top: number,
    w: number,
    h: number,
    opts: { fill?: Rgb; stroke?: Rgb; lineWidth?: number },
  ) {
    let op = "";
    if (opts.fill) op += `${rgb(opts.fill)} rg `;
    if (opts.stroke) op += `${rgb(opts.stroke)} RG ${n(opts.lineWidth ?? 1)} w `;
    const paint = opts.fill && opts.stroke ? "B" : opts.fill ? "f" : "S";
    this.cur += `${op}${n(x)} ${n(this.y(top + h))} ${n(w)} ${n(h)} re ${paint}\n`;
  }

  line(x1: number, top1: number, x2: number, top2: number, color: Rgb, width = 1) {
    this.cur += `${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(this.y(top1))} m ${n(x2)} ${n(this.y(top2))} l S\n`;
  }

  /** Serialise to PDF bytes. */
  toBytes(): Uint8Array {
    const pages = [...this.pages, this.cur];
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (data: Uint8Array) => {
      chunks.push(data);
      length += data.length;
    };
    const latin1 = (s: string) => {
      const b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
      return b;
    };
    const obj = (id: number, body: string | Uint8Array[], dict?: string) => {
      offsets[id] = length;
      if (typeof body === "string") push(latin1(`${id} 0 obj\n${body}\nendobj\n`));
      else {
        push(latin1(`${id} 0 obj\n${dict}\nstream\n`));
        for (const b of body) push(b);
        push(latin1("\nendstream\nendobj\n"));
      }
    };

    push(latin1("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"));
    // 1 catalog, 2 pages, 3 F1, 4 F2, then images, then page + content pairs.
    const imgBase = 5;
    const pageBase = imgBase + this.images.length;
    const pageIds = pages.map((_, i) => pageBase + i * 2);
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(
      2,
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    );
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(
      4,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
    this.images.forEach((img, i) =>
      obj(
        imgBase + i,
        [img.bytes],
        `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>`,
      ),
    );
    const xobjects = this.images.map((_, i) => `/Im${i} ${imgBase + i} 0 R`).join(" ");
    pages.forEach((content, i) => {
      const id = pageIds[i]!;
      const data = latin1(content);
      obj(
        id,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${id + 1} 0 R >>`,
      );
      obj(id + 1, [data], `<< /Length ${data.length} >>`);
    });

    const total = pageBase + pages.length * 2;
    const xrefAt = length;
    let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let id = 1; id < total; id++)
      xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    push(latin1(`${xref}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));

    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}
