// The page side of the small JavaFX library: draws windows with HTML, sends user events to Java.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const RENAME = { "text-fill": "color", "background-radius": "border-radius", "alignment": "align-content", "border-insets": "", "effect": "", "cursor": "cursor", "spacing": "gap", "hgap": "column-gap", "vgap": "row-gap", "fill": "fill", "stroke": "stroke", "pref-width": "width", "pref-height": "height" };
  const css = text => String(text || "").replace(/\/\*[\s\S]*?\*\//g, "").split(";").map(d => {
    const i = d.indexOf(":");
    if (i < 0) return "";
    const key = d.slice(0, i).trim().toLowerCase().replace(/^-fx-/, ""), val = d.slice(i + 1).trim();
    const name = key in RENAME ? RENAME[key] : key;
    if (!name || !val) return "";
    const px = /^(padding|border-width|border-radius|gap|column-gap|row-gap|width|height|font-size|min-|max-|insets)/.test(name) ? val.replace(/(^|\s)(\d+(?:\.\d+)?)(?=\s|$)/g, "$1$2px") : val;
    return name + ":" + px + (name === "background-color" ? ";background-image:none" : name === "border-color" ? ";border-style:solid" : "");
  }).filter(Boolean).join(";");
  const TYPES = { Label: ".fx-label", Button: ".fx-button", TextField: ".fx-text", CheckBox: ".fx-check" };
  const sheetRules = text => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) =>
    sel.split(",").map(s => ".fx-content " + s.trim().replace(/#([\w-]+)/g, '[data-id="$1"]').replace(/\.([\w-]+)/g, (x, c) => c === "root" ? ".fx-scene" : `:is(.u-${c},.fx-${c})`).replace(/^[A-Z]\w*/, t => TYPES[t] || t)).join(",") + "{" + css(body).replace(/;|$/g, m => " !important" + m) + "}");

  let host, resources = {}, wins = [], busyAt = 0, timer;
  const KEYS = { ArrowLeft: "LEFT", ArrowRight: "RIGHT", ArrowUp: "UP", ArrowDown: "DOWN", Enter: "ENTER", Escape: "ESCAPE", Backspace: "BACK_SPACE", Tab: "TAB", Shift: "SHIFT", Control: "CONTROL", Alt: "ALT", Meta: "COMMAND", Delete: "DELETE", Insert: "INSERT", Home: "HOME", End: "END", PageUp: "PAGE_UP", PageDown: "PAGE_DOWN", " ": "SPACE", CapsLock: "CAPS" };
  const CODES = { Comma: "COMMA", Period: "PERIOD", Minus: "MINUS", Slash: "SLASH", Semicolon: "SEMICOLON", Equal: "EQUALS" };
  const keyName = e => KEYS[e.key] || CODES[e.code] || (/^Key[A-Z]$/.test(e.code) ? e.code[3] : /^(Digit|Numpad)\d$/.test(e.code) ? "DIGIT" + e.code.slice(-1) : /^F\d+$/.test(e.key) ? e.key : /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : /^\d$/.test(e.key) ? "DIGIT" + e.key : "UNDEFINED");
  const mods = e => (e.shiftKey ? 16 : 0) | (e.ctrlKey ? 32 : 0) | (e.altKey ? 64 : 0) | (e.metaKey ? 128 : 0);
  const nodeId = t => { const n = t.closest && t.closest("[data-fx]"); return n ? +n.dataset.fx : 0; };

  const F = globalThis.courseFx = {
    start(el, res) { F.stop(); host = el; resources = res || {}; },
    stop() { for (const w of wins) w.el.remove(); wins = []; clearTimeout(timer); busyAt = 0; if (host) host.dispatchEvent(new CustomEvent("fxwindows", { detail: 0 })); },
    get windows() { return wins.length; },
    create(tag, cls, id) {
      const svg = tag === "svg" || tag.startsWith("svg:"), e = svg ? document.createElementNS(SVG, tag.replace("svg:", "")) : document.createElement(tag);
      if (cls) e.setAttribute("class", cls);
      if (id) e.dataset.fx = id;
      if (tag === "button") e.type = "button";
      if (tag === "input" || tag === "textarea") { e.spellcheck = false; e.autocomplete = "off"; }
      if (tag === "svg") e.setAttribute("overflow", "visible");
      if (tag === "canvas") e.getContext("2d");
      return e;
    },
    inline(e, s) { for (const k of (e.dataset.fxs || "").split(" ")) if (k) e.style.removeProperty(k); const d = css(s); const keys = []; for (const p of d.split(";")) { const i = p.indexOf(":"); if (i > 0) { e.style.setProperty(p.slice(0, i), p.slice(i + 1)); keys.push(p.slice(0, i)); } } e.dataset.fxs = keys.join(" "); },
    rect(e, what) { const c = e.closest(".fx-content"); if (!c) return 0; const a = e.getBoundingClientRect(), b = c.getBoundingClientRect(); return what === 0 ? a.left - b.left : what === 1 ? a.top - b.top : what === 2 ? a.width : a.height; },
    open(title, w, h, call) {
      const el = document.createElement("section");
      el.className = "fx-window"; el.setAttribute("aria-label", "Program window");
      const bar = document.createElement("div"), name = document.createElement("span"), x = document.createElement("button"), box = document.createElement("div");
      bar.className = "fx-title"; name.textContent = title || " "; x.type = "button"; x.className = "fx-close"; x.setAttribute("aria-label", "Close window"); x.textContent = "✕";
      box.className = "fx-content"; box.tabIndex = 0; bar.append(name, x); el.append(bar, box); host.append(el);
      const win = { el, name, box, call, sheets: [] };
      wins.push(win);
      x.addEventListener("click", () => call("close", 0, 0, 0, "", 0));
      const at = e => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const mouse = (kind, e, clicks) => { const [px, py] = at(e), b = kind === "move" ? (e.buttons & 1 ? 1 : e.buttons & 2 ? 3 : 0) : [1, 2, 3][e.button] || 0; call(kind, nodeId(e.target), px, py, "", b | mods(e) | clicks << 8); };
      let moveWait = false;
      box.addEventListener("pointerdown", e => { if (!e.target.closest("input,textarea,select,button")) box.focus({ preventScroll: true }); mouse("down", e, 1); });
      box.addEventListener("pointerup", e => mouse("up", e, 1));
      box.addEventListener("pointermove", e => { if (moveWait) return; moveWait = true; requestAnimationFrame(() => { moveWait = false; }); mouse("move", e, 0); });
      box.addEventListener("click", e => {
        if (!(e.detail === 0 && e.target.closest("button"))) mouse("click", e, e.detail || 1);
        const tab = e.target.closest("[data-tab]"), b = e.target.closest("button.fx-button");
        if (tab) call("tab", nodeId(tab), 0, 0, tab.dataset.tab, 0);
        else if (b) call("action", nodeId(b), 0, 0, "", 0);
      });
      box.addEventListener("contextmenu", e => { e.preventDefault(); mouse("click", e, 1); });
      box.addEventListener("input", e => { const t = e.target; if (t.type !== "checkbox" && t.type !== "radio") call("text", nodeId(t), 0, 0, t.value, 0); });
      box.addEventListener("change", e => { const t = e.target; if (t.type === "checkbox" || t.type === "radio") call("check", nodeId(t), 0, 0, String(t.checked), 0); });
      const typing = t => t.matches("input:not([type=checkbox]):not([type=radio]),textarea,select");
      box.addEventListener("keydown", e => {
        const code = keyName(e), text = e.key.length === 1 ? e.key : "";
        call("keydown", nodeId(e.target), 0, 0, code + " " + text, mods(e));
        if (text) call("keytyped", nodeId(e.target), 0, 0, code + " " + text, mods(e));
        if (e.key === "Enter" && e.target.matches("input.fx-text")) call("enter", nodeId(e.target), 0, 0, "", 0);
        if (!typing(e.target) && (/^Arrow|^Page|^Home$|^End$/.test(e.key) || (e.key === " " && !e.target.closest("button")))) e.preventDefault();
      });
      box.addEventListener("keyup", e => call("keyup", nodeId(e.target), 0, 0, keyName(e) + " ", mods(e)));
      host.dispatchEvent(new CustomEvent("fxwindows", { detail: wins.length }));
      return win;
    },
    title(win, t) { win.name.textContent = t || " "; },
    content(win, el, w, h) {
      win.box.textContent = ""; for (const s of win.sheets) win.box.append(s);
      for (const o of document.querySelectorAll(".fx-scene")) o.classList.remove("fx-scene");
      el.classList.add("fx-scene"); win.box.append(el);
      win.box.style.width = w > 0 ? w + "px" : ""; win.box.style.height = h > 0 ? h + "px" : ""; win.el.classList.toggle("fx-fit", !(w > 0));
      const first = el.querySelector("input:not(:disabled),button:not(:disabled),textarea,select");
      (first || win.box).focus({ preventScroll: true });
    },
    sheet(win, path) { const s = document.createElement("style"); s.textContent = sheetRules(resources[path] || ""); win.sheets.push(s); win.box.prepend(s); },
    has(path) { return path in resources; },
    close(win) { win.el.remove(); wins = wins.filter(w => w !== win); host.dispatchEvent(new CustomEvent("fxwindows", { detail: wins.length })); },
    // While a handler runs for a long time, a real window stops drawing. Show that here too.
    busy(on) { clearTimeout(timer); if (on) timer = setTimeout(() => wins.forEach(w => { w.el.classList.add("fx-frozen"); w.box.inert = true; }), 350); else wins.forEach(w => { if (w.box.inert) { w.box.inert = false; w.el.classList.remove("fx-frozen"); } }); },
    draw(c, op, a, b, w, h, s) { const g = c.getContext("2d"); switch (op) {
      case "fill": g.fillStyle = s; break; case "stroke": g.strokeStyle = s; break; case "width": g.lineWidth = a; break; case "text": g.font = "13px system-ui"; g.fillText(s, a, b); break;
      case "line": g.beginPath(); g.moveTo(a, b); g.lineTo(w, h); g.stroke(); break;
      case "fillOval": case "strokeOval": g.beginPath(); g.ellipse(a + w / 2, b + h / 2, w / 2, h / 2, 0, 0, 7); op === "fillOval" ? g.fill() : g.stroke(); break; default: g[op](a, b, w, h); } }
  };
})();
