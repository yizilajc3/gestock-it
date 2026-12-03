import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Circle, KeyRound, Loader2, Mail, MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { PASSWORD_RULES, passwordPolicy } from '@/lib/validation';

const BackToLogin = () => (
  <Button asChild variant="ghost" size="sm" className="w-full text-muted-foreground">
    <Link to="/connexion"><ArrowLeft /> Retour à la connexion</Link>
  </Button>
);

/** Demande d'un lien de réinitialisation, envoyé à l'adresse du compte (valable 30 minutes). */
export function ForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<{ email: string }>({
    resolver: zodResolver(z.object({ email: z.string().trim().min(1, "L'email est requis").email('Adresse email invalide') })),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async ({ email }) => {
    setError(null);
    try {
      const { data } = await api.post<{ message: string }>('/auth/forgot-password', { email });
      setSent(data.message);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  });

  return (
    <AuthShell title="Mot de passe oublié" subtitle="Recevez par email un lien pour choisir un nouveau mot de passe.">
      {sent ? (
        <div className="space-y-4">
          <Alert><MailCheck /><AlertDescription>{sent} Pensez à vérifier vos courriers indésirables.</AlertDescription></Alert>
          <p className="text-xs text-muted-foreground">Sans email reçu (envoi d'emails non configuré, adresse inconnue), un Super Administrateur peut réinitialiser votre mot de passe.</p>
          <BackToLogin />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}
          <FormField id="email" label="Adresse email du compte" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="username" autoFocus placeholder="prenom.nom@organisation.cd" aria-invalid={!!errors.email} {...register('email')} />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Mail />} Envoyer le lien
          </Button>
          <BackToLogin />
        </form>
      )}
    </AuthShell>
  );
}

const resetSchema = z
  .object({ newPassword: passwordPolicy, confirm: z.string() })
  .refine((d) => d.newPassword === d.confirm, { message: 'Les mots de passe ne correspondent pas', path: ['confirm'] });

/** Choix du nouveau mot de passe depuis le lien reçu par email (?jeton=…). */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('jeton') ?? '';
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { newPassword: '', confirm: '' },
  });
  const value = watch('newPassword');

  const onSubmit = handleSubmit(async ({ newPassword }) => {
    setError(null);
    try {
      const { data } = await api.post<{ message: string }>('/auth/reset-password', { token, newPassword });
      toast.success(data.message);
      navigate('/connexion', { replace: true });
    } catch (e) {
      setError(getErrorMessage(e));
    }
  });

  return (
    <AuthShell title="Nouveau mot de passe" subtitle="Choisissez le mot de passe de votre compte GESTOCK IT.">
      {!token ? (
        <div className="space-y-4">
          <Alert variant="destructive"><AlertCircle /><AlertDescription>Lien incomplet : ouvrez le lien reçu par email, ou demandez-en un nouveau.</AlertDescription></Alert>
          <Button asChild className="w-full"><Link to="/mot-de-passe-oublie">Demander un nouveau lien</Link></Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{error} <Link to="/mot-de-passe-oublie" className="underline">Nouveau lien</Link></AlertDescription>
            </Alert>
          )}
          <FormField id="newPassword" label="Nouveau mot de passe" error={errors.newPassword?.message}>
            <PasswordInput id="newPassword" autoComplete="new-password" autoFocus aria-invalid={!!errors.newPassword} {...register('newPassword')} />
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
          <FormField id="confirm" label="Confirmer le mot de passe" error={errors.confirm?.message}>
            <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...register('confirm')} />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <KeyRound />} Enregistrer le mot de passe
          </Button>
          <BackToLogin />
        </form>
      )}
    </AuthShell>
  );
}
