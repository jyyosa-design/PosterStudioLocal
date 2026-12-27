import { AssetImage } from '../components/AssetImage';
import {errText,isAbortErr,isConflictErr,emptySpec,pickSkuColumn,formatTime,downloadCsvSample} from './batch-ui-helpers';
import {TemporaryBatchOutputPanel} from './TemporaryBatchOutputPanel';
import {TemplateArt,sortTemplates} from '../components/TemplateArt';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Link as LinkIcon,
  Loader,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sheet,
  Square,
  Trash2,
  TriangleAlert,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import type { Asset, DesignDocument, Template, User } from '@poster/design-schema';
import type {
  BatchBinding,
  BatchDraft,
  BatchDraftSummary,
  BatchImageOverride,
  BatchIssue,
  BatchRow,
  BatchSpec,
  BatchTable,
  BatchTarget,
  TextFitPolicy,
} from '@poster/design-schema';
import { BATCH_LIMITS } from '@poster/design-schema';
import type {
  BatchOutput,
  BatchPreview,
  BatchProgress,
  BatchWorkspaceProps,
} from './batch-ui-contract';

/* ── 本地辅助类型（不修改冻结合约） ───────────────── */

type StepId = 'template' | 'data' | 'mapping' | 'images' | 'preview' | 'output';
type SaveState = 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
type GeneratePhase = 'idle' | 'preflight' | 'running' | 'done' | 'cancelled' | 'error';
type PreviewEntry = { preview?: BatchPreview; error?: string };
type ConfirmBox = { message: string; resolve: (ok: boolean) => void };

interface ResourcesData {
  templates: Template[];
  assets: Asset[];
  drafts: BatchDraftSummary[];
}

const STEP_LIST: { id: StepId; label: string }[] = [
  { id: 'template', label: '模板' },
  { id: 'data', label: '数据' },
  { id: 'mapping', label: '映射' },
  { id: 'images', label: '图片' },
  { id: 'preview', label: '预览' },
  { id: 'output', label: '生成' },
];

const FORMAT_OPTIONS: { value: BatchSpec['format']; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];

const SCALE_OPTIONS = [0.5, 1, 1.5, 2, 3];

const FIT_MODE_OPTIONS: { value: TextFitPolicy['mode']; label: string }[] = [
  { value: 'shrink', label: '收缩' },
  { value: 'fixed', label: '固定' },
  { value: 'wrap', label: '换行' },
];

/* ── 主组件 ───────────────────────────────────────── */

export function BatchWorkspace({ user, services, onCreateJob }: BatchWorkspaceProps) {
  const [jobBusy,setJobBusy]=useState(false),[jobError,setJobError]=useState('');
  const mountedRef = useRef(true);

  /* 资源 / 草稿 */
  const [resources, setResources] = useState<ResourcesData | null>(null);
  const [resourcesError, setResourcesError] = useState<string | null>(null);
  const [resourcesBusy, setResourcesBusy] = useState(false);

  const [template, setTemplate] = useState<Template | null>(null);
  const [spec, setSpec] = useState<BatchSpec>(() => emptySpec());
  const [assets, setAssets] = useState<Asset[]>([]);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftVersion, setDraftVersion] = useState<number | undefined>(undefined);
  const [draftName, setDraftName] = useState('未命名批次');
  const [saveState, setSaveState] = useState<SaveState>('dirty');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [draftsBusy, setDraftsBusy] = useState(false);

  /* 步骤 */
  const [step, setStep] = useState<StepId>('template');

  /* 导入 / 上传 */
  const [importBusy, setImportBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  /* 校验 / 预览 */
  const [issues, setIssues] = useState<BatchIssue[]>([]);
  const [rowIssues, setRowIssues] = useState<Record<string, BatchIssue[]>>({});
  const [previewCache, setPreviewCache] = useState<Record<string, PreviewEntry>>({});
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewPending, setPreviewPending] = useState(false);
  const [rowIndex, setRowIndex] = useState(0);

  /* 生成 */
  const [outputs, setOutputs] = useState<BatchOutput[]>([]);
  const [outputsStale, setOutputsStale] = useState(false);
  const [genPhase, setGenPhase] = useState<GeneratePhase>('idle');
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [preflightGate, setPreflightGate] = useState<{ errorRows: string[]; total: number } | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipName, setZipName] = useState('批量导出');

  /* 手动图片绑定 */
  const [overrideElementId, setOverrideElementId] = useState('');
  const [overrideAssetId, setOverrideAssetId] = useState('');

  /* 确认框 */
  const [confirmBox, setConfirmBox] = useState<ConfirmBox | null>(null);

  /* Abort / 竞态句柄 */
  const saveSeq = useRef(0);
  const latestSave = useRef('');
  latestSave.current=JSON.stringify({template:template?.id,spec,name:draftName});
  const previewSeq = useRef(0);
  const previewCtl = useRef<AbortController | null>(null);
  const importCtl = useRef<AbortController | null>(null);
  const uploadCtl = useRef<AbortController | null>(null);
  const genCtl = useRef<AbortController | null>(null);
  const genSeq = useRef(0);
  const previewResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (previewResetTimer.current) clearTimeout(previewResetTimer.current);
      previewCtl.current?.abort();
      importCtl.current?.abort();
      uploadCtl.current?.abort();
      genCtl.current?.abort();
    };
  }, []);

  const askConfirm = useCallback((message: string) => {
    return new Promise<boolean>((resolve) => {
      if (!mountedRef.current) {
        resolve(false);
        return;
      }
      setConfirmBox({ message, resolve });
    });
  }, []);

  const settleConfirm = useCallback((ok: boolean) => {
    setConfirmBox((box) => {
      box?.resolve(ok);
      return null;
    });
  }, []);

  const markOutputsStale = useCallback(() => {
    setOutputsStale(true);
    setRowIssues({});
    setPreviewBusy(false);
    genCtl.current?.abort();
    genSeq.current += 1;
    setGenPhase('idle');
    setGenError(null);
    setPreflightGate(null);
  }, []);

  const resetPreviews = useCallback(() => {
    setPreviewPending(false);
    if (previewResetTimer.current) {
      clearTimeout(previewResetTimer.current);
      previewResetTimer.current = null;
    }
    setPreviewCache({});
    previewCtl.current?.abort();
    previewSeq.current += 1;
  }, []);

  /** 单元格编辑：立即失效生成结果，预览缓存去抖后失效，避免逐键打预览接口。 */
  const schedulePreviewReset = useCallback(() => {
    setPreviewPending(true);
    previewCtl.current?.abort();
    previewSeq.current+=1;
    if (previewResetTimer.current) clearTimeout(previewResetTimer.current);
    previewResetTimer.current = setTimeout(() => {
      if (!mountedRef.current) return;
      previewResetTimer.current = null;
      setPreviewCache({});
      setPreviewPending(false);
      previewCtl.current?.abort();
      previewSeq.current += 1;
    }, 400);
  }, []);

  /** 结构性输入（模板/映射/格式/绑定/导入）：生成结果与预览同时立即失效。 */
  const invalidateDerived = useCallback(() => {
    markOutputsStale();
    resetPreviews();
  }, [markOutputsStale, resetPreviews]);

  const applySpec = useCallback(
    (next: BatchSpec, opts?: { softPreview?: boolean }) => {
      setSpec(next);
      setSaveState('dirty');
      markOutputsStale();
      if (opts?.softPreview) schedulePreviewReset();
      else resetPreviews();
    },
    [markOutputsStale, resetPreviews, schedulePreviewReset],
  );

  /* ── 载入资源 ───────────────────────────────────── */

  const reloadResources = useCallback(async () => {
    setResourcesBusy(true);
    setResourcesError(null);
    try {
      const res = await services.resources();
      if (!mountedRef.current) return;
      setResources(res);
      setAssets(res.assets);
    } catch (e) {
      if (!mountedRef.current || isAbortErr(e)) return;
      setResourcesError(errText(e));
    } finally {
      if (mountedRef.current) setResourcesBusy(false);
    }
  }, [services]);

  useEffect(() => {
    void reloadResources();
  }, [reloadResources]);

  /* ── 同步校验 ───────────────────────────────────── */

  useEffect(() => {
    if (!template) {
      setIssues([]);
      return;
    }
    setIssues(services.validate(spec));
  }, [spec, template, services]);

  /* ── 预览（generation + Abort，旧结果不得覆盖当前行） ── */

  const alivePreview = useCallback((seq: number, ctl: AbortController) => {
    return mountedRef.current && seq === previewSeq.current && !ctl.signal.aborted;
  }, []);

  const loadPreviewRow = useCallback(
    async (rowId: string) => {
      if (!template || !spec) return;
      previewCtl.current?.abort();
      const ctl = new AbortController();
      previewCtl.current = ctl;
      const seq = (previewSeq.current += 1);
      setPreviewBusy(true);
      try {
        const pv = await services.preview(template, spec, rowId, assets, ctl.signal);
        if (!alivePreview(seq, ctl)) return;
        setPreviewCache((prev) => ({ ...prev, [rowId]: { preview: pv } }));
        setRowIssues((prev) => ({ ...prev, [rowId]: pv.issues }));
      } catch (e) {
        if (!alivePreview(seq, ctl) || isAbortErr(e)) return;
        setPreviewCache((prev) => ({ ...prev, [rowId]: { error: errText(e) } }));
        setRowIssues((prev) => ({
          ...prev,
          [rowId]: [
            {
              severity: 'error',
              code: 'preview_failed',
              message: errText(e),
              rowId,
            },
          ],
        }));
      } finally {
        if (mountedRef.current && seq === previewSeq.current) setPreviewBusy(false);
      }
    },
    [alivePreview, assets, services, spec, template],
  );

  /** 逐行串行预览（不做无上限 Promise.all）。 */
  const loadAllPreviews = useCallback(async () => {
    if (!template || !spec || spec.rows.length === 0) return;
    previewCtl.current?.abort();
    const ctl = new AbortController();
    previewCtl.current = ctl;
    const seq = (previewSeq.current += 1);
    setPreviewBusy(true);
    try {
      for (const row of spec.rows) {
        if (!alivePreview(seq, ctl)) return;
        try {
          const pv = await services.preview(template, spec, row.id, assets, ctl.signal);
          if (!alivePreview(seq, ctl)) return;
          setPreviewCache((prev) => ({ ...prev, [row.id]: { preview: pv } }));
          setRowIssues((prev) => ({ ...prev, [row.id]: pv.issues }));
        } catch (e) {
          if (!alivePreview(seq, ctl) || isAbortErr(e)) return;
          setPreviewCache((prev) => ({ ...prev, [row.id]: { error: errText(e) } }));
          setRowIssues((prev) => ({
            ...prev,
            [row.id]: [{ severity: 'error', code: 'preview_failed', message: errText(e), rowId: row.id }],
          }));
        }
      }
    } finally {
      if (mountedRef.current && seq === previewSeq.current) setPreviewBusy(false);
    }
  }, [alivePreview, assets, services, spec, template]);

  const rows = spec.rows;
  const currentRow: BatchRow | null = rows[rowIndex] ?? null;
  const currentRowId = currentRow?.id ?? '';

  useEffect(() => {
    if (!currentRowId||previewPending) return;
    const entry = previewCache[currentRowId];
    if (entry) return;
    void loadPreviewRow(currentRowId);
  }, [currentRowId, previewCache, loadPreviewRow,previewPending]);

  /* ── 目标 / 映射 ───────────────────────────────── */

  const targets: BatchTarget[] = useMemo(() => {
    if (!template) return [];
    return services.targets(template.design);
  }, [template, services]);

  const imageTargets = useMemo(() => targets.filter((t) => t.kind === 'image'), [targets]);

  useEffect(() => {
    if (imageTargets.length > 0 && !imageTargets.some((t) => t.elementId === overrideElementId)) {
      setOverrideElementId(imageTargets[0].elementId);
    }
  }, [imageTargets, overrideElementId]);

  const runSuggest = useCallback(() => {
    if (!template || !spec) return;
    const next = services.suggest(template.design, spec.columns);
    applySpec({ ...spec, bindings: next });
  }, [applySpec, services, spec, template]);

  const setBinding = useCallback(
    (elementId: string, patch: Partial<BatchBinding>) => {
      if (!spec) return;
      const exists = spec.bindings.some((b) => b.elementId === elementId);
      if (!exists) {
        const created: BatchBinding = {
          elementId,
          column: patch.column ?? '',
          required: patch.required ?? false,
          ...(patch.prefix !== undefined ? { prefix: patch.prefix } : {}),
          ...(patch.suffix !== undefined ? { suffix: patch.suffix } : {}),
          ...(patch.fit !== undefined ? { fit: patch.fit } : {}),
        };
        applySpec({ ...spec, bindings: [...spec.bindings, created] });
        return;
      }
      applySpec({
        ...spec,
        bindings: spec.bindings.map((b) => (b.elementId === elementId ? { ...b, ...patch } : b)),
      });
    },
    [applySpec, spec],
  );

  const setBindingFit = useCallback(
    (elementId: string, patch: Partial<TextFitPolicy>) => {
      if (!spec) return;
      applySpec({
        ...spec,
        bindings: spec.bindings.map((b) => {
          if (b.elementId !== elementId) return b;
          const base: TextFitPolicy = b.fit ?? { mode: 'shrink', minFontSize: 12, maxLines: 3, padding: 4 };
          return { ...b, fit: { ...base, ...patch } };
        }),
      });
    },
    [applySpec, spec],
  );

  const removeBinding = useCallback(
    (elementId: string) => {
      if (!spec) return;
      applySpec({ ...spec, bindings: spec.bindings.filter((b) => b.elementId !== elementId) });
    },
    [applySpec, spec],
  );

  const setImageOverride = useCallback(
    (rowId: string, elementId: string, assetId: string | null) => {
      if (!spec || !rowId || !elementId) return;
      const rest: BatchImageOverride[] = spec.imageOverrides.filter(
        (o) => !(o.rowId === rowId && o.elementId === elementId),
      );
      const imageOverrides: BatchImageOverride[] = assetId
        ? [...rest, { rowId, elementId, assetId }]
        : rest;
      applySpec({ ...spec, imageOverrides });
    },
    [applySpec, spec],
  );

  /* ── 表格编辑 ───────────────────────────────────── */

  const setCell = useCallback(
    (rowId: string, col: string, value: string) => {
      if (!spec) return;
      const capped = value.slice(0, BATCH_LIMITS.cellChars);
      applySpec(
        {
          ...spec,
          rows: spec.rows.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [col]: capped } } : r)),
        },
        { softPreview: true },
      );
    },
    [applySpec, spec],
  );

  const deleteRow = useCallback(
    (rowId: string) => {
      if (!spec) return;
      const nextRows = spec.rows.filter((r) => r.id !== rowId);
      applySpec({
        ...spec,
        rows: nextRows,
        imageOverrides: spec.imageOverrides.filter((o) => o.rowId !== rowId),
      });
      setRowIndex((i) => Math.max(0, Math.min(i, nextRows.length - 1)));
    },
    [applySpec, spec],
  );

  const addRow = useCallback(() => {
    if (!spec) return;
    if (spec.rows.length >= BATCH_LIMITS.rows) return;
    const values: Record<string,string> = Object.fromEntries(spec.columns.map(c=>[c,'']));
    applySpec({
      ...spec,
      rows: [...spec.rows, { id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, values }],
    });
    setRowIndex(spec.rows.length);
  }, [applySpec, spec]);

  /* ── 导入 / 上传 ───────────────────────────────── */

  const applyTable = useCallback(
    (table: BatchTable) => {
      const skuColumn = pickSkuColumn(table.columns);
      const bindings = template ? services.suggest(template.design, table.columns) : [];
      applySpec({
        ...spec,
        columns: table.columns,
        rows: table.rows,
        skuColumn,
        bindings,
        imageOverrides: [],
      });
      setRowIndex(0);
    },
    [applySpec, services, spec, template],
  );

  const onImportFile = useCallback(
    async (file: File) => {
      if (!file) return;
      if (spec.rows.length > 0) {
        const ok = await askConfirm('重新导入将替换当前表格数据、映射建议与图片绑定，已生成结果会失效。继续吗？');
        if (!ok || !mountedRef.current) return;
      }
      importCtl.current?.abort();
      const ctl = new AbortController();
      importCtl.current = ctl;
      setImportBusy(true);
      setImportError(null);
      try {
        const table = await services.importFile(file, ctl.signal);
        if (!mountedRef.current || ctl.signal.aborted) return;
        if (table.columns.length > BATCH_LIMITS.columns) {
          setImportError(`列数 ${table.columns.length} 超过上限 ${BATCH_LIMITS.columns}`);
          return;
        }
        if (table.rows.length > BATCH_LIMITS.rows) {
          setImportError(`行数 ${table.rows.length} 超过上限 ${BATCH_LIMITS.rows}，请拆分文件后重试`);
          return;
        }
        applyTable(table);
        setStep('data');
      } catch (e) {
        if (!mountedRef.current || isAbortErr(e)) return;
        setImportError(errText(e));
      } finally {
        if (mountedRef.current) setImportBusy(false);
      }
    },
    [applyTable, askConfirm, services, spec.rows.length],
  );

  const onUploadImages = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      uploadCtl.current?.abort();
      const ctl = new AbortController();
      uploadCtl.current = ctl;
      setUploadBusy(true);
      setUploadError(null);
      try {
        const list = await services.uploadImages(files, ctl.signal);
        if (!mountedRef.current || ctl.signal.aborted) return;
        setAssets((prev) => [...list, ...prev]);
      } catch (e) {
        if (!mountedRef.current || isAbortErr(e)) return;
        setUploadError(errText(e));
      } finally {
        if (mountedRef.current){
          try{const res=await services.resources();if(mountedRef.current){setResources(res);setAssets(res.assets);invalidateDerived();}}catch{}
          setUploadBusy(false);
        }
      }
    },
    [services,invalidateDerived],
  );

  /* ── 模板切换 ───────────────────────────────────── */

  const selectTemplate = useCallback(
    async (tpl: Template) => {
      if (template && tpl.id === template.id) return;
      if (template) {
        const ok = await askConfirm('切换模板会清空并重建字段映射，已生成结果将失效。继续吗？');
        if (!ok || !mountedRef.current) return;
      }
      saveSeq.current+=1;
      setDraftId(null);setDraftVersion(undefined);setSaveError(null);
      setTemplate(tpl);
      const nextSpec: BatchSpec = {
        ...spec,
        bindings: spec.columns.length > 0 ? services.suggest(tpl.design, spec.columns) : [],
        imageOverrides: [],
      };
      setSpec(nextSpec);
      setSaveState('dirty');
      invalidateDerived();
      setRowIndex(0);
      if (spec.columns.length > 0) setStep('data');
    },
    [askConfirm, invalidateDerived, services, spec, template],
  );

  /* ── 草稿 ───────────────────────────────────────── */

  const doSaveDraft = useCallback(
    async (mode: 'normal' | 'overwrite') => {
      if (!template) return;
      if (!draftName.trim()) {
        setSaveError('请先填写草稿名称');
        setSaveState('error');
        return;
      }
      const seq=saveSeq.current;
      const fingerprint=latestSave.current;
      setSaveState('saving');
      setSaveError(null);
      try {
        const saved = await services.saveDraft({
          id: mode==='normal'?draftId??undefined:undefined,
          name: draftName.trim()+(mode==='overwrite'?'（冲突副本）':''),
          templateId: template.id,
          spec,
          version: mode === 'normal' ? draftVersion : undefined,
        });
        if (!mountedRef.current||seq!==saveSeq.current) return;
        setDraftId(saved.id);
        setDraftVersion(saved.version);
        if(latestSave.current===fingerprint)setDraftName(saved.name);
        setSaveState(latestSave.current===fingerprint?'saved':'dirty');
        setResources((prev) =>
          prev
            ? {
                ...prev,
                drafts: [
                  {
                    id: saved.id,
                    name: saved.name,
                    templateName: saved.template.name,
                    rowCount: saved.spec.rows.length,
                    version: saved.version,
                    ownerId: saved.ownerId,
                    createdAt: saved.createdAt,
                    updatedAt: saved.updatedAt,
                  },
                  ...prev.drafts.filter((d) => d.id !== saved.id),
                ],
              }
            : prev,
        );
      } catch (e) {
        if (!mountedRef.current) return;
        setSaveError(errText(e));
        setSaveState(isConflictErr(e) ? 'conflict' : 'error');
      }
    },
    [draftId, draftName, draftVersion, services, spec, template],
  );

  const loadDraftIntoWorkspace = useCallback(
    async (id: string) => {
      if(saveState!=='saved'&&spec.rows.length&&!(await askConfirm('载入草稿将替换当前未保存的输入，继续吗？')))return;
      const seq=++saveSeq.current;
      setDraftsBusy(true);
      try {
        const draft: BatchDraft = await services.loadDraft(id);
        const refreshed=await services.resources();
        if (!mountedRef.current||seq!==saveSeq.current) return;
        setAssets(refreshed.assets);setResources(refreshed);
        setTemplate(draft.template);
        setSpec(draft.spec);
        setDraftId(draft.id);
        setDraftVersion(draft.version);
        setDraftName(draft.name);
        setSaveState('saved');
        setSaveError(null);
        invalidateDerived();
        setRowIndex(0);
        setDraftsOpen(false);
        setStep('data');
      } catch (e) {
        if (!mountedRef.current) return;
        setSaveError(`恢复草稿失败：${errText(e)}`);
        setSaveState('error');
      } finally {
        if (mountedRef.current) setDraftsBusy(false);
      }
    },
    [invalidateDerived, services, saveState, spec.rows.length, askConfirm],
  );

  const removeDraft = useCallback(
    async (id: string) => {
      const ok = await askConfirm('删除草稿后无法恢复，确认删除？');
      if (!ok || !mountedRef.current) return;
      setDraftsBusy(true);
      try {
        await services.deleteDraft(id);
        if (!mountedRef.current) return;
        setResources((prev) => (prev ? { ...prev, drafts: prev.drafts.filter((d) => d.id !== id) } : prev));
        if (draftId === id) {
          setDraftId(null);
          setDraftVersion(undefined);
          setSaveState('dirty');
        }
      } catch (e) {
        if (!mountedRef.current) return;
        setSaveError(`删除草稿失败：${errText(e)}`);
        setSaveState('error');
      } finally {
        if (mountedRef.current) setDraftsBusy(false);
      }
    },
    [askConfirm, draftId, services],
  );

  /* ── 生成 / 取消 / ZIP ─────────────────────────── */

  const cancelGenerate = useCallback(() => {
    genCtl.current?.abort();
  }, []);

  const startGenerate = useCallback(
    async (onlyValid: boolean) => {
      if (!template) return;
      if (spec.rows.length === 0) return;

      genCtl.current?.abort();
      const ctl = new AbortController();
      genCtl.current = ctl;
      const seq = (genSeq.current += 1);
      const isCurrent = () => mountedRef.current && seq === genSeq.current && !ctl.signal.aborted;

      setGenError(null);
      setPreflightGate(null);
      setZipError(null);

      /* 1. 逐行真实 preview 检查（串行，可取消） */
      setGenPhase('preflight');
      setProgress({ done: 0, total: spec.rows.length, success: 0, failed: 0, rowId: spec.rows[0]?.id ?? '' });
      const errMap: Record<string, BatchIssue[]> = {};
      const errorRowIds: string[] = [];
      for (let i = 0; i < spec.rows.length; i += 1) {
        if (!isCurrent()) {
          setGenPhase('cancelled');
          return;
        }
        const row = spec.rows[i];
        setProgress({ done: i, total: spec.rows.length, success: 0, failed: errorRowIds.length, rowId: row.id });
        try {
          const pv = await services.preview(template, spec, row.id, assets, ctl.signal);
          if (!isCurrent()) {
            setGenPhase('cancelled');
            return;
          }
          errMap[row.id] = pv.issues;
          setPreviewCache((prev) => ({ ...prev, [row.id]: { preview: pv } }));
          if (pv.issues.some((it) => it.severity === 'error')) errorRowIds.push(row.id);
        } catch (e) {
          if (ctl.signal.aborted || isAbortErr(e)) {
            setGenPhase('cancelled');
            return;
          }
          if (!isCurrent()) return;
          errMap[row.id] = [{ severity: 'error', code: 'preview_failed', message: errText(e), rowId: row.id }];
          errorRowIds.push(row.id);
        }
      }
      if (!isCurrent()) {
        setGenPhase('cancelled');
        return;
      }
      setRowIssues(errMap);

      /* 2. error 行不静默跳过：展示并让用户选择是否仅生成有效项 */
      if (errorRowIds.length > 0 && !onlyValid) {
        setGenPhase('idle');
        setPreflightGate({ errorRows: errorRowIds, total: spec.rows.length });
        return;
      }

      /* 3. 过滤无效行（仅在用户确认后） */
      let runSpec = spec;
      if (onlyValid && errorRowIds.length > 0) {
        const bad = new Set(errorRowIds);
        const validRows = spec.rows.filter((r) => !bad.has(r.id));
        if (validRows.length === 0) {
          setGenPhase('error');
          setGenError('所有行都存在错误，没有可生成的有效项');
          return;
        }
        runSpec = { ...spec, rows: validRows, imageOverrides:spec.imageOverrides.filter(o=>!bad.has(o.rowId)) };
      }

      /* 4. 生成由 services 串行控制，UI 不做无上限并发 */
      setGenPhase('running');
      setOutputs([]);
      setOutputsStale(false);
      try {
        const result = await services.generate(
          template,
          runSpec,
          assets,
          (p) => {
            if (!isCurrent()) return;
            setProgress(p);
          },
          ctl.signal,
        );
        if (!mountedRef.current||genSeq.current!==seq)return;
        setOutputs(result);
        if(ctl.signal.aborted){setGenPhase('cancelled');return;}
        setGenPhase('done');
      } catch (e) {
        if (!mountedRef.current) return;
        if (ctl.signal.aborted || isAbortErr(e)) {
          setGenPhase('cancelled');
          return;
        }
        if (seq !== genSeq.current) return;
        setGenError(errText(e));
        setGenPhase('error');
      }
    },
    [assets, services, spec, template],
  );

  const downloadZip = useCallback(async () => {
    const good = outputs.filter((o) => o.blob && !o.error);
    if (good.length === 0) return;
    setZipBusy(true);
    setZipError(null);
    try {
      await services.downloadZip(good, zipName.trim() || '批量导出');
    } catch (e) {
      if (!mountedRef.current) return;
      setZipError(errText(e));
    } finally {
      if (mountedRef.current) setZipBusy(false);
    }
  }, [outputs, services, zipName]);

  const downloadOne = useCallback((out: BatchOutput) => {
    if (!out.blob || out.error) return;
    const url = URL.createObjectURL(out.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = out.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  const openInEditor = useCallback(
    async (name: string, design: DesignDocument) => {
      try {
        await services.openProject(name, design, template?{templateId:template.id,spec,draftId:saveState==='saved'?draftId??undefined:undefined}:undefined);
      } catch (e) {
        if (!mountedRef.current) return;
        setGenError(`打开编辑器失败：${errText(e)}`);
      }
    },
    [services,template,spec,saveState,draftId],
  );

  /* ── 派生数据 ───────────────────────────────────── */

  const bindingByTarget = useMemo(() => {
    const map = new Map<string, BatchBinding>();
    for (const b of spec.bindings) map.set(b.elementId, b);
    return map;
  }, [spec.bindings]);

  const currentEntry = currentRowId ? previewCache[currentRowId] : undefined;
  const currentPreview = previewPending?null:currentEntry?.preview ?? null;
  const currentPreviewError = currentEntry?.error ?? null;
  const currentIssues = currentRowId ? rowIssues[currentRowId] ?? [] : [];

  const errorIssueCount = useMemo(
    () => issues.filter((i) => i.severity === 'error').length,
    [issues],
  );

  const errorRowCount = useMemo(() => {
    let n = 0;
    for (const row of spec.rows) {
      const list = rowIssues[row.id];
      if (list?.some((i) => i.severity === 'error')) n += 1;
    }
    return n;
  }, [rowIssues, spec.rows]);

  const goodOutputs = useMemo(() => outputs.filter((o) => o.blob && !o.error), [outputs]);
  const failedOutputs = useMemo(() => outputs.filter((o) => o.error), [outputs]);
  const pendingOutputs=outputs.filter(o=>!o.blob&&!o.error);

  const canGenerate =
    !!template &&
    spec.rows.length > 0 &&
    genPhase !== 'preflight' &&
    genPhase !== 'running';

  const generating = genPhase === 'preflight' || genPhase === 'running';

  const overrideForCurrent = useMemo(() => {
    if (!currentRowId || !overrideElementId) return '';
    const hit = spec.imageOverrides.find(
      (o) => o.rowId === currentRowId && o.elementId === overrideElementId,
    );
    return hit?.assetId ?? '';
  }, [currentRowId, overrideElementId, spec.imageOverrides]);

  useEffect(() => {
    setOverrideAssetId(overrideForCurrent);
  }, [overrideForCurrent]);

  /* ── 保存状态展示 ───────────────────────────────── */

  const saveLabel: Record<SaveState, string> = {
    dirty: '未保存',
    saving: '保存中',
    saved: '已保存',
    error: '保存失败',
    conflict: '版本冲突',
  };

  /* ── 渲染 ───────────────────────────────────────── */

  return (
    <div className="bw-root">
      {/* 顶栏 */}
      <header className="bw-header">
        <h2 className="bw-title">
          <Layers size={18} aria-hidden />
          批量工作区
        </h2>
        <span className="bw-hint">
          {user.name} · 商品海报制作
        </span>
        <div className="bw-header-spacer" />
        <input
          className="bw-draft-name"
          value={draftName}
          onChange={(e) => {
            setDraftName(e.target.value);
            setSaveState('dirty');
          }}
          placeholder="草稿名称"
          aria-label="草稿名称"
          disabled={generating}
        />
        <span className={`bw-save-state bw-ss-${saveState}`}>
          {saveState === 'saving' && <Loader size={12} className="bw-spin" aria-hidden />}
          {saveState === 'saved' && <Check size={12} aria-hidden />}
          {(saveState === 'error' || saveState === 'conflict') && <AlertCircle size={12} aria-hidden />}
          {saveLabel[saveState]}
        </span>
        {saveState === 'conflict' ? (
          <>
            <button
              type="button"
              className="bw-btn bw-btn-sm bw-btn-danger"
              onClick={() => void doSaveDraft('overwrite')}
              disabled={!template || generating}
            >
              另存为副本
            </button>
            <button
              type="button"
              className="bw-btn bw-btn-sm"
              onClick={() => draftId && void loadDraftIntoWorkspace(draftId)}
              disabled={!draftId || generating}
            >
              重新加载
            </button>
          </>
        ) : (
          <button
            type="button"
            className="bw-btn"
            onClick={() => void doSaveDraft('normal')}
            disabled={!template || saveState === 'saving' || generating}
            title="保存商品表、映射和模板快照"
          >
            <Save size={14} aria-hidden />
            保存草稿
          </button>
        )}
        <button type="button" className="bw-btn" onClick={() => setDraftsOpen(true)}>
          <FolderOpen size={14} aria-hidden />
          草稿
        </button>
      </header>

      {/* 步骤 */}
      <nav className="bw-steps" aria-label="批量流程">
        {STEP_LIST.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className={`bw-step${step === s.id ? ' bw-step-active' : ''}`}
            onClick={() => setStep(s.id)}
            aria-current={step === s.id}
          >
            <span className="bw-step-num">{i + 1}</span>
            {s.label}
            {i < STEP_LIST.length - 1 && <span className="bw-step-dot" aria-hidden />}
          </button>
        ))}
      </nav>

      <main className="bw-main">
        {/* 全局错误 */}
        {saveError && (
          <div className="bw-banner bw-banner-err" style={{ margin: '8px 16px 0' }}>
            <AlertCircle size={15} aria-hidden />
            <span>{saveError}</span>
            <div className="bw-banner-actions">
              <button type="button" className="bw-btn bw-btn-sm" onClick={() => setSaveError(null)}>
                关闭
              </button>
            </div>
          </div>
        )}
        {outputsStale && outputs.length > 0 && (
          <div className="bw-banner bw-banner-warn" style={{ margin: '8px 16px 0' }}>
            <TriangleAlert size={15} aria-hidden />
            <span>输入、映射或输出选项已变更，下方已生成结果已失效，不能下载或打开过时设计。请重新生成。</span>
          </div>
        )}

        {/* ── 步骤：模板 ─────────────────────────── */}
        {step === 'template' && (
          <section className="bw-pane">
            <div className="bw-panel">
              <div className="bw-panel-head">
                <h3>选择模板</h3>
                <span className="bw-hint">切换模板会清空映射并重建</span>
                <div className="bw-header-spacer" />
                <button
                  type="button"
                  className="bw-btn bw-btn-sm"
                  onClick={() => void reloadResources()}
                  disabled={resourcesBusy}
                >
                  <RefreshCw size={12} className={resourcesBusy ? 'bw-spin' : ''} aria-hidden />
                  刷新
                </button>
              </div>
              <div className="bw-panel-body">
                {resourcesError && (
                  <div className="bw-banner bw-banner-err">
                    <AlertCircle size={15} aria-hidden />
                    <span>{resourcesError}</span>
                    <div className="bw-banner-actions">
                      <button type="button" className="bw-btn bw-btn-sm" onClick={() => void reloadResources()}>
                        重试
                      </button>
                    </div>
                  </div>
                )}
                {resourcesBusy && !resources && (
                  <div className="bw-empty">
                    <Loader className="bw-spin" aria-hidden />
                    加载资源中…
                  </div>
                )}
                {resources && resources.templates.length === 0 && (
                  <div className="bw-empty">
                    <ImageIcon aria-hidden />
                    暂无可用模板
                  </div>
                )}
                {resources && resources.templates.length > 0 && (
                  <div className="bw-tpl-grid">
                    {sortTemplates(resources.templates).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className={`bw-tpl-card${template?.id === tpl.id ? ' bw-tpl-active' : ''}`}
                        onClick={() => void selectTemplate(tpl)}
                      >
                        <TemplateArt template={tpl}/>
                        <b>{tpl.name}</b>
                        <small>{tpl.category || tpl.style || '模板'}</small>
                        <div className="bw-tpl-meta">
                          {tpl.tags.slice(0, 3).map((t) => (
                            <span key={t} className="bw-badge">
                              {t}
                            </span>
                          ))}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ── 步骤：数据 ─────────────────────────── */}
        {step === 'data' && (
          <section className="bw-pane">
            <div className="bw-panel">
              <div className="bw-toolbar">
                <label className="bw-btn">
                  <Upload size={14} aria-hidden />
                  {importBusy ? '导入中…' : '导入 CSV / XLSX'}
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv"
                    style={{ display: 'none' }}
                    disabled={importBusy || generating}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void onImportFile(f);
                    }}
                  />
                </label>
                <button type="button" className="bw-btn" onClick={downloadCsvSample}>
                  <FileDown size={14} aria-hidden />
                  下载 CSV 数据模板
                </button>
                <button
                  type="button"
                  className="bw-btn"
                  onClick={addRow}
                  disabled={generating || spec.rows.length >= BATCH_LIMITS.rows || spec.columns.length === 0}
                >
                  <Plus size={14} aria-hidden />
                  加一行
                </button>
                <div className="bw-grow" />
                <span className="bw-badge">
                  <Sheet size={11} aria-hidden />
                  {spec.rows.length} / {BATCH_LIMITS.rows} 行 · {spec.columns.length} 列
                </span>
                {!template && <span className="bw-badge bw-badge-warn">请先选择模板</span>}
              </div>

              {(importError || uploadError) && (
                <div className="bw-banner bw-banner-err" style={{ margin: '8px 12px 0' }}>
                  <AlertCircle size={15} aria-hidden />
                  <span>{importError ?? uploadError}</span>
                  <div className="bw-banner-actions">
                    <button
                      type="button"
                      className="bw-btn bw-btn-sm"
                      onClick={() => {
                        setImportError(null);
                        setUploadError(null);
                      }}
                    >
                      关闭
                    </button>
                  </div>
                </div>
              )}

              <div className="bw-panel-body bw-pad-0" style={{ display: 'flex', flexDirection: 'column', gap: 0, padding: '0 12px 12px' }}>
                {spec.columns.length === 0 ? (
                  <div className="bw-empty">
                    <FileSpreadsheet aria-hidden />
                    尚未导入数据。可下载 CSV 模板填好后导入（上限 {BATCH_LIMITS.rows} 行 / {BATCH_LIMITS.columns} 列）。
                  </div>
                ) : (
                  <div className="bw-table-wrap" style={{ marginTop: 10 }}>
                    <table className="bw-table">
                      <thead>
                        <tr>
                          <th className="bw-col-row">#</th>
                          {spec.columns.map((c) => (
                            <th key={c}>{c}</th>
                          ))}
                          <th className="bw-col-ops" />
                        </tr>
                      </thead>
                      <tbody>
                        {spec.rows.map((row, i) => (
                          <tr key={row.id} className={i === rowIndex ? 'bw-row-active' : ''}>
                            <td className="bw-col-row">
                              <button
                                type="button"
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                                onClick={() => setRowIndex(i)}
                                title="设为当前预览行"
                              >
                                {i + 1}
                              </button>
                            </td>
                            {spec.columns.map((c) => (
                              <td key={c}>
                                <input
                                  className="bw-cell-input"
                                  value={row.values[c] ?? ''}
                                  disabled={generating}
                                  onChange={(e) => setCell(row.id, c, e.target.value)}
                                  aria-label={`第${i + 1}行 ${c}`}
                                />
                              </td>
                            ))}
                            <td className="bw-col-ops">
                              <button
                                type="button"
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                                onClick={() => deleteRow(row.id)}
                                disabled={generating}
                                title="删除此行"
                              >
                                <Trash2 size={12} aria-hidden />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ── 步骤：映射 ─────────────────────────── */}
        {step === 'mapping' && (
          <section className="bw-pane">
            <div className="bw-pane-row">
              <div className="bw-col bw-col-main">
                <div className="bw-panel">
                  <div className="bw-toolbar">
                    <h3 style={{ margin: 0, fontSize: 13 }}>字段映射</h3>
                    <span className="bw-hint">将表格列关联到海报中的文字和图片</span>
                    <div className="bw-grow" />
                    <button
                      type="button"
                      className="bw-btn bw-btn-sm"
                      onClick={runSuggest}
                      disabled={!template || spec.columns.length === 0 || generating}
                    >
                      <RefreshCw size={12} aria-hidden />
                      自动建议
                    </button>
                  </div>
                  <div className="bw-panel-body">
                    {!template ? (
                      <div className="bw-empty">
                        <Layers aria-hidden />
                        请先在「模板」步骤选择模板
                      </div>
                    ) : targets.length === 0 ? (
                      <div className="bw-empty">
                        <LinkIcon aria-hidden />
                        该模板没有可绑定的目标元素
                      </div>
                    ) : (
                      <div className="bw-map-list">
                        {targets.map((t) => {
                          const b = bindingByTarget.get(t.elementId);
                          if (t.kind === 'image') {
                            return (
                              <div key={t.elementId} className="bw-map-item">
                                <div className="bw-map-head">
                                  <ImageIcon size={13} aria-hidden />
                                  <b>{t.name || t.elementId}</b>
                                  <small title={t.elementId}>可编辑图层</small>
                                  <span className="bw-badge bw-badge-info">图片</span>
                                  <span className="bw-hint">图片目标：按文件名/ID 自动解析，可在「图片」中按行手动绑定</span>
                                </div>
                                <div className="bw-map-ctrls">
                                  <label className="bw-field"><span>图片列</span><select aria-label={`${t.name}的图片列`} className="bw-select" value={b?.column??''} disabled={generating} onChange={e=>e.target.value?setBinding(t.elementId,{column:e.target.value,required:b?.required??true}):removeBinding(t.elementId)}><option value="">保留模板图片 / 手动指定</option>{spec.columns.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
                                  <label><input type="checkbox" checked={b?.required??false} disabled={!b||generating} onChange={e=>setBinding(t.elementId,{required:e.target.checked})}/> 必填图片</label>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div key={t.elementId} className={`bw-map-item${b?.required ? ' bw-map-req' : ''}`}>
                              <div className="bw-map-head">
                                <span aria-hidden>T</span>
                                <b>{t.name || t.elementId}</b>
                                <small title={t.elementId}>可编辑图层</small>
                                <span className="bw-badge">文字</span>
                                {t.sample && <span className="bw-map-sample">示例：{t.sample}</span>}
                                <div className="bw-header-spacer" />
                                {b ? (
                                  <button
                                    type="button"
                                    className="bw-btn bw-btn-ghost bw-btn-sm"
                                    onClick={() => removeBinding(t.elementId)}
                                    disabled={generating}
                                    title="解除绑定"
                                  >
                                    <Unlink size={12} aria-hidden />
                                  </button>
                                ) : (
                                  <span className="bw-badge bw-badge-warn">未绑定</span>
                                )}
                              </div>
                              <div className="bw-map-ctrls">
                                <label className="bw-field">
                                  <span>列</span>
                                  <select
                                    className="bw-select bw-select-sm"
                                    value={b?.column ?? ''}
                                    disabled={generating}
                                    onChange={(e) => {
                                      const col = e.target.value;
                                      if (!col) removeBinding(t.elementId);
                                      else
                                        setBinding(t.elementId, {
                                          column: col,
                                          required: b?.required ?? false,
                                        });
                                    }}
                                  >
                                    <option value="">不绑定</option>
                                    {spec.columns.map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="bw-check">
                                  <input
                                    type="checkbox"
                                    checked={b?.required ?? false}
                                    disabled={!b || generating}
                                    onChange={(e) => setBinding(t.elementId, { required: e.target.checked })}
                                  />
                                  必填
                                </label>
                                <label className="bw-field">
                                  <span>前缀</span>
                                  <input
                                    className="bw-input bw-input-sm"
                                    style={{ width: 90 }}
                                    value={b?.prefix ?? ''}
                                    disabled={!b || generating}
                                    onChange={(e) => setBinding(t.elementId, { prefix: e.target.value })}
                                  />
                                </label>
                                <label className="bw-field">
                                  <span>后缀</span>
                                  <input
                                    className="bw-input bw-input-sm"
                                    style={{ width: 90 }}
                                    value={b?.suffix ?? ''}
                                    disabled={!b || generating}
                                    onChange={(e) => setBinding(t.elementId, { suffix: e.target.value })}
                                  />
                                </label>
                              </div>
                              {b && (
                                <div className="bw-fit-row">
                                  <span>文字适配</span>
                                  <select
                                    className="bw-select bw-select-sm"
                                    value={b.fit?.mode ?? 'shrink'}
                                    disabled={generating}
                                    onChange={(e) =>
                                      setBindingFit(t.elementId, { mode: e.target.value as TextFitPolicy['mode'] })
                                    }
                                  >
                                    {FIT_MODE_OPTIONS.map((o) => (
                                      <option key={o.value} value={o.value}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                  <label className="bw-field">
                                    <span>最小字号</span>
                                    <input
                                      type="number"
                                      className="bw-input bw-input-sm"
                                      min={1}
                                      max={2000}
                                      value={b.fit?.minFontSize ?? 12}
                                      disabled={generating}
                                      onChange={(e) => setBindingFit(t.elementId, { minFontSize: Number(e.target.value) || 12 })}
                                    />
                                  </label>
                                  <label className="bw-field">
                                    <span>最大行数</span>
                                    <input
                                      type="number"
                                      className="bw-input bw-input-sm"
                                      min={1}
                                      max={50}
                                      value={b.fit?.maxLines ?? 3}
                                      disabled={generating}
                                      onChange={(e) => setBindingFit(t.elementId, { maxLines: Number(e.target.value) || 1 })}
                                    />
                                  </label>
                                  <label className="bw-field">
                                    <span>安全边距</span>
                                    <input
                                      type="number"
                                      className="bw-input bw-input-sm"
                                      min={0}
                                      max={500}
                                      value={b.fit?.padding ?? 4}
                                      disabled={generating}
                                      onChange={(e) => setBindingFit(t.elementId, { padding: Number(e.target.value) || 0 })}
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bw-col bw-col-side" style={{ maxWidth: 300 }}>
                <div className="bw-panel">
                  <div className="bw-panel-head">
                    <h3>输出命名 / 选项</h3>
                  </div>
                  <div className="bw-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label className="bw-field-label">
                      <span>SKU 列</span>
                      <select
                        className="bw-select"
                        value={spec.skuColumn}
                        disabled={generating}
                        onChange={(e) => applySpec({ ...spec, skuColumn: e.target.value })}
                      >
                        <option value="">（未选择）</option>
                        {spec.columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="bw-field-label">
                      <span>文件名规则</span>
                      <input
                        className="bw-input"
                        value={spec.filenamePattern}
                        disabled={generating}
                        onChange={(e) => applySpec({ ...spec, filenamePattern: e.target.value })}
                        placeholder="{sku}-{名称}"
                      />
                      <span className="bw-hint">{'可用 {列名} 占位符，如 {sku}_{名称}'}</span>
                    </label>
                    <label className="bw-field-label">
                      <span>格式</span>
                      <select
                        className="bw-select"
                        value={spec.format}
                        disabled={generating}
                        onChange={(e) => applySpec({ ...spec, format: e.target.value as BatchSpec['format'] })}
                      >
                        {FORMAT_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="bw-field-label">
                      <span>倍率</span>
                      <select
                        className="bw-select"
                        value={String(spec.scale)}
                        disabled={generating}
                        onChange={(e) => applySpec({ ...spec, scale: Number(e.target.value) || 1 })}
                      >
                        {SCALE_OPTIONS.map((s) => (
                          <option key={s} value={String(s)}>
                            {s}x
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="bw-divider" />
                    <div className="bw-hint">
                      文件名 / 格式 / 倍率变更会使已生成结果失效。草稿保存仅保存输入，不保存生成结果。
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── 步骤：图片 ─────────────────────────── */}
        {step === 'images' && (
          <section className="bw-pane">
            <div className="bw-pane-row">
              <div className="bw-col bw-col-main">
                <div className="bw-panel">
                  <div className="bw-toolbar">
                    <label className="bw-btn">
                      <ImagePlus size={14} aria-hidden />
                      {uploadBusy ? '上传中…' : '批量上传图片'}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        style={{ display: 'none' }}
                        disabled={uploadBusy || generating}
                        onChange={(e) => {
                          const list = Array.from(e.target.files ?? []);
                          e.target.value = '';
                          if (list.length > 0) void onUploadImages(list);
                        }}
                      />
                    </label>
                    <div className="bw-grow" />
                    <span className="bw-badge">
                      <ImageIcon size={11} aria-hidden />
                      {assets.length} 个素材
                    </span>
                  </div>
                  <div className="bw-upload-strip" style={{ margin: '10px 12px 0' }}>
                    <Upload size={16} aria-hidden />
                    <p style={{ margin: 0 }}>
                      自动解析按文件名或素材 ID 由预览/生成服务完成；此处仅提供手动指定，不会按上传顺序绑定。
                    </p>
                  </div>
                  <div className="bw-panel-body">
                    {uploadError && (
                      <div className="bw-banner bw-banner-err" style={{ marginBottom: 8 }}>
                        <AlertCircle size={15} aria-hidden />
                        <span>{uploadError}</span>
                        <div className="bw-banner-actions">
                          <button type="button" className="bw-btn bw-btn-sm" onClick={() => setUploadError(null)}>
                            关闭
                          </button>
                        </div>
                      </div>
                    )}
                    {assets.length === 0 ? (
                      <div className="bw-empty">
                        <ImageIcon aria-hidden />
                        暂无素材，可先批量上传
                      </div>
                    ) : (
                      <div className="bw-asset-grid">
                        {assets.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            className={`bw-asset-card${overrideAssetId === a.id ? ' bw-asset-active' : ''}`}
                            onClick={() => setOverrideAssetId(a.id)}
                            title={`${a.name}\n${a.id}`}
                          >
                            <AssetImage className="bw-asset-thumb" src={a.url} thumbnail alt={a.name} loading="lazy" />
                            <small>{a.name}</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bw-col bw-col-side" style={{ maxWidth: 340 }}>
                <div className="bw-panel">
                  <div className="bw-panel-head">
                    <h3>手动图片绑定</h3>
                  </div>
                  <div className="bw-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="bw-hint">
                      当前行：{currentRow ? `第 ${rowIndex + 1} 行` : '（无数据行）'}
                      {spec.skuColumn && currentRow
                        ? ` · ${spec.skuColumn}=${currentRow.values[spec.skuColumn] ?? ''}`
                        : ''}
                    </div>
                    <label className="bw-field-label">
                      <span>图片目标元素</span>
                      <select
                        className="bw-select"
                        value={overrideElementId}
                        onChange={(e) => setOverrideElementId(e.target.value)}
                      >
                        {imageTargets.length === 0 && <option value="">（模板无图片目标）</option>}
                        {imageTargets.map((t) => (
                          <option key={t.elementId} value={t.elementId}>
                            {t.name || t.elementId}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="bw-field-label">
                      <span>素材</span>
                      <select
                        className="bw-select"
                        value={overrideAssetId}
                        onChange={(e) => setOverrideAssetId(e.target.value)}
                      >
                        <option value="">（使用自动解析）</option>
                        {assets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} · {a.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="bw-btn bw-btn-primary"
                        disabled={!currentRowId || !overrideElementId || !overrideAssetId || generating}
                        onClick={() => setImageOverride(currentRowId, overrideElementId, overrideAssetId)}
                      >
                        <Check size={14} aria-hidden />
                        绑定到当前行
                      </button>
                      <button
                        type="button"
                        className="bw-btn"
                        disabled={!currentRowId || !overrideElementId || !overrideForCurrent || generating}
                        onClick={() => setImageOverride(currentRowId, overrideElementId, null)}
                      >
                        <Unlink size={14} aria-hidden />
                        取消绑定
                      </button>
                    </div>
                    <div className="bw-divider" />
                    <div className="bw-hint">已设置的手动绑定</div>
                    <div className="bw-override-list">
                      {spec.imageOverrides.length === 0 && <div className="bw-hint">（暂无）</div>}
                      {spec.imageOverrides.map((o) => {
                        const rowIdx = spec.rows.findIndex((r) => r.id === o.rowId);
                        const asset = assets.find((a) => a.id === o.assetId);
                        return (
                          <div key={`${o.rowId}:${o.elementId}`} className="bw-override-item">
                            <span className="bw-badge bw-badge-accent">行 {rowIdx + 1 > 0 ? rowIdx + 1 : '?'}</span>
                            <span>{o.elementId}</span>
                            <span className="bw-hint">{asset?.name ?? o.assetId}</span>
                            <div className="bw-header-spacer" />
                            <button
                              type="button"
                              className="bw-btn bw-btn-ghost bw-btn-sm"
                              disabled={generating}
                              onClick={() => setImageOverride(o.rowId, o.elementId, null)}
                            >
                              <X size={12} aria-hidden />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── 步骤：预览 ─────────────────────────── */}
        {step === 'preview' && (
          <section className="bw-pane">
            <div className="bw-pane-row">
              <div className="bw-col bw-col-thumbs">
                <div className="bw-panel" style={{ height: '100%' }}>
                  <div className="bw-panel-head">
                    <h3>缩略图</h3>
                    <div className="bw-header-spacer" />
                    <button
                      type="button"
                      className="bw-btn bw-btn-ghost bw-btn-sm"
                      title="串行刷新全部缩略图"
                      disabled={previewBusy || spec.rows.length === 0 || generating}
                      onClick={() => void loadAllPreviews()}
                    >
                      <RefreshCw size={12} className={previewBusy ? 'bw-spin' : ''} aria-hidden />
                    </button>
                  </div>
                  <div className="bw-panel-body">
                    {spec.rows.length === 0 ? (
                      <div className="bw-empty">无数据</div>
                    ) : (
                      <div className="bw-thumb-list">
                        {spec.rows.map((row, i) => {
                          const entry = previewCache[row.id];
                          const hasErr = !!entry?.error || (rowIssues[row.id]?.some((x) => x.severity === 'error') ?? false);
                          return (
                            <button
                              key={row.id}
                              type="button"
                              className={`bw-thumb-item${i === rowIndex ? ' bw-thumb-active' : ''}`}
                              onClick={() => setRowIndex(i)}
                            >
                              {entry?.preview ? (
                                <img className="bw-thumb-img" src={entry.preview.thumbnail} alt={`第${i + 1}行`} />
                              ) : (
                                <div className="bw-thumb-ph">
                                  {entry?.error ? <AlertCircle size={14} aria-hidden /> : <ImageIcon size={14} aria-hidden />}
                                </div>
                              )}
                              <small>
                                {i + 1}
                                {hasErr ? ' · 异常' : ''}
                              </small>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bw-col bw-col-main">
                <div className="bw-panel" style={{ height: '100%' }}>
                  <div className="bw-toolbar">
                    <div className="bw-nav-row">
                      <button
                        type="button"
                        className="bw-btn bw-btn-sm"
                        disabled={rowIndex <= 0}
                        onClick={() => setRowIndex((i) => Math.max(0, i - 1))}
                        title="上一行"
                      >
                        <ChevronLeft size={12} aria-hidden />
                        上一
                      </button>
                      <span className="bw-pos">
                        {rows.length > 0 ? rowIndex + 1 : 0} / {rows.length}
                      </span>
                      <button
                        type="button"
                        className="bw-btn bw-btn-sm"
                        disabled={rowIndex >= rows.length - 1}
                        onClick={() => setRowIndex((i) => Math.min(rows.length - 1, i + 1))}
                        title="下一"
                      >
                        下一
                        <ChevronRight size={12} aria-hidden />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="bw-btn bw-btn-sm"
                      disabled={!currentPreview || generating}
                      onClick={() =>
                        currentPreview &&
                        void openInEditor(
                          currentRow?.values[spec.skuColumn] || `第${rowIndex + 1}行`,
                          currentPreview.design,
                        )
                      }
                    >
                      <Layers size={12} aria-hidden />
                      在编辑器中打开
                    </button>
                    <div className="bw-grow" />
                    {previewBusy && (
                      <span className="bw-badge bw-badge-info">
                        <Loader size={11} className="bw-spin" aria-hidden />
                        预览中
                      </span>
                    )}
                    {currentIssues.some((x) => x.severity === 'error') && (
                      <span className="bw-badge bw-badge-err">
                        <AlertCircle size={11} aria-hidden />
                        当前行有异常
                      </span>
                    )}
                  </div>
                  <div className="bw-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 220 }}>
                    <div className="bw-preview-stage">
                      {currentPreview ? (
                        <img src={currentPreview.thumbnail} alt={`第${rowIndex + 1}行预览`} />
                      ) : (
                        <div className="bw-preview-empty">
                          {currentPreviewError ? (
                            <div>
                              <AlertCircle size={18} aria-hidden />
                              <p style={{ margin: '6px 0' }}>{currentPreviewError}</p>
                              <button type="button" className="bw-btn bw-btn-sm" onClick={() => void loadPreviewRow(currentRowId)}>
                                重试
                              </button>
                            </div>
                          ) : previewBusy ? (
                            <span>
                              <Loader size={16} className="bw-spin" aria-hidden /> 加载预览…
                            </span>
                          ) : (
                            '暂无预览'
                          )}
                        </div>
                      )}
                      {previewBusy && currentPreview && (
                        <div className="bw-preview-loading">
                          <Loader size={14} className="bw-spin" aria-hidden />
                          刷新中…
                        </div>
                      )}
                    </div>

                    {currentIssues.length > 0 && (
                      <div className="bw-issue-list">
                        {currentIssues.map((it, idx) => (
                          <div
                            key={`${it.code}-${idx}`}
                            className={`bw-issue ${it.severity === 'error' ? 'bw-issue-err' : 'bw-issue-warn'}`}
                          >
                            {it.severity === 'error' ? <AlertCircle size={12} aria-hidden /> : <TriangleAlert size={12} aria-hidden />}
                            <span>
                              {it.message} <code>{it.code}</code>
                              {it.elementId ? <code> · {it.elementId}</code> : null}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bw-col bw-col-side" style={{ maxWidth: 280 }}>
                <div className="bw-panel" style={{ height: '100%' }}>
                  <div className="bw-panel-head">
                    <h3>编辑当前商品</h3>
                  </div>
                  <div className="bw-panel-body">
                    {!currentRow ? (
                      <div className="bw-empty">无数据行</div>
                    ) : (
                      <div className="bw-row-edit">
                        {spec.columns.map((c) => (
                          <div key={c} className="bw-row-edit-item">
                            <label htmlFor={`row-edit-${c}`}>{c}</label>
                            <input
                              id={`row-edit-${c}`}
                              value={currentRow.values[c] ?? ''}
                              disabled={generating}
                              onChange={(e) => setCell(currentRow.id, c, e.target.value)}
                            />
                          </div>
                        ))}
                        {imageTargets.length > 0 && (
                          <>
                            <div className="bw-divider" />
                            <div className="bw-hint">当前行图片绑定</div>
                            {imageTargets.map((t) => {
                              const hit = spec.imageOverrides.find(
                                (o) => o.rowId === currentRow.id && o.elementId === t.elementId,
                              );
                              return (
                                <div key={t.elementId} className="bw-row-edit-item">
                                  <label>{t.name || t.elementId}</label>
                                  <select
                                    className="bw-select"
                                    value={hit?.assetId ?? ''}
                                    disabled={generating}
                                    onChange={(e) => setImageOverride(currentRow.id, t.elementId, e.target.value || null)}
                                  >
                                    <option value="">自动解析</option>
                                    {assets.map((a) => (
                                      <option key={a.id} value={a.id}>
                                        {a.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── 步骤：生成 ─────────────────────────── */}
        {step === 'output' && (
          <section className="bw-pane">
            {onCreateJob&&<section className="bw-panel bj-launch"><h3>生产任务 · 结果保存到服务器</h3><p>每件商品生成后立即保存，可刷新恢复、继续未完成商品，并重新下载历史结果。结果保留 14 天，单任务最多 128 MB。</p><button type="button" className="bw-btn bw-btn-primary" disabled={jobBusy||generating||!template||!spec.rows.length} onClick={()=>{if(!template)return;setJobBusy(true);setJobError('');void onCreateJob({name:draftName.trim()||'未命名批次',templateId:template.id,spec:structuredClone(spec),draftId:saveState==='saved'?draftId??undefined:undefined,draftVersion:saveState==='saved'?draftVersion:undefined}).catch(e=>setJobError(errText(e))).finally(()=>setJobBusy(false));}}>{jobBusy?'正在创建生产任务…':'创建生产任务'}</button>{jobError&&<p role="alert" className="bj-error">{jobError}</p>}</section>}
            <TemporaryBatchOutputPanel {...{spec, template, outputs, outputsStale, generating, canGenerate, genPhase, progress, preflightGate, genError, zipError, zipBusy, zipName, goodOutputs, failedOutputs, pendingOutputs, errorRowCount, errorIssueCount, issues, cancelGenerate, startGenerate, setPreflightGate, setGenError, downloadZip, downloadOne, openInEditor, setZipName}} />
          </section>
        )}
      </main>

      {/* 草稿对话框 */}
      {draftsOpen && (
        <div className="bw-overlay" role="dialog" aria-modal="true" aria-label="草稿">
          <div className="bw-dialog">
            <div className="bw-dialog-head">
              <FolderOpen size={16} aria-hidden />
              <h3>草稿</h3>
              <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => setDraftsOpen(false)}>
                <X size={14} aria-hidden />
              </button>
            </div>
            <div className="bw-dialog-body">
              <div className="bw-hint">
                草稿保存商品数据、映射和模板快照。生成的图片仅保留在本次页面中，请及时下载。
              </div>
              {draftsBusy && (
                <div className="bw-hint">
                  <Loader size={12} className="bw-spin" aria-hidden /> 处理中…
                </div>
              )}
              {resources && resources.drafts.length === 0 && <div className="bw-empty">暂无草稿</div>}
              {resources?.drafts.map((d) => (
                <div key={d.id} className="bw-draft-item">
                  <div className="bw-grow">
                    <b>{d.name}</b>
                    <small>
                      {d.templateName} · {d.rowCount} 行 · v{d.version} · {formatTime(d.updatedAt)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="bw-btn bw-btn-sm"
                    disabled={draftsBusy}
                    onClick={() => void loadDraftIntoWorkspace(d.id)}
                  >
                    <FolderOpen size={12} aria-hidden />
                    恢复
                  </button>
                  <button
                    type="button"
                    className="bw-btn bw-btn-sm bw-btn-danger"
                    disabled={draftsBusy}
                    onClick={() => void removeDraft(d.id)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
            <div className="bw-dialog-foot">
              <button
                type="button"
                className="bw-btn bw-btn-sm"
                onClick={() => void reloadResources()}
                disabled={resourcesBusy}
              >
                <RefreshCw size={12} aria-hidden />
                刷新列表
              </button>
              <button type="button" className="bw-btn" onClick={() => setDraftsOpen(false)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 确认框 */}
      {confirmBox && (
        <div className="bw-overlay" role="dialog" aria-modal="true" aria-label="确认">
          <div className="bw-dialog" style={{ width: 'min(400px,100%)' }}>
            <div className="bw-dialog-head">
              <TriangleAlert size={16} aria-hidden />
              <h3>请确认</h3>
            </div>
            <div className="bw-dialog-body">{confirmBox.message}</div>
            <div className="bw-dialog-foot">
              <button type="button" className="bw-btn" onClick={() => settleConfirm(false)}>
                取消
              </button>
              <button type="button" className="bw-btn bw-btn-primary" onClick={() => settleConfirm(true)}>
                确认
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
