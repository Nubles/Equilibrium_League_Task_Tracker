/** Convert wikitext fragments into readable plain text. */
export function stripMarkup(s) {
  if (!s) return '';
  return s
    // {{Skillreq|Slayer|25|pic=...}} -> "Slayer 25"
    .replace(/\{\{Skillreq\|([A-Za-z ]+)\|(\d+)[^}]*\}\}/g, '$1 $2')
    // [[target|label]] -> "label"
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    // [[target]] -> "target"
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    // ''italic'' / '''bold'''
    .replace(/'{2,3}/g, '')
    // any remaining template
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
