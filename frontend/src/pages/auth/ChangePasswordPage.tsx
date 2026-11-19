import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { ChangePasswordForm } from '@/components/auth/ChangePasswordForm';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';

/** Page imposée tant que le mot de passe provisoire n'a pas été remplacé. */
export function ChangePasswordPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const forced = user?.mustChangePassword;

  return (
    <AuthShell
      title={forced ? 'Choisissez votre mot de passe' : 'Changer mon mot de passe'}
      subtitle={
        forced
          ? `Bonjour ${user?.firstName}, votre mot de passe est provisoire. Remplacez-le pour accéder à l'application.`
          : 'Saisissez votre mot de passe actuel puis le nouveau.'
      }
    >
      <ChangePasswordForm onDone={() => navigate('/', { replace: true })} />
      <Button variant="ghost" className="mt-3 w-full text-muted-foreground" onClick={() => void logout()}>
        <LogOut /> Se déconnecter
      </Button>
    </AuthShell>
  );
}
