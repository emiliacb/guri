/** The last conversations, below the field while none is open. */
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";

/** @param {HTMLElement} node @param {any} app @param {any} navigation */
export function createRecent(node, app, navigation) {
  node.addEventListener("click", ({ target }) => {
    const talk = target.closest(".talk");
    if (talk) navigation.open(talk.channel);
  });

  return {
    update() {
      keep(node, navigation.recent(), {
        key: ({ title }) => title,
        make: ({ title }) => element("section", "", element("h2", "", title), element("div")),
        update(section, { rows }) {
          section.hidden = !rows.length;
          keep(section.lastChild, rows, {
            key: ({ id }) => id,
            make: ({ id }) => Object.assign(button("open", "talk", element("span", "mark"), element("b"), element("time"), element("span", "said")), { channel: id }),
            update(row, { id, name, text, when }) {
              const [mark, title, time, words] = row.children;
              const isPicked = id === navigation.picked();
              if (isNew(row, "who", name)) mark.replaceChildren(name.startsWith("@") ? avatar(app, name.split("/")[0]) : icon("hash", { size: 15 }));
              title.textContent = name.slice(1);
              time.textContent = when;
              words.textContent = text;
              if (isPicked && !row.classList.contains("picked")) queueMicrotask(() => row.scrollIntoView({ block: "nearest" }));
              row.classList.toggle("picked", isPicked);
            },
          });
        },
      });
    },
  };
}
