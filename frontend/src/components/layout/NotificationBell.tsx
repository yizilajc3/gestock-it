import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, CircleAlert, FileText, Info, OctagonX, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { timeAgo, type AppNotification, type NotificationLevel } from '@/types/alerts';

const POLL_MS = 60_000;
const CHANGED = 'gestock:notifications-changed';

/** À appeler après une lecture faite ailleurs que dans la cloche (page Notifications). */
export const notifyNotificationsChanged = () => window.dispatchEvent(new Event(CHANGED));

export const LEVEL_STYLE: Record<NotificationLevel, { Icon: typeof Info; className: string }> = {
  INFO: { Icon: FileText, className: 'bg-primary/10 text-primary' },
  SUCCES: { Icon: CheckCheck, className: 'bg-success/15 text-success' },
  AVERTISSEMENT: { Icon: TriangleAlert, className: 'bg-warning/20 text-warning-foreground dark:text-warning' },
  CRITIQUE: { Icon: OctagonX, className: 'bg-destructive/10 text-destructive' },
};

/** Cloche de la barre supérieure : nombre de notifications non lues et dernières notifications. */
export function NotificationBell() {
  const { can, status } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const enabled = status === 'authenticated' && can('notifications.view');

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.get<{ data: AppNotification[]; unread: number }>('/notifications', { params: { pageSize: 8 } });
      setItems(data.data);
      setUnread(data.unread);
    } catch {
      /* réseau indisponible : nouvelle tentative au prochain cycle */
    }
  }, [enabled]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    const onChanged = () => void load();
    window.addEventListener(CHANGED, onChanged);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(CHANGED, onChanged);
    };
  }, [load]);

  async function open(n: AppNotification) {
    if (!n.readAt) {
      await api.patch(`/notifications/${n.id}/read`).catch(() => undefined);
      void load();
    }
    if (n.link) navigate(n.link);
  }

  async function readAll() {
    await api.post('/notifications/read-all').catch(() => undefined);
    void load();
  }

  return (
    <DropdownMenu onOpenChange={(o) => o && void load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications : ${unread} non lue(s)` : 'Notifications'}>
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between px-3 py-2">
          <DropdownMenuLabel className="p-0">Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <button type="button" onClick={() => void readAll()} className="text-xs text-primary hover:underline">Tout marquer comme lu</button>
          )}
        </div>
        <DropdownMenuSeparator className="m-0" />
        <div className="max-h-96 overflow-y-auto">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1 px-2 py-8 text-sm text-muted-foreground"><Info className="size-5" /> Aucune notification</div>
          ) : (
            items.map((n) => {
              const { Icon, className } = LEVEL_STYLE[n.level];
              return (
                <DropdownMenuItem key={n.id} onSelect={() => void open(n)} className={cn('items-start gap-2.5 rounded-none px-3 py-2.5', !n.readAt && 'bg-primary/5')}>
                  <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md', className)}><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
                    <span className="line-clamp-2 block text-xs text-muted-foreground">{n.message}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <CircleAlert className="mt-1 size-2.5 shrink-0 fill-primary text-primary" aria-label="Non lue" />}
                </DropdownMenuItem>
              );
            })
          )}
        </div>
        <DropdownMenuSeparator className="m-0" />
        <DropdownMenuItem asChild className="justify-center rounded-none py-2 text-sm text-primary">
          <Link to="/notifications">Voir toutes les notifications</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
