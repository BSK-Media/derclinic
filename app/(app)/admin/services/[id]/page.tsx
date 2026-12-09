"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ServicePatientsTable } from "@/components/service-patients-table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPLNFromGrosze, parsePLNToGrosze } from "@/lib/money";
import { EFFECTIVE_NOW, EffectiveFromSelect, effectiveFromValue, type EffectiveFromState } from "@/components/effective-from-select";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

type EditableField =
  | "name"
  | "category"
  | "categoryColor"
  | "description"
  | "durationMin"
  | "price"
  | "operatingCost";

type Product = { id: string; name: string; unit: string };
type Specialist = { id: string; name: string };
type Service = {
  id: string;
  name: string;
  category: string | null;
  categoryColor: string | null;
  description: string | null;
  durationMin: number;
  price: number | null;
  operatingCost: number;
  suggestedProducts: Array<{
    id: string;
    productId: string;
    quantity: string;
    unit: string;
    product: Product;
  }>;
  specialistAssignments: Array<{
    specialistId: string;
    specialist: Specialist;
  }>;
};

type ServiceResponse = {
  ok: boolean;
  message?: string;
  viewerRole?: string;
  service?: Service;
  services?: Service[];
  specialists?: Specialist[];
  products?: Product[];
};

const FIELD_LABELS: Record<EditableField, string> = {
  name: "Nazwa usługi",
  category: "Kategoria",
  categoryColor: "Kolor zabiegu",
  description: "Opis usługi",
  durationMin: "Czas trwania",
  price: "Cena",
  operatingCost: "Koszt eksploatacji zabiegu",
};

const UNIT_OPTIONS = [
  { value: "UNIT", label: "szt." },
  { value: "ML", label: "ml" },
  { value: "MG", label: "mg" },
  { value: "G", label: "g" },
  { value: "AMPULE", label: "ampułka" },
  { value: "BOTOX_UNIT", label: "jedn. botox" },
] as const;

function fieldDraft(service: Service, field: EditableField) {
  const value = service[field];
  if (field === "price" || field === "operatingCost") {
    return typeof value === "number"
      ? (value / 100).toFixed(2).replace(".", ",")
      : "";
  }
  return value === null ? "" : String(value);
}

function fieldValue(service: Service, field: EditableField) {
  const value = service[field];
  if (field === "price") {
    return formatPLNFromGrosze(value as number | null);
  }
  if (field === "operatingCost") {
    return (value as number) > 0 ? formatPLNFromGrosze(value as number) : "brak";
  }
  if (field === "durationMin") return `${value} min`;
  return value || "—";
}

export default function ServiceDetailsPage() {
  // W tej wersji Next.js `params` przekazywane do strony jest obietnicą, więc
  // `params.id` było puste i strona zawsze pokazywała "Nie znaleziono usługi".
  const params = useParams<{ id: string }>();
  const { data, error, isLoading, mutate } = useSWR<ServiceResponse>(
    "/api/admin/services",
    fetcher,
  );
  const service = data?.services?.find((item) => item.id === params.id);
  const specialists = data?.specialists ?? [];
  const products = data?.products ?? [];
  const isAdmin = data?.viewerRole === "ADMIN";
  // Preparaty do usługi przypisują te same role, które mogą to zrobić z karty produktu (dane usługi edytuje administrator).
  const canAssignProducts = ["ADMIN", "MANAGER", "RECEPTION"].includes(data?.viewerRole ?? "");
  const categories = React.useMemo(
    () =>
      Array.from(
        new Set(
          (data?.services ?? [])
            .map((item) => item.category?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort((first, second) => first.localeCompare(second, "pl")),
    [data?.services],
  );

  const [newCategoryMode, setNewCategoryMode] = React.useState(false);
  const [costFrom, setCostFrom] = React.useState<EffectiveFromState>(EFFECTIVE_NOW);
  const [confirmField, setConfirmField] = React.useState<EditableField | null>(
    null,
  );
  const [editingField, setEditingField] = React.useState<EditableField | null>(
    null,
  );
  const [draft, setDraft] = React.useState("");
  const [savingField, setSavingField] = React.useState<EditableField | null>(
    null,
  );
  const [savingSpecialist, setSavingSpecialist] = React.useState<string | null>(
    null,
  );
  const [selectedProductId, setSelectedProductId] = React.useState("");
  const [productQuery, setProductQuery] = React.useState("");
  const [productSearchOpen, setProductSearchOpen] = React.useState(false);
  const [quantity, setQuantity] = React.useState("1");
  const [savingProduct, setSavingProduct] = React.useState(false);
  const selectedProduct = products.find(
    (product) => product.id === selectedProductId,
  );
  const assignedProductIds = React.useMemo(
    () =>
      new Set(
        service?.suggestedProducts.map((suggestion) => suggestion.productId) ??
          [],
      ),
    [service?.suggestedProducts],
  );
  const productSuggestions = React.useMemo(() => {
    const query = productQuery.trim().toLowerCase();
    const availableProducts = products.filter(
      (product) => !assignedProductIds.has(product.id),
    );
    if (query.length < 2) return availableProducts.slice(0, 8);

    const startsWith = availableProducts.filter((product) =>
      product.name.toLowerCase().startsWith(query),
    );
    const contains = availableProducts.filter(
      (product) =>
        !product.name.toLowerCase().startsWith(query) &&
        product.name.toLowerCase().includes(query),
    );
    return [...startsWith, ...contains].slice(0, 8);
  }, [products, assignedProductIds, productQuery]);

  function beginEditing() {
    if (!service || !confirmField) return;
    setNewCategoryMode(false);
    setCostFrom(EFFECTIVE_NOW);
    setDraft(fieldDraft(service, confirmField));
    setEditingField(confirmField);
    setConfirmField(null);
  }

  function cancelEditing() {
    setNewCategoryMode(false);
    setEditingField(null);
    setDraft("");
  }

  async function saveField(field: EditableField) {
    if (!service) return;

    let value: string | number | null = draft.trim();
    if (field === "name" && value.length < 2) {
      toast.error("Nazwa usługi musi mieć co najmniej 2 znaki.");
      return;
    }
    if (field === "category" && newCategoryMode) {
      if (value.length < 2) {
        toast.error("Podaj nazwę nowej kategorii.");
        return;
      }
      // Ta sama nazwa (bez względu na wielkość liter) to istniejąca kategoria — bez duplikatów.
      value = categories.find((item) => item.toLocaleLowerCase("pl") === String(value).toLocaleLowerCase("pl")) ?? value;
    }
    if (
      field === "category" ||
      field === "description" ||
      field === "categoryColor"
    ) {
      value = value || null;
    }
    if (field === "durationMin") {
      const duration = Number(value);
      if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
        toast.error("Czas trwania musi wynosić od 5 do 480 minut.");
        return;
      }
      value = duration;
    }
    if (field === "price") {
      if (!value) {
        value = null;
      } else {
        const price = parsePLNToGrosze(String(value));
        if (price === null || price < 0) {
          toast.error("Podaj poprawną, nieujemną cenę.");
          return;
        }
        value = price;
      }
    }

    let extra: Record<string, unknown> = {};
    if (field === "operatingCost") {
      const cost = value ? parsePLNToGrosze(String(value)) : 0;
      if (cost === null || cost < 0) {
        toast.error("Podaj poprawną, nieujemną kwotę.");
        return;
      }
      value = cost;
      const from = effectiveFromValue(costFrom);
      if (!from) {
        toast.error("Wybierz datę, od której obowiązuje koszt.");
        return;
      }
      extra = { operatingCostFrom: from };
    }

    setSavingField(field);
    try {
      const response = await fetch("/api/admin/services", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: service.id, [field]: value, ...extra }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.ok) {
        toast.error(result?.message || "Nie udało się zapisać zmiany.");
        return;
      }
      await mutate();
      cancelEditing();
      toast.success("Dane usługi zostały zaktualizowane.");
    } finally {
      setSavingField(null);
    }
  }

  async function toggleSpecialist(specialistId: string, assigned: boolean) {
    if (!service) return;
    setSavingSpecialist(specialistId);
    try {
      const response = await fetch(
        `/api/admin/services/${service.id}/specialists`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ specialistId, assigned }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.ok) {
        toast.error(result?.message || "Nie udało się zmienić przypisania.");
        return;
      }
      await mutate();
      toast.success(
        assigned
          ? "Przypisano specjalistę."
          : "Usunięto przypisanie specjalisty.",
      );
    } finally {
      setSavingSpecialist(null);
    }
  }

  async function addProduct() {
    if (!service || !selectedProductId) return;
    const parsedQuantity = Number(quantity.replace(",", "."));
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      toast.error("Podaj poprawną ilość preparatu.");
      return;
    }
    setSavingProduct(true);
    try {
      const response = await fetch(
        `/api/admin/services/${service.id}/suggestions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            productId: selectedProductId,
            quantity: parsedQuantity,
          }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.ok) {
        toast.error(result?.message || "Nie udało się przypisać preparatu.");
        return;
      }
      setSelectedProductId("");
      setProductQuery("");
      setProductSearchOpen(false);
      setQuantity("1");
      await mutate();
      toast.success("Preparat został przypisany do usługi.");
    } finally {
      setSavingProduct(false);
    }
  }

  async function removeProduct(productId: string) {
    if (!service) return;
    const response = await fetch(
      `/api/admin/services/${service.id}/suggestions?productId=${encodeURIComponent(productId)}`,
      { method: "DELETE" },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) {
      toast.error(result?.message || "Nie udało się usunąć preparatu.");
      return;
    }
    await mutate();
    toast.success("Preparat został odłączony od usługi.");
  }

  if (isLoading)
    return <div className="text-sm text-zinc-500">Ładowanie usługi...</div>;
  if (error || !data?.ok) {
    return (
      <div className="space-y-4">
        <Link href="/admin/services" className="text-sm underline">
          Wróć do listy usług
        </Link>
        <div className="rounded-2xl border bg-white p-6 text-sm text-red-600 dark:bg-zinc-950">
          {data?.message || "Nie udało się wczytać usług."}
        </div>
      </div>
    );
  }

  if (!service) {
    return (
      <div className="space-y-4">
        <Link href="/admin/services" className="text-sm underline">
          Wróć do listy usług
        </Link>
        <div className="rounded-2xl border bg-white p-6 text-sm text-red-600 dark:bg-zinc-950">
          Nie znaleziono wybranej usługi.
        </div>
      </div>
    );
  }

  const editableFields: EditableField[] = [
    "name",
    "category",
    "categoryColor",
    "durationMin",
    "price",
    "operatingCost",
    "description",
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm text-zinc-500">Karta usługi</div>
          <h1 className="text-2xl font-semibold">{service.name}</h1>
        </div>
        <Link
          href="/admin/services"
          className="text-sm underline underline-offset-2"
        >
          Wróć do listy usług
        </Link>
      </div>

      <section className="rounded-2xl border bg-white p-4 shadow-sm dark:bg-zinc-950">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {editableFields.map((field) => {
            const isEditing = editingField === field;
            const isDescription = field === "description";
            return (
              <div
                key={field}
                className={
                  "rounded-xl border p-3 " +
                  (isDescription ? "md:col-span-2 xl:col-span-3" : "")
                }
              >
                <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                  {FIELD_LABELS[field]}
                </div>
                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    {isDescription ? (
                      <textarea
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        rows={4}
                        className="w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-zinc-300 dark:border-zinc-800"
                      />
                    ) : field === "category" ? (
                      newCategoryMode ? (
                        <div className="space-y-1">
                          <Input
                            autoFocus
                            placeholder="Nazwa nowej kategorii"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                          />
                          <button
                            type="button"
                            className="text-xs text-zinc-500 underline"
                            onClick={() => {
                              setNewCategoryMode(false);
                              setDraft(service.category ?? "");
                            }}
                          >
                            Wybierz z listy istniejących
                          </button>
                        </div>
                      ) : (
                        <Select
                          value={draft}
                          onValueChange={(selected) => {
                            if (selected === "__new_category__") {
                              setNewCategoryMode(true);
                              setDraft("");
                            } else {
                              setDraft(selected);
                            }
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Wybierz kategorię" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__new_category__">+ Nowa kategoria…</SelectItem>
                            {categories.map((category) => (
                              <SelectItem key={category} value={category}>
                                {category}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )
                    ) : (
                      <Input
                        autoFocus
                        type={
                          field === "durationMin"
                            ? "number"
                            : field === "categoryColor"
                              ? "color"
                              : "text"
                        }
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                      />
                    )}
                    {field === "operatingCost" ? (
                      <div className="space-y-2">
                        <p className="text-xs text-zinc-500">
                          Stały koszt doliczany do każdego zabiegu tej usługi (np. zużycie aparatu). Pomniejsza bazę, od której liczy się
                          wynagrodzenie specjalisty, i liczy się do kosztów w analityce. Wpisz 0, aby go usunąć.
                        </p>
                        <EffectiveFromSelect value={costFrom} onChange={setCostFrom} />
                      </div>
                    ) : null}
                    {field === "category" ? (
                      <p className="text-xs text-zinc-500">
                        Po zmianie kategorii zabieg otrzyma jej kolor domyślny.
                      </p>
                    ) : null}
                    {field === "categoryColor" ? (
                      <p className="text-xs text-zinc-500">
                        Możesz pozostawić kolor kategorii albo ustawić własny
                        kolor tylko dla tego zabiegu.
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={cancelEditing}
                      >
                        Anuluj
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingField === field}
                        onClick={() => saveField(field)}
                      >
                        {savingField === field ? "Zapisywanie..." : "Zapisz"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 whitespace-pre-wrap text-sm font-medium">
                      {field === "categoryColor" && service.categoryColor ? (
                        <span
                          className="h-5 w-5 rounded-full border"
                          style={{ backgroundColor: service.categoryColor }}
                        />
                      ) : null}
                      {fieldValue(service, field)}
                    </div>
                    {((isAdmin && field !== "categoryColor") || (field === "operatingCost" && data?.viewerRole === "MANAGER")) ? (
                      <button
                        type="button"
                        onClick={() => setConfirmField(field)}
                        className="rounded-lg border p-2 text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
                        aria-label={`Edytuj: ${FIELD_LABELS[field]}`}
                        title="Edytuj"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border bg-white p-4 shadow-sm dark:bg-zinc-950">
        <div className="font-semibold">Przypisani specjaliści</div>
        <div className="mt-1 text-xs text-zinc-500">
          {isAdmin
            ? "Kliknij specjalistę, aby przypisać go do usługi lub usunąć przypisanie."
            : "Specjaliści wykonujący tę usługę."}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(isAdmin
            ? specialists
            : specialists.filter((specialist) =>
                service.specialistAssignments.some(
                  (assignment) => assignment.specialistId === specialist.id,
                ),
              )
          ).map((specialist) => {
            const assigned = service.specialistAssignments.some(
              (assignment) => assignment.specialistId === specialist.id,
            );
            return (
              <button
                key={specialist.id}
                type="button"
                disabled={!isAdmin || savingSpecialist === specialist.id}
                onClick={() => toggleSpecialist(specialist.id, !assigned)}
                className={
                  "rounded-full border px-3 py-1.5 text-xs transition disabled:cursor-default " +
                  (assigned
                    ? "border-emerald-300 bg-emerald-100 font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300")
                }
              >
                {assigned ? "✓ " : ""}
                {specialist.name}
              </button>
            );
          })}
          {specialists.length === 0 ? (
            <span className="text-sm text-zinc-500">Brak specjalistów.</span>
          ) : null}
        </div>
      </section>

      <section className="rounded-2xl border bg-white p-4 shadow-sm dark:bg-zinc-950">
        <div className="font-semibold">Preparaty przypisane do usługi</div>
        <div className="mt-3 flex flex-wrap gap-2">
          {service.suggestedProducts.map((suggestion) => (
            <div
              key={suggestion.id}
              className="flex items-center gap-2 rounded-full border bg-zinc-50 px-3 py-1.5 text-xs dark:bg-zinc-900"
            >
              <span>
                {suggestion.product.name} • {suggestion.quantity}{" "}
                {UNIT_OPTIONS.find(
                  (option) => option.value === suggestion.product.unit,
                )?.label ?? suggestion.product.unit}
              </span>
              {canAssignProducts ? (
                <button
                  type="button"
                  onClick={() => removeProduct(suggestion.productId)}
                  className="text-red-600 hover:text-red-700"
                  title="Usuń przypisanie preparatu"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ))}
          {service.suggestedProducts.length === 0 ? (
            <span className="text-sm text-zinc-500">
              Brak przypisanych preparatów.
            </span>
          ) : null}
        </div>

        {canAssignProducts ? (
          <div className="mt-4 grid gap-3 border-t pt-4 md:grid-cols-[minmax(220px,1fr)_140px_180px_auto] md:items-end">
            <div className="space-y-2">
              <Label>Preparat</Label>
              <div className="relative">
                <Input
                  value={selectedProduct ? selectedProduct.name : productQuery}
                  onChange={(event) => {
                    setSelectedProductId("");
                    setProductQuery(event.target.value);
                    setProductSearchOpen(true);
                  }}
                  onFocus={() => setProductSearchOpen(true)}
                  onBlur={() =>
                    setTimeout(() => setProductSearchOpen(false), 150)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setProductSearchOpen(false);
                  }}
                  placeholder="Zacznij pisać, aby wyszukać preparat..."
                />
                {productSearchOpen && !selectedProduct ? (
                  <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-[#0b1220]">
                    {productSuggestions.length > 0 ? (
                      productSuggestions.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            setSelectedProductId(product.id);
                            setProductQuery("");
                            setProductSearchOpen(false);
                          }}
                          className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-900"
                        >
                          <div className="truncate">{product.name}</div>
                          <div className="truncate text-xs text-zinc-500">
                            {UNIT_OPTIONS.find(
                              (option) => option.value === product.unit,
                            )?.label ?? product.unit}
                          </div>
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-2 text-sm text-zinc-500">
                        Brak pasujących preparatów.
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Ilość</Label>
              <Input
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Jednostka miary</Label>
              <Select value={selectedProduct?.unit} disabled>
                <SelectTrigger>
                  <SelectValue placeholder="Wybierz preparat" />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              onClick={addProduct}
              disabled={!selectedProductId || savingProduct}
            >
              <Plus className="mr-2 h-4 w-4" />
              {savingProduct ? "Dodawanie..." : "Dodaj preparat"}
            </Button>
          </div>
        ) : null}
      </section>

      <ServicePatientsTable serviceId={service.id} />

      <Dialog
        open={confirmField !== null}
        onOpenChange={(open) => !open && setConfirmField(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Czy na pewno chcesz edytować?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Zamierzasz zmienić pole „
            {confirmField ? FIELD_LABELS[confirmField] : ""}”.
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmField(null)}
            >
              Anuluj
            </Button>
            <Button type="button" onClick={beginEditing}>
              Tak, edytuj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
