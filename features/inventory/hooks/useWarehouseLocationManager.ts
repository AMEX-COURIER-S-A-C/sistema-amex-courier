'use client';

import { useState, useCallback } from 'react';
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
  onAfterMutation?: () => Promise<void> | void;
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

export function useWarehouseLocationManager({
  posicionesList,
  setPosicionesList,
  sedesList,
  operatorName,
  onAfterMutation,
}: UseWarehouseLocationManagerOptions) {
  const [isNewPositionModalOpen, setIsNewPositionModalOpen] = useState(false);
  const [newPositionMode, setNewPositionMode] = useState<NewLocationMode>('batch');
  const [editingPosition, setEditingPosition] = useState<EstanteriaPosicion | null>(null);
  const [batchShelfData, setBatchShelfData] = useState<BatchShelfData>(DEFAULT_BATCH_SHELF);
  const [directZoneData, setDirectZoneData] = useState<DirectZoneData>(DEFAULT_DIRECT_ZONE);

  const openCreateModal = useCallback((mode: NewLocationMode = 'batch') => {
    setNewPositionMode(mode);
    setIsNewPositionModalOpen(true);
  }, []);

  const handleCreateBatchShelf = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const codigoClean = sanitizeLocationCode(batchShelfData.codigoEstante);
      if (!codigoClean) {
        await alertDialog({
          title: 'Campo requerido',
          message: 'Debes ingresar un código para el anaquel (ej: A3, B1, C2).',
          variant: 'warning',
        });
        return;
      }

      try {
        const created = await inventoryService.createBatchShelf(
          { ...batchShelfData, codigoEstante: codigoClean },
          sedesList
        );
        if (created.length > 0) {
          setPosicionesList((prev) => [...prev, ...created]);
          setIsNewPositionModalOpen(false);
          setBatchShelfData(DEFAULT_BATCH_SHELF);
          toast.success(
            'Anaquel creado',
            `Se creó ${codigoClean} con ${created.length} piso(s) y ya está disponible en todo el sistema.`
          );
          if (onAfterMutation) await onAfterMutation();
        } else {
          await alertDialog({
            title: 'Error de creación',
            message: 'No se pudieron crear las posiciones.',
            variant: 'danger',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error creando anaquel.';
        await alertDialog({ title: 'Error', message: msg, variant: 'danger' });
      }
    },
    [batchShelfData, sedesList, setPosicionesList, onAfterMutation]
  );

  const handleCreateDirectZone = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const codigoClean = sanitizeLocationCode(directZoneData.codigoZona);
      if (!codigoClean) {
        await alertDialog({
          title: 'Campo requerido',
          message: 'Debes ingresar un código para la zona (ej: PAS-Z3, DSP-Z3, BODEGA-2).',
          variant: 'warning',
        });
        return;
      }

      try {
        const created = await inventoryService.createDirectZone(
          { ...directZoneData, codigoZona: codigoClean },
          sedesList
        );
        setPosicionesList((prev) => [...prev, created]);
        setIsNewPositionModalOpen(false);
        setDirectZoneData(DEFAULT_DIRECT_ZONE);
        toast.success(
          'Zona directa creada',
          `La zona ${created.codigoPosicion} ya está disponible en todos los módulos.`
        );
        if (onAfterMutation) await onAfterMutation();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error creando zona directa.';
        await alertDialog({ title: 'Error al crear zona', message: msg, variant: 'danger' });
      }
    },
    [directZoneData, sedesList, setPosicionesList, onAfterMutation]
  );

  const handleAddFloorToShelf = useCallback(
    async (codigoEstante: string) => {
      const shelfCode = sanitizeLocationCode(codigoEstante);
      if (!shelfCode) return;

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

      try {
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
          setPosicionesList((prev) => [...prev, created]);
          toast.success(
            'Piso agregado',
            `Se agregó ${created.codigoPosicion} al anaquel ${shelfCode}.`
          );
          if (onAfterMutation) await onAfterMutation();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo agregar el piso.';
        await alertDialog({ title: 'Error al agregar piso', message: msg, variant: 'danger' });
      }
    },
    [posicionesList, sedesList, setPosicionesList, onAfterMutation]
  );

  const handleUpdatePosition = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingPosition) return;
      try {
        const res = await inventoryService.updatePosition(editingPosition.id, {
          codigoEstante: editingPosition.codigoEstante,
          nivelPiso: editingPosition.nivelPiso,
          zonaTipo: editingPosition.zonaTipo,
          descripcion: editingPosition.descripcion || '',
          operador: operatorName || 'Administrador WMS',
        });

        const updatedNormalized: EstanteriaPosicion = {
          ...editingPosition,
          codigoEstante: sanitizeLocationCode(editingPosition.codigoEstante),
          nivelPiso: isLevelLessPisoValue(editingPosition.nivelPiso)
            ? 'N/A'
            : sanitizeLocationCode(editingPosition.nivelPiso),
          codigoPosicion: res.codigoNuevo,
        };

        setPosicionesList((prev) =>
          prev.map((p) => (p.id === editingPosition.id ? updatedNormalized : p))
        );
        setEditingPosition(null);

        if (res.paquetesActualizados > 0) {
          toast.success(
            'Ubicación renombrada en cascada',
            `Se actualizó a ${res.codigoNuevo} y se reubicaron ${res.paquetesActualizados} paquete(s) activos con registro en Kardex.`
          );
        } else {
          toast.success('Ubicación actualizada', `Se guardaron los cambios de ${res.codigoNuevo}.`);
        }

        if (onAfterMutation) await onAfterMutation();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error actualizando posición.';
        await alertDialog({ title: 'Error de actualización', message: msg, variant: 'danger' });
      }
    },
    [editingPosition, operatorName, setPosicionesList, onAfterMutation]
  );

  const handleDeletePosition = useCallback(
    async (posId: string) => {
      const pos = posicionesList.find((p) => p.id === posId);
      if (!pos) return;

      const confirmed = await confirmDialog({
        title: 'Eliminar ubicación física',
        message: `¿Estás seguro de eliminar la ubicación ${pos.codigoPosicion}?`,
        confirmText: 'Sí, eliminar',
        variant: 'danger',
      });
      if (!confirmed) return;

      try {
        await inventoryService.deletePosition(posId, operatorName);
        setPosicionesList((prev) => prev.filter((p) => p.id !== posId));
        toast.success('Ubicación eliminada', `${pos.codigoPosicion} fue movida a la papelera.`);
        if (onAfterMutation) await onAfterMutation();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo eliminar la ubicación.';
        await alertDialog({ title: 'No se puede eliminar', message: msg, variant: 'warning' });
      }
    },
    [posicionesList, operatorName, setPosicionesList, onAfterMutation]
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
    openCreateModal,
    handleCreateBatchShelf,
    handleCreateDirectZone,
    handleAddFloorToShelf,
    handleUpdatePosition,
    handleDeletePosition,
  };
}
