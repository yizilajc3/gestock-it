import { Badge } from '@/components/ui/badge';
import type { RecordStatus } from '@/types/auth';

export function StatusBadge({ status, feminine }: { status: RecordStatus; feminine?: boolean }) {
  return status === 'ACTIF' ? (
    <Badge className="bg-success/15 text-success">{feminine ? 'Active' : 'Actif'}</Badge>
  ) : (
    <Badge variant="secondary">{feminine ? 'Désactivée' : 'Désactivé'}</Badge>
  );
}
