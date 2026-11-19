import { Link } from 'react-router-dom';
import { ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AccessDeniedPage() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <div className="flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <ShieldX className="size-7" />
      </div>
      <h1 className="text-lg font-semibold">Accès refusé</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Votre rôle ne vous permet pas d'accéder à cette page. Contactez un Super Administrateur si vous pensez qu'il s'agit d'une erreur.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Retour au tableau de bord</Link>
      </Button>
    </div>
  );
}
