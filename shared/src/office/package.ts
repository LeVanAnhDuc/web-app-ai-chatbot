import { strFromU8, unzipSync, zipSync } from 'fflate';
import { DOMParser, onErrorStopParsing, type Document, type Element } from '@xmldom/xmldom';

/** What an Office file may unpack to. A small file can hold gigabytes of the same byte. */
export const OFFICE_LIMITS = { parts: 5_000, bytes: 100 * 1024 * 1024 };

/** The file is broken, or more than the limits. */
export class OfficeError extends Error {}

export type EditProblem = 'joined' | 'table' | 'sheetName' | 'room' | 'formula';

/** A change that cannot be made. The message is for an AI, `problem` for the user. */
export class EditError extends OfficeError {
  constructor(
    message: string,
    readonly problem?: EditProblem,
  ) {
    super(message);
  }
}

/** The parts of an Office file by their path. */
export type Parts = Record<string, Uint8Array>;

export type OfficeFormat = 'docx' | 'xlsx';

const WORD_PART = 'word/document.xml';
const EXCEL_PART = 'xl/workbook.xml';

/** Which of the two a file is, by what lies in it; nothing is unpacked. Null for any other. */
export function officeFormat(bytes: Uint8Array): OfficeFormat | null {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  let format: OfficeFormat | null = null;
  try {
    unzipSync(bytes, {
      filter({ name }) {
        if (name === WORD_PART) format = 'docx';
        else if (name === EXCEL_PART) format = 'xlsx';
        return false;
      },
    });
  } catch {
    // A damaged one is still one of the two when that part was seen.
  }
  return format;
}

export function unpack(bytes: Uint8Array): Parts {
  let count = 0;
  let size = 0;
  try {
    return unzipSync(bytes, {
      filter({ originalSize }) {
        size += originalSize;
        // No part gets more room than it says it needs, so this bounds what is unpacked.
        if (++count > OFFICE_LIMITS.parts || size > OFFICE_LIMITS.bytes) {
          throw new OfficeError('too large');
        }
        return true;
      },
    });
  } catch (err) {
    throw err instanceof OfficeError ? err : new OfficeError('not a whole zip file');
  }
}

/** The parts as one file. What says which types they are goes first, as Office does it. */
export function pack(parts: Parts): Uint8Array {
  const { '[Content_Types].xml': types, ...rest } = parts;
  return zipSync({ ...(types && { '[Content_Types].xml': types }), ...rest }, { level: 6 });
}

export function partText(parts: Parts, path: string): string | null {
  const bytes = Object.hasOwn(parts, path) ? parts[path] : undefined;
  return bytes ? strFromU8(bytes) : null;
}

export function parseXml(text: string): Document {
  try {
    // No entities of its own are ever expanded by this parser.
    return new DOMParser({ onError: onErrorStopParsing, locator: false }).parseFromString(
      text.replace(/^\ufeff/, ''),
      'text/xml',
    );
  } catch {
    throw new OfficeError('broken XML');
  }
}

export function xmlPart(parts: Parts, path: string): Document | null {
  const text = partText(parts, path);
  return text === null ? null : parseXml(text);
}

/** The elements right inside, of these names when given. Prefixes differ between writers. */
export function children(
  parent: Element | Document | null | undefined,
  ...names: string[]
): Element[] {
  const found: Element[] = [];
  for (let node = parent?.firstChild ?? null; node; node = node.nextSibling) {
    if (
      node.nodeType === 1 &&
      (names.length === 0 || names.includes((node as Element).localName!))
    ) {
      found.push(node as Element);
    }
  }
  return found;
}

export const child = (parent: Element | Document | null | undefined, name: string) =>
  children(parent, name)[0];

/** An attribute by its name without a prefix. */
export function attr(element: Element | undefined, name: string): string | null {
  if (!element) return null;
  for (let i = 0; i < element.attributes.length; i++) {
    const found = element.attributes.item(i)!;
    if ((found.localName ?? found.name) === name) return found.value;
  }
  return null;
}

/** `w:val` of a child: `<w:b/>` is on, `<w:b w:val="0"/>` is off. */
export function isOn(parent: Element | undefined, name: string): boolean | null {
  const element = child(parent, name);
  if (!element) return null;
  return !['0', 'false', 'off', 'none'].includes(attr(element, 'val') ?? '');
}

/** Where the relations of a part lead to, by their id. */
export function relations(parts: Parts, path: string): Map<string, string> {
  const cut = path.lastIndexOf('/') + 1;
  const folder = path.slice(0, cut);
  const doc = xmlPart(parts, `${folder}_rels/${path.slice(cut)}.rels`);
  return new Map(
    children(doc?.documentElement).flatMap((rel) => {
      const id = attr(rel, 'Id');
      const target = attr(rel, 'Target');
      if (!id || !target || attr(rel, 'TargetMode') === 'External') return [];
      return [[id, target.startsWith('/') ? target.slice(1) : resolve(folder + target)]];
    }),
  );
}

function resolve(path: string): string {
  const out: string[] = [];
  for (const step of path.split('/')) {
    if (step === '..') out.pop();
    else if (step !== '.') out.push(step);
  }
  return out.join('/');
}
