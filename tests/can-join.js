/** Loaded first by a guri that the tests open to join: this computer can make machines there, whatever it can really do. Nothing of the tests makes one. */
import "../src/plugins.js";
const { LINUX } = await import("../plugins/machine/linux.js");
LINUX.lacks = () => undefined;
