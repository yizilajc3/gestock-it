import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOrgTree } from '@/hooks/useOrgTree';
import { cn } from '@/lib/utils';
import type { OrgSelection } from '@/types/organization';

const ALL = '__all__';

const LEVELS = [
  { key: 'departmentId', label: 'Département', all: 'Tous les départements', empty: 'Choisir un département' },
  { key: 'directionId', label: 'Direction', all: 'Toutes les directions', empty: 'Choisir une direction' },
  { key: 'unitId', label: 'Unité', all: 'Toutes les unités', empty: 'Choisir une unité' },
  { key: 'serviceId', label: 'Service', all: 'Tous les services', empty: 'Choisir un service' },
] as const;

interface Props {
  value: OrgSelection;
  onChange: (value: OrgSelection) => void;
  /** Nombre de niveaux affichés (1 = département seul ... 4 = jusqu'au service) */
  depth?: 1 | 2 | 3 | 4;
  /** Mode filtre : option « Tous » à chaque niveau, pas de libellés */
  mode?: 'form' | 'filter';
  /** Uniquement les éléments actifs (par défaut en formulaire) */
  activeOnly?: boolean;
  errors?: Partial<Record<keyof OrgSelection, string>>;
  disabled?: boolean;
  className?: string;
  idPrefix?: string;
}

/**
 * Listes déroulantes dépendantes : le département filtre les directions,
 * la direction filtre les unités, l'unité filtre les services.
 * Changer un niveau réinitialise les niveaux inférieurs.
 */
export function OrgCascadeSelect({
  value, onChange, depth = 4, mode = 'form', activeOnly = mode === 'form', errors, disabled, className, idPrefix = 'org',
}: Props) {
  const { tree, loading } = useOrgTree(activeOnly);

  const options = useMemo(() => {
    const departments = tree ?? [];
    const directions = departments.find((d) => d.id === value.departmentId)?.directions ?? [];
    const units = directions.find((d) => d.id === value.directionId)?.units ?? [];
    const services = units.find((u) => u.id === value.unitId)?.services ?? [];
    return { departmentId: departments, directionId: directions, unitId: units, serviceId: services };
  }, [tree, value.departmentId, value.directionId, value.unitId]);

  function set(level: number, id: string) {
    const next = { ...value };
    const keys = LEVELS.map((l) => l.key);
    next[keys[level]] = id === ALL ? '' : id;
    for (let i = level + 1; i < keys.length; i++) next[keys[i]] = ''; // réinitialise les niveaux inférieurs
    onChange(next);
  }

  return (
    <div className={cn('grid gap-3', mode === 'form' ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4', className)}>
      {LEVELS.slice(0, depth).map((level, i) => {
        const parentKey = i > 0 ? LEVELS[i - 1].key : null;
        const parentMissing = parentKey ? !value[parentKey] : false;
        const items = options[level.key];
        const id = `${idPrefix}-${level.key}`;
        const error = errors?.[level.key];

        const select = (
          <Select
            value={value[level.key] || (mode === 'filter' ? ALL : '')}
            onValueChange={(v) => set(i, v)}
            disabled={disabled || loading || parentMissing}
          >
            <SelectTrigger id={id} className="w-full" aria-invalid={!!error} aria-label={mode === 'filter' ? level.label : undefined}>
              <SelectValue placeholder={loading ? 'Chargement...' : parentMissing ? `Choisir d'abord : ${LEVELS[i - 1].label.toLowerCase()}` : level.empty} />
            </SelectTrigger>
            <SelectContent>
              {mode === 'filter' && <SelectItem value={ALL}>{level.all}</SelectItem>}
              {items.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                  <span className="ml-1 text-xs text-muted-foreground">({o.code}){o.status === 'INACTIF' ? ' - désactivé' : ''}</span>
                </SelectItem>
              ))}
              {mode === 'form' && items.length === 0 && !loading && (
                <div className="px-2 py-1.5 text-sm text-muted-foreground">Aucun élément actif</div>
              )}
            </SelectContent>
          </Select>
        );

        return mode === 'filter' ? (
          <div key={level.key}>{select}</div>
        ) : (
          <div key={level.key} className="space-y-1.5">
            <Label htmlFor={id}>
              {level.label}
              <span className="text-destructive" aria-hidden> *</span>
            </Label>
            {select}
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          </div>
        );
      })}
    </div>
  );
}
