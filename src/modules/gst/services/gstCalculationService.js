export function extractStateCodeFromGstin(gstin = '') {
  const clean = String(gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z0-9]{13}$/.test(clean)) {
    return clean.slice(0, 2);
  }
  return '';
}

export function isInterStateSupply({ sellerStateCode = '', buyerGstin = '', buyerStateCode = '' } = {}) {
  const seller = String(sellerStateCode || '').trim();
  const buyer = extractStateCodeFromGstin(buyerGstin) || String(buyerStateCode || '').trim();
  if (!seller || !buyer) return false;
  return seller !== buyer;
}

export function calculateGstLine({
  qty = 1,
  unitPrice = 0,
  discount = 0,
  taxRate = 18,
  cessRate = 0,
  taxPreference = 'Taxable',
  isInterState = false
} = {}) {
  const q = Number(qty || 0);
  const price = Number(unitPrice || 0);
  const disc = Number(discount || 0);
  const taxableValue = Number(Math.max(0, q * price - disc).toFixed(2));

  if (['Exempt', 'Nil Rated', 'Non-GST'].includes(taxPreference)) {
    return {
      taxableValue,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      taxAmount: 0,
      lineTotal: taxableValue
    };
  }

  const rate = Number(taxRate || 0);
  const cRate = Number(cessRate || 0);
  const totalGst = Number(((taxableValue * rate) / 100).toFixed(2));
  const cess = Number(((taxableValue * cRate) / 100).toFixed(2));

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (isInterState) {
    igst = totalGst;
  } else {
    cgst = Number((totalGst / 2).toFixed(2));
    sgst = Number((totalGst - cgst).toFixed(2));
  }

  const taxAmount = Number((cgst + sgst + igst + cess).toFixed(2));
  return {
    taxableValue,
    cgst,
    sgst,
    igst,
    cess,
    taxAmount,
    lineTotal: Number((taxableValue + taxAmount).toFixed(2))
  };
}

export function classifySupply({ partyGstin = '', grandTotal = 0, taxPreference = 'Taxable', isInterState = false } = {}) {
  if (taxPreference === 'Exempt') return 'EXEMPT';
  if (taxPreference === 'Nil Rated') return 'NIL_RATED';
  if (taxPreference === 'Non-GST') return 'NON_GST';
  if (String(partyGstin || '').trim().length >= 15) return 'B2B';
  if (isInterState && Number(grandTotal || 0) > 250000) return 'B2C_LARGE';
  return 'B2C_SMALL';
}

export function formatReturnPeriod(dateInput = new Date()) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

