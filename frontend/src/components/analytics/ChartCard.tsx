import { useState, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export interface TableView {
  columns: { header: string; align?: 'right' }[];
  rows: (string | number)[][];
}

interface Props {
  title: string;
  description?: string;
  /** Contenu à droite du titre (onglets, légende...) */
  action?: ReactNode;
  children: ReactNode;
  /** Vue tableau équivalente (accessibilité, lecture exacte des valeurs) */
  table?: TableView;
  empty?: boolean;
  emptyLabel?: string;
  className?: string;
}

/** Carte de graphique avec bascule Graphique / Tableau. */
export function ChartCard({ title, description, action, children, table, empty, emptyLabel = 'Aucune donnée sur la période', className }: Props) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription className="mt-1">{description}</CardDescription>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {table && !empty && (
            <Button variant="ghost" size="icon-sm" onClick={() => setAsTable((v) => !v)} aria-label={asTable ? 'Afficher le graphique' : 'Afficher le tableau'} title={asTable ? 'Graphique' : 'Tableau'}>
              {asTable ? <BarChart3 /> : <Table2 />}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {empty ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">{emptyLabel}</div>
        ) : asTable && table ? (
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {table.columns.map((c) => <TableHead key={c.header} className={c.align === 'right' ? 'text-right' : ''}>{c.header}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((r, i) => (
                  <TableRow key={i}>
                    {r.map((v, j) => <TableCell key={j} className={table.columns[j]?.align === 'right' ? 'text-right tabular-nums' : ''}>{v}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}
