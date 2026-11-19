import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';

/** Champ de formulaire : libellé, contrôle, aide et message d'erreur accessibles. */
export function FormField({
  id, label, error, hint, children, required,
}: { id: string; label: string; error?: string; hint?: string; children: ReactNode; required?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive" aria-hidden> *</span>}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
