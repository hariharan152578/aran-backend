import dotenv from 'dotenv';
import connectDB from '../config/db.js';
import mongoose from 'mongoose';

// CRM
import Customer from '../modules/crm/models/Customer.js';
import Enquiry from '../modules/crm/models/Enquiry.js';
import Followup from '../modules/crm/models/Followup.js';

// Phase 1: Item Master, Warehouses, Inventory
import ItemCategory from '../modules/item-master/models/ItemCategory.js';
import ItemBrand from '../modules/item-master/models/ItemBrand.js';
import ItemUnit from '../modules/item-master/models/ItemUnit.js';
import Item from '../modules/item-master/models/Item.js';
import Warehouse from '../modules/warehouses/models/Warehouse.js';
import InventoryItemBalance from '../modules/inventory/models/InventoryItemBalance.js';
import { recordStockMovement } from '../modules/inventory/stockService.js';

// Phase 2: Purchases
import PurchaseRequisition from '../modules/purchases/models/PurchaseRequisition.js';
import PurchaseOrder from '../modules/purchases/models/PurchaseOrder.js';
import GoodsReceipt from '../modules/purchases/models/GoodsReceipt.js';
import PurchaseInvoice from '../modules/purchases/models/PurchaseInvoice.js';

// Phase 3: Manufacturing
import ProductionCard from '../modules/production/models/ProductionCard.js';
import ManufacturingProductionLink from '../modules/manufacturing/models/ManufacturingProductionLink.js';
import ProductionMaterialRequirement from '../modules/manufacturing/models/ProductionMaterialRequirement.js';

// Phase 4: Sales, Billing & POS
import Order from '../modules/sales/models/Order.js';
import Quotation from '../modules/sales/models/Quotation.js';
import Invoice from '../modules/accounts/models/Invoice.js';
import Payment from '../modules/accounts/models/Payment.js';
import POSSession from '../modules/pos/models/POSSession.js';

// Phase 5: Accounts & Accounting
import Account from '../modules/accounts/models/Account.js';
import AccountTransaction from '../modules/accounts/models/AccountTransaction.js';
import Expense from '../modules/accounts/models/Expense.js';
import FinancialYear from '../modules/accounting/models/FinancialYear.js';
import AccountingPeriod from '../modules/accounting/models/AccountingPeriod.js';
import BankReconciliation from '../modules/accounting/models/BankReconciliation.js';
import IncomeRecord from '../modules/accounting/models/IncomeRecord.js';
import {
  ensureDefaultChartOfAccounts,
  getSystemAccountByCode,
  postJournalEntry,
  postSalesInvoiceJournal,
  postCustomerReceiptJournal,
  postPurchaseInvoiceJournal
} from '../modules/accounting/services/accountingPostingService.js';

// Phase 6: GST & Compliance
import GstRegistration from '../modules/gst/models/GstRegistration.js';
import HsnSacMaster from '../modules/gst/models/HsnSacMaster.js';
import GstTaxRate from '../modules/gst/models/GstTaxRate.js';
import GstReturn from '../modules/gst/models/GstReturn.js';
import EInvoiceRecord from '../modules/gst/models/EInvoiceRecord.js';
import EWayBillRecord from '../modules/gst/models/EWayBillRecord.js';
import {
  recordInvoiceGst,
  recordPurchaseGst,
  reconcileGstr2b,
  getGstr1Summary,
  getGstr3bSummary
} from '../modules/gst/services/gstComplianceService.js';
import { formatReturnPeriod } from '../modules/gst/services/gstCalculationService.js';

// Dispatch, Installation, Service
import Vehicle from '../modules/dispatch/models/Vehicle.js';
import DispatchOrder from '../modules/dispatch/models/DispatchOrder.js';
import InstallationTeam from '../modules/installation/models/InstallationTeam.js';
import InstallationOrder from '../modules/installation/models/InstallationOrder.js';
import WarrantyCard from '../modules/service/models/WarrantyCard.js';
import Complaint from '../modules/service/models/Complaint.js';
import AMC from '../modules/service/models/AMC.js';

// Phase 7: Automation & Integrations
import AutomationRule from '../modules/automation/models/AutomationRule.js';
import ApprovalRequest from '../modules/automation/models/ApprovalRequest.js';
import Notification from '../modules/automation/models/Notification.js';
import AutomationTask from '../modules/automation/models/AutomationTask.js';
import IntegrationConfig from '../modules/automation/models/IntegrationConfig.js';
import BackgroundJob from '../modules/automation/models/BackgroundJob.js';
import { publishEvent, processPendingEvents } from '../modules/automation/services/automationEngine.js';

dotenv.config();

async function findOrCreate(Model, query, doc) {
  const existing = await Model.findOne(query);
  if (existing) return { doc: existing, created: false };
  const created = await Model.create(doc);
  return { doc: created, created: true };
}

async function seedAll() {
  await connectDB();
  console.log('Connected to MongoDB. Seeding enterprise demo data across all ERP pages (preserving existing Templates/Quotations/Orders)...');

  // 1. CRM Customers & Vendors
  const customerSeeds = [
    {
      name: 'Sri Murugan Builders Pvt Ltd',
      company: 'Sri Murugan Builders',
      phone: '9840011223',
      mobileNumber: '9840011223',
      email: 'projects@muruganbuilders.in',
      partyType: 'Customer',
      gstin: '33AABCM4512R1Z8',
      state: 'Tamil Nadu',
      billingAddress: '45 Anna Salai, Guindy, Chennai - 600032',
      openingBalance: 15000,
      balanceType: 'To Collect'
    },
    {
      name: 'Kovai Skyline Developers',
      company: 'Kovai Skyline',
      phone: '9894022334',
      mobileNumber: '9894022334',
      email: 'procurement@kovaiskyline.in',
      partyType: 'Customer',
      gstin: '33AAACK8890D1Z2',
      state: 'Tamil Nadu',
      billingAddress: '12 Avinashi Road, Peelamedu, Coimbatore - 641004'
    },
    {
      name: 'Prestige Glass & Facades (BLR)',
      company: 'Prestige Facades',
      phone: '9900133445',
      mobileNumber: '9900133445',
      email: 'orders@prestigefacades.in',
      partyType: 'Customer',
      gstin: '29AABCP7765K1Z4',
      state: 'Karnataka',
      billingAddress: '78 Indiranagar 100ft Rd, Bengaluru - 560038'
    },
    {
      name: 'Rehau Polymers India Ltd',
      company: 'Rehau Polymers',
      phone: '9811044556',
      mobileNumber: '9811044556',
      email: 'supply@rehau-demo.in',
      partyType: 'Vendor',
      supplierCode: 'SUP-REHAU',
      gstin: '33AAACR9921H1Z9',
      state: 'Tamil Nadu',
      billingAddress: 'Plot 19, SIPCOT Industrial Park, Sriperumbudur - 602105',
      paymentTerms: 30
    },
    {
      name: 'Saint-Gobain Architectural Glass',
      company: 'Saint-Gobain Glass',
      phone: '9822055667',
      mobileNumber: '9822055667',
      email: 'glass@sg-demo.in',
      partyType: 'Vendor',
      supplierCode: 'SUP-SGG',
      gstin: '33AAACS6634M1Z1',
      state: 'Tamil Nadu',
      billingAddress: 'Sriperumbudur Glass Float Plant, Kanchipuram - 602105'
    },
    {
      name: 'Roto Hardware Systems',
      company: 'Roto Frank India',
      phone: '9833066778',
      mobileNumber: '9833066778',
      email: 'sales@roto-demo.in',
      partyType: 'Vendor',
      supplierCode: 'SUP-ROTO',
      gstin: '29AAACR4411N1Z7',
      state: 'Karnataka',
      billingAddress: 'Bommasandra Industrial Area, Bengaluru - 560099'
    }
  ];

  const customersMap = {};
  for (const c of customerSeeds) {
    const { doc } = await findOrCreate(Customer, { name: c.name }, c);
    customersMap[c.name] = doc;
  }

  const cust1 = customersMap['Sri Murugan Builders Pvt Ltd'];
  const cust2 = customersMap['Kovai Skyline Developers'];
  const sup1 = customersMap['Rehau Polymers India Ltd'];
  const sup2 = customersMap['Saint-Gobain Architectural Glass'];

  // Enquiries & Followups
  await findOrCreate(Enquiry, { customerName: 'Sri Murugan Builders Pvt Ltd', details: '24 Nos 3-Track uPVC Sliding Windows with Mesh' }, {
    customerName: 'Sri Murugan Builders Pvt Ltd',
    mobileNumber: '9840011223',
    details: '24 Nos 3-Track uPVC Sliding Windows with Mesh',
    value: 285000,
    status: 'In Progress',
    source: 'Referral'
  });
  await findOrCreate(Enquiry, { customerName: 'Kovai Skyline Developers', details: '18 Nos Casement Windows + 4 Villa French Doors' }, {
    customerName: 'Kovai Skyline Developers',
    mobileNumber: '9894022334',
    details: '18 Nos Casement Windows + 4 Villa French Doors',
    value: 194000,
    status: 'New',
    source: 'Website'
  });
  await findOrCreate(Followup, { customerName: 'Sri Murugan Builders Pvt Ltd', notes: 'Share revised Breeze 3-Track quotation PDF' }, {
    customerName: 'Sri Murugan Builders Pvt Ltd',
    date: new Date(Date.now() + 86400000),
    notes: 'Share revised Breeze 3-Track quotation PDF',
    status: 'Pending'
  });
  await findOrCreate(Followup, { customerName: 'Kovai Skyline Developers', notes: 'Site measurement verification at Peelamedu' }, {
    customerName: 'Kovai Skyline Developers',
    date: new Date(Date.now() + 2 * 86400000),
    notes: 'Site measurement verification at Peelamedu',
    status: 'Pending'
  });

  // 2. Warehouses, Item Categories, Brands, Units, Items & Stock
  const whDefs = [
    { code: 'WH-RM', name: 'Main Factory Raw Material Store', type: 'Raw Material Store', isDefault: true, address: 'Bay A, Guindy Industrial Estate' },
    { code: 'WH-GLASS', name: 'Toughened Glass Store', type: 'Glass Store', isDefault: false, address: 'Bay B, Guindy' },
    { code: 'WH-HW', name: 'Hardware & Fittings Store', type: 'Hardware Store', isDefault: false, address: 'Bay C, Guindy' },
    { code: 'WH-FG', name: 'Finished Goods Dispatch Yard', type: 'Finished Goods Store', isDefault: false, address: 'Dispatch Bay D' }
  ];
  const whMap = {};
  for (const w of whDefs) {
    const { doc } = await findOrCreate(Warehouse, { code: w.code }, w);
    whMap[w.code] = doc;
  }

  for (const cat of ['uPVC Profiles', 'Architectural Glass', 'Window Hardware', 'Consumables & Seals', 'Manufactured Windows']) {
    await findOrCreate(ItemCategory, { name: cat }, { name: cat, description: `${cat} inventory` });
  }
  for (const br of ['Rehau', 'Breeze uPVC', 'Saint-Gobain', 'Roto']) {
    await findOrCreate(ItemBrand, { name: br }, { name: br });
  }
  for (const u of [
    { name: 'Metre', shortCode: 'Mtr' },
    { name: 'Square Feet', shortCode: 'Sq.ft' },
    { name: 'Numbers', shortCode: 'Nos' },
    { name: 'Bar (5.85m)', shortCode: 'Bar' }
  ]) {
    await findOrCreate(ItemUnit, { $or: [{ shortCode: u.shortCode }, { name: u.name }] }, u);
  }

  const itemDefs = [
    { sku: 'PROF-BRZ-FRM', name: 'Breeze uPVC Outer Frame 60mm', itemType: 'Raw Material', categoryName: 'uPVC Profiles', brandName: 'Breeze uPVC', baseUnit: 'Mtr', purchasePrice: 280, salesPrice: 360, hsnCode: '39252000', taxRate: 18, minStockLevel: 120 },
    { sku: 'PROF-BRZ-SASH', name: 'Breeze uPVC Sliding Sash Profile', itemType: 'Raw Material', categoryName: 'uPVC Profiles', brandName: 'Breeze uPVC', baseUnit: 'Mtr', purchasePrice: 245, salesPrice: 310, hsnCode: '39252000', taxRate: 18, minStockLevel: 100 },
    { sku: 'GLS-5MM-CLR', name: '5mm Toughened Clear Glass', itemType: 'Raw Material', categoryName: 'Architectural Glass', brandName: 'Saint-Gobain', baseUnit: 'Sq.ft', purchasePrice: 95, salesPrice: 135, hsnCode: '70071900', taxRate: 18, minStockLevel: 250 },
    { sku: 'HW-ESPAG-MP', name: 'Roto Multi-Point Espag Lock', itemType: 'Component', categoryName: 'Window Hardware', brandName: 'Roto', baseUnit: 'Nos', purchasePrice: 420, salesPrice: 580, hsnCode: '83024110', taxRate: 18, minStockLevel: 30 },
    { sku: 'CONS-SILICONE', name: 'Neutral Cure Weatherproof Silicone', itemType: 'Consumable', categoryName: 'Consumables & Seals', brandName: 'Rehau', baseUnit: 'Nos', purchasePrice: 185, salesPrice: 240, hsnCode: '32141000', taxRate: 18, minStockLevel: 25 },
    { sku: 'FG-SL-2TRK', name: '2-Track uPVC Sliding Window (Standard)', itemType: 'Finished Goods', categoryName: 'Manufactured Windows', brandName: 'Breeze uPVC', baseUnit: 'Sq.ft', purchasePrice: 480, salesPrice: 680, hsnCode: '39252000', taxRate: 18, minStockLevel: 50 }
  ];

  const itemMap = {};
  for (const it of itemDefs) {
    const { doc } = await findOrCreate(Item, { sku: it.sku }, it);
    itemMap[it.sku] = doc;
    const existingBal = await InventoryItemBalance.findOne({ itemId: doc._id });
    if (!existingBal) {
      const targetWh = it.itemType === 'Finished Goods'
        ? whMap['WH-FG']._id
        : it.categoryName === 'Architectural Glass'
          ? whMap['WH-GLASS']._id
          : it.itemType === 'Component'
            ? whMap['WH-HW']._id
            : whMap['WH-RM']._id;
      const qty = it.sku === 'CONS-SILICONE' ? 18 : 350; // silicone intentionally low-stock for alert demo
      await recordStockMovement({
        itemId: doc._id,
        warehouseId: targetWh,
        movementType: 'OPENING',
        qtyDelta: qty,
        unitCost: it.purchasePrice,
        referenceType: 'SeedScript',
        referenceId: it.sku,
        remarks: 'Enterprise Demo Opening Stock',
        createdBy: 'System Seed'
      });
    }
  }

  // 3. Purchase Management (Phase 2)
  const { doc: prDoc } = await findOrCreate(PurchaseRequisition, { prNumber: 'PR-DEMO-001' }, {
    prNumber: 'PR-DEMO-001',
    requestedBy: 'Production Supervisor',
    department: 'Fabrication',
    warehouseId: whMap['WH-RM']._id,
    referenceType: 'Low Stock',
    status: 'Approved',
    approvedBy: 'Admin',
    approvedAt: new Date(),
    items: [
      { itemId: itemMap['PROF-BRZ-FRM']._id, sku: 'PROF-BRZ-FRM', itemName: 'Breeze uPVC Outer Frame 60mm', unit: 'Mtr', requestedQty: 200 },
      { itemId: itemMap['CONS-SILICONE']._id, sku: 'CONS-SILICONE', itemName: 'Neutral Cure Weatherproof Silicone', unit: 'Nos', requestedQty: 40 }
    ]
  });

  const { doc: poDoc } = await findOrCreate(PurchaseOrder, { poNumber: 'PO-DEMO-001' }, {
    poNumber: 'PO-DEMO-001',
    supplierId: sup1._id,
    supplierName: sup1.name,
    warehouseId: whMap['WH-RM']._id,
    requisitionId: prDoc._id,
    status: 'Fully Received',
    receiptStatus: 'Fully Received',
    invoiceStatus: 'Fully Invoiced',
    subtotal: 56000,
    taxTotal: 10080,
    grandTotal: 66080,
    items: [{
      itemId: itemMap['PROF-BRZ-FRM']._id,
      sku: 'PROF-BRZ-FRM',
      description: 'Breeze uPVC Outer Frame 60mm',
      unit: 'Mtr',
      hsnCode: '39252000',
      orderedQty: 200,
      receivedQty: 200,
      invoicedQty: 200,
      rate: 280,
      taxableValue: 56000,
      taxRate: 18,
      taxAmount: 10080,
      lineTotal: 66080
    }]
  });

  await findOrCreate(GoodsReceipt, { grnNumber: 'GRN-DEMO-001' }, {
    grnNumber: 'GRN-DEMO-001',
    purchaseOrderId: poDoc._id,
    poNumber: poDoc.poNumber,
    supplierId: sup1._id,
    supplierName: sup1.name,
    warehouseId: whMap['WH-RM']._id,
    status: 'Posted',
    stockPosted: true,
    items: [{
      itemId: itemMap['PROF-BRZ-FRM']._id,
      sku: 'PROF-BRZ-FRM',
      description: 'Breeze uPVC Outer Frame 60mm',
      unit: 'Mtr',
      orderedQty: 200,
      receivedQty: 200,
      acceptedQty: 200,
      rate: 280
    }]
  });

  const { doc: pBill, created: pBillCreated } = await findOrCreate(PurchaseInvoice, { billNumber: 'PB-DEMO-001' }, {
    billNumber: 'PB-DEMO-001',
    vendorInvoiceNo: 'REHAU/26-27/0841',
    supplierId: sup1._id,
    supplierName: sup1.name,
    supplierGstin: sup1.gstin,
    supplierState: sup1.state,
    isInterState: false,
    purchaseOrderId: poDoc._id,
    warehouseId: whMap['WH-RM']._id,
    subtotal: 56000,
    cgstTotal: 5040,
    sgstTotal: 5040,
    igstTotal: 0,
    taxTotal: 10080,
    grandTotal: 66080,
    paymentStatus: 'Unpaid',
    status: 'Posted',
    postedAt: new Date(),
    items: [{
      itemId: itemMap['PROF-BRZ-FRM']._id,
      sku: 'PROF-BRZ-FRM',
      description: 'Breeze uPVC Outer Frame 60mm',
      hsnCode: '39252000',
      unit: 'Mtr',
      qty: 200,
      rate: 280,
      taxableValue: 56000,
      taxRate: 18,
      cgst: 5040,
      sgst: 5040,
      igst: 0,
      taxAmount: 10080,
      lineTotal: 66080
    }]
  });

  // 4. Accounts, Accounting (Phase 5) & POS/Sales Invoices (Phase 4)
  await ensureDefaultChartOfAccounts();

  const { doc: hdfcAcc } = await findOrCreate(Account, { name: 'HDFC Business Current A/C' }, {
    name: 'HDFC Business Current A/C',
    type: 'Bank',
    openingBalance: 450000,
    bankName: 'HDFC Bank',
    accountNumber: '50200088123456',
    ifscCode: 'HDFC0000123',
    isDefault: true
  });
  await findOrCreate(Account, { name: 'Factory Petty Cash' }, {
    name: 'Factory Petty Cash',
    type: 'Cash',
    openingBalance: 35000
  });

  const { doc: fy } = await findOrCreate(FinancialYear, { financialYearName: 'FY 2026-27' }, {
    financialYearName: 'FY 2026-27',
    startDate: new Date('2026-04-01'),
    endDate: new Date('2027-03-31'),
    status: 'Open'
  });
  await findOrCreate(AccountingPeriod, { periodName: 'Dec 2026' }, {
    periodName: 'Dec 2026',
    financialYearId: fy._id,
    startDate: new Date('2026-12-01'),
    endDate: new Date('2026-12-31'),
    status: 'Open'
  });

  // Opening Capital balanced journal
  const bankCoa = await getSystemAccountByCode('1002');
  const capCoa = await getSystemAccountByCode('3001');
  await postJournalEntry({
    journalDate: new Date('2026-04-01'),
    journalType: 'Opening',
    referenceNumber: 'OPEN-CAP-2026',
    description: 'Opening Capital Investment in Bank',
    sourceModule: 'Accounting',
    sourceDocumentType: 'OpeningBalance',
    idempotencyKey: 'SEED_OPEN_CAP_2026',
    lines: [
      { accountId: bankCoa._id, debitAmount: 450000, creditAmount: 0, description: 'HDFC Current Opening' },
      { accountId: capCoa._id, debitAmount: 0, creditAmount: 450000, description: "Owner's Capital" }
    ]
  }, 'System Seed');

  const { doc: posSession } = await findOrCreate(POSSession, { sessionNumber: 'POS-DEMO-001' }, {
    sessionNumber: 'POS-DEMO-001',
    terminalName: 'Showroom Counter 1',
    warehouseId: whMap['WH-FG']._id,
    openedBy: 'Admin',
    openingCash: 5000,
    expectedCash: 19160,
    digitalSalesTotal: 0,
    totalSalesCount: 1,
    totalSalesAmount: 14160,
    status: 'Open'
  });

  const { doc: salesInv, created: invCreated } = await findOrCreate(Invoice, { invoiceNumber: 'INV-DEMO-001' }, {
    invoiceNumber: 'INV-DEMO-001',
    invoiceType: 'TAX_INVOICE',
    customerId: cust1._id,
    warehouseId: whMap['WH-FG']._id,
    customerName: cust1.name,
    customerGstin: cust1.gstin,
    placeOfSupply: 'Tamil Nadu',
    isInterState: false,
    subtotal: 120000,
    cgstTotal: 10800,
    sgstTotal: 10800,
    igstTotal: 0,
    taxTotal: 21600,
    amount: 141600,
    amountReceived: 100000,
    status: 'Partially Paid',
    docStatus: 'Posted',
    dueDate: new Date(Date.now() + 15 * 86400000),
    items: [{
      itemId: itemMap['FG-SL-2TRK']._id,
      sku: 'FG-SL-2TRK',
      descriptionSnapshot: '2-Track uPVC Sliding Window (Standard)',
      hsnCodeSnapshot: '39252000',
      qty: 176.47,
      unit: 'Sq.ft',
      unitPrice: 680,
      taxableValue: 120000,
      taxRate: 18,
      cgst: 10800,
      sgst: 10800,
      igst: 0,
      taxAmount: 21600,
      lineTotal: 141600
    }]
  });

  const { doc: pmtDoc, created: pmtCreated } = await findOrCreate(Payment, { paymentNumber: 'PMT-DEMO-001' }, {
    paymentNumber: 'PMT-DEMO-001',
    receiptNumber: 'PMT-DEMO-001',
    paymentDirection: 'IN',
    partyName: cust1.name,
    customerId: cust1._id,
    invoiceId: salesInv._id,
    totalAmountSettled: 100000,
    amountReceived: 100000,
    amountPaid: 100000,
    paymentDate: new Date(),
    paymentMethod: 'Bank Transfer',
    paymentMode: 'Bank Transfer',
    notes: 'Part payment against INV-DEMO-001'
  });

  if (invCreated) await postSalesInvoiceJournal(salesInv, 'System Seed');
  if (pmtCreated) await postCustomerReceiptJournal(pmtDoc, 'System Seed');
  if (pBillCreated) await postPurchaseInvoiceJournal(pBill, 'System Seed');

  await findOrCreate(Expense, { expenseNumber: 'EXP-DEMO-001' }, {
    expenseNumber: 'EXP-DEMO-001',
    category: 'Factory Power & Electricity',
    amount: 14500,
    description: 'Monthly fabrication unit electricity bill',
    paymentMethod: 'Bank Transfer',
    paidFromAccount: hdfcAcc.name,
    paidFromAccountId: hdfcAcc._id,
    approvalStatus: 'Posted'
  });

  await findOrCreate(IncomeRecord, { incomeNumber: 'INC-DEMO-001' }, {
    incomeNumber: 'INC-DEMO-001',
    category: 'Scrap Sale Income',
    amount: 8500,
    referenceNumber: 'SCRAP-DEC-01',
    description: 'uPVC profile off-cut scrap realization'
  });

  await findOrCreate(BankReconciliation, { reconciliationNumber: 'BRS-DEMO-001' }, {
    reconciliationNumber: 'BRS-DEMO-001',
    bankAccountId: hdfcAcc._id,
    bankAccountName: hdfcAcc.name,
    statementStartDate: new Date('2026-12-01'),
    statementEndDate: new Date('2026-12-10'),
    matchedCount: 1,
    unmatchedCount: 1,
    status: 'In Progress',
    statementLines: [
      { transactionDate: new Date('2026-12-05'), description: 'NEFT Receipt - Sri Murugan Builders', referenceNumber: 'NEFT88120', debit: 0, credit: 100000, runningBalance: 550000, matched: true },
      { transactionDate: new Date('2026-12-08'), description: 'TNEB Factory Power Bill', referenceNumber: 'BILL4491', debit: 14500, credit: 0, runningBalance: 535500, matched: false }
    ]
  });

  // 5. Phase 3 Manufacturing Link (if any ProductionCard exists)
  const anyCard = await ProductionCard.findOne({}).lean();
  if (anyCard) {
    const { doc: mfgLink } = await findOrCreate(ManufacturingProductionLink, { productionCardId: anyCard._id }, {
      productionOrderNo: 'MFG-DEMO-001',
      productionCardId: anyCard._id,
      orderNo: anyCard.orderNumber || 'Set 1 - A001',
      customerName: anyCard.customerName || cust1.name,
      templateName: anyCard.templateName || 'Breeze uPVC Sliding',
      productionQty: anyCard.qty || 1,
      warehouseId: whMap['WH-RM']._id,
      finishedGoodsItemId: itemMap['FG-SL-2TRK']._id,
      materialReadiness: 'Material Ready',
      status: 'In Production',
      supervisor: 'Ramesh Kumar'
    });
    await findOrCreate(ProductionMaterialRequirement, { productionOrderId: mfgLink._id, bomMaterialName: 'Breeze uPVC Outer Frame 60mm' }, {
      productionOrderId: mfgLink._id,
      productionCardId: anyCard._id,
      itemId: itemMap['PROF-BRZ-FRM']._id,
      bomMaterialName: 'Breeze uPVC Outer Frame 60mm',
      bomCategory: 'Profiles',
      bomQty: 12,
      unit: 'Mtr',
      normalizedRequiredQty: 12,
      reservedQty: 12,
      warehouseId: whMap['WH-RM']._id,
      mapped: true,
      status: 'Reserved'
    });
  }

  // 6. Phase 6: GST & Compliance
  const period = formatReturnPeriod();
  await findOrCreate(GstRegistration, { gstin: '33AABCA1234F1Z5' }, {
    gstin: '33AABCA1234F1Z5',
    legalName: 'Aran Fenestration Systems Pvt Ltd',
    tradeName: 'Aran Config ERP',
    stateCode: '33',
    stateName: 'Tamil Nadu',
    registrationType: 'Regular',
    eInvoiceEnabled: true,
    eWayBillThreshold: 50000,
    isDefault: true
  });

  for (const h of [
    { code: '39252000', codeType: 'HSN', description: 'uPVC Doors, Windows & Profiles', gstRate: 18 },
    { code: '70071900', codeType: 'HSN', description: 'Toughened Safety Architectural Glass', gstRate: 18 },
    { code: '83024110', codeType: 'HSN', description: 'Base Metal Window Hardware & Locks', gstRate: 18 },
    { code: '995479', codeType: 'SAC', description: 'Window & Glazing Installation Services', gstRate: 18 }
  ]) {
    await findOrCreate(HsnSacMaster, { code: h.code }, h);
  }

  for (const r of [
    { taxCode: 'GST0', taxName: 'GST 0% (Nil Rated)', taxCategory: 'Nil Rated', totalRate: 0, cgstRate: 0, sgstRate: 0, igstRate: 0 },
    { taxCode: 'GST5', taxName: 'GST 5%', taxCategory: 'Taxable', totalRate: 5, cgstRate: 2.5, sgstRate: 2.5, igstRate: 5 },
    { taxCode: 'GST12', taxName: 'GST 12%', taxCategory: 'Taxable', totalRate: 12, cgstRate: 6, sgstRate: 6, igstRate: 12 },
    { taxCode: 'GST18', taxName: 'GST 18%', taxCategory: 'Taxable', totalRate: 18, cgstRate: 9, sgstRate: 9, igstRate: 18 },
    { taxCode: 'GST28', taxName: 'GST 28%', taxCategory: 'Taxable', totalRate: 28, cgstRate: 14, sgstRate: 14, igstRate: 28 }
  ]) {
    await findOrCreate(GstTaxRate, { taxCode: r.taxCode }, r);
  }

  await recordInvoiceGst(salesInv);
  await recordPurchaseGst(pBill);

  const existing2b = await mongoose.connection.db.collection('gstr2brecords').countDocuments({ returnPeriod: period });
  if (existing2b === 0) {
    await reconcileGstr2b(period, [
      { supplierGstin: sup1.gstin, supplierName: sup1.name, invoiceNumber: pBill.vendorInvoiceNo, invoiceDate: new Date(), taxableValue: 56000, cgst: 5040, sgst: 5040, igst: 0 },
      { supplierGstin: sup2.gstin, supplierName: sup2.name, invoiceNumber: 'SGG/26/9910', invoiceDate: new Date(), taxableValue: 22000, cgst: 1980, sgst: 1980, igst: 0 }
    ]);
  }

  await findOrCreate(EInvoiceRecord, { invoiceId: salesInv._id }, {
    invoiceId: salesInv._id,
    invoiceNumber: salesInv.invoiceNumber,
    irn: '9f8e7d6c5b4a3210987654321fedcba0987654321abcdef0123456789demo001',
    ackNo: '112620489123456',
    ackDate: new Date(),
    signedQrCode: JSON.stringify({ Irn: 'demo', DocNo: salesInv.invoiceNumber, TotInvVal: salesInv.amount }),
    status: 'Generated'
  });

  await findOrCreate(EWayBillRecord, { ewayBillNumber: '331267890123' }, {
    ewayBillNumber: '331267890123',
    invoiceId: salesInv._id,
    invoiceNumber: salesInv.invoiceNumber,
    transporterName: 'KPN Parcel Logistics',
    vehicleNumber: 'TN 09 CK 4581',
    distanceKm: 45,
    totalValue: salesInv.amount,
    validFrom: new Date(),
    validUntil: new Date(Date.now() + 86400000),
    status: 'Active'
  });

  const gstr1Snap = await getGstr1Summary(period);
  await findOrCreate(GstReturn, { returnType: 'GSTR1', returnPeriod: period }, {
    returnType: 'GSTR1',
    returnPeriod: period,
    filingStatus: 'Draft',
    summarySnapshot: gstr1Snap
  });

  // 7. Dispatch, Installation & Service
  const { doc: veh1 } = await findOrCreate(Vehicle, { vehicleNumber: 'TN 09 CK 4581' }, {
    vehicleNumber: 'TN 09 CK 4581',
    driverMobile: '9841077889',
    type: 'Eicher 14ft Glass Carrier',
    driverName: 'Karthik Rajan',
    status: 'On Delivery'
  });
  await findOrCreate(Vehicle, { vehicleNumber: 'TN 37 AB 9022' }, {
    vehicleNumber: 'TN 37 AB 9022',
    driverMobile: '9842288990',
    type: 'Tata Ace XL',
    driverName: 'Senthil Nathan',
    status: 'Available'
  });

  await findOrCreate(DispatchOrder, { dispatchNumber: 'DSP-DEMO-001' }, {
    dispatchNumber: 'DSP-DEMO-001',
    orderId: 'Set 1 - A001',
    customerName: cust1.name,
    deliveryAddress: cust1.billingAddress,
    dispatchMode: 'Truck',
    vehicleId: veh1._id,
    batchNumber: 'BATCH-DEMO01',
    templateName: 'Breeze SL 3-Track Window',
    qty: 12,
    status: 'In Transit'
  });

  const { doc: instTeam } = await findOrCreate(InstallationTeam, { teamName: 'Chennai Alpha Glazing Team' }, {
    teamName: 'Chennai Alpha Glazing Team',
    members: ['Manikandan S.', 'Vignesh K.', 'Arun P.'],
    status: 'Active'
  });
  await findOrCreate(InstallationOrder, { installationNumber: 'INST-DEMO-001' }, {
    installationNumber: 'INST-DEMO-001',
    orderId: 'Set 1 - A001',
    customerName: cust1.name,
    address: cust1.billingAddress,
    teamId: instTeam._id,
    scheduledDate: new Date(Date.now() + 2 * 86400000),
    status: 'Scheduled'
  });

  await findOrCreate(WarrantyCard, { warrantyNumber: 'WRN-DEMO-001' }, {
    warrantyNumber: 'WRN-DEMO-001',
    orderId: 'Set 1 - A001',
    customerName: cust1.name,
    productDetails: 'Breeze uPVC 60mm Profiles & Toughened Glass (12 Windows)',
    startDate: new Date(),
    durationYears: 10,
    status: 'Active'
  });
  await findOrCreate(Complaint, { complaintNumber: 'CMP-DEMO-001' }, {
    complaintNumber: 'CMP-DEMO-001',
    customerName: cust2.name,
    details: 'Slider roller alignment adjustment requested on Balcony Door #2',
    priority: 'Medium',
    status: 'In Progress'
  });
  await findOrCreate(AMC, { amcNumber: 'AMC-DEMO-001' }, {
    amcNumber: 'AMC-DEMO-001',
    customerName: cust1.name,
    startDate: new Date(),
    endDate: new Date(Date.now() + 365 * 86400000),
    fee: 18000,
    status: 'Active'
  });

  // 8. Phase 7: Automation Rules, Events, Approvals, Notifications, Tasks, Integrations & Jobs
  await findOrCreate(AutomationRule, { name: 'High-Value Sales Invoice Alert' }, {
    name: 'High-Value Sales Invoice Alert',
    description: 'Notify Accounts Manager when a posted invoice exceeds ₹50,000',
    module: 'Sales',
    triggerType: 'Event',
    eventName: 'sales.invoice.created',
    conditionLogic: 'AND',
    conditions: [{ field: 'amount', operator: 'gt', value: 50000 }],
    actions: [{ type: 'CREATE_NOTIFICATION', config: { title: 'High-Value Invoice Posted', recipientRole: 'Admin' } }],
    isActive: true,
    status: 'Active'
  });
  await findOrCreate(AutomationRule, { name: 'Low-Stock Silicone Reorder Task' }, {
    name: 'Low-Stock Silicone Reorder Task',
    description: 'Creates follow-up procurement task on purchase posting',
    module: 'Purchase',
    triggerType: 'Event',
    eventName: 'purchase.invoice.posted',
    actions: [{ type: 'CREATE_TASK', config: { title: 'Verify GRN & GSTR-2B Match', assignedTo: 'Accountant' } }],
    isActive: true,
    status: 'Active'
  });

  await publishEvent({
    eventName: 'sales.invoice.created',
    module: 'Sales',
    entityType: 'Invoice',
    entityId: salesInv._id,
    actor: 'System Seed',
    payload: { invoiceNumber: salesInv.invoiceNumber, amount: salesInv.amount, customerName: salesInv.customerName },
    idempotencyKey: 'SEED_EVENT_INV_001'
  });
  await processPendingEvents(10);

  await findOrCreate(ApprovalRequest, { title: 'Approve Purchase Order PO-DEMO-001 (₹66,080)' }, {
    module: 'Purchase',
    entityType: 'PurchaseOrder',
    entityId: 'PO-DEMO-001',
    title: 'Approve Purchase Order PO-DEMO-001 (₹66,080)',
    amount: 66080,
    requestedBy: 'Purchase Manager',
    levels: [{ level: 1, assignedRole: 'Admin', status: 'Pending' }],
    status: 'Pending'
  });

  await findOrCreate(Notification, { title: 'Low Stock Alert: Neutral Cure Weatherproof Silicone' }, {
    recipientRole: 'Admin',
    title: 'Low Stock Alert: Neutral Cure Weatherproof Silicone',
    message: 'Current stock (18 Nos) is below minimum threshold (25 Nos). Reorder recommended.',
    channel: 'InApp',
    priority: 'High',
    relatedEntityType: 'Item',
    relatedEntityId: 'CONS-SILICONE'
  });

  await findOrCreate(AutomationTask, { title: 'Reconcile Saint-Gobain GSTR-2B Mismatch' }, {
    title: 'Reconcile Saint-Gobain GSTR-2B Mismatch',
    description: 'Invoice SGG/26/9910 present in GSTR-2B but missing in Purchase Register.',
    module: 'GST',
    entityType: 'Gstr2bRecord',
    entityId: 'SGG/26/9910',
    assignedTo: 'Accountant',
    priority: 'High',
    dueDate: new Date(Date.now() + 2 * 86400000),
    status: 'Open'
  });

  await findOrCreate(IntegrationConfig, { name: 'WhatsApp Business Dispatch Alerts' }, {
    category: 'WhatsApp',
    name: 'WhatsApp Business Dispatch Alerts',
    provider: 'Meta Cloud API',
    endpointUrl: 'https://graph.facebook.com/v19.0/me/messages',
    subscribedEvents: ['dispatch.completed', 'sales.invoice.created'],
    status: 'Active'
  });

  await findOrCreate(BackgroundJob, { jobName: 'Daily GSTR-2B & Overdue Payment Check' }, {
    jobType: 'SCHEDULED_COMPLIANCE',
    jobName: 'Daily GSTR-2B & Overdue Payment Check',
    status: 'Completed',
    completedAt: new Date()
  });

  console.log('Enterprise Demo Data Seeded Successfully across CRM, Inventory, Purchase, Manufacturing, Sales, POS, Accounting, GST, Dispatch, Installation, Service & Automation!');
  process.exit(0);
}

seedAll().catch(err => {
  console.error('Enterprise Demo Seed Failed:', err);
  process.exit(1);
});

