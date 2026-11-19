import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <div className="text-5xl font-bold text-primary">404</div>
      <h1 className="text-lg font-semibold">Page introuvable</h1>
      <p className="text-sm text-muted-foreground">La page demandée n'existe pas ou a été déplacée.</p>
      <Button asChild>
        <Link to="/">Retour au tableau de bord</Link>
      </Button>
    </div>
  );
}
