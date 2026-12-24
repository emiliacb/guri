/**
 * The Gmail and the Calendar of each person, for the agents that they ask. The README says who can use what.
 */
export { change, create, list } from "./calendar.js";
export { client, saveClient, setup, step } from "./client.js";
export { callback, connect, login } from "./login.js";
export { draft, readMail, search, send } from "./mail.js";
export { account, disconnect, forget, setPlace } from "./person.js";
