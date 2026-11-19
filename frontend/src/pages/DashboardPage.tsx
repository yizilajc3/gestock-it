import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Database, RefreshCw, Server, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface HealthResponse {
  application: string;
  api: 'ok';
  database: 'ok' | 'indisponible';
  horodatage: string;
}

type Status = 'ok' | 'ko' | 'loading';

const PHASES = [
  'Architecture du projet',
  'Schéma PostgreSQL et migrations Prisma',
  'Authentification et rôles',
  'Organisation administrative',
  'Gestion des articles',
  'Gestion des entrées',
  'Gestion des sorties',
  'Calcul et état du stock',
  'Tableau de bord',
  'Statistiques de consommation',
  'Alertes automatiques et emails',
  "Journal d'audit",
  'Rapports PDF et Excel',
  'Tests et sécurisation',
  'Déploiement avec Docker',
];
const CURRENT_PHASE = 5;

function StatusRow({ icon: Icon, label, status, detail }: { icon: typeof Server; label: string; status: Status; detail: string }) {
  return (
    <div className="flex items-center gap-3 rounded-md border p-3">
      <div className="flex size-9 items-center justify-center rounded-md bg-muted">
        <Icon className="size-4.5 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="truncate text-xs text-muted-foreground">{detail}</div>
      </div>
      {status === 'loading' ? (
        <Skeleton className="h-5 w-20" />
      ) : status === 'ok' ? (
        <Badge className="shrink-0 bg-success text-success-foreground"><CheckCircle2 /> Opérationnel</Badge>
      ) : (
        <Badge variant="destructive" className="shrink-0"><XCircle /> Indisponible</Badge>
      )}
    </div>
  );
}

/**
 * Tableau de bord - Phase 1.
 * Affiche l'état réel du système (API + PostgreSQL) et l'avancement du projet.
 * Les indicateurs de stock et graphiques Recharts sont livrés en phase 9.
 */
export function DashboardPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiStatus, setApiStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (notify = false) => {
    setApiStatus('loading');
    try {
      const { data } = await api.get<HealthResponse>('/health', { validateStatus: (s) => s === 200 || s === 503 });
      setHealth(data);
      setApiStatus('ok');
      setError(null);
      if (notify) {
        if (data.database === 'ok') toast.success('Tous les services sont opérationnels');
        else toast.warning("L'API répond mais la base de données est indisponible");
      }
    } catch (e) {
      setHealth(null);
      setApiStatus('ko');
      setError(getErrorMessage(e));
      if (notify) toast.error(getErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const dbStatus: Status = apiStatus === 'loading' ? 'loading' : health?.database === 'ok' ? 'ok' : 'ko';

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        description="Bienvenue sur GESTOCK IT, la plateforme de gestion du stock informatique."
        actions={
          <Button variant="outline" onClick={() => void check(true)} disabled={apiStatus === 'loading'}>
            <RefreshCw className={cn(apiStatus === 'loading' && 'animate-spin')} /> Vérifier les services
          </Button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardHeader>
            <CardTitle>État du système</CardTitle>
            <CardDescription>Contrôle en temps réel des services</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <StatusRow
              icon={Server}
              label="API Express"
              status={apiStatus}
              detail={apiStatus === 'ko' ? (error ?? 'Injoignable') : '/api - REST'}
            />
            <StatusRow
              icon={Database}
              label="Base de données PostgreSQL"
              status={dbStatus}
              detail={health ? `Dernier contrôle : ${new Date(health.horodatage).toLocaleString('fr-FR')}` : 'Via Prisma ORM'}
            />
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Avancement du développement</CardTitle>
            <CardDescription>
              Phase {CURRENT_PHASE} sur {PHASES.length} - les indicateurs et graphiques du stock arrivent en phase 9
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-1.5 sm:grid-cols-2">
              {PHASES.map((p, i) => {
                const n = i + 1;
                const done = n < CURRENT_PHASE;
                const current = n === CURRENT_PHASE;
                return (
                  <li
                    key={p}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                      current && 'bg-primary/10 font-medium text-primary',
                      !done && !current && 'text-muted-foreground',
                    )}
                  >
                    {done || current ? (
                      <CheckCircle2 className={cn('size-4 shrink-0', done ? 'text-success' : 'text-primary')} />
                    ) : (
                      <CircleDashed className="size-4 shrink-0" />
                    )}
                    <span className="w-6 shrink-0 tabular-nums">{n}.</span>
                    <span className="truncate">{p}</span>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
