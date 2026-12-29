/**
 * Cleans HTML pasted from Microsoft Word, Google Docs, or web pages so
 * basic formatting (headings, bold, italic, underline, lists, links,
 * alignment, colors, tables) is preserved cleanly without Office/Docs cruft.
 */
export function cleanPastedRichTextHtml(rawHtml: string): string {
  if (!rawHtml) return "";

  let html = rawHtml;

  // 1. Remove XML declarations, Word conditional comments, and HTML comments
  html = html.replace(/<\?xml[\s\S]*?\?>/gi, "");
  html = html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/gi, "");

  // 2. Remove <head>, <meta>, <link>, <style>, <script>, <title>, <svg>, <iframe> blocks
  html = html.replace(
    /<(head|style|script|title|svg|iframe|object|embed|form|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,
    "",
  );
  html = html.replace(/<(meta|link|base)\b[^>]*\/?>/gi, "");

  // 3. Remove Office namespace tags (<o:p>, <w:...>, <m:...>, <v:...>) while keeping text
  html = html.replace(/<\/?(?:o|w|m|v|st1):[^>]*>/gi, "");

  // 4. Unwrap Google Docs fake bold wrapper <b id="docs-internal-guid-..." style="font-weight:normal;">...</b>
  html = html.replace(
    /<b\b[^>]*style="[^"]*font-weight\s*:\s*(?:normal|400)[^"]*"[^>]*>([\s\S]*?)<\/b>/gi,
    "$1",
  );

  // 5. Drop base64 data: image tags (users should upload via Image button)
  html = html.replace(/<img\b[^>]*\bsrc\s*=\s*["']\s*data:[^>]*\/?>/gi, "");

  // 6. Clean inline styles: keep safe email formatting styles, strip mso-* and noise
  html = html.replace(/\sstyle="([^"]*)"/gi, (_match, styleValue: string) => {
    const kept: string[] = [];
    const declarations = styleValue.split(";");
    for (const decl of declarations) {
      const idx = decl.indexOf(":");
      if (idx === -1) continue;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      const val = decl.slice(idx + 1).trim();
      if (!val || prop.startsWith("mso-")) continue;

      if (
        prop === "color" ||
        prop === "background-color" ||
        prop === "text-align" ||
        prop === "font-weight" ||
        prop === "font-style" ||
        prop === "text-decoration" ||
        prop === "vertical-align"
      ) {
        if (!/(expression|javascript|vbscript|url\s*\()/i.test(val)) {
          kept.push(`${prop}:${val}`);
        }
      }
    }
    return kept.length > 0 ? ` style="${kept.join(";")}"` : "";
  });

  // 7. Convert Google Docs styled spans (font-weight:700/bold, font-style:italic, text-decoration:underline)
  //    into semantic HTML tags so TipTap preserves them reliably across pastes.
  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, "text/html");
    const root = doc.body.firstElementChild;
    if (!root) return html;

    // Remove Word/Docs class/id noise and empty <o:p> leftovers
    root.querySelectorAll("*").forEach((el) => {
      el.removeAttribute("class");
      if (el.id && el.id.startsWith("docs-internal-guid-")) {
        el.removeAttribute("id");
      }
      el.removeAttribute("lang");
      for (const attr of Array.from(el.attributes)) {
        if (
          attr.name.startsWith("data-sheets-") ||
          attr.name.startsWith("aria-") ||
          attr.name.toLowerCase().startsWith("on")
        ) {
          el.removeAttribute(attr.name);
        }
      }
    });

    // Promote Google Docs styled <span> nodes to <strong>/<em>/<u> while keeping color/highlight
    const spans = Array.from(root.querySelectorAll("span"));
    for (const span of spans) {
      const style = span.style;
      const isBold =
        style.fontWeight === "bold" ||
        style.fontWeight === "700" ||
        Number(style.fontWeight) >= 600;
      const isItalic = style.fontStyle === "italic";
      const hasUnderline = style.textDecoration.includes("underline");
      const hasStrike = style.textDecoration.includes("line-through");

      if (!isBold && !isItalic && !hasUnderline && !hasStrike) continue;

      let node: Node = doc.createDocumentFragment();
      while (span.firstChild) {
        node.appendChild(span.firstChild);
      }

      if (hasStrike) {
        const s = doc.createElement("s");
        s.appendChild(node);
        node = s;
      }
      if (hasUnderline) {
        const u = doc.createElement("u");
        u.appendChild(node);
        node = u;
      }
      if (isItalic) {
        const em = doc.createElement("em");
        em.appendChild(node);
        node = em;
      }
      if (isBold) {
        const strong = doc.createElement("strong");
        strong.appendChild(node);
        node = strong;
      }

      style.removeProperty("font-weight");
      style.removeProperty("font-style");
      style.removeProperty("text-decoration");

      if (span.getAttribute("style")?.trim()) {
        span.appendChild(node);
      } else {
        span.replaceWith(node);
      }
    }

    // Convert Word-style <p class="MsoListParagraph"> (already class-stripped) bullet artifacts if simple
    // Remove empty Word paragraph spacers that only held &nbsp; inside lists
    root.querySelectorAll("a").forEach((a) => {
      const href = (a.getAttribute("href") || "").trim();
      if (!/^(https?:|mailto:|tel:)/i.test(href)) {
        a.removeAttribute("href");
      }
    });

    return root.innerHTML;
  }

  return html;
}

/**
 * Converts legacy plain-text email bodies into editable HTML paragraphs
 * (HTML-escaped) when loaded into the visual rich text editor.
 */
export function plainTextToEditableHtml(text: string): string {
  if (!text) return "";
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  const blocks = escaped.split(/\n{2,}/);
  return blocks
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${block.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * Strips HTML tags to produce a short plain-text snippet for template cards.
 */
export function stripHtmlForCardPreview(html: string, maxLength = 80): string {
  if (!html) return "";
  const text = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}
