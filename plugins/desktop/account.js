/** What the dialog says when an agent needs an account of the person, or the password that opens the ones they have. */

/** @param {any} navigation @returns {any} for createForm() */
export function accountForm(navigation) {
  const { called, title, command, connected, heading, about, label, send } = navigation.asking();
  const form = heading ? { title: heading, help: about, label: send } : {
    title: `${connected ? "Change" : "Connect"} your ${title} account`, help: `${called} answers you with your own account.`, command, confirm: "guri saves it encrypted and only uses it for you.", label: connected ? "Change" : "Connect",
  };
  return { name: "account", ...form, fields: [{ name: "given", title: heading ? label : "The token that it gives you", type: "secret" }], cancel: navigation.cancel, save: ({ given }) => navigation.connect(given) };
}
