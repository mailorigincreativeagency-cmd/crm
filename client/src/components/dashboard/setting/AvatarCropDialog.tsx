import React, { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { responsiveDialogClass } from "../shared";

const VIEWPORT_SIZE = 256;
const OUTPUT_SIZE = 512;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

interface AvatarCropDialogProps {
  open: boolean;
  file: File | null;
  isUploading: boolean;
  onCancel: () => void;
  onConfirm: (blob: Blob, filename: string) => void;
}

export function AvatarCropDialog({
  open,
  file,
  isUploading,
  onCancel,
  onConfirm,
}: AvatarCropDialogProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!file || !open) {
      setImageUrl(null);
      setNaturalSize(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setError(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file, open]);

  const baseScale = naturalSize
    ? Math.max(VIEWPORT_SIZE / naturalSize.w, VIEWPORT_SIZE / naturalSize.h)
    : 1;
  const renderedWidth = naturalSize ? naturalSize.w * baseScale * zoom : VIEWPORT_SIZE;
  const renderedHeight = naturalSize ? naturalSize.h * baseScale * zoom : VIEWPORT_SIZE;

  const clampOffset = (x: number, y: number, w: number, h: number) => {
    const maxX = Math.max(0, (w - VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (h - VIEWPORT_SIZE) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZoom = Math.max(1, Math.min(3, nextZoom));
    setZoom(clampedZoom);
    if (naturalSize) {
      const nextW = naturalSize.w * baseScale * clampedZoom;
      const nextH = naturalSize.h * baseScale * clampedZoom;
      setOffset((prev) => clampOffset(prev.x, prev.y, nextW, nextH));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !naturalSize) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(
      clampOffset(
        dragRef.current.originX + dx,
        dragRef.current.originY + dy,
        renderedWidth,
        renderedHeight,
      ),
    );
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleSave = async () => {
    if (!imgRef.current || !naturalSize) return;
    setIsExporting(true);
    setError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setError("Could not initialize image cropper.");
        return;
      }

      const scaleToNatural = naturalSize.w / renderedWidth;
      const imgLeft = VIEWPORT_SIZE / 2 - renderedWidth / 2 + offset.x;
      const imgTop = VIEWPORT_SIZE / 2 - renderedHeight / 2 + offset.y;

      const srcX = Math.max(0, (0 - imgLeft) * scaleToNatural);
      const srcY = Math.max(0, (0 - imgTop) * scaleToNatural);
      const srcSize = Math.min(
        naturalSize.w - srcX,
        naturalSize.h - srcY,
        VIEWPORT_SIZE * scaleToNatural,
      );

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        imgRef.current,
        srcX,
        srcY,
        srcSize,
        srcSize,
        0,
        0,
        OUTPUT_SIZE,
        OUTPUT_SIZE,
      );

      const exportBlob = (mime: string, quality: number) =>
        new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, mime, quality),
        );

      let blob = await exportBlob("image/webp", 0.88);
      let filename = "avatar.webp";

      if (!blob || blob.type !== "image/webp") {
        blob = await exportBlob("image/jpeg", 0.9);
        filename = "avatar.jpg";
      }

      if (!blob) {
        setError("Failed to export cropped image.");
        return;
      }

      if (blob.size > MAX_UPLOAD_BYTES) {
        blob = await exportBlob("image/jpeg", 0.78);
        filename = "avatar.jpg";
      }

      if (!blob || blob.size > MAX_UPLOAD_BYTES) {
        setError("Cropped image exceeds 2 MB. Please choose a smaller image.");
        return;
      }

      onConfirm(blob, filename);
    } catch {
      setError("Failed to crop image. Please try another file.");
    } finally {
      setIsExporting(false);
    }
  };

  const busy = isExporting || isUploading;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>Crop Profile Picture</DialogTitle>
          <DialogDescription>
            Drag to reposition and zoom to frame a square photo (saved as 512×512).
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-4 py-4 sm:px-6">
          <div
            className="relative overflow-hidden rounded-lg border border-border bg-muted select-none touch-none cursor-grab active:cursor-grabbing"
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {imageUrl ? (
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Crop preview"
                draggable={false}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
                  setOffset({ x: 0, y: 0 });
                }}
                onError={() =>
                  setError("Could not read this image. Please choose a valid JPG, PNG, or WebP.")
                }
                style={{
                  position: "absolute",
                  width: renderedWidth,
                  height: renderedHeight,
                  left: VIEWPORT_SIZE / 2 - renderedWidth / 2 + offset.x,
                  top: VIEWPORT_SIZE / 2 - renderedHeight / 2 + offset.y,
                  maxWidth: "none",
                }}
              />
            ) : null}
            {/* Subtle circular guide mask */}
            <div
              className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/80 dark:ring-white/60"
              style={{ boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)" }}
            />
          </div>

          <div className="flex w-full max-w-[256px] items-center gap-2">
            <ZoomOut className="h-4 w-4 text-muted-foreground shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              aria-label="Zoom level"
              className="w-full accent-primary cursor-pointer"
            />
            <ZoomIn className="h-4 w-4 text-muted-foreground shrink-0" />
          </div>

          {error ? (
            <p className="text-xs text-destructive text-center">{error}</p>
          ) : null}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={busy || !naturalSize}
            className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                Saving...
              </>
            ) : (
              "Save Picture"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
