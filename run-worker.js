// Runs one compiled console program. The page stops a program by ending this worker.
import { load } from "./rt/compiler.wasm-runtime.js";
Error.stackTraceLimit = 80;
let order = [], timer = 0;
const send = () => { timer = 0; if (order.length) postMessage({ chunks: order.map(([k, a]) => [k, String.fromCharCode(...a)]) }); order = []; };
const LIMIT = 100000; // characters; after that the page ends the program
let total = 0;
const put = k => c => {
  if (total === LIMIT) { total++; send(); postMessage({ flood: true }); }
  if (total > LIMIT) return;
  if (!order.length || order[order.length - 1][0] !== k) order.push([k, []]);
  order[order.length - 1][1].push(c);
  if (++total % 2000 === 0) send();
  else if (!timer) timer = setTimeout(send, 20);
};
onmessage = async ({ data }) => {
  const input = new TextEncoder().encode(data.stdin || "");
  let at = 0;
  const exit = code => { send(); postMessage({ exit: code }); };
  try {
    const app = await load(data.wasm, { onExit: exit, stackDeobfuscator: { enabled: true, path: new URL("rt/deobfuscator.wasm", import.meta.url).href, infoLocation: "embedded" },
      installImports(o) { o.teavmConsole.putcharStdout = put("out"); o.teavmConsole.putcharStderr = put("err"); o.teavmConsole.getchar = () => at < input.length ? input[at++] : -1; } });
    app.exports.main([]);
  } catch (e) { if (!/TeaVMExitError/.test(String(e && e.stack || e) + (e && e.constructor && e.constructor.name))) { for (const ch of String(e) + "\n") put("err")(ch.charCodeAt(0)); exit(1); } }
};
