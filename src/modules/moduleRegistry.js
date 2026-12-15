export const ENTERPRISE_DOMAINS = [
  {
    domain: 'CRM & Commercial',
    modules: [
      { id: 'crm', basePath: '/api/crm', description: 'Customers, Enquiries, Followups & Party Categories' },
      { id: 'sales', basePath: '/api/sales', description: 'Measurements, Quotations, Orders, Invoices, Returns & Credit Notes' },
      { id: 'pos', basePath: '/api/pos', description: 'POS Counter Sessions & Retail Billing' }
    ]
  },
  {
    domain: 'Engineering & Configuration',
    modules: [
      { id: 'configuration', basePath: '/api/configuration', description: 'Categories, Series, Templates, Formulas, Materials & Pricing' },
      { id: 'sheets', basePath: '/api/sheets', description: 'Excel & Google Sheets Calculation Twin Engine' },
      { id: 'calculation-engine', basePath: '/api/calculation-engine', description: '1D Bar Cutting Optimizer & Formula Evaluator' }
    ]
  },
  {
    domain: 'Production & Manufacturing',
    modules: [
      { id: 'production', basePath: '/api/production', description: 'Production Cards, Master Card Settings & Shopfloor Verification' },
      { id: 'manufacturing', basePath: '/api/manufacturing', description: 'BOM Sync, Material Issues, Consumption, Returns & Finished Goods' }
    ]
  },
  {
    domain: 'Inventory & Supply Chain',
    modules: [
      { id: 'item-master', basePath: '/api/item-master', description: 'SKU Master, Categories, Brands, Units & BOM Item Mapping' },
      { id: 'warehouses', basePath: '/api/warehouses', description: 'Godowns, Storage Locations & Inter-Warehouse Transfers' },
      { id: 'inventory', basePath: '/api/inventory', description: 'Stock Balances, Immutable Ledger, Adjustments & Reservations' },
      { id: 'purchases', basePath: '/api/purchases', description: 'Suppliers, Requisitions, POs, GRNs, Bills, Returns & Debit Notes' }
    ]
  },
  {
    domain: 'Finance & Tax Compliance',
    modules: [
      { id: 'accounts', basePath: '/api/accounts', description: 'Cash/Bank Accounts, Legacy Invoices, Payments & Expenses' },
      { id: 'accounting', basePath: '/api/accounting', description: 'Double-Entry Journals, COA, GL, Periods, BRS & Financial Statements' },
      { id: 'gst', basePath: '/api/gst', description: 'GST Registrations, HSN/SAC, GSTR-1/3B/2B, ITC, E-Invoice & E-Way Bill' }
    ]
  },
  {
    domain: 'Logistics & After-Sales',
    modules: [
      { id: 'dispatch', basePath: '/api/dispatch', description: 'Dispatch Orders, Vehicles, Couriers & Delivery Tracking' },
      { id: 'installation', basePath: '/api/installation', description: 'Installation Orders, Teams & Site Completion' },
      { id: 'service', basePath: '/api/service', description: 'Warranty Cards, Complaints & AMC Contracts' }
    ]
  },
  {
    domain: 'Analytics, Governance & Automation',
    modules: [
      { id: 'reports', basePath: '/api/reports', description: 'Sales, Production, Series, Inventory, Finance & Customer Reports' },
      { id: 'admin', basePath: '/api/admin', description: 'Users, Roles/RBAC, Backup Manager, Audit Logs & Company Settings' },
      { id: 'automation', basePath: '/api/automation', description: 'Event Outbox, Rules, Workflows, Approvals, Notifications, Tasks & Webhooks' }
    ]
  }
];

export const LEGACY_MODULE_ALIASES = {
  audit: { canonicalModule: 'admin', canonicalPath: '/api/admin/audit-logs', note: 'Consolidated into Admin module' },
  backup: { canonicalModule: 'admin', canonicalPath: '/api/admin/backup', note: 'Consolidated into Admin module' },
  'bom-engine': { canonicalModule: 'configuration', canonicalPath: '/api/configuration', note: 'Consolidated into Configuration & Manufacturing' },
  measurements: { canonicalModule: 'sales', canonicalPath: '/api/sales', note: 'Consolidated into Sales module' },
  orders: { canonicalModule: 'sales', canonicalPath: '/api/sales/orders', note: 'Consolidated into Sales module' },
  qc: { canonicalModule: 'production', canonicalPath: '/api/production', note: 'Consolidated into Production & Manufacturing' },
  quotations: { canonicalModule: 'sales', canonicalPath: '/api/sales/quotations', note: 'Consolidated into Sales module' },
  settings: { canonicalModule: 'admin', canonicalPath: '/api/admin/settings', note: 'Consolidated into Admin module' },
  templates: { canonicalModule: 'configuration', canonicalPath: '/api/configuration/templates', note: 'Consolidated into Configuration module' },
  warranty: { canonicalModule: 'service', canonicalPath: '/api/service/warranty', note: 'Consolidated into Service module' }
};

export function getMountedModuleList() {
  return ENTERPRISE_DOMAINS.flatMap(d => d.modules.map(m => m.id));
}

