"use client";

import { FormSheetContent, useBackToClose } from "@/components/form-sheet";
import { useActionState, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CategoryIcon } from "@/components/category-icon";
import type { Category } from "@/db/schema";
import { categoryIcons } from "@/lib/category-icons";
import { deleteCategory, saveCategory } from "./actions";

type CategoryRow = Pick<Category, "id" | "name" | "kind" | "icon">;

/** "Add category" for a kind with no category; "Rename" with one. */
export function CategoryForm({ kind, category }: { kind: Category["kind"]; category?: CategoryRow }) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, setOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={category ? "ghost" : "default"} size="sm">
          {category ? <Pencil /> : <Plus />}
          {category ? "Rename" : "Add category"}
        </Button>
      </DialogTrigger>
      <FormSheetContent title={category ? "Rename category" : `Add ${kind} category`} description={kind === "spending" ? "Where your money goes, like Food or Rent." : "Where your money comes from, like Salary."}>
        <Fields kind={kind} category={category} onSaved={() => setOpen(false)} />
      </FormSheetContent>
    </Dialog>
  );
}

// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function Fields({ kind, category, onSaved }: { kind: Category["kind"]; category?: CategoryRow; onSaved: () => void }) {
  const [state, action, pending] = useActionState(saveCategory, {});
  useEffect(() => {
    if (state.ok) onSaved();
  }, [state, onSaved]);

  return (
    <form action={action} className="grid grid-cols-1 gap-4">
      {category && <input type="hidden" name="id" value={category.id} />}
      <input type="hidden" name="kind" value={kind} />
      <div className="grid grid-cols-1 gap-2">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          name="name"
          defaultValue={state.values?.name ?? category?.name}
          aria-invalid={!!state.errors?.name}
          aria-describedby={state.errors?.name ? "name-error" : undefined}
        />
        {state.errors?.name && <p id="name-error" className="text-sm text-destructive">{state.errors.name}</p>}
      </div>
      <fieldset className="grid grid-cols-1 gap-2">
        <legend className="mb-2 text-sm font-medium">Icon</legend>
        <div className="grid grid-cols-6 gap-2">
          {[{ key: "", label: "Generic" }, ...categoryIcons].map((item) => (
            <label key={item.key} title={item.label} className="grid size-11 cursor-pointer place-items-center rounded-lg has-[:checked]:ring-2 has-[:checked]:ring-primary has-[:focus-visible]:ring-2">
              <input type="radio" name="icon" value={item.key} defaultChecked={item.key === (state.values?.icon ?? category?.icon ?? "")} className="sr-only" aria-label={item.label} />
              <CategoryIcon icon={item.key} />
            </label>
          ))}
        </div>
      </fieldset>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : category ? "Save" : "Add category"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteCategory({ category }: { category: CategoryRow }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Trash2 />
          Remove
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {category.name}?</DialogTitle>
          <DialogDescription>Entries keep their amounts and show as Uncategorized. Its budget history goes too. This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        <form
          action={async (formData) => {
            await deleteCategory(formData);
            setOpen(false);
          }}
        >
          <input type="hidden" name="id" value={category.id} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive">
              Remove category
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
