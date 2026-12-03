import { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO, type Budget } from '@/lib/budget';
import type { License, LicenseType } from '@/types/licenses';
import { useAllowedBudgets } from '@/hooks/useAllowedBudgets';

const NONE = 'AUCUN';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  license?: License | null;
  onSaved: (l: License) => void;
}

/**
 * Création et modification d'une licence. La clé saisie est envoyée une seule fois
 * puis chiffrée par le serveur : en modification, le champ vide la laisse inchangée.
 */
export function LicenseFormDialog({ open, onOpenChange, license, onSaved }: Props) {
  const editing = !!license;
  const currentBudget = useCurrentBudget();
  const allowed = useAllowedBudgets();
  const options = useReferentialOptions(open);
  const [f, setF] = useState({
    software: '', publisher: '', version: '', type: 'ABONNEMENT' as LicenseType, seats: '1', budget: currentBudget as Budget,
    purchaseDate: '', startDate: '', expiryDate: '', cost: '', supplierId: NONE, contractRef: '', notes: '',
  });
  const [key, setKey] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const l = license;
    setF({
      software: l?.software ?? '', publisher: l?.publisher ?? '', version: l?.version ?? '', type: l?.type ?? 'ABONNEMENT',
      seats: String(l?.seats ?? 1), budget: l?.budget ?? currentBudget, purchaseDate: l?.purchaseDate ?? '', startDate: l?.startDate ?? '',
      expiryDate: l?.expiryDate ?? '', cost: l?.cost === null || l?.cost === undefined ? '' : String(l.cost), supplierId: l?.supplierId ?? NONE,
      contractRef: l?.contractRef ?? '', notes: l?.notes ?? '',
    });
    setKey('');
    setRemoveKey(false);
    setShowKey(false);
    setErrors({});
  }, [open, license, currentBudget]);

  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    const e: Record<string, string> = {};
    if (!f.software.trim()) e.software = 'Le nom du logiciel est requis';
    if (!(Number(f.seats) >= 1)) e.seats = 'Au moins 1 poste';
    if (f.type === 'ABONNEMENT' && !f.expiryDate) e.expiryDate = "La date d'expiration est obligatoire pour un abonnement";
    if (f.startDate && f.expiryDate && f.expiryDate < f.startDate) e.expiryDate = "L'expiration doit suivre la date de début";
    setErrors(e);
    if (Object.keys(e).length) return;

    const body = {
      software: f.software, publisher: f.publisher, version: f.version, type: f.type, seats: Number(f.seats), budget: f.budget,
      purchaseDate: f.purchaseDate, startDate: f.startDate, expiryDate: f.type === 'ABONNEMENT' ? f.expiryDate : '',
      cost: f.cost === '' ? null : Number(f.cost), supplierId: f.supplierId === NONE ? null : f.supplierId,
      contractRef: f.contractRef, notes: f.notes,
      // Clé : inchangée si rien n'est saisi en modification
      licenseKey: removeKey ? null : key ? key : editing ? undefined : null,
    };
    setSaving(true);
    try {
      const { data } = editing
        ? await api.patch<{ data: License }>(`/licenses/${license!.id}`, body)
        : await api.post<{ data: License }>('/licenses', body);
      toast.success(editing ? 'Licence modifiée' : `Licence ${data.data.code} créée`);
      onSaved(data.data);
      onOpenChange(false);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier la licence ${license!.code}` : 'Nouvelle licence'}</DialogTitle>
          <DialogDescription>Les champs marqués * sont obligatoires. Chaque modification est tracée dans l'audit.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <FormField id="lic-software" label="Logiciel" required error={errors.software}>
                <Input id="lic-software" value={f.software} onChange={(e) => set('software')(e.target.value)} placeholder="Ex. Microsoft 365 Business Standard" />
              </FormField>
            </div>
            <FormField id="lic-version" label="Version">
              <Input id="lic-version" value={f.version} onChange={(e) => set('version')(e.target.value)} placeholder="Ex. 2024" />
            </FormField>
            <FormField id="lic-publisher" label="Éditeur">
              <Input id="lic-publisher" value={f.publisher} onChange={(e) => set('publisher')(e.target.value)} placeholder="Ex. Microsoft" />
            </FormField>
            <FormField id="lic-type" label="Type" required>
              <Select value={f.type} onValueChange={(v) => set('type')(v)}>
                <SelectTrigger id="lic-type" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ABONNEMENT">Abonnement (avec échéance)</SelectItem>
                  <SelectItem value="PERPETUELLE">Perpétuelle (sans échéance)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="lic-seats" label="Nombre de postes" required error={errors.seats} hint={editing ? `${license!.usedSeats} déjà attribué(s)` : undefined}>
              <Input id="lic-seats" type="number" min={1} step={1} value={f.seats} onChange={(e) => set('seats')(e.target.value)} />
            </FormField>
          </section>

          <section className="grid gap-4 sm:grid-cols-3">
            <FormField id="lic-purchase" label="Date d'achat">
              <Input id="lic-purchase" type="date" value={f.purchaseDate} onChange={(e) => set('purchaseDate')(e.target.value)} />
            </FormField>
            <FormField id="lic-start" label="Début de validité">
              <Input id="lic-start" type="date" value={f.startDate} onChange={(e) => set('startDate')(e.target.value)} />
            </FormField>
            <FormField id="lic-expiry" label="Date d'expiration" required={f.type === 'ABONNEMENT'} error={errors.expiryDate} hint={f.type === 'PERPETUELLE' ? 'Sans objet pour une licence perpétuelle' : undefined}>
              <Input id="lic-expiry" type="date" value={f.type === 'PERPETUELLE' ? '' : f.expiryDate} disabled={f.type === 'PERPETUELLE'} onChange={(e) => set('expiryDate')(e.target.value)} />
            </FormField>
            <FormField id="lic-budget" label="Budget" required>
              <Select value={f.budget} onValueChange={(v) => set('budget')(v)}>
                <SelectTrigger id="lic-budget" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{allowed.map((b) => <SelectItem key={b} value={b}>{BUDGET_INFO[b].code} · {BUDGET_INFO[b].label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField id="lic-cost" label="Coût">
              <Input id="lic-cost" type="number" min={0} step="0.01" value={f.cost} onChange={(e) => set('cost')(e.target.value)} />
            </FormField>
            <FormField id="lic-supplier" label="Fournisseur">
              <Select value={f.supplierId} onValueChange={(v) => set('supplierId')(v)}>
                <SelectTrigger id="lic-supplier" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Aucun</SelectItem>
                  {options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  {license?.supplier && !options?.suppliers.some((s) => s.id === license.supplier!.id) && <SelectItem value={license.supplier.id}>{license.supplier.name} (désactivé)</SelectItem>}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="lic-contract" label="Référence du contrat ou de la commande">
              <Input id="lic-contract" value={f.contractRef} onChange={(e) => set('contractRef')(e.target.value)} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField
                id="lic-key"
                label="Clé de licence"
                hint={editing
                  ? (license!.hasKey ? 'Une clé est enregistrée (chiffrée). Laissez vide pour la conserver, ou saisissez la nouvelle clé.' : 'Aucune clé enregistrée.')
                  : 'Chiffrée avant enregistrement ; sa consultation est tracée dans l’audit.'}
              >
                <div className="flex gap-2">
                  <Input
                    id="lic-key" className="font-mono" autoComplete="off" spellCheck={false} type={showKey ? 'text' : 'password'}
                    value={key} disabled={removeKey} onChange={(e) => setKey(e.target.value)} placeholder={editing && license!.hasKey ? '••••• (inchangée)' : 'XXXXX-XXXXX-XXXXX-XXXXX'}
                  />
                  <Button type="button" variant="outline" size="icon" aria-label={showKey ? 'Masquer la clé' : 'Afficher la saisie'} onClick={() => setShowKey((v) => !v)}>
                    {showKey ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
                {editing && license!.hasKey && (
                  <label className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={removeKey} onChange={(e) => setRemoveKey(e.target.checked)} /> Effacer la clé enregistrée
                  </label>
                )}
              </FormField>
            </div>
          </section>

          <FormField id="lic-notes" label="Notes">
            <textarea
              id="lic-notes" rows={2} value={f.notes} onChange={(e) => set('notes')(e.target.value)}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </FormField>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
