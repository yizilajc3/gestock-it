import { useNavigate } from 'react-router-dom';
import { ChangePasswordForm } from '@/components/auth/ChangePasswordForm';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent } from '@/components/ui/card';

/** Changement volontaire du mot de passe, depuis le menu du profil. */
export function AccountPasswordPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Changer mon mot de passe" description="Les autres sessions ouvertes avec votre compte seront fermées." />
      <Card className="max-w-md">
        <CardContent className="pt-6">
          <ChangePasswordForm onDone={() => navigate('/')} />
        </CardContent>
      </Card>
    </>
  );
}
