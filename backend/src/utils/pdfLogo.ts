import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Logo de l'organisation (JPEG 275 × 275, fond blanc), lu une seule fois. */
const LOGO_FILE = path.resolve(process.cwd(), 'src/assets/logo-sep.jpg');
let cached: Buffer | null | undefined;
function logo(): Buffer | null {
  if (cached === undefined) {
    try {
      cached = readFileSync(LOGO_FILE);
    } catch {
      cached = null; // logo absent : les documents restent valides, sans logo
    }
  }
  return cached;
}

/** Zone utile du logo dans l'image source (pixels), sans les marges blanches */
const SOURCE = 275;
const CROP = { x: 4, y: 76, w: 271, h: 134 };

type Doc = PDFKit.PDFDocument;

/**
 * Dessine le logo recadré à la hauteur voulue, coin haut-gauche en (x, y).
 * Renvoie la largeur occupée (0 si le fichier du logo est absent).
 */
export function drawLogo(doc: Doc, x: number, y: number, height: number): number {
  const img = logo();
  if (!img) return 0;
  const scale = height / CROP.h;
  const width = CROP.w * scale;
  doc.save();
  doc.rect(x, y, width, height).clip();
  doc.image(img, x - CROP.x * scale, y - CROP.y * scale, { width: SOURCE * scale });
  doc.restore();
  return width;
}
