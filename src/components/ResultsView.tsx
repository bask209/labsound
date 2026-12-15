/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate, formatNumber, pathFor } from '../lib/i18n';
import { listResults, displayResults, clearResults, parseImport, parseImportProfiles, importResults, exportStoredResults, listProfiles, saveProfile, deleteProfile, getActiveProfile, setActiveProfile, onProfileChange, onResultsVersionChange, ResultsDatabaseError, type Profile, type ProfileKind } from '../lib/state/results';
import { downloadText } from '../lib/state/depth';
import { deleteAbxKey } from '../lib/experiments/abx-resume';

const KINDS: ProfileKind[] = ['wired', 'usb-dac', 'bluetooth', 'laptop', 'monitors', 'other'];

export default function ResultsView({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [rows, setRows] = useState<ReturnType<typeof displayResults> | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; kind: ProfileKind; notes: string }>({ name: '', kind: 'wired', notes: '' });
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [reload, setReload] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const showStorageError = (error: unknown, fallback: string) => {
    const key = error instanceof ResultsDatabaseError ? `errors.${error.code}` : fallback;
    setMsg({ text: t(key), error: true });
  };
  const refresh = async () => {
    try {
      const [currentRows, currentProfiles] = await Promise.all([listResults(), listProfiles()]);
      setRows(displayResults(currentRows)); setProfiles(currentProfiles); setActive(getActiveProfile()?.id ?? null);
      setReadFailed(false);
    } catch (error) {
      setReadFailed(true);
      showStorageError(error, 'results.readStorageError');
    }
  };
  useEffect(() => {
    const unsubscribe = onResultsVersionChange(() => setReload(true));
    void refresh();
    const unsubscribeProfiles = onProfileChange(() => { void refresh(); });
    return () => { unsubscribe(); unsubscribeProfiles(); };
  }, []);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setMsg({ text: t('results.importError'), error: true }); return; }
    const text = await f.text();
    const parsed = parseImport(text), ps = parseImportProfiles(text);
    if (!parsed || !ps) { setMsg({ text: t('results.importError'), error: true }); return; }
    try {
      const { written, skipped, profilesWritten, profilesSkipped } = await importResults(parsed, ps);
      setMsg({ text: [
        t('results.imported', { count: written }), t('results.importSkipped', { count: skipped }),
        t('results.importedProfiles', { count: profilesWritten }), t('results.importSkippedProfiles', { count: profilesSkipped }),
      ].join(' ') });
    } catch (error) {
      showStorageError(error, 'results.importStorageError');
      return;
    }
    void refresh();
  };
  const exportAll = async () => {
    try {
      downloadText('labsound-results.json', await exportStoredResults());
    } catch (error) {
      showStorageError(error, 'results.readStorageError');
    }
  };
  const del = async () => {
    if (!confirm(t('results.deleteConfirm'))) return;
    try {
      await Promise.all((await clearResults()).map(deleteAbxKey));
      setMsg({ text: t('results.deleted') });
      void refresh();
    } catch (error) {
      showStorageError(error, 'results.deleteStorageError');
    }
  };
  const addSetup = async (e: Event) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      const p = await saveProfile({ name: form.name.trim(), kind: form.kind, notes: form.notes });
      setActiveProfile(p); setForm({ name: '', kind: 'wired', notes: '' });
    } catch (error) {
      showStorageError(error, 'results.importStorageError');
    }
  };
  const date = (s: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));
  const completed = rows?.filter((r) => !r.imported && r.status === 'completed' && r.pValue !== null && r.pValue !== undefined).length ?? 0;
  const perSetup = profiles.map((p) => {
    const rs = (rows ?? []).filter((r) => !r.imported && r.profile?.id === p.id && r.status === 'completed' && typeof r.pValue === 'number');
    return { p, runs: rs.length, sig: rs.filter((r) => r.pValue !== null && r.pValue < 0.05).length };
  });

  return (
    <div class="results">
      <p class="note">{t('results.notClinical')}</p>
      {reload && <p class="error" role="alert">{t('errors.E_DB_RELOAD')}</p>}
      {msg && <p class={msg.error ? 'error' : 'ok'} role="status">{msg.text}</p>}

      <section class="panel setups" aria-labelledby="setups-title">
        <h2 id="setups-title">{t('results.setupsTitle')}</h2>
        <p>{t('results.setupsLede')}</p>
        {profiles.length > 0 && (
          <ul class="setups__list">
            {profiles.map((p) => (
              <li class={active === p.id ? 'is-active' : ''}>
                <span class="setups__name"><strong>{p.name}</strong><span class="small">{t(`results.kinds.${p.kind}`)}{p.notes ? ` · ${p.notes}` : ''}</span></span>
                {active === p.id ? <span class="badge">{t('results.inUse')}</span>
                  : <button type="button" class="btn btn--small" onClick={() => setActiveProfile(p)}>{t('results.useSetup')}</button>}
                <button type="button" class="btn btn--small" onClick={async () => {
                  try { await deleteProfile(p.id); }
                  catch (error) { showStorageError(error, 'results.deleteStorageError'); }
                }} aria-label={`${t('results.deleteSetup')} ${p.name}`}>{t('results.deleteSetup')}</button>
              </li>
            ))}
          </ul>
        )}
        <form class="setups__form" onSubmit={addSetup}>
          <label class="field"><span class="label">{t('results.setupName')}</span><input type="text" required maxLength={80} value={form.name} placeholder={t('results.setupNamePh')} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} /></label>
          <label class="field"><span class="label">{t('results.setupKind')}</span>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: (e.target as HTMLSelectElement).value as ProfileKind })}>{KINDS.map((k) => <option value={k}>{t(`results.kinds.${k}`)}</option>)}</select></label>
          <label class="field"><span class="label">{t('results.setupNotes')}</span><input type="text" maxLength={500} value={form.notes} onInput={(e) => setForm({ ...form, notes: (e.target as HTMLInputElement).value })} /></label>
          <button type="submit" class="btn btn--solid">{t('results.addSetup')}</button>
        </form>
        {perSetup.some((x) => x.runs > 0) && <ul class="small setups__summary">{perSetup.filter((x) => x.runs > 0).map((x) => <li>{t('results.perSetup', { name: x.p.name, runs: x.runs, sig: x.sig })}</li>)}</ul>}
      </section>

      {readFailed || reload ? null : rows === null ? <p>{t('common.loading')}</p> : rows.length === 0 ? (
        <div class="results__empty"><p>{t('results.empty')}</p><a class="btn btn--solid" href={pathFor('challenge.abx', locale)}>{t('results.startTest')}</a></div>
      ) : (
        <>
          <div class="table-wrap" role="region" tabIndex={0} aria-label={t('results.title')}><table class="data">
            <thead><tr><th scope="col">{t('results.colDate')}</th><th scope="col">{t('results.colMaterial')}</th><th scope="col">{t('results.colSetup')}</th><th scope="col">{t('results.colScore')}</th><th scope="col">{t('results.colP')}</th><th scope="col">{t('results.colStatus')}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr>
                <td>{r.savedAt ? date(r.savedAt) : '—'}</td>
                <td>{r.material ? `${t(`samples.${r.material.clip}`)} · ${String(r.material.b)}` : r.kind ? String(r.kind) : String(('sourceB' in r.config ? r.config.sourceB : '—'))}</td>
                <td>{r.profile?.name ?? '—'}</td>
                <td>{r.status === 'completed' && r.n && (r.pValue !== null || (!r.imported && r.kind)) ? `${r.correct}/${r.n}` : '—'}</td>
                <td>{r.pValue !== null && r.pValue !== undefined ? formatNumber(r.pValue, locale, { maximumSignificantDigits: 3 }) : '—'}</td>
                <td>{t(`results.status.${r.status}`)}{r.imported && ` · ${t('results.importedUnverified')}`}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {completed > 1 && <p class="small">{t('results.multiple', { count: completed, expected: formatNumber(completed * 0.05, locale, { maximumFractionDigits: 2 }) })}</p>}
        </>
      )}
      <div class="cluster">
        <button type="button" class="btn" disabled={rows === null} onClick={exportAll}>{t('results.exportAll')}</button>
        <button type="button" class="btn" onClick={() => file.current?.click()}>{t('results.importLabel')}</button>
        <input ref={file} type="file" accept="application/json,.json" class="visually-hidden" tabIndex={-1} aria-label={t('results.importLabel')} onChange={(e) => onImport((e.target as HTMLInputElement).files?.[0])} />
        <button type="button" class="btn" style="--btn-fg: var(--danger); --btn-bd: var(--danger)" disabled={rows === null} onClick={del}>{t('results.deleteAll')}</button>
      </div>
    </div>
  );
}
