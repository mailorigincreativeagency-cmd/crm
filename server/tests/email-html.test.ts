import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";

// Isolated env before importing config/assets
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.DATABASE_URL ||= "mysql://test:test@localhost:3306/test_db";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";
process.env.EMAIL_IMAGES_DIR ||= path.join(os.tmpdir(), "origin-crm-email-assets-unit");

import {
  compileEmailHtml,
  sanitizeTemplateBodyForStorage,
  stripHtmlForSnippet,
} from "../src/modules/email/email.html";
import {
  detectEmailImageType,
  resolveSafeEmailAssetPath,
  isLocalAssetBaseUrl,
} from "../src/modules/email/email.assets";

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const VALID_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);
const VALID_GIF = Buffer.from("GIF89a\x01\x00\x01\x00\x80\x00\x00", "binary");
const SVG_PAYLOAD = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe("Email Center HTML Compiler & Sanitizer", () => {
  test("strips scripts, iframes, svg, event handlers, javascript: links, and base64 images", () => {
    const dirty = `
      <h1>Welcome</h1>
      <script>alert("xss")</script>
      <iframe src="https://evil.test"></iframe>
      <svg><circle onload="alert(1)"/></svg>
      <p onclick="alert(1)">Hello <a href="javascript:alert(1)">Bad</a></p>
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="inline" />
      <img src="https://cdn.example.com/logo.png" alt="logo" />
    `;
    const result = compileEmailHtml({
      subject: "Security Test",
      body: dirty,
      bodyFormat: "html",
    });

    assert.equal(result.html.includes("<script"), false);
    assert.equal(result.html.includes("<iframe"), false);
    assert.equal(result.html.includes("<svg"), false);
    assert.equal(result.html.includes("onclick="), false);
    assert.equal(result.html.includes("javascript:"), false);
    assert.equal(result.html.includes("data:image/png"), false);
    assert.equal(result.html.includes("https://cdn.example.com/logo.png"), true);
    assert.ok(result.warnings.length >= 2, "Expected warnings for stripped unsafe HTML/base64");
  });

  test("escapes template variables in HTML and guards against '$' replacement patterns and subject CRLF", () => {
    const result = compileEmailHtml({
      subject: "Hello {{employee_name}}\r\nBcc: evil@attacker.test",
      body: "<p>Hi {{employee_name}} from {{team}}!</p>",
      bodyFormat: "html",
      variables: {
        "{{employee_name}}": '<img src=x onerror=alert(1)> $& $$',
        "{{team}}": "R&D",
      },
    });

    assert.equal(result.html.includes("<img src=x"), false);
    assert.equal(result.html.includes("&lt;img src=x onerror=alert(1)&gt; $&amp; $$"), true);
    assert.equal(result.html.includes("R&amp;D"), true);
    assert.equal(result.subject.includes("\r"), false);
    assert.equal(result.subject.includes("\n"), false);
    assert.equal(result.subject.includes("<img src=x"), true, "Subject should be plain text (unescaped)");
    assert.equal(result.text.includes("R&D"), true);
  });

  test("inlines CSS from <style> tags, converts CTA buttons to email tables, and generates plain text", () => {
    const source = `
      <style>
        .lead { color: #1d4ed8; font-size: 18px; }
      </style>
      <p class="lead">Check out our update.</p>
      <a data-email-button="true" data-btn-bg="#16a34a" data-btn-color="#ffffff" data-btn-align="left" data-btn-radius="8" href="https://example.com/docs">Read Docs</a>
    `;

    const result = compileEmailHtml({
      subject: "Monthly Update",
      body: source,
      bodyFormat: "html",
    });

    assert.equal(result.html.includes("color:#1d4ed8") || result.html.includes("color: #1d4ed8"), true);
    assert.equal(result.html.includes('bgcolor="#16a34a"'), true);
    assert.equal(result.html.includes('role="presentation"'), true);
    assert.equal(result.html.includes("https://example.com/docs"), true);
    assert.equal(result.html.includes("<!DOCTYPE html>"), true);
    assert.equal(result.text.includes("Check out our update."), true);
    assert.equal(result.text.includes("Read Docs"), true);
    assert.equal(result.text.includes("https://example.com/docs"), true);
  });

  test("legacy plain-text mode preserves line breaks as <p> and <br> and escapes HTML", () => {
    const result = compileEmailHtml({
      subject: "Legacy Notice",
      body: "Hi {{employee_name}},\nLine 2 <unsafe>\n\nParagraph 2",
      bodyFormat: "plain",
      variables: { "{{employee_name}}": "Sam" },
    });

    assert.equal(result.html.includes("Hi Sam,<br />Line 2 &lt;unsafe&gt;"), true);
    assert.equal(result.html.includes("Paragraph 2"), true);
    assert.equal(result.text, "Hi Sam,\nLine 2 <unsafe>\n\nParagraph 2");
  });

  test("template storage sanitizer keeps editable button markers and {{variables}} intact", () => {
    const saved = sanitizeTemplateBodyForStorage(
      '<p>Hi {{employee_name}}</p><a data-email-button="true" data-btn-bg="#4f46e5" data-btn-color="#fff" data-btn-align="center" data-btn-radius="6" href="https://example.com">Open</a><script>bad()</script>',
      "html",
    );
    assert.equal(saved.body.includes("{{employee_name}}"), true);
    assert.equal(saved.body.includes('data-email-button="true"'), true);
    assert.equal(saved.body.includes("<script"), false);
    assert.equal(stripHtmlForSnippet("<h1>Hello <b>World</b></h1><p>Test</p>"), "Hello World Test");
  });

  test("Word and Google Docs pasted HTML preserves basic formatting and strips Office/Docs cruft", () => {
    const wordHtml = `
      <?xml version="1.0"?>
      <!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]-->
      <h2 style="mso-margin-top-alt:auto;color:#1e40af;text-align:center;">Quarterly Plan<o:p></o:p></h2>
      <p class="MsoNormal"><b>Bold</b>, <i>italic</i>, <u>underline</u>, and <a href="https://example.com">link</a>.<o:p></o:p></p>
      <ul><li>First item</li><li>Second item</li></ul>
      <table border="1"><tr><th>Col A</th><th>Col B</th></tr><tr><td>Val 1</td><td>Val 2</td></tr></table>
    `;
    const docsHtml = `
      <b style="font-weight:normal;" id="docs-internal-guid-abc123">
        <p dir="ltr" style="line-height:1.38;margin-top:0pt;"><span style="font-size:11pt;color:#dc2626;font-weight:700;font-style:italic;text-decoration:underline;">Docs Highlight</span></p>
        <ol><li><span style="color:#0f172a;">Step one</span></li></ol>
      </b>
    `;

    for (const sample of [wordHtml, docsHtml]) {
      const compiled = compileEmailHtml({
        subject: "Paste Test",
        body: sample,
        bodyFormat: "html",
      });
      assert.equal(compiled.html.includes("mso-margin-top-alt"), false);
      assert.equal(compiled.html.includes("<o:p"), false);
      assert.equal(compiled.html.includes("WordDocument"), false);
    }

    const compiledWord = compileEmailHtml({ subject: "Word", body: wordHtml, bodyFormat: "html" });
    assert.equal(compiledWord.html.includes("Quarterly Plan"), true);
    assert.equal(compiledWord.html.includes("color:#1e40af"), true);
    assert.equal(compiledWord.html.includes("text-align:center"), true);
    assert.equal(compiledWord.html.includes("<b>Bold</b>"), true);
    assert.equal(compiledWord.html.includes("<i>italic</i>"), true);
    assert.equal(compiledWord.html.includes("<u>underline</u>"), true);
    assert.equal(compiledWord.html.includes("<li>First item</li>") || /<li\b[^>]*>First item<\/li>/.test(compiledWord.html), true);
    assert.equal(compiledWord.html.includes("Col A"), true);

    const compiledDocs = compileEmailHtml({ subject: "Docs", body: docsHtml, bodyFormat: "html" });
    assert.equal(compiledDocs.html.includes("Docs Highlight"), true);
    assert.equal(compiledDocs.html.includes("color:#dc2626"), true);
    assert.equal(compiledDocs.html.includes("font-weight:700"), true);
    assert.equal(compiledDocs.html.includes("font-style:italic"), true);
    assert.equal(compiledDocs.html.includes("text-decoration:underline"), true);
    assert.equal(compiledDocs.html.includes("Step one"), true);
  });
});

describe("Email Center Public Image Asset Helpers", () => {
  test("validates image magic bytes and rejects SVG/spoofed files", () => {
    assert.equal(detectEmailImageType(VALID_PNG)?.ext, "png");
    assert.equal(detectEmailImageType(VALID_JPG)?.ext, "jpg");
    assert.equal(detectEmailImageType(VALID_WEBP)?.ext, "webp");
    assert.equal(detectEmailImageType(VALID_GIF)?.ext, "gif");
    assert.equal(detectEmailImageType(SVG_PAYLOAD), null);
    assert.equal(detectEmailImageType(Buffer.from("not an image at all")), null);
  });

  test("rejects path traversal and private upload filenames", () => {
    assert.equal(resolveSafeEmailAssetPath("../avatars/secret.png"), null);
    assert.equal(resolveSafeEmailAssetPath("reimbursements/receipt.pdf"), null);
    assert.equal(resolveSafeEmailAssetPath("11111111-1111-1111-1111-111111111111.svg"), null);
    const validPath = resolveSafeEmailAssetPath("11111111-1111-1111-1111-111111111111.png");
    assert.ok(validPath && validPath.endsWith("11111111-1111-1111-1111-111111111111.png"));
  });

  test("detects localhost base URLs for Gmail/Outlook warning", () => {
    assert.equal(isLocalAssetBaseUrl("http://localhost:5000"), true);
    assert.equal(isLocalAssetBaseUrl("http://127.0.0.1:5000"), true);
    assert.equal(isLocalAssetBaseUrl("https://api.example.com"), false);
  });
});
