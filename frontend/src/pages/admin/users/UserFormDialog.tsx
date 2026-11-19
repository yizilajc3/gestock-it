import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, getErrorMessage } from '@/lib/api';
import { ROLE_LABELS, type ManagedUser, type RoleCode } from '@/types/auth';

const schema = z.object({
  email: z.string().trim().min(1, "L'email est requis").email('Adresse email invalide'),
  firstName: z.string().trim().min(1, 'Le prénom est requis').max(100),
  lastName: z.string().trim().min(1, 'Le nom est requis').max(100),
  phone: z.string().trim().max(30).regex(/^[+0-9 ().-]*$/, 'Téléphone invalide'),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'GESMAT'], { message: 'Choisissez un rôle' }),
});
type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Utilisateur à modifier ; absent = création */
  user?: ManagedUser | null;
  /** Interdit de modifier son propre rôle */
  isSelf?: boolean;
  onSaved: (result: { user: ManagedUser; temporaryPassword?: string | null }) => void;
}

export function UserFormDialog({ open, onOpenChange, user, isSelf, onSaved }: Props) {
  const editing = !!user;
  const { register, handleSubmit, control, reset, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (open) {
      reset({
        email: user?.email ?? '',
        firstName: user?.firstName ?? '',
        lastName: user?.lastName ?? '',
        phone: user?.phone ?? '',
        role: user?.role.code ?? 'GESMAT',
      });
    }
  }, [open, user, reset]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (editing) {
        const body: Partial<Values> = { ...values };
        if (isSelf) delete body.role;
        const { data } = await api.patch<{ data: ManagedUser }>(`/users/${user!.id}`, body);
        toast.success('Utilisateur modifié');
        onSaved({ user: data.data });
      } else {
        const { data } = await api.post<{ data: ManagedUser; temporaryPassword: string }>('/users', values);
        toast.success('Utilisateur créé');
        onSaved({ user: data.data, temporaryPassword: data.temporaryPassword });
      }
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier l'utilisateur" : 'Nouvel utilisateur'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Les modifications sont tracées dans le journal d’audit.'
              : 'Un mot de passe provisoire sera généré ; il devra être changé à la première connexion.'}
          </DialogDescription>
        </DialogHeader>
        <form id="user-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField id="firstName" label="Prénom" required error={errors.firstName?.message}>
            <Input id="firstName" aria-invalid={!!errors.firstName} {...register('firstName')} />
          </FormField>
          <FormField id="lastName" label="Nom" required error={errors.lastName?.message}>
            <Input id="lastName" aria-invalid={!!errors.lastName} {...register('lastName')} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id="email" label="Adresse email" required error={errors.email?.message}>
              <Input id="email" type="email" autoComplete="off" aria-invalid={!!errors.email} {...register('email')} />
            </FormField>
          </div>
          <FormField id="phone" label="Téléphone" error={errors.phone?.message}>
            <Input id="phone" placeholder="+243 ..." aria-invalid={!!errors.phone} {...register('phone')} />
          </FormField>
          <FormField id="role" label="Rôle" required error={errors.role?.message} hint={isSelf ? 'Vous ne pouvez pas modifier votre propre rôle' : undefined}>
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={isSelf}>
                  <SelectTrigger id="role" className="w-full"><SelectValue placeholder="Choisir" /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABELS) as RoleCode[]).map((code) => (
                      <SelectItem key={code} value={code}>{ROLE_LABELS[code]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="submit" form="user-form" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} {editing ? 'Enregistrer' : 'Créer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
