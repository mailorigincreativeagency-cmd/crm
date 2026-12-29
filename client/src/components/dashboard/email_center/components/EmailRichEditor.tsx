import React, { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle, Color } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import {
  Table,
  TableRow,
  TableHeader,
  TableCell,
} from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Link as LinkIcon,
  Unlink,
  Image as ImageIcon,
  Table as TableIcon,
  Plus,
  Trash2,
  SquareMousePointer,
  Code,
  Eye,
  Monitor,
  Smartphone,
  FileText,
  Undo2,
  Redo2,
  AlertTriangle,
  Loader2,
  Upload,
  Palette,
  Highlighter,
  Quote,
  Minus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import apiClient from "@/api/client";
import { toast } from "sonner";
import type { EmailBodyFormat } from "@/types/types";
import { EmailButton } from "./EmailButtonExtension";
import { cleanPastedRichTextHtml } from "../utils/pasteCleanup";
import "./EmailRichEditor.css";

export const EMAIL_TEMPLATE_VARIABLES = [
  "{{employee_name}}",
  "{{email}}",
  "{{team}}",
  "{{department}}",
  "{{start_date}}",
  "{{end_date}}",
  "{{meeting_time}}",
  "{{manager_name}}",
];

interface EmailRichEditorProps {
  value: string;
  onChange: (value: string) => void;
  bodyFormat: EmailBodyFormat;
  onBodyFormatChange?: (format: EmailBodyFormat) => void;
  subject?: string;
  placeholder?: string;
  disabled?: boolean;
  minHeight?: string;
  showPreviewButton?: boolean;
}

interface PreviewResult {
  subject: string;
  html: string;
  text: string;
  warnings: string[];
}

const COLOR_PRESETS = [
  "#0f172a",
  "#334155",
  "#64748b",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#0284c7",
  "#4f46e5",
  "#9333ea",
  "#db2777",
  "#ffffff",
];

const HIGHLIGHT_PRESETS = [
  "#fef08a",
  "#bbf7d0",
  "#bfdbfe",
  "#ddd6fe",
  "#fecaca",
  "#fed7aa",
  "#e2e8f0",
];

const SAFE_LINK_REGEX = /^(https?:|mailto:|tel:)/i;
const SAFE_IMG_REGEX = /^https?:\/\//i;

export const EmailRichEditor: React.FC<EmailRichEditorProps> = ({
  value,
  onChange,
  bodyFormat,
  onBodyFormatChange,
  subject = "",
  placeholder = "Write your email here...",
  disabled = false,
  minHeight = "240px",
  showPreviewButton = true,
}) => {
  const [editorMode, setEditorMode] = useState<"visual" | "source">("visual");
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // Dialog states
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("https://");

  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  const [buttonDialogOpen, setButtonDialogOpen] = useState(false);
  const [buttonLabel, setButtonLabel] = useState("View Details");
  const [buttonUrl, setButtonUrl] = useState("https://");
  const [buttonBg, setButtonBg] = useState("#4f46e5");
  const [buttonTextColor, setButtonTextColor] = useState("#ffffff");
  const [buttonAlign, setButtonAlign] = useState<"left" | "center" | "right">(
    "center",
  );
  const [buttonRadius, setButtonRadius] = useState(6);

  // Preview states
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">(
    "desktop",
  );
  const [previewTab, setPreviewTab] = useState<"html" | "text">("html");
  const [previewData, setPreviewData] = useState<PreviewResult | null>(null);

  const uploadEmailImage = async (file: File): Promise<string | null> => {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(file.type)) {
      toast.error("Only JPG, PNG, WebP, or GIF images are allowed (no SVG).");
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Email images must be 5 MB or smaller.");
      return null;
    }

    const formData = new FormData();
    formData.append("image", file);

    setIsUploadingImage(true);
    try {
      const response = await apiClient.post("/email/images", formData);
      if (response.data?.success && response.data?.data?.url) {
        if (response.data.data.warning) {
          toast.warning(response.data.data.warning, { duration: 7000 });
        }
        return response.data.data.url as string;
      }
      toast.error(response.data?.error || "Failed to upload image.");
      return null;
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error || "Failed to upload email image.",
      );
      return null;
    } finally {
      setIsUploadingImage(false);
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            rel: "noopener noreferrer",
            target: "_blank",
          },
          validate: (href) => SAFE_LINK_REGEX.test(href),
        },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      Table.configure({
        resizable: false,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Image.configure({
        allowBase64: false,
        inline: false,
      }),
      Placeholder.configure({
        placeholder,
      }),
      EmailButton,
    ],
    content: value || "",
    editable: !disabled,
    editorProps: {
      transformPastedHTML: (html) => cleanPastedRichTextHtml(html),
      handlePaste: (view, event) => {
        const items = Array.from(event.clipboardData?.items || []);
        const imageItem = items.find((i) => i.type.startsWith("image/"));
        if (imageItem) {
          const file = imageItem.getAsFile();
          if (file) {
            event.preventDefault();
            toast.info(
              "Uploading pasted image (email images are viewable by anyone with the link)...",
            );
            void uploadEmailImage(file).then((url) => {
              if (!url) return;
              const { schema } = view.state;
              const node = schema.nodes.image?.create({ src: url, alt: file.name });
              if (node) {
                view.dispatch(view.state.tr.replaceSelectionWith(node));
              }
            });
            return true;
          }
        }
        return false;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files || []);
        const imageFile = files.find((f) => f.type.startsWith("image/"));
        if (imageFile) {
          event.preventDefault();
          toast.info(
            "Uploading dropped image (email images are viewable by anyone with the link)...",
          );
          void uploadEmailImage(imageFile).then((url) => {
            if (!url) return;
            const pos = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            const node = view.state.schema.nodes.image?.create({
              src: url,
              alt: imageFile.name,
            });
            if (node) {
              const tr = pos
                ? view.state.tr.insert(pos.pos, node)
                : view.state.tr.replaceSelectionWith(node);
              view.dispatch(tr);
            }
          });
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: current }) => {
      onBodyFormatChange?.("html");
      onChange(current.getHTML());
    },
  });

  // Keep editable state synced
  useEffect(() => {
    if (editor) {
      editor.setEditable(!disabled);
    }
  }, [editor, disabled]);

  // Sync external value changes (e.g., template selection or clearing after send)
  useEffect(() => {
    if (!editor) return;
    if (editorMode === "visual") {
      const currentHtml = editor.getHTML();
      const incoming = value || "";
      if (incoming === "" && currentHtml !== "<p></p>" && currentHtml !== "") {
        editor.commands.setContent("", { emitUpdate: false });
      } else if (incoming !== currentHtml && !editor.isFocused) {
        editor.commands.setContent(incoming, { emitUpdate: false });
      }
    }
  }, [value, editor, editorMode]);

  const handleToggleMode = (nextMode: "visual" | "source") => {
    if (nextMode === editorMode) return;
    if (nextMode === "source") {
      if (editor) {
        onChange(editor.getHTML());
      }
      onBodyFormatChange?.("html");
      setEditorMode("source");
    } else {
      if (editor) {
        editor.commands.setContent(value || "", { emitUpdate: false });
      }
      setEditorMode("visual");
    }
  };

  const handleOpenLinkDialog = () => {
    if (!editor) return;
    const currentHref = editor.getAttributes("link").href || "https://";
    setLinkUrl(currentHref);
    setLinkDialogOpen(true);
  };

  const handleSaveLink = () => {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      setLinkDialogOpen(false);
      return;
    }
    if (!SAFE_LINK_REGEX.test(trimmed)) {
      toast.error("Link URL must start with https://, http://, mailto:, or tel:");
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: trimmed })
      .run();
    setLinkDialogOpen(false);
  };

  const handleImageFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = "";
    }
    if (!file) return;

    const uploadedUrl = await uploadEmailImage(file);
    if (!uploadedUrl) return;

    if (editorMode === "source") {
      const safeAlt = (imageAlt || file.name).replace(/"/g, "&quot;");
      onChange(
        `${value}\n<p><img src="${uploadedUrl}" alt="${safeAlt}" style="max-width:100%;height:auto;" /></p>`,
      );
      setImageDialogOpen(false);
      setImageUrl("");
      setImageAlt("");
      return;
    }

    if (editor) {
      editor
        .chain()
        .focus()
        .setImage({ src: uploadedUrl, alt: imageAlt || file.name })
        .run();
    }
    setImageDialogOpen(false);
    setImageUrl("");
    setImageAlt("");
  };

  const handleInsertImageByUrl = () => {
    const trimmed = imageUrl.trim();
    if (!SAFE_IMG_REGEX.test(trimmed)) {
      toast.error("Image URL must start with https:// or http:// (base64 is not allowed).");
      return;
    }
    if (editorMode === "source") {
      const safeAlt = imageAlt.replace(/"/g, "&quot;");
      onChange(
        `${value}\n<p><img src="${trimmed}" alt="${safeAlt}" style="max-width:100%;height:auto;" /></p>`,
      );
    } else if (editor) {
      editor.chain().focus().setImage({ src: trimmed, alt: imageAlt }).run();
    }
    setImageDialogOpen(false);
    setImageUrl("");
    setImageAlt("");
  };

  const handleInsertButton = () => {
    const trimmedUrl = buttonUrl.trim();
    const trimmedLabel = buttonLabel.trim() || "Click Here";
    if (!SAFE_LINK_REGEX.test(trimmedUrl)) {
      toast.error("Button URL must start with https://, http://, mailto:, or tel:");
      return;
    }
    if (editorMode === "source") {
      const safeLabel = trimmedLabel.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      onChange(
        `${value}\n<p><a data-email-button="true" data-btn-bg="${buttonBg}" data-btn-color="${buttonTextColor}" data-btn-align="${buttonAlign}" data-btn-radius="${buttonRadius}" href="${trimmedUrl}">${safeLabel}</a></p>`,
      );
    } else if (editor) {
      editor
        .chain()
        .focus()
        .insertEmailButton({
          label: trimmedLabel,
          href: trimmedUrl,
          bgColor: buttonBg,
          textColor: buttonTextColor,
          align: buttonAlign,
          borderRadius: buttonRadius,
        })
        .run();
    }
    setButtonDialogOpen(false);
  };

  const handleInsertVariable = (token: string) => {
    onBodyFormatChange?.("html");
    if (editorMode === "source") {
      onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}${token}`);
    } else if (editor) {
      editor.chain().focus().insertContent(token).run();
    }
  };

  const handleOpenPreview = async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const response = await apiClient.post("/email/preview", {
        subject,
        body: editorMode === "visual" && editor ? editor.getHTML() : value,
        bodyFormat,
      });
      if (response.data?.success) {
        setPreviewData(response.data.data);
      } else {
        toast.error(response.data?.error || "Failed to generate preview");
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error || "Failed to generate email preview",
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const toolBtnClass = (active = false) =>
    `h-7 w-7 p-0 cursor-pointer ${active ? "bg-primary/15 text-primary" : ""}`;

  return (
    <div className="space-y-2">
      {/* Mode + Preview Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border p-0.5 bg-muted/40">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleToggleMode("visual")}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
              editorMode === "visual"
                ? "bg-background shadow-sm text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Visual Editor
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleToggleMode("source")}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
              editorMode === "source"
                ? "bg-background shadow-sm text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Code className="h-3.5 w-3.5" />
            HTML Source
          </button>
        </div>

        <div className="flex items-center gap-2">
          {showPreviewButton && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 cursor-pointer"
              onClick={handleOpenPreview}
              disabled={disabled}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </Button>
          )}
        </div>
      </div>

      {/* Editor Container */}
      <div className="border rounded-lg overflow-hidden bg-background">
        {/* Toolbar */}
        {editorMode === "visual" && editor && (
          <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 p-1.5">
            {/* Undo / Redo */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass()}
              onClick={() => editor.chain().focus().undo().run()}
              disabled={disabled || !editor.can().undo()}
              title="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass()}
              onClick={() => editor.chain().focus().redo().run()}
              disabled={disabled || !editor.can().redo()}
              title="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>

            <div className="mx-1 h-4 w-px bg-border" />

            {/* Headings */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("heading", { level: 1 }))}
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 1 }).run()
              }
              disabled={disabled}
              title="Heading 1"
            >
              <Heading1 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("heading", { level: 2 }))}
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
              disabled={disabled}
              title="Heading 2"
            >
              <Heading2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("heading", { level: 3 }))}
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 3 }).run()
              }
              disabled={disabled}
              title="Heading 3"
            >
              <Heading3 className="h-3.5 w-3.5" />
            </Button>

            <div className="mx-1 h-4 w-px bg-border" />

            {/* Marks */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("bold"))}
              onClick={() => editor.chain().focus().toggleBold().run()}
              disabled={disabled}
              title="Bold"
            >
              <Bold className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("italic"))}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              disabled={disabled}
              title="Italic"
            >
              <Italic className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("underline"))}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              disabled={disabled}
              title="Underline"
            >
              <UnderlineIcon className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("strike"))}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              disabled={disabled}
              title="Strikethrough"
            >
              <Strikethrough className="h-3.5 w-3.5" />
            </Button>

            {/* Text Color */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={toolBtnClass()}
                  disabled={disabled}
                  title="Text color"
                >
                  <Palette className="h-3.5 w-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-48 p-2" align="start">
                <p className="text-xs font-medium mb-1.5">Text Color</p>
                <div className="grid grid-cols-6 gap-1.5">
                  {COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      title={color}
                      className="h-5 w-5 rounded border border-border cursor-pointer"
                      style={{ backgroundColor: color }}
                      onClick={() => editor.chain().focus().setColor(color).run()}
                    />
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    type="color"
                    className="h-7 w-10 p-0.5 cursor-pointer"
                    onChange={(e) =>
                      editor.chain().focus().setColor(e.target.value).run()
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs flex-1"
                    onClick={() => editor.chain().focus().unsetColor().run()}
                  >
                    Reset
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            {/* Highlight Color */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={toolBtnClass(editor.isActive("highlight"))}
                  disabled={disabled}
                  title="Highlight color"
                >
                  <Highlighter className="h-3.5 w-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-48 p-2" align="start">
                <p className="text-xs font-medium mb-1.5">Highlight</p>
                <div className="grid grid-cols-7 gap-1">
                  {HIGHLIGHT_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      title={color}
                      className="h-5 w-5 rounded border border-border cursor-pointer"
                      style={{ backgroundColor: color }}
                      onClick={() =>
                        editor.chain().focus().toggleHighlight({ color }).run()
                      }
                    />
                  ))}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs w-full mt-2"
                  onClick={() => editor.chain().focus().unsetHighlight().run()}
                >
                  Remove Highlight
                </Button>
              </PopoverContent>
            </Popover>

            <div className="mx-1 h-4 w-px bg-border" />

            {/* Alignment */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive({ textAlign: "left" }))}
              onClick={() => editor.chain().focus().setTextAlign("left").run()}
              disabled={disabled}
              title="Align left"
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive({ textAlign: "center" }))}
              onClick={() =>
                editor.chain().focus().setTextAlign("center").run()
              }
              disabled={disabled}
              title="Align center"
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive({ textAlign: "right" }))}
              onClick={() => editor.chain().focus().setTextAlign("right").run()}
              disabled={disabled}
              title="Align right"
            >
              <AlignRight className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(
                editor.isActive({ textAlign: "justify" }),
              )}
              onClick={() =>
                editor.chain().focus().setTextAlign("justify").run()
              }
              disabled={disabled}
              title="Justify"
            >
              <AlignJustify className="h-3.5 w-3.5" />
            </Button>

            <div className="mx-1 h-4 w-px bg-border" />

            {/* Lists / Quote / HR */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("bulletList"))}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              disabled={disabled}
              title="Bullet list"
            >
              <List className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("orderedList"))}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              disabled={disabled}
              title="Numbered list"
            >
              <ListOrdered className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("blockquote"))}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              disabled={disabled}
              title="Quote"
            >
              <Quote className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass()}
              onClick={() => editor.chain().focus().setHorizontalRule().run()}
              disabled={disabled}
              title="Divider line"
            >
              <Minus className="h-3.5 w-3.5" />
            </Button>

            <div className="mx-1 h-4 w-px bg-border" />

            {/* Links */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass(editor.isActive("link"))}
              onClick={handleOpenLinkDialog}
              disabled={disabled}
              title="Insert/edit link"
            >
              <LinkIcon className="h-3.5 w-3.5" />
            </Button>
            {editor.isActive("link") && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={toolBtnClass()}
                onClick={() => editor.chain().focus().unsetLink().run()}
                disabled={disabled}
                title="Remove link"
              >
                <Unlink className="h-3.5 w-3.5" />
              </Button>
            )}

            {/* Table menu */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={toolBtnClass(editor.isActive("table"))}
                  disabled={disabled}
                  title="Table"
                >
                  <TableIcon className="h-3.5 w-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-48 p-1.5" align="start">
                <div className="flex flex-col gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="justify-start h-7 text-xs"
                    onClick={() =>
                      editor
                        .chain()
                        .focus()
                        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                        .run()
                    }
                  >
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> Insert 3x3 Table
                  </Button>
                  {editor.isActive("table") && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 text-xs"
                        onClick={() =>
                          editor.chain().focus().addRowAfter().run()
                        }
                      >
                        Add Row Below
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 text-xs"
                        onClick={() =>
                          editor.chain().focus().deleteRow().run()
                        }
                      >
                        Delete Row
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 text-xs"
                        onClick={() =>
                          editor.chain().focus().addColumnAfter().run()
                        }
                      >
                        Add Column Right
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 text-xs"
                        onClick={() =>
                          editor.chain().focus().deleteColumn().run()
                        }
                      >
                        Delete Column
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 text-xs text-destructive"
                        onClick={() =>
                          editor.chain().focus().deleteTable().run()
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete Table
                      </Button>
                    </>
                  )}
                </div>
              </PopoverContent>
            </Popover>

            {/* CTA Button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass()}
              onClick={() => setButtonDialogOpen(true)}
              disabled={disabled}
              title="Insert CTA button"
            >
              <SquareMousePointer className="h-3.5 w-3.5" />
            </Button>

            {/* Image */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolBtnClass()}
              onClick={() => setImageDialogOpen(true)}
              disabled={disabled || isUploadingImage}
              title="Insert image"
            >
              {isUploadingImage ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        )}

        {/* Source mode toolbar helper */}
        {editorMode === "source" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-50/70 dark:bg-amber-950/30 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
            <span>
              Custom HTML mode: &lt;style&gt; rules are inlined and unsafe
              scripts/tags/base64 images are sanitized by the server.
            </span>
            <div className="flex gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-xs"
                onClick={() => setButtonDialogOpen(true)}
                disabled={disabled}
              >
                + Button
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-xs"
                onClick={() => setImageDialogOpen(true)}
                disabled={disabled}
              >
                + Image
              </Button>
            </div>
          </div>
        )}

        {/* Editor body */}
        {editorMode === "visual" ? (
          <div
            className="email-rich-editor overflow-y-auto"
            style={{ minHeight, maxHeight: "480px" }}
          >
            <EditorContent editor={editor} />
          </div>
        ) : (
          <Textarea
            value={value}
            onChange={(e) => {
              onBodyFormatChange?.("html");
              onChange(e.target.value);
            }}
            disabled={disabled}
            placeholder="<h1>Hello {{employee_name}}</h1><p>Write custom HTML here...</p>"
            className="border-0 rounded-none font-mono text-xs focus-visible:ring-0"
            style={{ minHeight }}
          />
        )}
      </div>

      {/* Variables bar */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <span className="text-xs text-muted-foreground mr-1">Variables:</span>
        {EMAIL_TEMPLATE_VARIABLES.map((token) => (
          <Badge
            key={token}
            variant="outline"
            className="cursor-pointer text-[11px] font-mono hover:bg-primary/10"
            onClick={() => !disabled && handleInsertVariable(token)}
          >
            {token}
          </Badge>
        ))}
      </div>

      {/* ====================== LINK DIALOG ====================== */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Insert Link</DialogTitle>
            <DialogDescription>
              Use https://, http://, mailto:, or tel: URLs.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="email-link-url">URL</Label>
            <Input
              id="email-link-url"
              placeholder="https://example.com"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setLinkDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleSaveLink}>
              Apply Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ====================== IMAGE DIALOG ====================== */}
      <Dialog open={imageDialogOpen} onOpenChange={setImageDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Insert Email Image</DialogTitle>
            <DialogDescription>
              Upload JPG, PNG, WebP, or GIF (max 5 MB) or paste an HTTPS image
              URL. Base64 images are not embedded.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <p>
              <strong>Public link warning:</strong> Uploaded email images are
              viewable by anyone with the link so Gmail and Outlook can display
              them. Do not upload private or sensitive documents.
            </p>
          </div>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="email-image-alt">Alt text (optional)</Label>
              <Input
                id="email-image-alt"
                placeholder="Describe the image..."
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Upload from computer</Label>
              <input
                ref={imageFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleImageFileSelect}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full cursor-pointer"
                disabled={isUploadingImage}
                onClick={() => imageFileInputRef.current?.click()}
              >
                {isUploadingImage ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="mr-2 h-4 w-4" />
                    Upload Image (JPG, PNG, WebP, GIF)
                  </>
                )}
              </Button>
            </div>

            <div className="relative py-1 text-center text-xs text-muted-foreground">
              — or use an external URL —
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email-image-url">Image URL</Label>
              <Input
                id="email-image-url"
                placeholder="https://example.com/banner.png"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setImageDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleInsertImageByUrl}
              disabled={!imageUrl.trim() || isUploadingImage}
            >
              Insert URL
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ====================== CTA BUTTON DIALOG ====================== */}
      <Dialog open={buttonDialogOpen} onOpenChange={setButtonDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Insert Call-to-Action Button</DialogTitle>
            <DialogDescription>
              Rendered as an Outlook &amp; Gmail-compatible table button.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="btn-label">Button Label</Label>
              <Input
                id="btn-label"
                value={buttonLabel}
                onChange={(e) => setButtonLabel(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="btn-url">Button URL</Label>
              <Input
                id="btn-url"
                placeholder="https://example.com"
                value={buttonUrl}
                onChange={(e) => setButtonUrl(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="btn-bg">Background Color</Label>
                <Input
                  id="btn-bg"
                  type="color"
                  className="h-9 w-full p-1 cursor-pointer"
                  value={buttonBg}
                  onChange={(e) => setButtonBg(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="btn-text">Text Color</Label>
                <Input
                  id="btn-text"
                  type="color"
                  className="h-9 w-full p-1 cursor-pointer"
                  value={buttonTextColor}
                  onChange={(e) => setButtonTextColor(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Alignment</Label>
                <Select
                  value={buttonAlign}
                  onValueChange={(v) =>
                    setButtonAlign(v as "left" | "center" | "right")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="left">Left</SelectItem>
                    <SelectItem value="center">Center</SelectItem>
                    <SelectItem value="right">Right</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="btn-radius">Border Radius (px)</Label>
                <Input
                  id="btn-radius"
                  type="number"
                  min={0}
                  max={32}
                  value={buttonRadius}
                  onChange={(e) => setButtonRadius(Number(e.target.value) || 0)}
                />
              </div>
            </div>

            <div className="rounded-md border bg-muted/30 p-3">
              <p className="text-[11px] text-muted-foreground mb-2">Preview:</p>
              <div style={{ textAlign: buttonAlign }}>
                <span
                  style={{
                    display: "inline-block",
                    padding: "10px 22px",
                    backgroundColor: buttonBg,
                    color: buttonTextColor,
                    borderRadius: `${buttonRadius}px`,
                    fontWeight: 600,
                    fontSize: "14px",
                  }}
                >
                  {buttonLabel || "Click Here"}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setButtonDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleInsertButton}>
              Insert Button
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ====================== PREVIEW DIALOG ====================== */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <span>Email Preview</span>
              <div className="inline-flex rounded-md border p-0.5 bg-muted/40">
                <button
                  type="button"
                  onClick={() => setPreviewViewport("desktop")}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs cursor-pointer ${
                    previewViewport === "desktop"
                      ? "bg-background shadow-sm text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport("mobile")}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs cursor-pointer ${
                    previewViewport === "mobile"
                      ? "bg-background shadow-sm text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" /> Mobile (375px)
                </button>
              </div>
            </DialogTitle>
            <DialogDescription>
              Rendered using the exact server sanitizer, CSS inliner, and email
              wrapper with sample variable values.
            </DialogDescription>
          </DialogHeader>

          {previewLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : previewData ? (
            <div className="flex-1 overflow-hidden flex flex-col gap-3 min-h-0">
              {previewData.warnings?.length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-1">
                  {previewData.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs text-muted-foreground border-b pb-2">
                <strong>Subject:</strong> {previewData.subject || "(No subject)"}
              </div>

              <Tabs
                value={previewTab}
                onValueChange={(v) => setPreviewTab(v as "html" | "text")}
                className="flex-1 flex flex-col min-h-0"
              >
                <TabsList className="w-fit">
                  <TabsTrigger value="html">HTML Email</TabsTrigger>
                  <TabsTrigger value="text">Plain Text Version</TabsTrigger>
                </TabsList>

                <TabsContent
                  value="html"
                  className="flex-1 overflow-auto rounded-md border bg-slate-100 p-4 flex justify-center min-h-[380px]"
                >
                  <iframe
                    title="Email Preview"
                    sandbox=""
                    srcDoc={previewData.html}
                    className="bg-white rounded-md shadow-sm border transition-all"
                    style={{
                      width: previewViewport === "mobile" ? "375px" : "100%",
                      maxWidth: previewViewport === "mobile" ? "375px" : "700px",
                      minHeight: "420px",
                      height: "55vh",
                    }}
                  />
                </TabsContent>

                <TabsContent
                  value="text"
                  className="flex-1 overflow-auto rounded-md border bg-muted/30 p-4 min-h-[380px]"
                >
                  <pre className="whitespace-pre-wrap font-mono text-xs text-foreground">
                    {previewData.text || "(Empty plain-text body)"}
                  </pre>
                </TabsContent>
              </Tabs>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreviewOpen(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
