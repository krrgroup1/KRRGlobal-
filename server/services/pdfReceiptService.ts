import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { RECEIPTS_DIR } from '../db.ts';

export function amountToWords(amount: number, currency: string, lang: 'en' | 'fr'): string {
  const whole = Math.floor(amount);
  const onesEn = [
    'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
  ];
  const tensEn = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  const onesFr = [
    'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
    'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf',
  ];
  const tensFr = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante-dix', 'quatre-vingt', 'quatre-vingt-dix'];

  function convertEn(n: number): string {
    if (n < 20) return onesEn[n];
    if (n < 100) return tensEn[Math.floor(n / 10)] + (n % 10 ? '-' + onesEn[n % 10] : '');
    if (n < 1000) {
      return onesEn[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + convertEn(n % 100) : '');
    }
    if (n < 1_000_000) {
      return convertEn(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + convertEn(n % 1000) : '');
    }
    if (n < 1_000_000_000) {
      return convertEn(Math.floor(n / 1_000_000)) + ' million' + (n % 1_000_000 ? ' ' + convertEn(n % 1_000_000) : '');
    }
    return String(n);
  }

  function convertFr(n: number): string {
    if (n < 20) return onesFr[n];
    if (n < 70) return tensFr[Math.floor(n / 10)] + (n % 10 ? (n % 10 === 1 ? ' et un' : '-' + onesFr[n % 10]) : '');
    if (n < 80) return 'soixante-' + onesFr[n - 60];
    if (n < 100) return 'quatre-vingt' + (n % 20 ? '-' + onesFr[n % 20] : n === 80 ? 's' : '');
    if (n < 1000) {
      const h = Math.floor(n / 100);
      const prefix = h === 1 ? 'cent' : onesFr[h] + ' cent' + (n % 100 === 0 ? 's' : '');
      return prefix + (n % 100 ? ' ' + convertFr(n % 100) : '');
    }
    if (n < 1_000_000) {
      const k = Math.floor(n / 1000);
      const prefix = k === 1 ? 'mille' : convertFr(k) + ' mille';
      return prefix + (n % 1000 ? ' ' + convertFr(n % 1000) : '');
    }
    if (n < 1_000_000_000) {
      const m = Math.floor(n / 1_000_000);
      return convertFr(m) + (m > 1 ? ' millions' : ' million') + (n % 1_000_000 ? ' ' + convertFr(n % 1_000_000) : '');
    }
    return String(n);
  }

  const words = lang === 'fr' ? convertFr(whole) : convertEn(whole);
  const formatted = words.charAt(0).toUpperCase() + words.slice(1);
  return `${formatted} ${currency}`;
}

export interface ReceiptGenerationInput {
  receiptNumber: string;
  verificationCode: string;
  verificationUrl: string;
  language: 'en' | 'fr';
  school: {
    name: string;
    slogan?: string;
    address?: string;
    city?: string;
    region?: string;
    country: string;
    phone?: string;
    email?: string;
    website?: string;
    registration_number?: string;
    tax_id?: string;
    receipt_declaration?: string;
    authorized_signatory_name?: string;
    authorized_signatory_title?: string;
    white_label_footer?: number;
  };
  student: {
    full_name: string;
    student_reg_no: string;
    class_name: string;
    section: string;
    academic_year: string;
  };
  parent: {
    full_name: string;
    phone: string;
    email: string;
  };
  payment: {
    transactionRef: string;
    paymentMethod: 'MTN_MOMO' | 'ORANGE_MONEY';
    amount: number;
    currency: string;
    amountInWords: string;
    paymentDate: string;
    confirmationDate: string;
    feeCategory: string;
    installmentLabel: string;
    previousBalance: number;
    remainingBalance: number;
    confirmedByName: string;
    confirmedByDesignation?: string;
  };
  branding?: {
    logoPath?: string | null;
    stampPath?: string | null;
  };
  signature?: {
    imagePath?: string | null;
    signerName?: string;
    signerDesignation?: string;
    configVersion?: number | null;
  };
}

function isPdfKitEmbeddableImage(filePath?: string | null): filePath is string {
  if (!filePath || !fs.existsSync(filePath)) return false;
  try {
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(8);
    fs.readSync(fd, header, 0, 8, 0);
    fs.closeSync(fd);
    const isPng = header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
    const isJpg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    return isPng || isJpg;
  } catch {
    return false;
  }
}

export async function generateOfficialPdfReceipt(input: ReceiptGenerationInput): Promise<string> {
  const storedFilename = `receipt_${crypto.randomUUID()}.pdf`;
  const outputPath = path.join(RECEIPTS_DIR, storedFilename);
  const qrBuffer = await QRCode.toBuffer(input.verificationUrl, {
    width: 110,
    margin: 1,
    color: { dark: '#0F2942', light: '#FFFFFF' },
  });

  const isFr = input.language === 'fr';
  const labels = {
    title: isFr ? 'REÇU OFFICIEL DE PAIEMENT' : 'OFFICIAL PAYMENT RECEIPT',
    status: isFr ? 'CONFIRMÉ' : 'CONFIRMED',
    receiptNo: isFr ? 'Numéro de reçu' : 'Receipt Number',
    paymentRef: isFr ? 'Référence de transaction' : 'Payment Reference',
    confirmDate: isFr ? 'Date de confirmation' : 'Confirmation Date',
    academicYear: isFr ? 'Année académique' : 'Academic Year',
    studentInfo: isFr ? 'INFORMATIONS DE L’ÉLÈVE ET DU PARENT' : 'STUDENT & GUARDIAN INFORMATION',
    studentName: isFr ? 'Nom complet de l’élève' : 'Student Full Name',
    regNo: isFr ? 'Matricule élève' : 'Student Registration No.',
    classSection: isFr ? 'Classe & Section' : 'Class & Section',
    parentName: isFr ? 'Parent / Tuteur' : 'Parent / Guardian',
    parentContact: isFr ? 'Téléphone / Email' : 'Contact Phone / Email',
    paymentSummary: isFr ? 'DÉTAILS DU PAIEMENT CONFIRMÉ' : 'CONFIRMED PAYMENT BREAKDOWN',
    method: isFr ? 'Mode de paiement' : 'Payment Method',
    category: isFr ? 'Catégorie de frais' : 'Fee Category',
    installment: isFr ? 'Tranche / Échéance' : 'Installment Reference',
    payDate: isFr ? 'Date de transaction' : 'Transaction Date',
    prevBal: isFr ? 'Solde précédent' : 'Previous Balance',
    paidAmt: isFr ? 'Montant confirmé reçu' : 'Confirmed Amount Received',
    remBal: isFr ? 'Solde restant dû' : 'Remaining Balance',
    amtWords: isFr ? 'Montant en lettres' : 'Amount in Words',
    verifyCode: isFr ? 'Code de vérification' : 'Verification Code',
    scanQr: isFr ? 'Scannez pour vérifier l’authenticité' : 'Scan QR to verify authenticity',
    authorizedBy: isFr ? 'Confirmé par l’administration' : 'Verified & Confirmed By',
    signature: isFr ? 'Signature autorisée & Cachet' : 'Authorized Signature & Stamp',
    regLabel: isFr ? 'N° Autorisation' : 'Reg. No.',
    taxLabel: isFr ? 'N° Contribuable' : 'Tax ID',
  };

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);

    const pageWidth = doc.page.width - 88;
    const navy = '#0F2942';
    const slate = '#475569';
    const border = '#CBD5E1';
    const lightBg = '#F8FAFC';

    const hasLogo = isPdfKitEmbeddableImage(input.branding?.logoPath);
    const headerTextX = hasLogo ? 120 : 60;
    const headerTextW = hasLogo ? pageWidth - 250 : pageWidth - 190;

    // Top Institutional Header Band
    doc.rect(44, 44, pageWidth, 88).fill(navy);
    if (hasLogo && input.branding?.logoPath) {
      try {
        doc.rect(56, 56, 54, 54).fill('#FFFFFF');
        doc.image(input.branding.logoPath, 59, 59, { fit: [48, 48], align: 'center', valign: 'center' });
      } catch {
        // Fallback gracefully if image decode fails
      }
    }

    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(input.school.name, headerTextX, 56, {
      width: headerTextW,
    });
    if (input.school.slogan) {
      doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#CBD5E1').text(input.school.slogan, headerTextX, 78, {
        width: headerTextW,
      });
    }
    const locLine = [input.school.address, input.school.city, input.school.region, input.school.country]
      .filter(Boolean)
      .join(', ');
    doc.font('Helvetica').fontSize(8).fillColor('#E2E8F0').text(locLine, headerTextX, 94, {
      width: headerTextW,
    });
    const contactLine = [input.school.phone, input.school.email, input.school.website]
      .filter(Boolean)
      .join('  |  ');
    doc.text(contactLine, headerTextX, 108, { width: headerTextW });

    // Right Receipt Heading Box inside Header
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#FBBF24').text(labels.title, pageWidth - 130, 58, {
      width: 158,
      align: 'right',
    });
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#FFFFFF').text(input.receiptNumber, pageWidth - 130, 76, {
      width: 158,
      align: 'right',
    });
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#34D399').text(labels.status, pageWidth - 130, 94, {
      width: 158,
      align: 'right',
    });

    let y = 144;

    // Optional verified registration & tax numbers (only if supplied by school)
    const legalMeta: string[] = [];
    if (input.school.registration_number) {
      legalMeta.push(`${labels.regLabel}: ${input.school.registration_number}`);
    }
    if (input.school.tax_id) {
      legalMeta.push(`${labels.taxLabel}: ${input.school.tax_id}`);
    }
    if (legalMeta.length > 0) {
      doc.font('Helvetica').fontSize(8.5).fillColor(slate).text(legalMeta.join('   •   '), 44, y);
      y += 18;
    }

    // Metadata strip
    doc.rect(44, y, pageWidth, 42).fillAndStroke(lightBg, border);
    const colW = pageWidth / 3;
    doc.fillColor(slate).font('Helvetica').fontSize(8);
    doc.text(labels.paymentRef, 54, y + 8);
    doc.text(labels.confirmDate, 54 + colW, y + 8);
    doc.text(labels.academicYear, 54 + colW * 2, y + 8);

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(9.5);
    doc.text(input.payment.transactionRef, 54, y + 21, { width: colW - 14 });
    doc.text(input.payment.confirmationDate, 54 + colW, y + 21, { width: colW - 14 });
    doc.text(input.student.academic_year, 54 + colW * 2, y + 21, { width: colW - 14 });

    y += 56;

    // Student & Guardian Box
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(navy).text(labels.studentInfo, 44, y);
    y += 14;
    doc.rect(44, y, pageWidth, 82).stroke(border);

    const halfW = pageWidth / 2;
    doc.font('Helvetica').fontSize(8.5).fillColor(slate);
    doc.text(labels.studentName, 56, y + 10);
    doc.text(labels.regNo, 56 + halfW, y + 10);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F172A');
    doc.text(input.student.full_name, 56, y + 22, { width: halfW - 20 });
    doc.text(input.student.student_reg_no, 56 + halfW, y + 22, { width: halfW - 20 });

    doc.font('Helvetica').fontSize(8.5).fillColor(slate);
    doc.text(labels.classSection, 56, y + 44);
    doc.text(labels.parentName, 56 + halfW, y + 44);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0F172A');
    doc.text(`${input.student.class_name} (${input.student.section})`, 56, y + 56, { width: halfW - 20 });
    doc.text(`${input.parent.full_name} · ${input.parent.phone}`, 56 + halfW, y + 56, { width: halfW - 20 });

    y += 98;

    // Confirmed Payment Table
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(navy).text(labels.paymentSummary, 44, y);
    y += 14;

    const methodLabel = input.payment.paymentMethod === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money';
    const formatMoney = (val: number) =>
      `${val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${input.payment.currency}`;

    const rows: Array<[string, string, boolean?]> = [
      [labels.method, methodLabel],
      [labels.category, input.payment.feeCategory],
      [labels.installment, input.payment.installmentLabel],
      [labels.payDate, input.payment.paymentDate],
      [labels.prevBal, formatMoney(input.payment.previousBalance)],
      [labels.paidAmt, formatMoney(input.payment.amount), true],
      [labels.remBal, formatMoney(input.payment.remainingBalance)],
      [labels.amtWords, input.payment.amountInWords],
    ];

    rows.forEach(([label, value, highlight], idx) => {
      const rowH = 23;
      if (highlight) {
        doc.rect(44, y, pageWidth, rowH).fillAndStroke('#ECFDF5', border);
      } else {
        doc.rect(44, y, pageWidth, rowH).fillAndStroke(idx % 2 === 0 ? '#FFFFFF' : lightBg, border);
      }
      doc.font('Helvetica').fontSize(9).fillColor(slate).text(label, 56, y + 6.5, { width: 185 });
      doc
        .font('Helvetica-Bold')
        .fontSize(highlight ? 10 : 9)
        .fillColor(highlight ? '#065F46' : '#0F172A')
        .text(value, 245, y + 6.5, { width: pageWidth - 215, align: 'right' });
      y += rowH;
    });

    y += 16;

    // Declaration + Official Digital Signature + Optional Stamp + QR Verification Row
    const sigBoxH = 128;
    doc.rect(44, y, pageWidth - 135, sigBoxH).fillAndStroke(lightBg, border);
    doc.font('Helvetica').fontSize(8).fillColor('#334155').text(
      input.school.receipt_declaration ||
        'This receipt acknowledges the payment amount stated above, as reviewed and confirmed by the authorized school administration. It is an official record of the confirmed payment and should be retained for future reference.',
      56,
      y + 10,
      { width: pageWidth - 160, lineGap: 1.5 }
    );

    const approverLine = `${labels.authorizedBy}: ${input.payment.confirmedByName}${
      input.payment.confirmedByDesignation ? ` (${input.payment.confirmedByDesignation})` : ''
    }`;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(navy).text(approverLine, 56, y + 54, {
      width: pageWidth - 160,
    });

    const hasSigImage = isPdfKitEmbeddableImage(input.signature?.imagePath);
    const hasStampImage = isPdfKitEmbeddableImage(input.branding?.stampPath);

    if (hasSigImage && input.signature?.imagePath) {
      try {
        doc.image(input.signature.imagePath, 56, y + 68, { fit: [130, 38] });
      } catch {
        doc.font('Helvetica').fontSize(8).fillColor(slate).text(`${labels.signature}: __________________________`, 56, y + 84);
      }
    } else {
      doc.font('Helvetica').fontSize(8).fillColor(slate).text(`${labels.signature}: __________________________`, 56, y + 84);
    }

    if (hasStampImage && input.branding?.stampPath) {
      try {
        doc.image(input.branding.stampPath, 210, y + 66, { fit: [54, 48] });
      } catch {
        // Ignore invalid stamp decode
      }
    }

    const sigLabel = input.signature?.signerName || input.school.authorized_signatory_name || input.payment.confirmedByName;
    const sigTitle =
      input.signature?.signerDesignation || input.school.authorized_signatory_title || 'Authorized School Signatory';
    const verSuffix = input.signature?.configVersion ? ` · Sig v${input.signature.configVersion}` : '';
    doc.font('Helvetica').fontSize(7.5).fillColor(slate).text(`${sigLabel} — ${sigTitle}${verSuffix}`, 56, y + 111, {
      width: pageWidth - 160,
    });

    // QR Code Block
    doc.rect(44 + pageWidth - 125, y, 125, sigBoxH).stroke(border);
    doc.image(qrBuffer, 44 + pageWidth - 108, y + 12, { width: 90, height: 90 });
    doc.font('Helvetica').fontSize(7).fillColor(slate).text(input.verificationCode, 44 + pageWidth - 122, y + 108, {
      width: 119,
      align: 'center',
    });

    y += sigBoxH + 14;

    // Footer
    doc.font('Helvetica').fontSize(8).fillColor(slate).text(
      `${labels.scanQr}: ${input.verificationUrl}`,
      44,
      y,
      { align: 'center', width: pageWidth }
    );
    if (input.school.white_label_footer !== 0) {
      doc.font('Helvetica-Bold').fontSize(8).fillColor(navy).text(
        'Generated by KRR GLOBAL — Simplifying Education Administration',
        44,
        y + 13,
        { align: 'center', width: pageWidth }
      );
    }

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', (err) => reject(err));
  });

  return storedFilename;
}
