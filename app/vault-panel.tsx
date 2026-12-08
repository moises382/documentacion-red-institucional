'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  Check,
  Clock3,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from './i18n';
import {
  EQUIPMENT_LABELS,
  SITES,
  VERIFICATION_LABELS,
  type RecordItem,
  type Site,
} from '@/lib/models';
import { recordSheetGroups } from '@/lib/record-sheet';
import {
  createVault,
  decryptVault,
  encryptVaultDocument,
  makeVaultBackup,
  parseVaultBackup,
  vaultEvent,
  type StoredVault,
  type VaultDocument,
  type VaultEntry,
} from '@/lib/vault';

type Draft = Omit<VaultEntry, 'id' | 'updatedAt'>;
const categories = [
  'Administración web',
  'Administración de central',
  'Troncal SIP',
  'Cuenta SIP',
  'Aprovisionamiento',
  'Acceso SSH',
  'Otro acceso',
];
function blankDraft(site: Site, linkedRecordId = ''): Draft {
  return {
    title: '',
    site,
    linkedRecordId,
    category: categories[0],
    username: '',
    password: '',
    address: '',
    notes: '',
  };
}
function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}
export default function VaultPanel({
  records,
  site,
  accessRecordId,
  onAccessOpened,
  onRequestAccess,
  mode = 'vault',
  onAddEquipment,
  onOpenEquipment,
  onDeleteEquipment,
}: {
  records: RecordItem[];
  site: Site | 'Todas las sedes';
  accessRecordId: string;
  onAccessOpened: () => void;
  onRequestAccess: (record: RecordItem) => void;
  mode?: 'vault' | 'equipment';
  onAddEquipment?: () => void;
  onOpenEquipment?: (record: RecordItem) => void;
  onDeleteEquipment?: (record: RecordItem) => void;
}) {
  const { t, dateLocale } = useI18n();
  const [stored, setStored] = useState<StoredVault | null>(null);
  const [document, setDocument] = useState<VaultDocument | null>(null);
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [backupPhrase, setBackupPhrase] = useState('');
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() =>
    blankDraft(site === 'Todas las sedes' ? 'Colima' : site),
  );
  const [showPassword, setShowPassword] = useState(false);
  const [revealedIds, setRevealedIds] = useState<string[]>([]);
  const [equipmentSearch, setEquipmentSearch] = useState('');
  const [pdfOpen, setPdfOpen] = useState(false);
  const [includeCredentials, setIncludeCredentials] = useState(false);
  const [lastActivity, setLastActivity] = useState(0);

  useEffect(() => {
    setRevealedIds([]);
    setPdfOpen(false);
    setIncludeCredentials(false);
  }, [mode]);

  const load = useCallback(async () => {
    const response = await fetch('/api/vault', { cache: 'no-store' });
    const result = (await response.json()) as { vault?: StoredVault | null; error?: string };
    if (!response.ok) throw new Error(result.error ?? 'No se pudo cargar la bóveda.');
    setStored(result.vault ?? null);
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void load()
        .catch((cause) => {
          if (active) setError(message(cause, 'No se pudo cargar la bóveda.'));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    });
    return () => {
      active = false;
    };
  }, [load]);
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(
      () => {
        setKey(null);
        setDocument(null);
        setDraft(blankDraft('Colima'));
        setFormOpen(false);
        setRevealedIds([]);
        setPdfOpen(false);
        setIncludeCredentials(false);
        setNotice('La bóveda se bloqueó tras 10 minutos sin actividad.');
      },
      10 * 60 * 1000,
    );
    return () => clearTimeout(timer);
  }, [key, lastActivity]);
  function lock() {
    setKey(null);
    setDocument(null);
    setDraft(blankDraft('Colima'));
    setEditingId(null);
    setFormOpen(false);
    setPassphrase('');
    setBackupPhrase('');
    setShowPassword(false);
    setRevealedIds([]);
    setPdfOpen(false);
    setIncludeCredentials(false);
    setNotice('Bóveda bloqueada.');
  }
  async function writeVault(
    action: 'initialize' | 'save',
    envelope: StoredVault['envelope'],
    baseRevision?: string,
  ): Promise<StoredVault> {
    const response = await fetch('/api/vault', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, envelope, baseRevision }),
    });
    const result = (await response.json()) as { vault?: StoredVault; error?: string };
    if (!response.ok || !result.vault)
      throw new Error(result.error ?? 'No se pudo guardar la bóveda.');
    return result.vault;
  }
  async function initialize(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (passphrase !== confirmation) {
      setError('Las frases maestras no coinciden.');
      return;
    }
    setBusy(true);
    try {
      const created = await createVault(passphrase);
      const saved = await writeVault('initialize', created.envelope);
      setStored(saved);
      setKey(created.key);
      setDocument(created.document);
      setPassphrase('');
      setConfirmation('');
      setLastActivity(Date.now());
      setNotice('Bóveda creada. Descarga un respaldo cifrado.');
    } catch (cause) {
      setError(message(cause, 'No se pudo crear la bóveda.'));
    } finally {
      setBusy(false);
    }
  }
  async function unlock(event: FormEvent) {
    event.preventDefault();
    if (!stored) return;
    setError('');
    setBusy(true);
    try {
      const opened = await decryptVault(stored.envelope, passphrase);
      setKey(opened.key);
      setDocument(opened.document);
      setPassphrase('');
      setLastActivity(Date.now());
      setNotice('');
    } catch (cause) {
      setError(message(cause, 'No se pudo abrir la bóveda.'));
    } finally {
      setBusy(false);
    }
  }
  async function saveDocument(next: VaultDocument) {
    if (!key || !stored) throw new Error('Desbloquea la bóveda primero.');
    const envelope = await encryptVaultDocument(
      next,
      key,
      stored.envelope.salt,
      stored.envelope.iterations,
    );
    const saved = await writeVault('save', envelope, stored.revision);
    setStored(saved);
    setDocument(next);
    setLastActivity(Date.now());
  }
  function openNew() {
    setDraft(blankDraft(site === 'Todas las sedes' ? 'Colima' : site));
    setEditingId(null);
    setShowPassword(false);
    setFormOpen(true);
    setError('');
  }
  const openNewFor = useCallback((record: RecordItem) => {
    setDraft({
      ...blankDraft(record.site, record.id),
      category:
        record.payload.tipo === 'central_telefonica' ? 'Administración de central' : categories[0],
    });
    setEditingId(null);
    setShowPassword(false);
    setFormOpen(true);
    setError('');
  }, []);
  const requestedEquipment = records.find(
    (record) => record.kind === 'equipo' && record.id === accessRecordId,
  );
  useEffect(() => {
    if (!requestedEquipment || loading) return;
    if (document && key) {
      openNewFor(requestedEquipment);
      onAccessOpened();
      return;
    }
    window.document.getElementById('vault-passphrase')?.focus();
  }, [document, key, loading, onAccessOpened, openNewFor, requestedEquipment]);
  function openEdit(entry: VaultEntry) {
    setDraft({
      title: entry.title,
      site: entry.site as Site,
      linkedRecordId: entry.linkedRecordId,
      category: entry.category,
      username: entry.username,
      password: entry.password,
      address: entry.address,
      notes: entry.notes,
    });
    setEditingId(entry.id);
    setShowPassword(false);
    setFormOpen(true);
    setError('');
  }
  async function saveEntry(event: FormEvent) {
    event.preventDefault();
    if (!document || busy) return;
    if (!draft.title.trim() || (!draft.username.trim() && !draft.password)) {
      setError('Escribe un nombre y al menos un usuario o contraseña.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const old = document.entries.find((item) => item.id === editingId);
      const entry: VaultEntry = {
        ...draft,
        site: records.find((record) => record.id === draft.linkedRecordId)?.site ?? draft.site,
        title: draft.title.trim(),
        username: draft.username.trim(),
        id: old?.id ?? crypto.randomUUID(),
        updatedAt: new Date().toISOString(),
      };
      const next: VaultDocument = {
        version: 1,
        entries: old
          ? document.entries.map((item) => (item.id === old.id ? entry : item))
          : [entry, ...document.entries],
        events: vaultEvent(old ? 'updated' : 'created', entry.title, document.events),
      };
      await saveDocument(next);
      setDraft(blankDraft('Colima'));
      setFormOpen(false);
      setEditingId(null);
      setNotice('Credencial guardada con cifrado.');
    } catch (cause) {
      setError(message(cause, 'No se pudo guardar la credencial.'));
    } finally {
      setBusy(false);
    }
  }
  function closeAccessForm() {
    if (busy) return;
    setFormOpen(false);
    setDraft(blankDraft('Colima'));
    setShowPassword(false);
    setEditingId(null);
    setError('');
  }
  async function deleteEntry(entry: VaultEntry) {
    if (!document || !window.confirm(t('¿Eliminar esta credencial de la bóveda?'))) return;
    setBusy(true);
    setError('');
    try {
      const next: VaultDocument = {
        version: 1,
        entries: document.entries.filter((item) => item.id !== entry.id),
        events: vaultEvent('deleted', entry.title, document.events),
      };
      await saveDocument(next);
      setNotice('Credencial eliminada.');
    } catch (cause) {
      setError(message(cause, 'No se pudo eliminar la credencial.'));
    } finally {
      setBusy(false);
    }
  }
  function exportBackup() {
    if (!stored) return;
    const backup = makeVaultBackup(stored.envelope);
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = 'respaldo-boveda-red-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setNotice('Respaldo cifrado descargado.');
  }
  async function importBackup(event: FormEvent) {
    event.preventDefault();
    if (!backupFile) {
      setError('Selecciona un archivo de respaldo.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (backupFile.size > 750_000) throw new Error('El respaldo es demasiado grande.');
      const backup = parseVaultBackup(await backupFile.text());
      const opened = await decryptVault(backup.envelope, backupPhrase);
      if (!stored) {
        const saved = await writeVault('initialize', backup.envelope);
        setStored(saved);
        setKey(opened.key);
        setDocument(opened.document);
        setNotice('Respaldo restaurado y bóveda abierta.');
      } else {
        if (!key || !document) throw new Error('Desbloquea la bóveda actual primero.');
        const merged = new Map(document.entries.map((item) => [item.id, item]));
        for (const item of opened.document.entries) {
          const current = merged.get(item.id);
          if (!current || item.updatedAt > current.updatedAt) merged.set(item.id, item);
        }
        const next: VaultDocument = {
          version: 1,
          entries: [...merged.values()],
          events: vaultEvent('imported', 'Respaldo cifrado', document.events),
        };
        await saveDocument(next);
        setNotice('Respaldo integrado en la bóveda actual.');
      }
      setBackupFile(null);
      setBackupPhrase('');
    } catch (cause) {
      setError(message(cause, 'No se pudo restaurar el respaldo.'));
    } finally {
      setBusy(false);
    }
  }
  const devices = records.filter((item) => item.kind === 'equipo');
  const scopedDevices = devices.filter((item) => site === 'Todas las sedes' || item.site === site);
  const visibleDevices = scopedDevices.filter((item) =>
    [item.name, item.location, item.payload.ipGestion, item.payload.modelo]
      .join(' ')
      .toLocaleLowerCase()
      .includes(equipmentSearch.trim().toLocaleLowerCase()),
  );
  const visibleEntries = (document?.entries ?? []).filter(
    (entry) => site === 'Todas las sedes' || entry.site === site,
  );
  const unlinkedEntries = visibleEntries.filter(
    (entry) => !devices.some((item) => item.id === entry.linkedRecordId),
  );
  const linkedName = (id: string) => devices.find((item) => item.id === id)?.name ?? '';
  return (
    <section
      className="vault-page"
      onPointerDown={() => key && setLastActivity(Date.now())}
      onKeyDown={() => key && setLastActivity(Date.now())}
    >
      <div className="page-intro vault-intro">
        <div>
          <span className="section-kicker">
            {t(mode === 'equipment' ? 'DOCUMENTACIÓN DE EQUIPOS' : 'CREDENCIALES')}
          </span>
          <h1>{t(mode === 'equipment' ? 'Documentación de equipos' : 'Bóveda segura')}</h1>
          <p>
            {t(
              mode === 'equipment'
                ? 'Consulta la ficha de cada equipo y vincula sus accesos de mantenimiento en la bóveda cifrada.'
                : 'Guarda accesos de teléfonos IP, centrales telefónicas y otros equipos con cifrado antes de enviarlos al servidor.',
            )}
          </p>
        </div>
        {mode === 'equipment' && (
          <div className="vault-actions">
            <button type="button" className="button button-secondary" onClick={onAddEquipment}>
              <Plus size={17} /> {t('Nuevo equipo')}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setIncludeCredentials(false);
                setPdfOpen(true);
              }}
              disabled={!scopedDevices.length}
            >
              <FileText size={17} /> {t('Crear PDF de equipos')}
            </button>
            {document && (
              <>
                <button type="button" className="button button-secondary" onClick={exportBackup}>
                  <ArrowDownToLine size={17} /> {t('Descargar respaldo cifrado')}
                </button>
                <button type="button" className="button button-primary" onClick={openNew}>
                  <Plus size={17} /> {t('Añadir acceso')}
                </button>
                <button type="button" className="button button-secondary" onClick={lock}>
                  <LockKeyhole size={17} /> {t('Bloquear')}
                </button>
              </>
            )}
          </div>
        )}
        {mode === 'vault' && document && (
          <div className="vault-actions">
            <button type="button" className="button button-secondary" onClick={exportBackup}>
              <ArrowDownToLine size={17} /> {t('Descargar respaldo cifrado')}
            </button>
            <button type="button" className="button button-secondary" onClick={lock}>
              <LockKeyhole size={17} /> {t('Bloquear')}
            </button>
            <button type="button" className="button button-primary" onClick={openNew}>
              <Plus size={17} /> {t('Añadir credencial')}
            </button>
          </div>
        )}
      </div>
      <div className="vault-security card">
        <span className="vault-security-icon">
          <ShieldCheck size={21} />
        </span>
        <div>
          <strong>{t('Solo tú conoces la frase maestra')}</strong>
          <p>
            {t(
              'La frase maestra no se envía ni se guarda. Si la pierdes, no podrás recuperar las credenciales. Conserva una copia cifrada del respaldo.',
            )}
          </p>
        </div>
      </div>
      {requestedEquipment && !document && !loading && (
        <div className="vault-security card" role="status">
          <LockKeyhole size={20} />
          <div>
            <strong>
              {t('Acceso pendiente de guardar')} · {requestedEquipment.name}
            </strong>
            <p>
              {t(
                'Crea o desbloquea la bóveda para continuar con el usuario y la contraseña de este equipo.',
              )}
            </p>
          </div>
        </div>
      )}
      {error && !formOpen && (
        <div className="error-banner" role="alert">
          {t(error)}
        </div>
      )}
      {notice && (
        <div className="vault-notice" role="status">
          <Check size={16} />
          {t(notice)}
        </div>
      )}
      {loading ? (
        <div className="loading">
          <span className="spinner" />
          {t('Cargando bóveda…')}
        </div>
      ) : !document ? (
        <>
          <div className="vault-entry-grid">
            <form
              className="card vault-gate"
              onSubmit={(event) => void (stored ? unlock(event) : initialize(event))}
            >
              <span className="vault-gate-icon">
                <KeyRound size={25} />
              </span>
              <span className="section-kicker">
                {stored ? t('BÓVEDA BLOQUEADA') : t('CONFIGURACIÓN INICIAL')}
              </span>
              <h2>{stored ? t('Desbloquear credenciales') : t('Crear tu bóveda cifrada')}</h2>
              <p>
                {stored
                  ? t('Escribe tu frase maestra para consultar y editar los accesos.')
                  : t(
                      'Elige una frase maestra larga y única. La necesitarás para abrir la bóveda y restaurar respaldos.',
                    )}
              </p>
              <label className="field">
                <span>{t('Frase maestra')}</span>
                <input
                  id="vault-passphrase"
                  type="password"
                  autoComplete="off"
                  required
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                />
              </label>
              {!stored && (
                <label className="field">
                  <span>{t('Confirmar frase maestra')}</span>
                  <input
                    type="password"
                    autoComplete="off"
                    required
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </label>
              )}
              <button className="button button-primary" type="submit" disabled={busy}>
                <LockKeyhole size={17} /> {stored ? t('Desbloquear') : t('Crear bóveda')}
              </button>
            </form>
            {!stored && (
              <form className="card vault-gate" onSubmit={(event) => void importBackup(event)}>
                <span className="vault-gate-icon">
                  <Upload size={25} />
                </span>
                <span className="section-kicker">{t('RECUPERACIÓN')}</span>
                <h2>{t('Restaurar un respaldo')}</h2>
                <p>
                  {t(
                    'Selecciona un archivo de respaldo cifrado y escribe la frase maestra con la que fue creado.',
                  )}
                </p>
                <label className="field">
                  <span>{t('Archivo de respaldo')}</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(event) => setBackupFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="field">
                  <span>{t('Frase maestra del respaldo')}</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={backupPhrase}
                    onChange={(event) => setBackupPhrase(event.target.value)}
                  />
                </label>
                <button className="button button-secondary" type="submit" disabled={busy}>
                  <Upload size={17} /> {t('Restaurar respaldo')}
                </button>
              </form>
            )}
          </div>
          {mode === 'equipment' && (
            <EquipmentDocumentationTable
              records={records}
              devices={visibleDevices}
              scopedCount={scopedDevices.length}
              entries={[]}
              unlinkedEntries={[]}
              search={equipmentSearch}
              onSearch={setEquipmentSearch}
              revealedIds={[]}
              onTogglePassword={() => undefined}
              onAddEquipment={onAddEquipment}
              onAddAccess={(record) => {
                onRequestAccess(record);
                window.document.getElementById('vault-passphrase')?.focus();
              }}
              onEditAccess={openEdit}
              onDeleteAccess={(entry) => void deleteEntry(entry)}
              onOpenEquipment={onOpenEquipment}
              onDeleteEquipment={onDeleteEquipment}
              locked
              busy={busy}
            />
          )}
        </>
      ) : mode === 'equipment' ? (
        <EquipmentDocumentationTable
          records={records}
          devices={visibleDevices}
          scopedCount={scopedDevices.length}
          entries={visibleEntries}
          unlinkedEntries={unlinkedEntries}
          search={equipmentSearch}
          onSearch={setEquipmentSearch}
          revealedIds={revealedIds}
          onTogglePassword={(id) =>
            setRevealedIds((current) =>
              current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
            )
          }
          onAddEquipment={onAddEquipment}
          onAddAccess={openNewFor}
          onEditAccess={openEdit}
          onDeleteAccess={(entry) => void deleteEntry(entry)}
          onOpenEquipment={onOpenEquipment}
          onDeleteEquipment={onDeleteEquipment}
          busy={busy}
        />
      ) : (
        <>
          <div className="vault-metrics">
            <div className="card">
              <span>{t('Credenciales guardadas')}</span>
              <strong>{visibleEntries.length}</strong>
            </div>
            <div className="card">
              <span>{t('Protección')}</span>
              <strong>AES-256-GCM</strong>
            </div>
            <div className="card">
              <span>{t('Última actualización')}</span>
              <strong>
                {stored ? new Date(stored.updatedAt).toLocaleDateString(dateLocale) : '—'}
              </strong>
            </div>
          </div>
          {visibleEntries.length ? (
            <div className="vault-list">
              {visibleEntries.map((entry) => (
                <div className="card vault-item" key={entry.id}>
                  <span className="vault-item-icon">
                    <KeyRound size={21} />
                  </span>
                  <div className="vault-item-copy">
                    <strong>{entry.title}</strong>
                    <span>
                      {t(entry.category)} · {entry.site}
                      {entry.linkedRecordId
                        ? ' · ' + (linkedName(entry.linkedRecordId) || t('Equipo no encontrado'))
                        : ''}
                    </span>
                    <small>
                      {t('Usuario')}: {entry.username || '—'} · {t('Contraseña')}: ••••••••
                    </small>
                  </div>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => openEdit(entry)}
                  >
                    {t('Ver y editar')}
                  </button>
                  <button
                    className="icon-button vault-delete"
                    type="button"
                    onClick={() => void deleteEntry(entry)}
                    aria-label={t('Eliminar credencial')}
                  >
                    <X size={17} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="card vault-empty">
              <KeyRound size={28} />
              <h3>{t('No hay credenciales para esta sede')}</h3>
              <p>
                {t(
                  'Añade la primera credencial. Su usuario, contraseña y notas quedarán cifrados.',
                )}
              </p>
              <button type="button" className="button button-primary" onClick={openNew}>
                <Plus size={17} />
                {t('Añadir credencial')}
              </button>
            </div>
          )}
          <div className="vault-bottom-grid">
            <form className="card vault-import" onSubmit={(event) => void importBackup(event)}>
              <span className="section-kicker">{t('RESPALDOS')}</span>
              <h3>{t('Integrar un respaldo cifrado')}</h3>
              <p>
                {t(
                  'Se añadirán las credenciales faltantes y se conservará la versión más reciente de cada una.',
                )}
              </p>
              <div className="vault-import-fields">
                <label className="field">
                  <span>{t('Archivo de respaldo')}</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(event) => setBackupFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="field">
                  <span>{t('Frase maestra del respaldo')}</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={backupPhrase}
                    onChange={(event) => setBackupPhrase(event.target.value)}
                  />
                </label>
              </div>
              <button className="button button-secondary" type="submit" disabled={busy}>
                <Upload size={17} />
                {t('Integrar respaldo')}
              </button>
            </form>
            <div className="card vault-history">
              <span className="section-kicker">{t('ACTIVIDAD CIFRADA')}</span>
              <h3>{t('Cambios en la bóveda')}</h3>
              {document.events.length ? (
                document.events.slice(0, 5).map((item) => (
                  <div className="vault-event" key={item.id}>
                    <Clock3 size={15} />
                    <span>
                      {t(
                        {
                          created: 'Creada',
                          updated: 'Actualizada',
                          deleted: 'Eliminada',
                          imported: 'Respaldo integrado',
                        }[item.action],
                      )}
                      : {item.title}
                    </span>
                    <small>{new Date(item.at).toLocaleDateString(dateLocale)}</small>
                  </div>
                ))
              ) : (
                <p>{t('Aún no hay cambios en la bóveda.')}</p>
              )}
            </div>
          </div>
        </>
      )}
      {formOpen && document && (
        <div
          className="modal-scrim"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAccessForm();
          }}
        >
          <div
            className="form-modal modal vault-form-modal"
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? t('Editar credencial') : t('Añadir credencial')}
          >
            <form onSubmit={(event) => void saveEntry(event)}>
              <div className="modal-head">
                <div>
                  <span className="section-kicker">{t('BÓVEDA CIFRADA')}</span>
                  <h2>{editingId ? t('Editar credencial') : t('Añadir credencial')}</h2>
                  <p>{t('La información de esta ficha se cifra antes de guardarse.')}</p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t('Cerrar')}
                  onClick={closeAccessForm}
                  disabled={busy}
                >
                  <X size={20} />
                </button>
              </div>
              <div className="form-scroll">
                {error && (
                  <div className="error-banner" role="alert">
                    {t(error)}
                  </div>
                )}
                <div className="form-grid">
                  <label className="field span-2">
                    <span>{t('Nombre de la credencial')} *</span>
                    <input
                      required
                      maxLength={160}
                      value={draft.title}
                      onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                      placeholder={t('Ej. Administración del teléfono de recepción')}
                    />
                  </label>
                  <label className="field">
                    <span>{t('Sede')}</span>
                    <select
                      value={draft.site}
                      onChange={(event) => setDraft({ ...draft, site: event.target.value as Site })}
                    >
                      {SITES.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t('Tipo de acceso')}</span>
                    <select
                      value={draft.category}
                      onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                    >
                      {categories.map((item) => (
                        <option key={item} value={item}>
                          {t(item)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field span-2">
                    <span>{t('Equipo vinculado')}</span>
                    <select
                      value={draft.linkedRecordId}
                      onChange={(event) => {
                        const linked = devices.find((item) => item.id === event.target.value);
                        setDraft({
                          ...draft,
                          linkedRecordId: event.target.value,
                          site: linked?.site ?? draft.site,
                        });
                      }}
                    >
                      <option value="">{t('Sin vínculo')}</option>
                      {devices.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.site}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t('Usuario')}</span>
                    <input
                      maxLength={300}
                      autoComplete="off"
                      value={draft.username}
                      onChange={(event) => setDraft({ ...draft, username: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>{t('Contraseña')}</span>
                    <div className="vault-password-field">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        maxLength={3000}
                        autoComplete="new-password"
                        value={draft.password}
                        onChange={(event) => setDraft({ ...draft, password: event.target.value })}
                      />
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => setShowPassword((value) => !value)}
                        aria-label={t(showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña')}
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </label>
                  <label className="field span-2">
                    <span>{t('Dirección o servicio')}</span>
                    <input
                      maxLength={500}
                      value={draft.address}
                      onChange={(event) => setDraft({ ...draft, address: event.target.value })}
                      placeholder="https://..."
                    />
                  </label>
                  <label className="field span-2">
                    <span>{t('Notas privadas')}</span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={draft.notes}
                      onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                    />
                  </label>
                </div>
              </div>
              <div className="form-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={closeAccessForm}
                  disabled={busy}
                >
                  {t('Cancelar')}
                </button>
                <button className="button button-primary" type="submit" disabled={busy}>
                  <Check size={17} />
                  {t('Guardar cifrado')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {pdfOpen &&
        mode === 'equipment' &&
        createPortal(
          <EquipmentPdfPreview
            records={scopedDevices}
            allRecords={records}
            entries={document ? visibleEntries : []}
            scope={site}
            includeCredentials={includeCredentials}
            canIncludeCredentials={!!document}
            onIncludeCredentials={setIncludeCredentials}
            onClose={() => {
              setPdfOpen(false);
              setIncludeCredentials(false);
            }}
          />,
          window.document.body,
        )}
    </section>
  );
}

function EquipmentDocumentationTable({
  records,
  devices,
  scopedCount,
  entries,
  unlinkedEntries,
  search,
  onSearch,
  revealedIds,
  onTogglePassword,
  onAddEquipment,
  onAddAccess,
  onEditAccess,
  onDeleteAccess,
  onOpenEquipment,
  onDeleteEquipment,
  locked = false,
  busy,
}: {
  records: RecordItem[];
  devices: RecordItem[];
  scopedCount: number;
  entries: VaultEntry[];
  unlinkedEntries: VaultEntry[];
  search: string;
  onSearch: (value: string) => void;
  revealedIds: string[];
  onTogglePassword: (id: string) => void;
  onAddEquipment?: () => void;
  onAddAccess: (record: RecordItem) => void;
  onEditAccess: (entry: VaultEntry) => void;
  onDeleteAccess: (entry: VaultEntry) => void;
  onOpenEquipment?: (record: RecordItem) => void;
  onDeleteEquipment?: (record: RecordItem) => void;
  locked?: boolean;
  busy: boolean;
}) {
  const { t, dateLocale } = useI18n();
  const linkedCount = entries.filter((entry) =>
    records.some((record) => record.kind === 'equipo' && record.id === entry.linkedRecordId),
  ).length;

  return (
    <div className="equipment-documentation">
      <div className="vault-metrics">
        <div className="card">
          <span>{t('Equipos documentados')}</span>
          <strong>{scopedCount}</strong>
        </div>
        <div className="card">
          <span>{t('Accesos vinculados')}</span>
          <strong>{locked ? '—' : linkedCount}</strong>
        </div>
        <div className="card">
          <span>{t('Accesos sin equipo vinculado')}</span>
          <strong>{locked ? '—' : unlinkedEntries.length}</strong>
        </div>
      </div>
      <div className="equipment-documentation-guide card">
        <LockKeyhole size={19} />
        <p>
          {t(
            locked
              ? 'Desbloquea la bóveda para ver y editar los accesos de mantenimiento. Los datos técnicos siguen disponibles.'
              : 'Los datos técnicos vienen del inventario. Los usuarios, contraseñas y notas de mantenimiento se guardan cifrados en la bóveda.',
          )}
        </p>
      </div>
      <div className="equipment-doc-table-wrap card">
        <div className="equipment-doc-table-heading">
          <div>
            <span className="section-kicker">{t('CONTROL DE EQUIPOS')}</span>
            <h2>{t('Fichas y accesos de mantenimiento')}</h2>
          </div>
          <label className="equipment-doc-search">
            <span>{t('Buscar equipo')}</span>
            <input
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder={t('Nombre, IP, modelo o ubicación')}
            />
          </label>
        </div>
        {devices.length ? (
          <div className="equipment-doc-scroll">
            <table className="equipment-doc-table">
              <thead>
                <tr>
                  <th scope="col">{t('Equipo')}</th>
                  <th scope="col">{t('Sede y ubicación')}</th>
                  <th scope="col">{t('Datos técnicos')}</th>
                  <th scope="col">{t('Accesos de mantenimiento')}</th>
                  <th scope="col">{t('Acciones')}</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((record) => {
                  const accesses = entries.filter((entry) => entry.linkedRecordId === record.id);
                  const technical = recordSheetGroups(record, records, t, dateLocale)[1].rows;
                  return (
                    <tr key={record.id}>
                      <th scope="row">
                        <strong>{record.name}</strong>
                        <small>
                          {t(
                            EQUIPMENT_LABELS[
                              record.payload.tipo as keyof typeof EQUIPMENT_LABELS
                            ] ?? 'Equipo',
                          )}
                        </small>
                        <span className="equipment-doc-status">
                          {t(VERIFICATION_LABELS[record.verification])}
                        </span>
                      </th>
                      <td>
                        <strong>{record.site}</strong>
                        <small>{record.location || '—'}</small>
                      </td>
                      <td>
                        <div className="equipment-doc-facts">
                          {technical.slice(0, 3).map((row) => (
                            <div key={row.label}>
                              <span>{row.label}</span>
                              <strong>{row.value}</strong>
                            </div>
                          ))}
                        </div>
                        <details className="equipment-doc-details">
                          <summary>{t('Ver todos los datos técnicos')}</summary>
                          <dl>
                            {technical.map((row) => (
                              <div key={row.label}>
                                <dt>{row.label}</dt>
                                <dd>{row.value}</dd>
                              </div>
                            ))}
                            <div>
                              <dt>{t('Actualizado')}</dt>
                              <dd>{new Date(record.updatedAt).toLocaleDateString(dateLocale)}</dd>
                            </div>
                          </dl>
                        </details>
                      </td>
                      <td>
                        {accesses.length ? (
                          <div className="equipment-doc-accesses">
                            {accesses.map((entry) => (
                              <div className="equipment-doc-access" key={entry.id}>
                                <strong>{entry.title}</strong>
                                <small>{t(entry.category)}</small>
                                <p>
                                  {t('Usuario')}: <b>{entry.username || '—'}</b>
                                </p>
                                <p className="equipment-doc-password">
                                  {t('Contraseña')}:{' '}
                                  <b>
                                    {revealedIds.includes(entry.id)
                                      ? entry.password || '—'
                                      : '••••••••'}
                                  </b>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    onClick={() => onTogglePassword(entry.id)}
                                    aria-label={t(
                                      revealedIds.includes(entry.id)
                                        ? 'Ocultar contraseña'
                                        : 'Mostrar contraseña',
                                    )}
                                  >
                                    {revealedIds.includes(entry.id) ? (
                                      <EyeOff size={15} />
                                    ) : (
                                      <Eye size={15} />
                                    )}
                                  </button>
                                </p>
                                {entry.address && (
                                  <p>
                                    {t('Dirección o servicio')}: {entry.address}
                                  </p>
                                )}
                                {entry.notes && (
                                  <p>
                                    {t('Notas privadas')}: {entry.notes}
                                  </p>
                                )}
                                <small>
                                  {t('Actualizado')}:{' '}
                                  {new Date(entry.updatedAt).toLocaleDateString(dateLocale)}
                                </small>
                                <div className="equipment-doc-access-actions">
                                  <button type="button" onClick={() => onEditAccess(entry)}>
                                    {t('Editar acceso')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteAccess(entry)}
                                    disabled={busy}
                                  >
                                    {t('Eliminar acceso')}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="equipment-doc-no-access">
                            {t(
                              locked
                                ? 'Accesos protegidos por la bóveda'
                                : 'Sin accesos vinculados',
                            )}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="equipment-doc-row-actions">
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => onAddAccess(record)}
                          >
                            <Plus size={15} /> {t(locked ? 'Desbloquear accesos' : 'Añadir acceso')}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => onOpenEquipment?.(record)}
                          >
                            <FileText size={15} /> {t('Ver ficha')}
                          </button>
                          <button
                            type="button"
                            className="button button-danger"
                            onClick={() => onDeleteEquipment?.(record)}
                            disabled={busy}
                          >
                            <Trash2 size={15} /> {t('Eliminar equipo')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="equipment-doc-empty">
            <FileText size={28} />
            <strong>
              {t(search ? 'No se encontraron equipos' : 'Todavía no hay equipos documentados')}
            </strong>
            <p>
              {t(
                search
                  ? 'Prueba con otro nombre, IP o ubicación.'
                  : 'Crea un equipo en el inventario y después vincula sus accesos.',
              )}
            </p>
            {!search && (
              <button type="button" className="button button-primary" onClick={onAddEquipment}>
                <Plus size={16} /> {t('Nuevo equipo')}
              </button>
            )}
          </div>
        )}
      </div>
      {unlinkedEntries.length > 0 && (
        <details className="equipment-doc-orphans card">
          <summary>
            {t('Accesos sin equipo vinculado')} · {unlinkedEntries.length}
          </summary>
          <p>
            {t(
              'Puedes vincularlos a un equipo desde Editar acceso. Al eliminar un equipo, sus accesos cifrados se conservan aquí hasta que decidas eliminarlos.',
            )}
          </p>
          {unlinkedEntries.map((entry) => (
            <div className="equipment-doc-orphan" key={entry.id}>
              <span>
                <strong>{entry.title}</strong> · {entry.site} · {t('Usuario')}:{' '}
                {entry.username || '—'}
              </span>
              <div className="equipment-doc-access-actions">
                <button type="button" onClick={() => onEditAccess(entry)}>
                  {t('Editar acceso')}
                </button>
                <button type="button" onClick={() => onDeleteAccess(entry)} disabled={busy}>
                  {t('Eliminar acceso')}
                </button>
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function EquipmentPdfPreview({
  records,
  allRecords,
  entries,
  scope,
  includeCredentials,
  canIncludeCredentials,
  onIncludeCredentials,
  onClose,
}: {
  records: RecordItem[];
  allRecords: RecordItem[];
  entries: VaultEntry[];
  scope: Site | 'Todas las sedes';
  includeCredentials: boolean;
  canIncludeCredentials: boolean;
  onIncludeCredentials: (value: boolean) => void;
  onClose: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const linkedEntries = entries.filter((entry) =>
    records.some((record) => record.id === entry.linkedRecordId),
  );
  const unlinkedEntries = entries.filter(
    (entry) => !records.some((record) => record.id === entry.linkedRecordId),
  );

  useEffect(() => {
    const previousTitle = window.document.title;
    window.document.title = t('Documentación de equipos');
    return () => {
      window.document.title = previousTitle;
    };
  }, [t]);

  return (
    <div
      className="pdf-preview-scrim equipment-pdf-preview"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="pdf-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="equipment-pdf-title"
      >
        <div className="pdf-preview-toolbar">
          <div>
            <span className="section-kicker">{t('VISTA PREVIA DEL DOCUMENTO')}</span>
            <h2 id="equipment-pdf-title">{t('Documentación de equipos')}</h2>
            <p>{t('Revisa la información. El archivo solo se guarda cuando tú lo elijas.')}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t('Cerrar')}>
            <X size={20} />
          </button>
        </div>
        {canIncludeCredentials && (
          <label className="equipment-pdf-consent">
            <input
              type="checkbox"
              checked={includeCredentials}
              onChange={(event) => onIncludeCredentials(event.target.checked)}
            />
            <span>{t('Incluir usuarios, contraseñas y notas privadas en este PDF')}</span>
          </label>
        )}
        <p className="equipment-pdf-warning" role="status">
          {includeCredentials
            ? t(
                'Atención: el PDF incluirá credenciales legibles y no estará cifrado. Guárdalo solo en un lugar seguro.',
              )
            : t(
                canIncludeCredentials
                  ? 'Por defecto, el PDF omite usuarios, contraseñas y notas privadas. La bóveda sigue cifrada.'
                  : 'Desbloquea la bóveda para poder incluir accesos en el PDF. Esta vista previa solo muestra datos técnicos.',
              )}
        </p>
        <div className="pdf-preview-scroll">
          <div className="pdf-preview-document equipment-pdf-document">
            <header className="pdf-sheet-header">
              <span>{t('DOCUMENTACIÓN DE RED')}</span>
              <h1>{t('Documentación de equipos')}</h1>
              <p>
                {scope === 'Todas las sedes' ? t('Todas las sedes') : scope} ·{' '}
                {new Date().toLocaleDateString(dateLocale)}
              </p>
            </header>
            <table className="pdf-sheet-table">
              <thead>
                <tr>
                  <th scope="col">{t('Indicador')}</th>
                  <th scope="col">{t('Total o valor')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t('Equipos documentados')}</th>
                  <td>{records.length}</td>
                </tr>
                <tr>
                  <th scope="row">{t('Accesos vinculados')}</th>
                  <td>{linkedEntries.length}</td>
                </tr>
                <tr>
                  <th scope="row">{t('Alcance')}</th>
                  <td>{scope === 'Todas las sedes' ? t('Todas las sedes') : scope}</td>
                </tr>
              </tbody>
            </table>
            {records.map((record) => {
              const accesses = entries.filter((entry) => entry.linkedRecordId === record.id);
              return (
                <section className="equipment-pdf-section" key={record.id}>
                  <h2>{record.name}</h2>
                  <p>
                    {record.site} ·{' '}
                    {t(
                      EQUIPMENT_LABELS[record.payload.tipo as keyof typeof EQUIPMENT_LABELS] ??
                        'Equipo',
                    )}
                  </p>
                  <table className="pdf-sheet-table">
                    <thead>
                      <tr>
                        <th scope="col">{t('Campo')}</th>
                        <th scope="col">{t('Información')}</th>
                      </tr>
                    </thead>
                    {recordSheetGroups(record, allRecords, t, dateLocale).map((group) => (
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
                  <h3>
                    {t('Accesos de mantenimiento')} · {accesses.length}
                  </h3>
                  {includeCredentials && accesses.length > 0 ? (
                    <table className="pdf-sheet-table equipment-pdf-access-table">
                      <thead>
                        <tr>
                          <th scope="col">{t('Campo')}</th>
                          <th scope="col">{t('Información')}</th>
                        </tr>
                      </thead>
                      {accesses.map((entry) => (
                        <tbody key={entry.id}>
                          <tr className="pdf-sheet-section">
                            <th scope="colgroup" colSpan={2}>
                              {entry.title}
                            </th>
                          </tr>
                          <tr>
                            <th scope="row">{t('Tipo de acceso')}</th>
                            <td>{t(entry.category)}</td>
                          </tr>
                          <tr>
                            <th scope="row">{t('Usuario')}</th>
                            <td>{entry.username || '—'}</td>
                          </tr>
                          <tr>
                            <th scope="row">{t('Contraseña')}</th>
                            <td>{entry.password || '—'}</td>
                          </tr>
                          <tr>
                            <th scope="row">{t('Dirección o servicio')}</th>
                            <td>{entry.address || '—'}</td>
                          </tr>
                          <tr>
                            <th scope="row">{t('Notas privadas')}</th>
                            <td>{entry.notes || '—'}</td>
                          </tr>
                          <tr>
                            <th scope="row">{t('Actualizado')}</th>
                            <td>{new Date(entry.updatedAt).toLocaleDateString(dateLocale)}</td>
                          </tr>
                        </tbody>
                      ))}
                    </table>
                  ) : (
                    <p className="equipment-pdf-omitted">
                      {accesses.length
                        ? t('Datos de acceso omitidos del PDF.')
                        : t('Sin accesos vinculados')}
                    </p>
                  )}
                </section>
              );
            })}
            {includeCredentials && unlinkedEntries.length > 0 && (
              <section className="equipment-pdf-section">
                <h2>{t('Accesos sin equipo vinculado')}</h2>
                <table className="pdf-sheet-table equipment-pdf-access-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('Campo')}</th>
                      <th scope="col">{t('Información')}</th>
                    </tr>
                  </thead>
                  {unlinkedEntries.map((entry) => (
                    <tbody key={entry.id}>
                      <tr className="pdf-sheet-section">
                        <th scope="colgroup" colSpan={2}>
                          {entry.title} · {entry.site}
                        </th>
                      </tr>
                      <tr>
                        <th scope="row">{t('Tipo de acceso')}</th>
                        <td>{t(entry.category)}</td>
                      </tr>
                      <tr>
                        <th scope="row">{t('Usuario')}</th>
                        <td>{entry.username || '—'}</td>
                      </tr>
                      <tr>
                        <th scope="row">{t('Contraseña')}</th>
                        <td>{entry.password || '—'}</td>
                      </tr>
                      <tr>
                        <th scope="row">{t('Dirección o servicio')}</th>
                        <td>{entry.address || '—'}</td>
                      </tr>
                      <tr>
                        <th scope="row">{t('Notas privadas')}</th>
                        <td>{entry.notes || '—'}</td>
                      </tr>
                    </tbody>
                  ))}
                </table>
              </section>
            )}
            <p className="pdf-sheet-footer">
              {includeCredentials
                ? t('Documento con credenciales legibles. Consérvalo en un lugar seguro.')
                : t('Documento técnico sin credenciales de la bóveda.')}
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
              <FileText size={17} /> {t('Guardar como PDF o imprimir')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
