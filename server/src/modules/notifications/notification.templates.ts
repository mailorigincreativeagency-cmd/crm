import { config } from "../../config/index";
import {
  escapeHtml,
  linkifyPlainTextToHtml,
  truncatePreservingUrls,
} from "../email/email.html";
import { sanitizeNotificationLink } from "./notification.catalog";
import { truncateSafe } from "../../utils/safeText";

function buildFullUrl(relativePath?: string | null): string {
  const safePath = sanitizeNotificationLink(relativePath) || "/dashboard/notifications";
  const base = config.frontendUrl.replace(/\/+$/, "");
  return `${base}${safePath}`;
}

function buildBrandedShell(options: {
  workspaceName: string;
  heading: string;
  preheader?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const prefsUrl = buildFullUrl("/dashboard/settings?tab=notifications");
  const safeWorkspace = escapeHtml(options.workspaceName || "Origin CRM");
  const safeHeading = escapeHtml(options.heading);
  const safePreheader = options.preheader ? escapeHtml(options.preheader) : "";

  const ctaHtml =
    options.ctaLabel && options.ctaUrl
      ? `
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 8px;">
          <tr>
            <td align="center" bgcolor="#059669" style="border-radius:8px;background-color:#059669;">
              <a href="${escapeHtml(options.ctaUrl)}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">
                ${escapeHtml(options.ctaLabel)}
              </a>
            </td>
          </tr>
        </table>
      `
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${safeHeading}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
  ${safePreheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>` : ""}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f4f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:20px 28px;background-color:#0f172a;color:#ffffff;">
              <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">Origin CRM</div>
              <div style="margin-top:2px;font-size:12px;color:#cbd5e1;">${safeWorkspace}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#0f172a;">${safeHeading}</h1>
              ${options.bodyHtml}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #e4e4e7;background-color:#fafafa;font-size:12px;line-height:1.6;color:#71717a;">
              You received this notification from <strong>${safeWorkspace}</strong> on Origin CRM.<br />
              <a href="${escapeHtml(prefsUrl)}" style="color:#059669;text-decoration:underline;">Manage notification preferences</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildNotificationEmail(input: {
  workspaceName: string;
  recipientName: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  ctaLabel?: string;
  linkifyBody?: boolean;
}): { subject: string; htmlBody: string; textBody: string } {
  const fullUrl = buildFullUrl(input.linkUrl);
  const renderedBody = input.body
    ? input.linkifyBody
      ? linkifyPlainTextToHtml(input.body)
      : escapeHtml(input.body).replace(/\n/g, "<br />")
    : "";
  const safeBody = input.body
    ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.65;color:#334155;word-break:break-word;overflow-wrap:anywhere;">${renderedBody}</p>`
    : "";

  const htmlBody = buildBrandedShell({
    workspaceName: input.workspaceName,
    heading: input.title,
    preheader: input.body || input.title,
    bodyHtml: `
      <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">Hi <strong>${escapeHtml(input.recipientName || "there")}</strong>,</p>
      ${safeBody}
    `,
    ctaLabel: input.ctaLabel || "Open in Origin CRM",
    ctaUrl: fullUrl,
  });

  const textLines = [
    `Origin CRM (${input.workspaceName})`,
    "",
    `Hi ${input.recipientName || "there"},`,
    "",
    input.title,
    ...(input.body ? ["", input.body] : []),
    "",
    `${input.ctaLabel || "Open in Origin CRM"}: ${fullUrl}`,
    "",
    `Manage notification preferences: ${buildFullUrl("/dashboard/settings?tab=notifications")}`,
  ];

  return {
    subject: truncateSafe(input.title, 250),
    htmlBody,
    textBody: textLines.join("\n"),
  };
}

export interface DigestEntry {
  category: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  createdAt: Date;
}

const CATEGORY_LABELS: Record<string, string> = {
  task: "Tasks",
  hr: "HR & Requests",
  company: "Company",
  system: "System",
  direct: "Messages",
};

export function buildDailyDigestEmail(input: {
  workspaceName: string;
  recipientName: string;
  localDate: string;
  items: DigestEntry[];
}): { subject: string; htmlBody: string; textBody: string } {
  const grouped = new Map<string, DigestEntry[]>();
  for (const item of input.items) {
    const list = grouped.get(item.category) || [];
    list.push(item);
    grouped.set(item.category, list);
  }

  const sectionsHtml: string[] = [];
  const sectionsText: string[] = [];

  for (const [category, entries] of grouped.entries()) {
    const catLabel = CATEGORY_LABELS[category] || category;
    sectionsText.push(`--- ${catLabel} ---`);

    const rowsHtml = entries.map((entry) => {
      const url = buildFullUrl(entry.linkUrl);
      const isCompanyAnnouncement = entry.category === "company";
      const snippet = entry.body
        ? isCompanyAnnouncement
          ? entry.body.length > 140
            ? (() => {
                const kept = truncatePreservingUrls(entry.body, 137);
                return kept.length < entry.body.length ? `${kept}...` : kept;
              })()
            : entry.body
          : truncateSafe(entry.body, 140, "...")
        : "";
      sectionsText.push(`• ${entry.title}${snippet ? ` — ${snippet}` : ""} (${url})`);

      const snippetHtml = snippet
        ? isCompanyAnnouncement
          ? linkifyPlainTextToHtml(snippet)
          : escapeHtml(snippet)
        : "";

      return `
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
            <a href="${escapeHtml(url)}" style="font-size:14px;font-weight:600;color:#0f172a;text-decoration:none;">
              ${escapeHtml(entry.title)}
            </a>
            ${snippet ? `<div style="margin-top:3px;font-size:12px;line-height:1.5;color:#64748b;word-break:break-word;overflow-wrap:anywhere;">${snippetHtml}</div>` : ""}
          </td>
        </tr>
      `;
    });

    sectionsHtml.push(`
      <div style="margin:18px 0 6px;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#059669;margin-bottom:4px;">
          ${escapeHtml(catLabel)} (${entries.length})
        </div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
          ${rowsHtml.join("")}
        </table>
      </div>
    `);
    sectionsText.push("");
  }

  const subject = `Your Origin CRM Daily Digest — ${input.items.length} update${input.items.length === 1 ? "" : "s"} (${input.localDate})`;
  const htmlBody = buildBrandedShell({
    workspaceName: input.workspaceName,
    heading: `Daily Digest (${input.localDate})`,
    preheader: `${input.items.length} unread update(s) in ${input.workspaceName}`,
    bodyHtml: `
      <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">
        Hi <strong>${escapeHtml(input.recipientName || "there")}</strong>, here are your <strong>${input.items.length}</strong> recent updates in <strong>${escapeHtml(input.workspaceName)}</strong>.
      </p>
      ${sectionsHtml.join("")}
    `,
    ctaLabel: "Open Notification Center",
    ctaUrl: buildFullUrl("/dashboard/notifications"),
  });

  const textBody = [
    `Origin CRM Daily Digest (${input.workspaceName} — ${input.localDate})`,
    "",
    `Hi ${input.recipientName || "there"}, here are your ${input.items.length} recent updates:`,
    "",
    ...sectionsText,
    `Open Notification Center: ${buildFullUrl("/dashboard/notifications")}`,
    `Manage notification preferences: ${buildFullUrl("/dashboard/settings?tab=notifications")}`,
  ].join("\n");

  return { subject, htmlBody, textBody };
}
