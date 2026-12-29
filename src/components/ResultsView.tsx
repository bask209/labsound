/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatStart } from '../lib/compare/excerpt';
import type { Locale, RouteId } from '../contracts';
import { translate, formatNumber, pathFor, EXHIBIT_ORDER, ROOM_KEY, LIVE_ROUTES } from '../lib/i18n';
import { listResults, displayResults, hasStoredResults, clearResults, readBackup, importResults, exportStoredResults, listProfiles, saveProfile, deleteProfile, getActiveProfile, setActiveProfile, onProfileChange, onResultsVersionChange, ResultsDatabaseError, type Profile, type ProfileKind } from '../lib/state/results';
import { downloadText } from '../lib/state/depth';
import { isNullRun } from './abx/abx-material';
import { deleteAbxKey } from '../lib/experiments/abx-resume';
import { getProgress, stampCount, nextUnstamped, clearProgress, onProgress, type Progress } from '../lib/engagement/progress';
import { DURATIONS } from './games/daily-day';
import { dailyBestLine, dailyLine } from './games/daily-lines';
import { clearTricks, seenTricks } from '../lib/tricks/progress';
import { listPractice, bestFor, clearPractice, hasDailyTries, PRACTICE_EVENT, type PracticeRun } from '../lib/engagement/practice';
import ShareCard from './engage/ShareCard';
import { gameTitle } from './games/game-titles';
import { GAMES } from '../lib/games-meta';

const KINDS: ProfileKind[] = ['wired', 'usb-dac', 'bluetooth', 'laptop', 'monitors', 'other'];

export default function ResultsView({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [rows, setRows] = useState<ReturnType<typeof displayResults> | null>(null);
  const [stored, setStored] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; kind: ProfileKind; notes: string }>({ name: '', kind: 'wired', notes: '' });
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [reload, setReload] = useState(false);
  /** A setup that was just saved: the visitor decides whether new results use it. */
  const [offer, setOffer] = useState<Profile | null>(null);
  const offerUse = useRef<HTMLButtonElement>(null);
  const setupsSummary = useRef<HTMLElement>(null);
  const manageSummary = useRef<HTMLElement>(null);
  useEffect(() => { if (offer) offerUse.current?.focus(); }, [offer]);
  const file = useRef<HTMLInputElement>(null);
  // Passport and practice live in localStorage; read after mount so the static page and the first client render match.
  const [mine, setMine] = useState<{ progress: Progress; practice: PracticeRun[] } | null>(null);
  const loadMine = () => setMine({ progress: getProgress(), practice: listPractice() });
  useEffect(() => {
    loadMine();
    const off = onProgress(loadMine);
    window.addEventListener(PRACTICE_EVENT, loadMine);
    const onStorage = (e: StorageEvent) => { if (e.key === 'labsound.practice' || e.key === null) loadMine(); };
    window.addEventListener('storage', onStorage);
    return () => { off(); window.removeEventListener(PRACTICE_EVENT, loadMine); window.removeEventListener('storage', onStorage); };
  }, []);
  const showStorageError = (error: unknown, fallback: string) => {
    const key = error instanceof ResultsDatabaseError ? `errors.${error.code}` : fallback;
    setMsg({ text: t(key), error: true });
  };
  const refresh = async () => {
    try {
      const [currentRows, currentProfiles, anything] = await Promise.all([listResults(), listProfiles(), hasStoredResults()]);
      setStored(anything || (hasDailyTries() || seenTricks().length > 0));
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
    const backup = await readBackup(f);
    if (!backup) { setMsg({ text: t('results.importError'), error: true }); return; }
    try {
      const { written, skipped, profilesWritten, profilesSkipped } = await importResults(backup.results, backup.profiles);
      setMsg({ text: [
        t('results.imported', { count: written }), t('results.importSkipped', { count: skipped }),
        // Setups are mentioned only when the backup contains some.
        ...(backup.profiles.length ? [t('results.importedProfiles', { count: profilesWritten }), t('results.importSkippedProfiles', { count: profilesSkipped })] : []),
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
      // Stamps and practice scores are stored apart from formal results; "Delete all" clears them too.
      clearProgress(); clearPractice(); clearTricks();
      setMsg({ text: t('results.deleted') });
      manageSummary.current?.focus(); // the delete button leaves with the data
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
      setForm({ name: '', kind: 'wired', notes: '' });
      await refresh();
      setOffer(p);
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

  const progress = mine?.progress;
  const stamps = progress ? stampCount(progress) : 0;
  const next = progress ? nextUnstamped(progress) : null;
  const roomName = (id: (typeof EXHIBIT_ORDER)[number]) => t(`museum.rooms.${ROOM_KEY[id]}.title`);
  const practice = mine?.practice ?? [];
  const games = [...new Set(practice.map((p) => p.game))].map((game) => {
    const best = bestFor(game, undefined, practice)!;
    const sets = practice.filter((p) => p.game === game);
    return { game, best, sets: sets.length, last: sets[0].at };
  });
  const gameName = (g: string) => gameTitle(locale, g);
  const gameRoute = (g: string) => GAMES.find((x) => x.key === g)?.id;
  const latestFormal = (rows ?? []).filter((r) => !r.imported && r.status === 'completed' && typeof r.pValue === 'number' && r.n && typeof r.correct === 'number').slice(0, 3);
  // Until both stores have answered, nothing below the first panel is drawn, so nothing jumps when they do.
  const loading = mine === null || (rows === null && !readFailed && !reload);
  const hasData = stamps > 0 || games.length > 0 || (rows?.length ?? 0) > 0;
  const everythingEmpty = !loading && rows !== null && !hasData;
  // One thing to do next: a blind test if there is none yet, then a game, then the next room.
  const suggestion: { id: RouteId; label: string } | null = rows === null ? null
    : !latestFormal.length ? { id: 'challenge.abx', label: t('engResults.ears.nextTest') }
    : !games.length ? { id: 'challenges', label: t('engResults.ears.nextGame') }
    : next && LIVE_ROUTES.has(next) ? { id: next, label: t('engResults.ears.nextRoom', { room: roomName(next) }) } : null;
  const day = (s: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(s));

  return (
    <div class="results">
      <p class="note">{t('results.notClinical')}</p>
      {reload && <p class="error" role="alert">{t('errors.E_DB_RELOAD')}</p>}
      {msg && <p class={msg.error ? 'error' : 'ok'} role="status">{msg.text}</p>}

      <section class="panel ears" aria-labelledby="ears-title">
        <h2 id="ears-title" class="ears__title">{t(everythingEmpty ? 'engResults.empty.title' : 'engResults.ears.title')}</h2>
        {loading ? <p class="small">{t('common.loading')}</p> : everythingEmpty ? (
          <div class="ears__invite">
            <p>{t('engResults.empty.body')}</p>
            <a class="btn btn--solid" href={pathFor('challenges', locale)}>{t('engResults.empty.cta')}</a>
          </div>
        ) : (
          <>
            <p class="small ears__lede">{t('engResults.ears.lede')}</p>
            {suggestion && <a class="btn btn--solid ears__next" href={pathFor(suggestion.id, locale)}>{suggestion.label}</a>}
            <div class="ears__block" aria-labelledby="ears-formal">
              <h3 id="ears-formal">{t('engResults.ears.formalTitle')}</h3>
              <p class="small">{t('engResults.ears.formalNote')}</p>
              {rows === null ? null : latestFormal.length === 0 ? (
                <p>{t('results.empty')} <a href={pathFor('challenge.abx', locale)}>{t('results.startTest')}</a></p>
              ) : (
                <ul class="ears__list">
                  {latestFormal.map((r) => {
                    const p = r.pValue!;
                    const pct = p < 0.001
                      ? `<${formatNumber(0.001, locale, { style: 'percent', maximumFractionDigits: 1 })}`
                      : formatNumber(p, locale, { style: 'percent', maximumFractionDigits: p < 0.1 ? 1 : 0 });
                    const nullTest = 'sourceA' in r.config ? isNullRun({ config: r.config, nullTest: r.nullTest }) : r.nullTest;
                    const title = t(nullTest ? 'results.nullTest' : 'engResults.card.blind');
                    return <li>
                      <span class="ears__what"><strong>{t('engResults.ears.formalRow', { correct: r.correct!, n: r.n! })}{nullTest && ` · ${title}`}</strong>
                        <span class="small">{r.savedAt ? date(r.savedAt) : ''}{r.profile?.name ? ` · ${t('engResults.ears.formalSetup', { name: r.profile.name })}` : ''}</span>
                        <span class="small">{t('engResults.ears.formalChance', { expected: formatNumber(r.n! / 2, locale, { maximumFractionDigits: 1 }), n: r.n!, pct })}</span></span>
                      {r.savedAt && <ShareCard locale={locale} data={{ game: title, kind: 'blind', score: r.correct!, total: r.n!, at: r.savedAt }} />}
                    </li>;
                  })}
                </ul>
              )}
              {rows !== null && rows.length > 0 && <p class="small">{t('engResults.ears.seeAll')}</p>}
            </div>
            <div class="ears__block" aria-labelledby="ears-practice">
              <h3 id="ears-practice">{t('engResults.ears.practiceTitle')}</h3>
              <p class="small">{t('engResults.ears.practiceNote')}</p>
              {games.length === 0 ? <p>{t('engResults.ears.practiceNone')}</p> : (
                <ul class="ears__list">
                  {games.map((g) => (
                    <li>
                      <span class="ears__what"><strong>{gameRoute(g.game) ? <a href={pathFor(gameRoute(g.game)!, locale)}>{gameName(g.game)}</a> : gameName(g.game)}</strong>
                        <span class="small">{t('engResults.ears.practiceSets', { count: g.sets })} · {t('engResults.ears.practiceLast', { date: day(g.last) })}</span></span>
                      <span class="ears__score">{g.game === 'daily' && g.best.total === DURATIONS.length ? dailyBestLine(locale, g.best.score) : t('engResults.ears.practiceBest', { score: g.best.score, total: g.best.total })}</span>
                      <ShareCard locale={locale} data={{ game: gameName(g.game), kind: 'practice', key: g.game, score: g.best.score, total: g.best.total, at: g.best.at, ...(g.game === 'daily' && g.best.total === DURATIONS.length && { line: dailyLine(locale, g.best.score) }) }} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div class="ears__block" aria-labelledby="ears-passport">
              <h3 id="ears-passport">{t('engResults.ears.passportTitle')}</h3>
              <p class="ears__count"><strong>{t('engResults.ears.passportCount', { n: stamps, total: EXHIBIT_ORDER.length })}</strong></p>
              <div class="ears__meter" role="presentation"><span ref={(el) => el?.style.setProperty('--w', `${(stamps / EXHIBIT_ORDER.length) * 100}%`)} /></div>
              {stamps === 0 && <p class="small">{t('engResults.ears.passportNone')}</p>}
              <ul class="ears__pips" aria-label={t('engResults.ears.passportTitle')}>
                {EXHIBIT_ORDER.map((id, i) => {
                  const at = progress?.stamps[id];
                  const body = <><span aria-hidden="true">{at ? '✓' : i + 1}</span><span class="visually-hidden">{roomName(id)}, {at ? t('engResults.ears.stamped', { date: day(at) }) : t('engResults.ears.notStamped')}</span></>;
                  return <li class={at ? 'is-stamped' : ''}>{LIVE_ROUTES.has(id) ? <a href={pathFor(id, locale)}>{body}</a> : <span class="ears__static">{body}</span>}</li>;
                })}
              </ul>
              <ul class="ears__rooms">
                {EXHIBIT_ORDER.map((id) => {
                  const at = progress?.stamps[id];
                  const body = <><span class="ears__mark" aria-hidden="true">{at ? '✓' : ''}</span><span class="ears__room">{roomName(id)}</span><span class="visually-hidden">{at ? t('engResults.ears.stamped', { date: day(at) }) : t('engResults.ears.notStamped')}</span></>;
                  return <li class={at ? 'is-stamped' : ''}>{LIVE_ROUTES.has(id) ? <a href={pathFor(id, locale)}>{body}</a> : <span class="ears__static">{body}</span>}</li>;
                })}
              </ul>
              {next ? (LIVE_ROUTES.has(next) && suggestion?.id !== next && <a class="btn" href={pathFor(next, locale)}>{t('engResults.ears.nextRoom', { room: roomName(next) })}</a>) : <p class="small">{t('engResults.ears.passportDone')}</p>}
            </div>
          </>
        )}
      </section>

      {loading || readFailed || reload ? null : rows!.length === 0 ? (
        null // "Your ears" already says so and offers the test.
      ) : (
        <>
          <h2 class="results__h">{t('engResults.history.title')}</h2>
          <div class="table-wrap results__table" role="region" tabIndex={0} aria-label={t('results.title')}><table class="data">
            <thead><tr><th scope="col">{t('results.colDate')}</th><th scope="col">{t('results.colMaterial')}</th><th scope="col">{t('results.colSetup')}</th><th scope="col">{t('results.colScore')}</th><th scope="col">{t('results.colP')}</th><th scope="col">{t('results.colStatus')}</th></tr></thead>
            <tbody>{rows!.map((r) => (
              <tr>
                <td data-label={t('results.colDate')}>{r.savedAt ? date(r.savedAt) : '—'}</td>
                <td data-label={t('results.colMaterial')}>{r.material ? [t(`samples.${r.material.clip}`), String(r.material.b),
                  ...(r.material.excerpt ? [t('lab.excerptLabel', { n: Math.round(r.material.excerpt.seconds), start: formatStart(r.material.excerpt.startSeconds) })] : []),
                  ...(r.nullTest ? [t('results.nullTest')] : [])].join(' · ') : r.kind ? String(r.kind) : String(('sourceB' in r.config ? r.config.sourceB : '—'))}</td>
                <td data-label={t('results.colSetup')}>{r.profile?.name ?? '—'}</td>
                <td data-label={t('results.colScore')}>{r.status === 'completed' && r.n && (r.pValue !== null || (!r.imported && r.kind)) ? `${r.correct}/${r.n}` : '—'}</td>
                <td data-label={t('results.colP')}>{r.pValue !== null && r.pValue !== undefined ? formatNumber(r.pValue, locale, { maximumSignificantDigits: 3 }) : '—'}</td>
                <td data-label={t('results.colStatus')}>{t(`results.status.${r.status}`)}{r.imported && ` · ${t('results.importedUnverified')}`}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {completed > 1 && <p class="small">{t('results.multiple', { count: completed, expected: formatNumber(completed * 0.05, locale, { maximumFractionDigits: 2 }) })}</p>}
        </>
      )}
      {!loading && <>
        <details class="panel fold setups" open={profiles.length > 0}>
          <summary ref={setupsSummary}><h2>{t('results.setupsTitle')}</h2></summary>
          <p>{t('results.setupsLede')}</p>
          {profiles.length > 0 && (
            <ul class="setups__list">
              {profiles.map((p) => (
                <li class={active === p.id ? 'is-active' : ''}>
                  <span class="setups__name"><strong>{p.name}</strong><span class="small">{t(`results.kinds.${p.kind}`)}{p.notes ? ` · ${p.notes}` : ''}</span></span>
                  {active === p.id ? <span class="badge">{t('results.inUse')}</span>
                    : <button type="button" class="btn btn--small" onClick={() => { setActiveProfile(p); setOffer(null); }}>{t('results.useSetup')}</button>}
                  <button type="button" class="btn btn--small" onClick={async () => {
                    try { await deleteProfile(p.id); if (offer?.id === p.id) setOffer(null); }
                    catch (error) { showStorageError(error, 'results.deleteStorageError'); }
                  }} aria-label={`${t('results.deleteSetup')} ${p.name}`}>{t('results.deleteSetup')}</button>
                </li>
              ))}
            </ul>
          )}
          {offer && active !== offer.id && (
            <div class="setups__offer" role="group" aria-labelledby="setup-offer">
              <p id="setup-offer"><strong>{t('results.savedAsk', { name: offer.name })}</strong> {t(active ? 'results.savedAskSwap' : 'results.savedAskNone')}</p>
              <div class="cluster">
                <button ref={offerUse} type="button" class="btn btn--solid" onClick={() => { setActiveProfile(offer); setOffer(null); setupsSummary.current?.focus(); }}>{t('results.savedUse')}</button>
                <button type="button" class="btn" onClick={() => { setOffer(null); setupsSummary.current?.focus(); }}>{t('results.savedNotNow')}</button>
              </div>
            </div>
          )}
          <form class="setups__form" onSubmit={addSetup}>
            <label class="field"><span class="label">{t('results.setupName')}</span><input type="text" required maxLength={80} value={form.name} placeholder={t('results.setupNamePh')} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} /></label>
            <label class="field"><span class="label">{t('results.setupKind')}</span>
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: (e.target as HTMLSelectElement).value as ProfileKind })}>{KINDS.map((k) => <option value={k}>{t(`results.kinds.${k}`)}</option>)}</select></label>
            <label class="field"><span class="label">{t('results.setupNotes')}</span><input type="text" maxLength={500} value={form.notes} onInput={(e) => setForm({ ...form, notes: (e.target as HTMLInputElement).value })} /></label>
            <button type="submit" class="btn btn--solid">{t('results.addSetup')}</button>
          </form>
          {perSetup.some((x) => x.runs > 0) && <ul class="small setups__summary">{perSetup.filter((x) => x.runs > 0).map((x) => <li>{t('results.perSetup', { name: x.p.name, runs: x.runs, sig: x.sig })}</li>)}</ul>}
        </details>
        <details class="panel fold results__manage" onToggle={(e) => { if (e.currentTarget.open) void refresh(); }}>
          <summary ref={manageSummary}><h2>{t('results.manageTitle')}</h2></summary>
          <p class="small results__deletenote">{t('engResults.delete.note')}</p>
          <div class="cluster">
            <button type="button" class="btn" disabled={rows === null} onClick={exportAll}>{t('results.exportAll')}</button>
            <button type="button" class="btn" onClick={() => file.current?.click()}>{t('results.importLabel')}</button>
            <input ref={file} type="file" accept="application/json,.json" class="visually-hidden" tabIndex={-1} aria-label={t('results.importLabel')} onChange={(e) => onImport((e.target as HTMLInputElement).files?.[0])} />
            {(hasData || stored) && rows !== null && <button type="button" class="btn btn--danger" onClick={del}>{t('results.deleteAll')}</button>}
          </div>
        </details>
      </>}
    </div>
  );
}
