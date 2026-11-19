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
import { Separator } from '@/components/ui/separator';
import { api, getErrorMessage } from '@/lib/api';
import { EMPTY_SELECTION, type Beneficiary, type OrgSelection } from '@/types/organization';

const schema = z.object({
  matricule: z.string().trim().min(1, 'Le matricule est requis').max(50),
  lastName: z.string().trim().min(1, 'Le nom est requis').max(100),
  middleName: z.string().trim().max(100),
  firstName: z.string().trim().min(1, 'Le prénom est requis').max(100),
  jobTitle: z.string().trim().max(150),
  email: z.union([z.literal(''), z.string().trim().email('Adresse email invalide')]),
  phone: z.string().trim().max(30).regex(/^[+0-9 ().-]*$/, 'Téléphone invalide'),
});
type Values = z.infer<typeof schema>;

const ORG_ERRORS: Record<keyof OrgSelection, string> = {
  departmentId: 'Choisissez le département',
  directionId: 'Choisissez la direction',
  unitId: "Choisissez l'unité",
  serviceId: 'Choisissez le service',
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  beneficiary?: Beneficiary | null;
  onSaved: () => void;
}

export function BeneficiaryFormDialog({ open, onOpenChange, beneficiary, onSaved }: Props) {
  const editing = !!beneficiary;
  const [org, setOrg] = useState<OrgSelection>(EMPTY_SELECTION);
  const [orgErrors, setOrgErrors] = useState<Partial<Record<keyof OrgSelection, string>>>({});
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    const b = beneficiary;
    reset({
      matricule: b?.matricule ?? '', lastName: b?.lastName ?? '', middleName: b?.middleName ?? '',
      firstName: b?.firstName ?? '', jobTitle: b?.jobTitle ?? '', email: b?.email ?? '', phone: b?.phone ?? '',
    });
    setOrg(b ? { departmentId: b.departmentId, directionId: b.directionId, unitId: b.unitId, serviceId: b.serviceId } : EMPTY_SELECTION);
    setOrgErrors({});
  }, [open, beneficiary, reset]);

  function validateOrg() {
    const missing = Object.fromEntries(
      (Object.keys(ORG_ERRORS) as (keyof OrgSelection)[]).filter((k) => !org[k]).map((k) => [k, ORG_ERRORS[k]]),
    );
    setOrgErrors(missing);
    return Object.keys(missing).length === 0;
  }

  const onSubmit = handleSubmit(
    async (values) => {
      if (!validateOrg()) return;
      try {
        const body = { ...values, ...org };
        if (editing) await api.patch(`/beneficiaries/${beneficiary!.id}`, body);
        else await api.post('/beneficiaries', body);
        toast.success(editing ? 'Bénéficiaire modifié' : 'Bénéficiaire créé');
        onSaved();
        onOpenChange(false);
      } catch (e) {
        toast.error(getErrorMessage(e));
      }
    },
    () => validateOrg(),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? 'Modifier le bénéficiaire' : 'Nouveau bénéficiaire'}</DialogTitle>
          <DialogDescription>
            Le rattachement (département, direction, unité, service) sera repris automatiquement sur les bons de sortie.
          </DialogDescription>
        </DialogHeader>
        <form id="beneficiary-form" onSubmit={onSubmit} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="matricule" label="Matricule" required error={errors.matricule?.message}>
              <Input id="matricule" className="uppercase" aria-invalid={!!errors.matricule} {...register('matricule')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="jobTitle" label="Fonction" error={errors.jobTitle?.message}>
                <Input id="jobTitle" {...register('jobTitle')} />
              </FormField>
            </div>
            <FormField id="lastName" label="Nom" required error={errors.lastName?.message}>
              <Input id="lastName" className="uppercase" aria-invalid={!!errors.lastName} {...register('lastName')} />
            </FormField>
            <FormField id="middleName" label="Postnom" error={errors.middleName?.message}>
              <Input id="middleName" className="uppercase" {...register('middleName')} />
            </FormField>
            <FormField id="firstName" label="Prénom" required error={errors.firstName?.message}>
              <Input id="firstName" aria-invalid={!!errors.firstName} {...register('firstName')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="email" label="Email" error={errors.email?.message}>
                <Input id="email" type="email" aria-invalid={!!errors.email} {...register('email')} />
              </FormField>
            </div>
            <FormField id="phone" label="Téléphone" error={errors.phone?.message}>
              <Input id="phone" placeholder="+243 ..." aria-invalid={!!errors.phone} {...register('phone')} />
            </FormField>
          </div>

          <Separator />
          <div>
            <h3 className="mb-3 text-sm font-semibold">Rattachement</h3>
            <OrgCascadeSelect
              value={org}
              onChange={(v) => { setOrg(v); setOrgErrors({}); }}
              errors={orgErrors}
              idPrefix="benef"
            />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="submit" form="beneficiary-form" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} {editing ? 'Enregistrer' : 'Créer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
