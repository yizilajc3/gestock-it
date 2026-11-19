import { useEffect, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { NATURE_LABELS, type ArticleNature } from '@/types/stock';
import { buildSchema, type ReferentialPageConfig } from './referentialConfigs';

const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30';

interface Props {
  config: ReferentialPageConfig;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: Record<string, unknown> | null;
  onSaved: () => void;
}

/** Formulaire générique de référentiel, construit à partir de la configuration des champs. */
export function ReferentialFormDialog({ config, open, onOpenChange, item, onSaved }: Props) {
  const editing = !!item;
  const schema = useMemo(() => buildSchema(config.fields), [config.fields]);
  const { register, handleSubmit, reset, control, formState: { errors, isSubmitting } } = useForm<Record<string, string>>({
    resolver: zodResolver(schema) as never,
  });

  useEffect(() => {
    if (!open) return;
    reset(
      Object.fromEntries(
        config.fields.map((f) => [f.name, (item?.[f.name] as string | null) ?? (f.type === 'nature' ? 'CONSOMMABLE' : '')]),
      ),
    );
  }, [open, item, config.fields, reset]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (editing) await api.patch(`${config.endpoint}/${item!.id}`, values);
      else await api.post(config.endpoint, values);
      toast.success(editing ? 'Modifications enregistrées' : `${config.singular.charAt(0).toUpperCase() + config.singular.slice(1)} créé${config.feminine ? 'e' : ''}`);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  });

  const wide = config.fields.length > 3;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-h-[92dvh] overflow-y-auto', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier ${config.the}` : `Nouve${config.feminine ? 'lle' : 'au'} ${config.singular}`}</DialogTitle>
          <DialogDescription>Les modifications sont tracées dans le journal d'audit.</DialogDescription>
        </DialogHeader>
        <form id="referential-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
          {config.fields.map((f) => {
            const error = errors[f.name]?.message as string | undefined;
            return (
              <div key={f.name} className={cn((f.span === 2 || config.fields.length === 1) && 'sm:col-span-2')}>
                <FormField id={f.name} label={f.label} required={f.required} error={error}>
                  {f.type === 'textarea' ? (
                    <textarea id={f.name} rows={2} className={textareaClass} aria-invalid={!!error} {...register(f.name)} />
                  ) : f.type === 'nature' ? (
                    <Controller
                      control={control}
                      name={f.name}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger id={f.name} className="w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {(Object.keys(NATURE_LABELS) as ArticleNature[]).map((n) => (
                              <SelectItem key={n} value={n}>{NATURE_LABELS[n]}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  ) : (
                    <Input
                      id={f.name}
                      type={f.type === 'email' ? 'email' : 'text'}
                      placeholder={f.placeholder}
                      className={cn(f.type === 'code' && 'uppercase')}
                      aria-invalid={!!error}
                      {...register(f.name)}
                    />
                  )}
                </FormField>
              </div>
            );
          })}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="submit" form="referential-form" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} {editing ? 'Enregistrer' : 'Créer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
