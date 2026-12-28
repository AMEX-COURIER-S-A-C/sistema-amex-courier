import { describe, it, expect } from 'vitest';
import {
  cleanRouteAddress,
  cleanRoutePhone,
  consolidateRutaParadas,
  detectCurrencyAndAmount,
  formatCobroSummary,
} from '@/lib/utils/rutaAiMerge';

describe('rutaAiMerge', () => {
  it('limpia frases de relleno en direcciones de envío', () => {
    expect(cleanRouteAddress('Direccion de envio es Calle ortega y gasset 183 dpto 601')).toBe(
      'Calle ortega y gasset 183 dpto 601'
    );
    expect(cleanRouteAddress('Enviar a:\nAV AVIACION 2905')).toBe('AV AVIACION 2905');
    expect(cleanRouteAddress('Dirección: Javier prado oeste 1975\ndpto 102')).toBe(
      'Javier prado oeste 1975 dpto 102'
    );
  });

  it('normaliza teléfonos peruanos de 9 dígitos', () => {
    expect(cleanRoutePhone('985025240')).toBe('985 025 240');
    expect(cleanRoutePhone('+51 908 860 149')).toBe('908 860 149');
  });

  it('detecta correctamente soles (PEN) y dólares (USD)', () => {
    expect(detectCurrencyAndAmount('S/ 20.00')).toEqual({ montoCobro: 20, monedaCobro: 'PEN' });
    expect(detectCurrencyAndAmount(20, 'PEN')).toEqual({ montoCobro: 20, monedaCobro: 'PEN' });
    expect(detectCurrencyAndAmount('$15.50')).toEqual({ montoCobro: 15.5, monedaCobro: 'USD' });
    expect(detectCurrencyAndAmount(15.5, 'USD')).toEqual({ montoCobro: 15.5, monedaCobro: 'USD' });
    expect(detectCurrencyAndAmount(0, 'PEN')).toEqual({ montoCobro: 0, monedaCobro: 'PEN' });
  });

  it('consolida destinatarios repetidos entre imágenes y fusiona WRs sin duplicar', () => {
    const result = consolidateRutaParadas([
      {
        destinatario: 'MAURICIO PACHECO ZEA',
        wrCodesRaw: '517726-516364-516076',
        direccion: 'Direccion de envio es Calle ortega y gasset 183 dpto 601',
        distrito: 'SURQUILLO',
        telefono: '985025240',
        montoCobro: 0,
        monedaCobro: 'PEN',
      },
      {
        destinatario: 'Mauricio Pacheco Zea',
        wrCodesRaw: '516076-512518',
        direccion: 'Calle ortega y gasset 183',
        distrito: '',
        telefono: '',
        montoCobro: 25,
        monedaCobro: 'PEN',
      },
      {
        destinatario: 'RUTA ALESKA',
        wrCodesRaw: '518032-517958-517959-517669-\n517041-517330-517279',
        direccion: 'Javier prado oeste 1975 dpto 102',
        distrito: 'SAN ISIDRO',
        telefono: '908 860 149',
        montoCobro: 20,
        monedaCobro: 'PEN',
      },
    ]);

    expect(result.paradas).toHaveLength(2);
    expect(result.mergedCount).toBe(1);
    expect(result.totalWrCount).toBe(11); // 4 únicos Mauricio + 7 únicos Aleska

    const mauricio = result.paradas[0];
    expect(mauricio.destinatario).toBe('MAURICIO PACHECO ZEA');
    expect(mauricio.wrCodes).toBe('WR000517726 / WR000516364 / WR000516076 / WR000512518');
    expect(mauricio.bultos).toBe('4 CJS');
    expect(mauricio.direccion).toBe('Calle ortega y gasset 183 dpto 601');
    expect(mauricio.distrito).toBe('SURQUILLO');
    expect(mauricio.telefono).toBe('985 025 240');
    expect(mauricio.montoCobro).toBe(25);
    expect(mauricio.monedaCobro).toBe('PEN');

    const aleska = result.paradas[1];
    expect(aleska.bultos).toBe('7 CJS');
    expect(aleska.montoCobro).toBe(20);
    expect(aleska.monedaCobro).toBe('PEN');
  });

  it('formatea resúmenes de cobro con moneda mixta', () => {
    expect(
      formatCobroSummary([
        { montoCobro: 20, monedaCobro: 'PEN' },
        { montoCobro: 15, monedaCobro: 'USD' },
        { montoCobro: 10.5, monedaCobro: 'PEN' },
      ])
    ).toBe('S/ 30.50 + $ 15.00 USD');
  });
});
