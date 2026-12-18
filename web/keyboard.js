// What the keys do in the widgets of the interface that a browser does not handle by itself. Nothing here touches
// the page: the interface applies what these functions answer, and the tests can load them without a browser.

/**
 * A key pressed in a search field whose suggestions show in a list below it, as the ARIA pattern « combobox »
 * describes: the focus stays in the field, where the text is typed, and the arrows move a highlight through the
 * list, which Enter chooses and Escape closes. `active` is the option highlighted, -1 for none.
 * Returns the new state, `choose` when an option is chosen, and `handled` false for a key left to the field —
 * the arrows Left and Right, Home and End move in the text.
 */
export function comboboxKey(key, { active, count, expanded }) {
  const keep = { active, expanded, handled: false };
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (count === 0) return keep;
    const down = key === 'ArrowDown';
    // From the field, Down goes to the first option and Up to the last; then both go round.
    const next = !expanded || active < 0 ? (down ? 0 : count - 1) : (active + (down ? 1 : count - 1)) % count;
    return { active: next, expanded: true, handled: true };
  }
  if (key === 'Enter' && expanded && active >= 0 && active < count) {
    return { active, expanded: false, choose: active, handled: true };
  }
  if (key === 'Escape' && expanded) return { active: -1, expanded: false, handled: true };
  return keep;
}

// What an arrow moves the extract by: half of what it shows, so that each step keeps a part of the previous one.
const STEP = 0.5;

/**
 * The centre of the extract of the preview once an arrow is pressed on the miniature, as fractions of the map.
 * `share` is the part of the map the extract shows, across and down. The centre stays where the extract still
 * fits in the map: pressing on past the edge does nothing. Undefined for any other key.
 */
export function movedCenter(key, center, share) {
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (!moves[key]) return undefined;
  const [dx, dy] = moves[key];
  const within = (value, part) => Math.min(Math.max(value, Math.min(part / 2, 0.5)), Math.max(1 - part / 2, 0.5));
  return {
    x: within(center.x + dx * STEP * share.x, share.x),
    y: within(center.y + dy * STEP * share.y, share.y),
  };
}
