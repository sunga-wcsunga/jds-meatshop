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

// PUT /products/:id - Update a meat cut's price (and optional name/category) anytime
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

// POST /products - Add a new meat cut if the shop introduces new items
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

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`JD's Meatshop API running on http://localhost:${PORT}`);
});
