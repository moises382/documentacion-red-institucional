'use client';

import {
  Fragment,
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  BatteryCharging,
  BookOpen,
  Boxes,
  Cable,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Clock3,
  FileText,
  Filter,
  FlaskConical,
  GitBranch,
  Grid2X2,
  HardDrive,
  Hash,
  Headphones,
  Layers,
  LayoutDashboard,
  Laptop,
  LockKeyhole,
  MapPin,
  Menu,
  Monitor,
  Network,
  PanelTop,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  Printer,
  Router,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Tag,
  Trash2,
  Wifi,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { LanguageProvider, useI18n } from './i18n';
import { LanguageControl, ThemeControl } from './preferences';
import { ThemeProvider } from './theme';
import VaultPanel from './vault-panel';
import {
  createExampleProject,
  EXAMPLE_STORAGE_KEY,
  type ExampleProject,
} from '@/lib/example-project';
import { documentationOverview } from '@/lib/documentation-report';
import { networkChoices, summarizeNetwork, type NetworkChoice } from '@/lib/network-plan';
import { recordSheetGroups, type SheetGroup } from '@/lib/record-sheet';
import { validateRecord } from '@/lib/record-validation';
import {
  EQUIPMENT_LABELS,
  EQUIPMENT_STATES,
  KIND_LABELS,
  SITES,
  TEMPLATES,
  VERIFICATION_LABELS,
  type ChangeItem,
  type EquipmentState,
  type Kind,
  type RecordItem,
  type Site,
  type Template,
  type Verification,
  templateFor,
} from '@/lib/models';

type View =
  | 'resumen'
  | 'inventario'
  | 'documentacion'
  | 'topologia'
  | 'pendientes'
  | 'reportes'
  | 'historial'
  | 'plantillas'
  | 'boveda';
type SiteFilter = Site | 'Todas las sedes';
type Modal = { mode: 'choose' } | { mode: 'form'; template: Template; record?: RecordItem } | null;
type Removal = { action: 'delete' | 'disconnect_phone'; record: RecordItem } | null;
const ALL_PDF_ID = '__all_documentation__';
const iconMap: Record<string, LucideIcon> = {
  Network,
  Monitor,
  Laptop,
  Router,
  Shield,
  Camera,
  BatteryCharging,
  HardDrive,
  Headphones,
  Printer,
  Wifi,
  Phone,
  PhoneCall,
  Server,
  Hash,
  Cable,
  Layers,
  Tag,
  PanelTop,
  Grid2X2,
  GitBranch,
  Zap,
  AlertCircle,
  FlaskConical,
  FileText,
};
const nav: { id: View; title: string; icon: LucideIcon }[] = [
  { id: 'resumen', title: 'Resumen', icon: LayoutDashboard },
  { id: 'inventario', title: 'Inventario', icon: Boxes },
  { id: 'documentacion', title: 'Documentación de equipos', icon: BookOpen },
  { id: 'topologia', title: 'Topología', icon: Network },
  { id: 'pendientes', title: 'Pendientes y pruebas', icon: AlertCircle },
  { id: 'reportes', title: 'Reportes semanales', icon: FileText },
  { id: 'historial', title: 'Historial de cambios', icon: Activity },
  { id: 'plantillas', title: 'Plantillas', icon: Grid2X2 },
  { id: 'boveda', title: 'Bóveda segura', icon: LockKeyhole },
];
const inventoryKinds: Kind[] = [
  'plan_red',
  'equipo',
  'ip',
  'puerto',
  'vlan',
  'nodo',
  'cable',
  'rack',
  'panel',
  'troncal',
  'poe',
  'componente_telefono',
];
const quickEquipment = new Set(['switch', 'computadora', 'laptop', 'punto_acceso', 'servidor']);
const equipmentCode: Record<string, string> = {
  switch: 'SW',
  computadora: 'PC',
  laptop: 'LT',
  impresora: 'PR',
  punto_acceso: 'AP',
  telefono_ip: 'IP',
  central_telefonica: 'PBX',
  servidor: 'SV',
  router: 'RT',
  firewall: 'FW',
  camara_ip: 'CAM',
  ups: 'UPS',
  nas: 'NAS',
};
function parseDate(value: string) {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
}
function date(value?: string, locale = 'es-MX') {
  if (!value) return '—';
  const d = parseDate(value);
  return Number.isNaN(d.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(
        d,
      );
}
function shortDate(value?: string, locale = 'es-MX') {
  if (!value) return '—';
  const d = parseDate(value);
  return Number.isNaN(d.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(d);
}
function weekStart() {
  const d = new Date();
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function kindTitle(record: RecordItem) {
  if (record.kind === 'equipo')
    return EQUIPMENT_LABELS[record.payload.tipo as keyof typeof EQUIPMENT_LABELS] ?? 'Equipo';
  return KIND_LABELS[record.kind];
}
function equipmentUsage(record: RecordItem): EquipmentState {
  const value = record.payload.estadoUso as EquipmentState;
  return EQUIPMENT_STATES.includes(value) ? value : 'Por confirmar';
}
function summary(record: RecordItem, all: RecordItem[]) {
  const p = record.payload;
  const resolve = (id?: string) =>
    all.find((r) => r.id === id)?.name ?? (id ? 'Referencia no encontrada' : '');
  switch (record.kind) {
    case 'plan_red':
      return [p.subred, p.gateway].filter(Boolean).join(' · ');
    case 'equipo':
      return [p.modelo, p.ipGestion].filter(Boolean).join(' · ') || 'Sin detalles adicionales';
    case 'ip':
      return [p.direccion, resolve(p.equipo)].filter(Boolean).join(' · ');
    case 'puerto':
      return [resolve(p.switch), p.numero, p.modo].filter(Boolean).join(' · ');
    case 'vlan':
      return [p.vlanId, p.subred].filter(Boolean).join(' · ');
    case 'nodo':
      return [p.etiqueta, p.area].filter(Boolean).join(' · ');
    case 'cable':
      return [
        p.codigo,
        p.extremoA && p.extremoB ? `${p.extremoA} → ${p.extremoB}` : p.extremoA || p.extremoB,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'rack':
      return [p.codigo, p.sala].filter(Boolean).join(' · ');
    case 'panel':
      return [resolve(p.rack), p.puertos && `${p.puertos} puertos`].filter(Boolean).join(' · ');
    case 'troncal':
      return [resolve(p.origen), resolve(p.destino)].filter(Boolean).join(' → ');
    case 'poe':
      return [resolve(p.equipo), p.consumo && `${p.consumo} W`].filter(Boolean).join(' · ');
    case 'componente_telefono':
      return [p.tipo, resolve(p.telefono), p.modelo].filter(Boolean).join(' · ');
    case 'pendiente':
      return [p.tipo, p.prioridad].filter(Boolean).join(' · ');
    case 'prueba':
      return [p.tipo, p.resultado].filter(Boolean).join(' · ');
    case 'reporte':
      return p.semana ? `Semana del ${shortDate(p.semana)}` : 'Reporte semanal';
  }
}
function getIcon(record: RecordItem) {
  return iconMap[templateFor(record).icon] ?? HardDrive;
}
function Status({ value }: { value: Verification }) {
  const { t } = useI18n();
  const I = value === 'verificado' ? CheckCircle2 : value === 'pendiente' ? Clock3 : CircleHelp;
  return (
    <span className={`status status-${value}`}>
      <I size={13} />
      {t(VERIFICATION_LABELS[value])}
    </span>
  );
}
function UsageStatus({ value }: { value: EquipmentState }) {
  const { t } = useI18n();
  const style = value.toLowerCase().replaceAll(' ', '-');
  return (
    <span className={`usage-status usage-status-${style}`}>
      <i aria-hidden="true" />
      {t(value)}
    </span>
  );
}
function Empty({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={26} />
      </span>
      <h3>{t(title)}</h3>
      <p>{t(description)}</p>
      {action}
    </div>
  );
}

export default function Dashboard({
  displayName,
  hosted = false,
}: {
  displayName: string;
  hosted?: boolean;
}) {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <DashboardContent displayName={displayName} hosted={hosted} />
      </ThemeProvider>
    </LanguageProvider>
  );
}

function DashboardContent({ displayName, hosted }: { displayName: string; hosted: boolean }) {
  const { t, dateLocale } = useI18n();
  const [realRecords, setRealRecords] = useState<RecordItem[]>([]);
  const [realChanges, setRealChanges] = useState<ChangeItem[]>([]);
  const [exampleProject, setExampleProject] = useState<ExampleProject | null>(null);
  const records = exampleProject?.records ?? realRecords;
  const changes = exampleProject?.changes ?? realChanges;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [view, setView] = useState<View>('resumen');
  const [site, setSite] = useState<SiteFilter>('Todas las sedes');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<Kind | 'todos'>('todos');
  const [verificationFilter, setVerificationFilter] = useState<Verification | 'todos'>('todos');
  const [usageFilter, setUsageFilter] = useState<EquipmentState | 'todos'>('todos');
  const [modal, setModal] = useState<Modal>(null);
  const [removal, setRemoval] = useState<Removal>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandActive, setCommandActive] = useState(0);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [workTab, setWorkTab] = useState<'pendientes' | 'pruebas'>('pendientes');
  const [accessRecordId, setAccessRecordId] = useState('');
  const clearAccessRequest = useCallback(() => setAccessRecordId(''), []);
  const [networkId, setNetworkId] = useState('');
  const [pdfRecordId, setPdfRecordId] = useState(ALL_PDF_ID);
  const [pdfPreviewId, setPdfPreviewId] = useState<string | null>(null);
  const selected = records.find((r) => r.id === selectedId) ?? null;
  const pdfPreviewRecord = records.find((r) => r.id === pdfPreviewId) ?? null;

  const reload = useCallback(async () => {
    try {
      const response = await fetch('/api/data', { cache: 'no-store' });
      const result = (await response.json()) as {
        error?: string;
        records: RecordItem[];
        changes: ChangeItem[];
      };
      if (!response.ok) throw new Error(result.error ?? 'No se pudo cargar la información.');
      setRealRecords(result.records);
      setRealChanges(result.changes);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar la información.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void reload();
    });
    return () => {
      active = false;
    };
  }, [reload]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reload]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(true);
      }
      if (event.key === 'Escape') {
        setCommandOpen(false);
        setPdfPreviewId(null);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  useEffect(() => {
    if (commandOpen) commandInputRef.current?.focus();
  }, [commandOpen]);
  const scoped = useMemo(
    () => records.filter((r) => site === 'Todas las sedes' || r.site === site),
    [records, site],
  );
  const networks = useMemo(() => networkChoices(scoped), [scoped]);
  const currentNetwork = networks.find((item) => item.id === networkId) ?? networks[0];
  const networkSummary = currentNetwork ? summarizeNetwork(scoped, currentNetwork) : null;
  const pdfSelection = scoped.some((item) => item.id === pdfRecordId) ? pdfRecordId : ALL_PDF_ID;
  const pdfRecord = scoped.find((item) => item.id === pdfSelection) ?? null;
  const visibleChanges = useMemo(
    () => changes.filter((c) => site === 'Todas las sedes' || c.site === site),
    [changes, site],
  );
  const equipment = scoped.filter((r) => r.kind === 'equipo');
  const usableItems = scoped.filter((r) => r.kind === 'equipo' || r.kind === 'componente_telefono');
  const usageCounts = Object.fromEntries(
    EQUIPMENT_STATES.map((state) => [
      state,
      usableItems.filter((record) => equipmentUsage(record) === state).length,
    ]),
  ) as Record<EquipmentState, number>;
  const pending = scoped.filter((r) => r.kind === 'pendiente' && r.verification !== 'verificado');
  const tests = scoped.filter((r) => r.kind === 'prueba');
  const crossSiteLinks = records
    .filter((r) => r.kind === 'troncal')
    .filter((r) => {
      const a = records.find((x) => x.id === r.payload.origen);
      const b = records.find((x) => x.id === r.payload.destino);
      return (
        a &&
        b &&
        a.site !== b.site &&
        (site === 'Todas las sedes' || a.site === site || b.site === site)
      );
    });
  const verified = scoped.filter(
    (r) => r.verification === 'verificado' && inventoryKinds.includes(r.kind),
  );
  const documentable = scoped.filter(
    (r) => r.kind !== 'reporte' && r.kind !== 'pendiente' && r.kind !== 'prueba',
  );
  const percentage = documentable.length
    ? Math.round(
        (documentable.filter((r) => r.verification === 'verificado').length / documentable.length) *
          100,
      )
    : 0;
  const reviewCount = documentable.filter((r) => r.verification !== 'verificado').length;
  const focusPending = pending[0];
  const filteredInventory = useMemo(
    () =>
      scoped
        .filter((r) => inventoryKinds.includes(r.kind))
        .filter((r) => kindFilter === 'todos' || r.kind === kindFilter)
        .filter((r) => verificationFilter === 'todos' || r.verification === verificationFilter)
        .filter(
          (r) =>
            usageFilter === 'todos' ||
            ((r.kind === 'equipo' || r.kind === 'componente_telefono') &&
              equipmentUsage(r) === usageFilter),
        )
        .filter(
          (r) =>
            !search ||
            [r.name, r.site, r.location, kindTitle(r), ...Object.values(r.payload)]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase()),
        ),
    [scoped, kindFilter, verificationFilter, usageFilter, search],
  );
  const automaticIssues = useMemo(() => {
    const issues: { title: string; description: string; site: Site }[] = [];
    const ips = new Map<string, RecordItem[]>();
    const ports = new Map<string, RecordItem[]>();
    const cableLabels = new Map<string, RecordItem[]>();
    for (const r of scoped) {
      if (r.kind === 'ip' && r.payload.direccion) {
        const key = `${r.site}:${r.payload.direccion.toLowerCase()}`;
        ips.set(key, [...(ips.get(key) ?? []), r]);
      }
      if (r.kind === 'puerto' && r.payload.switch && r.payload.numero) {
        const key = `${r.payload.switch}:${r.payload.numero.toLowerCase()}`;
        ports.set(key, [...(ports.get(key) ?? []), r]);
      }
      if (r.kind === 'cable' && r.payload.codigo) {
        const key = `${r.site}:${r.payload.codigo.toLowerCase()}`;
        cableLabels.set(key, [...(cableLabels.get(key) ?? []), r]);
      }
      const template = templateFor(r);
      for (const field of template?.fields ?? []) {
        if (
          field.type === 'record' &&
          r.payload[field.key] &&
          !records.some((x) => x.id === r.payload[field.key])
        ) {
          issues.push({
            title: 'Referencia faltante',
            description: `${r.name}: ${field.label.toLowerCase()} apunta a un registro eliminado.`,
            site: r.site,
          });
        }
      }
    }
    for (const group of ips.values())
      if (group.length > 1)
        issues.push({
          title: 'Dirección IP duplicada',
          description: `${group[0].payload.direccion} aparece en ${group.map((r) => r.name).join(', ')}.`,
          site: group[0].site,
        });
    for (const group of ports.values())
      if (group.length > 1)
        issues.push({
          title: 'Puerto duplicado',
          description: `${group[0].payload.numero} aparece en ${group.map((r) => r.name).join(', ')}.`,
          site: group[0].site,
        });
    for (const group of cableLabels.values())
      if (group.length > 1)
        issues.push({
          title: 'Etiqueta de cable duplicada',
          description: `${group[0].payload.codigo} aparece en ${group.map((r) => r.name).join(', ')}.`,
          site: group[0].site,
        });
    return issues;
  }, [scoped, records]);
  const focusIssue = automaticIssues[0];

  async function mutate(body: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      if (exampleProject) {
        const action = body.action as 'create' | 'update' | 'delete';
        const old = exampleProject.records.find((item) => item.id === body.id);
        if (action !== 'create' && !old) throw new Error('El registro de ejemplo ya no existe.');
        if (old && body.baseUpdatedAt !== old.updatedAt)
          throw new Error('Este registro cambió. Vuelve a abrirlo.');
        const checked = action === 'delete' ? null : validateRecord(body.record);
        if (checked && !checked.value) throw new Error(checked.message || 'Registro no válido.');
        const value = checked?.value;
        if (old && value && value.kind !== old.kind)
          throw new Error('No se puede cambiar el tipo de registro.');
        const id = old?.id ?? crypto.randomUUID();
        const now = new Date(
          Math.max(Date.now(), Date.parse(old?.updatedAt || '') + 1 || 0),
        ).toISOString();
        const item: RecordItem | undefined = value
          ? { ...value, id, createdAt: old?.createdAt || now, updatedAt: now }
          : undefined;
        const next: ExampleProject = {
          version: 1,
          records:
            action === 'create' && item
              ? [item, ...exampleProject.records]
              : action === 'update' && item
                ? exampleProject.records.map((record) => (record.id === id ? item : record))
                : exampleProject.records.filter((record) => record.id !== id),
          changes: [
            {
              id: crypto.randomUUID(),
              recordId: id,
              action: (action === 'create'
                ? 'creado'
                : action === 'update'
                  ? 'actualizado'
                  : 'eliminado') as ChangeItem['action'],
              kind: (item || old)!.kind,
              name: (item || old)!.name,
              site: (item || old)!.site,
              actor: 'Ejemplo local',
              description: success,
              occurredAt: now,
            },
            ...exampleProject.changes,
          ].slice(0, 500),
        };
        localStorage.setItem(EXAMPLE_STORAGE_KEY, JSON.stringify(next));
        setExampleProject(next);
        setToast(success);
        setModal(null);
        if (action === 'delete') setSelectedId(null);
        return id;
      }
      const response = await fetch('/api/data', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { error?: string; id?: string };
      if (!response.ok) throw new Error(result.error ?? 'No se pudo guardar.');
      await reload();
      setToast(success);
      setModal(null);
      if (body.action === 'delete') setSelectedId(null);
      return result.id ?? true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  function toggleExample() {
    clearAccessRequest();
    setSelectedId(null);
    setModal(null);
    setRemoval(null);
    setView('resumen');
    setSite('Todas las sedes');
    setNetworkId('');
    setPdfRecordId('');
    setPdfPreviewId(null);
    if (exampleProject) {
      setExampleProject(null);
      setToast('Volviste a tus datos reales.');
      return;
    }
    let project: ExampleProject | null = null;
    try {
      const saved = localStorage.getItem(EXAMPLE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ExampleProject;
        if (parsed.version === 1 && Array.isArray(parsed.records) && Array.isArray(parsed.changes))
          project = parsed;
      }
    } catch {
      // A damaged browser copy can be replaced by a fresh example.
    }
    project ||= createExampleProject();
    localStorage.setItem(EXAMPLE_STORAGE_KEY, JSON.stringify(project));
    setExampleProject(project);
    setToast('Proyecto de ejemplo cargado. Edita el Plan de red para cambiar su nombre.');
  }
  function openPdfPreview(record: RecordItem) {
    setPdfPreviewId(record.id);
  }
  function openNew(template: Template) {
    setModal({ mode: 'form', template });
    setMobileMenu(false);
  }
  function openEdit(record: RecordItem) {
    const template = templateFor(record);
    setModal({ mode: 'form', template, record });
    setSelectedId(null);
  }
  function navigate(next: View) {
    clearAccessRequest();
    setView(next);
    setMobileMenu(false);
    setSelectedId(null);
  }
  function documentAccess(id: string, equipmentSite: Site) {
    navigate('documentacion');
    if (site !== 'Todas las sedes') setSite(equipmentSite);
    setAccessRecordId(id);
  }
  function requestRemoval(record: RecordItem, action: 'delete' | 'disconnect_phone' = 'delete') {
    setError('');
    setRemoval({ action, record });
  }
  async function confirmRemoval() {
    if (!removal) return;
    const { record, action } = removal;
    const result =
      action === 'delete'
        ? await mutate(
            { action: 'delete', id: record.id, baseUpdatedAt: record.updatedAt },
            'Registro eliminado',
          )
        : await mutate(
            {
              action: 'update',
              id: record.id,
              baseUpdatedAt: record.updatedAt,
              record: {
                kind: record.kind,
                name: record.name,
                site: record.site,
                location: record.location,
                verification: record.verification,
                payload: { ...record.payload, centralTelefonica: '' },
              },
            },
            'Conexión telefónica retirada',
          );
    if (result) setRemoval(null);
  }
  function reportMarkdown(report: RecordItem) {
    const p = report.payload;
    return `# ${report.name}\n\nSede: ${report.site}\nSemana: ${p.semana || 'Por confirmar'}\nEstado: ${VERIFICATION_LABELS[report.verification]}\n\n## Avances\n${p.avances || '—'}\n\n## Equipos inventariados\n${p.equipos || '—'}\n\n## Pruebas realizadas\n${p.pruebas || '—'}\n\n## Próximos pasos\n${p.proximos || '—'}\n\n## Observaciones\n${p.notas || '—'}\n`;
  }
  function downloadReport(report: RecordItem) {
    const blob = new Blob([reportMarkdown(report)], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-red-${report.site.toLowerCase()}-${report.payload.semana || 'semana'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const siteTitle = site === 'Todas las sedes' ? t('Todas las sedes').toLowerCase() : site;
  const firstName =
    displayName === 'Proyecto'
      ? t('Proyecto')
      : displayName.includes('@')
        ? displayName.split('@')[0]
        : displayName.split(' ')[0];
  const commandTerm = commandQuery.trim().toLocaleLowerCase();
  const commandPages = nav
    .filter((item) => !commandTerm || t(item.title).toLocaleLowerCase().includes(commandTerm))
    .slice(0, commandTerm ? 8 : 4);
  const commandRecords = records
    .filter((record) => inventoryKinds.includes(record.kind))
    .filter(
      (record) =>
        !commandTerm ||
        [
          record.name,
          record.site,
          record.location,
          kindTitle(record),
          ...Object.values(record.payload),
        ]
          .join(' ')
          .toLocaleLowerCase()
          .includes(commandTerm),
    )
    .slice(0, 6);
  const commandRows = [
    ...commandPages.map((item) => ({ type: 'page' as const, item })),
    ...commandRecords.map((item) => ({ type: 'record' as const, item })),
  ];
  function runCommand(result: (typeof commandRows)[number]) {
    setCommandOpen(false);
    setCommandQuery('');
    setCommandActive(0);
    if (result.type === 'page') {
      navigate(result.item.id);
      return;
    }
    setSite(result.item.site);
    setKindFilter('todos');
    setVerificationFilter('todos');
    setUsageFilter('todos');
    setSearch('');
    navigate('inventario');
    setSelectedId(result.item.id);
  }
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <Network size={22} strokeWidth={2.3} />
          </div>
          <div>
            <strong>{t('Red Institucional')}</strong>
            <span>{t('Centro de documentación')}</span>
          </div>
          <button
            className="mobile-close icon-button"
            onClick={() => setMobileMenu(false)}
            aria-label={t('Cerrar menú')}
          >
            <X size={20} />
          </button>
        </div>
        <div className="sidebar-label">{t('ESPACIO DE TRABAJO')}</div>
        <nav aria-label={t('Navegación principal')}>
          {nav.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${view === item.id ? 'active' : ''}`}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={18} />
              <span>{t(item.title)}</span>
              {item.id === 'pendientes' && pending.length > 0 && <em>{pending.length}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <button type="button" className="example-load" onClick={toggleExample}>
          <Layers size={17} />
          <span>{t(exampleProject ? 'Volver a mis datos' : 'Cargar ejemplo')}</span>
          <ArrowRight size={15} />
        </button>
        <div className="privacy-box">
          <ShieldCheck size={17} />
          <div>
            <strong>{t(hosted ? 'Espacio privado' : 'Datos locales')}</strong>
            <span>
              {t(
                hosted
                  ? 'Acceso privado. Las claves van en la bóveda cifrada.'
                  : 'La demo usa SQLite en tu equipo. Las claves van en la bóveda cifrada.',
              )}
            </span>
          </div>
        </div>
        <div className="user-card">
          <span className="avatar">{firstName.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{firstName}</strong>
            <span>{t('Documentación de red')}</span>
          </div>
        </div>
      </aside>
      {mobileMenu && (
        <button
          className="menu-backdrop"
          aria-label={t('Cerrar menú')}
          onClick={() => setMobileMenu(false)}
        />
      )}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-heading">
            <button
              className="menu-button icon-button"
              onClick={() => setMobileMenu(true)}
              aria-label={t('Abrir menú')}
            >
              <Menu size={22} />
            </button>
            <div className="breadcrumbs">
              <span>{t('Proyecto')}</span>
              <span className="breadcrumb-divider">/</span>
              <strong>{t(nav.find((n) => n.id === view)?.title ?? '')}</strong>
            </div>
            <button
              className="button button-primary topbar-mobile-add"
              onClick={() => setModal({ mode: 'choose' })}
            >
              <Plus size={16} />
              <span>{t('Nuevo registro')}</span>
            </button>
          </div>
          <div className="topbar-tools">
            <button
              type="button"
              className="command-trigger"
              onClick={() => setCommandOpen(true)}
              aria-label={t('Buscar en el proyecto')}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search size={17} />
              <span>{t('Buscar en el proyecto')}</span>
              <kbd>Ctrl / ⌘ K</kbd>
            </button>
            <div className="topbar-actions">
              <ThemeControl />
              <LanguageControl />
              <label className="site-select">
                <MapPin size={16} />
                <select
                  value={site}
                  onChange={(e) => setSite(e.target.value as SiteFilter)}
                  aria-label={t('Filtrar por sede')}
                >
                  <option value="Todas las sedes">{t('Todas las sedes')}</option>
                  {SITES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </label>
              <button
                className="button button-primary top-add"
                onClick={() => setModal({ mode: 'choose' })}
              >
                <Plus size={17} />
                {t('Nuevo registro')}
              </button>
            </div>
          </div>
        </header>
        <main className="content">
          {exampleProject && (
            <div className="example-banner" role="status">
              <span>
                <strong>{t('Proyecto de ejemplo')}</strong> ·{' '}
                {exampleProject.records.find((item) => item.kind === 'plan_red')?.name ||
                  'Oficina de ejemplo'}
              </span>
              <span>{t('Datos ficticios guardados solo en este navegador')}</span>
            </div>
          )}
          {error && (
            <div className="error-banner" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
              <button
                onClick={() => {
                  setError('');
                  void reload();
                }}
                aria-label="Reintentar"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {loading ? (
            <div className="loading">
              <span className="spinner" />
              {t('Cargando documentación…')}
            </div>
          ) : (
            <>
              {view === 'resumen' && (
                <section>
                  <div className="hero">
                    <div className="hero-copy">
                      <span className="eyebrow">
                        <span className="live-dot" />
                        {t(hosted ? 'PROYECTO ACTIVO' : 'PROYECTO PERSONAL')} ·{' '}
                        {siteTitle.toUpperCase()}
                      </span>
                      <h1>
                        {t('Tu red, documentada')}
                        <br />
                        <em>{t('con claridad.')}</em>
                      </h1>
                      <p>
                        {t(
                          hosted
                            ? 'Inventario, cableado y seguimiento en un solo lugar. Retoma el trabajo desde cualquier equipo autorizado.'
                            : 'Inventario, verificación y seguimiento en un solo lugar. Esta versión guarda los datos en tu equipo.',
                        )}
                      </p>
                      <div className="hero-actions">
                        <button
                          className="button button-light"
                          onClick={() => setModal({ mode: 'choose' })}
                        >
                          <Plus size={17} />
                          {t('Agregar registro')}
                        </button>
                        <button
                          className="button button-ghost-light"
                          onClick={() => navigate('topologia')}
                        >
                          {t('Ver topología')} <ArrowRight size={17} />
                        </button>
                      </div>
                    </div>
                    <div className="hero-focus">
                      <div className="hero-focus-top">
                        <span className="focus-kicker">
                          <Activity size={15} /> {t('Siguiente acción')}
                        </span>
                        <span className="focus-progress">{percentage}%</span>
                      </div>
                      <strong>
                        {focusPending?.name ??
                          focusIssue?.title ??
                          t(
                            reviewCount ? 'Verificación del inventario' : 'Sin pendientes abiertos',
                          )}
                      </strong>
                      <p>
                        {focusPending?.payload.detalle ??
                          focusIssue?.description ??
                          (reviewCount
                            ? `${reviewCount} ${t('registros por revisar')}`
                            : t('Los nuevos hallazgos aparecerán aquí.'))}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (focusPending) {
                            navigate('pendientes');
                            setSelectedId(focusPending.id);
                          } else if (focusIssue) {
                            navigate('pendientes');
                          } else if (reviewCount) {
                            navigate('inventario');
                          } else {
                            setModal({ mode: 'choose' });
                          }
                        }}
                      >
                        {t(
                          focusPending
                            ? 'Abrir pendiente'
                            : focusIssue
                              ? 'Ver todos'
                              : reviewCount
                                ? 'Revisar inventario'
                                : 'Agregar registro',
                        )}
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="site-pills" aria-label={t('Filtrar por sede')}>
                    <span className="site-pills-label">
                      <MapPin size={15} /> {t('Filtrar por sede')}
                    </span>
                    <div className="site-pills-scroll">
                      {(['Todas las sedes', ...SITES] as SiteFilter[]).map((item) => (
                        <button
                          type="button"
                          key={item}
                          aria-pressed={site === item}
                          onClick={() => setSite(item)}
                        >
                          {item === 'Todas las sedes' ? t(item) : item}
                          <strong>
                            {item === 'Todas las sedes'
                              ? records.filter((record) => inventoryKinds.includes(record.kind))
                                  .length
                              : records.filter(
                                  (record) =>
                                    record.site === item && inventoryKinds.includes(record.kind),
                                ).length}
                          </strong>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="section-heading">
                    <div>
                      <span className="section-kicker">{t('PANORAMA')}</span>
                      <h2>{t('Estado de la documentación')}</h2>
                    </div>
                    <span className="muted-small">{t('Actualizado con tus registros')}</span>
                  </div>
                  <div className="stats-grid">
                    <Stat
                      icon={Boxes}
                      label="Equipos inventariados"
                      value={equipment.length}
                      color="blue"
                      onClick={() => {
                        setKindFilter('equipo');
                        setVerificationFilter('todos');
                        setUsageFilter('todos');
                        setSearch('');
                        navigate('inventario');
                      }}
                    />
                    <Stat
                      icon={CheckCircle2}
                      label="Registros verificados"
                      value={verified.length}
                      color="green"
                      onClick={() => {
                        setKindFilter('todos');
                        setVerificationFilter('verificado');
                        setUsageFilter('todos');
                        setSearch('');
                        navigate('inventario');
                      }}
                    />
                    <Stat
                      icon={AlertCircle}
                      label="Pendientes abiertos"
                      value={pending.length + automaticIssues.length}
                      color="orange"
                      onClick={() => {
                        setWorkTab('pendientes');
                        navigate('pendientes');
                      }}
                    />
                    <Stat
                      icon={FlaskConical}
                      label="Pruebas registradas"
                      value={tests.length}
                      color="purple"
                      onClick={() => {
                        setWorkTab('pruebas');
                        navigate('pendientes');
                      }}
                    />
                  </div>
                  <div className="usage-overview card">
                    <div>
                      <span className="section-kicker">{t('ESTADO DE USO')}</span>
                      <h3>{t('Equipos y componentes por estado')}</h3>
                    </div>
                    <div className="usage-overview-grid">
                      {EQUIPMENT_STATES.map((state) => (
                        <button
                          key={state}
                          onClick={() => {
                            setKindFilter('todos');
                            setUsageFilter(state);
                            setVerificationFilter('todos');
                            setSearch('');
                            navigate('inventario');
                          }}
                        >
                          <UsageStatus value={state} />
                          <strong>{usageCounts[state]}</strong>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="dashboard-grid">
                    <div className="card progress-card">
                      <div className="card-title-row">
                        <div>
                          <span className="section-kicker">{t('AVANCE')}</span>
                          <h3>{t('Verificación del inventario')}</h3>
                        </div>
                        <span className="large-percent">{percentage}%</span>
                      </div>
                      <p>
                        {documentable.filter((r) => r.verification === 'verificado').length}{' '}
                        {t('de')} {documentable.length} {t('registros de inventario verificados.')}
                      </p>
                      <div className="progress-track">
                        <span style={{ width: `${percentage}%` }} />
                      </div>
                      <div className="progress-legend">
                        <span>
                          <i className="legend-dot green" />
                          {t('Verificado')}
                        </span>
                        <span>
                          <i className="legend-dot amber" />
                          {t('Pendiente')}
                        </span>
                        <span>
                          <i className="legend-dot gray" />
                          {t('Por confirmar')}
                        </span>
                      </div>
                      <div className="site-breakdown">
                        {SITES.map((s) => {
                          const rows = records.filter(
                            (r) => r.site === s && inventoryKinds.includes(r.kind),
                          );
                          const done = rows.filter((r) => r.verification === 'verificado').length;
                          return (
                            <button
                              key={s}
                              className="site-row"
                              onClick={() => {
                                setSite(s);
                                navigate('inventario');
                              }}
                            >
                              <span>{s}</span>
                              <div className="mini-track">
                                <span
                                  style={{
                                    width: `${rows.length ? Math.round((done / rows.length) * 100) : 0}%`,
                                  }}
                                />
                              </div>
                              <strong>
                                {done}/{rows.length}
                              </strong>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="card attention-card">
                      <div className="card-title-row">
                        <div>
                          <span className="section-kicker">{t('SEGUIMIENTO')}</span>
                          <h3>{t('Requiere atención')}</h3>
                        </div>
                        <button className="text-link" onClick={() => navigate('pendientes')}>
                          {t('Ver todos')} <ArrowRight size={14} />
                        </button>
                      </div>
                      {pending.length + automaticIssues.length === 0 ? (
                        <div className="compact-empty">
                          <CheckCircle2 size={30} />
                          <strong>{t('Sin pendientes abiertos')}</strong>
                          <span>{t('Los nuevos hallazgos aparecerán aquí.')}</span>
                        </div>
                      ) : (
                        <div className="attention-list">
                          {[
                            ...automaticIssues.map((a, i) => ({
                              id: `auto-${i}`,
                              title: a.title,
                              subtitle: a.description,
                              site: a.site,
                              auto: true,
                            })),
                            ...pending.map((p) => ({
                              id: p.id,
                              title: p.name,
                              subtitle: p.payload.detalle || 'Sin descripción',
                              site: p.site,
                              auto: false,
                            })),
                          ]
                            .slice(0, 4)
                            .map((item) => (
                              <button
                                key={item.id}
                                className="attention-item"
                                onClick={() =>
                                  item.auto ? navigate('pendientes') : setSelectedId(item.id)
                                }
                              >
                                <span className="attention-icon">
                                  <AlertCircle size={17} />
                                </span>
                                <span className="attention-text">
                                  <strong>{item.title}</strong>
                                  <small>{item.subtitle}</small>
                                </span>
                                <span className="location-tag">{item.site}</span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="dashboard-bottom">
                    <div className="card">
                      <div className="card-title-row">
                        <div>
                          <span className="section-kicker">{t('ACCESO RÁPIDO')}</span>
                          <h3>{t('Plantillas de equipo')}</h3>
                        </div>
                        <button className="text-link" onClick={() => navigate('plantillas')}>
                          {t('Todas')} <ArrowRight size={14} />
                        </button>
                      </div>
                      <div className="quick-templates">
                        {TEMPLATES.filter((template) => quickEquipment.has(template.id)).map(
                          (template) => {
                            const I = iconMap[template.icon];
                            return (
                              <button key={template.id} onClick={() => openNew(template)}>
                                <span className="quick-icon">
                                  <I size={20} />
                                </span>
                                <strong>{t(template.title)}</strong>
                                <Plus size={16} />
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                    <div className="card activity-card">
                      <div className="card-title-row">
                        <div>
                          <span className="section-kicker">{t('BITÁCORA')}</span>
                          <h3>{t('Actividad reciente')}</h3>
                        </div>
                        <button className="text-link" onClick={() => navigate('historial')}>
                          {t('Historial')} <ArrowRight size={14} />
                        </button>
                      </div>
                      {visibleChanges.length === 0 ? (
                        <div className="compact-empty">
                          <Clock3 size={26} />
                          <strong>{t('Aún no hay cambios')}</strong>
                          <span>{t('Tu actividad se registrará aquí.')}</span>
                        </div>
                      ) : (
                        visibleChanges.slice(0, 4).map((c) => (
                          <div className="activity-row" key={c.id}>
                            <span className="activity-dot" />
                            <div>
                              <strong>{c.name}</strong>
                              <span>
                                {t(c.action)} · {c.site}
                              </span>
                            </div>
                            <time>{shortDate(c.occurredAt, dateLocale)}</time>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </section>
              )}
              {view === 'inventario' && (
                <section>
                  <PageHeader
                    kicker="INVENTARIO"
                    title="Mapa de activos y conexiones"
                    description="Consulta y actualiza equipos, direccionamiento, cableado y componentes físicos."
                    action={
                      <button
                        className="button button-primary"
                        onClick={() => setModal({ mode: 'choose' })}
                      >
                        <Plus size={17} />
                        {t('Nuevo registro')}
                      </button>
                    }
                  />
                  <div className="inventory-summary">
                    <span>
                      <Boxes size={17} />
                      {scoped.filter((r) => inventoryKinds.includes(r.kind)).length}{' '}
                      {t('registros')}
                    </span>
                    <span>
                      <CheckCircle2 size={17} />
                      {
                        scoped.filter(
                          (r) => inventoryKinds.includes(r.kind) && r.verification === 'verificado',
                        ).length
                      }{' '}
                      {t('verificados')}
                    </span>
                    <span>
                      <MapPin size={17} />
                      {siteTitle}
                    </span>
                  </div>
                  <div className="card table-card">
                    <div className="table-toolbar">
                      <label className="search-field">
                        <Search size={17} />
                        <input
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder={t('Buscar nombre, IP, etiqueta…')}
                          aria-label={t('Buscar registros')}
                        />
                      </label>
                      <label className="filter-select">
                        <Filter size={15} />
                        <select
                          value={kindFilter}
                          onChange={(e) => setKindFilter(e.target.value as Kind | 'todos')}
                          aria-label={t('Filtrar tipo')}
                        >
                          <option value="todos">{t('Todos los tipos')}</option>
                          {inventoryKinds.map((k) => (
                            <option value={k} key={k}>
                              {t(KIND_LABELS[k])}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={14} />
                      </label>
                      <label className="filter-select">
                        <select
                          value={verificationFilter}
                          onChange={(e) =>
                            setVerificationFilter(e.target.value as Verification | 'todos')
                          }
                          aria-label={t('Filtrar verificación')}
                        >
                          <option value="todos">{t('Toda verificación')}</option>
                          <option value="verificado">{t('Verificado')}</option>
                          <option value="pendiente">{t('Pendiente')}</option>
                          <option value="por_confirmar">{t('Por confirmar')}</option>
                        </select>
                        <ChevronDown size={14} />
                      </label>
                      <label className="filter-select">
                        <select
                          value={usageFilter}
                          onChange={(e) =>
                            setUsageFilter(e.target.value as EquipmentState | 'todos')
                          }
                          aria-label={t('Filtrar estado de uso de equipos')}
                        >
                          <option value="todos">{t('Cualquier estado de uso')}</option>
                          {EQUIPMENT_STATES.map((state) => (
                            <option key={state} value={state}>
                              {t(state)}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={14} />
                      </label>
                    </div>
                    {filteredInventory.length === 0 ? (
                      <Empty
                        icon={Boxes}
                        title={records.length === 0 ? 'Comienza tu inventario' : 'Sin resultados'}
                        description={
                          records.length === 0
                            ? 'Agrega un switch, una dirección IP o cualquier otro elemento para empezar.'
                            : 'Prueba otro término o cambia los filtros.'
                        }
                        action={
                          records.length === 0 ? (
                            <button
                              className="button button-primary"
                              onClick={() => setModal({ mode: 'choose' })}
                            >
                              <Plus size={16} />
                              {t('Crear primer registro')}
                            </button>
                          ) : undefined
                        }
                      />
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>{t('REGISTRO')}</th>
                              <th>{t('SEDE Y UBICACIÓN')}</th>
                              <th>{t('DETALLES')}</th>
                              <th>{t('USO DEL EQUIPO')}</th>
                              <th>{t('VERIFICACIÓN')}</th>
                              <th>{t('ACTUALIZADO')}</th>
                              <th>
                                <span className="sr-only">{t('Acciones')}</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredInventory.map((r) => {
                              const I = getIcon(r);
                              return (
                                <tr key={r.id}>
                                  <td>
                                    <button
                                      className="record-name"
                                      onClick={() => setSelectedId(r.id)}
                                    >
                                      <span className="record-icon">
                                        <I size={19} />
                                      </span>
                                      <span>
                                        <strong>{r.name}</strong>
                                        <small>{t(kindTitle(r))}</small>
                                      </span>
                                    </button>
                                  </td>
                                  <td>
                                    <strong className="table-main">{r.site}</strong>
                                    <small className="table-sub">
                                      {r.location || t('Ubicación por confirmar')}
                                    </small>
                                  </td>
                                  <td className="detail-cell">{summary(r, records)}</td>
                                  <td>
                                    {r.kind === 'equipo' || r.kind === 'componente_telefono' ? (
                                      <UsageStatus value={equipmentUsage(r)} />
                                    ) : (
                                      '—'
                                    )}
                                  </td>
                                  <td>
                                    <Status value={r.verification} />
                                  </td>
                                  <td className="date-cell">
                                    {shortDate(r.updatedAt, dateLocale)}
                                  </td>
                                  <td>
                                    <div className="row-actions">
                                      <button
                                        type="button"
                                        className="row-pdf-action"
                                        onClick={() => openPdfPreview(r)}
                                        aria-label={`${t('Crear PDF')}: ${r.name}`}
                                      >
                                        <FileText size={15} />
                                        PDF
                                      </button>
                                      <button
                                        className="row-action"
                                        onClick={() => openEdit(r)}
                                        aria-label={`Editar ${r.name}`}
                                      >
                                        <Pencil size={16} />
                                      </button>
                                      <button
                                        type="button"
                                        className="delete-inline"
                                        onClick={() => requestRemoval(r)}
                                        aria-label={`${t('Eliminar')}: ${r.name}`}
                                      >
                                        <Trash2 size={15} />
                                        {t('Eliminar')}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {filteredInventory.length > 0 && (
                      <div className="table-footer">
                        {t('Mostrando')} {filteredInventory.length} {t('de')}{' '}
                        {scoped.filter((r) => inventoryKinds.includes(r.kind)).length}{' '}
                        {t('registros')}
                      </div>
                    )}
                  </div>
                </section>
              )}
              {view === 'topologia' && (
                <section>
                  <PageHeader
                    kicker="TOPOLOGÍA"
                    title="Visor de conexiones"
                    description="Visualiza equipos, puertos y enlaces troncales a partir de los registros documentados."
                    action={
                      <button
                        className="button button-primary"
                        onClick={() => openNew(TEMPLATES.find((t) => t.kind === 'troncal')!)}
                      >
                        <GitBranch size={17} />
                        {t('Nuevo enlace')}
                      </button>
                    }
                  />
                  <div className="topology-toolbar">
                    <div className="legend">
                      <span>
                        <i className="line-swatch solid" />
                        {t('Enlace troncal')}
                      </span>
                      <span>
                        <i className="line-swatch dashed" />
                        {t('Puerto de switch')}
                      </span>
                      <span>
                        <i className="line-swatch telefonia" />
                        {t('Telefonía IP')}
                      </span>
                      <span>
                        <i className="legend-dot green" />
                        {t('Verificado')}
                      </span>
                    </div>
                    <div className="zoom-actions">
                      <button
                        onClick={() =>
                          setZoom((z) => Math.max(0.7, Math.round((z - 0.15) * 100) / 100))
                        }
                        aria-label={t('Alejar')}
                      >
                        <ZoomOut size={17} />
                      </button>
                      <span>{Math.round(zoom * 100)}%</span>
                      <button
                        onClick={() =>
                          setZoom((z) => Math.min(1.6, Math.round((z + 0.15) * 100) / 100))
                        }
                        aria-label={t('Acercar')}
                      >
                        <ZoomIn size={17} />
                      </button>
                    </div>
                  </div>
                  {(site === 'Todas las sedes' ? SITES : [site]).map((s) => (
                    <TopologyDiagram
                      key={s}
                      site={s}
                      records={records}
                      zoom={zoom}
                      onSelect={setSelectedId}
                      onCreate={() => openNew(TEMPLATES.find((item) => item.id === 'switch')!)}
                      onCreatePort={() => openNew(TEMPLATES.find((item) => item.id === 'puerto')!)}
                      onDelete={(record) => requestRemoval(record)}
                      onDisconnectPhone={(record) => requestRemoval(record, 'disconnect_phone')}
                    />
                  ))}
                  {crossSiteLinks.length > 0 && (
                    <div className="card cross-links">
                      <h3>{t('Enlaces entre sedes')}</h3>
                      {crossSiteLinks.map((r) => (
                        <div className="cross-link-row" key={r.id}>
                          <button
                            type="button"
                            className="cross-link-open"
                            onClick={() => setSelectedId(r.id)}
                          >
                            <GitBranch size={17} />
                            <span>{summary(r, records)}</span>
                            <Status value={r.verification} />
                          </button>
                          <button
                            type="button"
                            className="delete-inline"
                            aria-label={`${t('Eliminar')}: ${r.name}`}
                            onClick={() => requestRemoval(r)}
                          >
                            <Trash2 size={15} />
                            {t('Eliminar')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
              {view === 'pendientes' && (
                <section>
                  <PageHeader
                    kicker="SEGUIMIENTO"
                    title="Pendientes e inconsistencias"
                    description="Registra hallazgos, conserva evidencia de pruebas y detecta duplicados."
                    action={
                      <button
                        className="button button-primary"
                        onClick={() => openNew(TEMPLATES.find((t) => t.kind === 'pendiente')!)}
                      >
                        <Plus size={17} />
                        {t('Nuevo pendiente')}
                      </button>
                    }
                  />
                  <div className="segmented">
                    <button
                      className={workTab === 'pendientes' ? 'selected' : ''}
                      onClick={() => setWorkTab('pendientes')}
                    >
                      {t('Pendientes')}{' '}
                      <span>
                        {scoped.filter((r) => r.kind === 'pendiente').length +
                          automaticIssues.length}
                      </span>
                    </button>
                    <button
                      className={workTab === 'pruebas' ? 'selected' : ''}
                      onClick={() => setWorkTab('pruebas')}
                    >
                      {t('Pruebas realizadas')} <span>{tests.length}</span>
                    </button>
                  </div>
                  {workTab === 'pendientes' ? (
                    <>
                      {automaticIssues.length > 0 && (
                        <div className="auto-issues">
                          <div className="auto-heading">
                            <Zap size={17} />
                            <strong>{t('Inconsistencias detectadas automáticamente')}</strong>
                            <span>{automaticIssues.length}</span>
                          </div>
                          {automaticIssues.map((item, i) => (
                            <div key={i} className="auto-issue">
                              <AlertCircle size={18} />
                              <div>
                                <strong>{t(item.title)}</strong>
                                <p>{item.description}</p>
                              </div>
                              <span className="location-tag">{item.site}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {scoped.filter((r) => r.kind === 'pendiente').length === 0 ? (
                        <Empty
                          icon={AlertCircle}
                          title="No hay pendientes registrados"
                          description="Agrega hallazgos, tareas por confirmar o inconsistencias detectadas en campo."
                          action={
                            <button
                              className="button button-primary"
                              onClick={() =>
                                openNew(TEMPLATES.find((t) => t.kind === 'pendiente')!)
                              }
                            >
                              <Plus size={16} />
                              {t('Registrar pendiente')}
                            </button>
                          }
                        />
                      ) : (
                        <div className="issues-grid">
                          {scoped
                            .filter((r) => r.kind === 'pendiente')
                            .map((r) => (
                              <article className="issue-card card" key={r.id}>
                                <button
                                  type="button"
                                  className="issue-open"
                                  onClick={() => setSelectedId(r.id)}
                                >
                                  <div className="issue-top">
                                    <span
                                      className={`priority priority-${(r.payload.prioridad || 'Media').toLowerCase()}`}
                                    >
                                      {t(r.payload.prioridad || 'Media')}
                                    </span>
                                    <Status value={r.verification} />
                                  </div>
                                  <h3>{r.name}</h3>
                                  <p>{r.payload.detalle || t('Sin descripción')}</p>
                                  <div className="issue-meta">
                                    <span>
                                      <MapPin size={14} />
                                      {r.site}
                                    </span>
                                    <span>
                                      <Clock3 size={14} />
                                      {r.payload.fechaLimite
                                        ? date(r.payload.fechaLimite, dateLocale)
                                        : t('Sin fecha límite')}
                                    </span>
                                  </div>
                                </button>
                                <div className="record-card-actions">
                                  <button
                                    type="button"
                                    className="delete-inline"
                                    onClick={() => requestRemoval(r)}
                                  >
                                    <Trash2 size={15} />
                                    {t('Eliminar')}
                                  </button>
                                </div>
                              </article>
                            ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="subview-actions">
                        <p>{t('Conserva el resultado y la evidencia de cada validación.')}</p>
                        <button
                          className="button button-secondary"
                          onClick={() => openNew(TEMPLATES.find((t) => t.kind === 'prueba')!)}
                        >
                          <Plus size={16} />
                          {t('Registrar prueba')}
                        </button>
                      </div>
                      {tests.length === 0 ? (
                        <Empty
                          icon={FlaskConical}
                          title="Aún no hay pruebas"
                          description="Registra conectividad, PoE, VLANs u otras validaciones realizadas."
                        />
                      ) : (
                        <div className="test-list">
                          {tests.map((r) => (
                            <div className="test-row card" key={r.id}>
                              <button
                                type="button"
                                className="test-row-main"
                                onClick={() => setSelectedId(r.id)}
                              >
                                <span
                                  className={`test-icon ${r.payload.resultado === 'Aprobada' ? 'pass' : r.payload.resultado === 'Fallida' ? 'fail' : ''}`}
                                >
                                  <FlaskConical size={20} />
                                </span>
                                <span className="test-main">
                                  <strong>{r.name}</strong>
                                  <small>
                                    {t(r.payload.tipo || 'Prueba')} · {r.site}
                                  </small>
                                </span>
                                <span className="test-result">
                                  {t(r.payload.resultado || 'Por confirmar')}
                                </span>
                                <time>{date(r.payload.fecha, dateLocale)}</time>
                                <ArrowRight size={17} />
                              </button>
                              <button
                                type="button"
                                className="delete-inline test-delete"
                                onClick={() => requestRemoval(r)}
                                aria-label={`${t('Eliminar')}: ${r.name}`}
                              >
                                <Trash2 size={15} />
                                {t('Eliminar')}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
              {view === 'reportes' && (
                <section>
                  <PageHeader
                    kicker="REPORTES"
                    title="Avance semana a semana"
                    description="Documenta lo realizado, los equipos inventariados, las pruebas y los próximos pasos."
                    action={
                      <button
                        className="button button-primary"
                        onClick={() => openNew(TEMPLATES.find((t) => t.kind === 'reporte')!)}
                      >
                        <Plus size={17} />
                        {t('Nuevo reporte')}
                      </button>
                    }
                  />
                  <div className="report-intro">
                    <FileText size={25} />
                    <div>
                      <strong>{t('Una bitácora útil para tomar decisiones')}</strong>
                      <span>
                        {t(
                          'Cada creación y edición de reporte aparece en el historial de cambios.',
                        )}
                      </span>
                    </div>
                  </div>
                  {scoped.filter((r) => r.kind === 'reporte').length === 0 ? (
                    <Empty
                      icon={FileText}
                      title="Aún no hay reportes semanales"
                      description="Crea el primero con avances, equipos inventariados, pruebas y siguientes pasos."
                      action={
                        <button
                          className="button button-primary"
                          onClick={() => openNew(TEMPLATES.find((t) => t.kind === 'reporte')!)}
                        >
                          <Plus size={16} />
                          {t('Crear reporte')}
                        </button>
                      }
                    />
                  ) : (
                    <div className="reports-grid">
                      {scoped
                        .filter((r) => r.kind === 'reporte')
                        .map((r) => (
                          <article className="report-card card" key={r.id}>
                            <div className="report-card-top">
                              <span className="report-icon">
                                <FileText size={21} />
                              </span>
                              <Status value={r.verification} />
                            </div>
                            <span className="section-kicker">
                              {r.site.toUpperCase()} · {t('SEMANA DEL')}{' '}
                              {shortDate(r.payload.semana, dateLocale).toUpperCase()}
                            </span>
                            <h3>{r.name}</h3>
                            <p>{r.payload.avances || t('Sin avances descritos.')}</p>
                            <div className="report-metrics">
                              <span>
                                <Boxes size={15} />
                                {t('Equipos')}
                              </span>
                              <span>
                                <FlaskConical size={15} />
                                {t('Pruebas')}
                              </span>
                              <span>
                                <ArrowRight size={15} />
                                {t('Próximos pasos')}
                              </span>
                            </div>
                            <div className="report-actions">
                              <button onClick={() => setSelectedId(r.id)}>
                                {t('Ver detalle')}
                              </button>
                              <button onClick={() => openPdfPreview(r)}>
                                <FileText size={15} />
                                PDF
                              </button>
                              <button onClick={() => downloadReport(r)}>
                                <ArrowDownToLine size={15} />
                                {t('Descargar')}
                              </button>
                              <button
                                type="button"
                                className="report-delete"
                                onClick={() => requestRemoval(r)}
                              >
                                <Trash2 size={15} />
                                {t('Eliminar')}
                              </button>
                            </div>
                          </article>
                        ))}
                    </div>
                  )}
                </section>
              )}
              {view === 'historial' && (
                <section>
                  <PageHeader
                    kicker="BITÁCORA"
                    title="Historial de cambios"
                    description="Consulta quién creó, actualizó o eliminó cada registro y cuándo ocurrió."
                  />
                  {visibleChanges.length === 0 ? (
                    <Empty
                      icon={Activity}
                      title="El historial está vacío"
                      description="Cada registro que crees o edites dejará una entrada aquí."
                    />
                  ) : (
                    <div className="history-card card">
                      <div className="history-head">
                        <strong>
                          {visibleChanges.length} {t('cambios recientes')}
                        </strong>
                        <span>{t('Se muestran los 500 más recientes del proyecto')}</span>
                      </div>
                      {visibleChanges.map((c) => (
                        <div className="history-item" key={c.id}>
                          <span className={`history-icon history-${c.action}`}>
                            {c.action === 'creado' ? (
                              <Plus size={17} />
                            ) : c.action === 'eliminado' ? (
                              <Trash2 size={16} />
                            ) : (
                              <Pencil size={16} />
                            )}
                          </span>
                          <div className="history-content">
                            <strong>
                              {c.name} <span>{t(c.action)}</span>
                            </strong>
                            <p>{c.description}</p>
                            <small>
                              {t(KIND_LABELS[c.kind])} · {c.site} · {c.actor}
                            </small>
                          </div>
                          <time>{date(c.occurredAt, dateLocale)}</time>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
              {view === 'plantillas' && (
                <section>
                  <PageHeader
                    kicker="PLANTILLAS"
                    title="Documenta de forma consistente"
                    description="Empieza con una ficha adaptada a cada equipo o componente de la red."
                  />
                  <div className="template-heading">
                    <h3>{t('Equipos')}</h3>
                    <span>
                      {TEMPLATES.filter((item) => item.kind === 'equipo').length} {t('plantillas')}
                    </span>
                  </div>
                  <div className="template-grid">
                    {TEMPLATES.filter((t) => t.kind === 'equipo').map((t) => (
                      <TemplateCard key={t.id} template={t} onClick={() => openNew(t)} />
                    ))}
                  </div>
                  <div className="template-heading">
                    <h3>{t('Infraestructura y seguimiento')}</h3>
                    <span>
                      {TEMPLATES.filter((item) => item.kind !== 'equipo').length} {t('plantillas')}
                    </span>
                  </div>
                  <div className="template-grid">
                    {TEMPLATES.filter((t) => t.kind !== 'equipo').map((t) => (
                      <TemplateCard key={t.id} template={t} onClick={() => openNew(t)} />
                    ))}
                  </div>
                </section>
              )}
              {(view === 'boveda' || view === 'documentacion') && exampleProject && (
                <div className="example-vault card">
                  <LockKeyhole size={26} />
                  <h2>{t('Bóveda no disponible en el ejemplo')}</h2>
                  <p>
                    {t(
                      'El proyecto de ejemplo no contiene ni guarda credenciales. Vuelve a tus datos reales para usar la bóveda segura.',
                    )}
                  </p>
                </div>
              )}
              {(view === 'boveda' || view === 'documentacion') && !exampleProject && (
                <VaultPanel
                  records={records}
                  site={site}
                  accessRecordId={accessRecordId}
                  onAccessOpened={clearAccessRequest}
                  onRequestAccess={(record) => documentAccess(record.id, record.site)}
                  mode={view === 'documentacion' ? 'equipment' : 'vault'}
                  onAddEquipment={() => setModal({ mode: 'choose' })}
                  onOpenEquipment={(record) => setSelectedId(record.id)}
                  onDeleteEquipment={(record) => requestRemoval(record)}
                />
              )}
            </>
          )}
        </main>
      </div>
      <aside className="network-aside" aria-label={t('Resumen de la red')}>
        <div className="network-aside-inner">
          <span className="network-kicker">{t('EN TIEMPO REAL')}</span>
          <h2>{t('Resumen de la red')}</h2>
          {currentNetwork && networkSummary ? (
            <>
              <div className={`network-health ${networkSummary.valid ? 'is-valid' : 'is-warning'}`}>
                <span />
                {t(networkSummary.valid ? 'Plan de red válido' : 'Revisar plan de red')}
              </div>
              {networks.length > 1 && (
                <label className="network-choice">
                  <span>{t('Red activa')}</span>
                  <select
                    value={currentNetwork.id}
                    onChange={(event) => setNetworkId(event.target.value)}
                  >
                    {networks.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.site} · {choice.subnet.cidr}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="network-subnet">
                <span>
                  {t('SUBRED ACTUAL')} · {currentNetwork.site}
                </span>
                <strong>{currentNetwork.subnet.cidr}</strong>
                <small>
                  {t('Máscara de red')} · {currentNetwork.subnet.mask}
                </small>
              </div>
              <div className="network-metrics">
                <div className="network-metric network-metric-lead">
                  <span>{t('Equipos en inventario')}</span>
                  <strong>{networkSummary.equipment}</strong>
                </div>
                <div className="network-metric">
                  <span>
                    <i className="dot-static" />
                    {t('IP fijas actuales')}
                  </span>
                  <strong>{networkSummary.staticIps}</strong>
                </div>
                <div className="network-metric">
                  <span>
                    <i className="dot-dhcp" />
                    {t('Computadoras DHCP')}
                  </span>
                  <strong>{networkSummary.dhcpComputers}</strong>
                </div>
                <div className="network-metric">
                  <span>
                    <i className="dot-gateway" />
                    {t('Puerta de enlace')}
                  </span>
                  <strong>{networkSummary.gateway}</strong>
                </div>
                <div className="network-metric">
                  <span>
                    <i className="dot-reserve" />
                    {t('Reserva de crecimiento')}
                  </span>
                  <strong>
                    {networkSummary.reserve}{' '}
                    <small>({currentNetwork.reservePercent || 20} %)</small>
                  </strong>
                </div>
                <div className="network-metric network-metric-total">
                  <span>{t('Direcciones necesarias')}</span>
                  <strong>{networkSummary.needed}</strong>
                </div>
              </div>
              <p className="network-capacity">
                {t('Capacidad utilizable')}: {networkSummary.usable} ·{' '}
                {t('Calculado con los registros de la sede')}
              </p>
              {currentNetwork.record?.kind === 'plan_red' && (
                <button
                  type="button"
                  className="network-edit"
                  onClick={() => openEdit(currentNetwork.record!)}
                >
                  <Pencil size={15} />
                  {t('Editar plan de red')}
                </button>
              )}
            </>
          ) : (
            <div className="network-empty">
              <Network size={25} />
              <strong>{t('Subred por configurar')}</strong>
              <p>
                {t('Documenta la subred y la puerta de enlace para ver un resumen actualizado.')}
              </p>
              <button
                className="button button-secondary"
                onClick={() => openNew(TEMPLATES.find((item) => item.kind === 'plan_red')!)}
              >
                <Plus size={16} />
                {t('Crear plan de red')}
              </button>
            </div>
          )}
          <div className="network-pdf">
            <span className="network-kicker">{t('DOCUMENTOS')}</span>
            <h3>{t('Documentos PDF')}</h3>
            <p>
              {t(
                'Elige toda la documentación o una ficha para revisar sus tablas antes de guardarla.',
              )}
            </p>
            <select
              aria-label={t('Seleccionar registro para PDF')}
              value={scoped.length ? pdfSelection : ''}
              onChange={(event) => setPdfRecordId(event.target.value)}
              disabled={!scoped.length}
            >
              {scoped.length ? (
                <>
                  <option value={ALL_PDF_ID}>
                    {t('Toda la documentación')} · {scoped.length} {t('registros')}
                  </option>
                  {scoped.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {t(kindTitle(item))}
                    </option>
                  ))}
                </>
              ) : (
                <option value="">{t('Sin registros')}</option>
              )}
            </select>
            <button
              type="button"
              className="button button-primary"
              disabled={!scoped.length}
              onClick={() =>
                pdfSelection === ALL_PDF_ID
                  ? setPdfPreviewId(ALL_PDF_ID)
                  : pdfRecord && openPdfPreview(pdfRecord)
              }
            >
              <FileText size={17} />
              {t(pdfSelection === ALL_PDF_ID ? 'Crear PDF completo' : 'Crear PDF')}
            </button>
            <small>{t('Las credenciales de la bóveda no se incluyen.')}</small>
          </div>
        </div>
      </aside>
      {commandOpen && (
        <div
          className="command-scrim"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCommandOpen(false);
          }}
        >
          <div
            className="command-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t('Buscar en el proyecto')}
          >
            <div className="command-input-wrap">
              <Search size={20} aria-hidden="true" />
              <input
                ref={commandInputRef}
                value={commandQuery}
                placeholder={t('Buscar equipo, IP o sección…')}
                aria-label={t('Buscar en el proyecto')}
                onChange={(event) => {
                  setCommandQuery(event.target.value);
                  setCommandActive(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setCommandActive((current) => Math.min(current + 1, commandRows.length - 1));
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setCommandActive((current) => Math.max(current - 1, 0));
                  } else if (event.key === 'Enter' && commandRows[commandActive]) {
                    event.preventDefault();
                    runCommand(commandRows[commandActive]);
                  }
                }}
              />
              <button
                className="command-close"
                type="button"
                onClick={() => setCommandOpen(false)}
                aria-label={t('Cerrar')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="command-results">
              {commandRows.length === 0 ? (
                <div className="command-empty">
                  <CircleHelp size={22} />
                  <strong>{t('Sin coincidencias')}</strong>
                  <span>{t('Prueba con otro nombre, IP o sede.')}</span>
                </div>
              ) : (
                <>
                  {commandPages.length > 0 && (
                    <div className="command-group-label">{t('Secciones')}</div>
                  )}
                  {commandPages.map((item, index) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`command-result ${commandActive === index ? 'active' : ''}`}
                      onMouseEnter={() => setCommandActive(index)}
                      onClick={() => runCommand({ type: 'page', item })}
                    >
                      <span className="command-result-icon">
                        <item.icon size={18} />
                      </span>
                      <span className="command-result-copy">
                        <strong>{t(item.title)}</strong>
                        <small>{t('Sección')}</small>
                      </span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  ))}
                  {commandRecords.length > 0 && (
                    <div className="command-group-label">{t('Registros')}</div>
                  )}
                  {commandRecords.map((item, index) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`command-result ${commandActive === commandPages.length + index ? 'active' : ''}`}
                      onMouseEnter={() => setCommandActive(commandPages.length + index)}
                      onClick={() => runCommand({ type: 'record', item })}
                    >
                      <span className="command-result-icon">
                        <Boxes size={18} />
                      </span>
                      <span className="command-result-copy">
                        <strong>{item.name}</strong>
                        <small>
                          {item.site} · {t(kindTitle(item))} · {item.location}
                        </small>
                      </span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  ))}
                </>
              )}
            </div>
            <div className="command-footer">
              <span>↑ ↓ {t('para navegar')}</span>
              <span>↵ {t('para abrir')}</span>
              <span>Esc {t('para cerrar')}</span>
            </div>
          </div>
        </div>
      )}
      {selected && (
        <DetailPanel
          record={selected}
          all={records}
          onClose={() => setSelectedId(null)}
          onEdit={() => openEdit(selected)}
          onDelete={() => requestRemoval(selected)}
          onPdf={() => openPdfPreview(selected)}
          canUseVault={!exampleProject}
          onVault={() => documentAccess(selected.id, selected.site)}
        />
      )}
      {modal?.mode === 'choose' && (
        <div
          className="modal-scrim"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div
            className="chooser modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('Seleccionar plantilla')}
          >
            <div className="modal-head">
              <div>
                <span className="section-kicker">{t('NUEVO REGISTRO')}</span>
                <h2>{t('¿Qué quieres documentar?')}</h2>
              </div>
              <button className="icon-button" onClick={() => setModal(null)} aria-label="Cerrar">
                <X size={20} />
              </button>
            </div>
            <div className="chooser-scroll">
              <div className="chooser-label">{t('EQUIPOS')}</div>
              <div className="chooser-grid">
                {TEMPLATES.filter((t) => t.kind === 'equipo').map((t) => (
                  <TemplateCard key={t.id} template={t} onClick={() => openNew(t)} />
                ))}
              </div>
              <div className="chooser-label">{t('INFRAESTRUCTURA Y SEGUIMIENTO')}</div>
              <div className="chooser-grid">
                {TEMPLATES.filter((t) => t.kind !== 'equipo').map((t) => (
                  <TemplateCard key={t.id} template={t} onClick={() => openNew(t)} />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {modal?.mode === 'form' && (
        <RecordForm
          key={modal.record?.id ?? modal.template.id}
          template={modal.template}
          record={modal.record}
          all={records}
          initialSite={site === 'Todas las sedes' ? 'Colima' : site}
          busy={busy}
          canAddAccess={!exampleProject && !modal.record && modal.template.kind === 'equipo'}
          onCancel={() => setModal(null)}
          onSave={async (value, addAccess) => {
            const savedId = await mutate(
              {
                action: modal.record ? 'update' : 'create',
                id: modal.record?.id,
                baseUpdatedAt: modal.record?.updatedAt,
                record: value,
              },
              modal.record ? 'Registro actualizado' : 'Registro creado',
            );
            if (typeof savedId !== 'string' || modal.record) return;
            if (addAccess) documentAccess(savedId, value.site);
            else if (modal.template.id === 'central_telefonica') setSelectedId(savedId);
          }}
        />
      )}
      {removal && (
        <div
          className="modal-scrim removal-scrim"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setRemoval(null);
          }}
        >
          <section
            className="removal-modal modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="removal-title"
            aria-describedby="removal-description"
          >
            <span className="removal-icon">
              <Trash2 size={23} />
            </span>
            <h2 id="removal-title">
              {t(removal.action === 'delete' ? 'Eliminar registro' : 'Desvincular teléfono')}
            </h2>
            <strong className="removal-name">{removal.record.name}</strong>
            <p id="removal-description">
              {t(
                removal.action === 'delete'
                  ? 'La ficha se eliminará. Si aparece en el diagrama, también desaparecerá de allí. Esta acción no se puede deshacer desde la aplicación.'
                  : 'Se quitará la línea entre el teléfono y la central. El teléfono seguirá en el inventario.',
              )}
            </p>
            {removal.action === 'delete' && (
              <p className="removal-note">
                {t('Otros registros vinculados no se eliminan automáticamente.')}
              </p>
            )}
            {error && (
              <p className="removal-error" role="alert">
                {t(error)}
              </p>
            )}
            <div className="removal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={() => setRemoval(null)}
              >
                {t('Cancelar')}
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={busy}
                onClick={() => void confirmRemoval()}
              >
                <Trash2 size={16} />
                {t(removal.action === 'delete' ? 'Eliminar registro' : 'Desvincular')}
              </button>
            </div>
          </section>
        </div>
      )}
      {pdfPreviewId === ALL_PDF_ID && (
        <FullDocumentationPreview
          records={scoped}
          changes={visibleChanges}
          site={site}
          currentNetwork={currentNetwork}
          onClose={() => setPdfPreviewId(null)}
        />
      )}
      {pdfPreviewRecord && (
        <PdfPreview record={pdfPreviewRecord} all={records} onClose={() => setPdfPreviewId(null)} />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {t(toast)}
        </div>
      )}
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  color,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  color: string;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="stat-card card"
      onClick={onClick}
      aria-label={`${t(label)}: ${value}`}
    >
      <span className={`stat-icon stat-${color}`}>
        <Icon size={22} />
      </span>
      <div>
        <strong>{value}</strong>
        <span>{t(label)}</span>
      </div>
      <ArrowRight className="stat-arrow" size={16} />
    </button>
  );
}
function PageHeader({
  kicker,
  title,
  description,
  action,
}: {
  kicker: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="page-header">
      <div>
        <span className="section-kicker">{t(kicker)}</span>
        <h1>{t(title)}</h1>
        <p>{t(description)}</p>
      </div>
      {action}
    </div>
  );
}
function TemplateCard({ template, onClick }: { template: Template; onClick: () => void }) {
  const { t } = useI18n();
  const Icon = iconMap[template.icon] ?? Boxes;
  return (
    <button className="template-card card" onClick={onClick}>
      <span className="template-icon">
        <Icon size={23} />
      </span>
      <strong>{t(template.title)}</strong>
      <p>{t(template.description)}</p>
      <span className="template-action">
        {t('Usar plantilla')} <ArrowRight size={15} />
      </span>
    </button>
  );
}

function TopologyDiagram({
  site,
  records,
  zoom,
  onSelect,
  onCreate,
  onCreatePort,
  onDelete,
  onDisconnectPhone,
}: {
  site: Site;
  records: RecordItem[];
  zoom: number;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onCreatePort: () => void;
  onDelete: (record: RecordItem) => void;
  onDisconnectPhone: (record: RecordItem) => void;
}) {
  const { t } = useI18n();
  const equipment = records.filter((r) => r.site === site && r.kind === 'equipo');
  const panels = records.filter((r) => r.site === site && r.kind === 'panel');
  const nodes = [...equipment, ...panels];
  const columns = [
    nodes.filter(
      (r) => r.kind === 'equipo' && ['switch', 'router', 'firewall'].includes(r.payload.tipo),
    ),
    nodes.filter(
      (r) =>
        (r.kind === 'equipo' &&
          ['servidor', 'nas', 'central_telefonica'].includes(r.payload.tipo)) ||
        r.kind === 'panel',
    ),
    nodes.filter(
      (r) =>
        r.kind === 'equipo' &&
        !['switch', 'router', 'firewall', 'servidor', 'nas', 'central_telefonica'].includes(
          r.payload.tipo,
        ),
    ),
  ];
  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((group, col) =>
    group.forEach((r, row) => positions.set(r.id, { x: 42 + col * 300, y: 104 + row * 104 })),
  );
  const height = Math.max(370, Math.max(...columns.map((c) => c.length), 1) * 104 + 154);
  const width = 900;
  const links: {
    id: string;
    from: string;
    to: string;
    type: 'troncal' | 'puerto' | 'nodo' | 'telefonia';
    name: string;
  }[] = [];
  const linkName = (record: RecordItem) => {
    const cable = records.find((item) => item.id === record.payload.cable);
    return cable ? `${record.name} · Cable ${cable.payload.codigo || cable.name}` : record.name;
  };
  for (const r of records.filter((r) => r.site === site)) {
    if (r.kind === 'troncal' && positions.has(r.payload.origen) && positions.has(r.payload.destino))
      links.push({
        id: r.id,
        from: r.payload.origen,
        to: r.payload.destino,
        type: 'troncal',
        name: linkName(r),
      });
    if (r.kind === 'puerto' && positions.has(r.payload.switch) && positions.has(r.payload.destino))
      links.push({
        id: r.id,
        from: r.payload.switch,
        to: r.payload.destino,
        type: 'puerto',
        name: linkName(r),
      });
    if (r.kind === 'nodo' && positions.has(r.payload.panel) && positions.has(r.payload.destino))
      links.push({
        id: r.id,
        from: r.payload.panel,
        to: r.payload.destino,
        type: 'nodo',
        name: r.name,
      });
    if (
      r.kind === 'equipo' &&
      r.payload.tipo === 'telefono_ip' &&
      positions.has(r.payload.centralTelefonica) &&
      positions.has(r.id)
    )
      links.push({
        id: `telefonia-${r.id}`,
        from: r.payload.centralTelefonica,
        to: r.id,
        type: 'telefonia',
        name: `${r.name} · ${t('Central telefónica vinculada')}`,
      });
  }
  const connectedIds = new Set(links.flatMap((link) => [link.from, link.to]));
  const unconnected = nodes.filter((record) => !connectedIds.has(record.id));
  const hasSwitch = equipment.some((record) => record.payload.tipo === 'switch');
  return (
    <div className="topology-card card">
      <div className="topology-card-head">
        <div>
          <span className="site-dot" />
          <h3>{site}</h3>
          <span>
            {equipment.length} {t('equipos')} · {links.length} {t('conexiones')}
          </span>
        </div>
        <span className="topology-card-tag">{t('DIAGRAMA')}</span>
      </div>
      {nodes.length > 0 && unconnected.length > 0 && (
        <div className="topology-guidance">
          <CircleHelp size={19} aria-hidden="true" />
          <div>
            <strong>
              {unconnected.length}{' '}
              {t(
                unconnected.length === 1
                  ? 'elemento sin conexión documentada'
                  : 'elementos sin conexión documentada',
              )}
            </strong>
            <p>
              {t(
                'Las líneas solo aparecen cuando registras una conexión. Para unir un AP o una computadora, documenta el switch y el puerto con el equipo conectado.',
              )}
            </p>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={hasSwitch ? onCreatePort : onCreate}
          >
            <Plus size={15} />
            {t(hasSwitch ? 'Registrar puerto de switch' : 'Agregar switch')}
          </button>
        </div>
      )}
      {nodes.length === 0 ? (
        <div className="topology-empty">
          <div className="placeholder-diagram" aria-hidden="true">
            <span>
              <Network size={22} />
            </span>
            <i />
            <span>
              <Server size={20} />
            </span>
            <i />
            <span>
              <Wifi size={20} />
            </span>
          </div>
          <h4>
            {t('Sin equipos documentados en')} {site}
          </h4>
          <p>{t('Agrega equipos y sus conexiones para construir el diagrama automáticamente.')}</p>
          <button className="button button-secondary" onClick={onCreate}>
            <Plus size={16} />
            {t('Agregar switch')}
          </button>
        </div>
      ) : (
        <div className="topology-viewport">
          <div style={{ width: width * zoom, height: height * zoom }}>
            <svg
              className="topology-svg"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
              role="img"
              aria-label={`Diagrama de red de ${site}`}
            >
              <defs>
                <pattern id={`grid-${site}`} width="24" height="24" patternUnits="userSpaceOnUse">
                  <circle cx="1" cy="1" r="1" fill="#e2e9ef" />
                </pattern>
                <marker
                  id={`arrow-${site}`}
                  markerWidth="7"
                  markerHeight="7"
                  refX="5"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0 0L6 3.5L0 7" fill="none" stroke="#6a98b5" strokeWidth="1.2" />
                </marker>
              </defs>
              <rect x="0" y="0" width={width} height={height} fill={`url(#grid-${site})`} />
              {links.map((link) => {
                const a = positions.get(link.from)!;
                const b = positions.get(link.to)!;
                const forward = b.x >= a.x;
                const x1 = forward ? a.x + 208 : a.x,
                  y1 = a.y + 34,
                  x2 = forward ? b.x : b.x + 208,
                  y2 = b.y + 34;
                const delta = x2 - x1;
                const arch = Math.abs(delta) > 320 && Math.abs(y2 - y1) < 70;
                const path = arch
                  ? `M ${x1} ${y1} C ${x1 + delta * 0.2} ${Math.min(y1, y2) - 120}, ${x2 - delta * 0.2} ${Math.min(y1, y2) - 120}, ${x2} ${y2}`
                  : `M ${x1} ${y1} C ${x1 + delta * 0.45} ${y1}, ${x2 - delta * 0.45} ${y2}, ${x2} ${y2}`;
                return (
                  <g
                    key={link.id}
                    className="topology-link"
                    onClick={() => onSelect(link.type === 'telefonia' ? link.to : link.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter')
                        onSelect(link.type === 'telefonia' ? link.to : link.id);
                    }}
                  >
                    <title>{link.name}</title>
                    <path
                      d={path}
                      fill="none"
                      stroke={
                        link.type === 'troncal'
                          ? '#327ba2'
                          : link.type === 'telefonia'
                            ? '#8b6ac7'
                            : '#8bb0c4'
                      }
                      strokeWidth={link.type === 'troncal' ? 2.5 : 1.8}
                      strokeDasharray={link.type === 'troncal' ? undefined : '6 5'}
                      markerEnd={`url(#arrow-${site})`}
                    />
                    <path d={path} fill="none" stroke="transparent" strokeWidth="18" />
                  </g>
                );
              })}
              {nodes.map((r) => {
                const pos = positions.get(r.id)!;
                return (
                  <g
                    key={r.id}
                    className="topology-node"
                    onClick={() => onSelect(r.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSelect(r.id);
                    }}
                  >
                    <title>
                      {r.name} · {kindTitle(r)} · {VERIFICATION_LABELS[r.verification]}
                      {r.kind === 'equipo' ? ` · ${equipmentUsage(r)}` : ''}
                    </title>
                    <rect
                      x={pos.x}
                      y={pos.y}
                      width="208"
                      height="68"
                      rx="14"
                      fill={
                        r.kind === 'equipo' && equipmentUsage(r) === 'No utilizado'
                          ? '#f3f6f7'
                          : '#fff'
                      }
                      stroke={
                        r.kind === 'equipo' && equipmentUsage(r) === 'Inactivo'
                          ? '#e6c498'
                          : r.verification === 'verificado'
                            ? '#a9d6c8'
                            : '#dbe4e9'
                      }
                      strokeWidth="1.5"
                    />
                    <rect
                      x={pos.x + 11}
                      y={pos.y + 11}
                      width="46"
                      height="46"
                      rx="11"
                      fill="#e8f2f5"
                    />
                    <text
                      x={pos.x + 34}
                      y={pos.y + 40}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill="#245871"
                    >
                      {r.kind === 'panel' ? 'PP' : (equipmentCode[r.payload.tipo] ?? 'EQ')}
                    </text>
                    <text
                      x={pos.x + 69}
                      y={pos.y + 28}
                      fontSize="12"
                      fontWeight="700"
                      fill="#20343e"
                    >
                      {r.name.length > 18 ? `${r.name.slice(0, 17)}…` : r.name}
                    </text>
                    <text x={pos.x + 69} y={pos.y + 47} fontSize="10.5" fill="#758996">
                      {kindTitle(r)}
                    </text>
                    <circle
                      cx={pos.x + 192}
                      cy={pos.y + 15}
                      r="5"
                      fill={
                        r.verification === 'verificado'
                          ? '#35ac82'
                          : r.verification === 'pendiente'
                            ? '#e8a24e'
                            : '#aebbc4'
                      }
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
      {nodes.length > 0 && (
        <details className="topology-manage">
          <summary>
            <Layers size={17} />
            {t('Administrar elementos del diagrama')}
            <ChevronDown size={16} className="topology-manage-chevron" />
          </summary>
          <div className="topology-manage-content">
            <p>
              {t(
                'Puedes eliminar una ficha o una conexión registrada. La línea de telefonía se desvincula sin borrar el teléfono.',
              )}
            </p>
            <strong>{t('Equipos y elementos')}</strong>
            <div className="topology-manage-list">
              {nodes.map((record) => (
                <div className="topology-manage-row" key={record.id}>
                  <button
                    type="button"
                    className="topology-manage-name"
                    onClick={() => onSelect(record.id)}
                  >
                    {record.name}
                  </button>
                  <span>{t(kindTitle(record))}</span>
                  <button type="button" className="delete-inline" onClick={() => onDelete(record)}>
                    <Trash2 size={15} />
                    {t('Eliminar')}
                  </button>
                </div>
              ))}
            </div>
            {links.length > 0 && (
              <>
                <strong>{t('Conexiones documentadas')}</strong>
                <div className="topology-manage-list">
                  {links.map((link) => {
                    const record = records.find(
                      (item) => item.id === (link.type === 'telefonia' ? link.to : link.id),
                    );
                    if (!record) return null;
                    return (
                      <div className="topology-manage-row" key={link.id}>
                        <button
                          type="button"
                          className="topology-manage-name"
                          onClick={() => onSelect(record.id)}
                        >
                          {link.name}
                        </button>
                        <span>
                          {t(
                            link.type === 'telefonia'
                              ? 'Telefonía IP'
                              : link.type === 'puerto'
                                ? 'Puerto de switch'
                                : link.type === 'nodo'
                                  ? 'Nodo'
                                  : 'Enlace troncal',
                          )}
                        </span>
                        <button
                          type="button"
                          className="delete-inline"
                          onClick={() =>
                            link.type === 'telefonia' ? onDisconnectPhone(record) : onDelete(record)
                          }
                        >
                          <Trash2 size={15} />
                          {t(link.type === 'telefonia' ? 'Desvincular' : 'Eliminar')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </details>
      )}
      {(panels.length > 0 ||
        records.some(
          (r) =>
            r.site === site &&
            (r.kind === 'rack' || r.kind === 'cable' || r.kind === 'componente_telefono'),
        )) && (
        <div className="physical-strip">
          <strong>{t('Infraestructura física y cableado')}</strong>
          <div>
            {records
              .filter(
                (r) =>
                  r.site === site &&
                  (r.kind === 'rack' ||
                    r.kind === 'panel' ||
                    r.kind === 'cable' ||
                    r.kind === 'componente_telefono'),
              )
              .map((r) => (
                <button key={r.id} onClick={() => onSelect(r.id)}>
                  {r.kind === 'rack' ? (
                    <PanelTop size={15} />
                  ) : r.kind === 'cable' ? (
                    <Cable size={15} />
                  ) : r.kind === 'componente_telefono' ? (
                    <Headphones size={15} />
                  ) : (
                    <Grid2X2 size={15} />
                  )}{' '}
                  {r.name}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PdfSheetTable({ groups }: { groups: SheetGroup[] }) {
  const { t } = useI18n();
  return (
    <table className="pdf-sheet-table">
      <thead>
        <tr>
          <th scope="col">{t('Campo')}</th>
          <th scope="col">{t('Información')}</th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.title}>
          <tr className="pdf-sheet-section">
            <th scope="colgroup" colSpan={2}>
              {group.title}
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function FullDocumentationPreview({
  records,
  changes,
  site,
  currentNetwork,
  onClose,
}: {
  records: RecordItem[];
  changes: ChangeItem[];
  site: SiteFilter;
  currentNetwork?: NetworkChoice;
  onClose: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const overview = documentationOverview(records);
  const kindOrder: Kind[] = [...inventoryKinds, 'pendiente', 'prueba', 'reporte'];
  const sortedRecords = [...records].sort(
    (a, b) =>
      SITES.indexOf(a.site) - SITES.indexOf(b.site) ||
      kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
      a.name.localeCompare(b.name, dateLocale),
  );
  const sortedChanges = [...changes].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const scope = site === 'Todas las sedes' ? t('Todas las sedes') : site;
  const totals = [
    [t('Alcance'), scope],
    [t('Registros documentados'), overview.totalRecords],
    [t('Registros de inventario'), overview.inventoryRecords],
    [t('Equipos inventariados'), overview.equipment],
    [t('Computadoras y laptops'), overview.computers],
    [t('Direcciones IP documentadas'), overview.ipAddresses],
    [t('Fichas de dirección IP'), overview.ipRecords],
    [t('Pendientes documentados'), overview.pending],
    [t('Pruebas registradas'), overview.tests],
    [t('Reportes semanales'), overview.reports],
    [t('Cambios en el historial'), sortedChanges.length],
  ] as const;

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${t('Documentación completa de red')} · ${scope}`;
    return () => {
      document.title = previousTitle;
    };
  }, [scope, t]);

  return (
    <div
      className="pdf-preview-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="pdf-preview-modal pdf-full-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-preview-title"
      >
        <div className="pdf-preview-toolbar">
          <div>
            <span className="section-kicker">{t('VISTA PREVIA DEL DOCUMENTO')}</span>
            <h2 id="pdf-preview-title">{t('Documentación completa de red')}</h2>
            <p>{t('Revisa la información. El archivo solo se guarda cuando tú lo elijas.')}</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label={t('Cerrar')}>
            <X size={20} />
          </button>
        </div>
        <div className="pdf-preview-scroll">
          <div className="pdf-preview-document pdf-full-document">
            <header className="pdf-sheet-header">
              <span>{t('DOCUMENTACIÓN DE RED')}</span>
              <h1>{t('Documentación completa de red')}</h1>
              <p>
                {scope} · {overview.totalRecords} {t('registros')}
              </p>
            </header>

            <section className="pdf-report-section">
              <h2>{t('Resumen general')}</h2>
              <table className="pdf-sheet-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Indicador')}</th>
                    <th scope="col">{t('Total o valor')}</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.map(([label, value]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <td>{value}</td>
                    </tr>
                  ))}
                  {currentNetwork && (
                    <>
                      <tr>
                        <th scope="row">{t('Subred seleccionada')}</th>
                        <td>
                          {currentNetwork.site} · {currentNetwork.subnet.cidr}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">{t('Máscara de red')}</th>
                        <td>{currentNetwork.subnet.mask}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </section>

            <section className="pdf-report-section">
              <h2>{t('Subredes documentadas')}</h2>
              {overview.networks.length ? (
                overview.networks.map(({ choice, summary }) => (
                  <div className="pdf-network-section" key={choice.id}>
                    <h3>
                      {choice.site} · {choice.subnet.cidr}
                    </h3>
                    <table className="pdf-sheet-table">
                      <thead>
                        <tr>
                          <th scope="col">{t('Campo')}</th>
                          <th scope="col">{t('Información')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          [t('Subred actual'), choice.subnet.cidr],
                          [t('Máscara de red'), choice.subnet.mask],
                          [t('Puerta de enlace'), choice.gateway || t('Por confirmar')],
                          [t('Equipos en inventario'), summary.equipment],
                          [t('IP fijas actuales'), summary.staticIps],
                          [t('Computadoras DHCP'), summary.dhcpComputers],
                          [
                            t('Reserva de crecimiento'),
                            `${summary.reserve} (${choice.reservePercent} %)`,
                          ],
                          [t('Direcciones necesarias'), summary.needed],
                          [t('Capacidad utilizable'), summary.usable],
                          [
                            t('Estado del plan'),
                            t(summary.valid ? 'Plan de red válido' : 'Revisar plan de red'),
                          ],
                        ].map(([label, value]) => (
                          <tr key={label}>
                            <th scope="row">{label}</th>
                            <td>{value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              ) : (
                <p>{t('No hay una subred documentada para este alcance.')}</p>
              )}
            </section>

            <section className="pdf-report-section">
              <h2>{t('Índice de registros')}</h2>
              <table className="pdf-index-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Nombre del registro')}</th>
                    <th scope="col">{t('Tipo de registro')}</th>
                    <th scope="col">{t('Sede')}</th>
                    <th scope="col">{t('Verificación')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRecords.map((record) => (
                    <tr key={record.id}>
                      <th scope="row">{record.name}</th>
                      <td>{t(kindTitle(record))}</td>
                      <td>{record.site}</td>
                      <td>{t(VERIFICATION_LABELS[record.verification])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="pdf-report-section">
              <h2>{t('Fichas completas')}</h2>
              {sortedRecords.map((record) => (
                <article className="pdf-record-section" key={record.id}>
                  <div className="pdf-record-heading">
                    <span>
                      {record.site} · {t(kindTitle(record))}
                    </span>
                    <h3>{record.name}</h3>
                  </div>
                  <PdfSheetTable groups={recordSheetGroups(record, records, t, dateLocale)} />
                </article>
              ))}
            </section>

            <section className="pdf-report-section">
              <h2>{t('Historial de cambios')}</h2>
              {sortedChanges.length ? (
                <table className="pdf-index-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('Fecha')}</th>
                      <th scope="col">{t('Acción')}</th>
                      <th scope="col">{t('Registro')}</th>
                      <th scope="col">{t('Descripción')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedChanges.map((change) => (
                      <tr key={change.id}>
                        <td>{date(change.occurredAt, dateLocale)}</td>
                        <td>{t(change.action)}</td>
                        <th scope="row">{change.name}</th>
                        <td>{change.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>{t('Sin cambios registrados.')}</p>
              )}
            </section>
            <p className="pdf-sheet-footer">
              {t(
                'Documento generado desde los registros del proyecto. Sin credenciales de la bóveda.',
              )}
            </p>
          </div>
        </div>
        <div className="pdf-preview-actions">
          <span>
            {t('En el diálogo del navegador, elige Guardar como PDF y la carpeta de destino.')}
          </span>
          <div>
            <button className="button button-secondary" type="button" onClick={onClose}>
              {t('Cerrar')}
            </button>
            <button className="button button-primary" type="button" onClick={() => window.print()}>
              <FileText size={17} />
              {t('Guardar como PDF o imprimir')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function PdfPreview({
  record,
  all,
  onClose,
}: {
  record: RecordItem;
  all: RecordItem[];
  onClose: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const groups = recordSheetGroups(record, all, t, dateLocale);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${record.name} · ${t('Ficha de registro')}`;
    return () => {
      document.title = previousTitle;
    };
  }, [record.name, t]);

  return (
    <div
      className="pdf-preview-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="pdf-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-preview-title"
      >
        <div className="pdf-preview-toolbar">
          <div>
            <span className="section-kicker">{t('VISTA PREVIA DEL DOCUMENTO')}</span>
            <h2 id="pdf-preview-title">{t('Ficha en tabla')}</h2>
            <p>{t('Revisa la información. El archivo solo se guarda cuando tú lo elijas.')}</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label={t('Cerrar')}>
            <X size={20} />
          </button>
        </div>
        <div className="pdf-preview-scroll">
          <div className="pdf-preview-document">
            <header className="pdf-sheet-header">
              <span>{t('DOCUMENTACIÓN DE RED')}</span>
              <h1>{record.name}</h1>
              <p>
                {record.site} · {t('Ficha de registro')}
              </p>
            </header>
            <PdfSheetTable groups={groups} />
            <p className="pdf-sheet-footer">
              {t('Ficha técnica generada desde el inventario. Sin credenciales de la bóveda.')}
            </p>
          </div>
        </div>
        <div className="pdf-preview-actions">
          <span>
            {t('En el diálogo del navegador, elige Guardar como PDF y la carpeta de destino.')}
          </span>
          <div>
            <button className="button button-secondary" type="button" onClick={onClose}>
              {t('Cerrar')}
            </button>
            <button className="button button-primary" type="button" onClick={() => window.print()}>
              <FileText size={17} />
              {t('Guardar como PDF o imprimir')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function DetailPanel({
  record,
  all,
  onClose,
  onEdit,
  onDelete,
  onPdf,
  canUseVault,
  onVault,
}: {
  record: RecordItem;
  all: RecordItem[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onPdf: () => void;
  canUseVault: boolean;
  onVault: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const template = templateFor(record);
  const resolve = (id: string) =>
    all.find((r) => r.id === id)?.name ?? t('Referencia no encontrada');
  return (
    <div
      className="drawer-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('Detalle de') + ' ' + record.name}
      >
        <div className="drawer-head">
          <span>{t('DETALLE DEL REGISTRO')}</span>
          <div className="drawer-head-actions">
            <button type="button" className="drawer-head-delete" onClick={onDelete}>
              <Trash2 size={15} />
              {t('Eliminar')}
            </button>
            <button className="icon-button" onClick={onClose} aria-label={t('Cerrar')}>
              <X size={20} />
            </button>
          </div>
        </div>
        <div className="drawer-content">
          <span className="drawer-icon">{createElement(getIcon(record), { size: 27 })}</span>
          <h2>{record.name}</h2>
          <p>
            {t(kindTitle(record))} · {record.site}
          </p>
          <div className="drawer-statuses">
            <Status value={record.verification} />
            {(record.kind === 'equipo' || record.kind === 'componente_telefono') && (
              <UsageStatus value={equipmentUsage(record)} />
            )}
          </div>
          <div className="drawer-section">
            <h3>{t('Información general')}</h3>
            <dl>
              <div>
                <dt>{t('Sede')}</dt>
                <dd>{record.site}</dd>
              </div>
              <div>
                <dt>{t('Ubicación')}</dt>
                <dd>{record.location || t('Por confirmar')}</dd>
              </div>
              <div>
                <dt>{t('Creado')}</dt>
                <dd>{date(record.createdAt, dateLocale)}</dd>
              </div>
              <div>
                <dt>{t('Actualizado')}</dt>
                <dd>{date(record.updatedAt, dateLocale)}</dd>
              </div>
            </dl>
          </div>
          <div className="drawer-section">
            <h3>{t('Datos documentados')}</h3>
            <dl>
              {template.fields.map((f) => (
                <div key={f.key}>
                  <dt>{t(f.label)}</dt>
                  <dd className={f.type === 'textarea' ? 'multiline' : ''}>
                    {record.payload[f.key]
                      ? f.type === 'record'
                        ? resolve(record.payload[f.key])
                        : f.type === 'select'
                          ? t(record.payload[f.key])
                          : record.payload[f.key]
                      : t('Por confirmar')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {record.kind === 'equipo' && record.payload.tipo === 'telefono_ip' && (
            <div className="drawer-section">
              <h3>{t('Componentes conectados')}</h3>
              <div className="phone-components">
                {all.filter(
                  (item) =>
                    item.kind === 'componente_telefono' && item.payload.telefono === record.id,
                ).length ? (
                  all
                    .filter(
                      (item) =>
                        item.kind === 'componente_telefono' && item.payload.telefono === record.id,
                    )
                    .map((item) => (
                      <div className="phone-component" key={item.id}>
                        <Headphones size={17} />
                        <span>
                          <strong>{item.name}</strong>
                          <small>
                            {t(item.payload.tipo || 'Componente de teléfono IP')} ·{' '}
                            {t(equipmentUsage(item))}
                          </small>
                        </span>
                      </div>
                    ))
                ) : (
                  <p className="phone-components-empty">
                    {t('Todavía no hay componentes vinculados a este teléfono.')}
                  </p>
                )}
              </div>
            </div>
          )}
          {record.kind === 'equipo' && record.payload.tipo === 'central_telefonica' && (
            <div className="drawer-section">
              <h3>{t('Teléfonos IP vinculados')}</h3>
              <div className="phone-components">
                {all.filter(
                  (item) =>
                    item.kind === 'equipo' &&
                    item.payload.tipo === 'telefono_ip' &&
                    item.payload.centralTelefonica === record.id,
                ).length ? (
                  all
                    .filter(
                      (item) =>
                        item.kind === 'equipo' &&
                        item.payload.tipo === 'telefono_ip' &&
                        item.payload.centralTelefonica === record.id,
                    )
                    .map((item) => (
                      <div className="phone-component" key={item.id}>
                        <Phone size={17} />
                        <span>
                          <strong>{item.name}</strong>
                          <small>
                            {t('Extensión')}: {item.payload.extension || t('Por confirmar')} ·{' '}
                            {t(equipmentUsage(item))}
                          </small>
                        </span>
                      </div>
                    ))
                ) : (
                  <p className="phone-components-empty">
                    {t('Todavía no hay teléfonos vinculados a esta central.')}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="drawer-footer">
          {canUseVault && record.kind === 'equipo' && (
            <button className="button button-secondary" onClick={onVault}>
              <LockKeyhole size={16} />
              {t('Documentar accesos')}
            </button>
          )}
          <button className="button button-secondary" onClick={onPdf}>
            <FileText size={16} />
            {t('Crear PDF')}
          </button>
          <button className="button button-primary" onClick={onEdit}>
            <Pencil size={16} />
            {t('Editar registro')}
          </button>
          <button className="button button-danger" onClick={onDelete}>
            <Trash2 size={16} />
            {t('Eliminar')}
          </button>
        </div>
      </aside>
    </div>
  );
}

function RecordForm({
  template,
  record,
  all,
  initialSite,
  busy,
  canAddAccess,
  onCancel,
  onSave,
}: {
  template: Template;
  record?: RecordItem;
  all: RecordItem[];
  initialSite: Site;
  busy: boolean;
  canAddAccess: boolean;
  onCancel: () => void;
  onSave: (
    value: Omit<RecordItem, 'id' | 'createdAt' | 'updatedAt'>,
    addAccess: boolean,
  ) => Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(record?.name ?? '');
  const [addAccess, setAddAccess] = useState(false);
  const [site, setSite] = useState<Site>(record?.site ?? initialSite);
  const [location, setLocation] = useState(record?.location ?? '');
  const [verification, setVerification] = useState<Verification>(
    record?.verification ?? 'por_confirmar',
  );
  const [payload, setPayload] = useState<Record<string, string>>(() => {
    const initial =
      record?.payload ??
      (template.kind === 'equipo'
        ? { tipo: template.id }
        : template.kind === 'reporte'
          ? { semana: weekStart() }
          : template.kind === 'pendiente'
            ? { tipo: 'Pendiente', prioridad: 'Media' }
            : {});
    return template.kind === 'equipo' || template.kind === 'componente_telefono'
      ? { estadoUso: 'Por confirmar', ...initial }
      : initial;
  });
  const setField = (key: string, value: string) => setPayload((p) => ({ ...p, [key]: value }));
  function fillWeeklyDraft() {
    const start = payload.semana || weekStart();
    const end = new Date(`${start}T00:00:00`);
    end.setDate(end.getDate() + 7);
    const inWeek = (r: RecordItem) =>
      r.site === site && r.createdAt >= `${start}T00:00:00` && new Date(r.createdAt) < end;
    const equipment = all.filter(
      (r) => (r.kind === 'equipo' || r.kind === 'componente_telefono') && inWeek(r),
    );
    const cables = all.filter((r) => r.kind === 'cable' && inWeek(r));
    const tests = all.filter((r) => r.kind === 'prueba' && inWeek(r));
    setPayload((p) => ({
      ...p,
      avances: `Se ${equipment.length === 1 ? 'documentó' : 'documentaron'} ${equipment.length} ${equipment.length === 1 ? 'equipo' : 'equipos'} y se ${tests.length === 1 ? 'registró' : 'registraron'} ${tests.length} ${tests.length === 1 ? 'prueba' : 'pruebas'} durante la semana.${cables.length ? ` Se documentaron ${cables.length} etiquetas de cable.` : ''}`,
      equipos: equipment.length
        ? equipment.map((r) => `• ${r.name} (${kindTitle(r)}; ${equipmentUsage(r)})`).join('\n')
        : 'No se registraron equipos nuevos.',
      pruebas: tests.length
        ? tests.map((r) => `• ${r.name}: ${r.payload.resultado || 'por confirmar'}`).join('\n')
        : 'No se registraron pruebas nuevas.',
    }));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    await onSave(
      { kind: template.kind, name, site, location, verification, payload },
      canAddAccess && addAccess,
    );
  }
  return (
    <div
      className="modal-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="form-modal modal"
        role="dialog"
        aria-modal="true"
        aria-label={
          record
            ? `${t('Editar registro')}: ${record.name}`
            : `${t('Crear registro')}: ${t(template.title)}`
        }
      >
        <form onSubmit={(e) => void submit(e)}>
          <div className="modal-head">
            <div>
              <span className="section-kicker">
                {t(record ? 'EDITAR REGISTRO' : 'NUEVO REGISTRO')} ·{' '}
                {t(template.title).toUpperCase()}
              </span>
              <h2>
                {record ? t('Actualizar información') : `${t('Documentar')} ${t(template.title)}`}
              </h2>
              <p>{t(template.description)}</p>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={onCancel}
              aria-label={t('Cerrar')}
            >
              <X size={20} />
            </button>
          </div>
          <div className="form-scroll">
            {canAddAccess ? (
              <label className="form-tip equipment-access-option">
                <input
                  type="checkbox"
                  checked={addAccess}
                  onChange={(event) => setAddAccess(event.target.checked)}
                  disabled={busy}
                />
                <span>
                  <strong>{t('Agregar usuario y contraseña')}</strong>
                  <span>
                    {t(
                      'Después de guardar el equipo, podrás registrar su acceso en la bóveda cifrada.',
                    )}
                  </span>
                </span>
              </label>
            ) : (
              <div className="form-tip">
                <ShieldCheck size={17} />
                <span>
                  {t(
                    template.id === 'central_telefonica'
                      ? 'Guarda la ficha de la central y después abre sus credenciales desde el detalle. Usuarios y contraseñas van solo en la bóveda cifrada.'
                      : 'Registra datos técnicos y de ubicación. Guarda usuarios y contraseñas solo en la bóveda cifrada.',
                  )}
                </span>
              </div>
            )}
            <div className="form-section-title">{t('Identificación')}</div>
            <div className="form-grid">
              <label className="field span-2">
                <span>
                  {t('Nombre o identificador')} <em>*</em>
                </span>
                <input
                  autoFocus
                  required
                  minLength={2}
                  maxLength={160}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    template.kind === 'equipo'
                      ? `${t('Ej.')} ${t(template.title)} COL-01`
                      : template.kind === 'cable'
                        ? `${t('Ej.')} CBL-COL-001`
                        : template.kind === 'reporte'
                          ? t('Ej. Avance semanal de red')
                          : t('Ej. Identificador del registro')
                  }
                />
              </label>
              <label className="field">
                <span>
                  {t('Sede')} <em>*</em>
                </span>
                <select value={site} onChange={(e) => setSite(e.target.value as Site)}>
                  {SITES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t('Ubicación específica')}</span>
                <input
                  maxLength={160}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t('Edificio, piso, sala…')}
                />
              </label>
              <label className="field span-2">
                <span>
                  {t('Estado de verificación')} <em>*</em>
                </span>
                <select
                  value={verification}
                  onChange={(e) => setVerification(e.target.value as Verification)}
                >
                  <option value="por_confirmar">{t('Por confirmar')}</option>
                  <option value="pendiente">{t('Pendiente')}</option>
                  <option value="verificado">{t('Verificado')}</option>
                </select>
              </label>
            </div>
            <div className="form-section-title">
              {t(template.kind === 'reporte' ? 'Contenido del reporte' : 'Datos técnicos')}
            </div>
            {template.kind === 'reporte' && (
              <button type="button" className="draft-button" onClick={fillWeeklyDraft}>
                <Zap size={16} />
                {t('Rellenar borrador con registros de esta semana')}
              </button>
            )}
            <div className="form-grid">
              {template.fields.map((field) => {
                const value = payload[field.key] ?? '';
                const options =
                  field.type === 'record'
                    ? all
                        .filter(
                          (r) =>
                            r.kind === field.recordKind &&
                            (field.key === 'switch'
                              ? r.payload.tipo === 'switch'
                              : field.key === 'telefono'
                                ? r.payload.tipo === 'telefono_ip'
                                : field.key === 'computadora'
                                  ? r.payload.tipo === 'computadora' || r.payload.tipo === 'laptop'
                                  : field.key === 'centralTelefonica'
                                    ? r.payload.tipo === 'central_telefonica'
                                    : field.key === 'servidor'
                                      ? r.payload.tipo === 'servidor'
                                      : field.key === 'ups'
                                        ? r.payload.tipo === 'ups'
                                        : true),
                        )
                        .filter(
                          (r) =>
                            field.key === 'origen' || field.key === 'destino' || r.site === site,
                        )
                    : [];
                return (
                  <Fragment key={field.key}>
                    {field.section && <div className="field-group-title">{t(field.section)}</div>}
                    <label className={`field ${field.type === 'textarea' ? 'span-2' : ''}`}>
                      <span>
                        {t(field.label)} {field.required && <em>*</em>}
                      </span>
                      {field.type === 'textarea' ? (
                        <textarea
                          required={field.required}
                          maxLength={4000}
                          rows={4}
                          value={value}
                          onChange={(e) => setField(field.key, e.target.value)}
                          placeholder={t(field.placeholder || 'Escribe aquí…')}
                        />
                      ) : field.type === 'select' ? (
                        <select
                          required={field.required}
                          value={value}
                          onChange={(e) => setField(field.key, e.target.value)}
                        >
                          <option value="">{t('Seleccionar…')}</option>
                          {field.options?.map((o) => (
                            <option key={o} value={o}>
                              {t(o)}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'record' ? (
                        <select
                          required={field.required}
                          value={value}
                          onChange={(e) => setField(field.key, e.target.value)}
                        >
                          <option value="">{t('Seleccionar registro…')}</option>
                          {options.map((r) => (
                            <option value={r.id} key={r.id}>
                              {r.name} · {r.site}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          required={field.required}
                          type={
                            field.type === 'number'
                              ? 'number'
                              : field.type === 'date'
                                ? 'date'
                                : 'text'
                          }
                          min={field.type === 'number' ? '0' : undefined}
                          maxLength={4000}
                          value={value}
                          onChange={(e) => setField(field.key, e.target.value)}
                          placeholder={field.placeholder || ''}
                        />
                      )}
                    </label>
                  </Fragment>
                );
              })}
            </div>
          </div>
          <div className="form-footer">
            <button type="button" className="button button-secondary" onClick={onCancel}>
              {t('Cancelar')}
            </button>
            <button className="button button-primary" type="submit" disabled={busy}>
              {busy ? <span className="spinner small" /> : <Check size={16} />}{' '}
              {t(
                busy
                  ? 'Guardando…'
                  : record
                    ? 'Guardar cambios'
                    : canAddAccess && addAccess
                      ? 'Crear equipo y añadir acceso'
                      : 'Crear registro',
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
