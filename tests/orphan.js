/** Ends a program that a test opened when the test does not live to do it, or it would keep its port for ever. */
const { ppid } = process;
setInterval(() => { if (process.ppid !== ppid) process.exit(); }, 1_000).unref();
