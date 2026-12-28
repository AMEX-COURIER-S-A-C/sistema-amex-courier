'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useRef, useState } from 'react';
import {
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { compressImageForAi } from '@/lib/utils/imageCompressor';

export interface AmexitoRutaImageItem {
  id: string;
  dataUrl: string;
  name: string;
}

export const MAX_RUTA_AI_IMAGES = 8;

interface AmexitoAiRutaPanelProps {
  isOpen: boolean;
  onClose: () => void;
  aiText: string;
  onAiTextChange: (text: string) => void;
  aiImages: AmexitoRutaImageItem[];
  onAddImages: (items: AmexitoRutaImageItem[]) => void;
  onRemoveImage: (id: string) => void;
  onClearAll: () => void;
  onProcess: () => void;
  isProcessing: boolean;
  errorMsg: string;
  onError: (msg: string) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

export async function processImageFilesForRutaAi(
  files: File[],
  currentCount: number
): Promise<{ items: AmexitoRutaImageItem[]; warning: string }> {
  const imageFiles = files.filter((f) => f && f.type.startsWith('image/'));
  if (imageFiles.length === 0) {
    return { items: [], warning: 'Solo se admiten imágenes (PNG, JPG, WEBP).' };
  }

  const remainingSlots = Math.max(0, MAX_RUTA_AI_IMAGES - currentCount);
  if (remainingSlots <= 0) {
    return {
      items: [],
      warning: `Ya alcanzaste el máximo de ${MAX_RUTA_AI_IMAGES} imágenes por extracción.`,
    };
  }

  const selected = imageFiles.slice(0, remainingSlots);
  const items: AmexitoRutaImageItem[] = [];

  for (const file of selected) {
    const rawDataUrl = await readFileAsDataUrl(file);
    // Alta resolución controlada (1800px) para mantener nítidos los códigos WR de tablas Excel
    const compressed = await compressImageForAi(rawDataUrl, 1800, 0.88);
    items.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      dataUrl: compressed,
      name: file.name || `captura-${items.length + 1}.jpg`,
    });
  }

  const warning =
    imageFiles.length > remainingSlots
      ? `Se agregaron ${remainingSlots} imágenes (límite máximo: ${MAX_RUTA_AI_IMAGES}).`
      : '';

  return { items, warning };
}

export default function AmexitoAiRutaPanel({
  isOpen,
  onClose,
  aiText,
  onAiTextChange,
  aiImages,
  onAddImages,
  onRemoveImage,
  onClearAll,
  onProcess,
  isProcessing,
  errorMsg,
  onError,
}: AmexitoAiRutaPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);

  if (!isOpen) return null;

  const ingestFiles = async (files: File[]) => {
    if (files.length === 0) return;
    try {
      setIsCompressing(true);
      onError('');
      const { items, warning } = await processImageFilesForRutaAi(files, aiImages.length);
      if (items.length > 0) {
        onAddImages(items);
      }
      if (warning) {
        onError(warning);
      }
    } catch {
      onError('No se pudo procesar una de las imágenes seleccionadas.');
    } finally {
      setIsCompressing(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement | HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      await ingestFiles(imageFiles);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      await ingestFiles(files);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      await ingestFiles(files);
    }
    e.target.value = '';
  };

  const canSubmit = !isProcessing && !isCompressing && (aiImages.length > 0 || aiText.trim().length > 0);

  return (
    <div
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      style={{
        background: isDragging
          ? 'linear-gradient(135deg, rgba(124, 58, 237, 0.14), rgba(37, 99, 235, 0.14))'
          : 'linear-gradient(135deg, rgba(124, 58, 237, 0.06), rgba(37, 99, 235, 0.06))',
        border: isDragging
          ? '2px dashed #7c3aed'
          : '1px solid rgba(124, 58, 237, 0.35)',
        borderRadius: '12px',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        transition: 'background 0.15s ease, border-color 0.15s ease',
      }}
    >
      {/* Cabecera */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, #7c3aed, #2563eb)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '18px',
              flexShrink: 0,
              boxShadow: '0 4px 10px rgba(124, 58, 237, 0.25)',
            }}
          >
            🤖
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '13.5px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
                AMEXito IA — Importador de Rutas y WRs
              </span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#7c3aed',
                  background: 'rgba(124, 58, 237, 0.12)',
                  border: '1px solid rgba(124, 58, 237, 0.25)',
                  padding: '2px 7px',
                  borderRadius: '999px',
                }}
              >
                {aiImages.length}/{MAX_RUTA_AI_IMAGES} imágenes
              </span>
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)', marginTop: '2px' }}>
              Pega capturas (<strong>Ctrl+V</strong>), arrastra varias imágenes, sube fotos desde el celular o pega texto. Fusiona destinatarios repetidos y detecta <strong>S/</strong> y <strong>$</strong> automáticamente.
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Ocultar AMEXito IA"
          style={{
            background: 'transparent',
            border: '1px solid var(--amex-border-strong, #cbd5e1)',
            color: 'var(--amex-ink-secondary, #475569)',
            borderRadius: '7px',
            padding: '4px 8px',
            fontSize: '11px',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            cursor: 'pointer',
          }}
        >
          <X className="w-3.5 h-3.5" /> Ocultar
        </button>
      </div>

      {/* Zona de texto + drop */}
      <div style={{ position: 'relative' }}>
        <textarea
          rows={2}
          value={aiText}
          onChange={(e) => onAiTextChange(e.target.value)}
          onPaste={handlePaste}
          placeholder="Pega aquí capturas con Ctrl+V (Excel, WhatsApp, etiquetas) o escribe/pega texto de las rutas y WRs..."
          style={{
            width: '100%',
            padding: '9px 12px',
            borderRadius: '8px',
            border: '1px solid var(--amex-border-strong, #cbd5e1)',
            background: 'var(--amex-surface, #ffffff)',
            color: 'var(--amex-ink, #0f172a)',
            fontSize: '12px',
            lineHeight: 1.4,
            resize: 'vertical',
            boxSizing: 'border-box',
          }}
        />
      </div>

      {/* Selector de archivos / cámara móvil */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isCompressing || aiImages.length >= MAX_RUTA_AI_IMAGES}
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid rgba(124, 58, 237, 0.35)',
            color: '#6d28d9',
            borderRadius: '8px',
            padding: '6px 12px',
            fontSize: '12px',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            cursor: aiImages.length >= MAX_RUTA_AI_IMAGES ? 'not-allowed' : 'pointer',
            opacity: aiImages.length >= MAX_RUTA_AI_IMAGES ? 0.6 : 1,
          }}
        >
          {isCompressing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Optimizando...
            </>
          ) : (
            <>
              <Upload className="w-3.5 h-3.5" /> Subir Imágenes / Fotos
            </>
          )}
        </button>

        <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <ImagePlus className="w-3.5 h-3.5" /> o arrástralas aquí / Ctrl+V
        </span>
      </div>

      {/* Miniaturas de imágenes cargadas */}
      {aiImages.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
            gap: '8px',
          }}
        >
          {aiImages.map((img, idx) => (
            <div
              key={img.id}
              style={{
                position: 'relative',
                border: '1px solid rgba(124, 58, 237, 0.3)',
                borderRadius: '8px',
                overflow: 'hidden',
                background: 'var(--amex-surface, #ffffff)',
              }}
            >
              <img
                src={img.dataUrl}
                alt={img.name || `Imagen ${idx + 1}`}
                style={{
                  width: '100%',
                  height: '72px',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  left: '4px',
                  top: '4px',
                  background: 'rgba(15, 23, 42, 0.78)',
                  color: '#ffffff',
                  fontSize: '9.5px',
                  fontWeight: 800,
                  padding: '1px 5px',
                  borderRadius: '4px',
                }}
              >
                #{idx + 1}
              </span>
              <button
                type="button"
                onClick={() => onRemoveImage(img.id)}
                title={`Quitar imagen ${idx + 1}`}
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '4px',
                  width: '20px',
                  height: '20px',
                  borderRadius: '999px',
                  border: 'none',
                  background: 'rgba(220, 38, 38, 0.9)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <X className="w-3 h-3" />
              </button>
              <div
                style={{
                  fontSize: '9.5px',
                  color: 'var(--amex-ink-secondary, #475569)',
                  padding: '3px 5px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  fontWeight: 600,
                }}
                title={img.name}
              >
                {img.name}
              </div>
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            fontSize: '11.5px',
            color: 'var(--amex-danger, #dc2626)',
            background: 'var(--amex-danger-bg, #fef2f2)',
            border: '1px solid var(--amex-danger-border, #fecaca)',
            padding: '7px 10px',
            borderRadius: '7px',
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Acciones */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {(aiText.trim() || aiImages.length > 0) && (
          <button
            type="button"
            onClick={onClearAll}
            disabled={isProcessing}
            style={{
              background: 'transparent',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              color: 'var(--amex-ink-secondary, #475569)',
              borderRadius: '8px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
            }}
          >
            <Trash2 className="w-3.5 h-3.5" /> Limpiar
          </button>
        )}

        <button
          type="button"
          onClick={onProcess}
          disabled={!canSubmit}
          style={{
            background: canSubmit
              ? 'linear-gradient(135deg, #7c3aed, #2563eb)'
              : 'var(--amex-border-strong, #cbd5e1)',
            color: '#ffffff',
            border: 'none',
            borderRadius: '8px',
            padding: '8px 16px',
            fontSize: '12.5px',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            cursor: canSubmit ? 'pointer' : 'not-allowed',
            boxShadow: canSubmit ? '0 4px 12px rgba(124, 58, 237, 0.28)' : 'none',
          }}
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> AMEXito analizando...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" /> Extraer y Cargar Paradas con IA
            </>
          )}
        </button>
      </div>
    </div>
  );
}
