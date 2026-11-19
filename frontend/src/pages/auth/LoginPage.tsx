import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { getErrorMessage } from '@/lib/api';

const schema = z.object({
  email: z.string().trim().min(1, "L'email est requis").email('Adresse email invalide'),
  password: z.string().min(1, 'Le mot de passe est requis'),
});
type Values = z.infer<typeof schema>;

/** N'accepte que des redirections internes (pas de redirection ouverte vers un autre site). */
function safeRedirect(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const redirect = safeRedirect(params.get('redirect'));

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  if (status === 'authenticated') return <Navigate to={redirect} replace />;

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null);
    try {
      const user = await login(email, password);
      toast.success(`Bienvenue ${user.firstName}`);
      navigate(user.mustChangePassword ? '/changer-mot-de-passe' : redirect, { replace: true });
    } catch (e) {
      setError(getErrorMessage(e));
    }
  });

  return (
    <AuthShell title="Connexion" subtitle="Identifiez-vous pour accéder à la gestion du stock.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <FormField id="email" label="Adresse email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="username" autoFocus placeholder="prenom.nom@organisation.cd"
            aria-invalid={!!errors.email} {...register('email')} />
        </FormField>
        <FormField id="password" label="Mot de passe" error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register('password')} />
        </FormField>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" /> : <LogIn />} Se connecter
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Mot de passe oublié ? Contactez un Super Administrateur pour le réinitialiser.
        </p>
      </form>
    </AuthShell>
  );
}
