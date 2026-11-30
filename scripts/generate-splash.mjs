/**
 * Generates the iOS startup images (apple-touch-startup-image) in public/splash/.
 *
 * Run once after changing the logo or the page colours, then commit the PNGs:
 *   node scripts/generate-splash.mjs
 * It prints the <link> tags to paste in index.html (they are already there for
 * the sizes below).
 *
 * The image reproduces the first frame of the HTML splash in index.html (same
 * SVG logo, 280 CSS px wide, same colours) on the app's page background, so the
 * hand-off from iOS's static image to the HTML splash is seamless.
 * Light: #ffffff / #dc3545. Dark: #1a1a1a / #ff4d5a (theme.css --bg-primary, --accent-red).
 *
 * Needs the dev dependency `sharp` and a system font for the "Fanta" text
 * (Arial Black, as the HTML splash; macOS has it).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "splash");

// Portrait screens: [css width, css height, device pixel ratio, model]
const DEVICES = [
  [440, 956, 3, "iPhone 16 Pro Max"],
  [402, 874, 3, "iPhone 16 Pro"],
  [430, 932, 3, "iPhone 14/15 Pro Max, 15/16 Plus"],
  [393, 852, 3, "iPhone 14/15 Pro, 15/16"],
  [428, 926, 3, "iPhone 12/13 Pro Max, 14 Plus"],
  [390, 844, 3, "iPhone 12/13/14, 12/13 Pro, 16e"],
  [375, 812, 3, "iPhone X/XS/11 Pro, 12/13 mini"],
  [414, 896, 3, "iPhone XS Max, 11 Pro Max"],
  [414, 896, 2, "iPhone XR, 11"],
  [375, 667, 2, "iPhone 6/7/8, SE 2nd/3rd gen"],
  [834, 1194, 2, "iPad Pro 11\", iPad Air 11\" (M2)"],
  [1024, 1366, 2, "iPad Pro 12.9\" / 13\""],
  [820, 1180, 2, "iPad Air 10.9\", iPad 10th gen"],
];

const THEMES = {
  light: { bg: "#ffffff", logo: "#dc3545" },
  dark: { bg: "#1a1a1a", logo: "#ff4d5a" },
};

// Same geometry as the splash in index.html (viewBox 0 0 500 250)
const logoSvg = (color, width) => `
<svg viewBox="0 0 500 250" width="${width}" height="${width / 2}" xmlns="http://www.w3.org/2000/svg">
  <g fill="${color}" stroke="${color}" stroke-width="2" stroke-linejoin="round">
    <text x="250" y="95" text-anchor="middle" font-family="Arial Black, Helvetica Neue, Arial, sans-serif"
      font-weight="900" font-style="italic" font-size="90" paint-order="stroke">Fanta</text>
    <path d="M 50 190 L 100 140 Q 130 110 160 110 L 375 110 L 347 138 L 160 138 Q 137 138 115 160 L 85 190 Z" />
    <path d="M 100 190 L 115 175 Q 137 153 160 153 L 305 153 L 277 181 L 170 181 Q 144 181 135 190 Z" />
    <path d="M 400 110 L 440 110 L 360 190 L 320 190 Z" />
  </g>
</svg>`;

fs.mkdirSync(OUT, { recursive: true });
const links = [];
let total = 0;
for (const [w, h, dpr, model] of DEVICES) {
  const pw = w * dpr;
  const ph = h * dpr;
  for (const [name, c] of Object.entries(THEMES)) {
    const file = `splash-${pw}x${ph}-${name}.png`;
    const info = await sharp({ create: { width: pw, height: ph, channels: 3, background: c.bg } })
      .composite([{ input: Buffer.from(logoSvg(c.logo, 280 * dpr)), gravity: "centre" }])
      .png({ compressionLevel: 9, palette: true })
      .toFile(path.join(OUT, file));
    total += info.size;
    links.push(
      `  <link rel="apple-touch-startup-image" href="/splash/${file}" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait) and (prefers-color-scheme: ${name})" /><!-- ${model} -->`
    );
  }
}
console.log(links.join("\n"));
console.error(`\n${links.length} images, ${(total / 1024).toFixed(0)} KB in ${OUT}`);
