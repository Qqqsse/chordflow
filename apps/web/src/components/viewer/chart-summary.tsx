import type { ChartDocument } from '@chordflow/chart-schema';
import type { ChartDisplay } from '@chordflow/music-theory';

/** Key, capo, metre and tempo at a glance, the way printed chord sheets open. */
export function ChartSummary({
  chart,
  display,
  capoFret,
}: {
  chart: ChartDocument;
  display: ChartDisplay;
  capoFret: number;
}) {
  const { concert, sounding, shape } = display.keys;
  const items: { label: string; value: string; testId?: string }[] = [
    { label: '原調', value: concert ?? '未知', testId: 'key-concert' },
    { label: 'Capo', value: capoFret === 0 ? '不夾' : `第 ${String(capoFret)} 格` },
    { label: '指法調', value: shape ?? '—', testId: 'key-shape' },
    { label: '實際發聲', value: sounding ?? '—', testId: 'key-sounding' },
  ];
  if (chart.timeSignature !== null) items.push({ label: '拍號', value: chart.timeSignature });
  if (chart.defaultBpm !== null) items.push({ label: '拍速', value: String(chart.defaultBpm) });
  return (
    <div className="space-y-1">
      <dl className="flex flex-wrap gap-x-6 gap-y-1" aria-live="polite" data-testid="chart-summary">
        {items.map((item) => (
          <div key={item.label} className="flex items-baseline gap-2">
            <dt className="text-sm text-ink-muted">{item.label}</dt>
            <dd className="text-lg font-semibold" data-testid={item.testId}>
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
      {chart.importMetadata.format === 'ai_draft' && (
        <p className="text-xs text-ink-muted">
          和弦、調性與拍速由程式推估，可能有誤，可以編輯修改；Capo
          是系統建議的位置，可以在下方調整。
        </p>
      )}
    </div>
  );
}
