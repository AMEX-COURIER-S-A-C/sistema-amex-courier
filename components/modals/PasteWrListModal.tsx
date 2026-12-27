'use client';

import React, { useState, useMemo } from 'react';
import { Paquete } from '@/types';
import { ClipboardPaste, CheckCircle2, AlertTriangle, Sparkles, Database } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { soundEffects } from '@/lib/audio/soundEffects';
import { parseClipboardSpreadsheet } from '@/features/live-sheets/utils/clipboardParser';

interface ParsedItem {
  codigoWr: string;
  tracking?: string;
  casillero?: string;
  consignatario?: string;
  pesoKg?: number;
  posicionEstante?: string;
  notas?: string;
  matchedInDb?: boolean;
}

interface PasteWrListModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (items: ParsedItem[]) => Promise<void>;
  paquetes: Paquete[];
}

export default function PasteWrListModal({
  isOpen,
  onClose,
  onImport,
  paquetes = []
}: PasteWrListModalProps) {
  const [rawText, setRawText] = useState('');
  const [autoEnrich, setAutoEnrich] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedResults = useMemo(() => {
    if (!rawText.trim()) return { items: [], totalLines: 0, duplicatesCount: 0 };

    const matrix = parseClipboardSpreadsheet(rawText);
    const seenCodes = new Set<string>();
    const items: ParsedItem[] = [];
    let duplicates = 0;

    const dbMap = new Map<string, Paquete>();
    paquetes.forEach(p => {
      if (p.numeroReciboBodega) {
        dbMap.set(p.numeroReciboBodega.toUpperCase().trim(), p);
      }
    });

    for (const cols of matrix) {
      if (cols.length === 0 || !cols[0]) continue;

      let consignee = '';
      let rawCode = '';
      let tib = '';

      if (cols.length >= 2) {
        if (cols[1].toUpperCase().includes('WR') || /^\d{4,9}$/.test(cols[1])) {
          consignee = cols[0];
          rawCode = cols[1];
          tib = cols[2] ? cols[2].toUpperCase().trim() : '';
        } else if (cols[0].toUpperCase().includes('WR') || /^\d{4,9}$/.test(cols[0])) {
          rawCode = cols[0];
          consignee = cols[1];
          tib = cols[2] ? cols[2].toUpperCase().trim() : '';
        } else {
          consignee = cols[0];
          rawCode = cols[1];
          tib = cols[2] ? cols[2].toUpperCase().trim() : '';
        }
      } else {
        rawCode = cols[0];
      }

      if (!rawCode) continue;
      if (/^(NOMBRE|CODIGO|WAREHOUSE|TIB)$/i.test(rawCode)) continue;

      const cleanCode = rawCode.toUpperCase().replace(/\s+/g, '');
      const normalizedCode = /^\d{3,8}$/.test(cleanCode) ? `WR${cleanCode}` : cleanCode;

      if (seenCodes.has(normalizedCode)) {
        duplicates++;
        continue;
      }
      seenCodes.add(normalizedCode);

      const safeTib = tib || normalizedCode.replace(/^[A-Za-z]+0*/, '');
      const dbMatch = autoEnrich ? dbMap.get(normalizedCode) : undefined;
      const finalConsignee = (consignee && consignee !== '[NOMBRE]') ? consignee : (dbMatch?.nombreConsignatario || consignee || '');

      items.push({
        codigoWr: normalizedCode,
        tracking: safeTib || dbMatch?.tracking || '',
        casillero: safeTib || '',
        consignatario: finalConsignee,
        pesoKg: Number(cols[3] || cols[4]) || dbMatch?.pesoKg || 0,
        posicionEstante: dbMatch?.posicionEstante || 'REC',
        notas: dbMatch?.descripcion || '',
        matchedInDb: !!dbMatch
      });
    }

    return {
      items,
      totalLines: matrix.length,
      duplicatesCount: duplicates
    };
  }, [rawText, autoEnrich, paquetes]);

  if (!isOpen) return null;

  const handleImportClick = async () => {
    if (parsedResults.items.length === 0) {
      setError('Por favor pega o ingresa al menos un código WR válido');
      return;
    }

    try {
      setIsImporting(true);
      setError(null);
      await onImport(parsedResults.items);
      soundEffects.playBulkLoaded();
      onClose();
      setRawText('');
    } catch (err: unknown) {
      console.error('Import error:', err);
      setError((err as Error)?.message || 'Error al importar los códigos');
    } finally {
      setIsImporting(false);
    }
  };

  const handlePasteSample = () => {
    if (paquetes.length > 0) {
      const sampleCodes = paquetes.slice(0, 15).map(p => p.numeroReciboBodega).join('\n');
      setRawText(sampleCodes);
    } else {
      setRawText(`WR000451\nWR000452\nWR000453\nWR000454\nWR000455\nWR000456\nWR000457\nWR000458\nWR000459\nWR000460`);
    }
  };

  const matchedCount = parsedResults.items.filter(i => i.matchedInDb).length;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Pegar Lista de WRs (Excel / Sheets)"
      subtitle="Importación masiva rápida para cotejo con pistola"
      icon={<ClipboardPaste size={18} />}
      iconTone="emerald"
      maxWidth="xl"
      tone="light"
      footer={
        <>
          <button type="button" onClick={onClose} className="amex-modal-btn-secondary">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleImportClick}
            disabled={isImporting || parsedResults.items.length === 0}
            className="amex-modal-btn-success"
          >
            <CheckCircle2 size={15} />
            <span>{isImporting ? 'Importando...' : `Importar ${parsedResults.items.length} WRs`}</span>
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {error && (
          <div style={{ padding: '10px 12px', background: 'var(--amex-danger-bg, #fef2f2)', border: '1px solid var(--amex-danger-border, #fecaca)', color: 'var(--amex-danger, #b91c1c)', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '11.5px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.03em', color: 'var(--amex-ink-secondary, #334155)' }}>
            Pega aquí la columna de códigos WR de Excel:
          </label>
          <button
            type="button"
            onClick={handlePasteSample}
            style={{ fontSize: '12px', fontWeight: 700, color: 'var(--amex-brand, #2563eb)', background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          >
            <Sparkles size={13} color="#d97706" />
            Cargar ejemplo de prueba
          </button>
        </div>

        <textarea
          rows={7}
          value={rawText}
          onChange={e => setRawText(e.target.value)}
          placeholder="WR000451&#10;WR000452&#10;WR000453&#10;WR000454..."
          style={{ width: '100%', padding: '11px 13px', background: 'var(--amex-surface-subtle, #f8fafc)', border: '1.5px solid var(--amex-border-strong, #cbd5e1)', borderRadius: '10px', fontSize: '13px', fontFamily: "'JetBrains Mono', monospace", color: 'var(--amex-ink, #0f172a)', outline: 'none' }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', background: 'var(--amex-surface-subtle, #f1f5f9)', padding: '10px 12px', borderRadius: '10px', fontSize: '12.5px' }}>
          <input
            type="checkbox"
            id="autoEnrich"
            checked={autoEnrich}
            onChange={e => setAutoEnrich(e.target.checked)}
            style={{ cursor: 'pointer' }}
          />
          <label htmlFor="autoEnrich" style={{ fontWeight: 700, color: 'var(--amex-ink-secondary, #334155)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Database size={14} color="#2563eb" />
            Auto-completar datos desde inventario principal (Consignatario, Peso y Estante)
          </label>
        </div>

        {parsedResults.items.length > 0 && (
          <div style={{ padding: '10px 12px', background: 'var(--amex-ok-bg, #ecfdf5)', border: '1px solid var(--amex-ok-border, #a7f3d0)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 800, color: 'var(--amex-ok, #047857)' }}>
            <span>✓ {parsedResults.items.length} códigos detectados</span>
            {autoEnrich && <span>({matchedCount} encontrados en base de datos)</span>}
          </div>
        )}
      </div>
    </Modal>
  );
}
