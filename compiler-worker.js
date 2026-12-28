// Runs javac 25 and TeaVM inside the browser. Messages: {id, files:{path:text}, main} -> {id, ok, wasm, diags}
import { load } from "./rt/compiler.wasm-runtime.js";
const fromBase64 = t => { const s = atob(t), a = new Int8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
const bytes = async u => { const r = await fetch(u); if (!r.ok) throw Error(`Could not load ${u} (${r.status})`); return fromBase64((await r.json()).data); };
let compiler, diags = [], queue;
const ready = (async () => {
  const [lib, sdk, runtime, extra] = await Promise.all([load("rt/compiler.wasm"), bytes("rt/compile-classlib-teavm.json"),
    bytes("rt/runtime-classlib-teavm.json"), fetch("rt/course-lib.json").then(r => r.ok ? r.json() : {})]);
  compiler = lib.exports.createCompiler();
  compiler.setSdk(sdk);
  compiler.setTeaVMClasslib(runtime);
  for (const [path, b64] of Object.entries(extra)) compiler.addClassFile(path, fromBase64(b64));
  compiler.onDiagnostic(d => diags.push({ type: d.type, severity: d.severity, file: d.fileName, line: d.lineNumber, col: d.type === "javac" ? d.columnNumber : -1, message: d.message }));
  postMessage({ ready: true });
})();
ready.catch(e => postMessage({ failed: String(e && e.message || e) }));
const run = async ({ id, files, main }) => {
  await ready;
  diags = [];
  compiler.clearSourceFiles();
  compiler.clearOutputFiles();
  for (const [p, t] of Object.entries(files)) compiler.addSourceFile(p, t);
  let ok = false, wasm = null;
  try {
    ok = compiler.compile();
    if (ok) ok = await compiler.generateWebAssembly({ outputName: "app", mainClass: main, obfuscated: false });
    if (ok) wasm = compiler.getWebAssemblyOutputFile("app.wasm");
  } catch (e) { ok = false; diags.push({ type: "internal", severity: "error", line: -1, message: String(e && e.stack || e) }); }
  postMessage({ id, ok, wasm, diags });
};
onmessage = e => { queue = (queue || Promise.resolve()).then(() => run(e.data)); };
