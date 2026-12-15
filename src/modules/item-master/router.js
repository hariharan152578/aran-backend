import express from 'express';
import Item from './models/Item.js';
import ItemCategory from './models/ItemCategory.js';
import ItemBrand from './models/ItemBrand.js';
import ItemUnit from './models/ItemUnit.js';
import BomItemMapping from './models/BomItemMapping.js';

const router = express.Router();

const DEFAULT_UNITS = [
  { name: 'Numbers / Pieces', shortCode: 'Nos', allowDecimal: false },
  { name: 'Meters', shortCode: 'm', allowDecimal: true },
  { name: 'Square Feet', shortCode: 'sq.ft', allowDecimal: true },
  { name: 'Feet', shortCode: 'ft', allowDecimal: true },
  { name: 'Kilograms', shortCode: 'kg', allowDecimal: true },
  { name: 'Bars (5.85m)', shortCode: 'bars', allowDecimal: true },
  { name: 'Set', shortCode: 'set', allowDecimal: false },
  { name: 'Box', shortCode: 'box', allowDecimal: false }
];

// ── Items CRUD ──
router.get('/items', async (req, res) => {
  try {
    const { search, itemType, activeOnly } = req.query;
    const filter = {};
    if (activeOnly === 'true') filter.isActive = true;
    if (itemType && itemType !== 'All') filter.itemType = itemType;
    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: rx }, { sku: rx }, { hsnCode: rx }, { barcodes: rx }];
    }
    const items = await Item.find(filter).sort({ createdAt: -1 }).lean();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/items/barcode/:code', async (req, res) => {
  try {
    const code = req.params.code?.trim();
    const item = await Item.findOne({
      $or: [{ barcodes: code }, { sku: code }],
      isActive: true
    }).lean();
    if (!item) return res.status(404).json({ error: 'Item not found for barcode/SKU' });
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/items', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.sku) {
      payload.sku = `ITM-${Date.now().toString(36).toUpperCase()}`;
    }
    if (payload.categoryId) {
      const cat = await ItemCategory.findById(payload.categoryId).lean();
      if (cat) payload.categoryName = cat.name;
    }
    if (payload.brandId) {
      const brand = await ItemBrand.findById(payload.brandId).lean();
      if (brand) payload.brandName = brand.name;
    }
    const item = await Item.create(payload);
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/items/bulk-import', async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!rows.length) return res.status(400).json({ error: 'items array is required' });

    const created = [];
    const errors = [];
    for (let i = 0; i < rows.length; i++) {
      try {
        const r = rows[i];
        const sku = (r.sku || `ITM-${Date.now().toString(36).toUpperCase()}-${i}`).trim();
        const existing = await Item.findOne({ sku });
        if (existing) {
          Object.assign(existing, r, { sku });
          await existing.save();
          created.push(existing);
        } else {
          const doc = await Item.create({ ...r, sku });
          created.push(doc);
        }
      } catch (e) {
        errors.push({ index: i, error: e.message });
      }
    }
    res.json({ importedCount: created.length, errors, items: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/items/:id', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.categoryId) {
      const cat = await ItemCategory.findById(payload.categoryId).lean();
      if (cat) payload.categoryName = cat.name;
    }
    if (payload.brandId) {
      const brand = await ItemBrand.findById(payload.brandId).lean();
      if (brand) payload.brandName = brand.name;
    }
    const updated = await Item.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!updated) return res.status(404).json({ error: 'Item not found' });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/items/:id', async (req, res) => {
  try {
    const updated = await Item.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Item not found' });
    res.json({ message: 'Item archived', item: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Categories ──
router.get('/categories', async (req, res) => {
  try {
    const list = await ItemCategory.find({ isActive: true }).sort({ name: 1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const cat = await ItemCategory.create(req.body);
    res.status(201).json(cat);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Brands ──
router.get('/brands', async (req, res) => {
  try {
    const list = await ItemBrand.find({ isActive: true }).sort({ name: 1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/brands', async (req, res) => {
  try {
    const brand = await ItemBrand.create(req.body);
    res.status(201).json(brand);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Units ──
router.get('/units', async (req, res) => {
  try {
    let units = await ItemUnit.find({ isActive: true }).sort({ name: 1 }).lean();
    if (units.length === 0) {
      await ItemUnit.insertMany(DEFAULT_UNITS, { ordered: false }).catch(() => {});
      units = await ItemUnit.find({ isActive: true }).sort({ name: 1 }).lean();
    }
    res.json(units);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/units', async (req, res) => {
  try {
    const unit = await ItemUnit.create(req.body);
    res.status(201).json(unit);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── BOM-to-Inventory Item Mappings ──
router.get('/bom-mappings', async (req, res) => {
  try {
    const mappings = await BomItemMapping.find()
      .populate('itemId', 'sku name baseUnit purchasePrice minStockLevel')
      .populate('templateId', 'name code')
      .sort({ materialName: 1 })
      .lean();
    res.json(mappings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/bom-mappings', async (req, res) => {
  try {
    const { materialName, templateId, itemId, bomCategory, unitConversionFactor, isStockTracked, notes } = req.body;
    if (!materialName || !itemId) {
      return res.status(400).json({ error: 'materialName and itemId are required' });
    }
    const query = { materialName: materialName.trim() };
    if (templateId) query.templateId = templateId;
    else query.templateId = null;

    const mapping = await BomItemMapping.findOneAndUpdate(
      query,
      {
        materialName: materialName.trim(),
        templateId: templateId || undefined,
        itemId,
        bomCategory: bomCategory || 'Profiles',
        unitConversionFactor: Number(unitConversionFactor || 1),
        isStockTracked: isStockTracked !== false,
        notes: notes || ''
      },
      { new: true, upsert: true }
    ).populate('itemId', 'sku name baseUnit purchasePrice');

    res.status(201).json(mapping);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/bom-mappings/:id', async (req, res) => {
  try {
    await BomItemMapping.findByIdAndDelete(req.params.id);
    res.json({ message: 'Mapping removed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

