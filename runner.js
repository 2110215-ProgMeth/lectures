// Prepares Java source for the browser, compiles it in a worker and runs the result.
import { load } from "./rt/compiler.wasm-runtime.js";

const strip = s => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, m => m.replace(/[^\n]/g, " "));
const pkgOf = s => (strip(s).match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] || "";
const decodeXml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

// Which class can be started? Prefer the file the learner is looking at.
export function findMain(files, prefer) {
  const names = Object.keys(files).filter(f => f.endsWith(".java"));
  const ordered = prefer && names.includes(prefer) ? [prefer, ...names.filter(n => n !== prefer)] : names;
  for (const f of ordered) {
    const code = strip(files[f]);
    if (/\bvoid\s+main\s*\(/.test(code)) { const p = pkgOf(files[f]); return { file: f, name: (p ? p + "." : "") + f.split("/").pop().replace(/\.java$/, ""), compact: !/\b(class|record|enum|interface)\s+\w+[^{;]*\{[\s\S]*\bvoid\s+main\s*\(/.test(code) }; }
  }
  return null;
}
export const isFx = files => Object.values(files).some(s => /\bimport\s+javafx\.(application|scene|stage)/.test(s));
export const isTest = files => Object.entries(files).some(([f, s]) => f.endsWith(".java") && /@Test\b/.test(strip(s)));
export const readsInput = files => Object.values(files).some(s => /\bSystem\.in\b|\bIO\.readln\b/.test(s));

const lineSafe = (src, from, to) => src.replace(from, to);

function testMain(files) {
  const groups = [], out = {};
  let n = 0;
  for (const [f, src] of Object.entries(files)) {
    const code = strip(src);
    if (!f.endsWith(".java") || !/@Test\b/.test(code)) continue;
    const cls = (code.match(/\bclass\s+(\w+)/) || [])[1], pkg = pkgOf(src);
    if (!cls) continue;
    const by = tag => [...code.matchAll(new RegExp("@" + tag + "\\b((?:\\s*@\\w+(?:\\([^)]*\\))?)*)\\s*((?:\\w+\\s+)*?)void\\s+(\\w+)\\s*\\(", "g"))].map(m => ({ name: m[3], off: /@Disabled/.test(m[1]), at: m.index }));
    const be = by("BeforeEach"), ae = by("AfterEach"), ba = by("BeforeAll"), aa = by("AfterAll");
    const runner = "RunTests" + (++n);
    let body = "";
    for (const t of by("Test")) {
      const disabled = t.off || /@Disabled(\([^)]*\))?\s*$/.test(code.slice(0, t.at));
      body += disabled ? `        r.group("  - ${t.name} (disabled)");\n`
        : `        r.test("${t.name}", () -> { ${cls} t = new ${cls}(); ${be.map(b => `t.${b.name}(); `).join("")}${ae.length ? `try { t.${t.name}(); } finally { ${ae.map(b => `t.${b.name}(); `).join("")}}` : `t.${t.name}();`} });\n`;
    }
    const dir = pkg ? pkg.replace(/\./g, "/") + "/" : "";
    out[dir + runner + ".java"] = `${pkg ? `package ${pkg};\n` : ""}public class ${runner} {\n    public static void run(fxrt.TestRun r) throws Throwable {\n        r.group("${cls}");\n${ba.map(b => `        ${cls}.${b.name}();\n`).join("")}${body}${aa.map(b => `        ${cls}.${b.name}();\n`).join("")}    }\n}\n`;
    groups.push((pkg ? pkg + "." : "") + runner);
  }
  // A class without a package can only be reached from the same (unnamed) package.
  out["RunTestsMain.java"] = `public class RunTestsMain {\n    public static void main(String[] a) throws Throwable {\n        fxrt.TestRun r = new fxrt.TestRun();\n${groups.map(g => `        ${g}.run(r);\n`).join("")}        r.end();\n    }\n}\n`;
  return { files: out, main: "RunTestsMain" };
}

function fxmlMaker(path, xml, k, files) {
  const doc = new DOMParser().parseFromString(xml, "text/xml"), bad = doc.querySelector("parsererror");
  if (bad) throw Error(path + ": " + bad.textContent.trim().split("\n")[0]);
  const imports = [...xml.matchAll(/<\?import\s+([\w.*]+)\s*\?>/g)].map(m => m[1]);
  const ctl = doc.documentElement.getAttribute("fx:controller");
  const pkg = ctl && ctl.includes(".") ? ctl.slice(0, ctl.lastIndexOf(".")) : "";
  let n = 0, body = "";
  const q = JSON.stringify, cap = s => s[0].toUpperCase() + s.slice(1);
  const src = ctl ? files[ctl.replace(/\./g, "/") + ".java"] || "" : "";
  const value = (name, v) => /^-?\d+(\.\d+)?$/.test(v) && !/^(text|id|promptText|style|title)$/.test(name) ? v : /^(true|false)$/.test(v) ? v : name === "alignment" ? "javafx.geometry.Pos." + v : q(v);
  const visit = el => {
    const id = "n" + n++;
    body += `        ${el.tagName} ${id} = new ${el.tagName}();\n`;
    for (const { name, value: v } of [...el.attributes]) {
      if (name.startsWith("xmlns") || name === "fx:controller") continue;
      if (name === "fx:id") { if (ctl && new RegExp("\\b" + v + "\\b").test(src)) body += `        c.${v} = ${id};\n`; body += `        ${id}.setId(${q(v)});\n`; }
      else if (name.startsWith("on") && v.startsWith("#")) body += `        ${id}.set${cap(name)}(e -> ${new RegExp("\\b" + v.slice(1) + "\\s*\\(\\s*\\)").test(src) ? `c.${v.slice(1)}()` : `c.${v.slice(1)}(e)`});\n`;
      else if (name.includes(".")) { const [a, b] = name.split("."); body += `        ${a}.set${cap(b)}(${id}, ${value(b, v)});\n`; }
      else if (name === "styleClass") body += `        ${id}.getStyleClass().add(${q(v)});\n`;
      else body += `        ${id}.set${cap(name)}(${value(name, v)});\n`;
    }
    for (const kid of el.children) {
      if (/^[a-z]/.test(kid.tagName)) {
        if (kid.tagName === "padding") { const i = kid.firstElementChild, g = a => i.getAttribute(a) || 0; body += `        ${id}.setPadding(new javafx.geometry.Insets(${g("top")}, ${g("right")}, ${g("bottom")}, ${g("left")}));\n`; }
        else for (const x of kid.children) { const c = visit(x); body += kid.tagName === "children" ? `        ${id}.getChildren().add(${c});\n` : `        ${id}.set${cap(kid.tagName)}(${c});\n`; }
      } else { const c = visit(kid); body += `        ${id}.getChildren().add(${c});\n`; }
    }
    return id;
  };
  const root = visit(doc.documentElement), cls = "Fxml" + k;
  const initialize = /\bvoid\s+initialize\s*\(\s*\)/.test(src) ? "        c.initialize();\n" : "";
  return { cls: (pkg ? pkg + "." : "") + cls, file: (pkg ? pkg.replace(/\./g, "/") + "/" : "") + cls + ".java",
    text: `${pkg ? `package ${pkg};\n` : ""}${imports.map(i => `import ${i};\n`).join("")}public class ${cls} {\n    public static Object make() {\n${ctl ? `        ${ctl} c = new ${ctl}();\n` : ""}${body}${initialize}        return ${root};\n    }\n}\n` };
}

export function prepare(files, prefer, asTest) {
  const java = {}, res = {};
  for (const [f, t] of Object.entries(files)) (f.endsWith(".java") ? java : res)[f] = t;
  if (asTest) { const t = testMain(java); return { files: { ...java, ...t.files }, main: t.main, res, fx: isFx(java) }; }
  const m = findMain(java, prefer);
  if (!m) return { error: "No main method was found. Add  public static void main(String[] args)  or  void main()." };
  if (!isFx(java)) return { files: java, main: m.name, res, fx: false };
  const apps = [];
  let k = 0, reg = "";
  for (const f of Object.keys(java)) {
    // @FXML private members are filled in by the loader, so open them up. Line numbers stay the same.
    java[f] = lineSafe(java[f], /(@FXML\s+)private\b/g, "$1");
    java[f] = java[f].replace(/\bgetClass\(\)(\s*)\.getResource\(/g, "fxrt.Res.get(getClass(),$1").replace(/\b([A-Z]\w*)\.class(\s*)\.getResource\(/g, "fxrt.Res.get($1.class,$2");
    const a = strip(java[f]).match(/\bclass\s+(\w+)\s+extends\s+Application\b/), p = pkgOf(java[f]);
    if (a) { const full = (p ? p + "." : "") + a[1]; apps.push(full); }
  }
  for (const [f, t] of Object.entries(res)) if (f.endsWith(".fxml")) { const m = fxmlMaker(f, t, ++k, java); java[m.file] = m.text; reg += `        javafx.fxml.FXMLLoader.register(${JSON.stringify(f)}, ${m.cls}::make);\n`; }
  const own = apps.includes(m.name) ? m.name : apps[0];
  const isStatic = /\bstatic\s+void\s+main\s*\(\s*(?:final\s+)?String/.test(strip(java[m.file]));
  if (!isStatic && apps.length === 0) return { files: java, main: m.name, res, fx: true };
  java["StartFx.java"] = `public class StartFx {\n    public static void main(String[] a) throws Throwable {\n        fxrt.Fx.maker = n -> {\n            if (n == null) n = ${JSON.stringify(own || "")};\n${apps.map(x => `            if (n.equals("${x}")) return new ${x}();\n`).join("")}            return null;\n        };\n${reg}        ${m.name}.main(${isStatic ? "a" : ""});\n    }\n}\n`;
  return { files: java, main: "StartFx", res, fx: true };
}

let isReady = false;
export const loaded = () => isReady;
let worker, ready, waiting = new Map(), seq = 0;
export function startCompiler() {
  if (ready) return ready;
  ready = new Promise((ok, no) => {
    const fail = m => { ready = null; worker = null; no(Error(m)); };
    try { worker = new Worker(new URL("compiler-worker.js", import.meta.url), { type: "module" }); } catch (e) { return fail(String(e)); }
    worker.onerror = e => fail(e.message || "The Java compiler could not be loaded.");
    worker.onmessage = ({ data }) => { if (data.ready) { isReady = true; ok(); } else if (data.failed) fail(data.failed); else { waiting.get(data.id)?.(data); waiting.delete(data.id); } };
  });
  return ready;
}
export async function compile(p) {
  await startCompiler();
  return new Promise(ok => { waiting.set(++seq, ok); worker.postMessage({ id: seq, files: p.files, main: p.main }); });
}

const HIDE = /^\s*at (org\.teavm|fxrt\.|StartFx|RunTests|java\.lang\.Thread[.$]|.*\$lambda\$_\d+_\d+\.|java\.lang\.Fiber|.*\$caller\$|javafx\.)/;
// Turns single characters into lines of text, and drops stack lines that belong to this page and not to the program.
export function sink(write) {
  const held = { out: "", err: "" };
  let timer = 0;
  const flush = () => { timer = 0; for (const k of ["err", "out"]) if (held[k] && !/^\s*at /.test(held[k])) { write(k, held[k]); held[k] = ""; } };
  const put = k => c => {
    held[k] += String.fromCharCode(c);
    if (c === 10) { if (globalThis.RAW || !HIDE.test(held[k]) && !/TeaVMExitError/.test(held[k])) write(k, held[k]); held[k] = ""; } else if (!timer) timer = setTimeout(flush, 30);
  };
  return { out: put("out"), err: put("err"), flush };
}

// Runs a compiled window program on the page. (Console programs run in run-worker.js.)
Error.stackTraceLimit = 80;
let session = 0;
export async function runHere(wasm, { host, res, write, onExit }) {
  const mine = ++session, s = sink((k, t) => { if (mine === session) write(k, t); });
  let done = false;
  const exit = c => { if (done) return; done = true; s.flush(); if (mine === session) onExit(c); };
  globalThis.courseFx.start(host, res);
  const app = await load(wasm, { onExit: exit, stackDeobfuscator: { enabled: true, path: new URL("rt/deobfuscator.wasm", import.meta.url).href, infoLocation: "embedded" },
    installImports(o) { o.teavmConsole.putcharStdout = s.out; o.teavmConsole.putcharStderr = s.err; o.teavmConsole.getchar = () => -1; } });
  try { app.exports.main([]); } catch (e) { if (!/TeaVMExitError/.test(String(e && e.name || e) + String(e && e.constructor && e.constructor.name))) { write("err", String(e) + "\n"); exit(1); } }
}
export function stopHere() { session++; globalThis.courseFx.stop(); }
