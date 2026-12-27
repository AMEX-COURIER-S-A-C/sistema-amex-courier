'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState } from 'react';
import { AMEX_INFO_IMAGES, type AmexInfoImage } from '../data/infoImages';
import { copyImageToClipboard, copyTextToClipboard, downloadImage } from '../utils/clipboard';
import './infoAmex.css';

export default function InfoAmexTab() {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  const handleCopyImage = async (item: AmexInfoImage) => {
    showToast('Copiando imagen al portapapeles...', 'info');
    const ok = await copyImageToClipboard(item.imageUrl);
    if (ok) {
      showToast(`¡Imagen copiada! Ve a WhatsApp y presiona Ctrl + V.`);
    } else {
      showToast(`Enlace copiado. Puedes arrastrar la imagen directamente hacia WhatsApp.`, 'info');
    }
  };

  const handleCopyText = async (item: AmexInfoImage) => {
    const ok = await copyTextToClipboard(item.suggestedWhatsappText);
    if (ok) {
      showToast(`¡Texto para WhatsApp copiado al portapapeles!`);
    } else {
      showToast(`No se pudo copiar el texto.`, 'error');
    }
  };

  const filteredImages = AMEX_INFO_IMAGES.filter((img) => {
    const matchesCategory = selectedCategory === 'all' || img.category === selectedCategory;
    const query = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !query ||
      img.title.toLowerCase().includes(query) ||
      img.description.toLowerCase().includes(query) ||
      img.quickSummary.some((s) => s.toLowerCase().includes(query));
    return matchesCategory && matchesQuery;
  });

  return (
    <div className="info-amex-container">
      {/* Toast Flotante */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 99999,
            background: toastMessage.type === 'success'
                ? '#10b981'
                : toastMessage.type === 'error'
                ? '#ef4444'
                : '#2563eb',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.4)',
            fontSize: '13.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            animation: 'fadeIn 0.2s ease-out'
          }}
        >
          <AppIcon
            className={`fa-solid ${
              toastMessage.type === 'success'
                ? 'fa-circle-check'
                : toastMessage.type === 'error'
                ? 'fa-circle-xmark'
                : 'fa-spinner fa-spin'
            }`} />
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Cabecera / Filtros */}
      <div className="info-amex-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span>Info Imágenes AMEX</span>
                <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>12</span>
              </h1>
              <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
                Material gráfico corporativo para atención por WhatsApp
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', lineHeight: 1.4 }}>
              Copia la imagen al portapapeles y pégala con <kbd style={{ padding: '1px 5px', borderRadius: 4, fontSize: 11 }}>Ctrl + V</kbd> o descárgala directamente.
            </p>
          </div>

          <div
            style={{
              background: 'var(--amex-ok-bg, #f0fdf4)',
              border: '1px solid var(--amex-ok-border, #86efac)',
              padding: '8px 14px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px'
            }}
          >
            <AppIcon className="fa-brands fa-whatsapp" style={{ color: 'var(--amex-ok, #15803d)', fontSize: '24px' }} />
            <div>
              <div style={{ fontSize: '10.5px', color: 'var(--amex-ok, #166534)', textTransform: 'uppercase', fontWeight: 700 }}>WhatsApp Web</div>
              <div style={{ fontSize: '13px', color: 'var(--amex-ok, #14532d)', fontWeight: 700 }}>Envío Directo</div>
            </div>
          </div>
        </div>

        {/* Barra de Filtros */}
        <div className="info-amex-filter-bar">
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
            <AppIcon
              className="fa-solid fa-magnifying-glass"
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--amex-ink-muted, #64748b)',
                fontSize: '13px'
              }} />
            <input
              type="text"
              placeholder="Buscar por tarifa, BBVA, casillero..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px 8px 36px',
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid var(--amex-border-strong, #cbd2df)',
                borderRadius: '6px',
                color: 'var(--amex-ink, #0f172a)',
                fontSize: '13px',
                outline: 'none'
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--amex-ink-secondary, #475569)',
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            )}
          </div>

          <button
            onClick={() => setSelectedCategory('all')}
            className={`info-amex-filter-btn ${selectedCategory === 'all' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-layer-group" />
            Todas ({AMEX_INFO_IMAGES.length})
          </button>
          <button
            onClick={() => setSelectedCategory('tarifas')}
            className={`info-amex-filter-btn ${selectedCategory === 'tarifas' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-tag" />
            Tarifas
          </button>
          <button
            onClick={() => setSelectedCategory('casillero')}
            className={`info-amex-filter-btn ${selectedCategory === 'casillero' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-box" />
            Casillero
          </button>
          <button
            onClick={() => setSelectedCategory('pagos')}
            className={`info-amex-filter-btn ${selectedCategory === 'pagos' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-building-columns" />
            Cuentas BBVA
          </button>
          <button
            onClick={() => setSelectedCategory('cobertura')}
            className={`info-amex-filter-btn ${selectedCategory === 'cobertura' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-map-location-dot" />
            Cobertura Free
          </button>
          <button
            onClick={() => setSelectedCategory('maletas')}
            className={`info-amex-filter-btn ${selectedCategory === 'maletas' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-suitcase-rolling" />
            Maleta Miami
          </button>
          <button
            onClick={() => setSelectedCategory('sede')}
            className={`info-amex-filter-btn ${selectedCategory === 'sede' ? 'active' : ''}`}
          >
            <AppIcon className="fa-solid fa-location-dot" />
            Sede Lince
          </button>
        </div>
      </div>

      {/* Grid de Imágenes Fijas */}
      <div className="info-amex-grid">
        {filteredImages.map((item) => (
          <div key={item.id} className="info-card">
            {/* Categoría */}
            <span className="info-card-badge" style={{ backgroundColor: item.badgeColor }}>
              {item.categoryLabel}
            </span>

            {/* Hint de Arrastrar */}
            <div className="info-card-drag-hint">
              <AppIcon className="fa-solid fa-hand" /> Arrastra a WhatsApp
            </div>

            {/* Contenedor Fijo de la Imagen */}
            <div className="info-card-media">
              <img
                src={item.imageUrl}
                alt={item.title}
                loading="eager"
                draggable={true}
                className="info-card-img"
                title="Arrastra esta imagen directamente hacia WhatsApp"
              />
              <div className="info-card-drag-bottom-banner">
                <AppIcon className="fa-solid fa-arrow-up-right-from-square" /> Arrastra esta imagen hacia WhatsApp
              </div>
            </div>

            {/* Contenido Fijo */}
            <div className="info-card-content">
              <h3 className="info-card-title">{item.title}</h3>
              <p className="info-card-desc">{item.description}</p>

              {/* Puntos Clave */}
              <div className="info-card-points">
                {item.quickSummary.map((point, pIdx) => (
                  <div key={pIdx} className="info-card-point-item">
                    <AppIcon className="fa-solid fa-check" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>

              {/* Acciones Rápidas */}
              <div className="info-card-actions">
                <button
                  type="button"
                  className="info-action-btn info-action-btn-copy-img"
                  onClick={() => handleCopyImage(item)}
                  title="Copia la imagen real al portapapeles. Luego presiona Ctrl + V en WhatsApp"
                >
                  <AppIcon className="fa-regular fa-copy" />
                  Copiar Imagen
                </button>

                <button
                  type="button"
                  className="info-action-btn info-action-btn-copy-text"
                  onClick={() => handleCopyText(item)}
                  title="Copia el mensaje de WhatsApp con formato listo para enviar"
                >
                  <AppIcon className="fa-brands fa-whatsapp" />
                  Copiar Texto
                </button>

                <button
                  type="button"
                  className="info-action-btn info-action-btn-download"
                  onClick={() => downloadImage(item.imageUrl, item.filename)}
                  title="Descargar imagen en tamaño original"
                >
                  <AppIcon className="fa-solid fa-download" />
                  Descargar Imagen
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredImages.length === 0 && (
        <div
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border, #e2e6ed)',
            borderRadius: '8px',
            padding: '40px',
            textAlign: 'center',
            color: 'var(--amex-ink-secondary, #475569)'
          }}
        >
          <AppIcon className="fa-solid fa-image" style={{ fontSize: '40px', marginBottom: '12px', color: 'var(--amex-ink-muted, #64748b)' }} />
          <h3 style={{ color: 'var(--amex-ink, #0f172a)', margin: '0 0 6px 0' }}>No se encontraron imágenes</h3>
          <p style={{ margin: 0, fontSize: '13px' }}>Prueba con otro término o selecciona &quot;Todas&quot;.</p>
        </div>
      )}
    </div>
  );
}
