import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { VoiceLanguage } from '@ai-chatbot/shared';

/** What is used of a Markdown node. */
interface Node {
  type: string;
  value?: string;
  children?: Node[];
}

/** Longer tables say nothing when they are heard; they are on the screen. */
const TABLE_ROWS_MAX = 5;
const SILENT = new Set([
  'code',
  'html',
  'image',
  'thematicBreak',
  'definition',
  'footnoteReference',
]);
/** Every one of these ends a sentence, whether it says so or not. */
const BLOCKS = new Set(['paragraph', 'heading', 'tableRow']);

const parser = unified().use(remarkParse).use(remarkGfm);

function wordsOf(node: Node): string {
  if (SILENT.has(node.type)) return '';
  if (node.type === 'break') return ' ';
  if (node.value !== undefined) return node.value;
  const children = node.children ?? [];
  if (node.type === 'table' && children.length > TABLE_ROWS_MAX + 1) return '';
  const words = children.map(wordsOf);
  if (node.type === 'tableRow') return ended(words.filter(Boolean).join(', '));
  const text = words.join('');
  // The number of a source, "[2]", leads somewhere but says nothing.
  if (node.type === 'link' && /^\[?\d+\]?$/.test(text)) return '';
  return BLOCKS.has(node.type) ? ended(text) : text;
}

function ended(text: string): string {
  const line = text
    .replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, '$1')
    .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,!?…;:](?:\s|$))/g, '')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(line)) return '';
  return /[.!?…:;]$/.test(line) ? `${line}\n` : `${line}.\n`;
}

/** The text of an answer as it is read out, one sentence after another. */
export function sentencesOf(markdown: string, max: number): string[] {
  return wordsOf(parser.parse(markdown) as Node)
    .split('\n')
    .flatMap((line) => line.split(/(?<=[.!?…;])\s+/))
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence))
    .flatMap((sentence) => cut(sentence, max));
}

/** At a space, where there is one. */
function cut(sentence: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const space = Math.max(rest.lastIndexOf(', ', max - 1) + 1, 0) || rest.lastIndexOf(' ', max);
    const end = space > 0 ? space : max;
    pieces.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return rest ? [...pieces, rest] : pieces;
}

/** Sentences put together into pieces of at most `max` characters. */
export function piecesOf(sentences: string[], max: number): string[] {
  const pieces: string[] = [];
  for (const sentence of sentences) {
    const last = pieces.at(-1);
    if (last !== undefined && last.length + 1 + sentence.length <= max) {
      pieces[pieces.length - 1] = `${last} ${sentence}`;
    } else pieces.push(sentence);
  }
  return pieces;
}

/** Vietnamese shows in nearly every second word; English never has these letters. */
export function languageOf(text: string): VoiceLanguage {
  const words = text.match(/\p{L}+/gu) ?? [];
  const vietnamese = words.filter((word) => /[ăđơưạ-ỹ]/iu.test(word.normalize('NFC')));
  return vietnamese.length > words.length / 12 ? 'vi' : 'en';
}
