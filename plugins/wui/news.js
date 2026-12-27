import { element } from "./element.js";

/** The only mark of the sidebars: there is something new here for the person. */
export const newsDot = () => Object.assign(element("span", "news"), { role: "img", ariaLabel: "Something new" });
