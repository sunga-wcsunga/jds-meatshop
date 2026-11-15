const express = require('express');
const cors = require('cors');
require('dotenv').config();
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

// GET /products - List all meat cuts with current price and total available stock (kg)
app.get('/products', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        m.productID,
        m.cutName,
        m.category,
        m.unitPricePerKg,
        COALESCE(SUM(b.availableWeightKg), 0) AS totalStockKg
      FROM meat_cuts m
      LEFT JOIN inventory_batches b ON m.productID = b.productID
      GROUP BY m.productID, m.cutName, m.category, m.unitPricePerKg
      ORDER BY m.productID ASC
    `);
    res.status(200).json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch products.' } });
  }
});

// PUT /products/:id - Update a meat cut's price anytime
app.put('/products/:id', async (req, res) => {
  const { id } = req.params;
  const { cutName, category, unitPricePerKg } = req.body;

  const parsedPrice = parseFloat(unitPricePerKg);
  if (isNaN(parsedPrice) || parsedPrice <= 0) {
    return res.status(422).json({
      error: { code: 'INVALID_PRICE', message: 'unitPricePerKg must be a positive number.' }
    });
  }

  try {
    const [existing] = await pool.query('SELECT * FROM meat_cuts WHERE productID = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({
        error: { code: 'PRODUCT_NOT_FOUND', message: `No meat cut exists with ID ${id}.` }
      });
    }

    const updatedName = cutName || existing[0].cutName;
    const updatedCategory = category || existing[0].category;

    await pool.query(
      'UPDATE meat_cuts SET cutName = ?, category = ?, unitPricePerKg = ? WHERE productID = ?',
      [updatedName, updatedCategory, parsedPrice.toFixed(2), id]
    );

    res.status(200).json({
      productID: Number(id),
      cutName: updatedName,
      category: updatedCategory,
      unitPricePerKg: Number(parsedPrice.toFixed(2))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to update product price.' } });
  }
});

// POST /products - Add a new meat cut
app.post('/products', async (req, res) => {
  const { cutName, category, unitPricePerKg } = req.body;
  const parsedPrice = parseFloat(unitPricePerKg);

  if (!cutName || !category || isNaN(parsedPrice) || parsedPrice <= 0) {
    return res.status(422).json({
      error: { code: 'VALIDATION_ERROR', message: 'cutName, category, and a positive unitPricePerKg are required.' }
    });
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO meat_cuts (cutName, category, unitPricePerKg) VALUES (?, ?, ?)',
      [cutName.trim(), category.trim(), parsedPrice.toFixed(2)]
    );

    res.status(201).json({
      productID: result.insertId,
      cutName: cutName.trim(),
      category: category.trim(),
      unitPricePerKg: Number(parsedPrice.toFixed(2))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to create product.' } });
  }
});

// GET /batches - List active inventory batches ordered by FIFO priority
app.get('/batches', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        b.batchID,
        b.productID,
        m.cutName,
        m.category,
        b.availableWeightKg,
        b.receivedDate,
        b.expirationDate
      FROM inventory_batches b
      JOIN meat_cuts m ON b.productID = m.productID
      WHERE b.availableWeightKg > 0
      ORDER BY b.expirationDate ASC, b.receivedDate ASC, b.batchID ASC
    `);
    res.status(200).json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch inventory batches.' } });
  }
});

// POST /batches - Log a new incoming delivery batch
app.post('/batches', async (req, res) => {
  const { productID, availableWeightKg, receivedDate, expirationDate } = req.body;
  const parsedWeight = parseFloat(availableWeightKg);

  if (!productID || isNaN(parsedWeight) || parsedWeight <= 0 || !receivedDate || !expirationDate) {
    return res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'productID, positive availableWeightKg, receivedDate, and expirationDate are required.'
      }
    });
  }

  if (new Date(expirationDate) < new Date(receivedDate)) {
    return res.status(422).json({
      error: {
        code: 'INVALID_DATES',
        message: 'Expiration date cannot be earlier than the received date.'
      }
    });
  }

  try {
    const [productRows] = await pool.query('SELECT cutName FROM meat_cuts WHERE productID = ?', [productID]);
    if (productRows.length === 0) {
      return res.status(404).json({
        error: { code: 'PRODUCT_NOT_FOUND', message: `Meat cut ID ${productID} does not exist.` }
      });
    }

    const [result] = await pool.query(
      'INSERT INTO inventory_batches (productID, availableWeightKg, receivedDate, expirationDate) VALUES (?, ?, ?, ?)',
      [Number(productID), Number(parsedWeight.toFixed(3)), receivedDate, expirationDate]
    );

    res.status(201).json({
      batchID: result.insertId,
      productID: Number(productID),
      cutName: productRows[0].cutName,
      availableWeightKg: Number(parsedWeight.toFixed(3)),
      receivedDate,
      expirationDate
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to log incoming batch.' } });
  }
});

// GET /spoilage - List recent spoilage logs
app.get('/spoilage', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        s.spoilageID,
        s.batchID,
        m.cutName,
        s.weightKg,
        s.reason,
        u.username AS loggedByName,
        s.loggedAt
      FROM spoilage_logs s
      JOIN inventory_batches b ON s.batchID = b.batchID
      JOIN meat_cuts m ON b.productID = m.productID
      JOIN users u ON s.loggedBy = u.userID
      ORDER BY s.loggedAt DESC, s.spoilageID DESC
      LIMIT 20
    `);
    res.status(200).json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch spoilage logs.' } });
  }
});

// POST /spoilage - Deduct spoiled/expired meat from a specific batch and log it
app.post('/spoilage', async (req, res) => {
  const { batchID, weightKg, reason, loggedBy = 2 } = req.body;
  const parsedWeight = parseFloat(weightKg);

  if (!batchID || isNaN(parsedWeight) || parsedWeight <= 0 || !reason || !reason.trim()) {
    return res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'batchID, positive weightKg, and a reason are required.'
      }
    });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [batches] = await conn.query(
      `SELECT b.batchID, b.availableWeightKg, m.cutName 
       FROM inventory_batches b
       JOIN meat_cuts m ON b.productID = m.productID
       WHERE b.batchID = ? FOR UPDATE`,
      [Number(batchID)]
    );

    if (batches.length === 0) {
      await conn.rollback();
      return res.status(404).json({
        error: { code: 'BATCH_NOT_FOUND', message: `Batch #${batchID} was not found.` }
      });
    }

    const batch = batches[0];
    const currentAvail = parseFloat(batch.availableWeightKg);

    if (currentAvail + 1e-9 < parsedWeight) {
      await conn.rollback();
      return res.status(422).json({
        error: {
          code: 'INSUFFICIENT_BATCH_STOCK',
          message: `Cannot log ${parsedWeight.toFixed(2)} kg spoilage. Batch #${batchID} (${batch.cutName}) only has ${currentAvail.toFixed(2)} kg.`
        }
      });
    }

    const updatedWeight = Number((currentAvail - parsedWeight).toFixed(3));

    await conn.query(
      'UPDATE inventory_batches SET availableWeightKg = ? WHERE batchID = ?',
      [updatedWeight, Number(batchID)]
    );

    const [insertResult] = await conn.query(
      'INSERT INTO spoilage_logs (batchID, weightKg, reason, loggedBy) VALUES (?, ?, ?, ?)',
      [Number(batchID), Number(parsedWeight.toFixed(3)), reason.trim(), Number(loggedBy)]
    );

    await conn.commit();

    res.status(201).json({
      spoilageID: insertResult.insertId,
      batchID: Number(batchID),
      cutName: batch.cutName,
      weightKg: Number(parsedWeight.toFixed(3)),
      remainingBatchWeightKg: updatedWeight,
      reason: reason.trim(),
      loggedBy: Number(loggedBy)
    });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to record spoilage log.' } });
  } finally {
    conn.release();
  }
});

// GET /sales - List recent sales transactions
app.get('/sales', async (req, res) => {
  try {
    const [sales] = await pool.query(`
      SELECT 
        s.transactionID,
        s.cashierID,
        u.username AS cashierName,
        s.transactionDate,
        s.totalAmount,
        s.paymentType
      FROM sales_transactions s
      JOIN users u ON s.cashierID = u.userID
      ORDER BY s.transactionDate DESC, s.transactionID DESC
      LIMIT 20
    `);
    res.status(200).json(sales);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to fetch sales history.' } });
  }
});

// POST /sales - Process POS Checkout with FIFO Stock Deduction & Locked Pricing
app.post('/sales', async (req, res) => {
  const { cashierID = 1, paymentType = 'Cash', lineItems } = req.body;

  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    return res.status(422).json({
      error: { code: 'EMPTY_CART', message: 'At least one meat cut item is required to checkout.' }
    });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let totalAmount = 0;
    const preparedDeductions = [];

    for (const item of lineItems) {
      const productID = Number(item.productID);
      let remainingWeightToFulfill = parseFloat(item.itemWeight);

      if (!productID || isNaN(remainingWeightToFulfill) || remainingWeightToFulfill <= 0) {
        await conn.rollback();
        return res.status(422).json({
          error: { code: 'INVALID_WEIGHT', message: 'Each line item must have a valid productID and positive itemWeight (kg).' }
        });
      }

      const [productRows] = await conn.query(
        'SELECT productID, cutName, unitPricePerKg FROM meat_cuts WHERE productID = ?',
        [productID]
      );
      if (productRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({
          error: { code: 'PRODUCT_NOT_FOUND', message: `Meat cut ID ${productID} not found.` }
        });
      }

      const product = productRows[0];
      const lockedPrice = parseFloat(product.unitPricePerKg);

      const [batches] = await conn.query(
        `SELECT batchID, availableWeightKg 
         FROM inventory_batches 
         WHERE productID = ? AND availableWeightKg > 0 
         ORDER BY expirationDate ASC, receivedDate ASC, batchID ASC 
         FOR UPDATE`,
        [productID]
      );

      const totalAvailable = batches.reduce((sum, b) => sum + parseFloat(b.availableWeightKg), 0);
      if (totalAvailable + 1e-9 < remainingWeightToFulfill) {
        await conn.rollback();
        return res.status(422).json({
          error: {
            code: 'INSUFFICIENT_STOCK',
            message: `Not enough stock for ${product.cutName}. Requested: ${remainingWeightToFulfill.toFixed(2)} kg, Available: ${totalAvailable.toFixed(2)} kg.`
          }
        });
      }

      for (const batch of batches) {
        if (remainingWeightToFulfill <= 0.0001) break;

        const batchAvail = parseFloat(batch.availableWeightKg);
        const deductKg = Math.min(batchAvail, remainingWeightToFulfill);
        const newBatchWeight = Number((batchAvail - deductKg).toFixed(3));
        const lineSubtotal = Number((deductKg * lockedPrice).toFixed(2));

        totalAmount = Number((totalAmount + lineSubtotal).toFixed(2));
        remainingWeightToFulfill = Number((remainingWeightToFulfill - deductKg).toFixed(3));

        preparedDeductions.push({
          batchID: batch.batchID,
          newBatchWeight,
          productID,
          cutName: product.cutName,
          deductKg: Number(deductKg.toFixed(3)),
          unitPriceAtSale: lockedPrice,
          subtotal: lineSubtotal
        });
      }
    }

    const [saleResult] = await conn.query(
      'INSERT INTO sales_transactions (cashierID, totalAmount, paymentType) VALUES (?, ?, ?)',
      [cashierID, totalAmount.toFixed(2), paymentType]
    );
    const transactionID = saleResult.insertId;

    const recordedLineItems = [];
    for (const d of preparedDeductions) {
      await conn.query(
        'UPDATE inventory_batches SET availableWeightKg = ? WHERE batchID = ?',
        [d.newBatchWeight, d.batchID]
      );

      const [lineResult] = await conn.query(
        `INSERT INTO transaction_line_items 
         (transactionID, productID, batchID, itemWeight, unitPriceAtSale, subtotal) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [transactionID, d.productID, d.batchID, d.deductKg, d.unitPriceAtSale.toFixed(2), d.subtotal.toFixed(2)]
      );

      recordedLineItems.push({
        lineItemID: lineResult.insertId,
        transactionID,
        productID: d.productID,
        cutName: d.cutName,
        batchID: d.batchID,
        itemWeight: d.deductKg,
        unitPriceAtSale: d.unitPriceAtSale,
        subtotal: d.subtotal
      });
    }

    await conn.commit();

    res.status(201).json({
      transactionID,
      cashierID,
      transactionDate: new Date().toISOString(),
      paymentType,
      totalAmount,
      lineItems: recordedLineItems
    });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Failed to process sale transaction.' } });
  } finally {
    conn.release();
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`JD's Meatshop API running on http://localhost:${PORT}`);
});