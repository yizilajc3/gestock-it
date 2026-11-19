import { useState } from 'react';
import { Check, Copy, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  data: { email: string; password: string } | null;
  onClose: () => void;
}

/** Affiche UNE SEULE FOIS le mot de passe provisoire (il n'est stocké nulle part en clair). */
export function TemporaryPasswordDialog({ data, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* presse-papiers indisponible : l'utilisateur peut sélectionner le texte */
    }
  }

  return (
    <Dialog open={!!data} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Mot de passe provisoire</DialogTitle>
          <DialogDescription>
            À transmettre à <strong className="text-foreground">{data?.email}</strong> par un canal sûr.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-md border bg-muted/50 p-3">
          <code className="flex-1 text-lg font-semibold tracking-wider select-all">{data?.password}</code>
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />} {copied ? 'Copié' : 'Copier'}
          </Button>
        </div>
        <p className="flex gap-2 text-sm text-warning-foreground dark:text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          Ce mot de passe ne sera plus affiché. L'utilisateur devra le changer à sa première connexion.
        </p>
        <DialogFooter>
          <Button onClick={onClose}>J'ai noté le mot de passe</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
