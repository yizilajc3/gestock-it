import { Link } from 'react-router-dom';
import { Construction } from 'lucide-react';
import type { NavItem } from '@/config/navigation';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/** Page d'un module dont le développement est planifié dans une phase ultérieure. */
export function ModulePendingPage({ item }: { item: NavItem }) {
  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-warning/15 text-warning">
            <Construction className="size-6" />
          </div>
          <div>
            <h2 className="font-semibold">Module en cours de développement</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Ce module sera livré en <strong>phase {item.phase}</strong>. Aucune donnée fictive n'est affichée :
              il sera directement branché sur l'API et la base PostgreSQL.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to="/">Retour au tableau de bord</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
