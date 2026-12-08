const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
require('dotenv').config();
const { connectDatabase, getDatabase, getClient, closeDatabase } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const resolveTerminalOperator = async (allowedRoles) => {
  const db = getDatabase();
  const configuredUsername = process.env.TERMINAL_OPERATOR_USERNAME;
  if (configuredUsername) {
    const user = await db.collection('users').findOne({ username: configuredUsername });
    if (user && (!allowedRoles || allowedRoles.includes(user.role))) {
      return { userId: user._id, username: user.username, role: user.role };
    }
  }

  for (const role of allowedRoles || []) {
    const user = await db.collection('users').findOne({ role });
    if (user) return { userId: user._id, username: user.username, role: user.role };
  }
  return null;
};

const terminalOperator = (allowedRoles) => async (req, res, next) => {
  try {
    const operator = await resolveTerminalOperator(allowedRoles);
    if (!operator) {
      return res.status(409).json({
        error: {
          code: 'OPERATOR_NOT_CONFIGURED',
          message: 'No valid staff identity is available for this operation. Set TERMINAL_OPERATOR_USERNAME to an existing MongoDB user.',
        },
      });
    }
    req.auth = operator;
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Could not resolve the terminal operator.' } });
  }
};

const asObjectId = (value) => {
  if (value instanceof ObjectId) return value;
  return ObjectId.isValid(String(value)) ? new ObjectId(String(value)) : null;
};

const dateValue = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const storedWeight = (value) => {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    return Number.NaN;
  }
  const weight = Number(value);
  return Number.isFinite(weight) ? weight : Number.NaN;
};

const manilaDate = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};

const expiryCalendarDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    return date.toISOString().slice(0, 10);
  }
  return manilaDate(date);
};

const isExpiredBatch = (batch, businessDate = manilaDate()) => {
  const expirationDate = expiryCalendarDate(batch.expirationDate);
  return !expirationDate || expirationDate < businessDate;
};

const formatDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const legacyProduct = (product, stock = 0, expiredStock = 0) => ({
  productID: product._id.toHexString(),
  cutName: product.cutName,
  category: product.category,
  unitPricePerKg: Number(product.unitPricePerKg),
  totalStockKg: Number(stock),
  expiredStockKg: Number(expiredStock),
  inventoryWeightKg: Number(product.inventoryWeightKg ?? stock + expiredStock),
  hasOutstandingInventory: Boolean(product.hasOutstandingInventory ?? stock + expiredStock > 0),
});

const normalizeCategoryName = (name) => String(name).trim().toLocaleLowerCase('en-US');

const syncProductCategories = async (db) => {
  const productCategories = (await db.collection('meat_cuts').distinct('category'))
    .filter((name) => typeof name === 'string' && name.trim())
    .map((name) => name.trim())
    .sort((a, b) => normalizeCategoryName(a).localeCompare(normalizeCategoryName(b)) || a.localeCompare(b));

  for (const name of productCategories) {
    const normalizedName = normalizeCategoryName(name);
    await db.collection('product_categories').updateOne(
      { normalizedName },
      { $setOnInsert: { name, normalizedName, createdAt: new Date() } },
      { upsert: true }
    );
  }
};

const getCategories = async (db) => {
  await syncProductCategories(db);
  return db.collection('product_categories')
    .find({}, { projection: { name: 1, normalizedName: 1 } })
    .sort({ name: 1, _id: 1 })
    .toArray();
};

const registerCategory = async (db, name, createdBy) => {
  const normalizedName = normalizeCategoryName(name);
  await syncProductCategories(db);
  const categories = db.collection('product_categories');
  let existing = await categories.findOne({ normalizedName });
  if (existing) return existing.name;

  try {
    const result = await categories.insertOne({
      name: name.trim(),
      normalizedName,
      createdAt: new Date(),
      createdBy,
    });
    existing = await categories.findOne({ _id: result.insertedId });
  } catch (err) {
    if (err.code !== 11000) throw err;
    existing = await categories.findOne({ normalizedName });
  }
  if (!existing) throw new Error('Category registration failed.');
  return existing.name;
};

const matchingCategoryValues = async (db, normalizedName, session) => {
  const values = await db.collection('meat_cuts').distinct('category', {}, session ? { session } : {});
  return values.filter((value) =>
    typeof value === 'string' && normalizeCategoryName(value) === normalizedName
  );
};

const legacyBatch = (batch, cutName) => ({
  batchID: batch._id.toHexString(),
  productID: batch.productId?.toHexString?.() || batch.productId,
  cutName,
  category: batch.category,
  availableWeightKg: Number(batch.availableWeightKg),
  receivedDate: formatDate(batch.receivedDate),
  expirationDate: formatDate(batch.expirationDate),
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', database: 'jds_meatshop' });
});

app.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Username and password are required.' } });
    }

    const db = getDatabase();
    const user = await db.collection('users').findOne({ username: String(username).trim() });
    if (!user) {
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' } });
    }

    let valid = false;
    if (typeof user.passwordHash === 'string' && /^\$2[aby]\$/.test(user.passwordHash)) {
      valid = await bcrypt.compare(String(password), user.passwordHash);
    } else if (typeof user.passwordHash === 'string') {
      valid = String(password) === user.passwordHash;
    }

    if (!valid) {
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' } });
    }

    res.json({
      user: {
        _id: user._id,
        username: user.username,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Authentication failed.' } });
  }
});

app.post('/logout', (req, res) => {
  res.json({ status: 'logged_out' });
});

app.get('/products', async (req, res) => {
  try {
    const db = getDatabase();
    const products = await db.collection('meat_cuts').find({ isActive: { $ne: false } }).sort({ _id: 1 }).toArray();
    const businessDate = manilaDate();
    const inventoryBatches = await db.collection('inventory_batches').find({}).toArray();
    const sellableTotals = new Map();
    const expiredTotals = new Map();
    const inventoryTotals = new Map();
    const outstandingInventory = new Set();
    for (const batch of inventoryBatches) {
      const productId = batch.productId?.toHexString?.() || String(batch.productId);
      const weight = storedWeight(batch.availableWeightKg);
      if (!Number.isFinite(weight) || weight !== 0) outstandingInventory.add(productId);
      if (!Number.isFinite(weight) || weight <= 0) continue;
      inventoryTotals.set(productId, (inventoryTotals.get(productId) || 0) + weight);
      const target = isExpiredBatch(batch, businessDate) ? expiredTotals : sellableTotals;
      target.set(productId, (target.get(productId) || 0) + weight);
    }

    res.json(products.map((product) =>
      legacyProduct(
        {
          ...product,
          inventoryWeightKg: inventoryTotals.get(product._id.toHexString()) || 0,
          hasOutstandingInventory: outstandingInventory.has(product._id.toHexString()),
        },
        sellableTotals.get(product._id.toHexString()) || 0,
        expiredTotals.get(product._id.toHexString()) || 0
      )
    ));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch products.' } });
  }
});

app.get('/categories', async (req, res) => {
  try {
    const categories = await getCategories(getDatabase());
    res.json(categories.map((category) => ({
      categoryID: category._id.toHexString(),
      name: category.name,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch product categories.' } });
  }
});

app.post('/categories', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Please enter a category name.' } });
  }
  if (name.length > 50) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Category names must be 50 characters or fewer.' } });
  }

  const normalizedName = normalizeCategoryName(name);
  try {
    const db = getDatabase();
    await syncProductCategories(db);
    if (await db.collection('product_categories').findOne({ normalizedName })) {
      return res.status(409).json({ error: { code: 'DUPLICATE_CATEGORY', message: 'This category already exists.' } });
    }

    try {
      const result = await db.collection('product_categories').insertOne({
        name,
        normalizedName,
        createdAt: new Date(),
        createdBy: req.auth.userId,
      });
      return res.status(201).json({ categoryID: result.insertedId.toHexString(), name });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: { code: 'DUPLICATE_CATEGORY', message: 'This category already exists.' } });
      }
      throw err;
    }

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Unable to save category. Please try again.' } });
  }
});

app.put('/categories/:id', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const id = asObjectId(req.params.id);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!id) return res.status(404).json({ error: { code: 'CATEGORY_NOT_FOUND', message: 'Category was not found.' } });
  if (!name || name.length > 50) {
    return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'A category name of 1 to 50 characters is required.' } });
  }

  let session;
  try {
    const db = getDatabase();
    const client = getClient();
    session = client.startSession();
    let updatedCategory;
    await session.withTransaction(async () => {
      const categories = db.collection('product_categories');
      const existing = await categories.findOne({ _id: id }, { session });
      if (!existing) {
        throw Object.assign(new Error('Category was not found.'), { status: 404, code: 'CATEGORY_NOT_FOUND' });
      }

      const normalizedName = normalizeCategoryName(name);
      const duplicate = await categories.findOne({ normalizedName }, { session });
      if (duplicate && !duplicate._id.equals(id)) {
        throw Object.assign(new Error('This category already exists.'), { status: 409, code: 'DUPLICATE_CATEGORY' });
      }

      const oldNormalizedName = existing.normalizedName || normalizeCategoryName(existing.name);
      const productCategoryValues = await matchingCategoryValues(db, oldNormalizedName, session);
      for (const categoryValue of productCategoryValues) {
        await db.collection('meat_cuts').updateMany(
          { category: categoryValue },
          { $set: { category: name } },
          { session }
        );
      }
      await categories.updateOne(
        { _id: id },
        { $set: { name, normalizedName } },
        { session }
      );
      updatedCategory = { categoryID: id.toHexString(), name };
    });
    res.json(updatedCategory);
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to update category.' : err.message,
      },
    });
  } finally {
    if (session) await session.endSession();
  }
});

app.delete('/categories/:id', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const id = asObjectId(req.params.id);
  if (!id) return res.status(404).json({ error: { code: 'CATEGORY_NOT_FOUND', message: 'Category was not found.' } });

  let session;
  try {
    const db = getDatabase();
    const client = getClient();
    session = client.startSession();
    await session.withTransaction(async () => {
      const categories = db.collection('product_categories');
      const category = await categories.findOne({ _id: id }, { session });
      if (!category) {
        throw Object.assign(new Error('Category was not found.'), { status: 404, code: 'CATEGORY_NOT_FOUND' });
      }
      const assignedValues = await matchingCategoryValues(
        db,
        category.normalizedName || normalizeCategoryName(category.name),
        session
      );
      const activeProduct = assignedValues.length
        ? await db.collection('meat_cuts').findOne(
          { category: { $in: assignedValues }, isActive: { $ne: false } },
          { session, projection: { _id: 1 } }
        )
        : null;
      if (activeProduct) {
        throw Object.assign(
          new Error('Cannot delete category because active products are still assigned. Reassign them first.'),
          { status: 409, code: 'CATEGORY_IN_USE' }
        );
      }
      if (assignedValues.length) {
        await db.collection('meat_cuts').updateMany(
          { category: { $in: assignedValues }, isActive: false },
          { $set: { category: '' } },
          { session }
        );
      }
      await categories.deleteOne({ _id: id }, { session });
    });
    res.json({ categoryID: id.toHexString(), message: 'Category deleted successfully.' });
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to delete category.' : err.message,
      },
    });
  } finally {
    if (session) await session.endSession();
  }
});

app.put('/products/:id', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  try {
    const id = asObjectId(req.params.id);
    if (!id) return res.status(404).json({ error: { code: 'PRODUCT_NOT_FOUND', message: 'No meat cut exists with that ID.' } });

    const db = getDatabase();
    const existing = await db.collection('meat_cuts').findOne({ _id: id, isActive: { $ne: false } });
    if (!existing) return res.status(404).json({ error: { code: 'PRODUCT_NOT_FOUND', message: `No meat cut exists with ID ${req.params.id}.` } });

    const update = {};
    if (req.body.unitPricePerKg !== undefined) {
      const parsedPrice = Number(req.body.unitPricePerKg);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        return res.status(422).json({ error: { code: 'INVALID_PRICE', message: 'unitPricePerKg must be a positive number.' } });
      }
      update.unitPricePerKg = Number(parsedPrice.toFixed(2));
    }
    if (req.body.category !== undefined) {
      const category = typeof req.body.category === 'string' ? req.body.category.trim() : '';
      if (!category || category.length > 50) {
        return res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'A category name of 1 to 50 characters is required.' } });
      }
      update.category = await registerCategory(db, category, req.auth.userId);
    }
    if (req.body.cutName !== undefined) {
      const cutName = typeof req.body.cutName === 'string' ? req.body.cutName.trim() : '';
      if (!cutName) {
        return res.status(400).json({ error: { code: 'INVALID_PRODUCT', message: 'Cut name cannot be empty.' } });
      }
      update.cutName = cutName;
    }
    if (!Object.keys(update).length) {
      return res.status(400).json({ error: { code: 'EMPTY_UPDATE', message: 'Provide at least one product field to update.' } });
    }

    await db.collection('meat_cuts').updateOne({ _id: id }, { $set: update });
    res.json({ productID: id.toHexString(), ...existing, ...update });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update product.' } });
  }
});

app.delete('/products/:id', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const id = asObjectId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: { code: 'INVALID_PRODUCT_ID', message: 'A valid MongoDB product ID is required.' } });
  }

  let session;
  try {
    const db = getDatabase();
    const client = getClient();
    session = client.startSession();
    await session.withTransaction(async () => {
      const product = await db.collection('meat_cuts').findOne(
        { _id: id, isActive: { $ne: false } },
        { session }
      );
      if (!product) {
        throw Object.assign(new Error('Product was not found in the active catalog.'), { status: 404, code: 'PRODUCT_NOT_FOUND' });
      }

      const batches = await db.collection('inventory_batches')
        .find({ productId: id }, { session, projection: { availableWeightKg: 1, expirationDate: 1 } })
        .toArray();
      const weights = batches.map((batch) => storedWeight(batch.availableWeightKg));
      const hasInvalidOrNegativeWeight = weights.some((weight) => !Number.isFinite(weight) || weight < 0);
      const positiveBatches = batches.filter((batch) => storedWeight(batch.availableWeightKg) > 0);
      if (positiveBatches.some((batch) => isExpiredBatch(batch))) {
        throw Object.assign(
          new Error('Please record remaining expired stock as spoilage before removing this product.'),
          { status: 409, code: 'EXPIRED_STOCK_REMAINS' }
        );
      }
      if (hasInvalidOrNegativeWeight || weights.some((weight) => weight !== 0)) {
        throw Object.assign(
          new Error('This product cannot be deleted because it still has remaining inventory.'),
          { status: 409, code: 'INVENTORY_STILL_AVAILABLE' }
        );
      }

      const update = await db.collection('meat_cuts').updateOne(
        { _id: id, isActive: { $ne: false } },
        {
          $set: {
            isActive: false,
            deactivatedAt: new Date(),
            deactivatedBy: req.auth.userId,
          },
        },
        { session }
      );
      if (update.matchedCount !== 1) {
        throw Object.assign(new Error('Product is no longer active.'), { status: 404, code: 'PRODUCT_NOT_FOUND' });
      }
    });
    res.json({ productID: id.toHexString(), message: 'Product removed from active catalog.' });
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to remove product from the catalog.' : err.message,
      },
    });
  } finally {
    if (session) await session.endSession();
  }
});

app.post('/products', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const { cutName, category, unitPricePerKg, initialWeightKg = 0, expirationDate } = req.body;
  const parsedPrice = Number(unitPricePerKg);
  const parsedInitialWeight = Number(initialWeightKg);

  if (
    typeof cutName !== 'string' ||
    !cutName.trim() ||
    typeof category !== 'string' ||
    !category.trim() ||
    category.trim().length > 50 ||
    !Number.isFinite(parsedPrice) ||
    parsedPrice <= 0
  ) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Cut name, a category of 1 to 50 characters, and a positive price per kg are required.' } });
  }
  if (!Number.isFinite(parsedInitialWeight) || parsedInitialWeight < 0) {
    return res.status(422).json({ error: { code: 'INVALID_WEIGHT', message: 'Initial stock weight cannot be negative.' } });
  }

  let session;
  try {
    const db = getDatabase();
    const trimmedCutName = cutName.trim();
    const categoryName = await registerCategory(db, category.trim(), req.auth.userId);
    const client = getClient();
    session = client.startSession();
    let product;
    await session.withTransaction(async () => {
      const existing = await db.collection('meat_cuts').findOne({
        cutName: { $regex: `^${trimmedCutName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
      }, { session });
      if (existing) {
        throw Object.assign(new Error(`"${trimmedCutName}" already exists in the catalog.`), {
          status: 409,
          code: 'DUPLICATE_CUT',
        });
      }

      product = {
        cutName: trimmedCutName,
        category: categoryName,
        unitPricePerKg: Number(parsedPrice.toFixed(2)),
        isActive: true,
      };
      const insert = await db.collection('meat_cuts').insertOne(product, { session });
      product._id = insert.insertedId;

      if (parsedInitialWeight > 0) {
        const received = new Date();
        const exp = dateValue(expirationDate) || new Date(received.getTime() + 7 * 86400000);
        await db.collection('inventory_batches').insertOne({
          productId: product._id,
          availableWeightKg: Number(parsedInitialWeight.toFixed(3)),
          receivedDate: received,
          expirationDate: exp,
        }, { session });
      }
    });
    res.status(201).json(legacyProduct(product, parsedInitialWeight));
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to create new meat cut.' : err.message,
      },
    });
  } finally {
    if (session) await session.endSession();
  }
});


app.get('/batches', async (req, res) => {
  try {
    const db = getDatabase();
    const batches = await db.collection('inventory_batches').find({ availableWeightKg: { $gt: 0 } })
      .sort({ expirationDate: 1, receivedDate: 1, _id: 1 }).toArray();
    const productIds = [...new Set(batches.map((batch) => batch.productId?.toHexString?.()).filter(Boolean))]
      .map((id) => new ObjectId(id));
    const products = await db.collection('meat_cuts').find({ _id: { $in: productIds } }).toArray();
    const productMap = new Map(products.map((product) => [product._id.toHexString(), product]));

    res.json(batches.map((batch) => {
      const product = productMap.get(batch.productId?.toHexString?.());
      return legacyBatch({ ...batch, category: product?.category }, product?.cutName || 'Unknown cut');
    }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch inventory batches.' } });
  }
});

app.post('/batches', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const productId = asObjectId(req.body.productId || req.body.productID);
  const weight = parseFloat(req.body.availableWeightKg);
  const receivedDate = dateValue(req.body.receivedDate);
  const expirationDate = dateValue(req.body.expirationDate);

  if (!productId || Number.isNaN(weight) || weight <= 0 || !receivedDate || !expirationDate) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'productID, positive availableWeightKg, receivedDate, and expirationDate are required.' } });
  }
  if (expirationDate < receivedDate) {
    return res.status(422).json({ error: { code: 'INVALID_DATES', message: 'Expiration date cannot be earlier than the received date.' } });
  }

  let session;
  try {
    const db = getDatabase();
    const client = getClient();
    session = client.startSession();
    let product;
    let batch;
    let insertedId;
    await session.withTransaction(async () => {
      product = await db.collection('meat_cuts').findOne(
        { _id: productId, isActive: { $ne: false } },
        { session }
      );
      if (!product) {
        throw Object.assign(new Error(`Meat cut ID ${req.body.productID || req.body.productId} does not exist or is inactive.`), {
          status: 404,
          code: 'PRODUCT_NOT_FOUND',
        });
      }

      const productLock = await db.collection('meat_cuts').updateOne(
        { _id: productId, isActive: { $ne: false } },
        { $set: { isActive: true } },
        { session }
      );
      if (productLock.matchedCount !== 1) {
        throw Object.assign(new Error('Product is no longer active.'), { status: 404, code: 'PRODUCT_NOT_FOUND' });
      }
      batch = { productId, availableWeightKg: Number(weight.toFixed(3)), receivedDate, expirationDate };
      const result = await db.collection('inventory_batches').insertOne(batch, { session });
      insertedId = result.insertedId;
    });
    res.status(201).json(legacyBatch({ ...batch, _id: insertedId }, product.cutName));
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to log incoming batch.' : err.message,
      },
    });
  } finally {
    if (session) await session.endSession();
  }
});

app.get('/spoilage', async (req, res) => {
  try {
    const db = getDatabase();
    const logs = await db.collection('spoilage_logs').find({}).sort({ loggedAt: -1, _id: -1 }).limit(20).toArray();
    const batchIds = [...new Set(logs.map((log) => log.batchId?.toHexString?.()).filter(Boolean))].map((id) => new ObjectId(id));
    const batches = await db.collection('inventory_batches').find({ _id: { $in: batchIds } }).toArray();
    const products = await db.collection('meat_cuts').find({ _id: { $in: [...new Set(batches.map((batch) => batch.productId))] } }).toArray();
    const batchMap = new Map(batches.map((batch) => [batch._id.toHexString(), batch]));
    const productMap = new Map(products.map((product) => [product._id.toHexString(), product]));
    const userIds = [...new Set(logs.map((log) => log.loggedBy).filter((id) => id instanceof ObjectId))];
    const users = await db.collection('users').find({ _id: { $in: userIds } }).toArray();
    const userMap = new Map(users.map((user) => [user._id.toHexString(), user]));

    res.json(logs.map((log) => {
      const batch = batchMap.get(log.batchId?.toHexString?.());
      const product = batch ? productMap.get(batch.productId?.toHexString?.()) : null;
      const user = log.loggedBy?.toHexString ? userMap.get(log.loggedBy.toHexString()) : null;
      return {
        spoilageID: log._id.toHexString(),
        batchID: log.batchId?.toHexString?.() || log.batchId,
        cutName: product?.cutName || 'Unknown cut',
        weightKg: Number(log.weightKg),
        reason: log.reason,
        loggedByName: user?.username || '',
        loggedAt: formatDate(log.loggedAt),
      };
    }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch spoilage logs.' } });
  }
});

app.post('/spoilage', terminalOperator(['StoreManager', 'StoreOwner']), async (req, res) => {
  const rawBatchId = req.body.batchId ?? req.body.batchID;
  const batchId = typeof rawBatchId === 'string' ? asObjectId(rawBatchId.trim()) : null;
  const rawWeight = req.body.weightKg;
  const weight = typeof rawWeight === 'number'
    ? rawWeight
    : typeof rawWeight === 'string' && rawWeight.trim()
      ? Number(rawWeight)
      : Number.NaN;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';

  if (rawBatchId === undefined || rawBatchId === null || rawBatchId === '') {
    return res.status(400).json({ error: { code: 'INVALID_BATCH_ID', message: 'A valid batchId is required.' } });
  }
  if (!batchId) {
    return res.status(400).json({ error: { code: 'INVALID_BATCH_ID', message: 'A valid batchId is required.' } });
  }
  if (!Number.isFinite(weight) || weight <= 0) {
    return res.status(400).json({ error: { code: 'INVALID_WEIGHT', message: 'weightKg must be a number greater than zero.' } });
  }
  if (!reason) {
    return res.status(400).json({ error: { code: 'INVALID_REASON', message: 'A reason is required.' } });
  }
  if (!req.auth?.userId || !(req.auth.userId instanceof ObjectId)) {
    return res.status(409).json({ error: { code: 'OPERATOR_NOT_CONFIGURED', message: 'A valid terminal operator is required to record spoilage.' } });
  }

  let session;
  try {
    const db = getDatabase();
    const client = getClient();
    session = client.startSession();
    let result;
    let remaining;
    let product;
    let loggedBy;
    await session.withTransaction(async () => {
      const batch = await db.collection('inventory_batches').findOne({ _id: batchId }, { session });
      if (!batch) throw Object.assign(new Error(`Batch ${rawBatchId} was not found.`), { status: 404, code: 'BATCH_NOT_FOUND' });
      const current = Number(batch.availableWeightKg);
      if (current + 1e-9 < weight) {
        throw Object.assign(new Error(`Cannot deduct ${weight.toFixed(2)} kg. This batch has ${current.toFixed(2)} kg available.`), { status: 422, code: 'INSUFFICIENT_BATCH_STOCK' });
      }
      remaining = Number((current - weight).toFixed(3));
      const update = await db.collection('inventory_batches').updateOne(
        { _id: batchId, availableWeightKg: { $gte: weight } },
        { $set: { availableWeightKg: remaining } },
        { session }
      );
      if (update.matchedCount !== 1) {
        throw Object.assign(new Error('Batch stock changed during submission. Refresh inventory and try again.'), { status: 422, code: 'INSUFFICIENT_BATCH_STOCK' });
      }
      product = await db.collection('meat_cuts').findOne(
        { _id: batch.productId, isActive: { $ne: false } },
        { session }
      );
      if (!product) {
        throw Object.assign(new Error('The product is no longer active.'), { status: 404, code: 'PRODUCT_NOT_FOUND' });
      }
      const activeProductUpdate = await db.collection('meat_cuts').updateOne(
        { _id: product._id, isActive: { $ne: false } },
        { $set: { isActive: true } },
        { session }
      );
      if (activeProductUpdate.matchedCount !== 1) {
        throw Object.assign(new Error('The product is no longer active.'), { status: 404, code: 'PRODUCT_NOT_FOUND' });
      }
      loggedBy = req.auth.userId;
      const log = { batchId, weightKg: Number(weight.toFixed(3)), reason, loggedBy, loggedAt: new Date() };
      result = await db.collection('spoilage_logs').insertOne(log, { session });
    });
    res.status(201).json({
      spoilageID: result.insertedId.toHexString(),
      batchID: batchId.toHexString(),
      cutName: product?.cutName || 'Unknown cut',
      weightKg: weight,
      remainingBatchWeightKg: remaining,
      reason,
      loggedBy,
    });
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({ error: { code: err.code || 'SERVER_ERROR', message: status === 500 ? 'Failed to record spoilage log.' : err.message } });
  } finally {
    if (session) await session.endSession();
  }
});

app.get('/sales', async (req, res) => {
  try {
    const db = getDatabase();
    const sales = await db.collection('sales_transactions').find({}).sort({ transactionDate: -1, _id: -1 }).limit(30).toArray();
    const cashierIds = [...new Set(sales.map((sale) => sale.cashierId).filter((id) => id instanceof ObjectId))];
    const users = await db.collection('users').find({ _id: { $in: cashierIds } }).toArray();
    const userMap = new Map(users.map((user) => [user._id.toHexString(), user]));

    res.json(sales.map((sale) => ({
      transactionID: sale._id.toHexString(),
      referenceNumber: sale.referenceNumber,
      cashierID: sale.cashierId?.toHexString?.() || sale.cashierId,
      cashierName: sale.cashierId?.toHexString ? userMap.get(sale.cashierId.toHexString())?.username || '' : '',
      transactionDate: formatDate(sale.transactionDate),
      totalAmount: Number(sale.totalAmount),
      paymentType: sale.paymentType,
      paymentReference: sale.paymentReference || null,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch sales history.' } });
  }
});

app.get('/sales/:id', async (req, res) => {
  try {
    const id = asObjectId(req.params.id);
    if (!id) return res.status(404).json({ error: { code: 'RECEIPT_NOT_FOUND', message: 'Receipt was not found.' } });
    const db = getDatabase();
    const sale = await db.collection('sales_transactions').findOne({ _id: id });
    if (!sale) return res.status(404).json({ error: { code: 'RECEIPT_NOT_FOUND', message: `Receipt #${req.params.id} was not found.` } });
    const cashier = sale.cashierId ? await db.collection('users').findOne({ _id: sale.cashierId }) : null;
    const lineItems = (sale.lineItems || []).map((line, index) => ({
      lineItemID: `${sale._id.toHexString()}-${index}`,
      transactionID: sale._id.toHexString(),
      productID: line.productId?.toHexString?.() || line.productId,
      cutName: line.cutNameSnapshot,
      batchID: line.batchId?.toHexString?.() || line.batchId,
      itemWeight: Number(line.itemWeight),
      unitPriceAtSale: Number(line.unitPriceAtSale),
      subtotal: Number(line.subtotal),
    }));

    res.json({
      transactionID: sale._id.toHexString(),
      referenceNumber: sale.referenceNumber,
      cashierID: sale.cashierId?.toHexString?.() || sale.cashierId,
      cashierName: cashier?.username || '',
      transactionDate: formatDate(sale.transactionDate),
      totalAmount: Number(sale.totalAmount),
      paymentType: sale.paymentType,
      paymentReference: sale.paymentReference || null,
      lineItems,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to load receipt details.' } });
  }
});

app.post('/sales', terminalOperator(['Cashier', 'StoreManager', 'StoreOwner']), async (req, res) => {
  if (!Array.isArray(req.body.lineItems) || req.body.lineItems.length === 0) {
    return res.status(422).json({ error: { code: 'EMPTY_CART', message: 'At least one meat cut item is required to checkout.' } });
  }

  try {
    const db = getDatabase();
    const client = getClient();
    const session = client.startSession();
    let response;
    await session.withTransaction(async () => {
      let totalAmount = 0;
      const recordedLineItems = [];

      for (const item of req.body.lineItems) {
        const productId = asObjectId(item.productID);
        const weight = parseFloat(item.itemWeight);
        if (!productId || Number.isNaN(weight) || weight <= 0) {
          throw Object.assign(new Error('Each line item must have a valid productID and positive itemWeight (kg).'), { status: 422, code: 'INVALID_WEIGHT' });
        }
        const product = await db.collection('meat_cuts').findOne(
          { _id: productId, isActive: { $ne: false } },
          { session }
        );
        if (!product) throw Object.assign(new Error(`Meat cut ID ${item.productID} not found.`), { status: 404, code: 'PRODUCT_NOT_FOUND' });
        const productLock = await db.collection('meat_cuts').updateOne(
          { _id: productId, isActive: { $ne: false } },
          { $set: { isActive: true } },
          { session }
        );
        if (productLock.matchedCount !== 1) {
          throw Object.assign(new Error(`${product.cutName} is no longer active.`), { status: 404, code: 'PRODUCT_NOT_FOUND' });
        }

        let remaining = weight;
        const batches = await db.collection('inventory_batches').find(
          { productId, availableWeightKg: { $gt: 0 } },
          { session }
        ).sort({ expirationDate: 1, receivedDate: 1, _id: 1 }).toArray();
        const businessDate = manilaDate();
        const eligibleBatches = batches.filter((batch) => !isExpiredBatch(batch, businessDate));
        const available = eligibleBatches.reduce((sum, batch) => sum + Number(batch.availableWeightKg), 0);
        if (available + 1e-9 < remaining) {
          const expiredWeight = batches
            .filter((batch) => isExpiredBatch(batch, businessDate))
            .reduce((sum, batch) => sum + Number(batch.availableWeightKg), 0);
          const message = expiredWeight > 0
            ? `Not enough unexpired stock for ${product.cutName}. Requested: ${weight.toFixed(2)} kg, unexpired available: ${available.toFixed(2)} kg. Expired inventory is excluded.`
            : `Not enough stock for ${product.cutName}. Requested: ${weight.toFixed(2)} kg, Available: ${available.toFixed(2)} kg.`;
          throw Object.assign(new Error(message), { status: 422, code: 'INSUFFICIENT_STOCK' });
        }

        for (const batch of eligibleBatches) {
          if (remaining <= 0.0001) break;
          const batchAvailable = Number(batch.availableWeightKg);
          const deduct = Math.min(batchAvailable, remaining);
          const remainingBatch = Number((batchAvailable - deduct).toFixed(3));
          const subtotal = Number((deduct * Number(product.unitPricePerKg)).toFixed(2));
          await db.collection('inventory_batches').updateOne(
            { _id: batch._id },
            { $set: { availableWeightKg: remainingBatch } },
            { session }
          );
          totalAmount = Number((totalAmount + subtotal).toFixed(2));
          remaining = Number((remaining - deduct).toFixed(3));
          recordedLineItems.push({
            productId,
            cutNameSnapshot: product.cutName,
            batchId: batch._id,
            itemWeight: Number(deduct.toFixed(3)),
            unitPriceAtSale: Number(product.unitPricePerKg),
            subtotal,
          });
        }
      }

      let cashierId = req.auth?.userId || asObjectId(req.body.cashierID);
      if (!cashierId) cashierId = (await db.collection('users').findOne({ role: 'Cashier' }, { session }))?._id || null;
      const paymentType = req.body.paymentType || 'Cash';
      const paymentReference = req.body.paymentReference && String(req.body.paymentReference).trim()
        ? String(req.body.paymentReference).trim()
        : null;

      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const sale = {
        referenceNumber: `TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        cashierId,
        transactionDate: new Date(),
        totalAmount: Number(totalAmount.toFixed(2)),
        paymentType,
        paymentReference,
        lineItems: recordedLineItems,
      };
      const result = await db.collection('sales_transactions').insertOne(sale, { session });
      const referenceNumber = `JDS-${stamp}-${result.insertedId.toHexString().slice(-4).toUpperCase()}`;
      await db.collection('sales_transactions').updateOne(
        { _id: result.insertedId },
        { $set: { referenceNumber } },
        { session }
      );
      sale.referenceNumber = referenceNumber;
      response = {
        transactionID: result.insertedId.toHexString(),
        referenceNumber,
        cashierID: cashierId?.toHexString?.() || cashierId,
        transactionDate: sale.transactionDate.toISOString(),
        paymentType,
        paymentReference,
        totalAmount: sale.totalAmount,
        lineItems: recordedLineItems.map((line) => ({
          lineItemID: `${result.insertedId.toHexString()}-${recordedLineItems.indexOf(line)}`,
          transactionID: result.insertedId.toHexString(),
          productID: line.productId.toHexString(),
          cutName: line.cutNameSnapshot,
          batchID: line.batchId.toHexString(),
          itemWeight: line.itemWeight,
          unitPriceAtSale: line.unitPriceAtSale,
          subtotal: line.subtotal,
        })),
      };
    });
    await session.endSession();
    res.status(201).json(response);
  } catch (err) {
    const status = err.status || 500;
    console.error(err);
    res.status(status).json({
      error: {
        code: err.code || 'SERVER_ERROR',
        message: status === 500 ? 'Failed to process sale transaction.' : err.message,
      },
    });
  }
});

const PORT = process.env.PORT || 5001;

async function start() {
  try {
    await connectDatabase();
    const db = getDatabase();
    await Promise.all([
      db.collection('meat_cuts').createIndex({ cutName: 1 }, { unique: false }),
      db.collection('product_categories').createIndex({ normalizedName: 1 }, { unique: true }),
      db.collection('inventory_batches').createIndex({ productId: 1, expirationDate: 1 }),
      db.collection('sales_transactions').createIndex({ referenceNumber: 1 }, { unique: true }),
      db.collection('spoilage_logs').createIndex({ loggedAt: -1 }),
      db.collection('users').createIndex({ username: 1 }, { unique: true }),
    ]);
    await syncProductCategories(db);
    app.listen(PORT, () => console.log(`JD's Meatshop MongoDB API running on http://localhost:${PORT}`));
  } catch (err) {
    console.error('MongoDB startup failed:', err.message);
    process.exit(1);
  }
}

start();

async function shutdown(signal) {
  console.log(`Received ${signal}; closing MongoDB connection.`);
  await closeDatabase();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
