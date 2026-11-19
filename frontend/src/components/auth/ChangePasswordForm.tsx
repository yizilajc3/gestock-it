import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Circle, KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { getErrorMessage } from '@/lib/api';
import { PASSWORD_RULES, passwordPolicy } from '@/lib/validation';
import { cn } from '@/lib/utils';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Le mot de passe actuel est requis'),
    newPassword: passwordPolicy,
    confirm: z.string(),
  })
  .refine((d) => d.newPassword === d.confirm, { message: 'Les mots de passe ne correspondent pas', path: ['confirm'] })
  .refine((d) => d.newPassword !== d.currentPassword, { message: "Le nouveau mot de passe doit être différent de l'actuel", path: ['newPassword'] });
type Values = z.infer<typeof schema>;

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { changePassword } = useAuth();
  const { register, handleSubmit, watch, setError, reset, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
  });
  const value = watch('newPassword');

  const onSubmit = handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await changePassword(currentPassword, newPassword);
      toast.success('Mot de passe modifié. Vos autres sessions ont été fermées.');
      reset();
      onDone?.();
    } catch (e) {
      setError('currentPassword', { message: getErrorMessage(e) });
    }
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormField id="currentPassword" label="Mot de passe actuel" error={errors.currentPassword?.message}>
        <PasswordInput id="currentPassword" autoComplete="current-password" aria-invalid={!!errors.currentPassword} {...register('currentPassword')} />
      </FormField>
      <FormField id="newPassword" label="Nouveau mot de passe" error={errors.newPassword?.message}>
        <PasswordInput id="newPassword" autoComplete="new-password" aria-invalid={!!errors.newPassword} {...register('newPassword')} />
      </FormField>
      <ul className="grid grid-cols-2 gap-1 text-xs">
        {PASSWORD_RULES.map((r) => {
          const ok = r.test(value ?? '');
          return (
            <li key={r.label} className={cn('flex items-center gap-1.5', ok ? 'text-success' : 'text-muted-foreground')}>
              {ok ? <Check className="size-3.5" /> : <Circle className="size-3" />} {r.label}
            </li>
          );
        })}
      </ul>
      <FormField id="confirm" label="Confirmer le nouveau mot de passe" error={errors.confirm?.message}>
        <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...register('confirm')} />
      </FormField>
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : <KeyRound />} Changer le mot de passe
      </Button>
    </form>
  );
}
