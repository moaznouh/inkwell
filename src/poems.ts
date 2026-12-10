// Public-domain lines only. Dickinson (d. 1886; 1890/1891 editions), Blake (1803),
// Keats (1818), Shakespeare (1611). Basho's hokku (1686) is in the public domain; the English
// is a plain literal rendering written for this project.
export interface Poem { text: string; by: string; src: string; ink: number[]; bleed: number }
export const POEMS: Poem[] = [
  { text: 'Hope is the thing with feathers', by: 'Emily Dickinson', src: 'Poems, 1891', ink: [1, 0], bleed: 1 },
  { text: 'An old pond: a frog jumps in, the sound of water', by: 'Matsuo Basho', src: 'hokku, 1686, literal rendering', ink: [0, 3], bleed: 1.25 },
  { text: 'To see a world in a grain of sand', by: 'William Blake', src: 'Auguries of Innocence, 1803', ink: [2, 0], bleed: 0.8 },
  { text: "I'm nobody! Who are you?", by: 'Emily Dickinson', src: 'Poems, 1891', ink: [3, 0], bleed: 1.1 },
  { text: 'We are such stuff as dreams are made on', by: 'William Shakespeare', src: 'The Tempest, 1611', ink: [1, 2], bleed: 0.9 },
  { text: 'A thing of beauty is a joy for ever', by: 'John Keats', src: 'Endymion, 1818', ink: [0, 1], bleed: 1.15 },
];

/** Give each word an ink from the list, cycling, so a line reads as hand-mixed. */
export function paint(text: string, inks: number[]) {
  let w = 0;
  const out: { ch: string; ink: number }[] = [];
  for (const ch of text) {
    out.push({ ch, ink: inks[w % inks.length] });
    if (ch === ' ') w++;
  }
  return out;
}
