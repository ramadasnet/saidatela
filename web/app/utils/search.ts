// Case-insensitive search with wildcards: `*` matches any run of characters and `?` a single one.
// A term without wildcards matches anywhere in the text; a term with wildcards must match the whole
// text, so `goo*` finds names starting with "goo" and `*game*` names containing "game".
export function wildcardMatcher(term: string): (text: string) => boolean {
    const pattern = term.trim().toLowerCase()
    if (!pattern) {
        return () => true
    }
    if (!/[*?]/.test(pattern)) {
        return (text) => text.toLowerCase().includes(pattern)
    }
    const source = pattern
        .split("")
        .map((char) => (char === "*" ? ".*" : char === "?" ? "." : char.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
        .join("")
    const regex = new RegExp(`^${source}$`, "s")
    return (text) => regex.test(text.toLowerCase())
}
