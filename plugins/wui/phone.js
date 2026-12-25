/** Whether this is a phone, also on its side, and not a narrow window with a mouse: then what is touched goes to the bottom, near the thumb. The styles ask for the mark that this leaves in the page. */
export const ON_ITS_SIDE = "(pointer: coarse) and (max-width: 959.98px) and (max-height: 500px)";
export const phone = matchMedia(`(pointer: coarse) and (max-width: 759.98px), ${ON_ITS_SIDE}`);

const mark = () => document.documentElement.toggleAttribute("data-phone", phone.matches);
phone.addEventListener("change", mark);
mark();
