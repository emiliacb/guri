/** The foot of a sidebar on a phone, near the thumb. At the left it has the views, the search and the person, which a wide page has over the channels and below them. */
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { openMenu } from "./menu.js";
import { phone } from "./phone.js";
import { newsDot } from "./sidebar.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.nav
 * @param {HTMLElement} options.tabs
 * @param {(id: string) => void} options.go opens a view
 */
export function createFoot({ nav, tabs, go }) {
  const news = newsDot();
  const here = button("here", "here", element("span", "lead"), element("span", "name"), news, icon("chevrons-up-down"));
  const foot = element("div", "foot", here);
  let views = [];

  here.setAttribute("aria-haspopup", "menu");
  here.addEventListener("click", () => openMenu("Views", [views.map(({ id, title, icon: image, news: isUnseen }) => ({ title, image, news: isUnseen, run: () => go(id) }))], here, { side: "top", from: here, look: "views", close: () => {} }));

  /** The same nodes go from one place to the other, so the order of the keys is the one that is seen. */
  function put() {
    const [find, me] = [".find", ".me"].map((selector) => nav.querySelector(selector));
    if (phone.matches) {
      foot.append(find, me);
      nav.append(foot);
    } else {
      tabs.before(find);
      nav.append(me);
      foot.remove();
    }
  }

  return {
    /** @param {any} shown what navigation.sidebar() says */
    update({ rows, chosen, current }) {
      if (isNew(foot, "place", phone.matches)) put();
      if (!phone.matches) return;
      views = rows.filter(({ apart }) => apart === "link");
      const { title, icon: image } = [rows[chosen], rows[current]].find((row) => row?.apart === "link") ?? { title: "Channels", icon: "message" };
      here.hidden = !views.length;
      news.hidden = !views.some((one) => one.news);
      here.classList.toggle("chosen", rows[chosen]?.apart === "link");
      here.ariaLabel = `${title}${news.hidden ? "" : ", something new"}, go to a view`;
      if (!isNew(here, "place", [title, image])) return;
      here.children[0].replaceChildren(icon(image));
      here.children[1].textContent = title;
    },
  };
}
