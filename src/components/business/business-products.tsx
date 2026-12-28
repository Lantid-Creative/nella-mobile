import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, Minus, Plus, Search } from "lucide-react";
import { biz, naira, type BizProduct, type BizRole } from "@/lib/business-api";
import { hasNativeCamera, takeNativePhoto } from "@/lib/native-camera";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BizButton,
  BizCard,
  BizEmpty,
  BizError,
  BizField,
  BizLoading,
  errorWords,
  inputClass,
} from "./business-ui";
import { koboFromTyped } from "./business-money";

/** A product photo as the dashboard takes it: JPEG, at most 1200px, as a data URL. */
export async function photoDataUrl(file: File, max = 1200): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That photo could not be read. Try another one."));
      el.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("That photo could not be read. Try another one.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Pick a photo: the phone's camera or gallery in the app, a file in the browser. */
export async function pickPhoto(source: "camera" | "library"): Promise<File | null> {
  if (hasNativeCamera()) {
    const r = await takeNativePhoto(source);
    if (r.kind === "photo") return r.file;
    if (r.kind === "denied")
      throw new Error("Allow Nella to use the camera in your phone’s settings.");
    if (r.kind === "failed") throw new Error("That photo could not be used. Try again.");
    return null;
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    if (source === "camera") input.capture = "environment";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/**
 * Products: find one, change its price or stock, switch it on or off, add a
 * new one with a photo. Owner and Manager edit; a cashier counts stock
 * (+ / −). Products sold in options are edited on the website.
 */
export function ProductsPanel({ businessId, role }: { businessId: string; role: BizRole }) {
  const q = useQuery({ queryKey: ["biz", businessId, "products"], queryFn: biz.products });
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<BizProduct | null>(null);
  const [adding, setAdding] = useState(false);
  const canEdit = role === "Owner" || role === "Manager";
  const list = useMemo(() => {
    const all = (q.data || []).filter((p) => !p.archivedAt);
    const s = search.trim().toLowerCase();
    return s ? all.filter((p) => p.name.toLowerCase().includes(s)) : all;
  }, [q.data, search]);
  if (q.isLoading) return <BizLoading />;
  if (q.error) return <BizError text={errorWords(q.error)} />;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Find a product</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(inputClass, "pl-9")}
            placeholder="Find a product"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {canEdit ? (
          <BizButton className="w-auto shrink-0 px-4" onClick={() => setAdding(true)}>
            <Plus />
            Add
          </BizButton>
        ) : null}
      </div>
      {list.length ? (
        list.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setEditing(p)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left"
          >
            <div className="min-w-0">
              <p
                className={cn(
                  "truncate font-semibold",
                  !p.active && "text-muted-foreground line-through",
                )}
              >
                {p.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {naira(p.priceMinor)}
                {p.options.length ? ` · ${p.options.length} options` : ""}
                {!p.active ? " · not for sale" : ""}
              </p>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                p.stock <= 0 ? "bg-destructive/10 text-destructive" : "bg-muted",
              )}
            >
              {p.stock} in stock
            </span>
          </button>
        ))
      ) : (
        <BizEmpty
          title={search ? "No product with that name" : "No products yet"}
          {...(canEdit ? { text: "Tap Add to put your first product in." } : {})}
        />
      )}
      <ProductSheet
        product={editing ? ((q.data || []).find((p) => p.id === editing.id) ?? editing) : null}
        businessId={businessId}
        canEdit={canEdit}
        onClose={() => setEditing(null)}
      />
      <AddProductSheet open={adding} businessId={businessId} onClose={() => setAdding(false)} />
    </div>
  );
}

function ProductSheet({
  product,
  businessId,
  canEdit,
  onClose,
}: {
  product: BizProduct | null;
  businessId: string;
  canEdit: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [price, setPrice] = useState("");
  const [count, setCount] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  if (product && product.id !== lastId) {
    setLastId(product.id);
    setPrice(String((product.priceMinor || 0) / 100));
    setCount(String(product.stock));
    setMessage(null);
  }
  const refresh = () => void qc.invalidateQueries({ queryKey: ["biz", businessId] });
  const act = useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      refresh();
      setMessage("Saved.");
    },
  });
  const hasOptions = !!product?.options.length;
  const run = (fn: () => Promise<unknown>) => {
    setMessage(null);
    act.mutate(fn);
  };
  const photo = async (source: "camera" | "library") => {
    if (!product) return;
    try {
      const file = await pickPhoto(source);
      if (!file) return;
      const data = await photoDataUrl(file);
      run(() => biz.productPhoto(product.id, data));
    } catch (e) {
      setMessage(errorWords(e));
    }
  };
  return (
    <Dialog open={product !== null} onOpenChange={(o) => !o && !act.isPending && onClose()}>
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">{product?.name}</DialogTitle>
        {product ? (
          <div className="space-y-4">
            {hasOptions ? (
              <BizCard className="text-sm text-muted-foreground">
                This product is sold in options. Change its options, prices and stock on the website
                dashboard.
              </BizCard>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Stock</p>
                  <div className="flex items-center gap-2">
                    <BizButton
                      variant="outline"
                      className="size-11 p-0"
                      aria-label="One less"
                      disabled={act.isPending || product.stock <= 0}
                      onClick={() => run(() => biz.changeStock(product.id, -1))}
                    >
                      <Minus />
                    </BizButton>
                    <span className="w-12 text-center text-lg font-bold">{product.stock}</span>
                    <BizButton
                      variant="outline"
                      className="size-11 p-0"
                      aria-label="One more"
                      disabled={act.isPending}
                      onClick={() => run(() => biz.changeStock(product.id, 1))}
                    >
                      <Plus />
                    </BizButton>
                  </div>
                </div>
                {canEdit ? (
                  <>
                    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                      <BizField label="Exact count">
                        <input
                          className={inputClass}
                          inputMode="numeric"
                          value={count}
                          onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
                        />
                      </BizField>
                      <BizButton
                        variant="outline"
                        className="w-auto px-4"
                        disabled={act.isPending || count === "" || Number(count) === product.stock}
                        onClick={() => run(() => biz.setStock(product.id, Number(count)))}
                      >
                        Set
                      </BizButton>
                    </div>
                    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                      <BizField label="Price (₦)">
                        <input
                          className={inputClass}
                          inputMode="decimal"
                          value={price}
                          onChange={(e) => setPrice(e.target.value)}
                        />
                      </BizField>
                      <BizButton
                        variant="outline"
                        className="w-auto px-4"
                        disabled={
                          act.isPending ||
                          Number.isNaN(koboFromTyped(price)) ||
                          koboFromTyped(price) === product.priceMinor
                        }
                        onClick={() =>
                          run(() =>
                            biz.saveProduct({ id: product.id, priceMinor: koboFromTyped(price) }),
                          )
                        }
                      >
                        Save
                      </BizButton>
                    </div>
                  </>
                ) : null}
              </>
            )}
            {canEdit ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <BizButton
                    variant="outline"
                    disabled={act.isPending}
                    onClick={() => void photo("camera")}
                  >
                    <Camera />
                    Take photo
                  </BizButton>
                  <BizButton
                    variant="outline"
                    disabled={act.isPending}
                    onClick={() => void photo("library")}
                  >
                    <ImagePlus />
                    From gallery
                  </BizButton>
                </div>
                <BizButton
                  variant="ghost"
                  disabled={act.isPending}
                  onClick={() => run(() => biz.toggleProduct(product.id))}
                >
                  {product.active ? "Stop selling it (switch off)" : "Start selling it again"}
                </BizButton>
              </>
            ) : null}
            <BizError text={act.error ? errorWords(act.error) : null} />
            {message && !act.error ? (
              <p role="status" className="text-sm text-muted-foreground">
                {message}
              </p>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AddProductSheet({
  open,
  businessId,
  onClose,
}: {
  open: boolean;
  businessId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () => {
      const p = await biz.saveProduct({
        name: name.trim(),
        priceMinor: koboFromTyped(price),
        stock: Number(stock || 0),
      });
      if (photo) await biz.productPhoto(p.id, await photoDataUrl(photo.file));
      return p;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["biz", businessId] });
      close(true);
    },
  });
  const close = (force = false) => {
    if (add.isPending && !force) return;
    setName("");
    setPrice("");
    setStock("");
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
    setPhotoError(null);
    add.reset();
    onClose();
  };
  const choose = async (source: "camera" | "library") => {
    setPhotoError(null);
    try {
      const file = await pickPhoto(source);
      if (!file) return;
      if (photo) URL.revokeObjectURL(photo.url);
      setPhoto({ file, url: URL.createObjectURL(file) });
    } catch (e) {
      setPhotoError(errorWords(e));
    }
  };
  const ready = name.trim().length > 1 && !Number.isNaN(koboFromTyped(price));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl">
        <DialogTitle className="break-words pr-10 leading-snug">Add a product</DialogTitle>
        <div className="space-y-3">
          <BizField label="Name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
          </BizField>
          <div className="grid grid-cols-2 gap-2">
            <BizField label="Price (₦)">
              <input
                className={inputClass}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </BizField>
            <BizField label="In stock">
              <input
                className={inputClass}
                inputMode="numeric"
                value={stock}
                onChange={(e) => setStock(e.target.value.replace(/\D/g, ""))}
              />
            </BizField>
          </div>
          {photo ? (
            <img
              src={photo.url}
              alt="The product photo"
              className="h-32 w-full rounded-xl object-cover"
            />
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <BizButton variant="outline" onClick={() => void choose("camera")}>
              <Camera />
              Take photo
            </BizButton>
            <BizButton variant="outline" onClick={() => void choose("library")}>
              <ImagePlus />
              From gallery
            </BizButton>
          </div>
          <BizError text={photoError || (add.error ? errorWords(add.error) : null)} />
          <BizButton busy={add.isPending} disabled={!ready} onClick={() => add.mutate()}>
            Add product
          </BizButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
