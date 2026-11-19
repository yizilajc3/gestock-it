import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { OrgCascadeSelect } from '@/components/org/OrgCascadeSelect';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { invalidateOrgTree } from '@/hooks/useOrgTree';
import { api, getErrorMessage } from '@/lib/api';
import { EMPTY_SELECTION, type OrgItem, type OrgSelection } from '@/types/organization';
import { parentIdOf, type OrgLevelConfig } from './orgLevels';

const schema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Le code est requis')
    .max(30, '30 caractères maximum')
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Lettres, chiffres, tirets et soulignés uniquement'),
  name: z.string().trim().min(1, 'Le nom est requis').max(150, '150 caractères maximum'),
  description: z.string().trim().max(1000, '1000 caractères maximum'),
});
type Values = z.infer<typeof schema>;

interface Props {
  config: OrgLevelConfig;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: OrgItem | null;
  onSaved: () => void;
}

export function OrgItemFormDialog({ config, open, onOpenChange, item, onSaved }: Props) {
  const editing = !!item;
  const [parent, setParent] = useState<OrgSelection>(EMPTY_SELECTION);
  const [parentError, setParentError] = useState<string>();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    reset({ code: item?.code ?? '', name: item?.name ?? '', description: item?.description ?? '' });
    setParent({ ...EMPTY_SELECTION, ...(item ? config.selection(item) : {}) } as OrgSelection);
    setParentError(undefined);
  }, [open, item, config, reset]);

  const parentLevelLabel = ['', 'département', 'direction', 'unité'][config.parentDepth];

  const onSubmit = handleSubmit(async (values) => {
    const parentId = config.parentDepth ? parentIdOf(parent, config.parentDepth) : undefined;
    if (config.parentDepth && !parentId) {
      setParentError(`Choisissez ${config.parentDepth === 1 ? 'le' : 'la'} ${parentLevelLabel} de rattachement`);
      return;
    }
    const body = { ...values, code: values.code.toUpperCase(), parentId };
    try {
      if (editing) await api.patch(`${config.endpoint}/${item!.id}`, body);
      else await api.post(config.endpoint, body);
      toast.success(editing ? 'Modifications enregistrées' : `${config.singular.charAt(0).toUpperCase() + config.singular.slice(1)} créé${config.feminine ? 'e' : ''}`);
      invalidateOrgTree();
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier ${config.the}` : `Nouve${config.feminine ? 'lle' : 'au'} ${config.singular}`}</DialogTitle>
          <DialogDescription>Les modifications sont tracées dans le journal d'audit.</DialogDescription>
        </DialogHeader>
        <form id="org-form" onSubmit={onSubmit} className="space-y-4" noValidate>
          {config.parentDepth > 0 && (
            <div className="space-y-1.5">
              <OrgCascadeSelect
                value={parent}
                onChange={(v) => { setParent(v); setParentError(undefined); }}
                depth={config.parentDepth as 1 | 2 | 3}
                idPrefix="org-parent"
              />
              {parentError && <p role="alert" className="text-xs text-destructive">{parentError}</p>}
              {editing && <p className="text-xs text-muted-foreground">Le rattachement ne peut plus changer une fois l'élément utilisé.</p>}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <FormField id="code" label="Code" required error={errors.code?.message}>
              <Input id="code" className="uppercase" aria-invalid={!!errors.code} {...register('code')} />
            </FormField>
            <FormField id="name" label="Nom" required error={errors.name?.message}>
              <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
            </FormField>
          </div>
          <FormField id="description" label="Description" error={errors.description?.message}>
            <textarea
              id="description"
              rows={3}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              {...register('description')}
            />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="submit" form="org-form" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} {editing ? 'Enregistrer' : 'Créer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
