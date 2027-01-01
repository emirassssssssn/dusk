/** Same length as the text, so positions stay the same. */
const fold = (text: string) => text.replace(/[Iİı]/g, 'i').toLowerCase()

/** Reads words from lines or a list with commas. */
export function readWords(text: string): string[] {
    const words = text
        .split(/[,\n]/)
        .map(word => word.trim())
        .filter(Boolean)
    return [...new Set(words)]
}

/** The first of the words that the text has as a whole word. */
export function findWord(text: string, words: string[]): string | undefined {
    const folded = fold(text)
    return words.find(word => hasWord(folded, fold(word)))
}

function hasWord(text: string, word: string) {
    for (
        let index = text.indexOf(word);
        index !== -1;
        index = text.indexOf(word, index + 1)
    ) {
        const before = text[index - 1] ?? ''
        const after = text[index + word.length] ?? ''
        if (!isInWord(before) && !isInWord(after)) return true
    }

    return false
}

/** Letters have a small and a capital form. Languages without them have no spaces either. */
function isInWord(char: string) {
    return /[0-9_]/.test(char) || char.toLowerCase() !== char.toUpperCase()
}
