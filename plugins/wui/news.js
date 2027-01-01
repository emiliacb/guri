import { icon } from "./icon.js";

/** The only mark of the sidebars: something here notifies the person. What is only new has its name in bold. */
export const callsMark = () => {
  const mark = Object.assign(icon("asterisk", { size: 15 }), { role: "img", ariaLabel: "For you" });
  mark.classList.add("calls");
  return mark;
};
