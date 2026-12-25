let capturedHtml = "";
let capturedKind = "";
let capturedFrameId = 0;
let capturedPath = "";
let lastReport = null;
const $ = (id) => document.getElementById(id);

function cleanHtml(html) {
  const doc = new DOMParser().parseFromString(`<div id="__clean_root">${html}</div>`, "text/html");
  const root = doc.getElementById("__clean_root");
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const parent = node.parentElement;
    if (parent && parent.closest("pre, code, table")) continue;
    let value = node.nodeValue || "";
    value = value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");

    if ($("removeHeadingMarks").checked) {
      value = value.replace(/(^|\n)[ \t]{0,3}#{1,6}[ \t]+/g, "$1");
    }

    if ($("removeMarkdown").checked) {
      value = value.replace(/(\*\*|__)(.*?)\1/g, "$2");
      value = value.replace(/~~(.*?)~~/g, "$1");
      value = value.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1");
      value = value.replace(/(?<!_)_([^_\n]+)_(?!_)/g, "$1");
      value = value.replace(/`([^`\n]+)`/g, "$1");
      value = value.replace(/^([ \t]*)>[ \t]?/gm, "$1");
    }
    node.nodeValue = value;
  }

  if ($("removeRules").checked) {
    root.querySelectorAll("p, div, section").forEach((el) => {
      if (el.closest("table, pre, code")) return;
      if (/^(-{3,}|\*{3,}|_{3,})$/.test((el.textContent || "").trim())) el.remove();
    });
    root.querySelectorAll("hr").forEach((el) => {
      if (!el.closest("table")) el.remove();
    });
  }

  if ($("normalizeSpacing").checked) {
    root.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6").forEach((el) => {
      if (el.closest("table, pre, code")) return;
      el.innerHTML = el.innerHTML.replace(/^[ \t]+|[ \t]+$/g, "");
    });
    root.innerHTML = root.innerHTML.replace(/(?:\s*<br\s*\/?>\s*){3,}/gi, "<br><br>");
  }
  return root.innerHTML.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
}

async function captureFromBlogger() {
  const button = $("capture");
  button.disabled = true;
  $("status").textContent = "Memindai editor Blogger (termasuk iframe)...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url || "")) {
      throw new Error("Buka halaman editor Blogger terlebih dahulu.");
    }

    const frameResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => {
        const found = [];
        const diagnostics = [];
        const visible = (el) => {
          const r = el.getBoundingClientRect?.();
          return !r || (r.width > 0 && r.height > 0);
        };
        const esc = (s) => {
          const d = document.createElement("div");
          d.textContent = s || "";
          return d.innerHTML;
        };
        const pathOf = (el) => {
          if (el === document.body) return "body";
          const parts = [];
          let cur = el;
          while (cur && cur !== document.body) {
            const parent = cur.parentElement;
            if (!parent) break;
            let idx = 0;
            for (let sib = parent.firstElementChild; sib; sib = sib.nextElementSibling) {
              if (sib === cur) break;
              if (sib.tagName === cur.tagName) idx++;
            }
            parts.unshift(`${cur.tagName.toLowerCase()}[${idx}]`);
            cur = parent;
          }
          return parts.join(">");
        };
        const add = (label, kind, path, html, score) => {
          if (typeof html !== "string" || !html.trim()) return;
          const text = html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim();
          if (!text) return;
          found.push({ label, kind, path, html, score: score + Math.min(text.length, 20000) / 100 });
        };

        // HTML view: CodeMirror. Pakai API bila tersedia, kalau tidak ambil
        // textarea di dalamnya (CodeMirror inputStyle "textarea") atau textarea
        // tersembunyi yang menyimpan sumber HTML.
        document.querySelectorAll(".CodeMirror").forEach((wrapper, index) => {
          try {
            const instance = wrapper.CodeMirror;
            const apiOk = instance && typeof instance.getValue === "function";
            const cmVisible = visible(wrapper);
            if (apiOk) {
              const source = instance.getValue();
              if (source && source.trim()) {
                add(`CodeMirror API ${index}`, "codemirror", pathOf(wrapper), source, cmVisible ? 200000 : 110000);
              }
            } else {
              const ta = wrapper.querySelector("textarea");
              if (ta && ta.value && ta.value.trim()) {
                add(`CodeMirror textarea ${index}`, "codemirror", pathOf(wrapper), ta.value, cmVisible ? 190000 : 105000);
              }
            }
          } catch (_) {}
        });

        // Textarea sumber (editor lama / tersembunyi berisi HTML).
        document.querySelectorAll("textarea").forEach((el, index) => {
          const value = el.value || "";
          if (!value.trim()) return;
          if (el.closest?.(".CodeMirror")) return;
          const hint = `${el.id || ""} ${el.className || ""} ${el.getAttribute("aria-label") || ""}`.toLowerCase();
          if (/search|toolbar|menu|button|title|judul|cari|telusur|pencari|label|tag/.test(hint)) return;
          const elVisible = visible(el);
          if (/html|post|content|editor|code|compose/.test(hint)) {
            add(`textarea source ${index}`, "textarea", pathOf(el), value, elVisible ? 150000 : 90000);
          } else if (!elVisible && value.length > 100) {
            add(`hidden source textarea ${index}`, "textarea", pathOf(el), value, 100000);
          }
        });

        // Compose: body designMode / contenteditable (biasanya di dalam iframe).
        if (document.body) {
          const body = document.body;
          const bodyText = (body.innerText || body.textContent || "").trim();
          if (document.designMode === "on" && bodyText.length > 0 && visible(body)) {
            add("designMode body", "designmode", "body", body.innerHTML, 180000);
          }
          if (body.isContentEditable && bodyText.length > 0 && visible(body)) {
            add("editable body", "contenteditable", "body", body.innerHTML, 170000);
          }
        }

        const selectors = [
          '[contenteditable="true"]', '[contenteditable=""]',
          '[role="textbox"]', '.ProseMirror', '.ql-editor'
        ];
        for (const selector of selectors) {
          document.querySelectorAll(selector).forEach((el, index) => {
            if (el === document.body) return;
            if (!visible(el)) return;
            const tag = el.tagName?.toLowerCase();
            const hint = `${el.id || ""} ${el.className?.baseVal || el.className || ""} ${el.getAttribute?.("aria-label") || ""}`.toLowerCase();
            const text = (el.innerText || el.textContent || "").trim();
            if (!text || text.length < 2) return;
            if (/search|toolbar|menu|button|title|judul|cari|telusur|pencari|label|tag/.test(hint)) return;

            let score = 50000;
            if (el.isContentEditable || el.getAttribute("contenteditable") !== null) score += 30000;
            if (/compose|posting|post-body|editor|content|konten|pos/.test(hint)) score += 20000;

            const html = (tag === "textarea" || tag === "input") ? esc(el.value) : el.innerHTML;
            add(`${selector} ${index} ${hint.slice(0, 60)}`, "contenteditable", pathOf(el), html, score);
          });
        }

        document.querySelectorAll("iframe").forEach((frame, index) => {
          try {
            const doc = frame.contentDocument;
            if (!doc?.body) return;
            const body = doc.body;
            const text = (body.innerText || body.textContent || "").trim();
            const hint = `${frame.id || ""} ${frame.className || ""} ${frame.title || ""}`.toLowerCase();
            if (text.length > 0 && (body.isContentEditable || doc.designMode === "on" || /editor|compose|posting|content/.test(hint))) {
              add(`iframe ${index} ${hint}`, "iframe", `@iframe:${index}`, body.innerHTML, 160000);
            }
          } catch (_) {}
        });

        // Fallback terakhir: teks tampilan CodeMirror (tanpa format HTML).
        document.querySelectorAll(".CodeMirror").forEach((wrapper, index) => {
          const lines = Array.from(wrapper.querySelectorAll(".CodeMirror-line"))
            .map((line) => line.innerText || line.textContent || "");
          const text = lines.join("\n");
          if (text.trim()) add(`CodeMirror visible lines ${index}`, "codemirror", pathOf(wrapper), esc(text), 1000);
        });
        found.sort((a, b) => b.score - a.score);
        diagnostics.push(`frame=${location.href} candidates=${found.length}`);
        return {
          html: found[0]?.html || "",
          source: found[0]?.label || "",
          score: found[0]?.score || 0,
          kind: found[0]?.kind || "",
          path: found[0]?.path || "",
          candidateCount: found.length,
          candidates: found.slice(0, 5).map((f) => ({ label: f.label, kind: f.kind, score: Math.round(f.score) })),
          diagnostics
        };
      }
    });

    const candidates = frameResults
      .map((r) => ({ ...(r.result || {}), frameId: r.frameId }))
      .filter((r) => r && r.html && r.html.trim())
      .sort((a, b) => b.score - a.score || b.html.length - a.html.length);

    if (!candidates.length) {
      const diag = frameResults.map((r) => r.result?.diagnostics?.join(", ")).filter(Boolean).join(" | ");
      throw new Error("Editor Blogger belum terdeteksi. Pastikan postingan terbuka di editor, lalu klik Ambil HTML lagi. Diagnostik: " + (diag || "tidak ada frame yang dapat dibaca"));
    }

    capturedHtml = candidates[0].html;
    capturedKind = candidates[0].kind || "";
    capturedFrameId = candidates[0].frameId ?? 0;
    capturedPath = candidates[0].path || "";
    $("result").value = cleanHtml(capturedHtml);
    updateCount();
    $("status").textContent = `Berhasil mengambil dari: ${candidates[0].source}`;
    lastReport = {
      time: new Date().toISOString(),
      url: tab.url,
      capture: { kind: capturedKind, frameId: capturedFrameId, path: capturedPath, source: candidates[0].source, candidates: candidates.slice(0, 5).map((c) => ({ label: c.source, kind: c.kind, score: Math.round(c.score) })) }
    };
    renderDebug();
    if ($("autoReplace").checked) await replaceInBlogger();
  } catch (error) {
    lastReport = { ...(lastReport || {}), time: new Date().toISOString(), captureError: error?.message || "Gagal membaca editor Blogger." };
    renderDebug();
    $("status").textContent = error?.message || "Gagal membaca editor Blogger.";
  } finally {
    button.disabled = false;
  }
}

function editorWriteScript(html, kind, path) {
  const out = { ok: false, source: "", kind: "", message: "", candidates: [], census: null, readback: null, changed: false };
  const visible = (el) => {
    try {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (_) { return true; }
  };
  const hintOf = (el) =>
    `${el.id || ""} ${el.className?.baseVal || el.className || ""} ${el.getAttribute?.("aria-label") || ""} ${el.getAttribute?.("placeholder") || ""}`.toLowerCase();
  const skipHint = (hint) => /search|toolbar|menu|button|title|judul|cari|telusur|pencari|label|tag/.test(hint);
  const stripWrappers = (source) => {
    if (!/<body[\s>]/i.test(source)) return source;
    try {
      const doc = new DOMParser().parseFromString(source, "text/html");
      if (doc.body) return doc.body.innerHTML;
    } catch (_) {}
    return source;
  };
  const fireEdit = (target) => {
    ["input", "change", "keyup"].forEach((type) => {
      try { target.dispatchEvent(new InputEvent(type, { bubbles: true, inputType: "insertText" })); } catch (_) {
        try { target.dispatchEvent(new Event(type, { bubbles: true })); } catch (_) {}
      }
    });
    try { if (typeof target.focus === "function") target.focus(); } catch (_) {}
  };
  const insertViaExecCommand = (targetDoc, el) => {
    try {
      const sel = targetDoc.getSelection();
      const range = targetDoc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      return targetDoc.execCommand("insertHTML", false, stripWrappers(html));
    } catch (_) { return false; }
  };
  const writeEditable = (targetDoc, el) => {
    if (!insertViaExecCommand(targetDoc, el)) {
      el.innerHTML = stripWrappers(html);
      fireEdit(el);
    }
  };
  const pathOf = (el) => {
    if (el === document.body) return "body";
    const parts = [];
    let cur = el;
    while (cur && cur !== document.body) {
      const parent = cur.parentElement;
      if (!parent) break;
      let idx = 0;
      for (let sib = parent.firstElementChild; sib; sib = sib.nextElementSibling) {
        if (sib === cur) break;
        if (sib.tagName === cur.tagName) idx++;
      }
      parts.unshift(`${cur.tagName.toLowerCase()}[${idx}]`);
      cur = parent;
    }
    return parts.join(">");
  };
  const resolvePath = (p) => {
    if (!p) return null;
    if (p === "body") return document.body;
    if (p.startsWith("@iframe:")) {
      try {
        const f = document.querySelectorAll("iframe")[Number(p.slice(8))];
        if (f?.contentDocument?.body) return f.contentDocument.body;
      } catch (_) {}
      return null;
    }
    const parts = p.split(">");
    let el = document.body;
    for (const part of parts) {
      const m = part.match(/^([a-z0-9-]+)\[(\d+)\]$/i);
      if (!m) return null;
      const tag = m[1].toLowerCase();
      let idx = Number(m[2]);
      let found = null;
      for (let sib = el.firstElementChild; sib; sib = sib.nextElementSibling) {
        if (sib.tagName.toLowerCase() === tag) {
          if (idx === 0) { found = sib; break; }
          idx--;
        }
      }
      if (!found) return null;
      el = found;
    }
    return el;
  };

  const activeEl = document.activeElement;
  const activeScore = (container) => (activeEl && container && container.contains?.(activeEl)) ? 400000 : 0;
  const found = [];

  if (document.designMode === "on" && document.body && !document.hidden && visible(document.body)) {
    const el = document.body;
    found.push({
      label: "Compose (designMode)", kind: "designmode", el, path: "body",
      score: 300000 + activeScore(el),
      read: () => (el.textContent || "").trim().length,
      write: () => writeEditable(document, el)
    });
  }

  if (document.body && document.body.isContentEditable && !document.hidden && visible(document.body)) {
    const el = document.body;
    found.push({
      label: "Compose (contenteditable)", kind: "contenteditable", el, path: "body",
      score: 290000 + activeScore(el),
      read: () => (el.textContent || "").trim().length,
      write: () => writeEditable(document, el)
    });
  }

  document.querySelectorAll('[contenteditable="true"], [contenteditable=""], [role="textbox"]').forEach((el, index) => {
    if (el === document.body) return;
    if (el.closest?.(".CodeMirror")) return;
    if (!visible(el)) return;
    const hint = hintOf(el);
    if (skipHint(hint)) return;
    let score = 200000 + activeScore(el);
    if (/compose|posting|post-body|editor|content|konten|pos/.test(hint)) score += 50000;
    found.push({
      label: `editor ${index} ${hint.slice(0, 40)}`, kind: "contenteditable", el, path: pathOf(el),
      score,
      read: () => (el.textContent || "").trim().length,
      write: () => writeEditable(el.ownerDocument, el)
    });
  });

  // HTML view: CodeMirror. Kalau API tidak ada, tulis lewat textarea di
  // dalamnya (jalur input asli CodeMirror) — meniru ketikan pengguna.
  document.querySelectorAll(".CodeMirror").forEach((wrapper, index) => {
    const instance = (() => { try { return wrapper.CodeMirror; } catch (_) { return null; } })();
    const apiOk = instance && typeof instance.setValue === "function";
    const cmVisible = visible(wrapper);
    let write = null;
    let read = null;
    let extraRead = null;
    if (apiOk) {
      read = () => {
        try { return instance.getValue().length; } catch (_) { return -1; }
      };
      write = () => {
        try { instance.focus(); } catch (_) {}
        instance.setValue(html);
        try { if (typeof instance.signal === "function") instance.signal("change", instance, { origin: "setValue" }); } catch (_) {}
        try {
          const field = typeof instance.getInputField === "function" ? instance.getInputField() : null;
          if (field) fireEdit(field);
        } catch (_) {}
        try { if (typeof instance.refresh === "function") instance.refresh(); } catch (_) {}
      };
      extraRead = () => wrapper.textContent.length;
    } else {
      const ta = wrapper.querySelector("textarea");
      if (ta) {
        read = () => ta.value.length;
        write = () => {
          try { ta.focus(); } catch (_) {}
          ta.value = html;
          fireEdit(ta);
        };
        extraRead = () => wrapper.textContent.length;
      }
    }
    if (!write) return;
    found.push({
      label: apiOk ? `CodeMirror ${index}` : `CodeMirror textarea ${index}`,
      kind: "codemirror", el: wrapper, path: pathOf(wrapper),
      score: (cmVisible ? 250000 : 120000) + activeScore(wrapper),
      read, write, extraRead
    });
  });

  document.querySelectorAll("textarea").forEach((el, index) => {
    if (el.closest?.(".CodeMirror")) return;
    const hint = hintOf(el);
    const hiddenSource = !visible(el) && (el.value || "").length > 100;
    if (!hiddenSource && !/html|post|content|editor|code|pos|konten/.test(hint)) return;
    if (skipHint(hint)) return;
    let score = hiddenSource ? 130000 : 80000 + (visible(el) ? 100000 : 0);
    score += activeScore(el);
    found.push({
      label: hiddenSource ? `hidden source textarea ${index}` : `textarea ${index}`,
      kind: "textarea", el, path: pathOf(el),
      score,
      read: () => el.value.length,
      write: () => {
        try { el.focus(); } catch (_) {}
        el.value = html;
        fireEdit(el);
      },
      extraRead: () => {
        const cm = document.querySelector(".CodeMirror");
        if (!cm) return null;
        const codeEl = cm.querySelector(".CodeMirror-code");
        return { cmTextLen: cm.textContent.length, codeTextLen: codeEl ? codeEl.textContent.length : -1, sample: (codeEl ? codeEl.textContent : cm.textContent).slice(0, 80) };
      }
    });
  });

  document.querySelectorAll("iframe").forEach((frame, index) => {
    try {
      const doc = frame.contentDocument;
      if (!doc?.body) return;
      const body = doc.body;
      if (!visible(body)) return;
      if (doc.designMode === "on" || body.isContentEditable) {
        found.push({
          label: `iframe ${index}`, kind: doc.designMode === "on" ? "designmode" : "contenteditable", el: body, path: `@iframe:${index}`,
          score: 280000,
          read: () => (body.textContent || "").trim().length,
          write: () => writeEditable(doc, body)
        });
      }
    } catch (_) {}
  });

  found.sort((a, b) => b.score - a.score);
  out.candidates = found.map((f, i) => ({ label: f.label, kind: f.kind, score: f.score, path: f.path, index: i }));

  const firstCm = document.querySelector(".CodeMirror");
  out.census = {
    url: (location.href || "").slice(0, 160),
    designMode: document.designMode === "on",
    bodyEditable: !!document.body?.isContentEditable,
    activeElement: (() => {
      const ae = document.activeElement;
      if (!ae) return null;
      return { tag: ae.tagName, id: ae.id || "", cls: (ae.className?.baseVal || ae.className || "").toString().slice(0, 80) };
    })(),
    codeMirror: document.querySelectorAll(".CodeMirror").length,
    cmInfo: firstCm ? (() => {
      let api = null, getValue = null, setValue = null, err = null;
      try {
        api = typeof firstCm.CodeMirror;
        getValue = typeof firstCm.CodeMirror?.getValue;
        setValue = typeof firstCm.CodeMirror?.setValue;
      } catch (e) { err = String(e?.message || e); }
      const codeEl = firstCm.querySelector(".CodeMirror-code");
      const ta = firstCm.querySelector("textarea");
      const cs = ta ? getComputedStyle(ta) : null;
      return {
        api, getValue, setValue, err,
        hasTextarea: !!ta,
        textLen: firstCm.textContent.length,
        visible: visible(firstCm),
        cmClasses: (firstCm.className || "").slice(0, 120),
        lineCount: firstCm.querySelectorAll(".CodeMirror-line").length,
        codeSample: codeEl ? codeEl.textContent.slice(0, 120) : null,
        taStyle: cs ? { position: cs.position, width: cs.width, height: cs.height, opacity: cs.opacity, bottom: cs.bottom } : null,
        parentClasses: [firstCm.parentElement?.className || "", firstCm.parentElement?.parentElement?.className || ""].map((s) => s.slice(0, 100))
      };
    })() : null,
    media: (() => {
      const imgs = Array.from(document.querySelectorAll("img")).filter((i) => visible(i));
      const tables = Array.from(document.querySelectorAll("table")).filter((t) => visible(t));
      return {
        visibleImgs: imgs.length,
        imgSamples: imgs.slice(0, 3).map((i) => (i.src || "").slice(0, 100)),
        visibleTables: tables.length,
        cmHasImg: !!firstCm?.querySelector("img"),
        cmHasTable: !!firstCm?.querySelector("table")
      };
    })(),
    editables: Array.from(document.querySelectorAll('[contenteditable="true"], [contenteditable=""], [role="textbox"]')).slice(0, 12).map((el) => ({
      tag: el.tagName, id: el.id || "", cls: (el.className?.baseVal || el.className || "").toString().slice(0, 80),
      len: (el.textContent || "").trim().length, w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height)
    })),
    textareas: Array.from(document.querySelectorAll("textarea")).slice(0, 12).map((el) => ({
      id: el.id || "", cls: (el.className || "").slice(0, 80), name: el.name || "", len: (el.value || "").length,
      visible: visible(el), insideCM: !!el.closest(".CodeMirror"), preview: (el.value || "").slice(0, 60)
    })),
    iframes: Array.from(document.querySelectorAll("iframe")).slice(0, 15).map((f, i) => ({
      i, id: f.id || "", cls: (f.className || "").slice(0, 60), src: (f.src || "").slice(0, 120),
      w: Math.round(f.getBoundingClientRect().width), h: Math.round(f.getBoundingClientRect().height)
    }))
  };

  if (kind) {
    let target = null;
    if (path) {
      try {
        const resolved = resolvePath(path);
        if (resolved) target = found.find((f) => f.el === resolved);
      } catch (_) {}
    }
    if (!target) target = found.find((f) => f.kind === kind);
    if (!target) target = found[0];
    if (!target) {
      out.message = "Editor tidak ditemukan lagi. Muat ulang tab Blogger lalu coba lagi.";
      return out;
    }
    try {
      const extraBefore = target.extraRead ? target.extraRead() : undefined;
      const before = target.read();
      target.write();
      const after = target.read();
      const extraAfter = target.extraRead ? target.extraRead() : undefined;
      out.readback = { before, after, htmlLen: html.length, extraBefore, extraAfter };
      out.changed = after !== before;
      out.ok = true;
      out.source = target.label;
      out.kind = target.kind;
    } catch (e) {
      out.message = "Gagal menulis ke editor: " + ((e && e.message) || e);
    }
  } else if (!found.length) {
    out.message = "Editor Blogger tidak terdeteksi di frame ini.";
  }
  return out;
}

async function replaceInBlogger() {
  const button = $("replace");
  const html = $("result").value;
  if (!html.trim()) {
    $("status").textContent = "Belum ada HTML untuk diganti. Ambil dari Blogger terlebih dahulu.";
    return;
  }

  button.disabled = true;
  $("status").textContent = "Mencari editor Blogger...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url || "")) {
      throw new Error("Buka halaman editor Blogger terlebih dahulu.");
    }

    let detected;
    try {
      detected = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        args: [html, null, null],
        func: editorWriteScript
      });
    } catch (_) {
      detected = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [html, null, null],
        func: editorWriteScript
      });
    }

    const rows = (detected || []).map((r) => ({ frameId: r.frameId, ...(r.result || {}) }));
    const allCandidates = rows.flatMap((row) =>
      (row.candidates || []).map((c) => ({ ...c, frameId: row.frameId }))
    );

    if (!allCandidates.length) {
      lastReport = {
        ...(lastReport || {}),
        time: new Date().toISOString(),
        url: tab.url,
        capture: { kind: capturedKind, frameId: capturedFrameId, path: capturedPath },
        frames: rows,
        message: "tidak ada kandidat"
      };
      renderDebug();
      throw new Error("Editor tidak terdeteksi. Pastikan postingan terbuka di editor (Compose atau HTML), lalu klik lagi. Klik Salin Diagnostik dan kirimkan isinya.");
    }

    const best = allCandidates
      .map((c) => ({
        ...c,
        score: c.score +
          (c.frameId === capturedFrameId ? 120000 : 0) +
          (c.kind === capturedKind ? 120000 : 0) +
          (c.path === capturedPath ? 120000 : 0)
      }))
      .sort((a, b) => b.score - a.score)[0];

    $("status").textContent = `Menulis konten ke: ${best.label}...`;

    let written;
    try {
      written = await chrome.scripting.executeScript({
        target: { tabId: tab.id, frameIds: [best.frameId] },
        args: [html, best.kind, best.path],
        func: editorWriteScript
      });
    } catch (_) {
      written = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [html, best.kind, best.path],
        func: editorWriteScript
      });
    }

    const done = (written || []).map((r) => r.result).find((r) => r && r.ok);
    if (!done) {
      lastReport = {
        ...(lastReport || {}),
        time: new Date().toISOString(),
        url: tab.url,
        capture: { kind: capturedKind, frameId: capturedFrameId, path: capturedPath },
        frames: rows,
        chosen: best,
        writeError: (written || []).map((r) => r.result?.message).filter(Boolean).join(" | ")
      };
      renderDebug();
      throw new Error("Tidak dapat menulis ke editor. Klik dulu area isi postingan di Blogger, lalu coba lagi. Salin Diagnostik untuk laporan.");
    }

    lastReport = {
      ...(lastReport || {}),
      time: new Date().toISOString(),
      url: tab.url,
      capture: { kind: capturedKind, frameId: capturedFrameId, path: capturedPath },
      frames: rows,
      chosen: best,
      write: done
    };
    renderDebug();

    const note = done.changed ? "" : " (peringatan: isi editor tampak belum berubah — cek tab Blogger)";
    $("status").textContent = `Berhasil diganti di: ${done.source}${note}`;
  } catch (error) {
    $("status").textContent = error?.message || "Gagal mengganti konten di Blogger.";
  } finally {
    button.disabled = false;
  }
}

function updateCount() {
  $("count").textContent = `${$("result").value.length.toLocaleString("id-ID")} karakter`;
}

function renderDebug() {
  const el = $("debug");
  if (el) el.textContent = lastReport ? JSON.stringify(lastReport, null, 2) : "Belum ada data. Klik Ambil HTML atau Ganti Konten.";
}

$("capture").addEventListener("click", captureFromBlogger);
$("replace").addEventListener("click", replaceInBlogger);

$("clean").addEventListener("click", () => {
  if (!capturedHtml) {
    $("status").textContent = "Ambil HTML dari Blogger terlebih dahulu.";
    return;
  }
  $("result").value = cleanHtml(capturedHtml);
  updateCount();
  $("status").textContent = "Pembersihan diperbarui.";
});

$("copy").addEventListener("click", async () => {
  const html = $("result").value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  if (!html.trim()) {
    $("status").textContent = "Belum ada HTML untuk disalin.";
    return;
  }
  try {
    const plain = new DOMParser().parseFromString(html, "text/html").body.innerText;
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" })
      })
    ]);
    $("status").textContent = "HTML disalin. Tempel ke Blogger.";
  } catch (error) {
    await navigator.clipboard.writeText(html);
    $("status").textContent = "HTML disalin sebagai teks.";
  }
});

$("copyDiag").addEventListener("click", async () => {
  const text = lastReport ? JSON.stringify(lastReport, null, 2) : "Tidak ada data diagnostik. Jalankan Ambil HTML / Ganti Konten dulu.";
  try {
    await navigator.clipboard.writeText(text);
    $("status").textContent = "Diagnostik disalin. Tempelkan ke pengembang.";
  } catch (error) {
    $("status").textContent = "Gagal menyalin diagnostik: " + (error?.message || error);
  }
});

$("result").addEventListener("input", updateCount);
