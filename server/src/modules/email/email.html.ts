import sanitizeHtml from "sanitize-html";
import juice from "juice";
import { convert as htmlToText } from "html-to-text";

export type EmailBodyFormat = "html" | "plain";

export interface EmailTemplateVariables {
  [token: string]: string;
}

export interface CompileEmailInput {
  subject: string;
  body: string;
  bodyFormat?: EmailBodyFormat;
  variables?: EmailTemplateVariables;
  preheader?: string;
}

export interface CompiledEmail {
  subject: string;
  html: string;
  text: string;
  bodyFormat: EmailBodyFormat;
  warnings: string[];
}

export const DEFAULT_EMAIL_VARIABLES_SAMPLE: EmailTemplateVariables = {
  "{{employee_name}}": "Alex Rivera",
  "{{email}}": "alex.rivera@example.com",
  "{{team}}": "Engineering",
  "{{department}}": "Engineering",
  "{{start_date}}": "2026-01-05",
  "{{end_date}}": "2026-01-12",
  "{{meeting_time}}": "10:00 AM",
  "{{manager_name}}": "Jordan Lee",
};

const SAFE_COLOR_REGEX =
  /^(#[0-9a-fA-F]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)|transparent|inherit|initial|[a-zA-Z]{3,20})$/;

const SAFE_CSS_VALUE_REGEX = /^(?!.*(?:expression|javascript|vbscript|url\s*\(|@import|behavior|-moz-binding)).{1,200}$/i;
const SAFE_DISPLAY_REGEX = /^(block|inline|inline-block|table|table-cell|table-row)$/i;
const SAFE_TEXT_ALIGN_REGEX = /^(left|right|center|justify)$/i;
const SAFE_URL_SCHEME_REGEX = /^(https?:|mailto:|tel:)/i;
const SAFE_IMG_URL_REGEX = /^https?:\/\//i;
const HEX_COLOR_ATTR_REGEX = /^#[0-9a-fA-F]{3,6}$/;
const ALIGN_ATTR_REGEX = /^(left|center|right)$/;

const ALLOWED_EMAIL_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "div",
  "span",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "strike",
  "del",
  "sub",
  "sup",
  "blockquote",
  "pre",
  "code",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "center",
  "font",
];

const ALLOWED_STYLE_PROPERTIES: Record<string, RegExp[]> = {
  color: [SAFE_COLOR_REGEX],
  background: [SAFE_COLOR_REGEX],
  "background-color": [SAFE_COLOR_REGEX],
  "font-family": [SAFE_CSS_VALUE_REGEX],
  "font-size": [SAFE_CSS_VALUE_REGEX],
  "font-weight": [SAFE_CSS_VALUE_REGEX],
  "font-style": [SAFE_CSS_VALUE_REGEX],
  "text-align": [SAFE_TEXT_ALIGN_REGEX],
  "text-decoration": [SAFE_CSS_VALUE_REGEX],
  "line-height": [SAFE_CSS_VALUE_REGEX],
  "letter-spacing": [SAFE_CSS_VALUE_REGEX],
  margin: [SAFE_CSS_VALUE_REGEX],
  "margin-top": [SAFE_CSS_VALUE_REGEX],
  "margin-right": [SAFE_CSS_VALUE_REGEX],
  "margin-bottom": [SAFE_CSS_VALUE_REGEX],
  "margin-left": [SAFE_CSS_VALUE_REGEX],
  padding: [SAFE_CSS_VALUE_REGEX],
  "padding-top": [SAFE_CSS_VALUE_REGEX],
  "padding-right": [SAFE_CSS_VALUE_REGEX],
  "padding-bottom": [SAFE_CSS_VALUE_REGEX],
  "padding-left": [SAFE_CSS_VALUE_REGEX],
  border: [SAFE_CSS_VALUE_REGEX],
  "border-top": [SAFE_CSS_VALUE_REGEX],
  "border-right": [SAFE_CSS_VALUE_REGEX],
  "border-bottom": [SAFE_CSS_VALUE_REGEX],
  "border-left": [SAFE_CSS_VALUE_REGEX],
  "border-color": [SAFE_CSS_VALUE_REGEX],
  "border-style": [SAFE_CSS_VALUE_REGEX],
  "border-width": [SAFE_CSS_VALUE_REGEX],
  "border-radius": [SAFE_CSS_VALUE_REGEX],
  "border-collapse": [/^(collapse|separate)$/i],
  "border-spacing": [SAFE_CSS_VALUE_REGEX],
  width: [SAFE_CSS_VALUE_REGEX],
  "max-width": [SAFE_CSS_VALUE_REGEX],
  "min-width": [SAFE_CSS_VALUE_REGEX],
  height: [SAFE_CSS_VALUE_REGEX],
  "vertical-align": [SAFE_CSS_VALUE_REGEX],
  display: [SAFE_DISPLAY_REGEX],
  "white-space": [SAFE_CSS_VALUE_REGEX],
  "word-break": [SAFE_CSS_VALUE_REGEX],
  "overflow-wrap": [SAFE_CSS_VALUE_REGEX],
  "table-layout": [/^(auto|fixed)$/i],
  "box-sizing": [/^(border-box|content-box)$/i],
  "list-style-type": [SAFE_CSS_VALUE_REGEX],
  "text-transform": [/^(none|uppercase|lowercase|capitalize)$/i],
};

const ALL_STYLE_RULES: Record<string, Record<string, RegExp[]>> = {
  "*": ALLOWED_STYLE_PROPERTIES,
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function normalizeBodyFormat(format?: string | null): EmailBodyFormat {
  return format === "plain" ? "plain" : "html";
}

/**
 * Strips CR/LF to prevent SMTP header injection when personalizing subjects.
 */
export function personalizeSubject(
  subject: string,
  variables?: EmailTemplateVariables,
): string {
  let out = String(subject ?? "");
  if (variables) {
    for (const [token, value] of Object.entries(variables)) {
      const regex = new RegExp(token.replace(/[{}]/g, "\\$&"), "g");
      out = out.replace(regex, () => String(value ?? ""));
    }
  }
  return out.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Replaces {{variable}} tokens in HTML content with strictly HTML-escaped values,
 * using a function replacer so '$' characters in values never trigger JS patterns.
 */
export function personalizeHtml(
  html: string,
  variables?: EmailTemplateVariables,
): string {
  if (!variables) return html;
  let out = html;
  for (const [token, value] of Object.entries(variables)) {
    const regex = new RegExp(token.replace(/[{}]/g, "\\$&"), "g");
    const safeValue = escapeHtml(value);
    out = out.replace(regex, () => safeValue);
  }
  return out;
}

function personalizePlainText(
  text: string,
  variables?: EmailTemplateVariables,
): string {
  if (!variables) return text;
  let out = text;
  for (const [token, value] of Object.entries(variables)) {
    const regex = new RegExp(token.replace(/[{}]/g, "\\$&"), "g");
    out = out.replace(regex, () => String(value ?? ""));
  }
  return out;
}

function addWarningUnique(warnings: string[], message: string): void {
  if (!warnings.includes(message)) {
    warnings.push(message);
  }
}

function stripDangerousBlocks(rawHtml: string, warnings: string[]): string {
  let html = rawHtml;

  // Strip XML declarations and Word/MSO conditional comments
  html = html.replace(/<\?xml[\s\S]*?\?>/gi, "");
  html = html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");

  // Strip Office namespace tags (e.g. <o:p>, <w:WordDocument>) keeping inner text
  html = html.replace(/<\/?[a-z]+:[^>]*>/gi, "");

  // Explicitly detect & strip dangerous element blocks before CSS inlining
  const dangerousBlockRegex =
    /<(script|iframe|object|embed|svg|math|form|noscript|template|applet)\b[^>]*>[\s\S]*?<\/\1>/gi;
  if (dangerousBlockRegex.test(html)) {
    addWarningUnique(
      warnings,
      "Unsafe HTML elements (such as scripts, iframes, SVG, or forms) were removed.",
    );
    html = html.replace(dangerousBlockRegex, "");
  }
  const dangerousSelfClosingRegex =
    /<(script|iframe|object|embed|svg|math|form|input|button|select|textarea|meta|link|base)\b[^>]*\/?>/gi;
  if (dangerousSelfClosingRegex.test(html)) {
    addWarningUnique(
      warnings,
      "Unsafe HTML elements (such as scripts, iframes, inputs, or external links) were removed.",
    );
    html = html.replace(dangerousSelfClosingRegex, "");
  }

  return html;
}

function stripUnsafeCssRules(css: string): string {
  return css
    .replace(/@import[\s\S]*?;/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data):[^)]*\)/gi, "")
    .replace(/-moz-binding\s*:[^;]+;?/gi, "")
    .replace(/behavior\s*:[^;]+;?/gi, "");
}

function inlineStylesIfPresent(html: string, warnings: string[]): string {
  if (!/<style\b/i.test(html)) {
    return html;
  }

  const sanitizedStyleHtml = html.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
    (_match, cssContent: string) => {
      const cleaned = stripUnsafeCssRules(String(cssContent || ""));
      return `<style>${cleaned}</style>`;
    },
  );

  try {
    return juice(sanitizedStyleHtml, {
      removeStyleTags: true,
      preserveMediaQueries: false,
      preserveFontFaces: false,
      applyWidthAttributes: true,
      applyHeightAttributes: true,
      applyAttributesTableElements: true,
    });
  } catch {
    addWarningUnique(
      warnings,
      "Could not inline some CSS rules from <style>; please check your HTML syntax.",
    );
    return sanitizedStyleHtml.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  }
}

function extractBodyInnerHtml(html: string): string {
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return bodyMatch ? bodyMatch[1] : html;
}

function sanitizeEmailHtml(rawHtml: string, warnings: string[]): string {
  const noDangerous = stripDangerousBlocks(rawHtml, warnings);
  const inlined = inlineStylesIfPresent(noDangerous, warnings);
  const bodyOnly = extractBodyInnerHtml(inlined);

  // Detect event handlers, data: images, and javascript:/vbscript: links for warnings
  if (/\son[a-z]+\s*=/i.test(bodyOnly)) {
    addWarningUnique(warnings, "Inline event handler attributes (on*) were removed.");
  }
  if (/src\s*=\s*["']?\s*data:/i.test(bodyOnly)) {
    addWarningUnique(
      warnings,
      "Base64/data images were removed. Upload images with the Image button so they display in Gmail and Outlook.",
    );
  }
  if (/href\s*=\s*["']?\s*(?:javascript|vbscript|data):/i.test(bodyOnly)) {
    addWarningUnique(
      warnings,
      "Unsafe link URLs (javascript:, vbscript:, or data:) were removed.",
    );
  }

  const sanitized = sanitizeHtml(bodyOnly, {
    allowedTags: ALLOWED_EMAIL_TAGS,
    allowedAttributes: {
      "*": ["style", "align", "valign", "dir", "lang"],
      a: [
        "href",
        "title",
        "target",
        "rel",
        "data-email-button",
        "data-btn-bg",
        "data-btn-color",
        "data-btn-align",
        "data-btn-radius",
      ],
      img: ["src", "alt", "title", "width", "height", "border"],
      table: [
        "width",
        "height",
        "cellpadding",
        "cellspacing",
        "border",
        "bgcolor",
        "role",
        "summary",
      ],
      tr: ["bgcolor", "height"],
      th: [
        "width",
        "height",
        "colspan",
        "rowspan",
        "bgcolor",
        "scope",
        "nowrap",
      ],
      td: ["width", "height", "colspan", "rowspan", "bgcolor", "nowrap"],
      col: ["span", "width"],
      colgroup: ["span", "width"],
      font: ["color", "face", "size"],
      ol: ["start", "type"],
      li: ["value"],
      hr: ["width", "size", "color", "noshade"],
    },
    allowedStyles: ALL_STYLE_RULES,
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: {
      a: ["http", "https", "mailto", "tel"],
      img: ["http", "https"],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: (tagName, attribs) => {
        const nextAttribs = { ...attribs };
        if (nextAttribs.href) {
          const trimmedHref = nextAttribs.href.trim();
          if (!SAFE_URL_SCHEME_REGEX.test(trimmedHref)) {
            delete nextAttribs.href;
          } else {
            nextAttribs.href = trimmedHref;
            nextAttribs.target = "_blank";
            nextAttribs.rel = "noopener noreferrer";
          }
        }
        if (nextAttribs["data-email-button"] === "true") {
          const bg = nextAttribs["data-btn-bg"] || "#4f46e5";
          const color = nextAttribs["data-btn-color"] || "#ffffff";
          const align = nextAttribs["data-btn-align"] || "center";
          const radius = Number(nextAttribs["data-btn-radius"] ?? 6);
          nextAttribs["data-btn-bg"] = HEX_COLOR_ATTR_REGEX.test(bg)
            ? bg
            : "#4f46e5";
          nextAttribs["data-btn-color"] = HEX_COLOR_ATTR_REGEX.test(color)
            ? color
            : "#ffffff";
          nextAttribs["data-btn-align"] = ALIGN_ATTR_REGEX.test(align)
            ? align
            : "center";
          nextAttribs["data-btn-radius"] = String(
            Number.isFinite(radius) ? Math.min(32, Math.max(0, Math.round(radius))) : 6,
          );
        } else {
          delete nextAttribs["data-email-button"];
          delete nextAttribs["data-btn-bg"];
          delete nextAttribs["data-btn-color"];
          delete nextAttribs["data-btn-align"];
          delete nextAttribs["data-btn-radius"];
        }
        return { tagName, attribs: nextAttribs };
      },
      img: (tagName, attribs) => {
        const nextAttribs = { ...attribs };
        const src = (nextAttribs.src || "").trim();
        if (!SAFE_IMG_URL_REGEX.test(src)) {
          delete nextAttribs.src;
          return { tagName, attribs: nextAttribs };
        }
        nextAttribs.src = src;

        if (/^https?:\/\/(localhost|127\.0\.0\.1|\:\:1)(:\d+)?(\/|$)/i.test(src)) {
          addWarningUnique(
            warnings,
            "One or more image URLs point to localhost. Gmail and Outlook require a publicly reachable HTTPS URL.",
          );
        } else if (/^http:\/\//i.test(src)) {
          addWarningUnique(
            warnings,
            "One or more image URLs use HTTP instead of HTTPS. Gmail and Outlook work best with HTTPS image URLs.",
          );
        }

        if (!nextAttribs.alt) {
          nextAttribs.alt = "";
        }
        return { tagName, attribs: nextAttribs };
      },
      font: (_tagName, attribs) => {
        const styles: string[] = [];
        if (attribs.color && SAFE_COLOR_REGEX.test(attribs.color)) {
          styles.push(`color:${attribs.color}`);
        }
        if (attribs.face && SAFE_CSS_VALUE_REGEX.test(attribs.face)) {
          styles.push(`font-family:${attribs.face}`);
        }
        const nextAttribs: sanitizeHtml.Attributes = {};
        if (styles.length > 0) {
          nextAttribs.style = styles.join(";");
        }
        return {
          tagName: "span",
          attribs: nextAttribs,
        };
      },
      center: (_tagName, attribs) => ({
        tagName: "div",
        attribs: {
          ...attribs,
          style: [attribs.style, "text-align:center"].filter(Boolean).join(";"),
        },
      }),
    },
    exclusiveFilter: (frame) => {
      // Remove <img> tags that lost their src after validation
      if (frame.tag === "img" && !frame.attribs.src) {
        return true;
      }
      return false;
    },
  });

  return sanitized;
}

/**
 * Converts sanitized button anchors (<a data-email-button="true" ...>) into
 * Outlook/Gmail-safe presentation table buttons for final email output.
 */
function transformButtonsToEmailTables(html: string): string {
  return html.replace(
    /<a\b([^>]*\bdata-email-button="true"[^>]*)>([\s\S]*?)<\/a>/gi,
    (_match, attrString: string, labelHtml: string) => {
      const getAttr = (name: string): string => {
        const m = attrString.match(new RegExp(`\\b${name}="([^"]*)"`, "i"));
        return m ? m[1] : "";
      };

      const rawHref = getAttr("href");
      const href = SAFE_URL_SCHEME_REGEX.test(rawHref) ? rawHref : "";
      const bg = HEX_COLOR_ATTR_REGEX.test(getAttr("data-btn-bg"))
        ? getAttr("data-btn-bg")
        : "#4f46e5";
      const color = HEX_COLOR_ATTR_REGEX.test(getAttr("data-btn-color"))
        ? getAttr("data-btn-color")
        : "#ffffff";
      const align = ALIGN_ATTR_REGEX.test(getAttr("data-btn-align"))
        ? getAttr("data-btn-align")
        : "center";
      const radiusNum = Number(getAttr("data-btn-radius") || 6);
      const radius = Number.isFinite(radiusNum)
        ? Math.min(32, Math.max(0, Math.round(radiusNum)))
        : 6;

      if (!href) {
        return labelHtml;
      }

      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:16px 0;"><tr><td align="${align}" style="padding:0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td align="center" bgcolor="${bg}" style="background-color:${bg};border-radius:${radius}px;"><a href="${href}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;line-height:1.2;color:${color};text-decoration:none;border-radius:${radius}px;">${labelHtml}</a></td></tr></table></td></tr></table>`;
    },
  );
}

/**
 * Adds safe email-client inline default styles to bare elements that don't
 * already specify their own inline styles.
 */
function ensureBaselineInlineStyles(html: string): string {
  const applyDefaultStyle = (
    source: string,
    tag: string,
    defaults: string,
  ): string => {
    const regex = new RegExp(`<${tag}(\\s[^>]*?)?>`, "gi");
    return source.replace(regex, (fullMatch, rawAttrs = "") => {
      if (/\bstyle\s*=/i.test(rawAttrs)) {
        return fullMatch.replace(
          /\bstyle\s*=\s*"([^"]*)"/i,
          (_m: string, existing: string) => {
            const trimmed = existing.trim().replace(/;+$/, "");
            return `style="${defaults}${trimmed ? `;${trimmed}` : ""}"`;
          },
        );
      }
      return `<${tag}${rawAttrs} style="${defaults}">`;
    });
  };

  let out = html;
  out = applyDefaultStyle(
    out,
    "h1",
    "margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:bold;line-height:1.3;color:#0f172a",
  );
  out = applyDefaultStyle(
    out,
    "h2",
    "margin:18px 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;line-height:1.35;color:#0f172a",
  );
  out = applyDefaultStyle(
    out,
    "h3",
    "margin:16px 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:1.4;color:#0f172a",
  );
  out = applyDefaultStyle(
    out,
    "p",
    "margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b",
  );
  out = applyDefaultStyle(
    out,
    "ul",
    "margin:0 0 14px;padding-left:22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b",
  );
  out = applyDefaultStyle(
    out,
    "ol",
    "margin:0 0 14px;padding-left:22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b",
  );
  out = applyDefaultStyle(out, "li", "margin:0 0 6px");
  out = applyDefaultStyle(
    out,
    "blockquote",
    "margin:14px 0;padding:10px 16px;border-left:4px solid #cbd5e1;color:#475569;background-color:#f8fafc",
  );
  out = applyDefaultStyle(
    out,
    "hr",
    "border:0;border-top:1px solid #e2e8f0;margin:20px 0",
  );
  out = applyDefaultStyle(
    out,
    "table",
    "border-collapse:collapse;max-width:100%",
  );
  out = applyDefaultStyle(
    out,
    "th",
    "border:1px solid #cbd5e1;padding:8px 10px;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;text-align:left;color:#0f172a",
  );
  out = applyDefaultStyle(
    out,
    "td",
    "border:1px solid #cbd5e1;padding:8px 10px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1e293b;vertical-align:top",
  );
  out = applyDefaultStyle(
    out,
    "img",
    "max-width:100%;height:auto;border:0;display:block",
  );
  out = applyDefaultStyle(
    out,
    "a",
    "color:#4f46e5;text-decoration:underline",
  );

  // Strip table borders back off our own presentation layout button tables
  out = out.replace(
    /<table role="presentation"([^>]*?)style="([^"]*)"/gi,
    (_m, attrs: string, style: string) =>
      `<table role="presentation"${attrs}style="${style.replace(/border:[^;]+;?/gi, "")}"`,
  );

  return out;
}

function wrapInEmailShell(
  innerHtml: string,
  subject: string,
  preheader?: string,
): string {
  const safeTitle = escapeHtml(subject || "Email");
  const preheaderBlock = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1f5f9;opacity:0;">${escapeHtml(preheader)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <title>${safeTitle}</title>
  <style>
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #f1f5f9; }
    @media only screen and (max-width: 620px) {
      .tf-email-container { width: 100% !important; max-width: 100% !important; }
      .tf-email-content { padding: 20px 16px !important; }
      .tf-email-outer { padding: 12px 8px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  ${preheaderBlock}
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="tf-email-outer" style="border-collapse:collapse;background-color:#f1f5f9;margin:0;padding:24px 12px;">
    <tr>
      <td align="center" style="border:0;padding:24px 12px;background-color:#f1f5f9;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" class="tf-email-container" style="border-collapse:collapse;width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          <tr>
            <td class="tf-email-content" style="border:0;padding:28px 32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b;background-color:#ffffff;text-align:left;vertical-align:top;">
              ${innerHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function plainTextToHtmlParagraphs(text: string): string {
  const escaped = escapeHtml(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = escaped.split(/\n{2,}/);
  return blocks
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1e293b;">${block.replace(/\n/g, "<br />")}</p>`,
    )
    .join("\n");
}

function buildPlainTextFromHtml(html: string): string {
  return htmlToText(html, {
    wordwrap: 78,
    selectors: [
      { selector: "a", options: { hideLinkHrefIfSameAsText: true } },
      { selector: "img", format: "inline" },
      { selector: "table", options: { uppercaseHeaderCells: false } },
      { selector: "h1", options: { uppercase: false } },
      { selector: "h2", options: { uppercase: false } },
      { selector: "h3", options: { uppercase: false } },
    ],
  }).trim();
}

/**
 * Sanitizes template HTML for DB storage while keeping editable CTA button
 * markers (data-email-button / data-btn-*) and {{variable}} placeholders intact.
 */
export function sanitizeTemplateBodyForStorage(
  body: string,
  bodyFormat: EmailBodyFormat,
): { body: string; warnings: string[] } {
  const warnings: string[] = [];
  if (bodyFormat === "plain") {
    return { body: String(body ?? ""), warnings };
  }
  const sanitized = sanitizeEmailHtml(String(body ?? ""), warnings);
  return { body: sanitized, warnings };
}

/**
 * Full Email Center compiler: sanitizes HTML, inlines CSS, escapes template
 * variables, turns buttons into email-safe tables, wraps in a responsive 600px
 * table layout, and generates a matching plain-text alternative.
 */
export function compileEmailHtml(input: CompileEmailInput): CompiledEmail {
  const bodyFormat = normalizeBodyFormat(input.bodyFormat);
  const warnings: string[] = [];
  const finalSubject = personalizeSubject(input.subject, input.variables);

  if (bodyFormat === "plain") {
    const rawBody = String(input.body ?? "");
    const text = personalizePlainText(rawBody, input.variables).trim();
    const innerHtml = plainTextToHtmlParagraphs(text);
    const html = wrapInEmailShell(innerHtml, finalSubject, input.preheader);
    return { subject: finalSubject, html, text, bodyFormat, warnings };
  }

  // 1. Sanitize & inline CSS (leaving {{variable}} placeholders untouched)
  const sanitized = sanitizeEmailHtml(String(input.body ?? ""), warnings);

  // 2. Substitute template variables with HTML-escaped values (function replacer)
  const personalized = personalizeHtml(sanitized, input.variables);

  // 3. Apply email-safe baseline inline styles and table-based CTA buttons
  const withButtons = transformButtonsToEmailTables(personalized);
  const styledInner = ensureBaselineInlineStyles(withButtons);

  // Note: restore padding/border-0 cleanly on presentation button wrapper cells
  const cleanedInner = styledInner.replace(
    /<table role="presentation" cellpadding="0" cellspacing="0" border="0"([^>]*)>([\s\S]*?)<\/table>/gi,
    (match) =>
      match.replace(
        /<td([^>]*)style="border:1px solid #cbd5e1;padding:8px 10px;[^"]*"/gi,
        (_m, tdAttrs: string) => `<td${tdAttrs}style="border:0;padding:0;"`,
      ),
  );

  // 4. Wrap in email-client-friendly shell + generate plain-text fallback
  const html = wrapInEmailShell(cleanedInner, finalSubject, input.preheader);
  const text = buildPlainTextFromHtml(cleanedInner);

  return { subject: finalSubject, html, text, bodyFormat, warnings };
}

/**
 * Strips HTML tags for short plain-text card previews in Template Library.
 */
export function stripHtmlForSnippet(body: string, maxLength = 90): string {
  const text = htmlToText(String(body ?? ""), {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "h1", options: { uppercase: false } },
      { selector: "h2", options: { uppercase: false } },
      { selector: "h3", options: { uppercase: false } },
      { selector: "h4", options: { uppercase: false } },
      { selector: "h5", options: { uppercase: false } },
      { selector: "h6", options: { uppercase: false } },
    ],
  })
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

const PLAIN_URL_TOKEN_REGEX =
  /(^|[\s([{"'“‘«—–])((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;
const PLAIN_TRAILING_PUNCT_REGEX = /[.,!?;:]+$/;

function splitUrlTrailingPunctuation(raw: string): {
  url: string;
  trailing: string;
} {
  let url = raw;
  let trailing = "";

  while (url.length > 0) {
    if (PLAIN_TRAILING_PUNCT_REGEX.test(url)) {
      trailing = url[url.length - 1] + trailing;
      url = url.slice(0, -1);
      continue;
    }
    const openParens = (url.match(/\(/g) || []).length;
    const closeParens = (url.match(/\)/g) || []).length;
    if (closeParens > openParens && url.endsWith(")")) {
      trailing = ")" + trailing;
      url = url.slice(0, -1);
      continue;
    }
    const openBrackets = (url.match(/\[/g) || []).length;
    const closeBrackets = (url.match(/\]/g) || []).length;
    if (closeBrackets > openBrackets && url.endsWith("]")) {
      trailing = "]" + trailing;
      url = url.slice(0, -1);
      continue;
    }
    break;
  }

  return { url, trailing };
}

function toSafeHttpEmailHref(rawUrl: string): string | null {
  const isWww = /^www\./i.test(rawUrl);
  const candidate = isWww ? `https://${rawUrl}` : rawUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    if (isWww) {
      const afterWww = parsed.hostname.slice(4);
      if (
        !afterWww.includes(".") ||
        afterWww.startsWith(".") ||
        afterWww.endsWith(".")
      ) {
        return null;
      }
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Escapes plain text for safe HTML email output, preserves line breaks as <br />,
 * and turns http://, https://, and www. links into safe anchors that open in a
 * new tab with rel="noopener noreferrer" and wrap cleanly on mobile.
 * Never renders input as HTML and never allows javascript:, data:, or other schemes.
 */
export function linkifyPlainTextToHtml(text: string): string {
  const value = String(text ?? "");
  if (!value) return "";

  const parts: string[] = [];
  const regex = new RegExp(PLAIN_URL_TOKEN_REGEX.source, "gi");
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(value)) !== null) {
    const prefix = match[1] || "";
    const candidate = match[2] || "";
    const matchStart = match.index;
    const candidateStart = matchStart + prefix.length;

    if (candidateStart > lastIndex) {
      parts.push(
        escapeHtml(value.slice(lastIndex, candidateStart)).replace(
          /\r?\n/g,
          "<br />",
        ),
      );
    }

    const { url, trailing } = splitUrlTrailingPunctuation(candidate);
    const href = url ? toSafeHttpEmailHref(url) : null;

    if (href) {
      parts.push(
        `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="color:#4f46e5;text-decoration:underline;word-break:break-word;overflow-wrap:anywhere;">${escapeHtml(url)}</a>`,
      );
      if (trailing) {
        parts.push(escapeHtml(trailing));
      }
    } else {
      parts.push(escapeHtml(candidate).replace(/\r?\n/g, "<br />"));
    }

    lastIndex = matchStart + match[0].length;
  }

  if (lastIndex < value.length) {
    parts.push(escapeHtml(value.slice(lastIndex)).replace(/\r?\n/g, "<br />"));
  }

  return parts.join("");
}

/**
 * Truncates plain text to maxLen without chopping an http://, https://, or www.
 * URL in half across the boundary (extends up to maxLen + extraUrlAllowance).
 */
export function truncatePreservingUrls(
  text: string | null | undefined,
  maxLen = 180,
  extraUrlAllowance = 320,
): string {
  if (!text) return "";
  if (text.length <= maxLen) return text;
  const regex = new RegExp(PLAIN_URL_TOKEN_REGEX.source, "gi");
  let cutAt = maxLen;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const start = match.index + (match[1] || "").length;
    const end = match.index + match[0].length;
    if (start < maxLen && end > maxLen) {
      cutAt = Math.min(end, maxLen + extraUrlAllowance);
      break;
    }
    if (start >= maxLen) break;
  }
  return text.slice(0, cutAt);
}
