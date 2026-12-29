import { Node, mergeAttributes } from "@tiptap/core";

export interface EmailButtonAttributes {
  label: string;
  href: string;
  bgColor: string;
  textColor: string;
  align: "left" | "center" | "right";
  borderRadius: number;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    emailButton: {
      insertEmailButton: (attrs: EmailButtonAttributes) => ReturnType;
    };
  }
}

/**
 * Custom TipTap block node for email CTA buttons.
 * Serializes as <a data-email-button="true" ...>Label</a> which survives
 * server template sanitization and is converted into an Outlook/Gmail-safe
 * presentation table button when compiling previews and outgoing emails.
 */
export const EmailButton = Node.create({
  name: "emailButton",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      label: {
        default: "Click Here",
        parseHTML: (el) => el.textContent?.trim() || "Click Here",
      },
      href: {
        default: "https://",
        parseHTML: (el) => el.getAttribute("href") || "https://",
      },
      bgColor: {
        default: "#4f46e5",
        parseHTML: (el) => el.getAttribute("data-btn-bg") || "#4f46e5",
      },
      textColor: {
        default: "#ffffff",
        parseHTML: (el) => el.getAttribute("data-btn-color") || "#ffffff",
      },
      align: {
        default: "center",
        parseHTML: (el) => {
          const val = el.getAttribute("data-btn-align");
          return val === "left" || val === "right" ? val : "center";
        },
      },
      borderRadius: {
        default: 6,
        parseHTML: (el) => {
          const n = Number(el.getAttribute("data-btn-radius") ?? 6);
          return Number.isFinite(n) ? n : 6;
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'a[data-email-button="true"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const label = String(HTMLAttributes.label || "Click Here");
    const href = String(HTMLAttributes.href || "https://");
    const bgColor = String(HTMLAttributes.bgColor || "#4f46e5");
    const textColor = String(HTMLAttributes.textColor || "#ffffff");
    const align = String(HTMLAttributes.align || "center");
    const radius = Number(HTMLAttributes.borderRadius ?? 6);

    return [
      "a",
      mergeAttributes({
        href,
        "data-email-button": "true",
        "data-btn-bg": bgColor,
        "data-btn-color": textColor,
        "data-btn-align": align,
        "data-btn-radius": String(radius),
        style: `display:inline-block;padding:10px 22px;background-color:${bgColor};color:${textColor};border-radius:${radius}px;font-weight:600;text-decoration:none;`,
      }),
      label,
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const wrapper = document.createElement("div");
      wrapper.contentEditable = "false";
      wrapper.style.textAlign = node.attrs.align || "center";
      wrapper.style.margin = "14px 0";

      const btn = document.createElement("a");
      btn.href = node.attrs.href || "#";
      btn.target = "_blank";
      btn.rel = "noopener noreferrer";
      btn.textContent = node.attrs.label || "Click Here";
      btn.style.display = "inline-block";
      btn.style.padding = "10px 22px";
      btn.style.backgroundColor = node.attrs.bgColor || "#4f46e5";
      btn.style.color = node.attrs.textColor || "#ffffff";
      btn.style.borderRadius = `${node.attrs.borderRadius ?? 6}px`;
      btn.style.fontWeight = "600";
      btn.style.fontSize = "14px";
      btn.style.textDecoration = "none";
      btn.style.cursor = "pointer";
      btn.addEventListener("click", (e) => e.preventDefault());

      wrapper.appendChild(btn);
      return { dom: wrapper };
    };
  },

  addCommands() {
    return {
      insertEmailButton:
        (attrs: EmailButtonAttributes) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },
});
