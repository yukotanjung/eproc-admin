import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { useFormValidation } from '~/lib/hooks/useFormValidation'
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Edit3,
  Layers,
  Milestone,
  Plus,
  Trash2,
} from 'lucide-react'
import { PageHeader } from '~/components/layouts/PageHeader'
import {
  Badge,
  Button,
  ConfirmDialog,
  DataState,
  DatePicker,
  FieldLabel,
  FieldSelect,
  FormDialog,
  Frame,
  FrameHeader,
  Panel,
  RefreshButton,
  SearchInput,
  StatusBadge,
  Switch,
  fieldBase,
  useToast,
} from '~/components/ui'
import {
  type GatingMode,
  type PreviewScheduleStageItem,
  type ProcurementMethod,
  type ProcurementMethodPayload,
  type ProcurementMethodStage,
  type ProcurementMethodStagePayload,
  type ProcurementStage,
  type ProcurementStagePayload,
  type VendorActionType,
  procurementMethodApi,
  procurementMethodQueries,
  procurementStageApi,
  procurementStageQueries,
} from '~/integrations/api'
import { getApiErrorMessage } from '~/lib/utils/error'
import { formatDate, toInputDate } from '~/lib/utils/format'

type ActiveTab = 'methods' | 'master-stages'

const emptyStageForm: ProcurementMethodStagePayload = {
  procurementStageId: 0,
  sequence: 1,
  name: '',
  durationDays: 1,
  dayType: 'working_day',
  requiresFile: false,
  isPublic: true,
  gatingMode: 'none',
  description: '',
  isActive: true,
}

const emptyMasterStageForm: ProcurementStagePayload = {
  code: '',
  name: '',
  processKey: '',
  defaultDurationDays: 1,
  defaultDayType: 'working_day',
  defaultRequiresFile: false,
  defaultIsPublic: true,
  defaultGatingMode: 'none',
  description: '',
  isActive: true,
}

const GATING_MODE_FALLBACK_OPTIONS: { value: GatingMode; label: string }[] = [
  { value: 'none', label: 'Tanpa Gerbang' },
  { value: 'vendor_submitted', label: 'Wajib Submit Vendor' },
  { value: 'admin_passed', label: 'Wajib Lolos Verifikasi Admin' },
]

function gatingBadgeTone(mode?: GatingMode | string): 'neutral' | 'amber' | 'rose' {
  if (mode === 'admin_passed') return 'rose'
  if (mode === 'vendor_submitted') return 'amber'
  return 'neutral'
}

function actionBadgeTone(
  actionType?: VendorActionType | string,
): 'neutral' | 'sky' | 'emerald' | 'amber' {
  switch (actionType) {
    case 'upload_files':
    case 'form_and_upload':
      return 'sky'
    case 'form_input':
    case 'confirm_action':
      return 'emerald'
    case 'qa_forum':
      return 'amber'
    default:
      return 'neutral'
  }
}

export function ProcurementMethodsPage() {
  const toast = useToast()
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<ActiveTab>('methods')

  const [search, setSearch] = useState('')
  const trimmedSearch = search.trim()
  const methodsQuery = useQuery(
    procurementMethodQueries.list({
      all: true,
      filter: trimmedSearch ? { name: trimmedSearch } : undefined,
    }),
  )
  const methods = methodsQuery.data?.result ?? []

  const [masterStageSearch, setMasterStageSearch] = useState('')
  const trimmedMasterStageSearch = masterStageSearch.trim()
  const masterStagesQuery = useQuery(
    procurementStageQueries.list({
      all: true,
      search: trimmedMasterStageSearch || undefined,
    }),
  )
  const allMasterStagesQuery = useQuery(procurementStageQueries.list({ all: true }))
  const registryQuery = useQuery(procurementStageQueries.registry())

  const masterStages = masterStagesQuery.data?.result ?? []
  const allMasterStages = allMasterStagesQuery.data?.result ?? []
  const registryProcesses = registryQuery.data?.result?.processes ?? []
  const gatingModeOptions = useMemo(() => {
    const items = registryQuery.data?.result?.gatingModes ?? []
    if (items.length === 0) return GATING_MODE_FALLBACK_OPTIONS
    return items.map((g) => ({ value: g.key, label: g.label }))
  }, [registryQuery.data])

  const [selectedId, setSelectedId] = useState<number>(0)

  useEffect(() => {
    if (!selectedId && methods.length > 0) {
      setSelectedId(methods[0].id)
    }
  }, [methods, selectedId])

  const selectedMethod = methods.find((m) => m.id === selectedId) ?? null
  const stagesQuery = useQuery(procurementMethodQueries.stages(selectedId))
  const stages = stagesQuery.data?.result ?? []

  const [methodModalOpen, setMethodModalOpen] = useState(false)
  const [editingMethod, setEditingMethod] = useState<ProcurementMethod | null>(null)
  const [methodForm, setMethodForm] = useState<ProcurementMethodPayload>({
    name: '',
    description: '',
    isActive: true,
  })
  const [savingMethod, setSavingMethod] = useState(false)
  const [deletingMethod, setDeletingMethod] = useState<ProcurementMethod | null>(null)

  const methodFormValidation = useFormValidation(
    z.object({
      name: z.string().trim().min(1, 'Nama metode pengadaan wajib diisi'),
    }),
  )

  const stageFormValidation = useFormValidation(
    z.object({
      procurementStageId: z.number().min(1, 'Master tahapan wajib dipilih'),
      sequence: z.number().min(1, 'Urutan minimal 1'),
      durationDays: z.number().min(1, 'Durasi minimal 1 hari'),
      name: z.string().trim().min(1, 'Nama tahapan wajib diisi'),
    }),
  )

  const masterStageFormValidation = useFormValidation(
    z.object({
      name: z.string().trim().min(1, 'Nama master tahapan wajib diisi'),
      processKey: z.string().trim().min(1, 'Process Key wajib dipilih'),
      defaultDurationDays: z.number().min(1, 'Durasi default minimal 1 hari'),
    }),
  )

  const openCreateMethod = () => {
    methodFormValidation.clearErrors()
    setEditingMethod(null)
    setMethodForm({ name: '', description: '', isActive: true })
    setMethodModalOpen(true)
  }

  const openEditMethod = (m: ProcurementMethod) => {
    methodFormValidation.clearErrors()
    setEditingMethod(m)
    setMethodForm({
      name: m.name,
      description: m.description || '',
      isActive: m.isActive !== false,
    })
    setMethodModalOpen(true)
  }

  const handleSaveMethod = async () => {
    const parsed = methodFormValidation.validate({ name: methodForm.name })
    if (!parsed.success) return
    setSavingMethod(true)
    try {
      if (editingMethod) {
        await procurementMethodApi.update(editingMethod.id, methodForm)
        toast.push({ title: 'Metode pengadaan diperbarui', tone: 'success' })
      } else {
        const res = await procurementMethodApi.create(methodForm)
        toast.push({ title: 'Metode pengadaan ditambahkan', tone: 'success' })
        if (res.result?.id) setSelectedId(res.result.id)
      }
      setMethodModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['procurement-methods'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menyimpan metode pengadaan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    } finally {
      setSavingMethod(false)
    }
  }

  const handleDeleteMethod = async () => {
    if (!deletingMethod) return
    try {
      await procurementMethodApi.remove(deletingMethod.id)
      toast.push({ title: 'Metode pengadaan dihapus', tone: 'info' })
      if (selectedId === deletingMethod.id) setSelectedId(0)
      setDeletingMethod(null)
      queryClient.invalidateQueries({ queryKey: ['procurement-methods'] })
      queryClient.invalidateQueries({ queryKey: ['procurement-stages'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menghapus metode pengadaan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    }
  }

  const [stageModalOpen, setStageModalOpen] = useState(false)
  const [editingStage, setEditingStage] = useState<ProcurementMethodStage | null>(null)
  const [stageForm, setStageForm] = useState<ProcurementMethodStagePayload>(emptyStageForm)
  const [savingStage, setSavingStage] = useState(false)
  const [deletingStage, setDeletingStage] = useState<ProcurementMethodStage | null>(null)
  const [reordering, setReordering] = useState(false)

  const usedMasterStageIds = useMemo(() => {
    return new Set(
      stages
        .filter((s) => !editingStage || s.id !== editingStage.id)
        .map((s) => s.procurementStageId)
        .filter((id): id is number => typeof id === 'number' && id > 0),
    )
  }, [stages, editingStage])

  const availableMasterStageOptions = useMemo(() => {
    return allMasterStages
      .filter((ms) => ms.isActive || ms.id === stageForm.procurementStageId)
      .filter((ms) => !usedMasterStageIds.has(ms.id))
      .map((ms) => ({
        value: String(ms.id),
        label: `${ms.name} (${ms.vendorActionLabel})`,
      }))
  }, [allMasterStages, usedMasterStageIds, stageForm.procurementStageId])

  const selectedMasterStageForForm = useMemo(
    () => allMasterStages.find((ms) => ms.id === stageForm.procurementStageId) ?? null,
    [allMasterStages, stageForm.procurementStageId],
  )

  const applyMasterStageSelection = (masterStageId: number) => {
    const master = allMasterStages.find((ms) => ms.id === masterStageId)
    stageFormValidation.clearError('procurementStageId')
    if (!master) {
      setStageForm((prev) => ({ ...prev, procurementStageId: masterStageId }))
      return
    }
    setStageForm((prev) => ({
      ...prev,
      procurementStageId: master.id,
      name: master.name,
      durationDays: master.defaultDurationDays,
      dayType: master.defaultDayType,
      requiresFile: master.defaultRequiresFile,
      isPublic: master.defaultIsPublic,
      gatingMode: master.defaultGatingMode ?? 'none',
      description: master.description ?? '',
    }))
    stageFormValidation.clearError('name')
    stageFormValidation.clearError('durationDays')
  }

  const openCreateStage = () => {
    stageFormValidation.clearErrors()
    setEditingStage(null)
    const firstAvailable = allMasterStages.find(
      (ms) => ms.isActive && !stages.some((st) => st.procurementStageId === ms.id),
    )
    setStageForm({
      ...emptyStageForm,
      procurementStageId: firstAvailable?.id ?? 0,
      sequence: stages.length + 1,
      name: firstAvailable?.name ?? '',
      durationDays: firstAvailable?.defaultDurationDays ?? 1,
      dayType: firstAvailable?.defaultDayType ?? 'working_day',
      requiresFile: firstAvailable?.defaultRequiresFile ?? false,
      isPublic: firstAvailable?.defaultIsPublic ?? true,
      gatingMode: firstAvailable?.defaultGatingMode ?? 'none',
      description: firstAvailable?.description ?? '',
    })
    setStageModalOpen(true)
  }

  const openEditStage = (stage: ProcurementMethodStage) => {
    stageFormValidation.clearErrors()
    setEditingStage(stage)
    setStageForm({
      procurementStageId: stage.procurementStageId ?? 0,
      sequence: stage.sequence,
      name: stage.name,
      durationDays: stage.durationDays,
      dayType: stage.dayType,
      requiresFile: stage.requiresFile,
      isPublic: stage.isPublic,
      gatingMode: stage.gatingMode ?? 'none',
      description: stage.description || '',
      isActive: stage.isActive !== false,
    })
    setStageModalOpen(true)
  }

  const handleSaveStage = async () => {
    if (!selectedId) return
    const parsed = stageFormValidation.validate({
      procurementStageId: stageForm.procurementStageId,
      sequence: stageForm.sequence,
      durationDays: stageForm.durationDays ?? 1,
      name: stageForm.name ?? '',
    })
    if (!parsed.success) return
    setSavingStage(true)
    try {
      if (editingStage) {
        await procurementMethodApi.updateStage(selectedId, editingStage.id, stageForm)
        toast.push({ title: 'Tahapan metode diperbarui', tone: 'success' })
      } else {
        await procurementMethodApi.createStage(selectedId, stageForm)
        toast.push({ title: 'Tahapan metode ditambahkan', tone: 'success' })
      }
      setStageModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['procurement-methods', selectedId, 'stages'] })
      queryClient.invalidateQueries({ queryKey: ['procurement-stages'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menyimpan tahapan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    } finally {
      setSavingStage(false)
    }
  }

  const handleDeleteStage = async () => {
    if (!selectedId || !deletingStage) return
    try {
      await procurementMethodApi.removeStage(selectedId, deletingStage.id)
      toast.push({ title: 'Tahapan dihapus', tone: 'info' })
      setDeletingStage(null)
      queryClient.invalidateQueries({ queryKey: ['procurement-methods', selectedId, 'stages'] })
      queryClient.invalidateQueries({ queryKey: ['procurement-stages'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menghapus tahapan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    }
  }

  const handleMoveStage = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction
    if (!selectedId || targetIdx < 0 || targetIdx >= stages.length) return
    const nextOrder = [...stages]
    const [moved] = nextOrder.splice(index, 1)
    nextOrder.splice(targetIdx, 0, moved)
    setReordering(true)
    try {
      await procurementMethodApi.reorderStages(
        selectedId,
        nextOrder.map((s) => s.id),
      )
      toast.push({ title: 'Urutan tahapan diperbarui', tone: 'success' })
      queryClient.invalidateQueries({ queryKey: ['procurement-methods', selectedId, 'stages'] })
    } catch (err) {
      toast.push({
        title: 'Gagal mengubah urutan tahapan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    } finally {
      setReordering(false)
    }
  }

  const [masterStageModalOpen, setMasterStageModalOpen] = useState(false)
  const [editingMasterStage, setEditingMasterStage] = useState<ProcurementStage | null>(null)
  const [masterStageForm, setMasterStageForm] =
    useState<ProcurementStagePayload>(emptyMasterStageForm)
  const [savingMasterStage, setSavingMasterStage] = useState(false)
  const [deletingMasterStage, setDeletingMasterStage] = useState<ProcurementStage | null>(null)

  const selectedRegistryProcess = useMemo(
    () => registryProcesses.find((p) => p.processKey === masterStageForm.processKey) ?? null,
    [registryProcesses, masterStageForm.processKey],
  )

  const openCreateMasterStage = () => {
    masterStageFormValidation.clearErrors()
    setEditingMasterStage(null)
    const firstProcess = registryProcesses[0]
    setMasterStageForm({
      ...emptyMasterStageForm,
      processKey: firstProcess?.processKey ?? '',
      defaultDurationDays: firstProcess?.defaultDurationDays ?? 1,
      defaultDayType: firstProcess?.defaultDayType ?? 'working_day',
      defaultRequiresFile: firstProcess?.defaultRequiresFile ?? false,
      defaultIsPublic: firstProcess?.defaultIsPublic ?? true,
      defaultGatingMode: firstProcess?.defaultGatingMode ?? 'none',
    })
    setMasterStageModalOpen(true)
  }

  const openEditMasterStage = (ms: ProcurementStage) => {
    masterStageFormValidation.clearErrors()
    setEditingMasterStage(ms)
    setMasterStageForm({
      code: ms.code,
      name: ms.name,
      processKey: ms.processKey,
      defaultDurationDays: ms.defaultDurationDays,
      defaultDayType: ms.defaultDayType,
      defaultRequiresFile: ms.defaultRequiresFile,
      defaultIsPublic: ms.defaultIsPublic,
      defaultGatingMode: ms.defaultGatingMode ?? 'none',
      description: ms.description ?? '',
      isActive: ms.isActive !== false,
    })
    setMasterStageModalOpen(true)
  }

  const handleSelectRegistryProcess = (processKey: string) => {
    masterStageFormValidation.clearError('processKey')
    const proc = registryProcesses.find((p) => p.processKey === processKey)
    if (!proc) {
      setMasterStageForm((prev) => ({ ...prev, processKey }))
      return
    }
    setMasterStageForm((prev) => ({
      ...prev,
      processKey: proc.processKey,
      defaultDurationDays: editingMasterStage ? prev.defaultDurationDays : proc.defaultDurationDays,
      defaultDayType: editingMasterStage ? prev.defaultDayType : proc.defaultDayType,
      defaultRequiresFile: editingMasterStage ? prev.defaultRequiresFile : proc.defaultRequiresFile,
      defaultIsPublic: editingMasterStage ? prev.defaultIsPublic : proc.defaultIsPublic,
      defaultGatingMode: editingMasterStage ? prev.defaultGatingMode : proc.defaultGatingMode,
    }))
  }

  const handleSaveMasterStage = async () => {
    const parsed = masterStageFormValidation.validate({
      name: masterStageForm.name,
      processKey: masterStageForm.processKey,
      defaultDurationDays: masterStageForm.defaultDurationDays ?? 1,
    })
    if (!parsed.success) return
    setSavingMasterStage(true)
    try {
      const payload: ProcurementStagePayload = {
        ...masterStageForm,
        code: masterStageForm.code?.trim() || undefined,
      }
      if (editingMasterStage) {
        await procurementStageApi.update(editingMasterStage.id, payload)
        toast.push({ title: 'Master tahapan diperbarui', tone: 'success' })
      } else {
        await procurementStageApi.create(payload)
        toast.push({ title: 'Master tahapan ditambahkan', tone: 'success' })
      }
      setMasterStageModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['procurement-stages'] })
      queryClient.invalidateQueries({ queryKey: ['procurement-methods'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menyimpan master tahapan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    } finally {
      setSavingMasterStage(false)
    }
  }

  const handleDeleteMasterStage = async () => {
    if (!deletingMasterStage) return
    try {
      await procurementStageApi.remove(deletingMasterStage.id)
      toast.push({ title: 'Master tahapan dihapus', tone: 'info' })
      setDeletingMasterStage(null)
      queryClient.invalidateQueries({ queryKey: ['procurement-stages'] })
    } catch (err) {
      toast.push({
        title: 'Gagal menghapus master tahapan',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    }
  }

  const [previewStartDate, setPreviewStartDate] = useState(toInputDate(new Date().toISOString()))
  const [previewItems, setPreviewItems] = useState<PreviewScheduleStageItem[]>([])
  const [previewLoading, setPreviewLoading] = useState(false)

  useEffect(() => {
    setPreviewItems([])
  }, [selectedId])

  const handlePreviewSchedule = async () => {
    if (!selectedId || !previewStartDate) return
    setPreviewLoading(true)
    try {
      const res = await procurementMethodApi.previewSchedule(selectedId, previewStartDate)
      const nextStages = res.result?.stages ?? []
      setPreviewItems(nextStages)
      toast.push({
        title: 'Simulasi jadwal berhasil dihitung',
        description: `${nextStages.length} tahapan dikalkulasi mulai ${previewStartDate}.`,
        tone: 'info',
      })
    } catch (err) {
      toast.push({
        title: 'Gagal menghitung simulasi jadwal',
        description: getApiErrorMessage(err),
        tone: 'error',
      })
    } finally {
      setPreviewLoading(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Metode Pengadaan & Master Tahapan"
        description="Kelola master tahapan yang dapat dipakai lintas metode, susun urutan tahapan per metode, serta uji simulasi jadwal otomatis."
        actions={
          <>
            <RefreshButton
              loading={
                methodsQuery.isFetching ||
                stagesQuery.isFetching ||
                masterStagesQuery.isFetching
              }
              onClick={() => {
                methodsQuery.refetch()
                masterStagesQuery.refetch()
                allMasterStagesQuery.refetch()
                if (selectedId) stagesQuery.refetch()
              }}
            />
            {activeTab === 'methods' ? (
              <Button variant="primary" size="sm" onClick={openCreateMethod}>
                <Plus className="size-3.5" />
                Tambah Metode Pengadaan
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={openCreateMasterStage}>
                <Plus className="size-3.5" />
                Tambah Master Tahapan
              </Button>
            )}
          </>
        }
      />

      <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('methods')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition cursor-pointer ${
            activeTab === 'methods'
              ? 'bg-white text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Milestone className="size-3.5" />
          Metode & Susunan Tahapan
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('master-stages')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition cursor-pointer ${
            activeTab === 'master-stages'
              ? 'bg-white text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Layers className="size-3.5" />
          Master Tahapan ({allMasterStages.length})
        </button>
      </div>

      {activeTab === 'methods' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Frame>
            <FrameHeader
              icon={Milestone}
              title="Daftar Metode"
              count={methods.length}
              right={
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="Cari nama metode..."
                  aria-label="Cari nama metode"
                  className="w-40 sm:w-44"
                />
              }
            />
            <Panel className="divide-y divide-border overflow-hidden">
              <DataState
                loading={methodsQuery.isLoading}
                fetching={methodsQuery.isFetching}
                error={methodsQuery.isError ? getApiErrorMessage(methodsQuery.error) : null}
                empty={methods.length === 0}
                emptyTitle={trimmedSearch ? 'Metode tidak ditemukan' : 'Belum ada metode pengadaan'}
                emptyDescription={
                  trimmedSearch
                    ? `Tidak ada metode dengan nama "${trimmedSearch}".`
                    : 'Tambahkan metode seperti Tender Terbuka, Seleksi, atau Penunjukan Langsung.'
                }
                emptyAction={
                  trimmedSearch ? (
                    <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                      Reset Pencarian
                    </Button>
                  ) : (
                    <Button variant="primary" size="sm" onClick={openCreateMethod}>
                      <Plus className="size-3.5" />
                      Buat Metode
                    </Button>
                  )
                }
                onRetry={() => methodsQuery.refetch()}
                rows={4}
              >
                {methods.map((m) => {
                  const active = m.id === selectedId
                  return (
                    <div
                      key={m.id}
                      onClick={() => {
                        setSelectedId(m.id)
                        setPreviewItems([])
                      }}
                      className={`flex items-start justify-between gap-2 p-3 text-xs transition cursor-pointer ${
                        active ? 'bg-accent/80' : 'hover:bg-accent/40'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground wrap-break-word">
                            {m.name}
                          </span>
                          <StatusBadge status={m.isActive !== false} />
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {m.description || '-'}
                        </p>
                      </div>
                      <div
                        className="inline-flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          variant="ghost"
                          size="iconSm"
                          onClick={() => openEditMethod(m)}
                          aria-label="Ubah metode"
                        >
                          <Edit3 className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          onClick={() => setDeletingMethod(m)}
                          aria-label="Hapus metode"
                        >
                          <Trash2 className="size-3.5 text-rose-600" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </DataState>
            </Panel>
          </Frame>

          <div className="lg:col-span-2 space-y-4">
            <Frame>
              <FrameHeader
                icon={Milestone}
                title={
                  selectedMethod ? `Tahapan: ${selectedMethod.name}` : 'Pilih Metode Pengadaan'
                }
                count={stages.length}
                right={
                  selectedId ? (
                    <Button variant="primary" size="xs" onClick={openCreateStage}>
                      <Plus className="size-3.5" />
                      Tambah Tahapan
                    </Button>
                  ) : null
                }
              />
              <Panel className="overflow-hidden">
                <DataState
                  loading={stagesQuery.isLoading}
                  fetching={stagesQuery.isFetching}
                  error={stagesQuery.isError ? getApiErrorMessage(stagesQuery.error) : null}
                  empty={!selectedId || stages.length === 0}
                  emptyTitle={
                    selectedId
                      ? 'Belum ada tahapan pada metode ini'
                      : 'Pilih salah satu metode di sebelah kiri'
                  }
                  emptyDescription="Pilih tahapan dari Master Tahapan lalu atur urutan, durasi, dan visibilitasnya untuk metode ini."
                  emptyAction={
                    selectedId ? (
                      <Button variant="primary" size="sm" onClick={openCreateStage}>
                        <Plus className="size-3.5" />
                        Tambah Tahapan Pertama
                      </Button>
                    ) : null
                  }
                  onRetry={() => stagesQuery.refetch()}
                >
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                          <th className="px-3 py-2 font-medium w-20">Urutan</th>
                          <th className="px-3 py-2 font-medium">Tahapan & Flow 2 Sisi</th>
                          <th className="px-3 py-2 font-medium">Durasi & Jenis Hari</th>
                          <th className="px-3 py-2 font-medium">Atribut</th>
                          <th className="px-3 py-2 font-medium text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {stages.map((st, idx) => (
                          <tr key={st.id} className="row-hover">
                            <td className="px-3 py-2.5">
                              <div className="inline-flex items-center gap-1">
                                <span className="font-mono font-semibold text-foreground w-5">
                                  #{st.sequence}
                                </span>
                                <button
                                  type="button"
                                  disabled={idx === 0 || reordering}
                                  onClick={() => handleMoveStage(idx, -1)}
                                  aria-label="Geser tahapan ke atas"
                                  className="inline-flex size-5 items-center justify-center rounded border border-border bg-white text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowUp className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === stages.length - 1 || reordering}
                                  onClick={() => handleMoveStage(idx, 1)}
                                  aria-label="Geser tahapan ke bawah"
                                  className="inline-flex size-5 items-center justify-center rounded border border-border bg-white text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowDown className="size-3" />
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 space-y-1">
                              <div className="font-medium text-foreground">{st.name}</div>
                              <div className="flex flex-wrap items-center gap-1">
                                {st.vendorActionLabel && (
                                  <Badge tone={actionBadgeTone(st.vendorActionType)} size="xs">
                                    Vendor: {st.vendorActionLabel}
                                  </Badge>
                                )}
                                {st.adminActionLabel && (
                                  <Badge tone="neutral" size="xs">
                                    Admin: {st.adminActionLabel}
                                  </Badge>
                                )}
                                {st.gatingMode && st.gatingMode !== 'none' && (
                                  <Badge tone={gatingBadgeTone(st.gatingMode)} size="xs">
                                    {st.gatingModeLabel || st.gatingMode}
                                  </Badge>
                                )}
                              </div>
                              <div className="font-mono text-[10px] text-muted-foreground">
                                proc: {st.processKey} · page: {st.vendorPageKey || st.pageKey}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="font-mono font-medium">{st.durationDays} hari</span> ·{' '}
                              <Badge
                                tone={st.dayType === 'working_day' ? 'amber' : 'neutral'}
                                size="xs"
                              >
                                {st.dayType === 'working_day' ? 'Hari Kerja' : 'Kalender'}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {st.requiresFile && (
                                  <Badge tone="sky" size="xs">
                                    Wajib Berkas
                                  </Badge>
                                )}
                                {st.isPublic ? (
                                  <Badge tone="emerald" size="xs">
                                    Publik
                                  </Badge>
                                ) : (
                                  <Badge tone="neutral" size="xs">
                                    Internal
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="iconSm"
                                  onClick={() => openEditStage(st)}
                                  aria-label="Ubah tahapan"
                                >
                                  <Edit3 className="size-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="iconSm"
                                  onClick={() => setDeletingStage(st)}
                                  aria-label="Hapus tahapan"
                                >
                                  <Trash2 className="size-3.5 text-rose-600" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </DataState>
              </Panel>
            </Frame>

            {selectedId > 0 && (
              <Frame>
                <FrameHeader
                  icon={CalendarClock}
                  title="Simulator Jadwal Tahapan (Preview Schedule)"
                  right={
                    <div className="flex items-center gap-1.5">
                      <DatePicker
                        size="sm"
                        value={previewStartDate}
                        onChange={setPreviewStartDate}
                        aria-label="Tanggal mulai simulasi"
                        className="w-[148px]"
                      />
                      <Button
                        variant="primary"
                        size="xs"
                        loading={previewLoading}
                        onClick={handlePreviewSchedule}
                      >
                        Hitung Simulasi
                      </Button>
                    </div>
                  }
                />
                <Panel className="overflow-hidden">
                  {previewItems.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted-foreground">
                      Pilih tanggal mulai lalu klik{' '}
                      <strong className="text-foreground">Hitung Simulasi</strong> untuk menguji
                      kalkulasi tanggal tahapan (memperhitungkan akhir pekan & hari libur nasional).
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                            <th className="px-3 py-2 font-medium">#</th>
                            <th className="px-3 py-2 font-medium">Tahapan</th>
                            <th className="px-3 py-2 font-medium">Durasi</th>
                            <th className="px-3 py-2 font-medium">Mulai</th>
                            <th className="px-3 py-2 font-medium">Selesai</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {previewItems.map((item) => (
                            <tr key={item.sequence} className="row-hover">
                              <td className="px-3 py-2 font-mono text-muted-foreground">
                                #{item.sequence}
                              </td>
                              <td className="px-3 py-2 font-medium text-foreground">{item.name}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                {item.durationDays} hr (
                                {item.dayType === 'working_day' ? 'Hari Kerja' : 'Kalender'})
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-foreground">
                                {formatDate(item.startDate || item.startAt)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-foreground">
                                {formatDate(item.endDate || item.endAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              </Frame>
            )}
          </div>
        </div>
      ) : (
        <Frame>
          <FrameHeader
            icon={Layers}
            title="Master Tahapan Pengadaan (Reusable Lintas Metode)"
            count={masterStages.length}
            right={
              <SearchInput
                value={masterStageSearch}
                onChange={setMasterStageSearch}
                placeholder="Cari nama / kode / process key..."
                aria-label="Cari master tahapan"
                className="w-56"
              />
            }
          />
          <Panel className="overflow-hidden">
            <DataState
              loading={masterStagesQuery.isLoading}
              fetching={masterStagesQuery.isFetching}
              error={masterStagesQuery.isError ? getApiErrorMessage(masterStagesQuery.error) : null}
              empty={masterStages.length === 0}
              emptyTitle={
                trimmedMasterStageSearch
                  ? 'Master tahapan tidak ditemukan'
                  : 'Belum ada master tahapan'
              }
              emptyDescription="Master tahapan terikat ke Stage Registry sehingga 1 tahapan yang dipakai banyak metode selalu mengarah ke proses dan halaman yang sama."
              emptyAction={
                <Button variant="primary" size="sm" onClick={openCreateMasterStage}>
                  <Plus className="size-3.5" />
                  Tambah Master Tahapan
                </Button>
              }
              onRetry={() => masterStagesQuery.refetch()}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Nama & Kode</th>
                      <th className="px-3 py-2 font-medium">Proses, Flow 2 Sisi & Gerbang</th>
                      <th className="px-3 py-2 font-medium">Default Durasi</th>
                      <th className="px-3 py-2 font-medium">Dipakai</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {masterStages.map((ms) => (
                      <tr key={ms.id} className="row-hover">
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-foreground">{ms.name}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {ms.code}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge tone={actionBadgeTone(ms.vendorActionType)} size="xs">
                              Vendor: {ms.vendorActionLabel}
                            </Badge>
                            {ms.adminActionLabel && (
                              <Badge tone="neutral" size="xs">
                                Admin: {ms.adminActionLabel}
                              </Badge>
                            )}
                            {ms.defaultGatingMode && ms.defaultGatingMode !== 'none' && (
                              <Badge tone={gatingBadgeTone(ms.defaultGatingMode)} size="xs">
                                {ms.defaultGatingModeLabel || ms.defaultGatingMode}
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {ms.processKey} · {ms.vendorPageKey || ms.pageKey}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-medium">
                            {ms.defaultDurationDays} hari
                          </span>{' '}
                          ·{' '}
                          <Badge
                            tone={ms.defaultDayType === 'working_day' ? 'amber' : 'neutral'}
                            size="xs"
                          >
                            {ms.defaultDayType === 'working_day' ? 'Hari Kerja' : 'Kalender'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">
                          {ms.methodsCount ?? 0} metode
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={ms.isActive !== false} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="iconSm"
                              onClick={() => openEditMasterStage(ms)}
                              aria-label="Ubah master tahapan"
                            >
                              <Edit3 className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="iconSm"
                              onClick={() => setDeletingMasterStage(ms)}
                              aria-label="Hapus master tahapan"
                            >
                              <Trash2 className="size-3.5 text-rose-600" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DataState>
          </Panel>
        </Frame>
      )}

      {/* Modal: Method */}
      <FormDialog
        open={methodModalOpen}
        onClose={() => setMethodModalOpen(false)}
        title={editingMethod ? 'Ubah Metode Pengadaan' : 'Tambah Metode Pengadaan'}
        loading={savingMethod}
        onSubmit={handleSaveMethod}
      >
        <FieldLabel
          label="Nama Metode Pengadaan"
          required
          error={methodFormValidation.errors.name}
        >
          <input
            type="text"
            aria-invalid={Boolean(methodFormValidation.errors.name)}
            value={methodForm.name}
            onChange={(e) => {
              setMethodForm({ ...methodForm, name: e.target.value })
              methodFormValidation.clearError('name')
            }}
            placeholder="Tender Terbuka Pascakualifikasi"
            className={fieldBase}
          />
        </FieldLabel>
        <FieldLabel label="Deskripsi Metode">
          <textarea
            rows={3}
            value={methodForm.description ?? ''}
            onChange={(e) => setMethodForm({ ...methodForm, description: e.target.value })}
            placeholder="Penjelasan penggunaan metode dan batas nilai..."
            className="w-full rounded-lg border border-border bg-white p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-neutral-400 focus:outline-none"
          />
        </FieldLabel>
        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
          <span className="text-xs font-medium text-foreground">Status Aktif</span>
          <Switch
            checked={methodForm.isActive}
            onChange={(v) => setMethodForm({ ...methodForm, isActive: v })}
            ariaLabel="Aktifkan metode pengadaan"
          />
        </div>
      </FormDialog>

      {/* Modal: Method Stage (attached from Master Stage) */}
      <FormDialog
        open={stageModalOpen}
        onClose={() => setStageModalOpen(false)}
        title={editingStage ? 'Ubah Tahapan Metode' : 'Tambah Tahapan Metode'}
        size="lg"
        loading={savingStage}
        onSubmit={handleSaveStage}
      >
        <FieldLabel
          label="Master Tahapan"
          required
          error={stageFormValidation.errors.procurementStageId}
        >
          <FieldSelect
            value={stageForm.procurementStageId ? String(stageForm.procurementStageId) : ''}
            onChange={(v) => applyMasterStageSelection(Number(v))}
            placeholder="Pilih master tahapan..."
            options={availableMasterStageOptions}
          />
        </FieldLabel>

        {selectedMasterStageForForm && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-foreground">Flow 2 Sisi:</span>
              <Badge tone={actionBadgeTone(selectedMasterStageForForm.vendorActionType)} size="xs">
                Vendor: {selectedMasterStageForForm.vendorActionLabel}
              </Badge>
              {selectedMasterStageForForm.adminActionLabel && (
                <Badge tone="neutral" size="xs">
                  Admin: {selectedMasterStageForForm.adminActionLabel}
                </Badge>
              )}
              {selectedMasterStageForForm.supportsFileChecklist && (
                <Badge tone="sky" size="xs">
                  Mendukung Checklist Berkas
                </Badge>
              )}
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">
              process: {selectedMasterStageForForm.processKey} · vendor:{' '}
              {selectedMasterStageForForm.vendorPageKey || selectedMasterStageForForm.pageKey} ·
              admin: {selectedMasterStageForForm.adminPageKey || '-'}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FieldLabel
            label="Urutan (Sequence)"
            required
            error={stageFormValidation.errors.sequence}
          >
            <input
              type="number"
              min={1}
              aria-invalid={Boolean(stageFormValidation.errors.sequence)}
              value={stageForm.sequence}
              onChange={(e) => {
                setStageForm({ ...stageForm, sequence: Number(e.target.value) })
                stageFormValidation.clearError('sequence')
              }}
              className={`${fieldBase} font-mono`}
            />
          </FieldLabel>
          <FieldLabel
            label="Durasi (Hari)"
            required
            error={stageFormValidation.errors.durationDays}
          >
            <input
              type="number"
              min={1}
              aria-invalid={Boolean(stageFormValidation.errors.durationDays)}
              value={stageForm.durationDays ?? 1}
              onChange={(e) => {
                setStageForm({ ...stageForm, durationDays: Number(e.target.value) })
                stageFormValidation.clearError('durationDays')
              }}
              className={`${fieldBase} font-mono`}
            />
          </FieldLabel>
          <FieldLabel label="Tipe Perhitungan Hari" required>
            <FieldSelect
              value={stageForm.dayType ?? 'working_day'}
              onChange={(v) =>
                setStageForm({ ...stageForm, dayType: v as 'calendar' | 'working_day' })
              }
              options={[
                { value: 'working_day', label: 'Hari Kerja (Working Day)' },
                { value: 'calendar', label: 'Hari Kalender (Calendar)' },
              ]}
            />
          </FieldLabel>
        </div>

        <FieldLabel
          label="Nama Tampilan Tahapan (Override per Metode)"
          required
          error={stageFormValidation.errors.name}
        >
          <input
            type="text"
            aria-invalid={Boolean(stageFormValidation.errors.name)}
            value={stageForm.name ?? ''}
            onChange={(e) => {
              setStageForm({ ...stageForm, name: e.target.value })
              stageFormValidation.clearError('name')
            }}
            placeholder="Pemasukan Penawaran File I"
            className={fieldBase}
          />
        </FieldLabel>

        <FieldLabel label="Gerbang Kelolosan ke Tahap Berikutnya (Override per Metode)">
          <FieldSelect
            value={stageForm.gatingMode ?? 'none'}
            onChange={(v) => setStageForm({ ...stageForm, gatingMode: v as GatingMode })}
            options={gatingModeOptions}
          />
        </FieldLabel>

        <FieldLabel label="Deskripsi Tahapan">
          <input
            type="text"
            value={stageForm.description ?? ''}
            onChange={(e) => setStageForm({ ...stageForm, description: e.target.value })}
            placeholder="Keterangan aktivitas pada tahapan ini"
            className={fieldBase}
          />
        </FieldLabel>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Wajib Unggah Berkas</span>
            <Switch
              checked={Boolean(stageForm.requiresFile)}
              onChange={(v) => setStageForm({ ...stageForm, requiresFile: v })}
              ariaLabel="Tahapan mewajibkan berkas"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Tampil Publik</span>
            <Switch
              checked={stageForm.isPublic !== false}
              onChange={(v) => setStageForm({ ...stageForm, isPublic: v })}
              ariaLabel="Tahapan tampil ke publik"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Tahapan Aktif</span>
            <Switch
              checked={stageForm.isActive !== false}
              onChange={(v) => setStageForm({ ...stageForm, isActive: v })}
              ariaLabel="Tahapan aktif"
            />
          </div>
        </div>
      </FormDialog>

      {/* Modal: Master Stage */}
      <FormDialog
        open={masterStageModalOpen}
        onClose={() => setMasterStageModalOpen(false)}
        title={editingMasterStage ? 'Ubah Master Tahapan' : 'Tambah Master Tahapan'}
        size="lg"
        loading={savingMasterStage}
        onSubmit={handleSaveMasterStage}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel
            label="Nama Master Tahapan"
            required
            error={masterStageFormValidation.errors.name}
          >
            <input
              type="text"
              aria-invalid={Boolean(masterStageFormValidation.errors.name)}
              value={masterStageForm.name}
              onChange={(e) => {
                setMasterStageForm({ ...masterStageForm, name: e.target.value })
                masterStageFormValidation.clearError('name')
              }}
              placeholder="Pemasukan Penawaran File I"
              className={fieldBase}
            />
          </FieldLabel>
          <FieldLabel label="Kode Unik (Opsional, otomatis dari nama)">
            <input
              type="text"
              value={masterStageForm.code ?? ''}
              onChange={(e) => setMasterStageForm({ ...masterStageForm, code: e.target.value })}
              placeholder="pemasukan_penawaran_file_1"
              className={`${fieldBase} font-mono`}
            />
          </FieldLabel>
        </div>

        <FieldLabel
          label="Process Key (Stage Registry)"
          required
          error={masterStageFormValidation.errors.processKey}
        >
          <FieldSelect
            value={masterStageForm.processKey}
            onChange={handleSelectRegistryProcess}
            placeholder="Pilih proses dari registry..."
            options={registryProcesses.map((p) => ({
              value: p.processKey,
              label: `${p.label} — ${p.vendorActionLabel} (${p.processKey})`,
            }))}
          />
        </FieldLabel>

        {selectedRegistryProcess && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={actionBadgeTone(selectedRegistryProcess.vendorActionType)} size="xs">
                Vendor: {selectedRegistryProcess.vendorActionLabel}
              </Badge>
              <Badge tone="neutral" size="xs">
                Admin: {selectedRegistryProcess.adminActionLabel}
              </Badge>
              <span className="text-muted-foreground">{selectedRegistryProcess.description}</span>
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">
              vendor page: {selectedRegistryProcess.vendorPageKey} · admin page:{' '}
              {selectedRegistryProcess.adminPageKey}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FieldLabel
            label="Durasi Default (Hari)"
            required
            error={masterStageFormValidation.errors.defaultDurationDays}
          >
            <input
              type="number"
              min={1}
              aria-invalid={Boolean(masterStageFormValidation.errors.defaultDurationDays)}
              value={masterStageForm.defaultDurationDays ?? 1}
              onChange={(e) => {
                setMasterStageForm({
                  ...masterStageForm,
                  defaultDurationDays: Number(e.target.value),
                })
                masterStageFormValidation.clearError('defaultDurationDays')
              }}
              className={`${fieldBase} font-mono`}
            />
          </FieldLabel>
          <FieldLabel label="Tipe Hari Default" required>
            <FieldSelect
              value={masterStageForm.defaultDayType ?? 'working_day'}
              onChange={(v) =>
                setMasterStageForm({
                  ...masterStageForm,
                  defaultDayType: v as 'calendar' | 'working_day',
                })
              }
              options={[
                { value: 'working_day', label: 'Hari Kerja (Working Day)' },
                { value: 'calendar', label: 'Hari Kalender (Calendar)' },
              ]}
            />
          </FieldLabel>
          <FieldLabel label="Default Gerbang Kelolosan">
            <FieldSelect
              value={masterStageForm.defaultGatingMode ?? 'none'}
              onChange={(v) =>
                setMasterStageForm({
                  ...masterStageForm,
                  defaultGatingMode: v as GatingMode,
                })
              }
              options={gatingModeOptions}
            />
          </FieldLabel>
        </div>

        <FieldLabel label="Deskripsi">
          <input
            type="text"
            value={masterStageForm.description ?? ''}
            onChange={(e) =>
              setMasterStageForm({ ...masterStageForm, description: e.target.value })
            }
            placeholder="Keterangan default tahapan"
            className={fieldBase}
          />
        </FieldLabel>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Default Wajib Berkas</span>
            <Switch
              checked={Boolean(masterStageForm.defaultRequiresFile)}
              onChange={(v) =>
                setMasterStageForm({ ...masterStageForm, defaultRequiresFile: v })
              }
              ariaLabel="Default wajib unggah berkas"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Default Publik</span>
            <Switch
              checked={masterStageForm.defaultIsPublic !== false}
              onChange={(v) => setMasterStageForm({ ...masterStageForm, defaultIsPublic: v })}
              ariaLabel="Default tampil ke publik"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
            <span className="text-xs font-medium text-foreground">Status Aktif</span>
            <Switch
              checked={masterStageForm.isActive !== false}
              onChange={(v) => setMasterStageForm({ ...masterStageForm, isActive: v })}
              ariaLabel="Master tahapan aktif"
            />
          </div>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingMethod)}
        onClose={() => setDeletingMethod(null)}
        title={`Hapus Metode "${deletingMethod?.name ?? ''}"?`}
        description="Metode pengadaan beserta tahapan di dalamnya akan dihapus."
        confirmLabel="Hapus Metode"
        onConfirm={handleDeleteMethod}
      />

      <ConfirmDialog
        open={Boolean(deletingStage)}
        onClose={() => setDeletingStage(null)}
        title={`Hapus Tahapan "${deletingStage?.name ?? ''}"?`}
        description="Urutan tahapan lain pada metode ini akan disesuaikan."
        confirmLabel="Hapus Tahapan"
        onConfirm={handleDeleteStage}
      />

      <ConfirmDialog
        open={Boolean(deletingMasterStage)}
        onClose={() => setDeletingMasterStage(null)}
        title={`Hapus Master Tahapan "${deletingMasterStage?.name ?? ''}"?`}
        description="Master tahapan hanya dapat dihapus jika tidak sedang digunakan oleh metode pengadaan mana pun."
        confirmLabel="Hapus Master Tahapan"
        onConfirm={handleDeleteMasterStage}
      />
    </div>
  )
}
