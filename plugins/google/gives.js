const SCOPE = "https://www.googleapis.com/auth/";

/** What a person can give, with its `scope` in Google. The `usual` ones only read. */
export const GIVES = {
  read: { title: "Read my mail", can: "read your mail", scope: `${SCOPE}gmail.readonly`, usual: true },
  draft: { title: "Write drafts, which nobody gets. Google will say that it can also send, but guri does not do it", can: "write drafts", scope: `${SCOPE}gmail.compose` },
  send: { title: "Send mail as me, without asking me each time", can: "send mail as you", scope: `${SCOPE}gmail.send` },
  see: { title: "See my calendar", can: "see your calendar", scope: `${SCOPE}calendar.events.owned.readonly`, usual: true },
  change: { title: "Create and change events of my calendar", can: "change your calendar", scope: `${SCOPE}calendar.events.owned` },
};

/** Where the agents can use an account, by who can read what they answer. */
export const PLACES = {
  private: "Only in private",
  later: "Also in what I scheduled",
  all: "Wherever I ask",
};
