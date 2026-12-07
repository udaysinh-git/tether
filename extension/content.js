// Injected only into tabs the user has shared. Builds the page outline the
// agent reads, performs DOM actions, and shows the small "shared" pill.
(() => {
  "use strict";
  if (window.__tetherContent) return;
  // Non-enumerable and only in the isolated world, so pages can't see it.
  Object.defineProperty(window, "__tetherContent", { value: true });

  const api = globalThis.browser ?? globalThis.chrome;
  // Content runs in every frame of a shared tab; only the top frame shows UI.
  const IS_TOP = window === window.top;

  // Cross-origin child frames introduce themselves to this frame, so the
  // outline can say where each one sits and clicks can be offset correctly.
  const frameIds = new WeakMap(); // iframe element -> browser frameId
  window.addEventListener("message", (e) => {
    const id = e.data?.__tetherFrameHello;
    if (id == null) return;
    for (const f of document.querySelectorAll("iframe, frame")) {
      if (f.contentWindow === e.source) { frameIds.set(f, id); break; }
    }
  });

  // ------------------------------------------------------------ refs

  const refs = new Map(); // "e12" -> WeakRef(element)
  const elRef = new WeakMap();
  let nextRef = 1;

  function refFor(el) {
    let r = elRef.get(el);
    if (!r) {
      r = "e" + nextRef++;
      elRef.set(el, r);
    }
    refs.set(r, new WeakRef(el));
    return r;
  }

  function byRef(ref) {
    const el = refs.get(String(ref).replace(/^\[|\]$/g, ""))?.deref();
    if (!el || !el.isConnected) throw new Error(`Element ${ref} is gone. Take a new snapshot.`);
    return el;
  }

  // ------------------------------------------------------------ outline

  const INTERACTIVE_ROLES = new Set(["button", "link", "checkbox", "radio", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "switch", "combobox", "textbox", "searchbox", "slider", "spinbutton", "treeitem", "listbox"]);
  const LANDMARKS = { NAV: "nav", MAIN: "main", HEADER: "header", FOOTER: "footer", ASIDE: "aside", FORM: "form", DIALOG: "dialog", TABLE: "table" };
  // HTML elements whose content is never page text. An inline <svg> has a
  // lower-case tagName, so it never matched an "SVG" here: the outline
  // handles it on its own (svgOutline), and the table code reads it as an icon.
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK"]);
  const SVG_NS = "http://www.w3.org/2000/svg";
  const isSvg = (el) => el.namespaceURI === SVG_NS;
  // The name an svg (or a shape in one) gives itself: aria-label,
  // aria-labelledby, or its own <title>.
  const svgName = (el) => {
    const by = el.getAttribute("aria-labelledby");
    const t = (by && by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent || "").join(" ")) || el.getAttribute("aria-label") || [...el.children].find((k) => k.tagName.toLowerCase() === "title")?.textContent;
    return clip(t || "");
  };

  const clip = (s, n = 120) => {
    s = String(s ?? "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  };
  const q = (s) => JSON.stringify(s);

  function role(el) {
    const r = el.getAttribute("role");
    if (r) return r.split(" ")[0];
    const t = el.tagName;
    if (t === "A") return el.hasAttribute("href") ? "link" : null;
    if (isSvg(el)) return t === "a" && (el.hasAttribute("href") || el.hasAttribute("xlink:href")) ? "link" : null;
    if (t === "BUTTON" || t === "SUMMARY") return "button";
    if (t === "SELECT") return el.multiple ? "listbox" : "combobox";
    if (t === "TEXTAREA") return "textbox";
    if (t === "INPUT") {
      const ty = (el.type || "text").toLowerCase();
      if (ty === "hidden") return null;
      if (["button", "submit", "reset", "image"].includes(ty)) return "button";
      if (ty === "checkbox") return "checkbox";
      if (ty === "radio") return "radio";
      if (ty === "range") return "slider";
      if (ty === "number") return "spinbutton";
      if (ty === "search") return "searchbox";
      if (ty === "file") return "file";
      return "textbox";
    }
    if (el.isContentEditable && (el.getAttribute("contenteditable") ?? "") !== "false" && !el.parentElement?.isContentEditable) return "textbox";
    if (/^H[1-6]$/.test(t)) return "heading";
    return null;
  }

  function nameOf(el) {
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.innerText || "").join(" ");
      if (t.trim()) return clip(t);
    }
    const aria = el.getAttribute("aria-label");
    if (aria) return clip(aria);
    if (el.labels?.length) {
      const t = [...el.labels].map((l) => l.innerText).join(" ");
      if (t.trim()) return clip(t);
    }
    if (el.tagName === "INPUT" && ["button", "submit", "reset"].includes(el.type)) return clip(el.value);
    const ph = el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("alt");
    if (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return clip(ph || el.name || el.id || "");
    // A shape or link inside an svg has no innerText.
    if (isSvg(el)) return svgName(el) || clip(el.textContent) || clip(ph || "");
    const txt = el.innerText;
    if (txt && txt.trim()) return clip(txt);
    const img = el.querySelector?.("img[alt], svg[aria-label], [title]");
    // An icon button: the svg's own <title> or aria-labelledby.
    const svg = !img && el.querySelector?.("svg");
    return clip(ph || img?.getAttribute("alt") || img?.getAttribute("aria-label") || img?.getAttribute("title") || (svg && svgName(svg)) || "");
  }

  function visible(el, style) {
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function describe(el, r) {
    const ref = refFor(el);
    let line = `${r === "file" ? "file input" : r} ${q(nameOf(el))} [${ref}]`;
    const t = el.tagName;
    if (r === "link") {
      const href = el.getAttribute("href") || el.getAttribute("xlink:href") || "";
      if (href && !href.startsWith("javascript:")) line += ` -> ${clip(href, 100)}`;
    }
    if (t === "INPUT" || t === "TEXTAREA") {
      const ty = (el.type || "").toLowerCase();
      if (ty === "checkbox" || ty === "radio") line += el.checked ? " checked" : "";
      else if (ty === "password") line += el.value ? " value=(hidden, filled)" : " value=(empty)";
      else if (ty !== "file" && !["button", "submit", "reset"].includes(ty)) line += ` value=${q(clip(el.value, 200))}`;
      if (ty && !["text", "textarea", "checkbox", "radio", "password", "button", "submit"].includes(ty)) line += ` type=${ty}`;
    } else if (t === "SELECT") {
      const sel = [...el.selectedOptions].map((o) => clip(o.text, 60));
      const opts = [...el.options].slice(0, 12).map((o) => clip(o.text, 40));
      line += ` selected=${q(sel.join(", "))} options: ${opts.join(" | ")}${el.options.length > 12 ? ` (+${el.options.length - 12} more)` : ""}`;
    } else if (r === "textbox") {
      line += ` value=${q(clip(el.innerText, 200))}`;
    }
    const aria = (a) => el.getAttribute(a);
    if (aria("aria-checked") === "true" && !/checked/.test(line)) line += " checked";
    if (aria("aria-selected") === "true") line += " selected";
    if (aria("aria-expanded") === "true") line += " expanded";
    if (aria("aria-expanded") === "false") line += " collapsed";
    if (el.disabled || aria("aria-disabled") === "true") line += " disabled";
    if (el.required || aria("aria-required") === "true") line += " required";
    if (el.getAttribute("aria-invalid") === "true") line += " invalid";
    return line;
  }

  // "Drag files here", "Drop your images", "drag and drop to upload".
  const DROP_WORDS = /\b(drag|drop)\b/i;
  const DROP_WHAT = /\b(files?|here|images?|photos?|pictures?|uploads?|documents?|videos?|attachments?|pdfs?|csvs?)\b/i;
  function looksLikeDrop(el) {
    const t = el.innerText || "";
    if (!t || t.length > 200 || !DROP_WORDS.test(t) || !DROP_WHAT.test(t)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 24;
  }

  function snapshot({ maxLines = 400, root } = {}) {
    const lines = [];
    let truncated = false;
    let buf = "";
    let depth = 0;
    let inDrop = false;

    const emit = (s) => {
      if (lines.length >= maxLines) { truncated = true; return; }
      lines.push("  ".repeat(depth) + s);
    };
    const flush = () => {
      const t = clip(buf, 300);
      buf = "";
      if (t && t.length > 1) emit(`text: ${t}`);
    };

    function kids(node) {
      if (node.shadowRoot) return node.shadowRoot.childNodes;
      if (node.tagName === "SLOT") {
        const a = node.assignedNodes({ flatten: true });
        return a.length ? a : node.childNodes;
      }
      return node.childNodes;
    }

    function walk(node) {
      if (truncated) return;
      if (node.nodeType === 3) {
        buf += node.nodeValue;
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;
      if (node.nodeType === 11) { for (const c of node.childNodes) walk(c); return; }
      const el = node;
      if (SKIP.has(el.tagName) || el === pillHost) return;
      if (el.getAttribute("aria-hidden") === "true") return;
      if (isSvg(el)) { svgOutline(el, true); buf += " "; return; }

      const style = getComputedStyle(el);
      const r = role(el);

      // Hidden file inputs still matter: sites hide them behind a styled button.
      if (r === "file") { flush(); emit(describe(el, r) + (visible(el, style) ? "" : " (hidden; use upload_file)")); return; }
      if (!visible(el, style) && style.display !== "contents") {
        if (style.display === "none" || el.tagName === "DETAILS") return;
      }

      const inline = style.display.startsWith("inline") || style.display === "contents";

      if (el.tagName === "IFRAME" || el.tagName === "FRAME") {
        flush();
        let doc = null;
        try { doc = el.contentDocument; } catch {}
        if (doc?.body) {
          emit(`frame ${q(clip(el.title || el.name || new URL(el.src || "about:blank", location.href).host))}:`);
          depth++; walk(doc.body); flush(); depth--;
        } else if (frameIds.has(el)) {
          // The background splices that frame's own outline in here.
          let host = "";
          try { host = new URL(el.src, location.href).host; } catch {}
          emit(`frame ${q(clip(el.title || el.name || host, 80))}:`);
          emit(`  @@frame:${frameIds.get(el)}@@`);
        } else {
          emit(`frame ${q(clip(el.src, 80))} (cross-origin, not loaded yet)`);
        }
        return;
      }

      if (r === "heading") {
        flush();
        const level = Number(el.getAttribute("aria-level")) || Number(el.tagName[1]) || 2;
        const t = clip(el.innerText, 160);
        if (t) emit(`${"#".repeat(level)} ${t}`);
        // headings can contain links
        if (!el.querySelector("a[href],button,input")) return;
      }

      const interactive =
        (r && INTERACTIVE_ROLES.has(r)) ||
        (r !== "heading" && el.hasAttribute("onclick")) ||
        (!r && style.cursor === "pointer" && el.parentElement && getComputedStyle(el.parentElement).cursor !== "pointer" && el.tabIndex >= 0);
      // Items that can be dragged (HTML5 drag and drop), so drag has a ref for them.
      const draggable = !interactive && el.getAttribute("draggable") === "true";

      if ((interactive || draggable) && r !== "heading") {
        if (!visible(el, style)) return;
        if (!inline) flush();
        else if (buf.trim()) flush();
        emit(describe(el, draggable ? "draggable" : r || "clickable"));
        // Selects, inputs and plain buttons have nothing else worth reading inside.
        if (["SELECT", "INPUT", "TEXTAREA"].includes(el.tagName) || r === "textbox" || !el.querySelector("a[href],button,input,select,textarea,[role=button],[role=link]")) return;
      } else if (el.tagName === "IMG") {
        const alt = el.getAttribute("alt");
        if (alt && alt.trim() && visible(el, style)) { flush(); emit(`img ${q(clip(alt))}`); }
        return;
      }

      const lm = LANDMARKS[el.tagName] || (["navigation", "main", "dialog", "alertdialog", "form", "search", "banner", "contentinfo", "complementary"].includes(el.getAttribute("role")) ? el.getAttribute("role") : null);
      if (lm && r !== "heading") {
        flush();
        const label = el.getAttribute("aria-label") || el.getAttribute("name") || "";
        emit(`${lm}${label ? " " + q(clip(label)) : ""}:`);
        depth++;
        for (const c of kids(el)) walk(c);
        flush();
        depth--;
        return;
      }

      if (r === "heading") return;
      // Drop areas are often plain boxes with no role. Give the outermost one
      // a ref so upload_file can be pointed at it.
      if (!inline && !inDrop && el !== document.body && looksLikeDrop(el)) {
        flush();
        emit(describe(el, "drop area"));
        if (!el.querySelector("a[href],button,input,select,textarea,[role=button],[role=link]")) return;
        inDrop = true;
        depth++;
        for (const c of kids(el)) walk(c);
        flush();
        depth--;
        inDrop = false;
        return;
      }
      if (!inline) flush();
      for (const c of kids(el)) walk(c);
      if (!inline) flush();
      else buf += " ";
    }

    // An inline svg: its shapes and the text of a chart are not page text.
    // It shows as an img line when it names itself (aria-label, a <title>),
    // and anything in it that can be clicked (a link, a shape with a click
    // handler or a button role) gets its own line and ref.
    function svgOutline(el, top) {
      if (el.getAttribute("aria-hidden") === "true") return;
      const tag = el.tagName.toLowerCase();
      if (["title", "desc", "style", "script", "defs", "symbol", "clippath", "mask", "lineargradient", "radialgradient", "pattern", "filter", "marker", "metadata"].includes(tag)) return;
      // HTML drawn inside the svg is read as HTML.
      if (tag === "foreignobject") { for (const c of el.childNodes) walk(c); return; }
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return;
      const r = role(el);
      const interactive = (r && INTERACTIVE_ROLES.has(r)) || el.hasAttribute("onclick") || (!r && style.cursor === "pointer" && el.parentElement && getComputedStyle(el.parentElement).cursor !== "pointer" && el.tabIndex >= 0);
      if (interactive) {
        if (!visible(el, style)) return;
        flush();
        emit(describe(el, r || "clickable"));
        if (!el.querySelector("a, [onclick], [role], [tabindex], foreignObject")) return;
      } else if (top && !/^(presentation|none)$/.test(el.getAttribute("role") || "")) {
        const n = svgName(el);
        if (n && visible(el, style)) { flush(); emit(`img ${q(n)}`); }
      }
      for (const c of el.children) svgOutline(c, false);
    }

    walk(root || document.body || document.documentElement);
    flush();
    if (root) return { text: lines.join("\n") };

    const head = [`Page: ${document.title}`, `URL: ${location.href}`];
    const sel = window.getSelection()?.toString();
    if (sel) head.push(`Selected text: ${q(clip(sel, 200))}`);
    const sx = Math.round(scrollY), max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    head.push(`Scroll: ${max ? Math.round((sx / max) * 100) + "% down" : "page fits the window"}`);
    if (truncated) lines.push(`… cut at ${maxLines} lines. Use snapshot with a higher maxLines, read_text, or scroll.`);
    return { text: head.join("\n") + "\n\n" + lines.join("\n") };
  }

  // ------------------------------------------------------------ actions

  async function reveal(el) {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await moveCursor(el);
    flash(el);
  }

  // ------------------------------------------------------------ risky actions
  // Before a click (or Enter in a form) the background asks whether it looks
  // like something that can't be taken back: buying, paying, sending, posting,
  // deleting. If so, the user is asked first. Words only, so it's predictable;
  // cookie banners ("Accept") and plain "Cancel" don't count.
  const RISKY = /\b(buy|pay|payment|purchase|checkout|check out|place (an |my |your )?order|order now|confirm|send|post|publish|tweet|retweet|repost|reply|comment|submit|delete|remove|erase|destroy|discard|trash|transfer|withdraw|donate|tip|subscribe|unsubscribe|book|reserve|approve|deactivate|close (my |your )?account|cancel (my |your |the )?(subscription|order|booking|plan|account|membership)|merge|deploy|sign out|log ?out|archive|block|unfollow|leave|share|invite|upgrade|downgrade|renew)\b/i;
  const CLICKABLE = 'button, a[href], [role="button"], [role="link"], [role="menuitem"], input[type="submit"], input[type="button"], input[type="image"], summary';

  function riskText(el) {
    return [nameOf(el), el.value && el.tagName === "INPUT" ? el.value : "", el.getAttribute("title") || "", el.getAttribute("aria-label") || ""].join(" ");
  }

  async function risk({ ref, kind, x, y }) {
    let el;
    if (ref) el = isRef(ref) ? byRef(ref) : byText(ref);
    else {
      // click_at: judge whatever is under the point.
      const hit = elementAt(x, y);
      el = hit.el;
      if (!el) return { risky: false, what: "a point on the page" };
      if (hit.foreign) {
        // Another site's frame: its own copy of this script has to look.
        const id = frameIds.get(el);
        if (id != null) return { frame: id, x: hit.x, y: hit.y };
        return { risky: true, what: "something inside an embedded frame", reason: "Tether can't see what is there" };
      }
    }
    let target = el.closest?.(CLICKABLE) || el;
    if (kind === "submit") {
      const form = el.form || el.closest("form");
      const sub = form?.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
      if (!form) return { risky: false, what: label(el) };
      target = sub || form;
      const hay = sub ? riskText(sub) : `${form.getAttribute("aria-label") || ""} ${form.getAttribute("name") || ""}`;
      const m = RISKY.exec(hay);
      if (m) await hold(target);
      return { risky: !!m, what: sub ? label(sub) : "the form", reason: m ? m[0].toLowerCase() : "" };
    }
    const m = RISKY.exec(riskText(target));
    if (m) await hold(target);
    return { risky: !!m, what: label(target), reason: m ? m[0].toLowerCase() : "" };
  }

  // Keep the element outlined and the cursor on it while the user decides.
  let held = null;
  async function hold(el) {
    if (!IS_TOP) return;
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await moveCursor(el);
    held = el; // outlined once the question itself arrives (placeHeld)
  }
  function placeHeld() {
    if (!hl) return;
    if (!held?.isConnected || !confirm) { hl.classList.remove("hold"); held = null; return; }
    const r = held.getBoundingClientRect();
    Object.assign(hl.style, { left: r.left - 4 + "px", top: r.top - 4 + "px", width: r.width + 8 + "px", height: r.height + 8 + "px" });
    hl.classList.add("hold");
  }
  addEventListener("scroll", () => held && placeHeld(), { passive: true, capture: true });
  addEventListener("resize", () => held && placeHeld());

  // ------------------------------------------------------------ agent cursor
  // A visible pointer with the agent's name glides to each element before the
  // agent acts on it, so the user can follow along. Off in settings, and it
  // jumps instead of gliding when the user prefers reduced motion.

  let showPill = true;
  let pillPos = null; // { x, y } top-left, when the user has dragged it
  api.storage.local.get(["showPill", "pillPos"]).then((v) => {
    showPill = v.showPill !== false;
    pillPos = v.pillPos || null;
    placePill();
    renderPill();
  }, () => {});
  api.storage.onChanged.addListener((c) => {
    if (c.showPill) { showPill = c.showPill.newValue !== false; renderPill(); }
    if (c.pillPos) { pillPos = c.pillPos.newValue || null; placePill(); }
  });

  function placePill() {
    if (!pillHost) return;
    if (!pillPos) { pillHost.style.inset = "auto 16px 16px auto"; return; }
    const x = Math.max(4, Math.min(innerWidth - 120, pillPos.x));
    const y = Math.max(4, Math.min(innerHeight - 48, pillPos.y));
    pillHost.style.inset = `${y}px auto auto ${x}px`;
  }

  // Drag the pill anywhere; double-click puts it back in the corner.
  function makeDraggable(pill) {
    let start = null;
    pill.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      const r = pillHost.getBoundingClientRect();
      start = { dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
      pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener("pointermove", (e) => {
      if (!start) return;
      start.moved = true;
      pillPos = { x: Math.round(e.clientX - start.dx), y: Math.round(e.clientY - start.dy) };
      placePill();
    });
    const end = () => {
      if (start?.moved && pillPos) api.storage.local.set({ pillPos });
      start = null;
    };
    pill.addEventListener("pointerup", end);
    pill.addEventListener("pointercancel", end);
    pill.addEventListener("dblclick", (e) => {
      if (e.target.closest("button")) return;
      pillPos = null;
      placePill();
      api.storage.local.remove("pillPos");
    });
  }

  let showCursor = true;
  api.storage.local.get("showCursor").then((v) => { showCursor = v.showCursor !== false; }, () => {});
  api.storage.onChanged.addListener((c) => {
    if (c.showCursor) {
      showCursor = c.showCursor.newValue !== false;
      if (!showCursor) pillRoot?.querySelector(".cur")?.classList.remove("on");
    }
  });
  let cur = { x: null, y: null, hideTimer: null };
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  async function moveCursor(el) {
    const r = el.getBoundingClientRect();
    // Aim a little left of centre on wide fields, where people actually click.
    return moveCursorTo(Math.round(r.left + Math.min(r.width / 2, r.width > 240 ? 60 : r.width / 2)), Math.round(r.top + r.height / 2));
  }

  async function moveCursorTo(x, y) {
    if (!IS_TOP || !showCursor || !shared) return;
    ensurePill();
    const c = pillRoot?.querySelector(".cur");
    if (!c) return;
    c.querySelector(".name").textContent = agents[0] || "Agent";
    const from = cur.x == null ? { x: Math.min(innerWidth - 40, x + 160), y: Math.min(innerHeight - 40, y + 120) } : cur;
    const dist = Math.hypot(x - from.x, y - from.y);
    const ms = reduceMotion() ? 0 : Math.round(Math.min(650, Math.max(220, dist * 0.55)));
    c.style.transition = "none";
    c.style.transform = `translate(${from.x}px, ${from.y}px)`;
    c.classList.add("on");
    c.getBoundingClientRect();
    c.style.transition = ms ? `transform ${ms}ms cubic-bezier(.22, 1, .36, 1), opacity .2s ease-out` : "opacity .2s ease-out";
    c.style.transform = `translate(${x}px, ${y}px)`;
    cur.x = x;
    cur.y = y;
    clearTimeout(cur.hideTimer);
    cur.hideTimer = setTimeout(() => c.classList.remove("on"), 4000);
    if (ms) await new Promise((res) => setTimeout(res, ms + 40));
  }

  let lastTick = 0;
  function cursorClick() {
    if (!IS_TOP || !showCursor || !pillRoot || cur.x == null) return;
    // A soft tick per click, never more than a few a second.
    if (Date.now() - lastTick > 250) { lastTick = Date.now(); api.runtime.sendMessage({ type: "ring", name: "tick", opts: { volume: 0.55, pitch: 1.5 } }).catch(() => {}); }
    const ring = document.createElement("div");
    ring.className = "ripple";
    ring.style.left = cur.x + "px";
    ring.style.top = cur.y + "px";
    pillRoot.appendChild(ring);
    setTimeout(() => ring.remove(), 600);
    // The pointer recoils as it clicks.
    if (!reduceMotion()) pillRoot.querySelector(".cur .body")?.animate([{ scale: 1 }, { scale: 0.82, offset: 0.22 }, { scale: 1.1, offset: 0.55 }, { scale: 1 }], { duration: 380, easing: "ease-out" });
  }

  function label(el) {
    const r = role(el) || el.tagName.toLowerCase();
    const n = nameOf(el);
    return n ? `${r} “${clip(n, 60)}”` : r;
  }

  // Viewport point for the debugger to click, adjusted for same-origin frames.
  async function locate({ ref, verb }) {
    const el = byRef(ref);
    await reveal(el);
    const r = el.getBoundingClientRect();
    let x = r.left + r.width / 2;
    let y = r.top + r.height / 2;
    let win = el.ownerDocument.defaultView;
    while (win && win !== window && win.frameElement) {
      const fr = win.frameElement.getBoundingClientRect();
      x += fr.left;
      y += fr.top;
      win = win.parent;
    }
    const top = document.elementFromPoint(x, y);
    const covered = top && top !== el && !el.contains(top) && !top.contains(el);
    if (verb === "Clicked") cursorClick();
    const note = `${verb} ${label(el)}` + (covered ? ` (note: ${label(top)} was on top of it)` : "");
    setActivity(note);
    return { x, y, note };
  }

  async function focusFor({ ref, append }) {
    const el = byRef(ref);
    await reveal(el);
    cursorClick();
    el.focus();
    let clear = false;
    if ("value" in el && typeof el.select === "function" && el.tagName !== "SELECT") {
      if (append) { try { el.setSelectionRange(el.value.length, el.value.length); } catch {} }
      else if (el.value) { el.select(); clear = true; }
    } else if (el.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(el);
      if (append) range.collapse(false);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(range);
      clear = !append && !!el.innerText.trim();
    }
    const note = `Typed into ${label(el)}`;
    setActivity(note);
    return { clear, note };
  }

  function mouse(el, type, extra = {}) {
    const r = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, ...extra };
    const E = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    return el.dispatchEvent(new E(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, ...init }));
  }

  async function click({ ref, double }) {
    const el = byRef(ref);
    await reveal(el);
    cursorClick();
    mouse(el, "pointerover"); mouse(el, "mouseover");
    mouse(el, "pointerdown", { buttons: 1 }); mouse(el, "mousedown", { buttons: 1 });
    el.focus?.({ preventScroll: true });
    mouse(el, "pointerup"); mouse(el, "mouseup");
    // Elements inside an svg have no click().
    const press = () => (typeof el.click === "function" ? el.click() : mouse(el, "click", { detail: 1 }));
    press();
    if (double) { press(); mouse(el, "dblclick", { detail: 2 }); }
    const note = `Clicked ${label(el)}`;
    setActivity(note);
    return { note };
  }

  // ---- acting on a point (click_at), for what the outline can't name

  // The element under a viewport point, looking through open shadow roots and
  // same-origin frames. x and y come back relative to the element's document.
  function elementAt(x, y) {
    let doc = document, el = null, foreign = false;
    for (let depth = 0; depth < 8; depth++) {
      let hit = (doc.elementsFromPoint(x, y) || []).find((e) => e !== pillHost) || null;
      while (hit?.shadowRoot) {
        const inner = hit.shadowRoot.elementsFromPoint(x, y).find((e) => e !== hit && hit.shadowRoot.contains(e));
        if (!inner) break;
        hit = inner;
      }
      if (!hit) break;
      el = hit;
      if (hit.tagName !== "IFRAME" && hit.tagName !== "FRAME") break;
      const r = hit.getBoundingClientRect();
      x -= r.left + hit.clientLeft;
      y -= r.top + hit.clientTop;
      let inner = null;
      try { inner = hit.contentDocument; } catch {}
      if (!inner) { foreign = true; break; }
      doc = inner;
    }
    return { el, x, y, foreign };
  }

  // Tether's own panel (Pause, Stop, Allow, Deny, Done) is for the user. Real
  // input at a point would press those buttons like a person does, so a point
  // on the panel is refused.
  function notOurs(x, y) {
    if (pillHost && document.elementsFromPoint(x, y)[0] === pillHost) throw new Error("That point is on Tether's own panel, which only the user can press.");
  }

  function pointNote(el, x, y, toX, toY) {
    const what = el ? label(el.closest?.(CLICKABLE) || el) : "the page";
    const at = `(${Math.round(x)}, ${Math.round(y)})`;
    return toX != null ? `Dragged on ${what} from ${at} to (${Math.round(toX)}, ${Math.round(toY)})` : `Clicked ${what} at ${at}`;
  }

  // For real input: show the cursor going there and say what is under it.
  async function pointAt({ x, y, toX, toY }) {
    notOurs(x, y);
    if (toX != null) notOurs(toX, toY);
    const hit = elementAt(x, y);
    await moveCursorTo(Math.round(x), Math.round(y));
    cursorClick();
    const note = pointNote(hit.el, x, y, toX, toY);
    setActivity(note);
    return { note };
  }

  function mouseAt(el, type, x, y, extra = {}) {
    const init = { bubbles: true, cancelable: true, composed: true, view: el.ownerDocument.defaultView, clientX: x, clientY: y, screenX: x, screenY: y, button: 0, ...extra };
    const E = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    return el.dispatchEvent(new E(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, ...init }));
  }

  async function clickAt({ x, y, double, toX, toY }) {
    notOurs(x, y);
    if (toX != null) notOurs(toX, toY);
    const hit = elementAt(x, y);
    if (!hit.el) throw new Error("Nothing is at that point.");
    if (hit.foreign) throw new Error("That point is inside a frame from another site, which only real input can reach here. Use the frame's refs from the snapshot instead.");
    await moveCursorTo(Math.round(x), Math.round(y));
    cursorClick();
    const el = hit.el;
    const down = (n) => { mouseAt(el, "pointerdown", hit.x, hit.y, { buttons: 1, detail: n }); mouseAt(el, "mousedown", hit.x, hit.y, { buttons: 1, detail: n }); };
    for (const t of ["pointerover", "mouseover", "pointermove", "mousemove"]) mouseAt(el, t, hit.x, hit.y);
    down(1);
    el.focus?.({ preventScroll: true });
    if (toX != null) {
      // A drag: the page sees the pointer travel with the button held.
      let last = hit;
      for (let i = 1; i <= 10; i++) {
        const p = elementAt(x + ((toX - x) * i) / 10, y + ((toY - y) * i) / 10);
        if (!p.el || p.foreign) continue;
        last = p;
        mouseAt(p.el, "pointermove", p.x, p.y, { buttons: 1 });
        mouseAt(p.el, "mousemove", p.x, p.y, { buttons: 1 });
        await new Promise((r) => setTimeout(r, 12));
      }
      mouseAt(last.el, "pointerup", last.x, last.y);
      mouseAt(last.el, "mouseup", last.x, last.y);
      await moveCursorTo(Math.round(toX), Math.round(toY));
    } else {
      const up = (n) => { mouseAt(el, "pointerup", hit.x, hit.y, { detail: n }); mouseAt(el, "mouseup", hit.x, hit.y, { detail: n }); mouseAt(el, "click", hit.x, hit.y, { detail: n }); };
      up(1);
      if (double) { down(2); up(2); mouseAt(el, "dblclick", hit.x, hit.y, { detail: 2 }); }
    }
    const note = pointNote(el, x, y, toX, toY);
    setActivity(note);
    return { note };
  }

  const viewport = () => ({ w: innerWidth, h: innerHeight });

  // ---- finding an element again (flows)
  // A saved step names its element by CSS selector, role and visible name, as
  // the recorder wrote them down. The selector is tried first; when it now
  // points at something with a different name (a list reordered, a layout
  // changed), the role and name win. Like the outline, the search reaches
  // into open shadow roots and same-origin frames.
  const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

  // What is inside an element that has its own tree: a shadow root, or the
  // document of a frame this page may read.
  function innerRoot(el) {
    if (el.shadowRoot) return el.shadowRoot;
    if (el.tagName === "IFRAME" || el.tagName === "FRAME") { try { return el.contentDocument?.body ? el.contentDocument : null; } catch {} }
    return null;
  }

  function allRoots() {
    const out = [document];
    for (let i = 0; i < out.length && out.length < 300; i++) {
      for (const el of out[i].querySelectorAll("*")) { const r = innerRoot(el); if (r) out.push(r); }
    }
    return out;
  }

  function find({ selector, role: wantRole, name, scope }) {
    const usable = (el) => el.isConnected && (el.type === "file" || visible(el, getComputedStyle(el)));
    const within = (sel, roots) => roots.flatMap((r) => { try { return [...r.querySelectorAll(sel)]; } catch { return []; } }).filter(usable);
    const want = flat(name);
    // The recorder cuts long names short and marks the cut with an ellipsis.
    const named = (el) => { const n = flat(nameOf(el)); return want.endsWith("…") ? n.startsWith(want.slice(0, -1)) : n === want; };
    const pick = (list) => (want ? list.find(named) : list[0]) || null;
    const done = (el) => ({ ref: refFor(el), what: label(el) });

    // scope: the shadow hosts (or frames) the recorder found the element
    // inside, outermost first. The selector is only unique within that tree.
    let home = document;
    for (const hostSel of scope || []) {
      let host = null;
      try { host = home.querySelector(hostSel); } catch {}
      home = (host && innerRoot(host)) || null;
      if (!home) break;
    }
    let bySel = selector && home ? within(selector, [home]) : [];
    let hit = pick(bySel);
    if (hit) return done(hit);

    // Not where it was recorded: look through every tree on the page.
    const roots = allRoots();
    if (selector && roots.length > 1) {
      const wider = within(selector, roots);
      hit = pick(wider);
      if (hit) return done(hit);
      if (!bySel.length) bySel = wider;
    }
    if (want) {
      const sameRole = (el) => !wantRole || (role(el) || el.getAttribute("role") || el.tagName.toLowerCase()) === wantRole;
      hit = within(ACTIONABLE + ",[role]", roots).find((el) => sameRole(el) && named(el));
      if (hit) return done(hit);
    }
    // No name match anywhere: a selector that names the element (an id, a
    // test id, a field name) is still trusted; one that counts positions isn't.
    if (bySel[0] && !/:nth-/.test(selector)) return done(bySel[0]);
    throw new Error(`No element on this page matches ${[selector && `selector ${selector}`, name && `${wantRole || "element"} ${q(name)}`].filter(Boolean).join(" or ")}.`);
  }

  async function hover({ ref }) {
    const el = byRef(ref);
    await reveal(el);
    for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(el, t);
    const note = `Hovered ${label(el)}`;
    setActivity(note);
    return { note };
  }

  // Sets a value the way frameworks (React, Vue) notice it.
  function setValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    setter ? setter.call(el, value) : (el.value = value);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function type({ ref, text, append, submit }) {
    const el = byRef(ref);
    await reveal(el);
    cursorClick();
    el.focus();
    if (el.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(el);
      if (append) range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.execCommand("insertText", false, text);
    } else if ("value" in el) {
      setValue(el, append ? el.value + text : text);
    } else throw new Error(`${label(el)} is not a text field.`);
    if (submit) pressKey(el, "Enter");
    const note = `Typed into ${label(el)}`;
    setActivity(note);
    return { note };
  }

  function pickOptions(el, values) {
    if (el.tagName !== "SELECT") throw new Error(`${label(el)} is not a native select. Click it to open it, then click the option.`);
    const want = values.map((v) => String(v).toLowerCase().trim());
    let hit = 0;
    for (const o of el.options) {
      const on = want.includes(o.value.toLowerCase()) || want.includes(o.text.toLowerCase().trim());
      if (on) hit++;
      if (el.multiple) o.selected = on;
      else if (on) { setValue(el, o.value); return 1; }
    }
    if (!hit) throw new Error(`No option matching ${values.join(", ")}. Options: ${[...el.options].map((o) => o.text.trim()).join(" | ")}`);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return hit;
  }

  async function select({ ref, values }) {
    const el = byRef(ref);
    await reveal(el);
    cursorClick();
    pickOptions(el, values);
    const note = `Picked ${values.join(", ")} in ${label(el)}`;
    setActivity(note);
    return { note };
  }

  async function fill({ fields }) {
    const done = [];
    for (const { ref, value } of fields) {
      const el = byRef(ref);
      await reveal(el);
      cursorClick();
      const ty = (el.type || "").toLowerCase();
      if (ty === "checkbox" || ty === "radio" || role(el) === "checkbox" || role(el) === "switch") {
        const want = value === true || value === "true" || value === "on" || value === 1;
        const cur = "checked" in el ? el.checked : el.getAttribute("aria-checked") === "true";
        if (cur !== want) el.click();
      } else if (el.tagName === "SELECT") {
        pickOptions(el, [String(value)]);
      } else if (el.isContentEditable) {
        el.focus();
        const range = document.createRange();
        range.selectNodeContents(el);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        document.execCommand("insertText", false, String(value));
      } else {
        el.focus();
        setValue(el, String(value));
        el.dispatchEvent(new Event("blur"));
      }
      done.push(label(el));
    }
    const note = `Filled ${done.join(", ")}`;
    setActivity(`Filled ${fields.length} field${fields.length === 1 ? "" : "s"}`);
    return { note };
  }

  function pressKey(target, combo) {
    const parts = combo.split("+");
    const key = parts.pop();
    const mods = { ctrlKey: parts.includes("Control") || parts.includes("Ctrl"), shiftKey: parts.includes("Shift"), altKey: parts.includes("Alt"), metaKey: parts.includes("Meta") || parts.includes("Cmd") };
    const k = key === "Space" ? " " : key;
    const init = { key: k, code: k.length === 1 ? (/\d/.test(k) ? "Digit" + k : "Key" + k.toUpperCase()) : k, bubbles: true, cancelable: true, composed: true, ...mods };
    const ok = target.dispatchEvent(new KeyboardEvent("keydown", init));
    if (k.length === 1) target.dispatchEvent(new KeyboardEvent("keypress", init));
    target.dispatchEvent(new KeyboardEvent("keyup", init));
    if (!ok) return;
    if (k === "Enter" && target.form && target.tagName === "INPUT") target.form.requestSubmit?.();
    else if (k === "Enter" && (target.tagName === "BUTTON" || target.tagName === "A")) target.click();
    else if (k === "Tab") {
      const all = [...document.querySelectorAll("a[href],button,input,select,textarea,[tabindex]:not([tabindex='-1'])")].filter((e) => !e.disabled && e.offsetParent);
      const i = all.indexOf(document.activeElement);
      all[(i + (mods.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    }
  }

  async function press({ key, ref }) {
    const el = ref ? byRef(ref) : document.activeElement || document.body;
    if (ref) { await reveal(el); el.focus(); }
    pressKey(el, key);
    setActivity(`Pressed ${key}`);
    return { note: `Pressed ${key}` };
  }

  async function scroll({ ref, dy }) {
    if (ref) {
      const el = byRef(ref);
      await reveal(el);
      return { note: `Scrolled to ${label(el)}` };
    }
    const amount = dy ?? Math.round(innerHeight * 0.85);
    // Pages that scroll an inner container instead of the window.
    const root = document.scrollingElement;
    const before = root.scrollTop;
    window.scrollBy({ top: amount, behavior: "instant" });
    if (root.scrollTop === before) {
      const box = [...document.querySelectorAll("main, [role=main], div")].find((d) => d.scrollHeight > d.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(d).overflowY) && d.clientHeight > innerHeight * 0.4);
      box?.scrollBy({ top: amount, behavior: "instant" });
    }
    setActivity("Scrolled");
    return { note: `Scrolled ${amount > 0 ? "down" : "up"} ${Math.abs(amount)}px` };
  }

  // `total` is the agent's whole timeout when the background continues a wait
  // across a navigation with what is left of it.
  async function waitFor({ text, gone, ms, timeout = 15000, total }) {
    if (ms) await new Promise((r) => setTimeout(r, ms));
    if (!text) return { note: `Waited ${ms || 0}ms` };
    const end = Date.now() + timeout;
    const needle = text.toLowerCase();
    do {
      const has = (document.body?.innerText || "").toLowerCase().includes(needle);
      if (has !== !!gone) return { note: gone ? `“${text}” is gone` : `Found “${text}”` };
      await new Promise((r) => setTimeout(r, 200));
    } while (Date.now() < end);
    throw new Error(`Timed out after ${total ?? timeout}ms waiting for “${text}” to ${gone ? "disappear" : "appear"}.`);
  }

  // ---- tables and lists as data
  // Real tables (<table>, ARIA table/grid) and repeating lists (results,
  // orders, cards: a parent whose children share a structure). A list's
  // columns are the text pieces most items have, found by their path inside
  // the item; a piece that reads the same in every item ("Price") names the
  // column after it.

  const TABLE_SEL = 'table, [role="table"], [role="grid"], [role="treegrid"]';
  const LIST_SEL = "ul, ol, div, section, main, tbody, dl, [role=list], [role=feed]";
  const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const absUrl = (h) => { try { return new URL(h, location.href).href; } catch { return h; } };

  // A <table> used for layout: marked as such, or holding another table and
  // no header cells or caption of its own (old pages built that way).
  const layoutTable = (t) =>
    t.tagName === "TABLE" &&
    (/^(presentation|none)$/.test(t.getAttribute("role") || "") ||
      (!!t.querySelector("table") && !t.caption && !t.tHead && ![...t.rows].some((r) => [...r.cells].some((c) => c.tagName === "TH"))));

  // The data table el is in, skipping layout tables.
  function tableOf(el) {
    for (let t = el?.closest(TABLE_SEL); t; t = t.parentElement?.closest(TABLE_SEL)) if (!layoutTable(t)) return t;
    return null;
  }

  // The name an icon or image gives itself.
  const iconName = (el) => squash(el.getAttribute("alt") || el.getAttribute("aria-label") || el.getAttribute("title") || (el.tagName.toLowerCase() === "svg" ? el.querySelector("title")?.textContent : "") || "");

  function deepQuery(root, sel, out = []) {
    for (const el of root.querySelectorAll(sel)) out.push(el);
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) deepQuery(el.shadowRoot, sel, out);
    return out;
  }

  function cellValue(cell) {
    const field = cell.querySelector?.("input, select, textarea");
    let t = squash(cell.innerText);
    if (!t && field) {
      if (isSensitive(field)) t = "(hidden)";
      else if (field.type === "checkbox" || field.type === "radio") t = field.checked ? "yes" : "no";
      else t = squash(field.value ?? "");
    }
    if (!t) for (const i of cell.querySelectorAll?.("img[alt], [aria-label], [title], svg") || []) if ((t = iconName(i))) break;
    if (!t && cell.getAttribute) t = iconName(cell);
    const links = cell.tagName === "A" && cell.href ? [cell] : [...(cell.querySelectorAll?.("a[href]") || [])];
    const href = links.length === 1 && !/^javascript:/i.test(links[0].getAttribute("href")) ? absUrl(links[0].getAttribute("href")) : "";
    return { t, href };
  }

  // A list or table findTables would report, at or inside s and after the
  // element `after` (when given), so a heading before it names that instead.
  const NAV_SEL = "nav, [role=navigation], header, footer";
  function holdsData(s, after) {
    const later = (x) => !after || !!(after.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    const tables = [...(s.matches(TABLE_SEL) ? [s] : []), ...s.querySelectorAll(TABLE_SEL)];
    if (tables.some((t) => later(t) && !layoutTable(t) && t.getClientRects().length)) return true;
    const lists = [...(s.matches(LIST_SEL) ? [s] : []), ...s.querySelectorAll(LIST_SEL)];
    return lists.some((x) => later(x) && !tableOf(x) && (isDl(x) || (repeatGroup(x) && repeating(x))) && !(x.closest(NAV_SEL) && !x.closest("main")));
  }

  // The heading just before el, when nothing else it could belong to (another
  // table or list, or another heading) sits between them.
  function nearHeading(el) {
    const isHead = (x) => /^H[1-6]$/.test(x.tagName) || x.getAttribute("role") === "heading";
    let cur = el;
    for (let up = 0; cur && up < 4; up++, cur = cur.parentElement) {
      let n = 0, s = cur.previousElementSibling;
      for (; s && n < 4; s = s.previousElementSibling, n++) {
        const h = isHead(s) ? s : [...s.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]")].at(-1);
        if (h) return holdsData(s, h) || !squash(h.innerText) ? "" : clip(h.innerText, 60);
        if (holdsData(s)) return "";
      }
      // More siblings than were looked at: what they hold is unknown.
      if (s) return "";
    }
    return "";
  }

  function tableName(el) {
    return clip(el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") && nameOf(el)) || el.caption?.innerText || nearHeading(el) || "", 60);
  }

  // A header row: column header cells, and maybe an empty corner cell.
  const colHead = (c) => (c.tagName === "TH" && c.getAttribute("scope") !== "row") || /columnheader/.test(c.getAttribute("role") || "");
  const headRow = (cells) => cells.some(colHead) && cells.every((c) => colHead(c) || (!/rowheader/.test(c.getAttribute("role") || "") && !squash(c.textContent) && !c.querySelector("img, svg, input, select, textarea")));

  // The row number a page sets on a row element, if any. Grids set it so a
  // row can be found again while its element is reused or out of DOM order.
  const ROW_NUM_ATTRS = ["aria-rowindex", "row-index", "data-rowindex", "data-row-index", "aria-posinset", "data-index"];
  const rowNumOf = (r) => r.getAttribute("aria-rowindex") || r.getAttribute("row-index") || null;
  const colNum = (c) => Number(c.getAttribute("aria-colindex")) || 0;

  // Row elements that carry the same aria-rowindex (or AG Grid's row-index)
  // are one row: a grid with pinned columns draws each part of a row in its
  // own container. Numbered rows are put in number order, since a grid that
  // reuses row elements doesn't keep them in DOM order; a row without a
  // number stays after the numbered row it follows. Returns [[element]].
  function rowGroups(rows) {
    const by = new Map(), groups = [];
    let after = -Infinity;
    for (const r of rows) {
      const v = rowNumOf(r), n = Number(v);
      if (v != null && Number.isFinite(n)) {
        let g = by.get(v);
        if (!g) { by.set(v, (g = Object.assign([], { at: n }))); groups.push(g); }
        g.push(r);
        after = n;
      } else groups.push(Object.assign([r], { at: after }));
    }
    return by.size ? groups.map((g, i) => [g, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([g]) => g) : groups;
  }

  // The cells of a group of row elements, in aria-colindex order when they
  // all have one.
  const groupCells = (g, cellsOf) => {
    const cells = g.flatMap(cellsOf);
    return cells.length && cells.every(colNum) ? cells.sort((a, b) => colNum(a) - colNum(b)) : cells;
  };

  // A matrix of cells, with rowspan and colspan expanded: a spanned row gets
  // the value again, a spanned column only in headers. A cell with an
  // aria-colindex goes in that column, so a grid that leaves out the columns
  // off screen still lines its cells up with their headers.
  function matrix(rows, cellsOf) {
    const grid = [], kinds = [];
    rows.forEach((tr, y) => {
      grid[y] ||= [];
      let x = 0;
      const cells = cellsOf(tr);
      kinds[y] = headRow(cells) ? "head" : "body";
      for (const c of cells) {
        while (grid[y][x] !== undefined) x++;
        const at = colNum(c) - 1;
        if (at > x && grid[y][at] === undefined) x = at;
        const v = cellValue(c);
        const cs = Math.max(1, Math.min(Number(c.colSpan || c.getAttribute("aria-colspan")) || 1, 50));
        let rs = Number(c.rowSpan ?? c.getAttribute("aria-rowspan") ?? 1);
        if (rs === 0) rs = rows.length - y;
        rs = Math.max(1, Math.min(rs || 1, 1000));
        for (let dy = 0; dy < rs; dy++) {
          grid[y + dy] ||= [];
          for (let dx = 0; dx < cs; dx++) grid[y + dy][x + dx] = dx && kinds[y] !== "head" ? { t: "", href: "" } : v;
        }
        x += cs;
      }
    });
    return { grid, kinds };
  }

  // groups[y] is the row elements behind grid row y; the result's els holds
  // them for each data row, so a scroll can tell rows apart.
  function gridToData(grid, kinds, inHead, groups) {
    let heads = [];
    let i = 0;
    while (i < grid.length && (kinds[i] === "head" || inHead?.[i])) heads.push(grid[i++]);
    const keep = [];
    for (let y = i; y < grid.length; y++) if (grid[y]?.some((c) => c?.t || c?.href)) keep.push(y);
    const width = Math.max(0, ...grid.map((r) => r?.length || 0));
    // Columns no row has a cell in are gaps left by aria-colindex.
    const xs = [...Array(width).keys()].filter((x) => grid.some((r) => r?.[x] !== undefined));
    const names = xs.map((x) => {
      const parts = [];
      for (const h of heads) { const t = h?.[x]?.t; if (t && parts[parts.length - 1] !== t) parts.push(t); }
      return parts.join(" / ") || `col${x + 1}`;
    });
    const d = withLinks(names, keep.map((y) => xs.map((x) => grid[y][x] || { t: "", href: "" })));
    d.els = keep.map((y) => groups?.[y]);
    d.shown = xs.length;
    return d;
  }

  // A column whose cells are links gets a "<name> link" column next to it.
  function withLinks(names, rows) {
    const cols = [], out = rows.map(() => []);
    names.forEach((n, x) => {
      cols.push(n);
      rows.forEach((r, y) => out[y].push(r[x].t));
      if (rows.some((r) => r[x].href && r[x].href !== r[x].t)) {
        cols.push(`${n} link`);
        rows.forEach((r, y) => out[y].push(r[x].href));
      }
    });
    const seen = new Map();
    return { columns: cols.map((c) => { const k = seen.get(c) || 0; seen.set(c, k + 1); return k ? `${c} ${k + 1}` : c; }), rows: out };
  }

  // The row elements of an ARIA grid. One holding other rows is a wrapper
  // (react-virtualized's Table gives its scroll content role="row").
  const ariaRows = (el) => [...el.querySelectorAll('[role="row"]')].filter((r) => r.closest(TABLE_SEL) === el && !r.querySelector('[role="row"]'));
  // The cells of one row element.
  // A row with text and no cells (a grid's full-width row: a group or
  // detail row, a section title) is its own one cell, in the first column.
  const cellsIn = (r) => {
    if (r.tagName === "TR") return [...r.cells];
    const cs = [...r.querySelectorAll('[role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]')].filter((c) => c.closest('[role="row"]') === r);
    return cs.length || !squash(r.innerText) ? cs : [r];
  };
  const fullRow = (cs) => cs.length === 1 && cs[0].getAttribute("role") === "row";

  // A grid that says it has more columns (aria-colcount) than it drew has
  // left out the ones off screen: d.of says how many there are.
  function tableData(el) {
    if (el.tagName === "TABLE") {
      const groups = rowGroups([...el.rows].filter((r) => r.closest("table") === el));
      const { grid, kinds } = matrix(groups, (g) => groupCells(g, cellsIn));
      const inHead = groups.map((g) => g[0].parentElement?.tagName === "THEAD");
      return gridToData(grid, kinds, inHead, groups);
    }
    const groups = rowGroups(ariaRows(el));
    const { grid, kinds } = matrix(groups, (g) => groupCells(g, cellsIn));
    const d = gridToData(grid, kinds, null, groups);
    const of = Number(el.getAttribute("aria-colcount"));
    if (of > d.shown) d.of = of;
    return d;
  }

  // What scrolls a grid sideways, when it can be read whole that way: every
  // data row carries its row number and every cell its aria-colindex, so the
  // cells drawn at each sideways position can be put back in their row and
  // column. The element that scrolls most of the cells, or null.
  function sideScroller(rowsEls) {
    const body = rowsEls.filter((r) => !headRow(cellsIn(r)));
    if (!body.length || body.some((r) => !Number.isFinite(Number(rowNumOf(r) ?? NaN)))) return null;
    const cells = body.flatMap(cellsIn).filter((c) => c.getAttribute("role") !== "row");
    if (!cells.length || cells.some((c) => !colNum(c))) return null;
    const count = new Map(), checked = new Map();
    for (const c of cells.slice(0, 200)) {
      for (let cur = c.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
        let yes = checked.get(cur);
        if (yes === undefined) checked.set(cur, (yes = cur.scrollWidth > cur.clientWidth + 4 && /(auto|scroll|hidden)/.test(getComputedStyle(cur).overflowX)));
        if (yes) { count.set(cur, (count.get(cur) || 0) + 1); break; }
      }
    }
    let best = null;
    for (const [s, n] of count) if (!best || n > count.get(best)) best = s;
    return best;
  }

  const sig = (el) => el.tagName + "." + [...el.classList].filter((c) => !/\d/.test(c)).sort().join(".");

  // The children of el that share a structure, or null. Only looks at tags
  // and classes, so it is cheap enough to run on every element.
  function repeatGroup(el) {
    if (el.childElementCount < 3) return null;
    const kids = [...el.children].filter((k) => !SKIP.has(k.tagName));
    if (kids.length < 3) return null;
    const by = new Map();
    let best = null;
    for (const k of kids) {
      const s = sig(k);
      let g = by.get(s);
      if (!g) by.set(s, (g = []));
      g.push(k);
      if (!best || g.length > best.length) best = g;
    }
    return best.length >= 3 && best.length >= kids.length * 0.6 ? best : null;
  }

  // The children of el that repeat and show some text, or null. One that
  // isn't drawn (display: none, as a list that keeps spare row elements
  // does) doesn't count: its innerText is then all its text, shown or not.
  function repeating(el, group = repeatGroup(el)) {
    const shown = group?.filter((k) => (k.getClientRects().length || getComputedStyle(k).display === "contents") && squash(k.innerText));
    return shown?.length >= 3 ? shown : null;
  }

  // A <dl> of terms and descriptions, read as two columns.
  const isDl = (el) => el.tagName === "DL" && !!el.querySelector(":scope > dt, :scope > div > dt");
  function dlData(el) {
    const rows = [];
    let lastDt = false;
    for (const k of [...el.children].flatMap((k) => (k.tagName === "DIV" ? [...k.children] : [k]))) {
      if (k.tagName !== "DT" && k.tagName !== "DD") continue;
      const v = cellValue(k);
      const r = rows[rows.length - 1];
      if (k.tagName === "DT") {
        if (lastDt && r) r[0] = { t: squash(`${r[0].t}, ${v.t}`), href: "" };
        else rows.push(Object.assign([v, { t: "", href: "" }], { el: k }));
      } else if (r) r[1] = r[1].t ? { t: `${r[1].t}; ${v.t}`, href: "" } : v;
      lastDt = k.tagName === "DT";
    }
    const kept = rows.filter((r) => r[0].t || r[1].t);
    return Object.assign(withLinks(["term", "description"], kept), { els: kept.map((r) => [r.el]) });
  }

  // Cells drawn one by one at fixed positions, with no element for the row
  // (react-window's and react-virtualized's Grid): cells sharing a top edge
  // are a row, ordered by their left edge. Null if items aren't laid out so.
  function cellGrid(items) {
    if (items.length < 4 || items.some((k) => getComputedStyle(k).position !== "absolute" || pieces(k).length > 1)) return null;
    const at = items.map((k) => { const b = k.getBoundingClientRect(); return { k, y: Math.round(b.top), x: Math.round(b.left) }; });
    const ys = [...new Set(at.map((a) => a.y))].sort((a, b) => a - b), xs = [...new Set(at.map((a) => a.x))].sort((a, b) => a - b);
    if (xs.length < 2 || ys.length > items.length / 2) return null;
    const rows = ys.map((y) => xs.map((x) => { const a = at.find((a) => a.y === y && a.x === x); return a ? cellValue(a.k) : { t: "", href: "" }; }));
    const els = ys.map((y) => at.filter((a) => a.y === y).sort((a, b) => a.x - b.x).map((a) => a.k));
    const keep = rows.map((r, i) => i).filter((i) => rows[i].some((c) => c.t || c.href));
    return Object.assign(withLinks(xs.map((_, i) => `col${i + 1}`), keep.map((i) => rows[i])), { els: keep.map((i) => els[i]) });
  }

  // The text pieces of one list item, keyed by their path inside it.
  function pieces(item) {
    const out = [];
    const counts = new Map();
    const walk = (el, path) => {
      for (const k of el.children) {
        if (SKIP.has(k.tagName)) continue;
        const st = getComputedStyle(k);
        if (st.display === "none" || st.visibility === "hidden") continue;
        let p = path + ">" + sig(k);
        const n = counts.get(p) || 0;
        counts.set(p, n + 1);
        if (n) p += "#" + n;
        const own = squash([...k.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" "));
        const leaf = !k.children.length || k.tagName.toLowerCase() === "svg";
        const text = leaf ? squash(k.innerText) || iconName(k) : own;
        const href = k.tagName === "A" && k.getAttribute("href") && !/^javascript:/i.test(k.getAttribute("href")) ? absUrl(k.getAttribute("href")) : "";
        const field = /^(INPUT|SELECT|TEXTAREA)$/.test(k.tagName);
        if (text || href || field) out.push({ key: p, el: k, text: field ? (isSensitive(k) ? "(hidden)" : k.type === "checkbox" ? (k.checked ? "yes" : "no") : squash(k.value)) : text, href: leaf || !k.querySelector("a[href]") ? href : "" });
        if (!leaf) walk(k, p);
      }
    };
    const own = squash([...item.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" "));
    if (own) out.push({ key: "", el: item, text: own, href: item.tagName === "A" ? absUrl(item.getAttribute("href") || "") : "" });
    walk(item, "");
    return out;
  }

  const humanName = (el, key) => {
    const cls = [...(el.classList || [])].find((c) => !/\d/.test(c) && c.length > 2 && !/^(text|font|flex|grid|col|row|p[xytblr]?|m[xytblr]?|w|h|block|inline|item|wrap|inner|container)(-|$)/.test(c));
    const name = el.getAttribute("aria-label") || el.getAttribute("itemprop") || Object.keys(el.dataset || {})[0] || cls || "";
    return squash(name.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2")).toLowerCase() || key.split(">").pop().split(".")[0].toLowerCase();
  };

  // items: [[piece]] for each item. Returns columns and rows.
  function listToData(items) {
    const freq = new Map(), first = new Map(), sample = new Map(), values = new Map();
    items.forEach((ps, i) => {
      for (const [j, p] of ps.entries()) {
        if (!freq.has(p.key)) { freq.set(p.key, 0); first.set(p.key, i * 1000 + j); sample.set(p.key, p.el); values.set(p.key, new Set()); }
        freq.set(p.key, freq.get(p.key) + 1);
        values.get(p.key).add(p.text);
      }
    });
    let keys = [...freq.keys()].filter((k) => freq.get(k) >= Math.max(1, items.length * 0.5)).sort((a, b) => first.get(a) - first.get(b));
    if (!keys.length) keys = [...freq.keys()];
    // A piece with the same text in every item is a label for the next one.
    const label = new Map();
    const constant = (k) => items.length >= 2 && values.get(k).size === 1 && freq.get(k) >= items.length * 0.8 && [...values.get(k)][0].length < 40 && ![...values.get(k)][0].match(/^\$|\d/);
    const kept = [];
    keys.forEach((k, i) => {
      if (constant(k) && keys[i + 1] && !constant(keys[i + 1])) label.set(keys[i + 1], [...values.get(k)][0].replace(/[:#]\s*$/, "").trim());
      else if (!constant(k) || !keys[i + 1]) kept.push(k);
    });
    const names = kept.map((k) => label.get(k) || humanName(sample.get(k), k) || "value");
    const rows = items.map((ps) => kept.map((k) => { const p = ps.find((x) => x.key === k); return { t: p?.text || "", href: p?.href || "" }; }));
    return withLinks(names, rows);
  }

  function listData(el, items) {
    if (!items && isDl(el)) return dlData(el);
    items ||= repeating(el) || [];
    return cellGrid(items) || Object.assign(listToData(items.map(pieces)), { els: items.map((k) => [k]) });
  }

  // The elements that hold one row each, for scrolling.
  function rowEls(el, kind) {
    if (kind === "table") return el.tagName === "TABLE" ? [...el.rows].filter((r) => r.closest("table") === el) : ariaRows(el);
    if (isDl(el)) return [...el.querySelectorAll(":scope > dt, :scope > div > dt")];
    return repeatGroup(el) || [];
  }

  // Whether el is one of the repeating items of its parent, and so a row of
  // that list even when its own children repeat. A real list element (ul,
  // ol, dl, role=list) among others like it stays a list.
  const isItem = (el) => !!el.parentElement && !el.matches("ul, ol, dl, [role=list], [role=feed], " + TABLE_SEL) && !!repeating(el.parentElement)?.includes(el);

  // Everything on the page that reads as a table, biggest first.
  function findTables() {
    const found = [];
    for (const t of deepQuery(document, TABLE_SEL)) {
      if (layoutTable(t)) continue;
      if (t.tagName === "TABLE" && t.parentElement && t.closest("td, th") && tableOf(t.parentElement)) continue; // a table inside a data table's cell
      if (!visible(t, getComputedStyle(t))) continue;
      const d = tableData(t);
      if (d.rows.length) found.push({ el: t, kind: "table", data: d });
    }
    // Cheap checks first: most elements on a page aren't lists.
    for (const el of deepQuery(document, LIST_SEL)) {
      const dl = isDl(el);
      const group = dl ? null : repeatGroup(el);
      if (!dl && !group) continue;
      if (tableOf(el) || !visible(el, getComputedStyle(el))) continue;
      if (el.closest("nav, [role=navigation], header, footer") && !el.closest("main")) continue;
      const items = dl ? null : repeating(el, group);
      if (!dl && !items) continue;
      const d = listData(el, items);
      if (d.columns.length && d.rows.length >= (dl ? 2 : 3)) found.push({ el, kind: "list", data: d });
    }
    // A list inside another found list's item is part of it, and so is one
    // that is itself an item of that list (a card whose tags repeat).
    const lists = found.filter((f) => f.kind === "list");
    return found
      .filter((f) => f.kind !== "list" || !lists.some((g) => g !== f && g.el.contains(f.el) && (g.data.rows.length >= f.data.rows.length || (g.el === f.el.parentElement && isItem(f.el)))))
      .sort((a, b) => b.data.rows.length - a.data.rows.length);
  }

  function scrollerFor(el) {
    for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
      const st = getComputedStyle(cur);
      if (/(auto|scroll)/.test(st.overflowY) && cur.scrollHeight > cur.clientHeight + 4) return cur;
    }
    return document.scrollingElement || document.documentElement;
  }

  // How long scroll_to_end may scroll, well inside the host's 240 s wait.
  const SCROLL_BUDGET = 120000;
  // Scrolls running in this frame, by the ref they were asked for, so the
  // host can ask how far one got (progress) or end it (stop) while it runs.
  const scrolls = new Map();

  async function tables({ ref, maxRows = 5000, scrollToEnd, budgetMs, progress, stop }) {
    if (progress || stop) {
      const job = scrolls.get(String(ref));
      if (job && stop) job.stop = true;
      return job ? { rows: job.count(), seconds: Math.round((Date.now() - job.t0) / 1000) } : { rows: null };
    }
    if (!ref) {
      const found = findTables().slice(0, 15);
      return { found: found.map((f) => ({ ref: refFor(f.el), kind: f.kind, name: tableName(f.el), rows: f.data.rows.length, columns: f.data.columns.slice(0, 12), ...(f.data.of && { columnsOf: f.data.of, columnsShown: f.data.shown, ...(sideScroller(rowEls(f.el, f.kind)) && { sideways: true }) }) })) };
    }
    let el = byRef(ref);
    const asTable = tableOf(el);
    if (asTable) el = asTable;
    // A ref on one of a list's items whose own children repeat (a card
    // holding three tags) means the list, not the item.
    else if (isItem(el)) el = el.parentElement;
    else if (!isDl(el) && !repeating(el)) {
      // A ref on one item, or on a wrapper around the list.
      let up = el.parentElement && repeating(el.parentElement) ? el.parentElement : null;
      if (!up) {
        const found = findTables(), around = found.filter((f) => f.el.contains(el));
        up = (around.find((f) => !around.some((g) => g !== f && f.el.contains(g.el))) || found.find((f) => el.contains(f.el)))?.el;
      }
      if (!up) throw new Error("That element isn't a table or a list of similar items. Call extract_table without ref to see what Tether found.");
      el = up;
    }
    const kind = el.matches(TABLE_SEL) ? "table" : "list";
    const read = () => (kind === "table" ? tableData(el) : listData(el));
    // A grid that drew only some of its columns says how many it has, and
    // whether scroll_to_end can read the others by scrolling it sideways.
    const cols = (d, plain) => (d.of ? { columnsOf: d.of, columnsShown: d.shown, ...(plain && sideScroller(rowEls(el, kind)) && { sideways: true }) } : {});
    if (!scrollToEnd) {
      const d = read();
      return { columns: d.columns, rows: d.rows.slice(0, maxRows), total: d.rows.length, kind, name: tableName(el), url: location.href, ...cols(d, true) };
    }
    // Scroll through the list and merge what comes in. A virtualised list
    // keeps only the rows near the screen, so each step moves the last row
    // read to the top (nothing is skipped) and a row read again is dropped.
    // On a list that grows at the bottom, that is the same as going to the end.
    // From a row up, so a grid that scrolls inside its own viewport is found.
    const box = scrollerFor(rowEls(el, kind).at(-1) || el);
    const page = box === document.scrollingElement || box === document.documentElement;
    const boxTop = () => (page ? 0 : box.getBoundingClientRect().top + box.clientTop);
    const boxLeft = () => (page ? 0 : box.getBoundingClientRect().left + box.clientLeft);
    const go = (y) => { box.scrollTop = y; if (page) window.scrollTo(0, y); };
    // Where in the scroller the list's last rendered row is.
    const lastRow = () => {
      let best = null;
      for (const r of rowEls(el, kind)) {
        const b = r.getBoundingClientRect();
        if (b.height && (!best || b.bottom > best.bottom)) best = b;
      }
      const off = box.scrollTop - boxTop();
      return best && { top: best.top + off, bottom: best.bottom + off };
    };
    const probe = () => { const rs = rowEls(el, kind); return `${rs.length}\u0002${rs[0]?.textContent}\u0002${rs[rs.length - 1]?.textContent}`; };
    const budget = Math.min(Number(budgetMs) || SCROLL_BUDGET, SCROLL_BUDGET);
    const t0 = Date.now();
    const job = { t0, stop: false, count: () => 0 };
    scrolls.set(String(ref), job);
    // Start at the top of the list. A grid holding its own scroller (the list
    // element contains the box) starts at the top of that box.
    const top = !page && el.contains(box) ? 0 : el.getBoundingClientRect().top + box.scrollTop - boxTop();
    if (box.scrollTop > top) { go(Math.max(0, top)); await new Promise((r) => setTimeout(r, 300)); }
    // Which row each read row is, so a row read again in the next step is
    // dropped while two rows that only read the same are both kept:
    // 1. a row number the page sets (aria-rowindex, AG Grid's row-index,
    //    data-rowindex, aria-posinset, data-index), when every row of the
    //    first read has one and no two share it;
    // 2. otherwise where the row sits in the list, with its text (a
    //    virtualised list draws a row again at the same place). Places are
    //    measured from the list's own top, or from the top of the scroll
    //    content when the list holds its scroller, so content above the list
    //    that grows or shrinks moves nothing. Between two reads the rows can
    //    still all move by some amount: content inside the list above them
    //    changed. That amount is the first of these under which the two reads
    //    agree where they overlap (the same texts at the same places): how far
    //    the elements still there showing the same text moved, when the list
    //    grew by just that much; nothing; the change in the list's height (the
    //    rows kept their distance from its bottom); and last, how far those
    //    elements moved anyway. (A pool of reused elements moves them all
    //    together as it scrolls, with the list's height unchanged.) Places
    //    then count from where the rows were at the start. An element read in
    //    the step before, still attached and showing the same text, keeps its
    //    key when it moved by that amount.
    // Rows with a number come back in number order.
    const known = new Set(), had = new WeakMap();
    let numAttr, step = 0, shift = 0, gone = new WeakSet(), prev = null, reused = false, lastMut = Date.now();
    const pickNum = (els) => {
      const firsts = els.map((g) => g?.[0]);
      if (firsts.length < 2 || firsts.some((r) => !r)) return null;
      return ROW_NUM_ATTRS.find((a) => { const vs = firsts.map((r) => r.getAttribute(a)); return vs.every((v) => v != null && v !== "") && new Set(vs).size === vs.length; }) || null;
    };
    // Row elements taken out of the page between two reads, and when the
    // page last changed.
    const noteGone = (ms) => { for (const m of ms) { lastMut = Date.now(); for (const n of m.removedNodes) gone.add(n); } };
    const watch = new MutationObserver(noteGone);
    const detached = (r) => { for (let c = r; c && c !== el; c = c.parentElement) if (gone.has(c)) return true; return false; };
    const inBox = !page && el.contains(box);
    // The origin places are measured from, and the list's height.
    const frame = () => {
      if (inBox) return { y: boxTop() - box.scrollTop, x: boxLeft() - box.scrollLeft, h: box.scrollHeight };
      const b = el.getBoundingClientRect();
      return { y: b.top, x: b.left, h: b.height };
    };
    const median = (a) => (a.length ? [...a].sort((u, v) => u - v)[a.length >> 1] : 0);
    // Whether two reads agree where they overlap, the first moved by dy: the
    // same texts at the same places. Null when they don't overlap.
    const fits = (a, b, dy) => {
      if (!a.length || !b.length) return null;
      let lo = -Infinity, hi = Infinity, a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const p of a) { a0 = Math.min(a0, p.y + dy); a1 = Math.max(a1, p.y + p.h + dy); }
      for (const p of b) { b0 = Math.min(b0, p.y); b1 = Math.max(b1, p.y + p.h); }
      lo = Math.max(a0, b0); hi = Math.min(a1, b1);
      if (hi - lo < 1) return null;
      const inside = (ps, d) => ps.filter((p) => p.y + d >= lo - 1 && p.y + p.h + d <= hi + 1).map((p) => [p.y + d, p.x, p.text]).sort((u, v) => u[0] - v[0] || u[1] - v[1]);
      const u = inside(a, dy), v = inside(b, 0);
      return u.length > 0 && u.length === v.length && u.every((p, i) => Math.abs(p[0] - v[i][0]) < 2 && Math.abs(p[1] - v[i][1]) < 2 && p[2] === v[i][2]);
    };
    // Once per read, before keyOf: where each row element is, and how far
    // the rows moved since the step before.
    const placeRows = (els, texts) => {
      noteGone(watch.takeRecords());
      step++;
      const at = new Map();
      // Numbered rows don't need their places.
      if (numAttr) return { at, dy: 0 };
      const f = frame(), list = [], moves = [];
      els.forEach((g, i) => {
        const r = g?.[0];
        if (!r || at.has(r)) return;
        const b = r.getBoundingClientRect();
        const p = { text: texts[i], y: b.top - f.y, x: b.left - f.x, h: b.height };
        at.set(r, p);
        if (b.height) list.push(p);
        const was = had.get(r);
        if (was?.step !== step - 1) return;
        if (was.text === texts[i] && !detached(r)) moves.push(p.y - was.y);
        else reused = true;
      });
      if (prev && prev.rows.some((r) => !r.isConnected || detached(r))) reused = true;
      let dy = 0;
      if (prev) {
        const common = median(moves), grew = f.h - prev.h;
        const tries = [];
        if (moves.length && Math.abs(common) >= 1 && Math.abs(common - grew) < 1) tries.push(common);
        tries.push(0);
        if (Math.abs(grew) >= 1) tries.push(grew);
        if (moves.length) tries.push(common);
        const ok = tries.map((t) => fits(prev.list, list, t));
        dy = tries[ok.indexOf(true)] ?? tries[0];
        if (Math.abs(dy) < 1) dy = 0;
      }
      shift += dy;
      prev = { list, rows: [...at.keys()], h: f.h };
      return { at, dy };
    };
    const keyOf = (g, text, ctx) => {
      const r = g?.[0];
      if (!r) return "t" + text;
      const n = numAttr && r.getAttribute(numAttr);
      if (n != null && n !== "") return "n" + n;
      const p = ctx.at.get(r), was = had.get(r);
      if (!p) return "t" + text;
      let key = null;
      if (was?.step === step - 1 && was.text === text && !detached(r) && Math.abs(p.y - was.y - ctx.dy) < 1) key = was.key;
      key ||= `p${Math.round(p.y - shift)},${Math.round(p.x)}\u0001${text}`;
      had.set(r, { text, key, y: p.y, step });
      return key;
    };

    // A grid that leaves out the columns off to the side (aria-colcount says
    // it has more than it drew) and numbers its rows and cells is read whole:
    // at each step it is scrolled sideways and the cells drawn at each place
    // are put in their row by row number and their column by aria-colindex.
    // Header cells come the same way, since a grid leaves those out too.
    const d0 = read();
    const side = kind === "table" && d0.of ? sideScroller(rowEls(el, kind)) : null;
    const side0 = side?.scrollLeft || 0;
    const wide = side && { of: d0.of, body: new Map(), head: new Map() };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Out of time, or the host said stop (its caller gave up).
    const late = () => Date.now() - t0 > budget || job.stop;
    // Whether the list's own numbers say its last row was read: the grid's
    // aria-rowcount reached by a row's aria-rowindex, or a row whose
    // aria-posinset is its aria-setsize.
    let lastNum = 0, setDone = false;
    const noteNums = (r) => {
      if (!r) return;
      const n = Number(r.getAttribute("aria-rowindex")), size = Number(r.getAttribute("aria-setsize"));
      if (n > lastNum) lastNum = n;
      if (size > 0 && Number(r.getAttribute("aria-posinset")) === size) setDone = true;
    };
    const complete = () => { const n = Number(el.getAttribute("aria-rowcount")); return setDone || (n > 0 && lastNum >= n); };
    const atBottom = () => box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const blank = { t: "", href: "" };
    // Reads every drawn cell into wide; returns the row numbers drawn.
    const readWide = () => {
      const nums = [];
      rowEls(el, kind).forEach((r, i) => {
        const cs = cellsIn(r);
        if (!cs.length) return;
        const head = headRow(cs), v = rowNumOf(r);
        const key = head ? v ?? "h" + i : Number(v);
        if (!head && !Number.isFinite(key)) return;
        const map = head ? wide.head : wide.body;
        let m = map.get(key);
        if (!m) map.set(key, (m = new Map()));
        if (!head) { nums.push(key); noteNums(r); }
        // A full-width row: its text in the first column, the rest blank.
        if (!head && fullRow(cs)) {
          const val = cellValue(r);
          if (!m.has(1) || val.t) m.set(1, val);
          for (let x = 2; x <= wide.of; x++) if (!m.has(x)) m.set(x, blank);
          return;
        }
        for (const c of cs) {
          const x = colNum(c);
          if (!x) continue;
          const val = cellValue(c);
          const span = head ? Math.max(1, Math.min(Number(c.getAttribute("aria-colspan") || c.colSpan) || 1, 50)) : 1;
          for (let k = 0; k < span; k++) if (!m.has(x + k) || val.t || val.href) m.set(x + k, val);
          if (!head && !val.t && !val.href) blanks.push({ m, x, c, r, key });
        }
      });
      return nums;
    };
    // Blank cells read this step: a grid can add a cell a frame before its
    // text, so they are read again once before the step ends.
    let blanks = [];
    const reBlanks = async () => {
      if (!blanks.length) return;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      for (const { m, x, c, r, key } of blanks) {
        if (!c.isConnected || Number(rowNumOf(r)) !== key || colNum(c) !== x) continue;
        const v = cellValue(c);
        if (v.t || v.href) m.set(x, v);
      }
      blanks = [];
    };
    const hasAll = (has) => { for (let x = 1; x <= wide.of; x++) if (!has(x)) return false; return true; };
    const drawnAll = (nums) => nums.every((n) => hasAll((x) => wide.body.get(n).has(x))) && (!wide.head.size || hasAll((x) => [...wide.head.values()].some((m) => m.has(x))));
    const sideProbe = () => rowEls(el, kind).map((r) => cellsIn(r).map(colNum).join(",")).join(";");
    // A cell that doesn't move when the grid scrolls sideways: outside the
    // scroller, or held in place with position: sticky.
    const pinned = (c) => {
      if (!side.contains(c)) return true;
      for (let p = c; p && p !== side; p = p.parentElement) if (getComputedStyle(p).position === "sticky") return true;
      return false;
    };
    // Where to scroll next. Going right, the drawn cells that cover the
    // view without a gap from its left edge (past any pinned columns) were
    // just read, so the edge moves to where they end; going left, the same
    // from the right edge. Cells still drawn for an earlier position leave a
    // gap at the edge: then it waits for the grid to draw.
    const sideNext = async (dir) => {
      for (let tries = 0; ; tries++) {
        const sb = side.getBoundingClientRect(), L = sb.left + side.clientLeft, R = L + side.clientWidth;
        let cells = [];
        for (const g of rowGroups(rowEls(el, kind))) {
          const cs = groupCells(g, cellsIn);
          if (cs.length > cells.length && !headRow(cs)) cells = cs;
        }
        let padL = 0, padR = 0;
        const moving = [];
        for (const c of cells) {
          const b = c.getBoundingClientRect();
          if (!pinned(c)) moving.push(b);
          else if (b.left + b.width / 2 < (L + R) / 2) padL = Math.max(padL, b.right - L);
          else padR = Math.max(padR, R - b.left);
        }
        const half = side.clientWidth / 2;
        const from = L + Math.min(Math.max(padL, 0), half), to = R - Math.min(Math.max(padR, 0), half);
        let reach = dir > 0 ? from : to;
        // A few pixels between cells (borders, spacing) aren't a gap.
        if (dir > 0) for (const b of moving.sort((a, b) => a.left - b.left)) { if (b.right <= reach + 1) continue; if (b.left > reach + 4) break; reach = b.right; }
        else for (const b of moving.sort((a, b) => b.right - a.right)) { if (b.left >= reach - 1) continue; if (b.right < reach - 4) break; reach = b.left; }
        const by = Math.abs(reach - (dir > 0 ? from : to));
        if (by >= 40 || tries) return side.scrollLeft + dir * Math.max(by, Math.min(40, to - from));
        const mark = sideProbe();
        for (const w0 = Date.now(); sideProbe() === mark && Date.now() - w0 < 600; ) await sleep(16);
        readWide();
      }
    };
    // Reads the cells at this step across the grid's width, going from the
    // side it is at to the other. Stops once every column is in for the rows
    // drawn. False when time ran out.
    const sweep = async () => {
      blanks = [];
      let nums = readWide();
      const max = side.scrollWidth - side.clientWidth;
      let dir = side.scrollLeft >= max - 1 ? -1 : 1;
      // Started at one side: one way across is enough. In between: may turn once.
      let turns = side.scrollLeft <= 1 || side.scrollLeft >= max - 1 ? 1 : 0;
      for (;;) {
        if (drawnAll(nums)) { await reBlanks(); return true; }
        if (late()) return false;
        const from = side.scrollLeft, next = await sideNext(dir), mark = sideProbe();
        side.scrollLeft = next;
        if (Math.abs(side.scrollLeft - from) < 1) {
          if (turns++) break;
          dir = -dir;
          continue;
        }
        // As long as the grid takes to draw the new columns, at most 600 ms.
        for (const w0 = Date.now(); sideProbe() === mark && Date.now() - w0 < 600; ) await sleep(16);
        nums = readWide();
      }
      // Across the whole width and still short: give a slow grid a moment.
      await sleep(100);
      readWide();
      await reBlanks();
      return true;
    };
    // The merged cells as rows. When time ran out, rows read only in part
    // are left out, unless no row is whole.
    const wideResult = () => {
      const xs = [...new Set([...wide.body.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
      const heads = [...wide.head.values()];
      const names = xs.map((x) => {
        const parts = [];
        for (const m of heads) { const t = m.get(x)?.t; if (t && parts[parts.length - 1] !== t) parts.push(t); }
        return parts.join(" / ") || `col${x}`;
      });
      let nums = [...wide.body.keys()].sort((a, b) => a - b);
      if (cut) {
        const whole = nums.filter((n) => xs.every((x) => wide.body.get(n).has(x)));
        if (whole.length) nums = whole;
      }
      const data = nums.map((n) => xs.map((x) => wide.body.get(n).get(x) || blank)).filter((r) => r.some((c) => c.t || c.href));
      const out = withLinks(names, data);
      const shown = xs.length;
      return { columns: out.columns, rows: out.rows.slice(0, maxRows), total: out.rows.length, ...(wide.of > shown && { columnsOf: wide.of, columnsShown: shown, sideways: true }) };
    };
    // ended: the last step reached the bottom and nothing came in, so the
    // read after it is the last. loadMs: the longest a list took to add rows
    // once scrolled to its end.
    let columns = null, rows = [], idle = 0, cut = false, ended = false, loadMs = 0, wasBottom = false, stale = 0;
    const count = () => (wide ? wide.body.size : rows.length);
    job.count = count;
    let d = d0;
    for (const t of new Set([el, page ? document.body : box])) watch.observe(t, { childList: true, subtree: true, characterData: true });
    try {
      while (count() < maxRows && idle < 3) {
        let fresh = 0;
        if (wide) {
          const n = wide.body.size;
          if (!(await sweep())) cut = true;
          fresh = wide.body.size - n;
          if (cut) break;
        } else {
          if (!columns || d.columns.length > columns.length) columns = d.columns;
          if (numAttr === undefined && d.rows.length) numAttr = pickNum(d.els || []);
          const texts = d.rows.map((r) => r.join("\u0001"));
          const ctx = placeRows(d.els || [], texts);
          d.rows.forEach((r, i) => {
            if (rows.length >= maxRows) return;
            const k = keyOf(d.els?.[i], texts[i], ctx);
            if (known.has(k)) return;
            known.add(k);
            rows.push({ o: Object.fromEntries(d.columns.map((c, j) => [c, r[j]])), n: k[0] === "n" ? Number(k.slice(1)) : NaN });
            fresh++;
          });
          for (const g of d.els || []) noteNums(g?.[0]);
          gone = new WeakSet();
        }
        if (ended || count() >= maxRows) break;
        // Three reads at the bottom with nothing new: content there keeps
        // changing (a banner, a clock) without adding rows.
        stale = wasBottom && !fresh ? stale + 1 : 0;
        if (stale >= 3) break;
        if (late()) { cut = true; break; }
        // At the bottom, and the list says its last row is in: done.
        if (atBottom() && complete()) break;
        // Nothing awaited since the read, so lastRow sees the rows just read.
        const before = box.scrollTop, height = box.scrollHeight, mark = probe(), last = lastRow();
        // A list showing fewer row elements than rows read so far draws only
        // the rows near the screen.
        const windowed = reused || count() > rowEls(el, kind).length + 1;
        let next = last ? last.top : before + box.clientHeight;
        // The list's end is on screen: go to the end, where more may load.
        if (last && last.bottom < before + box.clientHeight - 2) next = box.scrollHeight;
        go(Math.max(next, before + 40));
        // Wait for the list to draw or load. Partway down, at most 1.5 s. At
        // the bottom, where a list that loads more adds rows, at least 1.5 s
        // and 2.5 times the longest it took before (up to 6 s); a list that
        // draws only the rows near the screen ends once nothing in it has
        // changed for 300 ms, since one that loads more shows that it does.
        const bottom = atBottom(), w0 = Date.now();
        const wait = bottom ? Math.min(6000, Math.max(1500, loadMs * 2.5)) : 1500;
        let changed = false;
        while (!changed && Date.now() - w0 < wait) {
          await sleep(bottom ? 50 : 80);
          noteGone(watch.takeRecords());
          // Partway down, the list redrew and went quiet: drawn, even when
          // its rows read the same as before.
          changed = probe() !== mark || box.scrollHeight > height || (!bottom && lastMut > w0 && Date.now() - lastMut >= 100);
          if (!changed && bottom && windowed && Date.now() - Math.max(w0, lastMut) >= 300) break;
        }
        if (changed && bottom && box.scrollHeight > height) loadMs = Math.max(loadMs, Date.now() - w0);
        if (!wide) d = read();
        // Still at the bottom after the wait: content that shrank can leave
        // the scroller there for a moment before the list draws again.
        if (bottom && !changed && atBottom()) ended = true;
        wasBottom = bottom;
        idle = fresh || changed ? 0 : idle + (box.scrollTop === before ? 2 : 1);
      }
    } finally {
      watch.disconnect();
      if (side) side.scrollLeft = side0;
      if (scrolls.get(String(ref)) === job) scrolls.delete(String(ref));
    }
    const done = { kind, name: tableName(el), url: location.href, scrolled: true, ...(count() >= maxRows && { capped: true }), ...(cut && { cut: Math.max(1, Math.round((Date.now() - t0) / 1000)) }) };
    if (wide) return { ...wideResult(), ...done };
    if (rows.every((r) => Number.isFinite(r.n))) rows.sort((a, b) => a.n - b.n);
    const out = rows.slice(0, maxRows).map(({ o }) => columns.map((c) => o[c] ?? ""));
    return { columns, rows: out, total: rows.length, ...done, ...cols(d) };
  }

  // ---- uploads
  // The background delivers the files (debugger or page world); this side
  // says what the element is and marks it so page-world code can find it.
  // The mark is a data attribute that lives only for the length of the call.
  const isFileInput = (el) => el?.tagName === "INPUT" && (el.type || "").toLowerCase() === "file";

  function fileInputFor(el) {
    if (isFileInput(el)) return el;
    if (el.tagName === "LABEL" && isFileInput(el.control)) return el.control;
    const lab = el.closest?.("label");
    if (lab && isFileInput(lab.control)) return lab.control;
    // A drop area or button with its input inside, unless it is a big
    // container holding several.
    const inner = el.querySelectorAll?.('input[type="file" i]') || [];
    if (inner.length === 1) return inner[0];
    // An invisible input laid over a styled button.
    const r = el.getBoundingClientRect();
    const over = el.ownerDocument.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find(isFileInput);
    return over || null;
  }

  const isTextTarget = (el) => el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|email|url|)$/i.test(el.type || "")) || ["textbox", "searchbox"].includes(el.getAttribute("role"));
  const isClickable = (el) => !!el.closest?.(CLICKABLE) || getComputedStyle(el).cursor === "pointer";

  async function uploadTarget({ ref, via }) {
    const el = byRef(ref);
    await reveal(el);
    const input = via && via !== "input" ? null : fileInputFor(el);
    let kind;
    if (via === "input" && !input) throw new Error(`${label(el)} has no file input. Try without via, or use via "picker" if it opens a file dialog.`);
    if (via) kind = via === "input" ? "input" : via === "picker" ? "click" : via;
    else if (input) kind = "input";
    else if (isTextTarget(el)) kind = "paste";
    else if (isClickable(el)) kind = "click";
    else kind = "other";
    const target = kind === "input" ? input : el;
    const marker = Math.random().toString(36).slice(2, 10);
    target.setAttribute("data-tether-mark", marker);
    const pt = await locate({ ref, verb: kind === "click" || kind === "other" ? "Clicked" : "Used" }).catch(() => ({ x: 0, y: 0 }));
    return { kind, marker, x: pt.x, y: pt.y, what: label(el), input: input && { multiple: input.multiple, accept: input.accept || "", what: label(input) } };
  }

  function uploadDone({ marker, note }) {
    const walk = (root) => {
      for (const el of root.querySelectorAll(`[data-tether-mark="${marker}"]`)) el.removeAttribute("data-tether-mark");
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        if (el.tagName === "IFRAME") { try { if (el.contentDocument) walk(el.contentDocument); } catch {} }
      }
    };
    if (marker) walk(document);
    if (note) setActivity(note);
    return {};
  }

  // When nothing took the files: where they could go instead.
  const DROPPY = /\b(drag|drop|upload|browse|attach|choose (a )?files?|select (a )?files?|add (a )?files?|import)\b/i;
  function uploadHints() {
    const inputs = [];
    const areas = [];
    for (const root of allRoots()) {
      for (const el of root.querySelectorAll('input[type="file" i]')) inputs.push(`file input ${q(nameOf(el))} [${refFor(el)}]`);
      for (const el of root.querySelectorAll('button, [role="button"], a, label, div, section')) {
        if (areas.length >= 8 || el === pillHost) continue;
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(" ") + " " + (el.getAttribute("aria-label") || "");
        const r = el.getBoundingClientRect();
        if (r.width && r.height && DROPPY.test(own)) areas.push(`${label(el)} [${refFor(el)}]`);
      }
    }
    return { inputs: inputs.slice(0, 8), areas };
  }

  // ---- drag (moving a card, reordering a list, a slider)
  // Points for the background to drag between, in this frame's viewport plus
  // the offset of same-origin frames, like locate. Both ends get a mark so the
  // page-world fallback can find them.
  function frameShift(el) {
    let x = 0, y = 0;
    let win = el.ownerDocument.defaultView;
    while (win && win !== window && win.frameElement) {
      const fr = win.frameElement.getBoundingClientRect();
      x += fr.left;
      y += fr.top;
      win = win.parent;
    }
    return { x, y };
  }

  // A drag end is a ref, or visible text for things the outline gives no ref
  // (a column's heading, a folder's name): the smallest visible element whose
  // text is exactly that, or else contains it.
  const isRef = (s) => /^\[?(f\d+\.)?e\d+\]?$/.test(String(s));
  function byText(text) {
    const want = flat(text);
    let exact = null, partial = null;
    const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
    for (const root of allRoots()) {
      for (const el of root.querySelectorAll("body *")) {
        if (el === pillHost || SKIP.has(el.tagName)) continue;
        const t = flat(el.innerText || el.getAttribute("aria-label") || "");
        if (!t || t.length > want.length * 4 + 40) continue;
        const a = area(el);
        if (!a) continue;
        if (t === want) { if (!exact || a < area(exact)) exact = el; }
        else if (t.includes(want) && (!partial || a < area(partial))) partial = el;
      }
    }
    const el = exact || partial;
    if (!el) throw new Error(`Nothing on the page says “${text}”. Pass a ref from the snapshot, or the exact visible text of the element.`);
    return el;
  }
  const dragEnd = (s) => (isRef(s) ? byRef(s) : byText(s));

  async function dragPoints({ from, to, position }) {
    const a = dragEnd(from), b = dragEnd(to);
    if (a === b) throw new Error("from and to are the same element.");
    a.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    // Keep both ends on screen when they fit; otherwise the page has to scroll
    // while dragging, which most drag libraries do by themselves near the edge.
    let rb = b.getBoundingClientRect();
    if (rb.bottom > innerHeight || rb.top < 0) {
      const ra = a.getBoundingClientRect();
      const mid = (Math.min(ra.top, rb.top) + Math.max(ra.bottom, rb.bottom)) / 2;
      scrollBy({ top: mid - innerHeight / 2, behavior: "instant" });
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const ra = a.getBoundingClientRect();
    rb = b.getBoundingClientRect();
    const sa = frameShift(a), sb = frameShift(b);
    const x1 = ra.left + ra.width / 2 + sa.x, y1 = ra.top + ra.height / 2 + sa.y;
    // before / after: the top or bottom quarter of the target (left or right
    // quarter when the target is wider than it is tall and sits in a row).
    const sib = b.nextElementSibling || b.previousElementSibling;
    const rs = sib?.getBoundingClientRect();
    const row = !!position && !!rs && Math.abs(rs.top - rb.top) < rb.height / 2 && Math.abs(rs.left - rb.left) > rb.width / 2;
    let x2 = rb.left + rb.width / 2, y2 = rb.top + rb.height / 2;
    if (position === "before") row ? (x2 = rb.left + rb.width * 0.2) : (y2 = rb.top + rb.height * 0.2);
    if (position === "after") row ? (x2 = rb.left + rb.width * 0.8) : (y2 = rb.top + rb.height * 0.8);
    x2 += sb.x; y2 += sb.y;
    const marker = Math.random().toString(36).slice(2, 10);
    a.setAttribute("data-tether-mark", marker + "-from");
    b.setAttribute("data-tether-mark", marker + "-to");
    await moveCursorTo(Math.round(x1), Math.round(y1));
    const note = `Dragged ${label(a)} ${position === "before" ? "to just before" : position === "after" ? "to just after" : "onto"} ${label(b)}`;
    setActivity(note);
    return { x1, y1, x2, y2, marker, note };
  }

  function dragDone({ marker, toX, toY }) {
    for (const root of allRoots()) for (const el of root.querySelectorAll(`[data-tether-mark^="${marker}-"]`)) el.removeAttribute("data-tether-mark");
    if (toX != null) moveCursorTo(Math.round(toX), Math.round(toY));
    return {};
  }

  function readText({ ref, maxChars = 20000 }) {
    const el = ref ? byRef(ref) : document.body;
    let t = (el.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    if (t.length > maxChars) t = t.slice(0, maxChars) + `\n… (${t.length - maxChars} more characters)`;
    return { text: t || "(no visible text)" };
  }

  // ------------------------------------------------------------ pill + highlight

  let pillHost, pillRoot, pillText, pillSub, hl;
  let agents = [];
  let lastActivity = "";

  function ensurePill() {
    if (!IS_TOP || pillHost?.isConnected) return;
    // A pill left by this script's previous copy (the extension was reloaded) goes first.
    for (const old of document.querySelectorAll("[data-tether-pill]")) old.remove();
    pillHost = document.createElement("div");
    pillHost.setAttribute("data-tether-pill", "");
    pillHost.style.cssText = "all:initial;position:fixed;inset:auto 16px 16px auto;z-index:2147483647;";
    pillRoot = pillHost.attachShadow({ mode: "closed" });
    pillRoot.innerHTML = `
      <style>
        :host { all: initial; }
        /* The status panel behaves like Bencho's dynamic island: one spring
           carries its size and corners between states, the words crossfade
           through a small blur, and it nudges when something new happens.
           The shape (.pill) and the content (.in) are separate: while the
           shape springs, the content is already laid out at its final size
           and the shape clips it, so nothing reflows or wraps mid-move. */
        .pill {
          cursor: grab; user-select: none; touch-action: none;
          display: flex; justify-content: flex-end; align-items: flex-start;
          background: #1a1a1a; color: #fffbf0;
          border-radius: 999px;
          box-shadow: 0 0 0 1px rgb(255 251 240 / .12);
          font: 400 12.5px/1.35 Inter, system-ui, "Segoe UI Variable Text", "Segoe UI", -apple-system, sans-serif;
          -webkit-font-smoothing: antialiased;
          transform-origin: 100% 100%;
        }
        .in { flex: none; display: flex; align-items: center; gap: 10px; max-width: 360px; padding: 7px 7px 7px 14px; box-sizing: border-box; }
        .dot { position: relative; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #d4af37; }
        .dot.rec { background: #e0806b; }
        .lines { min-width: 0; }
        .t { font-weight: 600; letter-spacing: -0.005em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .s { color: #a9a6a0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .s:empty { display: none; }
        .pill.ask { border-radius: 22px; }
        .pill.ask .in { max-width: 400px; align-items: flex-start; padding: 12px 10px 12px 16px; }
        .pill.ask .s { white-space: normal; color: #fffbf0; margin-top: 3px; }
        .pill.ask .dot { margin-top: 5px; }
        .pill.ask button.act { background: #d4af37; color: #1a1a1a; font-weight: 600; }
        .pill.ask button.act:hover { background: #e0bf55; }
        button[hidden] { display: none; }
        .pill.off { display: none; }
        .pill:active { cursor: grabbing; }
        .btns { flex: none; display: flex; gap: 6px; margin-left: 2px; }
        button {
          flex: none; padding: 6px 12px; min-width: 52px; white-space: nowrap;
          background: #2d2d2d; color: #fffbf0; border: 0; border-radius: 999px;
          font: inherit; font-weight: 500; cursor: pointer;
          transition: background-color .15s, scale .2s cubic-bezier(.28, 1.4, .36, 1);
        }
        button:hover { background: #363636; }
        button:active { scale: .94; transition-duration: .15s, .09s; }
        button:focus-visible { outline: 2px solid #d4af37; outline-offset: 1px; }
        .hl {
          position: fixed; pointer-events: none; border-radius: 10px;
          box-shadow: 0 0 0 2px #d4af37; opacity: 0;
          transition: opacity .6s cubic-bezier(.22, 1, .36, 1);
        }
        .hl.on { opacity: 1; transition: none; }
        .hl.hold { opacity: 1; box-shadow: 0 0 0 2px #d4af37, 0 0 0 6px rgb(212 175 55 / .22); transition: opacity .2s; }
        .pill.ask button.deny { background: #2d2d2d; }
        .pill.confirm .btns { flex-direction: row-reverse; align-self: center; }
        .pill.confirm .in { max-width: min(440px, calc(100vw - 24px)); flex-wrap: wrap; justify-content: flex-end; }
        /* Three buttons (Deny, Always here, Allow) need more room than two. */
        .pill.confirm.three .in { max-width: min(580px, calc(100vw - 24px)); }
        .pill.ask .t { white-space: normal; text-wrap: pretty; }
        .pill.confirm .lines { flex: 1 1 250px; min-width: min(250px, 100%); }
        .pill.ask .why { color: #a9a6a0; }
        .cur { position: fixed; left: 0; top: 0; pointer-events: none; opacity: 0; z-index: 2; will-change: transform; transition: opacity .2s; }
        .cur.on { opacity: 1; }
        .cur .body { transform-origin: 2px 2px; transition: scale .5s cubic-bezier(.28, 1.4, .36, 1); }
        .cur:not(.on) .body { scale: .5; }
        .cur svg { display: block; filter: drop-shadow(0 2px 4px rgb(0 0 0 / .4)); }
        .cur .name {
          position: absolute; left: 12px; top: 17px; padding: 3px 9px; border-radius: 999px;
          background: #d4af37; color: #1a1a1a; white-space: nowrap;
          font: 600 11.5px/1.4 Inter, system-ui, "Segoe UI Variable Text", "Segoe UI", sans-serif;
        }
        .ripple {
          position: fixed; width: 30px; height: 30px; margin: -15px 0 0 -15px; border-radius: 50%;
          box-shadow: 0 0 0 2px #d4af37; pointer-events: none; z-index: 1;
          animation: tether-ripple .55s cubic-bezier(.22, 1, .36, 1) forwards;
        }
        @keyframes tether-ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .hl, .pill, button, .cur .body { transition: none; } .ripple { animation-duration: .01s; } }
      </style>
      <div class="hl"></div>
      <div class="cur" aria-hidden="true">
        <div class="body">
          <svg width="18" height="22" viewBox="0 0 18 22"><path d="M1.5 1.5 L1.5 17.5 L5.8 13.6 L8.9 20.5 L11.8 19.2 L8.8 12.5 L14.6 12.5 Z" fill="#d4af37" stroke="#1a1a1a" stroke-width="1.4" stroke-linejoin="round"/></svg>
          <span class="name"></span>
        </div>
      </div>
      <div class="pill" role="status">
        <div class="in">
          <span class="dot" aria-hidden="true"></span>
          <div class="lines"><div class="t"></div><div class="s"></div></div>
          <div class="btns">
            <button type="button" class="act" hidden></button>
            <button type="button" class="always" hidden title="Allow uploads on this site from now on, without asking">Always here</button>
            <button type="button" class="stop" title="Stop sharing and recording this tab">Stop</button>
          </div>
        </div>
      </div>`;
    pillText = pillRoot.querySelector(".t");
    pillSub = pillRoot.querySelector(".s");
    hl = pillRoot.querySelector(".hl");
    const ring = (name, opts) => api.runtime.sendMessage({ type: "ring", name, opts }).catch(() => {});
    // While the agent is asking to do something, the two buttons are Deny and
    // Allow. Only a real click counts, so nothing on the page can answer.
    pillRoot.querySelector("button.stop").addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      if (confirm) { ring("hush"); api.runtime.sendMessage({ type: "confirmAnswer", id: confirm.id, allow: false }); return; }
      ring("hush");
      api.runtime.sendMessage({ type: "stop" });
    });
    pillRoot.querySelector("button.always").addEventListener("click", (e) => {
      if (!e.isTrusted || !confirm) return;
      ring("paid");
      api.runtime.sendMessage({ type: "confirmAnswer", id: confirm.id, allow: true, always: true });
    });
    makeDraggable(pillRoot.querySelector(".pill"));
    pillRoot.querySelector(".pill").title = "Drag to move. Double-click to put it back in the corner.";
    // Pause, Resume, or Done when the agent asked for help.
    pillRoot.querySelector("button.act").addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      if (confirm) { ring("paid"); api.runtime.sendMessage({ type: "confirmAnswer", id: confirm.id, allow: true }); return; }
      ring(!paused ? "drape" : paused.by === "agent" ? "paid" : "float");
      api.runtime.sendMessage({ type: paused ? "resume" : "pause" });
    });
    (document.body || document.documentElement).appendChild(pillHost);
    placePill();
    renderPill();
  }

  let shared = false;
  let recording = false;
  let paused = null; // { by: "user" | "agent", agent, message }
  let confirm = null; // { id, agent, action, reason } while the agent waits for Allow or Deny
  let mode = "full"; // "read" when the user shared this tab read only

  const ISLAND = "linear(0, 0.046, 0.137, 0.252, 0.377, 0.501, 0.616, 0.717, 0.804, 0.874, 0.93, 0.976, 1.005, 1.024, 1.035, 1.04, 1.041, 1.04, 1.036, 1.031, 1.026, 1.02, 1.015, 1.011, 1.008, 1.005, 1.003, 1.001, 1, 0.999, 0.999, 0.998, 0.998, 0.998, 0.999, 0.999, 0.999, 0.999, 0.999, 1, 1)";
  const POP = "linear(0, 0.096, 0.292, 0.534, 0.774, 0.977, 1.137, 1.22, 1.248, 1.233, 1.188, 1.13, 1.064, 1.012, 0.973, 0.949, 0.939, 0.941, 0.951, 0.966, 0.981, 0.994, 1.005, 1.012, 1.015, 1.015, 1.013, 1.009, 1.006, 1.002, 0.999, 0.997, 0.996, 0.996, 0.997, 0.998, 0.998, 0.999, 1, 1.001, 1)";
  let pillWords = "";

  function renderPill() {
    if (!pillText) return;
    const act = pillRoot.querySelector("button.act");
    const pill = pillRoot.querySelector(".pill");
    const before = pill.classList.contains("off") || !pill.getClientRects().length ? null : pill.getBoundingClientRect();
    const beforeRadius = getComputedStyle(pill).borderTopLeftRadius;
    const wasAsk = pill.classList.contains("ask");
    const stop = pillRoot.querySelector("button.stop");
    const asking = !!(shared && confirm);
    pill.classList.toggle("off", !showPill && !(shared && (paused?.by === "agent" || confirm)));
    pill.classList.toggle("ask", asking || !!(paused && paused.by === "agent"));
    pill.classList.toggle("confirm", asking);
    pill.setAttribute("role", asking ? "alertdialog" : "status");
    act.hidden = !shared || (mode === "read" && !paused && !asking);
    pillRoot.querySelector("button.always").hidden = !(asking && confirm.kind === "upload");
    pill.classList.toggle("three", asking && confirm.kind === "upload");
    stop.textContent = asking ? "Deny" : "Stop";
    stop.title = asking ? "Don't let the agent do this" : "Stop sharing and recording this tab";
    stop.classList.toggle("deny", asking);
    if (asking) {
      pillText.textContent = `${confirm.agent || "Your agent"} wants to ${confirm.action}`;
      pillSub.textContent = "Nothing happens until you choose.";
      act.textContent = "Allow";
      act.title = "Let the agent go ahead";
    } else if (shared && paused?.by === "agent") {
      pillText.textContent = `${paused.agent || "Your agent"} needs you`;
      pillSub.textContent = paused.message || "Take care of this page, then press Done.";
      act.textContent = "Done";
      act.title = "Hand the tab back to the agent";
    } else if (shared && paused) {
      pillText.textContent = "Paused";
      pillSub.textContent = `${agents.length ? agents.join(" and ") : "The agent"} will wait until you resume`;
      act.textContent = "Resume";
      act.title = "Let the agent continue";
    } else if (shared) {
      const how = mode === "read" ? "Read only" : "Shared";
      pillText.textContent = (agents.length ? `${how} with ${agents.join(" and ")}` : `${how}, waiting for an agent`) + (recording ? " · recording" : "");
      pillSub.textContent = lastActivity;
      act.textContent = "Pause";
      act.title = "Hold the agent while you do something here";
    } else {
      pillText.textContent = "Recording this visit";
      pillSub.textContent = "Clicks, typing and page structure, for your agent";
    }
    pillRoot.querySelector(".dot").classList.toggle("rec", recording && !shared);

    const words = `${pillText.textContent}\n${pillSub.textContent}\n${act.textContent}`;
    const changed = words !== pillWords;
    pillWords = words;
    if (reduceMotion() || pill.classList.contains("off")) return;
    if (!before) {
      // Arriving: it grows out of its corner.
      pill.animate([{ opacity: 0, scale: 0.6, filter: "blur(6px)" }, { opacity: 1, scale: 1, filter: "blur(0)" }], { duration: 540, easing: ISLAND });
      return;
    }
    if (!changed) return;
    const after = pill.getBoundingClientRect();
    const inner = pill.querySelector(".in");
    const lines = pill.querySelector(".lines");
    if (Math.abs(after.width - before.width) > 1 || Math.abs(after.height - before.height) > 1 || wasAsk !== pill.classList.contains("ask")) {
      // The content holds its final layout; the shape springs around it.
      const afterRadius = getComputedStyle(pill).borderTopLeftRadius;
      inner.style.width = `${after.width}px`;
      inner.style.height = `${after.height}px`;
      const run = pill.animate(
        [
          { width: `${before.width}px`, height: `${before.height}px`, borderRadius: beforeRadius, overflow: "hidden" },
          { width: `${after.width}px`, height: `${after.height}px`, borderRadius: afterRadius, overflow: "hidden" },
        ],
        { duration: 540, easing: ISLAND }
      );
      inner.animate([{ opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0)" }], { duration: 300, delay: 40, easing: "ease-out", fill: "backwards" });
      run.finished.then(() => { inner.style.width = ""; inner.style.height = ""; }, () => {});
    } else {
      // Same size, new words: they rise in and the island gives a small nudge.
      lines.animate([{ opacity: 0, transform: "translateY(5px)", filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: 320, easing: "cubic-bezier(.22, 1, .36, 1)" });
      pill.animate([{ scale: 1 }, { scale: 1.035 }, { scale: 1 }], { duration: 420, easing: POP });
    }
  }

  function setActivity(text) {
    lastActivity = text;
    renderPill();
  }

  function flash(el) {
    if (!IS_TOP) return;
    ensurePill();
    const r = el.getBoundingClientRect();
    Object.assign(hl.style, { left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px" });
    hl.classList.add("on");
    requestAnimationFrame(() => requestAnimationFrame(() => hl.classList.remove("on")));
  }

  function updatePill() {
    if (shared || recording) {
      ensurePill();
      renderPill();
    } else {
      pillHost?.remove();
      pillHost = null;
      pillText = null;
    }
  }

  // ------------------------------------------------------------ recorder
  // Records what the user does (not video): clicks, typing, choices, submits,
  // shortcut keys, and the page outline when it changes. Sensitive fields are
  // masked. Events go to the background, which files them per site.

  const rec = { values: true, queue: [], flushTimer: null, obs: null, mut: 0, snapTimer: null, lastHash: "" };
  const SENSITIVE = /pass|card|cvv|cvc|csc|otp|\bpin\b|ssn|secret|token|iban|account.?num|security.?code/i;

  function isSensitive(el) {
    const ty = (el.type || "").toLowerCase();
    if (ty === "password") return true;
    if (/cc-|one-time-code|password/.test(el.getAttribute?.("autocomplete") || "")) return true;
    const hay = [el.name, el.id, el.getAttribute?.("aria-label"), el.getAttribute?.("placeholder"), el.labels?.[0]?.innerText].filter(Boolean).join(" ");
    return SENSITIVE.test(hay);
  }

  function uniqueIn(root, sel) {
    try { return root.querySelectorAll(sel).length === 1; } catch { return false; }
  }

  const stableId = (id) => id && id.length < 60 && !/\d{3,}|^[a-f0-9-]{10,}$|:|^ember|^react|^radix|^headlessui|^mui-/i.test(id);
  const attrSel = (tag, a, v) => `${tag}[${a}="${v.replace(/["\\]/g, "\\$&")}"]`;

  function selectorFor(el) {
    const root = el.getRootNode().querySelectorAll ? el.getRootNode() : document;
    const tag = el.tagName.toLowerCase();
    if (stableId(el.id) && uniqueIn(root, "#" + CSS.escape(el.id))) return "#" + CSS.escape(el.id);
    for (const a of ["data-testid", "data-test", "data-qa", "data-cy", "name", "aria-label", "title", "placeholder", "href"]) {
      const v = el.getAttribute(a);
      if (v && v.length < 100 && !v.startsWith("javascript:")) {
        const s = attrSel(tag, a, v);
        if (uniqueIn(root, s)) return s;
      }
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 6) {
      if (cur !== el && stableId(cur.id)) { parts.unshift("#" + CSS.escape(cur.id)); break; }
      let part = cur.tagName.toLowerCase();
      const sibs = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName) : [];
      if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      parts.unshift(part);
      if (uniqueIn(root, parts.join(" > "))) break;
      cur = cur.parentElement;
    }
    return parts.join(" > ");
  }

  function contextOf(el) {
    const box = el.closest("form,dialog,[role=dialog],fieldset,section,article,nav,aside,header,footer,li,tr,[role=row],[role=listitem],[role=menu]");
    if (!box) return "";
    const label = box.getAttribute("aria-label") || box.querySelector("h1,h2,h3,h4,legend,[role=heading]")?.innerText || (box.tagName === "TR" ? box.cells?.[0]?.innerText : "");
    return clip(label || "", 60);
  }

  function describeTarget(el) {
    const r = el.getBoundingClientRect();
    // A form's text is all of its fields; name it by its label or heading instead.
    const name = el.tagName === "FORM" ? el.getAttribute("aria-label") || el.getAttribute("name") || el.querySelector("h1,h2,h3,legend")?.innerText || contextOf(el) || el.id || "" : nameOf(el);
    const d = { role: role(el) || el.getAttribute("role") || el.tagName.toLowerCase(), name: clip(name, 80), tag: el.tagName.toLowerCase(), selector: selectorFor(el) };
    const href = el.getAttribute("href");
    if (href && !href.startsWith("javascript:")) d.href = clip(href, 200);
    const ctx = contextOf(el);
    if (ctx) d.context = ctx;
    // Inside a shadow root the selector is only unique within that root, so
    // the hosts on the way down are kept too, outermost first.
    const scope = [];
    for (let r = el.getRootNode(); r instanceof ShadowRoot; r = r.host.getRootNode()) scope.unshift(selectorFor(r.host));
    if (scope.length) d.scope = scope;
    d.rect = [Math.round(r.left + scrollX), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)];
    return d;
  }

  const ACTIONABLE = "a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[onclick],[contenteditable=''],[contenteditable=true]";

  function fromPill(e) {
    return pillHost && e.composedPath().includes(pillHost);
  }

  function push(ev) {
    if (!recording) return;
    rec.queue.push({ ...ev, t: Date.now(), url: location.href });
    clearTimeout(rec.flushTimer);
    rec.flushTimer = setTimeout(flushRec, rec.queue.length > 50 ? 0 : 800);
  }

  function flushRec() {
    if (!rec.queue.length) return;
    const events = rec.queue.splice(0);
    try { api.runtime.sendMessage({ type: "rec", events }).catch?.(() => {}); } catch {}
  }

  function onClick(e) {
    if (fromPill(e) || !e.isTrusted) return;
    const t = e.composedPath()[0];
    const el = (t.nodeType === 1 ? t : t.parentElement)?.closest(ACTIONABLE) || (t.nodeType === 1 ? t : t.parentElement);
    if (!el) return;
    if (el.tagName === "INPUT" && /^(checkbox|radio|text|email|search|password|number|tel|url)$/.test(el.type)) return; // change covers these
    push({ kind: "click", target: describeTarget(el) });
    expectChange();
  }

  function onChange(e) {
    if (fromPill(e)) return;
    const el = e.composedPath()[0];
    if (!el || el.nodeType !== 1) return;
    const ty = (el.type || "").toLowerCase();
    if (ty === "checkbox" || ty === "radio") return push({ kind: "toggle", target: describeTarget(el), value: el.checked });
    if (el.tagName === "SELECT") return push({ kind: "select", target: describeTarget(el), value: [...el.selectedOptions].map((o) => o.text.trim()).join(", ") });
    if (ty === "file") return push({ kind: "input", target: describeTarget(el), value: [...(el.files || [])].map((f) => f.name).join(", ") });
    if ("value" in el) push({ kind: "input", target: describeTarget(el), value: !rec.values ? undefined : isSensitive(el) ? "(hidden)" : clip(el.value, 500) });
  }

  function onFocusOut(e) {
    const el = e.composedPath()[0];
    if (el?.nodeType === 1 && el.isContentEditable && !el.parentElement?.isContentEditable) {
      push({ kind: "input", target: describeTarget(el), value: rec.values ? clip(el.innerText, 500) : undefined });
    }
  }

  function onSubmit(e) {
    const form = e.composedPath()[0];
    if (form?.tagName === "FORM") push({ kind: "submit", target: describeTarget(form) });
    expectChange();
  }

  function onKey(e) {
    if (!e.isTrusted || fromPill(e)) return;
    const special = ["Enter", "Escape"].includes(e.key);
    const combo = (e.ctrlKey || e.metaKey || e.altKey) && e.key.length === 1;
    if (!special && !combo) return;
    const mods = [e.ctrlKey && "Control", e.metaKey && "Meta", e.altKey && "Alt", e.shiftKey && combo && "Shift"].filter(Boolean);
    const el = e.composedPath()[0];
    push({ kind: "key", key: [...mods, e.key].join("+"), target: el?.nodeType === 1 && el !== document.body ? describeTarget(el) : undefined });
    if (e.key === "Enter") expectChange();
  }

  function hashText(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return String(h);
  }

  function recordPage() {
    if (!recording || !document.body) return;
    rec.mut = 0;
    const { text } = snapshot({ maxLines: 800 });
    const outline = text.replace(/^Scroll: .*$/m, "");
    const h = hashText(outline);
    if (h === rec.lastHash) return;
    rec.lastHash = h;
    push({ kind: "page", title: document.title, outline });
  }

  // After an action, look again once the page has had time to react.
  function expectChange() {
    clearTimeout(rec.snapTimer);
    rec.snapTimer = setTimeout(() => { rec.snapTimer = null; if (rec.mut > 15) recordPage(); }, 1200);
  }

  function startRecording(opts = {}) {
    rec.values = opts.values !== false;
    if (recording) return;
    recording = true;
    for (const [t, fn] of [["click", onClick], ["change", onChange], ["submit", onSubmit], ["keydown", onKey], ["focusout", onFocusOut]]) document.addEventListener(t, fn, true);
    addEventListener("pagehide", flushRec);
    document.addEventListener("visibilitychange", flushRec);
    rec.obs = new MutationObserver((list) => {
      for (const m of list) if (!pillHost || !pillHost.contains(m.target)) rec.mut++;
      // Big changes without a click (live updates, lazy loading) still get captured, at most every 3s.
      if (rec.mut > 300 && !rec.snapTimer) rec.snapTimer = setTimeout(() => { rec.snapTimer = null; recordPage(); }, 3000);
    });
    if (document.body) rec.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    push({ kind: "nav", title: document.title, referrer: document.referrer || undefined });
    if (document.readyState === "complete") setTimeout(recordPage, 300);
    else addEventListener("load", () => setTimeout(recordPage, 300), { once: true });
    updatePill();
  }

  function stopRecording() {
    if (!recording) return;
    flushRec();
    recording = false;
    for (const [t, fn] of [["click", onClick], ["change", onChange], ["submit", onSubmit], ["keydown", onKey], ["focusout", onFocusOut]]) document.removeEventListener(t, fn, true);
    rec.obs?.disconnect();
    clearTimeout(rec.snapTimer);
    rec.snapTimer = null;
    updatePill();
  }

  // ------------------------------------------------------------ media
  // Images, video, audio, canvases and CSS background images on the page.
  // blob: URLs are read here, where the page's origin can still fetch them,
  // and handed over in chunks.

  function listMedia({ limit = 300 } = {}) {
    const items = [];
    const seen = new Set();
    const add = (o) => {
      const key = o.kind + (o.url || o.ref);
      if (items.length >= limit || seen.has(key)) return;
      seen.add(key);
      items.push(o);
    };
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    for (const v of document.querySelectorAll("video, audio")) {
      const url = v.currentSrc || v.src || "";
      add({
        kind: v.tagName.toLowerCase(), url, ref: refFor(v),
        sources: [...v.querySelectorAll("source")].map((x) => x.src).filter(Boolean),
        duration: Number.isFinite(v.duration) ? Math.round(v.duration) : null,
        time: Math.round(v.currentTime || 0), paused: v.paused,
        w: v.videoWidth || undefined, h: v.videoHeight || undefined,
        streamed: url.startsWith("blob:") || !!v.srcObject, visible: vis(v),
        name: clip(nameOf(v) || v.title || "", 80),
      });
    }
    for (const img of document.images) {
      const url = img.currentSrc || img.src;
      if (!url) continue;
      add({ kind: "image", url, ref: refFor(img), alt: clip(img.alt || "", 80), w: img.naturalWidth, h: img.naturalHeight, visible: vis(img) });
    }
    for (const c of document.querySelectorAll("canvas")) {
      if (c.width * c.height < 4096) continue;
      add({ kind: "canvas", ref: refFor(c), w: c.width, h: c.height, visible: vis(c) });
    }
    let n = 0;
    for (const el of document.querySelectorAll("body *")) {
      if (++n > 4000 || items.length >= limit) break;
      const bg = getComputedStyle(el).backgroundImage;
      if (!bg || bg === "none" || !bg.includes("url(")) continue;
      for (const m of bg.matchAll(/url\(["']?(.*?)["']?\)/g)) {
        if (m[1].startsWith("data:image/svg")) continue;
        try { add({ kind: "background", url: new URL(m[1], location.href).href, ref: refFor(el), visible: vis(el) }); } catch {}
      }
    }
    return { items };
  }

  const blobCache = new Map(); // url -> { buf, type }

  async function mediaRead({ url, ref, offset = 0, size = 4 * 1024 * 1024 }) {
    let entry = blobCache.get(url || ref);
    if (!entry) {
      if (ref && !url) {
        const el = byRef(ref);
        if (el.tagName !== "CANVAS") throw new Error(`${label(el)} has no file to save.`);
        let dataUrl;
        try { dataUrl = el.toDataURL("image/png"); } catch { throw new Error("This canvas shows content from another site, so the browser won't let it be read. Use screenshot instead."); }
        const bin = atob(dataUrl.split(",")[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        entry = { buf: bytes.buffer, type: "image/png" };
      } else {
        let res;
        try { res = await fetch(url); } catch {
          throw new Error("This blob can't be read. Video that streams through MediaSource has no single file behind it: save the stream (the .m3u8 or .mpd in list_media) instead.");
        }
        const blob = await res.blob();
        entry = { buf: await blob.arrayBuffer(), type: blob.type || res.headers.get("content-type") || "application/octet-stream" };
      }
      blobCache.set(url || ref, entry);
      setTimeout(() => blobCache.delete(url || ref), 120000);
    }
    const bytes = new Uint8Array(entry.buf, offset, Math.max(0, Math.min(size, entry.buf.byteLength - offset)));
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { total: entry.buf.byteLength, type: entry.type, data: btoa(bin) };
  }

  // The current frame of a video. Cross-origin video can't be read this way;
  // then the caller crops a screenshot instead.
  async function videoFrame({ ref }) {
    const v = byRef(ref);
    if (v.tagName !== "VIDEO") throw new Error(`${label(v)} is not a video.`);
    await reveal(v);
    const r = v.getBoundingClientRect();
    const viewport = { x: r.left, y: r.top, width: r.width, height: r.height, vw: innerWidth, vh: innerHeight };
    try {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      return { dataUrl: c.toDataURL("image/jpeg", 0.9), time: v.currentTime, viewport };
    } catch {
      return { blocked: true, time: v.currentTime, viewport };
    }
  }

  // ------------------------------------------------------------ element picker
  // The user points at something on the page and sends it to the agent with a
  // note. The agent gets the element's details and a cropped screenshot.

  let picker = null;

  function startPicker() {
    if (!IS_TOP || picker) return;
    const host = document.createElement("div");
    host.setAttribute("data-tether-pill", "");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .box { position: fixed; border-radius: 4px; box-shadow: 0 0 0 2px #d4af37, 0 0 0 9999px rgb(0 0 0 / .18); pointer-events: none; }
        .tag { position: fixed; padding: 3px 8px; border-radius: 6px; background: #232323; color: #fffbf0; font: 400 12px/1.3 system-ui, "Segoe UI", sans-serif; pointer-events: none; white-space: nowrap; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; }
        .hint { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); padding: 8px 12px; border-radius: 10px; background: #232323; color: #fffbf0; font: 400 12.5px/1.35 system-ui, "Segoe UI", sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / .28); pointer-events: none; }
        .panel { position: fixed; width: 320px; padding: 12px; border-radius: 12px; background: #232323; color: #fffbf0; box-shadow: 0 8px 24px rgb(0 0 0 / .3); border: 1px solid rgb(255 251 240 / .1); font: 400 13px/1.4 system-ui, "Segoe UI", sans-serif; pointer-events: auto; display: grid; gap: 10px; }
        .panel p { margin: 0; color: #a9a6a0; font-size: 12.5px; }
        textarea { width: 100%; box-sizing: border-box; min-height: 72px; resize: vertical; font: inherit; color: #fffbf0; background: #1a1a1a; border: 1px solid rgb(255 251 240 / .1); border-radius: 8px; padding: 8px 10px; }
        textarea:focus { outline: none; border-color: #d4af37; }
        .row { display: flex; gap: 8px; justify-content: flex-end; }
        button { font: inherit; border: 0; border-radius: 8px; padding: 7px 12px; cursor: pointer; background: #2d2d2d; color: #fffbf0; }
        button.primary { background: #d4af37; color: #1a1a1a; font-weight: 500; }
        button:focus-visible { outline: 2px solid #d4af37; outline-offset: 2px; }
      </style>
      <div class="box" hidden></div><div class="tag" hidden></div>
      <div class="hint">Click the part of the page you mean. Esc to cancel.</div>`;
    (document.body || document.documentElement).appendChild(host);
    const box = root.querySelector(".box"), tag = root.querySelector(".tag"), hint = root.querySelector(".hint");
    picker = { host, root, target: null, chosen: null };

    const show = (el) => {
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { left: r.left - 2 + "px", top: r.top - 2 + "px", width: r.width + 4 + "px", height: r.height + 4 + "px" });
      box.hidden = false;
      tag.textContent = label(el);
      tag.hidden = false;
      Object.assign(tag.style, { left: Math.max(8, r.left) + "px", top: (r.top > 32 ? r.top - 28 : r.bottom + 6) + "px" });
    };
    const under = (e) => {
      host.style.display = "none";
      const el = document.elementFromPoint(e.clientX, e.clientY);
      host.style.display = "";
      return el && el !== document.documentElement ? el : null;
    };
    const onMove = (e) => {
      if (picker.chosen) return;
      const el = under(e);
      if (el && el !== picker.target) { picker.target = el; show(el); }
    };
    const onClick = (e) => {
      if (picker.chosen || e.composedPath().includes(host)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = under(e);
      if (!el) return;
      picker.chosen = el;
      show(el);
      hint.remove();
      openPanel(el);
    };
    const onKey = (e) => { if (e.key === "Escape") stopPicker(); };
    const swallow = (e) => { if (!picker.chosen && !e.composedPath().includes(host)) { e.preventDefault(); e.stopPropagation(); } };
    picker.off = () => {
      removeEventListener("mousemove", onMove, true);
      removeEventListener("click", onClick, true);
      removeEventListener("keydown", onKey, true);
      for (const t of ["mousedown", "mouseup", "pointerdown", "pointerup"]) removeEventListener(t, swallow, true);
    };
    addEventListener("mousemove", onMove, true);
    addEventListener("click", onClick, true);
    addEventListener("keydown", onKey, true);
    for (const t of ["mousedown", "mouseup", "pointerdown", "pointerup"]) addEventListener(t, swallow, true);

    function openPanel(el) {
      const r = el.getBoundingClientRect();
      const panel = document.createElement("div");
      panel.className = "panel";
      panel.innerHTML = `<textarea placeholder="What about this? “Make this bigger”, “watch this price”, “why is this broken?”"></textarea>
        <p>Sends this element, its details and a screenshot to your agent, and shares the tab.</p>
        <div class="row"><button type="button" class="cancel">Cancel</button><button type="button" class="primary send">Send</button></div>`;
      const left = Math.min(Math.max(8, r.left), innerWidth - 336);
      const below = r.bottom + 12 + 190 < innerHeight;
      Object.assign(panel.style, { left: left + "px", top: (below ? r.bottom + 12 : Math.max(8, r.top - 202)) + "px" });
      root.appendChild(panel);
      const ta = panel.querySelector("textarea");
      ta.focus();
      panel.querySelector(".cancel").addEventListener("click", stopPicker);
      panel.querySelector(".send").addEventListener("click", async () => {
        const text = ta.value.trim();
        const rect = el.getBoundingClientRect();
        const element = {
          ...describeTarget(el),
          text: clip(el.innerText || "", 400),
          html: (el.outerHTML || "").slice(0, 4000),
          outline: snapshot({ root: el, maxLines: 80 }).text,
          viewport: { x: rect.left, y: rect.top, width: rect.width, height: rect.height, dpr: devicePixelRatio, vw: innerWidth, vh: innerHeight },
        };
        stopPicker();
        await new Promise((r2) => requestAnimationFrame(() => requestAnimationFrame(r2)));
        api.runtime.sendMessage({ type: "pickSend", text, element });
      });
    }
  }

  function stopPicker() {
    if (!picker) return;
    picker.off();
    picker.host.remove();
    picker = null;
  }

  // ------------------------------------------------------------ wiring

  // ------------------------------------------------------------ secrets
  // A field an agent filled with one of the user's secrets shows dots from
  // then on, as a password field does, so a screenshot doesn't carry it.
  function hideValue({ ref }) {
    const el = byRef(ref);
    const ty = (el.type || "").toLowerCase();
    if (ty === "password") return { ok: true };
    el.style.setProperty("-webkit-text-security", "disc", "important");
    // Where the browser doesn't know that property, a one-line text field
    // becomes a password field, which every browser draws as dots.
    if (getComputedStyle(el).getPropertyValue("-webkit-text-security") !== "disc" && el.tagName === "INPUT" && ["text", "search", "url", "email", "tel", ""].includes(ty)) {
      try { el.type = "password"; } catch {}
    }
    return { ok: true };
  }

  // ------------------------------------------------------------ page storage
  // localStorage, sessionStorage and IndexedDB of the page's own site. A
  // content script shares them with the page, so this needs no debugger.

  const clipText = (s, n) => (s.length > n ? `${s.slice(0, n)}… (${s.length} characters in all)` : s);
  const idb = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error || new Error("IndexedDB refused the request.")); });
  const webStore = (area) => {
    try { return area === "session" ? sessionStorage : localStorage; } catch { throw new Error("This page doesn't allow storage (a sandboxed page or one with storage turned off)."); }
  };
  // A key as the agent wrote it: JSON when it parses (numbers, arrays), else the text itself.
  const idbKey = (k) => { if (typeof k !== "string") return k; try { return JSON.parse(k); } catch { return k; } };

  // Opens a database only if it exists; indexedDB.open would make an empty one.
  async function openDb(name) {
    if (indexedDB.databases) {
      const all = await indexedDB.databases();
      if (!all.some((d) => d.name === name)) throw new Error(`No IndexedDB database called “${name}” on this site.${all.length ? ` There ${all.length === 1 ? "is" : "are"}: ${all.map((d) => d.name).join(", ")}.` : ""}`);
    }
    return new Promise((res, rej) => {
      const req = indexedDB.open(name);
      let made = false;
      req.onupgradeneeded = () => { made = true; req.transaction.abort(); };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(new Error(made ? `No IndexedDB database called “${name}” on this site.` : `Couldn't open “${name}”: ${req.error?.message || "refused"}`));
      req.onblocked = () => rej(new Error(`“${name}” is busy with an upgrade. Try again in a moment.`));
    });
  }

  function storeOf(db, store, mode) {
    if (!store) throw new Error(`Pass store. “${db.name}” has: ${[...db.objectStoreNames].join(", ") || "no object stores"}.`);
    if (!db.objectStoreNames.contains(store)) throw new Error(`“${db.name}” has no object store “${store}”. It has: ${[...db.objectStoreNames].join(", ") || "none"}.`);
    return db.transaction(store, mode).objectStore(store);
  }

  const show = (v, n) => { let s; try { s = typeof v === "string" ? v : JSON.stringify(v); } catch { s = String(v); } return clipText(s ?? String(v), n); };

  async function storage({ area, key, db: dbName, store, limit = 20, maxChars = 20000 }) {
    const listWeb = (name) => {
      const st = webStore(name);
      const keys = Object.keys(st);
      if (!keys.length) return `${name} storage: empty`;
      return `${name} storage, ${keys.length} key${keys.length === 1 ? "" : "s"}:\n${keys.map((k) => `  ${k} (${(st.getItem(k) || "").length} characters): ${clipText(st.getItem(k) || "", 120)}`).join("\n")}`;
    };
    const listDbs = async () => {
      if (!indexedDB.databases) return "IndexedDB: this browser can't list databases. Pass db with a name you know.";
      const all = await indexedDB.databases();
      if (!all.length) return "IndexedDB: no databases";
      const lines = [];
      for (const d of all) {
        try {
          const db = await openDb(d.name);
          const names = [...db.objectStoreNames];
          const counts = [];
          for (const n of names) counts.push(`${n} (${await idb(db.transaction(n).objectStore(n).count())})`);
          db.close();
          lines.push(`  ${d.name} v${d.version}: ${counts.join(", ") || "no object stores"}`);
        } catch (e) {
          lines.push(`  ${d.name}: ${e.message}`);
        }
      }
      return `IndexedDB, ${all.length} database${all.length === 1 ? "" : "s"} (object stores with their record counts):\n${lines.join("\n")}`;
    };
    if (!area) return { text: [listWeb("local"), listWeb("session"), await listDbs()].join("\n\n") };
    if (area === "local" || area === "session") {
      if (key == null) return { text: listWeb(area) };
      const v = webStore(area).getItem(key);
      if (v == null) throw new Error(`No key “${key}” in ${area} storage.`);
      return { text: clipText(v, maxChars) };
    }
    if (!dbName) return { text: await listDbs() };
    const db = await openDb(dbName);
    try {
      const os = storeOf(db, store, "readonly");
      if (key != null) {
        const v = await idb(os.get(idbKey(key)));
        if (v === undefined) throw new Error(`No record with key ${show(idbKey(key), 80)} in “${store}”.`);
        return { text: show(v, maxChars) };
      }
      const total = await idb(os.count());
      const rows = [];
      await new Promise((res, rej) => {
        const c = os.openCursor();
        c.onerror = () => rej(c.error);
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur || rows.length >= limit) return res();
          rows.push(`  ${show(cur.key, 80)}: ${show(cur.value, 400)}`);
          cur.continue();
        };
      });
      const keyed = os.keyPath != null ? `key path ${JSON.stringify(os.keyPath)}` : "keys given with each record";
      return { text: `“${store}” in “${dbName}”: ${total} record${total === 1 ? "" : "s"}, ${keyed}${rows.length < total ? `. The first ${rows.length}` : ""}:\n${rows.join("\n") || "  (empty)"}` };
    } finally {
      db.close();
    }
  }

  async function storageSet({ area, key, value, remove, db: dbName, store }) {
    if (area === "local" || area === "session") {
      if (key == null) throw new Error("Pass key.");
      const st = webStore(area);
      if (remove) st.removeItem(key);
      else st.setItem(key, String(value));
      const note = `${remove ? "Deleted" : "Set"} “${key}” in ${area} storage`;
      setActivity(note);
      return { note };
    }
    if (area !== "indexeddb") throw new Error("Pass area: local, session or indexeddb.");
    if (!dbName) throw new Error("Pass db and store.");
    const db = await openDb(dbName);
    try {
      const os = storeOf(db, store, "readwrite");
      let note;
      if (remove) {
        if (key == null) throw new Error("Pass the key of the record to delete.");
        await idb(os.delete(idbKey(key)));
        note = `Deleted ${show(idbKey(key), 60)} from “${store}” in “${dbName}”`;
      } else {
        const v = idbKey(value);
        if (os.keyPath == null && !os.autoIncrement && key == null) throw new Error(`“${store}” takes a key with each record. Pass key.`);
        const k = await idb(os.keyPath == null && key != null ? os.put(v, idbKey(key)) : os.put(v));
        note = `Saved a record under ${show(k, 60)} in “${store}” in “${dbName}”`;
      }
      setActivity(note);
      return { note };
    } finally {
      db.close();
    }
  }

  const handlers = { snapshot, readText, tables, locate, focusFor, click, hover, type, fill, select, press, scroll, waitFor, uploadTarget, uploadDone, uploadHints, dragPoints, dragDone, listMedia, mediaRead, videoFrame, risk, find, clickAt, pointAt, viewport, hideValue, storage, storageSet };

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.agents) agents = msg.agents;
    switch (msg.cmd) {
      case "ping":
        sendResponse({ ok: true });
        return;
      case "agents":
        shared = true;
        updatePill();
        sendResponse({ ok: true });
        return;
      case "activity":
        shared = true;
        updatePill();
        if (msg.summary) setActivity(`${msg.agent ? msg.agent + " " : ""}${msg.summary}`);
        sendResponse({ ok: true });
        return;
      case "pill":
        if (pillHost) pillHost.style.display = msg.hidden ? "none" : "";
        sendResponse({ ok: true });
        return;
      case "paused":
        paused = msg.paused || null;
        shared = true;
        updatePill();
        sendResponse({ ok: true });
        return;
      case "confirm":
        confirm = msg.confirm || null;
        if (!IS_TOP) { sendResponse({ ok: true }); return; }
        shared = true;
        updatePill();
        placeHeld();
        // Allow is never focused for you: a stray Enter mustn't approve anything.
        sendResponse({ ok: true });
        return;
      case "mode":
        mode = msg.mode === "read" ? "read" : "full";
        updatePill();
        sendResponse({ ok: true });
        return;
      case "unshared":
        shared = false;
        paused = null;
        confirm = null;
        placeHeld();
        updatePill();
        sendResponse({ ok: true });
        return;
      case "record":
        msg.on ? startRecording(msg) : stopRecording();
        sendResponse({ ok: true });
        return;
      case "pick":
        startPicker();
        sendResponse({ ok: true });
        return;
      case "frameHello":
        // Tell the parent frame which iframe element is this frame.
        if (!IS_TOP) window.parent.postMessage({ __tetherFrameHello: msg.frameId }, "*");
        sendResponse({ ok: true });
        return;
      case "frameRect": {
        // Where a child frame's content starts, in this frame's viewport.
        let rect = null;
        for (const f of document.querySelectorAll("iframe, frame")) {
          if (frameIds.get(f) === msg.childFrameId) {
            const r = f.getBoundingClientRect();
            rect = { x: r.left + f.clientLeft, y: r.top + f.clientTop };
            break;
          }
        }
        sendResponse({ rect });
        return;
      }
      case "recNav":
        // Single-page apps change the URL without a load.
        if (recording) {
          push({ kind: "nav", title: document.title });
          setTimeout(recordPage, 800);
        }
        sendResponse({ ok: true });
        return;
    }
    const fn = handlers[msg.cmd];
    if (!fn) return;
    shared = true;
    Promise.resolve()
      .then(() => fn(msg))
      .then(
        (r) => sendResponse(r),
        (e) => sendResponse({ error: e?.message || String(e) })
      );
    return true;
  });

  // Console mirror from the page-world hook (used where the debugger isn't available).
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    // The hook asks whether anyone is listening; it holds messages until told.
    if (e.data?.__tetherConsoleHello) return window.postMessage({ __tetherConsoleReady: true }, "*");
    if (!e.data?.__tetherConsole) return;
    api.runtime.sendMessage({ type: "console", entry: e.data.__tetherConsole }).catch?.(() => {});
  });
  // And if the hook was there first, this is its answer.
  if (IS_TOP) window.postMessage({ __tetherConsoleReady: true }, "*");

  // When the extension is reloaded or updated, this copy is cut off from it.
  // Take the pill and listeners down so the new copy is the only one.
  function orphaned() {
    clearInterval(beat);
    if (recording) { try { stopRecording(); } catch {} }
    shared = false;
    recording = false;
    pillHost?.remove();
    pillHost = null;
    pillText = null;
  }

  // Heartbeat keeps the background awake while this tab is shared or recorded,
  // and notices when this copy has been orphaned. Faster while the pill is up.
  let beatCount = 0;
  const beat = setInterval(() => {
    if (!(shared || recording) && ++beatCount % 4) return;
    try {
      if (!api.runtime?.id) return orphaned();
      api.runtime.sendMessage({ type: "heartbeat" }).then?.(
        (r) => {
          if (!r) return;
          if (!r.shared && shared) { shared = false; updatePill(); }
          if (!r.recording && recording) stopRecording();
        },
        (e) => { if (/context invalidated/i.test(String(e?.message || e))) orphaned(); }
      );
    } catch {
      orphaned();
    }
  }, 5000);

  api.runtime.sendMessage({ type: "pillState" }).then?.((s) => {
    if (!s) return;
    agents = s.agents || [];
    if (s.activity) lastActivity = `${s.activity.agent} ${s.activity.summary}`;
    shared = !!s.shared;
    paused = s.paused || null;
    confirm = s.confirm || null;
    mode = s.mode || "full";
    if (!IS_TOP) return;
    if (s.recording) startRecording(s.recording);
    else updatePill();
  });
})();
