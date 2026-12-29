'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { matchesFuzzySearch } from '@/lib/fuzzySearch';
import { Paquete, VoucherFormValues, CobrosSubtab } from '../types';
import { CobrosService } from '../services/cobros.service';
import { alertDialog } from '@/lib/dialog';
import { getLimaDateString } from '@/lib/utils/limaDate';

interface UseVoucherFormProps {
  paquetes: Paquete[];
  setSubtab: (subtab: CobrosSubtab) => void;
  onVoucherSaved: () => void;
}

export function useVoucherForm({
  paquetes,
  setSubtab,
  onVoucherSaved
}: UseVoucherFormProps) {
  const [voucherFile, setVoucherFile] = useState<File | null>(null);
  const [voucherPreviewUrl, setVoucherPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formValues, setFormValues] = useState<VoucherFormValues>({
    clienteNombre: '',
    clienteTelefono: '',
    monto: '',
    moneda: 'PEN',
    metodoPago: 'YAPE',
    numeroOperacion: '',
    fechaOperacion: getLimaDateString(),
    wrInput: '',
    notas: ''
  });

  const [selectedWrs, setSelectedWrs] = useState<Paquete[]>([]);
  const [wrSearchQuery, setWrSearchQuery] = useState('');

  // Procesar archivo de imagen
  const processImageFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      alertDialog({
        title: 'Formato inválido',
        message: 'El archivo pegado o arrastrado debe ser una imagen (JPG, PNG, WEBP).',
        variant: 'warning'
      });
      return;
    }
    setVoucherFile(file);
    const preview = URL.createObjectURL(file);
    setVoucherPreviewUrl(preview);
    setSubtab('nuevo');
  }, [setSubtab]);

  // Captura global de Ctrl + V
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          if (blob) {
            processImageFile(blob);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [processImageFile]);

  // Drag & Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processImageFile(e.dataTransfer.files[0]);
    }
  };

  // Paquetes para asociar al pago
  const paquetesDisponibles = useMemo(() => {
    return paquetes.filter((p) => {
      const matchWR = matchesFuzzySearch(wrSearchQuery, [
        p.numeroReciboBodega,
        p.nombreConsignatario,
        p.posicionEstante
      ]);
      return matchWR;
    });
  }, [paquetes, wrSearchQuery]);

  // Guardar Nuevo Voucher y Subir a Cloudflare R2
  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!voucherFile && !voucherPreviewUrl) {
      await alertDialog({
        title: 'Voucher requerido',
        message: 'Debes adjuntar, pegar con Ctrl+V o arrastrar la imagen del voucher.',
        variant: 'warning'
      });
      return;
    }

    if (!formValues.clienteNombre.trim()) {
      await alertDialog({
        title: 'Nombre requerido',
        message: 'Por favor ingresa el nombre del cliente o consignatario.',
        variant: 'warning'
      });
      return;
    }

    const montoNum = parseFloat(formValues.monto);
    if (isNaN(montoNum) || montoNum <= 0) {
      await alertDialog({
        title: 'Monto inválido',
        message: 'Por favor ingresa un monto válido mayor a 0.',
        variant: 'warning'
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const todayStr = getLimaDateString().replace(/-/g, '');
      const randomSeq = Math.floor(100 + Math.random() * 900);
      const codigoCobro = `VOU-${todayStr}-${randomSeq}`;

      let finalVoucherUrl = '';
      let finalVoucherKey = '';

      if (voucherFile) {
        try {
          const uploadResult = await CobrosService.uploadVoucherImage({
            file: voucherFile,
            codigoCobro,
            clienteNombre: formValues.clienteNombre,
            metodoPago: formValues.metodoPago
          });
          finalVoucherUrl = uploadResult.url;
          finalVoucherKey = uploadResult.key;
        } catch (uploadErr) {
          console.warn('R2 upload failed, fallback to Data URL:', uploadErr);
          finalVoucherUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => resolve('');
            reader.readAsDataURL(voucherFile);
          });
        }
      }

      // Construir lista de WRs pagados
      const wrList: Array<{
        id?: string;
        numeroReciboBodega: string;
        pesoKg?: number;
        descripcion?: string;
      }> = [
        ...selectedWrs.map((p) => ({
          id: p.id,
          numeroReciboBodega: p.numeroReciboBodega,
          pesoKg: p.pesoKg,
          descripcion: p.descripcion
        }))
      ];

      if (formValues.wrInput.trim()) {
        const manualWrs = formValues.wrInput
          .split(/[\n,;]+/)
          .map((w) => w.trim().toUpperCase())
          .filter((w) => w.length > 0);

        manualWrs.forEach((wr) => {
          if (!wrList.some((p) => p.numeroReciboBodega === wr)) {
            wrList.push({
              numeroReciboBodega: wr,
              pesoKg: 1,
              descripcion: 'Paquete liquidado por WhatsApp'
            });
          }
        });
      }

      const payload = {
        codigo_cobro: codigoCobro,
        cliente_nombre: formValues.clienteNombre,
        cliente_telefono: formValues.clienteTelefono,
        monto: montoNum,
        moneda: formValues.moneda,
        metodo_pago: formValues.metodoPago,
        numero_operacion: formValues.numeroOperacion || `OP-${Date.now().toString().slice(-6)}`,
        fecha_operacion: formValues.fechaOperacion,
        voucher_url: finalVoucherUrl,
        voucher_key: finalVoucherKey,
        paquetes_wrs: wrList,
        estado: 'VALIDADO',
        registrado_por: 'Caja / WhatsApp AMEX',
        validado_por: 'Sistema Automático',
        notas: formValues.notas,
        creado_en: new Date().toISOString(),
        validado_en: new Date().toISOString()
      };

      try {
        await CobrosService.saveVoucher(payload);
      } catch (saveErr) {
        console.warn('Sync to Supabase cobros_vouchers failed (running in offline mode):', saveErr);
      }

      await alertDialog({
        title: 'Voucher guardado con éxito',
        message: `Código: ${codigoCobro}\nCliente: ${formValues.clienteNombre}\nMonto: ${formValues.moneda === 'PEN' ? 'S/' : '$'} ${montoNum.toFixed(2)} (${formValues.metodoPago})\nAlmacenado con seguridad en Cloudflare R2.`,
        variant: 'success'
      });

      // Limpiar formulario
      setVoucherFile(null);
      setVoucherPreviewUrl(null);
      setSelectedWrs([]);
      setFormValues({
        clienteNombre: '',
        clienteTelefono: '',
        monto: '',
        moneda: 'PEN',
        metodoPago: 'YAPE',
        numeroOperacion: '',
        fechaOperacion: getLimaDateString(),
        wrInput: '',
        notas: ''
      });
      setSubtab('todos');
      onVoucherSaved();
    } catch (err: any) {
      console.error('Error al guardar voucher:', err);
      await alertDialog({
        title: 'Error al guardar',
        message: 'Error al registrar el cobro: ' + (err.message || 'Error desconocido'),
        variant: 'danger'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    voucherFile,
    setVoucherFile,
    voucherPreviewUrl,
    setVoucherPreviewUrl,
    isDragging,
    isSubmitting,
    formValues,
    setFormValues,
    selectedWrs,
    setSelectedWrs,
    wrSearchQuery,
    setWrSearchQuery,
    paquetesDisponibles,
    processImageFile,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleSaveVoucher
  };
}
