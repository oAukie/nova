/** The line smart search ("note …") appends to the notes: on a new line after what's there. */
export const appendedNote = (notes: string, text: string): string =>
  notes.trimEnd() ? `${notes.trimEnd()}\n${text}` : text
