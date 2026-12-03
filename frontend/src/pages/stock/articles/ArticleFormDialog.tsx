import { useEffect } from 'react';
import { Controller, useForm, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Info, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BUDGET_INFO } from '@/lib/budget';
import { useAllowedBudgets } from '@/hooks/useAllowedBudgets';
import { NATURE_LABELS, type Article, type ArticleNature } from '@/types/stock';

const NONE = '__none__';
const qty = (label: string) =>
  z.coerce.number({ message: `${label} : nombre attendu` }).int(`${label} : nombre entier attendu`).min(0, `${label} ne peut pas être négatif`);

const schema = z
  .object({
    code: z.string().trim().max(30).regex(/^([A-Za-z0-9][A-Za-z0-9_-]*)?$/, 'Lettres, chiffres, tirets et soulignés uniquement'),
    designation: z.string().trim().min(1, 'La désignation est requise').max(200),
    reference: z.string().trim().max(100),
    model: z.string().trim().max(100),
    description: z.string().trim().max(2000),
    categoryId: z.string().min(1, 'Choisissez une catégorie'),
    nature: z.enum(['CONSOMMABLE', 'DURABLE']),
    budget: z.enum(['INVESTISSEMENT', 'EXPLOITATION']),
    brandId: z.string(),
    unitOfMeasureId: z.string().min(1, "Choisissez l'unité de mesure"),
    defaultSupplierId: z.string(),
    storageLocationId: z.string(),
    initialStock: qty('Le stock initial'),
    initialUnitCost: z.string().trim().regex(/^(\d+([.,]\d{1,2})?)?$/, 'Coût invalide (2 décimales max.)'),
    minThreshold: qty('Le seuil minimum'),
    criticalThreshold: qty('Le seuil critique'),
  })
  .refine((d) => d.criticalThreshold <= d.minThreshold, {
    message: 'Doit être inférieur ou égal au seuil minimum',
    path: ['criticalThreshold'],
  });
type Values = z.input<typeof schema>;
type Output = z.output<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  article?: Article | null;
  onSaved: (article: Article) => void;
}

function RefSelect({
  control, name, items, placeholder, optional, invalid,
}: {
  control: Control<Values>; name: keyof Values; items: { id: string; label: string }[];
  placeholder: string; optional?: boolean; invalid?: boolean;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Select value={(field.value as string) || (optional ? NONE : '')} onValueChange={(v) => field.onChange(v === NONE ? '' : v)}>
          <SelectTrigger id={name} className="w-full" aria-invalid={invalid}><SelectValue placeholder={placeholder} /></SelectTrigger>
          <SelectContent>
            {optional && <SelectItem value={NONE}>— Aucun —</SelectItem>}
            {items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    />
  );
}

export function ArticleFormDialog({ open, onOpenChange, article, onSaved }: Props) {
  const editing = !!article;
  const currentBudget = useCurrentBudget();
  const allowed = useAllowedBudgets();
  const options = useReferentialOptions(open);
  const { register, handleSubmit, reset, control, setValue, watch, formState: { errors, isSubmitting } } = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (!open) return;
    const a = article;
    reset({
      code: a?.code ?? '', designation: a?.designation ?? '', reference: a?.reference ?? '', model: a?.model ?? '',
      description: a?.description ?? '', categoryId: a?.categoryId ?? '', nature: a?.nature ?? 'CONSOMMABLE', budget: a?.budget ?? currentBudget,
      brandId: a?.brandId ?? '', unitOfMeasureId: a?.unitOfMeasureId ?? '', defaultSupplierId: a?.defaultSupplierId ?? '',
      storageLocationId: a?.storageLocationId ?? '', initialStock: a?.initialStock ?? 0,
      initialUnitCost: a?.initialUnitCost === null || a?.initialUnitCost === undefined ? '' : String(a.initialUnitCost),
      minThreshold: a?.minThreshold ?? 5, criticalThreshold: a?.criticalThreshold ?? 2,
    });
  }, [open, article, reset, currentBudget]);

  // La catégorie propose sa nature par défaut (consommable / durable) à la création
  const categoryId = watch('categoryId');
  useEffect(() => {
    if (editing || !categoryId) return;
    const cat = options?.categories.find((c) => c.id === categoryId);
    if (cat) setValue('nature', cat.defaultNature);
  }, [categoryId, options, editing, setValue]);

  // Les référentiels désactivés ne sont pas proposés, sauf celui déjà associé à l'article
  const withCurrent = <T extends { id: string }>(list: T[] | undefined, current: { id: string } | null | undefined, label: (x: T) => string) => {
    const items = (list ?? []).map((x) => ({ id: x.id, label: label(x) }));
    if (current && !items.some((i) => i.id === current.id)) items.unshift({ id: current.id, label: `${(current as unknown as { name: string }).name} (désactivé)` });
    return items;
  };

  const onSubmit = handleSubmit(async (v) => {
    const body = {
      ...v,
      code: v.code ? v.code.toUpperCase() : undefined,
      brandId: v.brandId || null,
      defaultSupplierId: v.defaultSupplierId || null,
      storageLocationId: v.storageLocationId || null,
      initialStock: editing ? undefined : v.initialStock,
      initialUnitCost: v.initialUnitCost ? Number(v.initialUnitCost.replace(',', '.')) : null,
    };
    try {
      const { data } = editing
        ? await api.patch<{ data: Article }>(`/articles/${article!.id}`, body)
        : await api.post<{ data: Article }>('/articles', body);
      toast.success(editing ? 'Article modifié' : `Article ${data.data.code} créé`);
      onSaved(data.data);
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier l'article ${article!.code}` : 'Nouvel article'}</DialogTitle>
          <DialogDescription>Les champs marqués * sont obligatoires. Chaque modification est tracée.</DialogDescription>
        </DialogHeader>

        <form id="article-form" onSubmit={onSubmit} className="space-y-5" noValidate>
          <section className="grid gap-4 sm:grid-cols-3">
            <FormField id="code" label="Code article" error={errors.code?.message} hint={editing ? undefined : 'Vide = attribué automatiquement (ART-0001...)'}>
              <Input id="code" className="uppercase" placeholder="Automatique" aria-invalid={!!errors.code} {...register('code')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="designation" label="Désignation" required error={errors.designation?.message}>
                <Input id="designation" placeholder="Ex. Toner HP 85A" aria-invalid={!!errors.designation} {...register('designation')} />
              </FormField>
            </div>
            <FormField id="reference" label="Référence" error={errors.reference?.message}>
              <Input id="reference" {...register('reference')} />
            </FormField>
            <FormField id="brandId" label="Marque">
              <RefSelect control={control} name="brandId" placeholder="Aucune" optional
                items={withCurrent(options?.brands, article?.brand, (b) => b.name)} />
            </FormField>
            <FormField id="model" label="Modèle" error={errors.model?.message}>
              <Input id="model" {...register('model')} />
            </FormField>
            <FormField id="categoryId" label="Catégorie" required error={errors.categoryId?.message}>
              <RefSelect control={control} name="categoryId" placeholder="Choisir" invalid={!!errors.categoryId}
                items={withCurrent(options?.categories, article?.category, (c) => c.name)} />
            </FormField>
            <FormField id="nature" label="Nature" required>
              <Controller control={control} name="nature" render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="nature" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(NATURE_LABELS) as ArticleNature[]).map((n) => <SelectItem key={n} value={n}>{NATURE_LABELS[n]}</SelectItem>)}
                  </SelectContent>
                </Select>
              )} />
            </FormField>
            <FormField
              id="budget"
              label="Budget"
              required
              hint={editing
                ? (watch('budget') !== article!.budget ? "Reclassement : l'article et son historique passent dans l'autre espace. Les bons déjà émis gardent leur numéro." : undefined)
                : "Espace dans lequel l'article est créé"}
            >
              <Controller control={control} name="budget" render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="budget" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {allowed.map((b) => <SelectItem key={b} value={b}>{BUDGET_INFO[b].code} · {BUDGET_INFO[b].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )} />
            </FormField>
            <FormField id="unitOfMeasureId" label="Unité de mesure" required error={errors.unitOfMeasureId?.message}>
              <RefSelect control={control} name="unitOfMeasureId" placeholder="Choisir" invalid={!!errors.unitOfMeasureId}
                items={withCurrent(options?.unitsOfMeasure, article?.unitOfMeasure, (u) => `${u.name} (${u.abbreviation})`)} />
            </FormField>
            <div className="sm:col-span-3">
              <FormField id="description" label="Description" error={errors.description?.message}>
                <textarea id="description" rows={2}
                  className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                  {...register('description')} />
              </FormField>
            </div>
          </section>

          <Separator />
          <section className="grid gap-4 sm:grid-cols-3">
            <h3 className="text-sm font-semibold sm:col-span-3">Stock et seuils d'alerte</h3>
            <FormField id="initialStock" label="Stock initial" required error={errors.initialStock?.message}
              hint={editing ? 'Figé : toute correction passe par une régularisation' : undefined}>
              <Input id="initialStock" type="number" min={0} step={1} disabled={editing} aria-invalid={!!errors.initialStock} {...register('initialStock')} />
            </FormField>
            <FormField id="initialUnitCost" label="Coût unitaire du stock initial" error={errors.initialUnitCost?.message} hint="Sert à valoriser le stock initial">
              <Input id="initialUnitCost" inputMode="decimal" placeholder="Ex. 12,50" aria-invalid={!!errors.initialUnitCost} {...register('initialUnitCost')} />
            </FormField>
            <FormField id="minThreshold" label="Seuil minimum" required error={errors.minThreshold?.message} hint="Alerte « stock faible »">
              <Input id="minThreshold" type="number" min={0} step={1} aria-invalid={!!errors.minThreshold} {...register('minThreshold')} />
            </FormField>
            <FormField id="criticalThreshold" label="Seuil critique" required error={errors.criticalThreshold?.message} hint="≤ seuil minimum">
              <Input id="criticalThreshold" type="number" min={0} step={1} aria-invalid={!!errors.criticalThreshold} {...register('criticalThreshold')} />
            </FormField>
          </section>

          <Separator />
          <section className="grid gap-4 sm:grid-cols-2">
            <h3 className="text-sm font-semibold sm:col-span-2">Approvisionnement et stockage</h3>
            <FormField id="defaultSupplierId" label="Fournisseur habituel">
              <RefSelect control={control} name="defaultSupplierId" placeholder="Aucun" optional
                items={withCurrent(options?.suppliers, article?.defaultSupplier, (s) => s.name)} />
            </FormField>
            <FormField id="storageLocationId" label="Emplacement de stockage">
              <RefSelect control={control} name="storageLocationId" placeholder="Aucun" optional
                items={withCurrent(options?.storageLocations, article?.storageLocation, (l) => `${l.name} (${l.code})`)} />
            </FormField>
          </section>

          {!editing && (
            <p className="flex gap-2 rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              Le stock disponible est ensuite calculé automatiquement : stock initial + entrées − sorties ± régularisations.
            </p>
          )}
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="submit" form="article-form" disabled={isSubmitting || !options}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} {editing ? 'Enregistrer' : "Créer l'article"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
