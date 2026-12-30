"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useBackHandler } from "@/hooks/use-back-handler";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Ask the top dialog to close, exactly as Escape would: a dialog that may not
 * close right now (a payment in flight, a request being sent) refuses it the
 * same way. Used by the Android back button and the swipe-down gesture.
 */
export function dismissTopDialog() {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
}

const DRAG_IGNORE = "button,a,input,textarea,select,label,[role=tab],[role=radio],[role=option]";

/**
 * Swipe a bottom sheet down to close it, like a native sheet. Spread the
 * handlers on the sheet's grabber or header: a drag that starts on a button
 * or field is left alone, so taps on Close/Back are never swallowed.
 */
export function useSheetDrag() {
  const drag = React.useRef<{ y: number; id: number; el: HTMLElement; dy: number } | null>(null);
  const settle = (el: HTMLElement, close: boolean) => {
    el.style.transition = "translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    if (close) {
      dismissTopDialog();
      // A sheet that refused to close (busy) springs back.
      window.setTimeout(() => {
        if (el.isConnected && el.getAttribute("data-state") === "open") el.style.translate = "";
      }, 60);
    } else el.style.translate = "";
    window.setTimeout(() => {
      el.style.transition = "";
    }, 220);
  };
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if ((event.target as HTMLElement).closest(DRAG_IGNORE)) return;
      const el = event.currentTarget.closest<HTMLElement>("[role=dialog]");
      if (!el || window.matchMedia("(min-width: 640px)").matches) return;
      drag.current = { y: event.clientY, id: event.pointerId, el, dy: 0 };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      d.dy = Math.max(0, event.clientY - d.y);
      d.el.style.transition = "none";
      d.el.style.translate = `0 ${d.dy}px`;
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      drag.current = null;
      settle(d.el, d.dy > Math.min(120, d.el.offsetHeight * 0.25));
    },
    onPointerCancel: () => {
      const d = drag.current;
      drag.current = null;
      if (d) settle(d.el, false);
    },
  };
}

/** The grab bar at the top of a bottom sheet: drag it down to close. */
export function SheetGrabber({ className }: { className?: string }) {
  const drag = useSheetDrag();
  return (
    <div
      aria-hidden
      {...drag}
      className={cn(
        "flex h-5 w-full shrink-0 touch-none items-end justify-center sm:hidden",
        className,
      )}
    >
      <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
    </div>
  );
}

function BackCloses() {
  // The Android back button closes the top dialog (it refuses while busy).
  useBackHandler(true, () => {
    dismissTopDialog();
  });
  return null;
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showCloseButton?: boolean;
    overlayClassName?: string | undefined;
  }
>(({ className, children, showCloseButton = true, overlayClassName, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay className={overlayClassName} />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:rounded-lg",
        className,
      )}
      {...props}
    >
      <BackCloses />
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 z-20 h-11 w-11 rounded-lg text-muted-foreground"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </Button>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
