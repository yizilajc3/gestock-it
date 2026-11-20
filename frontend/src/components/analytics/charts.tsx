import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const nf = new Intl.NumberFormat('fr-FR');
const axisStyle = { fontSize: 11, fill: 'var(--viz-axis)' };

/** Infobulle commune : texte en encre neutre, pastille de couleur pour l'identité. */
function TooltipBox({ title, rows }: { title: string; rows: { color?: string; label: string; value: string; dashed?: boolean }[] }) {
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <div className="mb-1 font-medium">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2">
          {r.color && (
            <span
              className="inline-block h-0.5 w-3.5"
              style={{ background: r.dashed ? `repeating-linear-gradient(90deg, ${r.color} 0 3px, transparent 3px 5px)` : r.color }}
              aria-hidden
            />
          )}
          <span className="text-muted-foreground">{r.label}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export interface FlowPoint { date: string; entries: number; exits: number; entryVouchers: number; exitVouchers: number }

const shortDate = (iso: string, bucket: 'day' | 'week') => {
  const d = new Date(`${iso}T12:00:00Z`);
  const s = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  return bucket === 'week' ? `sem. ${s}` : s;
};

/**
 * Évolution des entrées et sorties (quantités).
 * Vert = entrées (trait plein), rouge = sorties (tirets) : l'identité ne repose pas sur la seule couleur.
 */
export function FlowChart({ points, bucket }: { points: FlowPoint[]; bucket: 'day' | 'week' }) {
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--viz-in)]" /> Entrées</span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4" style={{ background: 'repeating-linear-gradient(90deg, var(--viz-out) 0 4px, transparent 4px 7px)' }} /> Sorties
        </span>
      </div>
      <div className="h-64" role="img" aria-label="Évolution des quantités entrées et sorties">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 6, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d, bucket)} tick={axisStyle} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis allowDecimals={false} tick={axisStyle} tickLine={false} axisLine={false} width={44} />
            <Tooltip
              cursor={{ stroke: 'var(--viz-axis)', strokeDasharray: '3 3' }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={bucket === 'week' ? `Semaine du ${shortDate(String(label), 'day')}` : new Date(`${label}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                    rows={[
                      { color: 'var(--viz-in)', label: 'Entrées', value: `${nf.format(Number(payload[0].payload.entries))} (${payload[0].payload.entryVouchers} bon·s)` },
                      { color: 'var(--viz-out)', dashed: true, label: 'Sorties', value: `${nf.format(Number(payload[0].payload.exits))} (${payload[0].payload.exitVouchers} bon·s)` },
                    ]}
                  />
                ) : null
              }
            />
            <Line type="monotone" dataKey="entries" name="Entrées" stroke="var(--viz-in)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />
            <Line type="monotone" dataKey="exits" name="Sorties" stroke="var(--viz-out)" strokeWidth={2} strokeDasharray="5 3" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export interface BarDatum { key: string; label: string; value: number; detail?: string }

/**
 * Barres horizontales à une seule série (classements) : libellés lisibles, valeur en bout de barre,
 * extrémité arrondie, infobulle avec le détail (ex. nombre de bons).
 */
export function RankBarChart({ data, unitLabel, color = 'var(--viz-1)', ariaLabel }: { data: BarDatum[]; unitLabel: string; color?: string; ariaLabel: string }) {
  const height = Math.max(120, data.length * 30 + 16);
  return (
    <div style={{ height }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 0 }} barCategoryGap={6}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="label"
            width={170}
            tick={{ fontSize: 12, fill: 'var(--foreground)' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: string) => (v.length > 26 ? `${v.slice(0, 25)}…` : v)}
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as BarDatum | undefined;
              return active && d ? (
                <TooltipBox title={d.label} rows={[{ color, label: unitLabel, value: nf.format(d.value) }, ...(d.detail ? [{ label: 'Détail', value: d.detail }] : [])]} />
              ) : null;
            }}
          />
          <Bar
            dataKey="value"
            fill={color}
            radius={[0, 4, 4, 0]}
            maxBarSize={18}
            label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)', formatter: (v: unknown) => nf.format(Number(v)) }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface DailyPoint { date: string; quantity: number; movements: number }

/** Évolution quotidienne d'une seule mesure (barres verticales), infobulle avec le nombre de bons. */
export function DailyBarChart({ points, color = 'var(--viz-out)', unitLabel, ariaLabel }: { points: DailyPoint[]; color?: string; unitLabel: string; ariaLabel: string }) {
  return (
    <div className="h-56" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap={3}>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d, 'day')} tick={axisStyle} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis allowDecimals={false} tick={axisStyle} tickLine={false} axisLine={false} width={40} />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as DailyPoint | undefined;
              return active && p ? (
                <TooltipBox
                  title={new Date(`${p.date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                  rows={[{ color, label: unitLabel, value: nf.format(p.quantity) }, { label: 'Bons de sortie', value: String(p.movements) }]}
                />
              ) : null;
            }}
          />
          <Bar dataKey="quantity" fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
