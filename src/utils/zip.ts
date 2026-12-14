import { crc32 } from "node:zlib";

export interface FichierZip {
  /** Chemin dans l'archive, dossiers séparés par `/`. */
  nom: string;
  contenu: Buffer;
}

/**
 * Archive zip sans compression : les PDF et le classeur sont déjà compressés.
 * Suffit sous les limites du format de base (65 535 fichiers, 4 Go).
 */
export function creerZip(fichiers: FichierZip[]): Buffer {
  const entrees: Buffer[] = [];
  const index: Buffer[] = [];
  let position = 0;

  for (const { nom, contenu } of fichiers) {
    const nomOctets = Buffer.from(nom, "utf8");
    const crc = crc32(contenu);

    // En-tête local, puis entrée du répertoire central. Le drapeau 0x0800
    // déclare des noms en UTF-8 (accents des noms de conseillers).
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0x0021, 12); // 01/01/1980, date minimale du format
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(contenu.length, 18);
    local.writeUInt32LE(contenu.length, 22);
    local.writeUInt16LE(nomOctets.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(position, 42);

    entrees.push(local, nomOctets, contenu);
    index.push(central, nomOctets);
    position += local.length + nomOctets.length + contenu.length;
  }

  const repertoire = Buffer.concat(index);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(fichiers.length, 8);
  fin.writeUInt16LE(fichiers.length, 10);
  fin.writeUInt32LE(repertoire.length, 12);
  fin.writeUInt32LE(position, 16);

  return Buffer.concat([...entrees, repertoire, fin]);
}
