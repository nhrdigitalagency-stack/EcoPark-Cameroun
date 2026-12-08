import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import type { ParkSettings, Payment, Ticket } from '../types/ecopark';
import { formatCurrency, formatDateOnly, formatDateTime } from './format';

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  especes: 'Espèces',
  mobile_money: 'Mobile Money',
  carte: 'Carte bancaire',
  virement: 'Virement',
  autre: 'Autre',
};

export const PAYMENT_PURPOSE_LABELS: Record<string, string> = {
  paiement_complet: 'Paiement complet',
  acompte: 'Acompte',
  solde: 'Solde',
  autre: 'Autre',
};

export const SERVICE_CATEGORY_LABELS: Record<string, string> = {
  entree: 'Entrée parc',
  visite_guidee: 'Visite guidée',
  loisir: 'Loisirs & activités',
  restauration: 'Restauration',
  hebergement: 'Hébergement',
  espace: 'Location d’espace',
  evenement: 'Événement',
};

export const VISIT_TYPE_LABELS: Record<string, string> = {
  individuel: 'Individuel',
  famille: 'Famille',
  groupe: 'Groupe',
};

/**
 * Export table rows as UTF-8 BOM CSV with semicolon delimiter (Excel FR standard)
 */
export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Export table rows as Excel (.xlsx)
 */
export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

/**
 * Export structured report as branded EcoPark PDF
 */
export function exportReportToPdf(params: {
  filename: string;
  title: string;
  subtitle: string;
  filtersSummary: string;
  authorName: string;
  settings: ParkSettings;
  kpis: { label: string; value: string }[];
  headers: string[];
  rows: (string | number)[][];
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const { settings, title, subtitle, filtersSummary, authorName, kpis, headers, rows } = params;

  // Brand top bar
  doc.setFillColor(14, 90, 51);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(settings.parkName, 14, 11);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(title, 14, 18);

  doc.setFontSize(8.5);
  doc.text(`Édité le ${formatDateTime(new Date().toISOString(), settings.timezone)}`, 283, 10, {
    align: 'right',
  });
  doc.text(`Auteur : ${authorName}`, 283, 16, { align: 'right' });

  // Filters strip
  doc.setTextColor(20, 40, 29);
  doc.setFontSize(9);
  doc.text(`${subtitle} — Filtres : ${filtersSummary}`, 14, 32);

  // KPI summary line
  let startY = 38;
  if (kpis.length > 0) {
    const colW = (269 - (kpis.length - 1) * 4) / kpis.length;
    kpis.forEach((k, idx) => {
      const x = 14 + idx * (colW + 4);
      doc.setFillColor(245, 247, 243);
      doc.setDrawColor(226, 232, 223);
      doc.roundedRect(x, startY, colW, 14, 2, 2, 'FD');
      doc.setFontSize(7.5);
      doc.setTextColor(95, 115, 103);
      doc.text(k.label, x + 3, startY + 5);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(14, 90, 51);
      doc.text(k.value, x + 3, startY + 11);
      doc.setFont('helvetica', 'normal');
    });
    startY += 20;
  }

  autoTable(doc, {
    startY,
    head: [headers],
    body: rows.length > 0 ? rows : [['Aucune donnée sur cette période']],
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [20, 40, 29] },
    headStyles: { fillColor: [14, 90, 51], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 247] },
    margin: { left: 14, right: 14 },
  });

  // Footer
  const pageCount = doc.getNumberOfPages();
  const footerInfo = [settings.parkName, settings.address, settings.phone].filter(Boolean).join(' · ');
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(95, 115, 103);
    doc.text(footerInfo, 14, 202);
    doc.text(`Page ${i} / ${pageCount}`, 283, 202, { align: 'right' });
  }

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}

/**
 * Export consolidated Activity Report PDF combining Visitors, Sales, and Reservations
 */
export function exportCompleteActivityPdf(params: {
  filename: string;
  periodLabel: string;
  filtersSummary: string;
  authorName: string;
  settings: ParkSettings;
  kpis: { label: string; value: string }[];
  sections: {
    heading: string;
    headers: string[];
    rows: (string | number)[][];
  }[];
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const { settings, periodLabel, filtersSummary, authorName, kpis, sections } = params;

  // Brand top bar
  doc.setFillColor(14, 90, 51);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(`${settings.parkName} — Rapport d’activité complet`, 14, 11);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Visiteurs · Ventes & Recettes · Réservations (${periodLabel})`, 14, 18);

  doc.setFontSize(8.5);
  doc.text(`Édité le ${formatDateTime(new Date().toISOString(), settings.timezone)}`, 283, 10, {
    align: 'right',
  });
  doc.text(`Auteur : ${authorName}`, 283, 16, { align: 'right' });

  doc.setTextColor(20, 40, 29);
  doc.setFontSize(9);
  doc.text(`Filtres appliqués : ${filtersSummary}`, 14, 31);

  let currentY = 36;
  if (kpis.length > 0) {
    const colW = (269 - (kpis.length - 1) * 4) / kpis.length;
    kpis.forEach((k, idx) => {
      const x = 14 + idx * (colW + 4);
      doc.setFillColor(245, 247, 243);
      doc.setDrawColor(226, 232, 223);
      doc.roundedRect(x, currentY, colW, 14, 2, 2, 'FD');
      doc.setFontSize(7.5);
      doc.setTextColor(95, 115, 103);
      doc.text(k.label, x + 3, currentY + 5);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(14, 90, 51);
      doc.text(k.value, x + 3, currentY + 11);
      doc.setFont('helvetica', 'normal');
    });
    currentY += 21;
  }

  sections.forEach((sec, idx) => {
    if (idx > 0) {
      const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? currentY;
      if (lastY > 165) {
        doc.addPage();
        currentY = 18;
      } else {
        currentY = lastY + 10;
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(14, 90, 51);
    doc.text(`${idx + 1}. ${sec.heading} (${sec.rows.length})`, 14, currentY);
    doc.setFont('helvetica', 'normal');

    autoTable(doc, {
      startY: currentY + 3,
      head: [sec.headers],
      body: sec.rows.length > 0 ? sec.rows : [['Aucune donnée sur cette période']],
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [20, 40, 29] },
      headStyles: { fillColor: [14, 90, 51], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 247] },
      margin: { left: 14, right: 14 },
    });
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(95, 115, 103);
    doc.text(`${settings.parkName} · ${settings.address} · ${settings.phone}`, 14, 202);
    doc.text(`Page ${i} / ${pageCount}`, 283, 202, { align: 'right' });
  }

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}

/**
 * Generate printable PDF Ticket (A6 or 80mm thermal) with embedded QR code
 */
export async function exportTicketPdf(
  ticket: Ticket,
  settings: ParkSettings,
  format: 'A6' | '80mm'
): Promise<void> {
  const qrDataUrl = await QRCode.toDataURL(ticket.qrToken, {
    width: 300,
    margin: 1,
    color: { dark: '#14281D', light: '#FFFFFF' },
  });

  const isThermal = format === '80mm';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isThermal ? [80, 145] : [105, 148],
  });

  const pageW = isThermal ? 80 : 105;

  // Header band
  doc.setFillColor(14, 90, 51);
  doc.rect(0, 0, pageW, 20, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 11 : 13);
  doc.text(settings.parkName.toUpperCase(), pageW / 2, 9, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('BILLET D’ACCÈS OFFICIEL', pageW / 2, 15, { align: 'center' });

  // Reference & details
  doc.setTextColor(20, 40, 29);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 11 : 13);
  doc.text(ticket.ref, pageW / 2, 29, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 8.5 : 9.5);
  let y = 37;
  const lines = [
    ['Prestation :', ticket.serviceName],
    ['Date de validité :', formatDateOnly(ticket.validDate, settings.timezone)],
    ['Nombre de personnes :', `${ticket.persons} personne${ticket.persons > 1 ? 's' : ''}`],
    ['Entrées autorisées :', `${ticket.maxEntries}`],
    ['Émis le :', formatDateTime(ticket.issuedAt, settings.timezone)],
  ];

  lines.forEach(([label, val]) => {
    doc.setTextColor(95, 115, 103);
    doc.text(label, 8, y);
    doc.setTextColor(20, 40, 29);
    doc.setFont('helvetica', 'bold');
    doc.text(val, pageW - 8, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += 6.5;
  });

  // QR code (opaque token only — zero PII)
  const qrSize = isThermal ? 42 : 48;
  doc.addImage(qrDataUrl, 'PNG', (pageW - qrSize) / 2, y + 3, qrSize, qrSize);

  const afterQrY = y + qrSize + 9;
  doc.setFontSize(7.5);
  doc.setTextColor(95, 115, 103);
  doc.text('Présentez ce QR code au contrôle d’accès.', pageW / 2, afterQrY, { align: 'center' });
  doc.text(
    settings.allowReentry ? 'Réentrée autorisée le même jour.' : 'Sortie définitive (réentrée non autorisée).',
    pageW / 2,
    afterQrY + 4.5,
    { align: 'center' }
  );
  doc.text(`${settings.phone} · ${settings.email}`, pageW / 2, afterQrY + 10, { align: 'center' });

  doc.save(`${ticket.ref}-${format}.pdf`);
}

/**
 * Generate printable PDF Payment Receipt (80mm format)
 */
export function exportReceiptPdf(payment: Payment, settings: ParkSettings): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, 145] });
  const pageW = 80;

  doc.setFillColor(14, 90, 51);
  doc.rect(0, 0, pageW, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(settings.parkName, pageW / 2, 8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    payment.kind === 'remboursement'
      ? 'REÇU DE REMBOURSEMENT'
      : payment.kind === 'annulation'
      ? 'AVIS D’ANNULATION'
      : 'REÇU DE PAIEMENT',
    pageW / 2,
    14,
    { align: 'center' }
  );

  doc.setTextColor(20, 40, 29);
  doc.setFontSize(7.5);
  doc.text(settings.address, pageW / 2, 24, { align: 'center' });
  doc.text(`${settings.phone} · ${settings.email}`, pageW / 2, 28, { align: 'center' });

  doc.setDrawColor(226, 232, 223);
  doc.line(6, 32, pageW - 6, 32);

  let y = 39;
  const rows: [string, string][] = [
    ['N° Reçu', payment.receiptRef],
    ['Réf. Paiement', payment.ref],
    ['Date / Heure', formatDateTime(payment.paidAt, settings.timezone)],
    ['Objet', payment.linkedLabel],
    ['Nature', PAYMENT_PURPOSE_LABELS[payment.purpose] || payment.purpose],
    ['Moyen', PAYMENT_METHOD_LABELS[payment.method] || payment.method],
  ];
  if (payment.providerReference) {
    rows.push(['Réf. Opérateur', payment.providerReference]);
  }
  rows.push(['Agent', payment.agentName]);

  doc.setFontSize(8);
  rows.forEach(([k, v]) => {
    doc.setTextColor(95, 115, 103);
    doc.text(k, 6, y);
    doc.setTextColor(20, 40, 29);
    doc.setFont('helvetica', 'bold');
    doc.text(v.slice(0, 26), pageW - 6, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += 6;
  });

  doc.line(6, y + 1, pageW - 6, y + 1);
  y += 9;

  doc.setFillColor(232, 245, 224);
  doc.roundedRect(6, y - 6, pageW - 12, 13, 2, 2, 'F');
  doc.setTextColor(14, 90, 51);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('MONTANT', 10, y + 2);
  doc.setFontSize(11);
  const sign = payment.kind === 'encaissement' ? '' : '-';
  doc.text(`${sign}${formatCurrency(payment.amount, payment.currency)}`, pageW - 10, y + 2, {
    align: 'right',
  });

  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(95, 115, 103);
  const footerLines = doc.splitTextToSize(settings.receiptFooter, pageW - 12);
  doc.text(footerLines, pageW / 2, y, { align: 'center' });

  doc.save(`${payment.receiptRef}.pdf`);
}
