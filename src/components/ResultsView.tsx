/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate, formatNumber, pathFor } from '../lib/i18n';
import { listResults, clearResults, parseImport, importResults, exportPayload } from '../lib/state/results';
import { downloadText } from '../lib/state/depth';

export default function ResultsView({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => listResults().then(setRows);
  useEffect(() => { refresh(); }, []);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setMsg({ text: t('results.importError'), error: true }); return; }
    const parsed = parseImport(await f.text());
    if (!parsed) { setMsg({ text: t('results.importError'), error: true }); return; }
    const n = await importResults(parsed);
    setMsg({ text: t('results.imported', { count: n }) });
    refresh();
  };
  const del = async () => { if (!confirm(t('results.deleteConfirm'))) return; await clearResults(); setMsg({ text: t('results.deleted') }); refresh(); };
  const date = (s: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));
  const completed = rows?.filter((r) => r.status === 'completed').length ?? 0;

  return (
    <div class="results">
      <p class="note">{t('results.notClinical')}</p>
      {msg && <p class={msg.error ? 'error' : 'ok'} role="status">{msg.text}</p>}
      {rows === null ? <p>{t('common.loading')}</p> : rows.length === 0 ? (
        <div class="results__empty"><p>{t('results.empty')}</p><a class="btn btn--solid" href={pathFor('challenge.abx', locale)}>{t('results.startTest')}</a></div>
      ) : (
        <>
          <div class="table-wrap"><table class="data">
            <thead><tr><th scope="col">{t('results.colDate')}</th><th scope="col">{t('results.colMaterial')}</th><th scope="col">{t('results.colScore')}</th><th scope="col">{t('results.colP')}</th><th scope="col">{t('results.colStatus')}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr>
                <td>{r.savedAt ? date(r.savedAt) : '—'}</td>
                <td>{r.material ? `${t(`samples.${r.material.clip}`)} · ${String(r.material.b)}` : String(r.config?.sourceB ?? '—')}</td>
                <td>{r.status === 'completed' ? `${r.correct}/${r.n}` : '—'}</td>
                <td>{r.pValue !== null && r.pValue !== undefined ? formatNumber(r.pValue, locale, { maximumSignificantDigits: 3 }) : '—'}</td>
                <td>{t(`results.status.${r.status}`)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {completed > 1 && <p class="small">{t('results.multiple', { count: completed, expected: formatNumber(completed * 0.05, locale, { maximumFractionDigits: 2 }) })}</p>}
        </>
      )}
      <div class="cluster">
        <button type="button" class="btn" disabled={!rows?.length} onClick={() => rows && downloadText('labsound-results.json', exportPayload(rows))}>{t('results.exportAll')}</button>
        <button type="button" class="btn" onClick={() => file.current?.click()}>{t('results.importLabel')}</button>
        <input ref={file} type="file" accept="application/json,.json" class="visually-hidden" tabIndex={-1} aria-label={t('results.importLabel')} onChange={(e) => onImport((e.target as HTMLInputElement).files?.[0])} />
        <button type="button" class="btn btn--stop" disabled={!rows?.length} onClick={del}>{t('results.deleteAll')}</button>
      </div>
    </div>
  );
}
