'use client';

import { useState, useCallback, useRef } from 'react';
import { AlmacenSede, EstanteriaPosicion } from '@/types';
import { BatchShelfData, DirectZoneData } from '../types';
import { inventoryService } from '../services/inventory.service';
import { alertDialog, confirmDialog } from '@/lib/dialog';
import { toast } from '@/lib/toast';
import { isLevelLessPisoValue, sanitizeLocationCode } from '@/lib/validations/locations';

export type NewLocationMode = 'batch' | 'zone';

export interface UseWarehouseLocationManagerOptions {
  posicionesList: EstanteriaPosicion[];
  setPosicionesList: React.Dispatch<React.SetStateAction<EstanteriaPosicion[]>>;
  sedesList: AlmacenSede[];
  operatorName?: string;
}

const DEFAULT_BATCH_SHELF: BatchShelfData = {
  almacenCodigo: 'LIN',
  codigoEstante: '',
  cantidadPisos: 4,
  zonaTipo: 'ALMACENAJE',
  descripcion: '',
};

const DEFAULT_DIRECT_ZONE: DirectZoneData = {
  almacenCodigo: 'LIN',
  codigoZona: '',
  zonaTipo: 'PASADIZO',
  descripcion: '',
};

function mergeAndSortPositions(
  current: EstanteriaPosicion[],
  incoming: EstanteriaPosicion[]
): EstanteriaPosicion[] {
  const byId = new Map<string, EstanteriaPosicion>();
  for (const item of current) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values()).sort((a, b) =>
    a.codigoPosicion.localeCompare(b.codigoPosicion, 'es', { numeric: true, sensitivity: 'base' })
  );
}

export function useWarehouseLocationManager({
  posicionesList,
  setPosicionesList,
  sedesList,
  operatorName,
}: UseWarehouseLocationManagerOptions) {
  const [isNewPositionModalOpen, setIsNewPositionModalOpen] = useState(false);
  const [newPositionMode, setNewPositionModeState] = useState<NewLocationMode>('batch');
  const [editingPosition, setEditingPositionState] = useState<EstanteriaPosicion | null>(null);
  const [batchShelfData, setBatchShelfData] = useState<BatchShelfData>(DEFAULT_BATCH_SHELF);
  const [directZoneData, setDirectZoneData] = useState<DirectZoneData>(DEFAULT_DIRECT_ZONE);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [addingFloorShelf, setAddingFloorShelf] = useState<string | null>(null);
  const [deletingPositionId, setDeletingPositionId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const addingFloorRef = useRef<string | null>(null);
  const deletingRef = useRef<string | null>(null);

  const clearFormError = useCallback(() => {
    setFormError(null);
  }, []);

  const setNewPositionMode = useCallback((mode: NewLocationMode) => {
    setFormError(null);
    setNewPositionModeState(mode);
  }, []);

  const setEditingPosition: React.Dispatch<React.SetStateAction<EstanteriaPosicion | null>> = useCallback(
    (next) => {
      setFormError(null);
      setEditingPositionState(next);
    },
    []
  );

  const openCreateModal = useCallback((mode: NewLocationMode = 'batch') => {
    setFormError(null);
    setNewPositionModeState(mode);
    setIsNewPositionModalOpen(true);
  }, []);

  const handleCreateBatchShelf = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (submittingRef.current) return;

      const codigoClean = sanitizeLocationCode(batchShelfData.codigoEstante);
      if (!codigoClean) {
        setFormError('Debes ingresar un código para el anaquel (ej: A3, B1, C2).');
        return;
      }

      submittingRef.current = true;
      setIsSubmitting(true);
      setFormError(null);

      try {
        const created = await inventoryService.createBatchShelf(
          { ...batchShelfData, codigoEstante: codigoClean },
          sedesList
        );
        if (created.length > 0) {
          setPosicionesList((prev) => mergeAndSortPositions(prev, created));
          setIsNewPositionModalOpen(false);
          setBatchShelfData(DEFAULT_BATCH_SHELF);
          toast.success(
            'Anaquel creado',
            `Se creó ${codigoClean} con ${created.length} piso(s) y ya está disponible en todo el sistema.`
          );
        } else {
          setFormError('No se pudieron crear las posiciones del anaquel.');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error creando anaquel.';
        setFormError(msg);
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [batchShelfData, sedesList, setPosicionesList]
  );

  const handleCreateDirectZone = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (submittingRef.current) return;

      const codigoClean = sanitizeLocationCode(directZoneData.codigoZona);
      if (!codigoClean) {
        setFormError('Debes ingresar un código para la zona (ej: PAS-Z3, DSP-Z3, BODEGA-2).');
        return;
      }

      submittingRef.current = true;
      setIsSubmitting(true);
      setFormError(null);

      try {
        const created = await inventoryService.createDirectZone(
          { ...directZoneData, codigoZona: codigoClean },
          sedesList
        );
        setPosicionesList((prev) => mergeAndSortPositions(prev, [created]));
        setIsNewPositionModalOpen(false);
        setDirectZoneData(DEFAULT_DIRECT_ZONE);
        toast.success(
          'Zona directa creada',
          `La zona ${created.codigoPosicion} ya está disponible en todos los módulos.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error creando zona directa.';
        setFormError(msg);
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [directZoneData, sedesList, setPosicionesList]
  );

  const handleAddFloorToShelf = useCallback(
    async (codigoEstante: string) => {
      const shelfCode = sanitizeLocationCode(codigoEstante);
      if (!shelfCode || addingFloorRef.current === shelfCode) return;

      addingFloorRef.current = shelfCode;
      setAddingFloorShelf(shelfCode);

      try {
        const shelfPositions = posicionesList.filter(
          (p) => sanitizeLocationCode(p.codigoEstante) === shelfCode && !isLevelLessPisoValue(p.nivelPiso)
        );
        let maxFloor = 0;
        for (const p of shelfPositions) {
          const m = String(p.nivelPiso || '').trim().toUpperCase().match(/^P(\d+)$/);
          if (m) {
            maxFloor = Math.max(maxFloor, Number(m[1]));
          }
        }
        const nextFloorNum = maxFloor + 1;
        const nextFloorCode = `P${nextFloorNum}`;
        const zonaTipo = shelfPositions[0]?.zonaTipo || 'ALMACENAJE';

        const created = await inventoryService.createPosition(
          {
            almacenCodigo: 'LIN',
            codigoEstante: shelfCode,
            nivelPiso: nextFloorCode,
            zonaTipo,
            descripcion: `Anaquel ${shelfCode} - Piso ${nextFloorNum}`,
          },
          sedesList
        );
        if (created) {
          setPosicionesList((prev) => mergeAndSortPositions(prev, [created]));
          toast.success(
            'Piso agregado',
            `Se agregó ${created.codigoPosicion} al anaquel ${shelfCode}.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo agregar el piso.';
        toast.error('Error al agregar piso', msg);
      } finally {
        addingFloorRef.current = null;
        setAddingFloorShelf(null);
      }
    },
    [posicionesList, sedesList, setPosicionesList]
  );

  const handleUpdatePosition = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingPosition || submittingRef.current) return;

      const codigoEstanteClean = sanitizeLocationCode(editingPosition.codigoEstante);
      if (!codigoEstanteClean) {
        setFormError('El código de ubicación es obligatorio.');
        return;
      }

      submittingRef.current = true;
      setIsSubmitting(true);
      setFormError(null);

      try {
        const res = await inventoryService.updatePosition(editingPosition.id, {
          codigoEstante: codigoEstanteClean,
          nivelPiso: editingPosition.nivelPiso,
          zonaTipo: editingPosition.zonaTipo,
          descripcion: editingPosition.descripcion || '',
          operador: operatorName || 'Administrador WMS',
        });

        const updatedNormalized: EstanteriaPosicion = {
          ...editingPosition,
          codigoEstante: codigoEstanteClean,
          nivelPiso: isLevelLessPisoValue(editingPosition.nivelPiso)
            ? 'N/A'
            : sanitizeLocationCode(editingPosition.nivelPiso),
          codigoPosicion: res.codigoNuevo,
        };

        setPosicionesList((prev) => mergeAndSortPositions(prev, [updatedNormalized]));
        setEditingPositionState(null);

        if (res.paquetesActualizados > 0) {
          toast.success(
            'Ubicación renombrada en cascada',
            `Se actualizó a ${res.codigoNuevo} y se reubicaron ${res.paquetesActualizados} paquete(s) activos con registro en Kardex.`
          );
        } else {
          toast.success('Ubicación actualizada', `Se guardaron los cambios de ${res.codigoNuevo}.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error actualizando posición.';
        setFormError(msg);
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [editingPosition, operatorName, setPosicionesList]
  );

  const handleDeletePosition = useCallback(
    async (posId: string) => {
      if (deletingRef.current === posId) return;
      const pos = posicionesList.find((p) => p.id === posId);
      if (!pos) return;

      const confirmed = await confirmDialog({
        title: 'Eliminar ubicación física',
        message: `¿Estás seguro de eliminar la ubicación ${pos.codigoPosicion}?`,
        confirmText: 'Sí, eliminar',
        variant: 'danger',
      });
      if (!confirmed) return;

      deletingRef.current = posId;
      setDeletingPositionId(posId);

      try {
        await inventoryService.deletePosition(posId, operatorName);
        setPosicionesList((prev) => prev.filter((p) => p.id !== posId));
        toast.success('Ubicación eliminada', `${pos.codigoPosicion} fue movida a la papelera.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo eliminar la ubicación.';
        await alertDialog({ title: 'No se puede eliminar', message: msg, variant: 'warning' });
      } finally {
        deletingRef.current = null;
        setDeletingPositionId(null);
      }
    },
    [posicionesList, operatorName, setPosicionesList]
  );

  return {
    isNewPositionModalOpen,
    setIsNewPositionModalOpen,
    newPositionMode,
    setNewPositionMode,
    editingPosition,
    setEditingPosition,
    batchShelfData,
    setBatchShelfData,
    directZoneData,
    setDirectZoneData,
    isSubmitting,
    addingFloorShelf,
    deletingPositionId,
    formError,
    clearFormError,
    openCreateModal,
    handleCreateBatchShelf,
    handleCreateDirectZone,
    handleAddFloorToShelf,
    handleUpdatePosition,
    handleDeletePosition,
  };
}
