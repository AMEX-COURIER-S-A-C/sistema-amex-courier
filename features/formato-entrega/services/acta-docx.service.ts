import {
  Document,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  AlignmentType,
  Packer,
  WidthType,
  BorderStyle,
  UnderlineType,
  Footer,
  PageNumber,
} from 'docx';
import saveAs from 'file-saver';
import { ActaEntregaData } from '../types';
import {
  calculateActaTotals,
  formatPesoKg,
  getResolvedActaItems,
} from '../utils/actaPackages';
import { buildActaPrintMeta, type ActaPrintMeta } from '../utils/actaPrintMeta';

/**
 * Genera y descarga un documento de Word (.docx) editable en A4 vertical multipágina
 * con tabla detallada de 6 columnas (#, WR, Consignatario, Tracking, Tipo, Peso),
 * encabezados repetidos por página y totales al pie.
 */
export async function generateActaEntregaDocx(
  data: ActaEntregaData,
  filename?: string,
  printMeta?: ActaPrintMeta
): Promise<void> {
  const meta = printMeta || buildActaPrintMeta();
  const items = getResolvedActaItems(data);
  const totals = calculateActaTotals(items);
  const countLabel = `${totals.totalPaquetes} ${totals.totalPaquetes === 1 ? 'PAQUETE' : 'PAQUETES'}`;

  const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const darkBorder = { style: BorderStyle.SINGLE, size: 8, color: '0F172A' };

  // 1. Tabla Superior de Datos (Fecha, Remitente, Destinatario)
  const topTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 24, type: WidthType.PERCENTAGE },
            shading: { fill: 'F1F5F9' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Fecha:', bold: true, font: 'Calibri', size: 20 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 76, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                children: [new TextRun({ text: data.fecha || '', font: 'Calibri', size: 20 })],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 24, type: WidthType.PERCENTAGE },
            shading: { fill: 'F1F5F9' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Remitente:', bold: true, font: 'Calibri', size: 20 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 76, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: data.remitente || 'AMEX COURIER',
                    font: 'Calibri',
                    size: 20,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 24, type: WidthType.PERCENTAGE },
            shading: { fill: 'F1F5F9' },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: 'Destinatario:', bold: true, font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 76, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: (data.destinatario || '').toUpperCase(),
                    bold: true,
                    font: 'Calibri',
                    size: 20,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // 2. Tabla Detallada de Paquetes (6 Columnas + Cabecera repetida en cada página)
  const colSpecs = [
    { label: '#', width: 5, align: AlignmentType.CENTER },
    { label: 'CÓDIGO WAREHOUSE', width: 22.5, align: AlignmentType.LEFT },
    { label: 'TRACKING', width: 21.5, align: AlignmentType.LEFT },
    { label: 'CONSIGNATARIO', width: 28, align: AlignmentType.LEFT },
    { label: 'TIPO', width: 10, align: AlignmentType.CENTER },
    { label: 'PESO (KG)', width: 13, align: AlignmentType.RIGHT },
  ];

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: colSpecs.map(
      (col) =>
        new TableCell({
          width: { size: col.width, type: WidthType.PERCENTAGE },
          shading: { fill: 'F1F5F9' },
          borders: {
            top: darkBorder,
            bottom: darkBorder,
            left: cellBorder,
            right: cellBorder,
          },
          children: [
            new Paragraph({
              alignment: col.align,
              spacing: { before: 45, after: 45 },
              children: [
                new TextRun({
                  text: col.label,
                  bold: true,
                  font: 'Calibri',
                  size: 16,
                  color: '0F172A',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows: TableRow[] =
    items.length > 0
      ? items.map((item, idx) => {
          const fill = idx % 2 === 1 ? 'F8FAFC' : undefined;
          const rowBorders = {
            top: cellBorder,
            bottom: cellBorder,
            left: cellBorder,
            right: cellBorder,
          };

          return new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: colSpecs[0].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: String(idx + 1),
                        bold: true,
                        font: 'Calibri',
                        size: 16,
                        color: '475569',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: colSpecs[1].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: item.wr,
                        bold: true,
                        font: 'Calibri',
                        size: 18,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: colSpecs[2].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: item.tracking || '—',
                        font: 'Calibri',
                        size: 17,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: colSpecs[3].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: item.consignatario || '—',
                        bold: Boolean(item.consignatario),
                        font: 'Calibri',
                        size: 17,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: colSpecs[4].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: item.tipo || '—',
                        bold: true,
                        font: 'Calibri',
                        size: 15,
                        color: '1E293B',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: colSpecs[5].width, type: WidthType.PERCENTAGE },
                shading: fill ? { fill } : undefined,
                borders: rowBorders,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 25, after: 25 },
                    children: [
                      new TextRun({
                        text: formatPesoKg(item.pesoKg),
                        bold: true,
                        font: 'Calibri',
                        size: 16,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          });
        })
      : [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                columnSpan: 6,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 120, after: 120 },
                    children: [
                      new TextRun({
                        text: '[Sin paquetes agregados]',
                        italics: true,
                        font: 'Calibri',
                        size: 18,
                        color: '94A3B8',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ];

  const totalRow =
    items.length > 0
      ? [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                columnSpan: 4,
                shading: { fill: 'F1F5F9' },
                borders: {
                  top: darkBorder,
                  bottom: darkBorder,
                  left: darkBorder,
                  right: cellBorder,
                },
                children: [
                  new Paragraph({
                    spacing: { before: 45, after: 45 },
                    children: [
                      new TextRun({
                        text: `TOTAL ENTREGADO: ${countLabel}`,
                        bold: true,
                        font: 'Calibri',
                        size: 17,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                shading: { fill: 'F1F5F9' },
                borders: {
                  top: darkBorder,
                  bottom: darkBorder,
                  left: cellBorder,
                  right: cellBorder,
                },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 45, after: 45 },
                    children: [
                      new TextRun({
                        text: 'PESO TOTAL',
                        bold: true,
                        font: 'Calibri',
                        size: 15,
                        color: '334155',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                shading: { fill: 'F1F5F9' },
                borders: {
                  top: darkBorder,
                  bottom: darkBorder,
                  left: cellBorder,
                  right: darkBorder,
                },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 45, after: 45 },
                    children: [
                      new TextRun({
                        text: totals.conPesoCount > 0 ? `${totals.totalPesoKg.toFixed(2)} kg` : '—',
                        bold: true,
                        font: 'Calibri',
                        size: 17,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ]
      : [];

  const packagesTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: darkBorder,
      bottom: darkBorder,
      left: darkBorder,
      right: darkBorder,
    },
    rows: [headerRow, ...bodyRows, ...totalRow],
  });

  // 3. Tabla Recibido Por
  const recibidoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { fill: 'F1F5F9' },
            children: [
              new Paragraph({
                keepNext: true,
                children: [
                  new TextRun({ text: 'Recibido por', bold: true, font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 100, after: 100 },
                children: [
                  new TextRun({ text: 'Nombre:  ', bold: true, font: 'Calibri', size: 20 }),
                  new TextRun({ text: data.recibidoPorNombre || '', font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 100, after: 100 },
                children: [
                  new TextRun({ text: 'DNI, CE:  ', bold: true, font: 'Calibri', size: 20 }),
                  new TextRun({ text: data.recibidoPorDni || '', font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 100, after: 100 },
                children: [
                  new TextRun({ text: 'Fecha:  ', bold: true, font: 'Calibri', size: 20 }),
                  new TextRun({ text: data.recibidoPorFecha || '', font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({
                keepNext: true,
                spacing: { before: 100, after: 100 },
                children: [
                  new TextRun({ text: 'Hora:  ', bold: true, font: 'Calibri', size: 20 }),
                  new TextRun({ text: data.recibidoPorHora || '', font: 'Calibri', size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Pie de página en todas las hojas de Word (trabajador + hora Perú + Página X de Y)
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const topHairline = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const pageFooter = new Footer({
    children: [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: topHairline,
          bottom: noBorder,
          left: noBorder,
          right: noBorder,
          insideHorizontal: noBorder,
          insideVertical: noBorder,
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 70, type: WidthType.PERCENTAGE },
                borders: { top: topHairline, bottom: noBorder, left: noBorder, right: noBorder },
                children: [
                  new Paragraph({
                    spacing: { before: 60, after: 0 },
                    children: [
                      new TextRun({
                        text: `Emitido por ${meta.operatorName} · ${meta.timestamp}`,
                        font: 'Calibri',
                        size: 15,
                        color: '64748B',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 30, type: WidthType.PERCENTAGE },
                borders: { top: topHairline, bottom: noBorder, left: noBorder, right: noBorder },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 60, after: 0 },
                    children: [
                      new TextRun({
                        text: 'Página ',
                        font: 'Calibri',
                        size: 15,
                        color: '64748B',
                      }),
                      new TextRun({
                        children: [PageNumber.CURRENT],
                        font: 'Calibri',
                        size: 15,
                        color: '64748B',
                      }),
                      new TextRun({
                        text: ' de ',
                        font: 'Calibri',
                        size: 15,
                        color: '64748B',
                      }),
                      new TextRun({
                        children: [PageNumber.TOTAL_PAGES],
                        font: 'Calibri',
                        size: 15,
                        color: '64748B',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Construir Documento Completo A4 Vertical
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 210mm
              height: 16838, // A4 297mm
            },
            margin: {
              top: 850, // ~1.5 cm
              bottom: 960,
              left: 794, // ~1.4 cm
              right: 794,
              footer: 400,
            },
          },
        },
        footers: {
          default: pageFooter,
        },
        children: [
          // Título
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { after: 220 },
            children: [
              new TextRun({
                text: 'ACTA DE ENTREGA',
                bold: true,
                font: 'Calibri',
                size: 32,
                color: '0F172A',
              }),
            ],
          }),

          // Tabla Superior
          topTable,

          new Paragraph({ spacing: { before: 160, after: 120 } }),

          // Tabla Detallada de 6 Columnas
          packagesTable,

          new Paragraph({ spacing: { before: 200, after: 100 } }),

          // Cláusula de Cargo (Centrado y unida al bloque de firma)
          new Paragraph({
            alignment: AlignmentType.CENTER,
            keepNext: true,
            spacing: { after: 50 },
            children: [
              new TextRun({ text: 'CARGO: ', bold: true, font: 'Calibri', size: 18 }),
              new TextRun({
                text: 'Certifico que he recibido el(los) paquete(s) indicado(s)',
                underline: { type: UnderlineType.SINGLE },
                font: 'Calibri',
                size: 18,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            keepNext: true,
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: 'anteriormente en buen estado y conforme a lo descrito.',
                underline: { type: UnderlineType.SINGLE },
                font: 'Calibri',
                size: 18,
              }),
            ],
          }),

          // Tabla Recibido Por
          recibidoTable,

          new Paragraph({ spacing: { before: 620, after: 80 } }),

          // Línea de Firma
          new Paragraph({
            children: [
              new TextRun({
                text: 'Firma: __________________________________________________',
                font: 'Calibri',
                size: 20,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeClient = (data.destinatario || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_');
  const finalName = filename || `Acta_Entrega_${safeClient}_${Date.now()}.docx`;
  saveAs(blob, finalName);
}
