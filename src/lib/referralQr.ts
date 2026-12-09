import qrcode from "qrcode-generator";
import { buildOfficialReferralUrl } from "./referralCodeUtils";

export interface ReferralQrMatrix {
  url: string;
  size: number;
  modules: boolean[][];
  svgMarkup: string;
}

export function generateReferralQrForCode(code: string): ReferralQrMatrix {
  const url = buildOfficialReferralUrl(code);
  return generateReferralQrFromUrl(url);
}

export function generateReferralQrFromUrl(url: string): ReferralQrMatrix {
  const qr = qrcode(0, "M");
  qr.addData(url, "Byte");
  qr.make();

  const size = qr.getModuleCount();
  const modules: boolean[][] = [];
  const rects: string[] = [];

  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      const dark = qr.isDark(r, c);
      row.push(dark);
      if (dark) {
        rects.push(`<rect x="${c}" y="${r}" width="1" height="1" fill="#061F18"/>`);
      }
    }
    modules.push(row);
  }

  const margin = 4;
  const vbSize = size + margin * 2;
  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-${margin} -${margin} ${vbSize} ${vbSize}" width="1024" height="1024" shape-rendering="crispEdges">`,
    `<rect x="-${margin}" y="-${margin}" width="${vbSize}" height="${vbSize}" fill="#FFFFFF"/>`,
    rects.join(""),
    `</svg>`,
  ].join("");

  return {
    url,
    size,
    modules,
    svgMarkup,
  };
}

export function downloadReferralQrSvg(code: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const { svgMarkup } = generateReferralQrForCode(code);
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = `vita4me-qr-${code.toLowerCase()}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}

export function downloadReferralQrPng(code: string, targetSizePx = 1024): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const { size, modules } = generateReferralQrForCode(code);
  const marginModules = 4;
  const totalModules = size + marginModules * 2;
  const canvas = document.createElement("canvas");
  canvas.width = targetSizePx;
  canvas.height = targetSizePx;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetSizePx, targetSizePx);

  const cellPx = targetSizePx / totalModules;
  ctx.fillStyle = "#061F18";

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        const x = Math.floor((c + marginModules) * cellPx);
        const y = Math.floor((r + marginModules) * cellPx);
        const w = Math.ceil((c + marginModules + 1) * cellPx) - x;
        const h = Math.ceil((r + marginModules + 1) * cellPx) - y;
        ctx.fillRect(x, y, w, h);
      }
    }
  }

  canvas.toBlob((blob) => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `vita4me-qr-${code.toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  }, "image/png");
}
