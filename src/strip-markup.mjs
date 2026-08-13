/**
 * Convert wikitext fragments into readable plain text.
 *
 * Named templates are resolved BEFORE the generic template strip at the end.
 * Order matters: the catch-all deletes a template wholesale, so anything
 * carrying content a reader needs must be handled above it. Only five
 * templates ever appear inside task rows — Skillreq, QuestIcon, Coins,
 * LeagueRegion and fairycode — and all five are handled here.
 */
export function stripMarkup(s) {
  if (!s) return '';
  return s
    // {{Skillreq|Slayer|25|pic=...}} -> "Slayer 25"
    .replace(/\{\{Skillreq\|([A-Za-z ]+)\|(\d+)[^}]*\}\}/g, '$1 $2')
    // {{QuestIcon|Wiz Kid}} -> "Wiz Kid"
    .replace(/\{\{QuestIcon\|([^|}]*)[^}]*\}\}/gi, '$1')
    // {{Coins|1000}} -> "1000 coins". The wiki uses both {{Coins}} and {{coins}}.
    .replace(/\{\{Coins\|([^|}]*)[^}]*\}\}/gi, '$1 coins')
    // {{LeagueRegion|Wilderness}} -> "Wilderness"
    .replace(/\{\{LeagueRegion\|([^|}]*)[^}]*\}\}/gi, '$1')
    // {{fairycode|BJQ}} -> "BJQ"
    .replace(/\{\{fairycode\|([^|}]*)[^}]*\}\}/gi, '$1')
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
