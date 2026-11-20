import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck, Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { DataPagination } from '@/components/data/DataPagination';
import { LEVEL_STYLE, notifyNotificationsChanged } from '@/components/layout/NotificationBell';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { PageMeta } from '@/types/auth';
import { timeAgo, type AppNotification } from '@/types/alerts';

/** Toutes les notifications de l'utilisateur connecté. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const [result, setResult] = useState<{ data: AppNotification[]; meta: PageMeta; unread: number } | null>(null);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: AppNotification[]; meta: PageMeta; unread: number }>('/notifications', { params: { page, pageSize: 20, unread: onlyUnread || undefined } });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [page, onlyUnread]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [onlyUnread]);

  async function open(n: AppNotification) {
    if (!n.readAt) {
      await api.patch(`/notifications/${n.id}/read`).catch(() => undefined);
      notifyNotificationsChanged();
    }
    if (n.link) navigate(n.link);
    else void load();
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        description={result ? `${result.unread} notification(s) non lue(s)` : 'Alertes de stock, consommation et rapports périodiques.'}
        actions={
          <>
            <Button variant={onlyUnread ? 'default' : 'outline'} onClick={() => setOnlyUnread((v) => !v)}>{onlyUnread ? 'Non lues' : 'Toutes'}</Button>
            <Button variant="outline" disabled={!result?.unread} onClick={() => void api.post('/notifications/read-all').then(() => { notifyNotificationsChanged(); return load(); })}><CheckCheck /> Tout marquer comme lu</Button>
          </>
        }
      />
      <Card className="gap-0 overflow-hidden py-0">
        {!result ? (
          <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : result.data.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-muted-foreground"><Inbox className="size-8" /> Aucune notification</div>
        ) : (
          <ul className="divide-y">
            {result.data.map((n) => {
              const { Icon, className } = LEVEL_STYLE[n.level];
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => void open(n)} className={cn('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-accent/40', !n.readAt && 'bg-primary/5')}>
                    <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md', className)}><Icon className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                      <span className="block text-sm text-muted-foreground">{n.message}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground" title={new Date(n.createdAt).toLocaleString('fr-FR')}>{timeAgo(n.createdAt)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {result && result.data.length > 0 && <DataPagination meta={result.meta} onPageChange={setPage} />}
      </Card>
    </>
  );
}
