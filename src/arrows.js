/**
 * What an arrow says, in every screen: to the right, it goes to another view; down, it opens something in place or a menu; up, what is
 * open closes. An arrow that is a movement, as back, send or the ones of a calendar, is not one of these.
 */
export const arrowOf = (isOpen) => isOpen ? "▴" : "▾";
/** In degrees, of an arrow that points down. */
export const turnOf = (isOpen) => isOpen ? 180 : 0;
