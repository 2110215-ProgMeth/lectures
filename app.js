import * as R from "./runner.js";
// The page asks for app.js?v=<stamp>. The data uses the same stamp, so an update never mixes with cached files.
const V = new URL(import.meta.url).search;
const $ = id => document.getElementById(id), root = document.documentElement;
const store = { get(k) { try { return JSON.parse(localStorage.getItem("progmeth:" + k)); } catch { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem("progmeth:" + k) : localStorage.setItem("progmeth:" + k, JSON.stringify(v)); } catch { /* storage is off: edits last until the page closes */ } } };
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
let index = [], lec = -1, lessons = {}, programs = {};

const KW = new Set("abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package permits private protected public record return sealed short static super switch synchronized this throw throws try void volatile while var true false null yield".split(" "));
const paint = src => src.replace(/(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|("""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(@\w+)|\b(\d[\w.]*)|([A-Za-z_$][\w$]*)|([&<])/g, (m, c, s, a, n, w, x) =>
  c ? `<i class="c">${esc(c)}</i>` : s ? `<i class="s">${esc(s)}</i>` : a ? `<i class="a">${a}</i>` : n ? `<i class="n">${n}</i>` : w ? (KW.has(w) ? `<i class="k">${w}</i>` : w) : x === "&" ? "&amp;" : "&lt;");

// ---------- the program in the panel
const PLAY = { key: "play", title: "Playground", files: { "Main.java": "void main() {\n    IO.println(\"Hello, Prog Meth!\");\n}\n" }, open: "Main.java", note: "Write anything here. Your code stays in this browser." };
let cur = null, file = "", marks = [], busy = 0, worker = null, windows = 0;

function show(p, { run = false, focus = false } = {}) {
  halt();
  const saved = store.get("code:" + p.key);
  cur = { ...p, files: { ...(saved && saved.files || p.files) }, stdin: saved && saved.stdin != null ? saved.stdin : p.stdin || "" };
  $("ptitle").textContent = p.title; $("pback").hidden = !p.slide; $("pback").href = "#" + (p.slide || "lec0");
  $("note").hidden = !p.note; $("note").textContent = p.note || "";
  $("stdin").value = cur.stdin; $("newfile").hidden = true;
  $("out").textContent = ""; $("state").textContent = ""; marks = [];
  for (const b of document.querySelectorAll(".run.on")) b.classList.remove("on");
  document.querySelector(`[data-run="${p.key}"]`)?.classList.add("on");
  pick(p.open in cur.files ? p.open : Object.keys(cur.files)[0]);
  $("run").textContent = isTestRun() ? "Run tests" : "Run";
  if (focus) openDock();
  if (run) go();
}
// With both tests and a main method, the open file decides.
const isTestRun = () => R.isTest(cur.files) && (!R.findMain(cur.files) || R.isTest({ [file]: cur.files[file] }));
function pick(f) { file = f; $("run").textContent = isTestRun() ? "Run tests" : "Run"; $("src").value = cur.files[f]; tabs(); draw(); $("ed").scrollTo(0, 0); }
function tabs() {
  $("files").replaceChildren(...Object.keys(cur.files).map(f => {
    const b = document.createElement("button"); b.type = "button"; b.role = "tab"; b.textContent = f.split("/").pop(); b.title = f; b.dataset.file = f;
    b.setAttribute("aria-selected", f === file); b.tabIndex = f === file ? 0 : -1; b.classList.toggle("err", marks.some(m => m.file === f)); return b; }));
  $("files").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function draw() {
  const src = $("src").value, bad = new Set(marks.filter(m => m.file === file).map(m => m.line));
  $("hl").innerHTML = (file.endsWith(".java") ? paint(src) : esc(src)) + "\n";
  $("gut").innerHTML = src.split("\n").map((_, i) => bad.has(i + 1) ? `<b>${i + 1}</b>` : i + 1).join("\n");
  $("inp").hidden = !R.readsInput(cur.files);
}
function changed() { cur.files[file] = $("src").value; if (marks.length) { marks = []; tabs(); } draw(); store.set("code:" + cur.key, { files: cur.files, stdin: $("stdin").value }); }
$("src").addEventListener("input", changed);
$("stdin").addEventListener("input", changed);
let tabLeaves = false;
$("src").addEventListener("keydown", e => {
  const t = e.target, a = t.selectionStart, z = t.selectionEnd, v = t.value;
  const put = s => { if (!document.execCommand("insertText", false, s)) { t.setRangeText(s, t.selectionStart, t.selectionEnd, "end"); changed(); } };
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
  else if (e.key === "Escape") { tabLeaves = true; $("state").textContent = "Press Tab to leave the editor."; return; }
  else if (e.key === "Tab" && !tabLeaves) {
    e.preventDefault();
    const s = v.lastIndexOf("\n", a - 1) + 1;
    if (a === z && !e.shiftKey) put(" ".repeat(4 - (a - s) % 4));
    else { const block = v.slice(s, z), next = e.shiftKey ? block.replace(/^ {1,4}/gm, "") : block.replace(/^(?=.)/gm, "    "); t.setSelectionRange(s, z); put(next); t.setSelectionRange(a === z ? Math.max(s, a - (block.length - next.length)) : s, a === z ? Math.max(s, a - (block.length - next.length)) : s + next.length); }
  } else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); const line = v.slice(v.lastIndexOf("\n", a - 1) + 1, a), ind = line.match(/^ */)[0], open = /[{(]\s*$/.test(line);
    put("\n" + ind + (open ? "    " : "")); if (open && /^\s*[})]/.test(v.slice(z, z + 1))) { const at = t.selectionStart; put("\n" + ind); t.setSelectionRange(at, at); } }
  else if (e.key === "}" && a === z && /^ {4,}$/.test(v.slice(v.lastIndexOf("\n", a - 1) + 1, a))) { e.preventDefault(); t.setSelectionRange(a - 4, a); put("}"); }
  tabLeaves = false;
});
$("files").addEventListener("click", e => { const b = e.target.closest("[data-file]"); if (b) pick(b.dataset.file); });
$("files").addEventListener("keydown", e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const all = Object.keys(cur.files); pick(all[(all.indexOf(file) + d + all.length) % all.length]); $("files").querySelector("[aria-selected=true]").focus(); });
$("addfile").addEventListener("click", () => { $("newfile").hidden = !$("newfile").hidden; if (!$("newfile").hidden) $("fname").focus(); });
$("newfile").addEventListener("submit", e => {
  e.preventDefault(); let f = $("fname").value.trim(); if (!f) return; if (!/\.\w+$/.test(f)) f += ".java";
  if (!/^[\w/.-]+$/.test(f)) { $("state").textContent = "Use letters, digits and _ in a file name."; return; }
  const dir = file.includes("/") && !f.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : ""; f = dir + f;
  if (!(f in cur.files)) cur.files[f] = f.endsWith(".java") ? `${f.includes("/") ? `package ${f.slice(0, f.lastIndexOf("/")).replace(/\//g, ".")};\n\n` : ""}public class ${f.split("/").pop().replace(".java", "")} {\n\n}\n` : "";
  $("fname").value = ""; $("newfile").hidden = true; pick(f); changed(); $("src").focus();
});
$("reset").addEventListener("click", () => { const p = cur.key === "play" ? PLAY : { key: cur.key, ...programs[cur.key] }; store.set("code:" + cur.key, null); show(p); $("state").textContent = "The original code is back."; });

// ---------- running
const gc = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 95, 1, 120, 0])); } catch { return false; } })();
const nice = m => m.replace(/\b(?:java|javafx|lec0\d|shop|org\.junit)(?:\.[a-z]\w*)*\.(?=[A-Z])/g, "");
let size = 0, low = null;
function write(kind, text) {
  if (size > 120000) return;
  size += text.length;
  const out = $("out"), box = $("res"), cls = kind === "err" ? "e" : kind === "m" ? "m" : /^ {2}✓/.test(text) ? "g" : "";
  if (low === null) { low = box.scrollHeight - box.scrollTop - box.clientHeight < 40; requestAnimationFrame(() => { if (low) box.scrollTop = box.scrollHeight; low = null; }); }
  const end = out.lastChild;
  if (cls && end && end.className === cls) end.firstChild.appendData(text);
  else if (cls) { const s = document.createElement("span"); s.className = cls; s.textContent = text; out.append(s); }
  else if (end && end.nodeType === 3) end.appendData(text); else out.append(text);
  if (size > 120000) flood();
}
function flood() { halt(); size = 1e9; $("state").textContent = "Stopped."; $("out").append("\n(Too much output, so the program was stopped. Is there a loop that never ends?)\n"); $("res").scrollTop = $("res").scrollHeight; }
function halt() { busy++; if (worker) { worker.terminate(); worker = null; } R.stopHere(); windows = 0; $("stop").disabled = true; $("run").disabled = false; }
function ended(code, t0) { $("stop").disabled = true; $("run").disabled = false; $("state").textContent = code ? "Ended with an exception." : `Finished in ${((performance.now() - t0) / 1000).toFixed(1)} s.`; if (!$("out").textContent && !code) write("m", "(The program printed nothing.)\n"); }

async function go() {
  halt(); const me = busy, test = isTestRun(); size = 0; marks = []; tabs(); draw(); $("out").textContent = ""; $("run").textContent = test ? "Run tests" : "Run";
  if (!gc) { write("err", "This browser is too old to run Java here. Please use a current version of Chrome, Edge, Firefox or Safari.\n"); return; }
  let p; try { p = R.prepare(cur.files, file, test); } catch (e) { write("err", e.message + "\n"); return; }
  if (p.error) { write("err", p.error + "\n"); return; }
  $("run").disabled = true; $("stop").disabled = false; $("state").textContent = R.loaded() ? "Compiling…" : "Loading the Java compiler (9 MB, first time only)…";
  let r; try { await R.startCompiler(); if (me !== busy) return; $("state").textContent = "Compiling…"; r = await R.compile(p); } catch (e) { if (me === busy) { halt(); $("state").textContent = ""; write("err", "The Java compiler could not be loaded. Check your connection, then press Run again.\n" + e.message + "\n"); } return; }
  if (me !== busy) return;
  if (!r.ok) { halt(); return problems(r.diags); }
  const t0 = performance.now(); $("state").textContent = "Running…";
  if (p.fx) {
    await R.runHere(r.wasm, { host: $("win"), res: p.res, write, onExit: c => { if (me === busy) ended(c, t0); } });
    return;
  }
  const w = worker = new Worker(new URL("run-worker.js", import.meta.url), { type: "module" }), s = R.sink((k, t) => { if (me === busy) write(k, t); });
  w.onerror = e => { if (me === busy) { halt(); write("err", (e.message || "The program could not start.") + "\n"); } };
  w.onmessage = ({ data }) => {
    if (me !== busy) return;
    if (data.flood) flood();
    else if (data.chunks) { for (const [k, text] of data.chunks) for (let i = 0; i < text.length && me === busy; i++) s[k](text.charCodeAt(i)); }
    else { s.flush(); w.terminate(); worker = null; ended(data.exit, t0); }
  };
  w.postMessage({ wasm: r.wasm, stdin: $("stdin").value });
}
function problems(diags) {
  const errs = diags.filter(d => d.severity === "error"), mine = errs.filter(d => d.file && d.file in cur.files);
  marks = mine.map(d => ({ file: d.file, line: d.line })); $("state").textContent = `${errs.length} compile ${errs.length === 1 ? "error" : "errors"}`;
  const out = $("out"); out.textContent = "";
  for (const d of errs.slice(0, 20)) {
    if (!mine.includes(d)) { const missing = /was not found|not found/i.test(d.message); write("err", (missing ? "This page does not have that part of the Java library. Run it in IntelliJ instead.\n" : "") + nice(d.message) + "\n"); continue; }
    const b = document.createElement("button"), h = document.createElement("b"); b.type = "button"; h.textContent = `${d.file.split("/").pop()}, line ${d.line}`; b.append(h, "\n" + nice(d.message)); b.addEventListener("click", () => jump(d)); out.append(b);
  }
  if (mine[0] && mine[0].file !== file) pick(mine[0].file); else { tabs(); draw(); }
  if (mine[0]) see(mine[0].line); $("res").scrollTop = 0;
}
const see = line => { const y = (line - 1) * 21; if (y < $("ed").scrollTop || y > $("ed").scrollTop + $("ed").clientHeight - 60) $("ed").scrollTop = Math.max(0, y - 80); };
function jump(d) { if (file !== d.file) pick(d.file); const L = $("src").value.split("\n"); let at = 0; for (let i = 0; i < d.line - 1; i++) at += L[i].length + 1; at += Math.max(0, (d.col || 1) - 1); $("src").focus({ preventScroll: true }); $("src").setSelectionRange(at, at); see(d.line); }
$("run").addEventListener("click", go);
$("stop").addEventListener("click", () => { halt(); $("state").textContent = "Stopped."; });
$("win").addEventListener("fxwindows", e => { windows = e.detail; if (windows) { $("state").textContent = "The window is open."; $("res").scrollTop = 0; } });

// ---------- layout
let last = null;
const wide = () => matchMedia("(min-width:1000px)").matches;
function openDock() { last = document.activeElement; root.classList.add("dock-open"); if (!wide()) { document.body.style.overflow = "hidden"; $("dclose").focus({ preventScroll: true }); } }
function closeDock() { root.classList.remove("dock-open"); document.body.style.overflow = ""; last?.focus?.({ preventScroll: true }); }
$("dclose").addEventListener("click", closeDock); $("pback").addEventListener("click", () => { if (!wide()) closeDock(); });
addEventListener("resize", () => { if (wide()) document.body.style.overflow = ""; });
$("play").addEventListener("click", () => show(PLAY, { focus: true }));
const nav = on => { root.classList.toggle("nav-open", on); $("menu").setAttribute("aria-expanded", on); };
$("menu").addEventListener("click", () => nav(!root.classList.contains("nav-open")));
$("main").addEventListener("click", e => { nav(false); const b = e.target.closest("[data-run]"); if (b) { const p = programs[b.dataset.run]; show({ key: b.dataset.run, ...p }, { run: !p.start, focus: true }); } });
$("nav").addEventListener("click", e => { if (e.target.closest("a")) nav(false); });
addEventListener("keydown", e => { if (e.key === "Escape" && root.classList.contains("nav-open")) { nav(false); $("menu").focus(); } });
const setDock = px => { const w = Math.max(360, Math.min(innerWidth * .62, px)); root.style.setProperty("--dock", w + "px"); store.set("dock", w); };
$("grip").addEventListener("pointerdown", e => { e.preventDefault(); $("grip").setPointerCapture(e.pointerId); const mv = m => setDock(innerWidth - m.clientX); $("grip").addEventListener("pointermove", mv); $("grip").addEventListener("pointerup", () => $("grip").removeEventListener("pointermove", mv), { once: true }); });
$("grip").addEventListener("keydown", e => { const d = { ArrowLeft: 32, ArrowRight: -32 }[e.key]; if (d) { e.preventDefault(); setDock($("dock").offsetWidth + d); } });
if (store.get("dock") && wide()) setDock(store.get("dock"));

// ---------- lessons
const CREDIT = `<p class="credit">This website was generated with <a href="https://claude.ai" target="_blank" rel="noopener">Claude</a></p>`;
const ABOUT = `<details class="about"><summary>How running works here, and where it differs from IntelliJ</summary>
<ul><li>Java 25 is compiled and run inside your browser. Nothing you write is sent anywhere, and your edits are kept in this browser only.</li>
<li>Threads take turns only when one sleeps, waits or ends. Programs whose result depends on timing look tidier here than on a real JDK.</li>
<li>JavaFX windows are drawn by a small copy of the library made for this course. It covers the lectures and the exercises, not all of JavaFX. FXML and CSS are covered in the same way.</li>
<li>A window program with a loop that never ends can stop the page. Reload it: your code is saved each time you type.</li>
<li>Some library classes are missing. Use IntelliJ and Gradle for labs and the project.</li></ul>
<p>Built with <a href="https://teavm.org" target="_blank" rel="noopener">TeaVM</a> and the compiler from <a href="https://openjdk.org" target="_blank" rel="noopener">OpenJDK</a>. See the <a href="licenses.txt" target="_blank">licences</a>.</p></details>`;
function drawNav() {
  $("nav").innerHTML = `<a class="lec" href="#home"${lec < 0 ? ' aria-current="page"' : ""}><span></span>Contents</a>` + index.map(l => `<a class="lec" href="#lec${l.n}"${l.n === lec ? ' aria-current="page"' : ""}><span>${l.n}</span>${esc(l.title)}</a>` + (l.n === lec ? `<div class="toc">${l.toc.map(t => `<a href="#${t.id}"${t.sec ? ' class="s"' : ""}>${esc(t.t)}</a>`).join("")}</div>` : "")).join("");
}
const isExercise = t => /^(Extra exercise|Exercise(?: \d+)?):/.test(t.t);
function home() {
  const links = ts => `<ul>${ts.map(t => `<li><a href="#${t.id}">${esc(t.t)}</a></li>`).join("")}</ul>`;
  const schedule = index[0].toc.find(t => /week by week/.test(t.t));
  return `<header class="lh" id="home"><h1>Programming Methodology</h1><p>2110215. Read each lecture here, press Run beside an example, then change the code and run it again.</p><p class="start"><a href="#lec0-setup">Set up your tools</a>${schedule ? ` <a href="#${schedule.id}">Weekly schedule and scores</a>` : ""}</p></header>
<ol class="contents">${index.map(l => `<li><span class="num" aria-hidden="true">${l.n}</span><div class="what"><h2><a href="#lec${l.n}"><span class="vh">Lecture ${l.n}: </span>${esc(l.title)}</a></h2><p>${esc(l.sub).replace(/\n/g, "<br>")}</p><p>${l.runs} programs to run</p></div><div><h3>Topics</h3>${links(l.toc.filter(t => t.sec && !isExercise(t)))}</div><div><h3>Exercises</h3>${links(l.toc.filter(isExercise))}</div></li>`).join("")}</ol>${ABOUT}${CREDIT}`;
}
let seen;
async function route(first) {
  const h = location.hash.slice(1), m = h.match(/^lec([0-6])(?:-\w+)?$/), n = m ? +m[1] : -1;
  root.classList.toggle("home", n < 0);
  if (n < 0) {
    // The code panel is hidden on the contents page, so nothing may keep running in it.
    if (!$("stop").disabled) { halt(); $("state").textContent = "Stopped."; }
    root.classList.remove("dock-open"); document.body.style.overflow = "";
    lec = -1; seen?.disconnect(); $("main").innerHTML = home(); drawNav();
    if (!first || h) scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  if (n !== lec) {
    let d = lessons[n];
    try { d ||= lessons[n] = await (async () => { const r = await fetch(`data/lec${n}.json${V}`); if (!r.ok) throw Error(r.status); return r.json(); })(); }
    catch { $("main").innerHTML = `<p class="wait">This lecture could not be loaded. <a href="#lec${n}" onclick="location.reload()">Try again</a></p>`; return; }
    lec = n; Object.assign(programs, d.programs);
    $("main").innerHTML = `<header class="lh" id="lec${n}"><h1>Lecture ${n}: ${esc(d.title)}</h1><p>${esc(d.sub).replace(/\n/g, "<br>")}</p></header>${d.html}<nav class="next" aria-label="Other lectures"><a href="#home">Contents</a>${n > 0 ? `<a href="#lec${n - 1}">Lecture ${n - 1}: ${esc(index[n - 1].title)}</a>` : ""}${n < 6 ? `<a href="#lec${n + 1}">Lecture ${n + 1}: ${esc(index[n + 1].title)}</a>` : ""}</nav>${ABOUT}${CREDIT}`;
    drawNav();
    seen?.disconnect(); seen = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { $("nav").querySelector(".on")?.classList.remove("on"); const a = $("nav").querySelector(`[href="#${e.target.id}"]`); if (a) { a.classList.add("on"); if (wide()) { const t = a.offsetTop, N = $("nav"); if (t < N.scrollTop + 60 || t > N.scrollTop + N.clientHeight - 60) N.scrollTop = t - N.clientHeight / 2; } } } }, { rootMargin: "-64px 0px -75% 0px" });
    for (const s of $("main").querySelectorAll(".sl,.sec")) seen.observe(s);
    if (cur) $("main").querySelector(`[data-run="${cur.key}"]`)?.classList.add("on");
    if (!cur || (cur.slide && !cur.slide.startsWith(`lec${n}-`) && !worker && !windows)) { const k = Object.keys(d.programs)[0]; show({ key: k, ...d.programs[k] }); }
  }
  const el = h && $(h); if (el && /-/.test(h)) el.scrollIntoView({ behavior: "instant" }); else if (!first || h) scrollTo({ top: 0, behavior: "instant" });
}
addEventListener("hashchange", () => route());
index = await (await fetch("data/index.json" + V)).json();
await route(true);
