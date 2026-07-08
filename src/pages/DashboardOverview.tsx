import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichKursplan } from '@/lib/enrich';
import type { EnrichedKursplan } from '@/types/enriched';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';
import { useState, useMemo, useCallback } from 'react';
import { format, startOfWeek, addDays, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Skeleton } from '@/components/ui/skeleton';
import {
  IconAlertCircle,
  IconTool,
  IconRefresh,
  IconCheck,
  IconCalendar,
  IconUsers,
  IconBan,
  IconPlus,
  IconClockHour4,
  IconRun,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { DashboardGrid } from '@/components/DashboardGrid';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { HeroBanner } from '@/components/HeroBanner';
import { CalendarWidget, type CalendarEvent } from '@/components/widgets/CalendarWidget';
import {
  RecordOverlay,
  RecordHeader,
  RecordSection,
  RecordField,
  RecordAttachments,
  useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { KursplanDialog } from '@/components/dialogs/KursplanDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { gruss, useClock, namen, undoToast } from '@/lib/polish';

const APPGROUP_ID = '6a4e546324c72a11696f3983';
const REPAIR_ENDPOINT = '/claude/build/repair';

// Wochentag-key → ISO-Wochentag (0=Mo) für Kalender-Mapping
const WOCHENTAG_TO_WEEKDAY: Record<string, number> = {
  montag: 0,
  dienstag: 1,
  mittwoch: 2,
  donnerstag: 3,
  freitag: 4,
  samstag: 5,
  sonntag: 6,
};

function kursToCalendarEvent(kurs: EnrichedKursplan, weekStart: Date): CalendarEvent | null {
  const tag = kurs.fields.wochentag?.key;
  if (!tag || !(tag in WOCHENTAG_TO_WEEKDAY)) return null;
  const dayOffset = WOCHENTAG_TO_WEEKDAY[tag];
  const day = addDays(weekStart, dayOffset);
  const dateStr = format(day, 'yyyy-MM-dd');

  const start = kurs.fields.startzeit ? `${dateStr}T${kurs.fields.startzeit}` : dateStr;
  const end = kurs.fields.endzeit ? `${dateStr}T${kurs.fields.endzeit}` : undefined;

  const status = kurs.fields.status?.key;
  const tone: CalendarEvent['tone'] =
    status === 'abgesagt' ? 'destructive' :
    status === 'ausgefallen' ? 'warning' :
    'primary';

  return {
    id: `kursplan:${kurs.record_id}`,
    start,
    end,
    title: kurs.fields.kursname ?? 'Kurs',
    subtitle: kurs.trainerName || kurs.fields.raum || undefined,
    tone,
  };
}

export default function DashboardOverview() {
  const {
    trainer, kursplan, setKursplan,
    trainerMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const enrichedKursplan = enrichKursplan(kursplan, { trainerMap });
  const clock = useClock();

  // ALL hooks before early returns
  const overlay = useRecordOverlayStack<{ type: string; id: string }>();
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingKurs, setEditingKurs] = useState<EnrichedKursplan | null>(null);
  const [defaultDay, setDefaultDay] = useState<string | undefined>(undefined);

  // Week start (Monday)
  const weekStart = useMemo(() => startOfWeek(clock, { weekStartsOn: 1 }), [clock]);

  // Calendar events from enriched kursplan
  const allEvents = useMemo<CalendarEvent[]>(
    () => enrichedKursplan.flatMap(k => {
      const ev = kursToCalendarEvent(k, weekStart);
      return ev ? [ev] : [];
    }),
    [enrichedKursplan, weekStart],
  );

  const filteredEvents = useMemo(
    () => statusFilter
      ? allEvents.filter(ev => {
          const kurs = kursplan.find(k => `kursplan:${k.record_id}` === ev.id);
          return kurs?.fields.status?.key === statusFilter;
        })
      : allEvents,
    [allEvents, statusFilter, kursplan],
  );

  // KPI counts
  const aktiv = useMemo(() => enrichedKursplan.filter(k => k.fields.status?.key === 'aktiv'), [enrichedKursplan]);
  const abgesagt = useMemo(() => enrichedKursplan.filter(k => k.fields.status?.key === 'abgesagt'), [enrichedKursplan]);
  const ausgefallen = useMemo(() => enrichedKursplan.filter(k => k.fields.status?.key === 'ausgefallen'), [enrichedKursplan]);

  // Abgesagte Kurse für Hero / WorkList
  const abgesagteKurse = abgesagt;

  // Trainer ohne Kurs
  const trainerOhneKurs = useMemo(() => {
    const trainerMitKurs = new Set(
      kursplan.map(k => {
        if (!k.fields.trainer) return null;
        const m = k.fields.trainer.match(/([a-f0-9]{24})$/i);
        return m ? m[1] : null;
      }).filter(Boolean)
    );
    return trainer.filter(t => !trainerMitKurs.has(t.record_id));
  }, [trainer, kursplan]);

  // Advance: Status-Wechsel für einen Kurs
  const activateKurs = useCallback((kurs: EnrichedKursplan) => {
    const prev = kurs.fields.status?.key;
    setKursplan(ks => ks.map(k =>
      k.record_id === kurs.record_id
        ? { ...k, fields: { ...k.fields, status: { key: 'aktiv', label: 'Aktiv' } } }
        : k,
    ));
    LivingAppsService.updateKursplanEntry(kurs.record_id, { status: 'aktiv' }).then(() => {
      undoToast(`"${kurs.fields.kursname}" wieder aktiv`, () => {
        setKursplan(ks => ks.map(k =>
          k.record_id === kurs.record_id
            ? { ...k, fields: { ...k.fields, status: { key: prev ?? 'abgesagt', label: prev ?? 'Abgesagt' } } }
            : k,
        ));
        LivingAppsService.updateKursplanEntry(kurs.record_id, { status: prev ?? 'abgesagt' }).catch(() => fetchAll());
      });
    }).catch(() => fetchAll());
  }, [setKursplan, fetchAll]);

  const overlayKurs = useMemo(
    () => overlay.top ? enrichedKursplan.find(k => `kursplan:${k.record_id}` === `kursplan:${overlay.top!.id}`) : undefined,
    [overlay.top, enrichedKursplan],
  );

  // Greeting context line
  const kontextLine = useMemo(() => {
    if (enrichedKursplan.length === 0) return 'Noch keine Kurse im Wochenplan.';
    const trainerNamen = [...new Set(enrichedKursplan.filter(k => k.trainerName).map(k => k.trainerName))];
    const nameStr = namen(trainerNamen.slice(0, 3), 2);
    return `Diese Woche ${aktiv.length} aktive Kurse${trainerNamen.length > 0 ? ` mit ${nameStr}` : ''}.`;
  }, [enrichedKursplan, aktiv, namen]);

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  const hasAbgesagt = abgesagteKurse.length > 0;

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
            {gruss(clock)}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground truncate">{kontextLine}</p>
        </div>
        <Button
          size="sm"
          className="shrink-0"
          onClick={() => { setEditingKurs(null); setDefaultDay(undefined); setDialogOpen(true); }}
        >
          <IconPlus size={16} className="mr-1" />
          Kurs anlegen
        </Button>
      </div>

      <DashboardGrid
        variant="wide"
        hero={hasAbgesagt ? (
          <HeroBanner
            tone="destructive"
            action={{
              label: 'Wieder aktivieren',
              onClick: () => { if (abgesagteKurse[0]) activateKurs(abgesagteKurse[0]); },
            }}
          >
            <b>{abgesagteKurse.length} {abgesagteKurse.length === 1 ? 'Kurs abgesagt' : 'Kurse abgesagt'}</b>
            {' — '}{namen(abgesagteKurse.map(k => k.fields.kursname ?? '').filter(Boolean), 2)}
          </HeroBanner>
        ) : undefined}
        kpis={
          <StatStrip>
            <StatStripItem
              title="Aktive Kurse"
              value={aktiv.length}
              icon={<IconCalendar size={18} />}
              tone="default"
              onClick={() => setStatusFilter(f => f === 'aktiv' ? null : 'aktiv')}
              active={statusFilter === 'aktiv'}
            />
            <StatStripItem
              title="Abgesagt"
              value={abgesagt.length}
              icon={<IconBan size={18} />}
              tone={abgesagt.length > 0 ? 'destructive' : 'default'}
              onClick={() => setStatusFilter(f => f === 'abgesagt' ? null : 'abgesagt')}
              active={statusFilter === 'abgesagt'}
            />
            <StatStripItem
              title="Ausgefallen"
              value={ausgefallen.length}
              icon={<IconAlertCircle size={18} />}
              tone={ausgefallen.length > 0 ? 'warning' : 'default'}
              onClick={() => setStatusFilter(f => f === 'ausgefallen' ? null : 'ausgefallen')}
              active={statusFilter === 'ausgefallen'}
            />
            <StatStripItem
              title="Trainer gesamt"
              value={trainer.length}
              icon={<IconUsers size={18} />}
              tone="default"
            />
          </StatStrip>
        }
        aside={
          <>
            <WorkList
              title="Abgesagte Kurse"
              icon={<IconBan size={14} />}
              items={abgesagteKurse.map(k => ({
                id: k.record_id,
                title: k.fields.kursname ?? '—',
                secondLine: (
                  <>
                    <span className="font-medium text-destructive">Abgesagt</span>
                    {k.fields.wochentag?.label ? (
                      <span className="text-muted-foreground"> · {k.fields.wochentag.label}</span>
                    ) : null}
                    {k.trainerName ? (
                      <span className="text-muted-foreground"> · {k.trainerName}</span>
                    ) : null}
                  </>
                ),
                action: {
                  label: '✓ Aktivieren',
                  onClick: () => activateKurs(k),
                },
              }))}
              onItemClick={id => overlay.replace({ type: 'kursplan', id })}
              empty={{
                text: 'Keine abgesagten Kurse — alle Kurse sind aktiv.',
              }}
            />
            <WorkList
              title="Trainer ohne Kurs"
              icon={<IconUsers size={14} />}
              items={trainerOhneKurs.map(t => ({
                id: t.record_id,
                title: `${t.fields.vorname ?? ''} ${t.fields.nachname ?? ''}`.trim(),
                secondLine: (
                  <span className="text-muted-foreground">
                    {t.fields.qualifikationen ? t.fields.qualifikationen.slice(0, 50) : 'Kein Kurs zugewiesen'}
                  </span>
                ),
                action: {
                  label: '+ Kurs',
                  onClick: () => { setEditingKurs(null); setDialogOpen(true); },
                },
              }))}
              onItemClick={() => {}}
              empty={{
                text: 'Alle Trainer haben mindestens einen Kurs.',
                action: {
                  label: 'Trainer anlegen',
                  onClick: () => window.location.assign('#/trainer'),
                },
              }}
            />
          </>
        }
        primary={
          <CalendarWidget
            events={filteredEvents}
            defaultView="week"
            locale={de}
            weekDays={7}
            weekLayout="board"
            dayStartHour={7}
            dayEndHour={22}
            dragSnapMinutes={15}
            onEventClick={ev => {
              const id = ev.id.split(':')[1] ?? '';
              overlay.replace({ type: 'kursplan', id });
            }}
            onEmptyClick={(date) => {
              // Wochentag aus geklicktem Datum ermitteln
              const dayKey = format(date, 'EEEE', { locale: de }).toLowerCase();
              // Normalisiere auf Key (z.B. "montag")
              const germanMap: Record<string, string> = {
                montag: 'montag', dienstag: 'dienstag', mittwoch: 'mittwoch',
                donnerstag: 'donnerstag', freitag: 'freitag', samstag: 'samstag', sonntag: 'sonntag',
              };
              setDefaultDay(germanMap[dayKey] ?? undefined);
              setEditingKurs(null);
              setDialogOpen(true);
            }}
          />
        }
      />

      {/* Kurs-Detail Overlay */}
      <RecordOverlay
        open={overlay.open}
        onClose={overlay.close}
        onEdit={() => {
          if (overlayKurs) { setEditingKurs(overlayKurs); setDialogOpen(true); overlay.close(); }
        }}
        ariaLabel="Kursdetail"
        footer={
          overlayKurs?.fields.status?.key === 'abgesagt' ? (
            <Button size="sm" onClick={() => { if (overlayKurs) { activateKurs(overlayKurs); overlay.close(); } }}>
              <IconRun size={16} className="mr-1" /> Kurs aktivieren
            </Button>
          ) : overlayKurs?.fields.status?.key === 'ausgefallen' ? (
            <Button size="sm" onClick={() => { if (overlayKurs) { activateKurs(overlayKurs); overlay.close(); } }}>
              <IconRun size={16} className="mr-1" /> Wieder aktiv setzen
            </Button>
          ) : undefined
        }
      >
        {overlayKurs && (
          <>
            <RecordHeader
              title={overlayKurs.fields.kursname ?? 'Kurs'}
              subtitle={overlayKurs.trainerName || undefined}
              meta={
                <>
                  {overlayKurs.fields.wochentag?.label}
                  {overlayKurs.fields.startzeit ? `, ${overlayKurs.fields.startzeit}` : ''}
                  {overlayKurs.fields.endzeit ? ` – ${overlayKurs.fields.endzeit}` : ''}
                </>
              }
              badges={
                overlayKurs.fields.status ? (
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                    overlayKurs.fields.status.key === 'aktiv' ? 'bg-emerald-100 text-emerald-700' :
                    overlayKurs.fields.status.key === 'abgesagt' ? 'bg-red-100 text-red-700' :
                    'bg-amber-100 text-amber-700'
                  }`}>
                    {overlayKurs.fields.status.label}
                  </span>
                ) : undefined
              }
            />
            <RecordSection title="Kursdetails" cols={2}>
              <RecordField label="Wochentag" value={overlayKurs.fields.wochentag?.label} />
              <RecordField label="Raum / Ort" value={overlayKurs.fields.raum} />
              <RecordField
                label="Uhrzeit"
                value={
                  overlayKurs.fields.startzeit
                    ? `${overlayKurs.fields.startzeit}${overlayKurs.fields.endzeit ? ` – ${overlayKurs.fields.endzeit}` : ''}`
                    : undefined
                }
              />
              <RecordField
                label="Max. Teilnehmer"
                value={overlayKurs.fields.max_teilnehmer != null ? String(overlayKurs.fields.max_teilnehmer) : undefined}
              />
            </RecordSection>
            {overlayKurs.fields.hinweise && (
              <RecordSection title="Hinweise">
                <RecordField label="Interne Hinweise" value={overlayKurs.fields.hinweise} format="longtext" />
              </RecordSection>
            )}
            <RecordAttachments appId={APP_IDS.KURSPLAN} recordId={overlayKurs.record_id} />
          </>
        )}
      </RecordOverlay>

      {/* Kurs anlegen / bearbeiten Dialog */}
      <KursplanDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditingKurs(null); setDefaultDay(undefined); }}
        onSubmit={async (fields) => {
          if (editingKurs) {
            await LivingAppsService.updateKursplanEntry(editingKurs.record_id, fields);
            undoToast(`"${fields.kursname ?? editingKurs.fields.kursname}" aktualisiert`);
          } else {
            await LivingAppsService.createKursplanEntry(fields);
            undoToast(`"${fields.kursname ?? 'Kurs'}" angelegt`);
          }
          fetchAll();
        }}
        defaultValues={
          editingKurs
            ? editingKurs.fields
            : defaultDay
            ? { wochentag: defaultDay, status: 'aktiv' }
            : { status: 'aktiv' }
        }
        recordId={editingKurs?.record_id}
        trainerList={trainer}
        enablePhotoScan={AI_PHOTO_SCAN['Kursplan']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Kursplan']}
      />
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

function DashboardError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [repairing, setRepairing] = useState(false);
  const [repairStatus, setRepairStatus] = useState('');
  const [repairDone, setRepairDone] = useState(false);
  const [repairFailed, setRepairFailed] = useState(false);

  const handleRepair = async () => {
    setRepairing(true);
    setRepairStatus('Reparatur wird gestartet...');
    setRepairFailed(false);

    const errorContext = JSON.stringify({
      type: 'data_loading',
      message: error.message,
      stack: (error.stack ?? '').split('\n').slice(0, 10).join('\n'),
      url: window.location.href,
    });

    try {
      const resp = await fetch(REPAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ appgroup_id: APPGROUP_ID, error_context: errorContext }),
      });

      if (!resp.ok || !resp.body) {
        setRepairing(false);
        setRepairFailed(true);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data: ')) continue;
          const content = line.slice(6);
          if (content.startsWith('[STATUS]')) {
            setRepairStatus(content.replace(/^\[STATUS]\s*/, ''));
          }
          if (content.startsWith('[DONE]')) {
            setRepairDone(true);
            setRepairing(false);
          }
          if (content.startsWith('[ERROR]') && !content.includes('Dashboard-Links')) {
            setRepairFailed(true);
          }
        }
      }
    } catch {
      setRepairing(false);
      setRepairFailed(true);
    }
  };

  if (repairDone) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center">
          <IconCheck size={22} className="text-green-500" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-foreground mb-1">Dashboard repariert</h3>
          <p className="text-sm text-muted-foreground max-w-xs">Das Problem wurde behoben. Bitte laden Sie die Seite neu.</p>
        </div>
        <Button size="sm" onClick={() => window.location.reload()}>
          <IconRefresh size={14} className="mr-1" />Neu laden
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
        <IconAlertCircle size={22} className="text-destructive" />
      </div>
      <div className="text-center">
        <h3 className="font-semibold text-foreground mb-1">Fehler beim Laden</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {repairing ? repairStatus : error.message}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry} disabled={repairing}>Erneut versuchen</Button>
        <Button size="sm" onClick={handleRepair} disabled={repairing}>
          {repairing
            ? <span className="inline-block w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-1" />
            : <IconTool size={14} className="mr-1" />}
          {repairing ? 'Reparatur läuft...' : 'Dashboard reparieren'}
        </Button>
      </div>
      {repairFailed && <p className="text-sm text-destructive">Automatische Reparatur fehlgeschlagen. Bitte kontaktieren Sie den Support.</p>}
    </div>
  );
}
