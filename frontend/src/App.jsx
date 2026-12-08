import { useEffect, useMemo, useRef, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const getTodayISO = () => new Date().toISOString().slice(0, 10);
const getPlusDaysISO = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const getManilaDateISO = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};

const getExpiryDateISO = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    return date.toISOString().slice(0, 10);
  }
  return getManilaDateISO(date);
};

export default function App() {
  const [activeTab, setActiveTab] = useState('pos'); // 'pos' | 'prices' | 'inventory'
  const [products, setProducts] = useState([]);
  const [categoryNames, setCategoryNames] = useState([]);
  const [salesHistory, setSalesHistory] = useState([]);
  const [batches, setBatches] = useState([]);
  const [spoilageLogs, setSpoilageLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState({ type: '', text: '' });
  const [stockWarning, setStockWarning] = useState(null);
  const [businessDate, setBusinessDate] = useState(() => getManilaDateISO());

  // POS State
  const [selectedProductId, setSelectedProductId] = useState('');
  const [posSearch, setPosSearch] = useState('');
  const [posCategory, setPosCategory] = useState('__all__');
  const [weightInput, setWeightInput] = useState('1.00');
  const [paymentType, setPaymentType] = useState('Cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [cart, setCart] = useState([]);
  const [checkingOut, setCheckingOut] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState(null);
  const [receiptSearch, setReceiptSearch] = useState('');

  // Price & Catalog Board State
  const [boardSearch, setBoardSearch] = useState('');
  const [boardCategory, setBoardCategory] = useState('__all__');
  const [editingId, setEditingId] = useState(null);
  const [newPrice, setNewPrice] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [showNewCutModal, setShowNewCutModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categoryModalSource, setCategoryModalSource] = useState('manage');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryEditName, setCategoryEditName] = useState('');
  const [categoryEditError, setCategoryEditError] = useState('');
  const [savingCategoryEdit, setSavingCategoryEdit] = useState(false);
  const [pendingCategoryDelete, setPendingCategoryDelete] = useState(null);
  const [categoryDeleteError, setCategoryDeleteError] = useState('');
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [pendingProductDelete, setPendingProductDelete] = useState(null);
  const [productDeleteError, setProductDeleteError] = useState('');
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const categorySubmitLock = useRef(false);
  const categoryActionLock = useRef(false);
  const productDeleteLock = useRef(false);
  const [newCutForm, setNewCutForm] = useState({
    cutName: '',
    category: '',
    unitPricePerKg: '',
    initialWeightKg: '',
    expirationDate: getPlusDaysISO(7),
  });
  const [creatingCut, setCreatingCut] = useState(false);

  // Store Manager: Batch & Spoilage State
  const [batchProductId, setBatchProductId] = useState('');
  const [batchWeight, setBatchWeight] = useState('10.00');
  const [batchReceivedDate, setBatchReceivedDate] = useState(getTodayISO());
  const [batchExpirationDate, setBatchExpirationDate] = useState(getPlusDaysISO(7));
  const [addingBatch, setAddingBatch] = useState(false);

  const [spoilageBatchId, setSpoilageBatchId] = useState('');
  const [spoilageWeight, setSpoilageWeight] = useState('0.50');
  const [spoilageReason, setSpoilageReason] = useState('Expired / Past shelf life');
  const [recordingSpoilage, setRecordingSpoilage] = useState(false);
  const spoilageSubmitLock = useRef(false);

  const showBanner = (type, text) => {
    setBanner({ type, text });
    setTimeout(() => setBanner({ type: '', text: '' }), 5000);
  };

  const fetchProducts = async () => {
    try {
      const res = await fetch(`${API_URL}/products`);
      if (!res.ok) throw new Error('Failed to fetch products');
      const data = await res.json();
      setProducts(data);
      setSelectedProductId((previous) =>
        data.some((product) => String(product.productID) === String(previous))
          ? previous
          : String(data[0]?.productID || '')
      );
      setBatchProductId((previous) =>
        data.some((product) => String(product.productID) === String(previous))
          ? previous
          : String(data[0]?.productID || '')
      );
    } catch {
      showBanner('error', 'Cannot connect to the backend server on port 5001.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async () => {
    const res = await fetch(`${API_URL}/categories`);
    if (!res.ok) throw new Error('Failed to fetch product categories');
    const response = await res.json();
    if (!Array.isArray(response)) {
      throw new Error('The categories endpoint returned an invalid response');
    }
    const data = response.map((category) =>
      typeof category === 'string' ? { categoryID: '', name: category } : category
    );
    if (data.some((category) =>
      typeof category.categoryID !== 'string' || typeof category.name !== 'string'
    )) {
      throw new Error('The categories endpoint returned an invalid response');
    }
    setCategoryNames(data);
    setNewCutForm((previous) => ({
      ...previous,
      category: data.some((category) => category.name === previous.category)
        ? previous.category
        : data[0]?.name || '',
    }));
    return data;
  };

  const fetchSales = async () => {
    try {
      const res = await fetch(`${API_URL}/sales`);
      if (res.ok) setSalesHistory(await res.json());
    } catch {
      // Ignore silent fetch error
    }
  };

  const fetchBatches = async () => {
    try {
      const res = await fetch(`${API_URL}/batches`);
      if (res.ok) {
        const data = await res.json();
        setBatches(data);
        if (data.length > 0) {
          setSpoilageBatchId((prev) => {
            const exists = data.some((b) => String(b.batchID) === String(prev));
            return exists ? prev : String(data[0].batchID);
          });
        } else {
          setSpoilageBatchId('');
        }
      }
    } catch {
      // Ignore silent fetch error
    }
  };

  const fetchSpoilage = async () => {
    try {
      const res = await fetch(`${API_URL}/spoilage`);
      if (res.ok) setSpoilageLogs(await res.json());
    } catch {
      // Ignore silent fetch error
    }
  };

  const refreshAllData = () => {
    fetchProducts();
    fetchCategories().catch(() => showBanner('error', 'Could not refresh product categories.'));
    fetchSales();
    fetchBatches();
    fetchSpoilage();
  };

  useEffect(() => {
    refreshAllData();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setBusinessDate(getManilaDateISO()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const categoryFilters = useMemo(
    () => [
      { value: '__all__', label: 'All' },
      ...categoryNames.map(({ name }) => ({ value: name, label: name })),
    ],
    [categoryNames]
  );

  const filteredPosProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCat = posCategory === '__all__' || p.category === posCategory;
      const matchesQuery = p.cutName.toLowerCase().includes(posSearch.toLowerCase());
      return matchesCat && matchesQuery;
    });
  }, [products, posCategory, posSearch]);

  const filteredBoardProducts = useMemo(
    () =>
      products.filter((p) => {
        const matchesSearch =
          p.cutName.toLowerCase().includes(boardSearch.toLowerCase()) ||
          p.category.toLowerCase().includes(boardSearch.toLowerCase());
        const matchesCategory = boardCategory === '__all__' || p.category === boardCategory;
        return matchesSearch && matchesCategory;
      }),
    [products, boardSearch, boardCategory]
  );

  const filteredSales = useMemo(() => {
    if (!receiptSearch.trim()) return salesHistory;
    const q = receiptSearch.toLowerCase();
    return salesHistory.filter(
      (s) =>
        (s.referenceNumber && s.referenceNumber.toLowerCase().includes(q)) ||
        String(s.transactionID).includes(q) ||
        s.paymentType.toLowerCase().includes(q)
    );
  }, [salesHistory, receiptSearch]);

  const inventoryTotalsByProduct = useMemo(() => {
    const totals = new Map();
    for (const batch of batches) {
      const expiry = getExpiryDateISO(batch.expirationDate);
      const weight = Number(batch.availableWeightKg);
      if (weight <= 0) continue;
      const key = String(batch.productID);
      const total = totals.get(key) || { sellableKg: 0, expiredKg: 0 };
      if (!expiry || expiry < businessDate) total.expiredKg += weight;
      else total.sellableKg += weight;
      totals.set(key, total);
    }
    return totals;
  }, [batches, businessDate]);

  const getSellableStock = (product) => {
    const inventory = inventoryTotalsByProduct.get(String(product.productID));
    return Number(inventory?.sellableKg ?? product.totalStockKg ?? 0);
  };

  const getExpiredStock = (product) => {
    const inventory = inventoryTotalsByProduct.get(String(product.productID));
    return Number(inventory?.expiredKg ?? product.expiredStockKg ?? 0);
  };

  const hasProductInventory = (product) => {
    const reportedWeight = Number(product.inventoryWeightKg);
    const legacyWeight = Number(product.totalStockKg || 0) + Number(product.expiredStockKg || 0);
    const batchHasWeight = batches.some((batch) => {
      if (String(batch.productID) !== String(product.productID)) return false;
      const weight = Number(batch.availableWeightKg);
      return !Number.isFinite(weight) || weight !== 0;
    });
    return product.hasOutstandingInventory === true ||
      (Number.isFinite(reportedWeight) && reportedWeight > 0) ||
      legacyWeight > 0 ||
      batchHasWeight;
  };

  // --- POS HANDLERS ---
  const handleAddToCart = (e) => {
    e.preventDefault();
    const product = products.find((p) => String(p.productID) === String(selectedProductId));
    const weight = parseFloat(weightInput);

    if (!product) return;
    if (isNaN(weight) || weight <= 0) {
      showBanner('error', 'Please enter a valid weight in kilograms (e.g., 1.25).');
      return;
    }

    const sellableStock = getSellableStock(product);
    if (sellableStock <= 0) {
      const hasExpiredInventory = getExpiredStock(product) > 0;
      setStockWarning({
        title: hasExpiredInventory ? 'Stock Expired!' : 'Out of Stock',
        message: hasExpiredInventory
          ? 'This meat cut has expired inventory and cannot be added to the cart. Please check the inventory batches or record the stock as spoilage.'
          : 'There is no available inventory for this meat cut.',
      });
      return;
    }

    const alreadyInCartKg = cart
      .filter((c) => c.productID === product.productID)
      .reduce((sum, c) => sum + c.itemWeight, 0);

    if (alreadyInCartKg + weight > sellableStock) {
      if (getExpiredStock(product) > 0) {
        setStockWarning({
          title: 'Stock Expired!',
          message: `This cut has only ${sellableStock.toFixed(2)} kg of unexpired inventory available. Expired stock cannot be sold.`,
        });
        return;
      }
      showBanner(
        'error',
        `Insufficient stock for ${product.cutName}. Only ${sellableStock.toFixed(2)} kg available.`
      );
      return;
    }

    setCart((prev) => {
      const existingIndex = prev.findIndex((c) => c.productID === product.productID);
      if (existingIndex > -1) {
        const updated = [...prev];
        const newWeight = Number((updated[existingIndex].itemWeight + weight).toFixed(3));
        updated[existingIndex] = {
          ...updated[existingIndex],
          itemWeight: newWeight,
          subtotal: Number((newWeight * Number(product.unitPricePerKg)).toFixed(2)),
        };
        return updated;
      }
      return [
        ...prev,
        {
          productID: product.productID,
          cutName: product.cutName,
          unitPricePerKg: Number(product.unitPricePerKg),
          itemWeight: Number(weight.toFixed(3)),
          subtotal: Number((weight * Number(product.unitPricePerKg)).toFixed(2)),
        },
      ];
    });

    setWeightInput('1.00');
  };

  const removeFromCart = (productID) => {
    setCart((prev) => prev.filter((item) => item.productID !== productID));
  };

  const updateCartWeight = (productID, nextWeight) => {
    const weight = parseFloat(nextWeight);
    if (Number.isNaN(weight) || weight <= 0) return;
    setCart((prev) => prev.map((item) => {
      if (item.productID !== productID) return item;
      const product = products.find((p) => String(p.productID) === String(productID));
      if (!product || weight > Number(product.totalStockKg)) return item;
      return {
        ...item,
        itemWeight: Number(weight.toFixed(3)),
        subtotal: Number((weight * Number(item.unitPricePerKg)).toFixed(2)),
      };
    }));
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.subtotal, 0);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    if (paymentType !== 'Cash' && !paymentReference.trim()) {
      showBanner('error', `Enter a ${paymentType} payment reference before completing the sale.`);
      return;
    }
    if (!window.confirm(`Complete this ₱${cartTotal.toFixed(2)} sale using ${paymentType}?`)) return;
    setCheckingOut(true);

    try {
      const res = await fetch(`${API_URL}/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cashierID: 1,
          paymentType,
          paymentReference: paymentType === 'Cash' ? '' : paymentReference,
          lineItems: cart.map((item) => ({
            productID: item.productID,
            itemWeight: item.itemWeight,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Checkout failed.');
        return;
      }

      setCart([]);
      setPaymentReference('');
      setActiveReceipt({ ...data, isReprint: false });
      showBanner('success', `Receipt ${data.referenceNumber} issued! Total: ₱${Number(data.totalAmount).toFixed(2)}`);
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while processing sale.');
    } finally {
      setCheckingOut(false);
    }
  };

  const handleOpenReceipt = async (transactionID) => {
    setLoadingReceiptId(transactionID);
    try {
      const res = await fetch(`${API_URL}/sales/${transactionID}`);
      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Could not load receipt details.');
        return;
      }
      setActiveReceipt({ ...data, isReprint: true });
    } catch {
      showBanner('error', 'Network error while loading receipt.');
    } finally {
      setLoadingReceiptId(null);
    }
  };

  // --- CATALOG & PRICE HANDLERS ---
  const startEditing = (product) => {
    setEditingId(product.productID);
    setNewPrice(product.unitPricePerKg);
    setEditCategory(product.category);
  };

  const savePrice = async (product) => {
    if (savingProduct) return;
    const priceChanged = Number(newPrice) !== Number(product.unitPricePerKg);
    const categoryChanged = editCategory !== product.category;
    if (!priceChanged && !categoryChanged) {
      setEditingId(null);
      setEditCategory('');
      return;
    }
    const update = {};
    if (priceChanged) update.unitPricePerKg = Number(newPrice);
    if (categoryChanged) update.category = editCategory;
    setSavingProduct(true);
    try {
      const res = await fetch(`${API_URL}/products/${product.productID}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Failed to update price.');
        return;
      }

      setEditingId(null);
      setEditCategory('');
      showBanner('success', `Updated ${product.cutName}.`);
      fetchProducts();
      fetchCategories().catch(() => showBanner('error', 'Product was updated, but categories could not be refreshed.'));
    } catch {
      showBanner('error', 'Network error while saving product changes.');
    } finally {
      setSavingProduct(false);
    }
  };

  const openCategoryModal = (source = 'manage') => {
    setCategoryModalSource(source);
    setNewCategoryName('');
    setCategoryError('');
    setShowCategoryModal(true);
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (categorySubmitLock.current) return;
    const name = newCategoryName.trim();
    if (!name) {
      setCategoryError('Please enter a category name.');
      return;
    }
    if (name.length > 50) {
      setCategoryError('Category names must be 50 characters or fewer.');
      return;
    }

    categorySubmitLock.current = true;
    setSavingCategory(true);
    try {
      const res = await fetch(`${API_URL}/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCategoryError(data.error?.message || 'Unable to save category. Please try again.');
        return;
      }
      if (typeof data.name !== 'string') {
        setCategoryError('The server returned an invalid category record.');
        return;
      }

      const savedName = data.name;
      const savedCategory = { categoryID: data.categoryID || '', name: savedName };
      setCategoryNames((previous) =>
        previous.some((category) =>
          category.name.toLocaleLowerCase('en-US') === savedName.toLocaleLowerCase('en-US')
        )
          ? previous
          : [...previous, savedCategory].sort((a, b) => a.name.localeCompare(b.name))
      );
      if (categoryModalSource === 'new-product') {
        setNewCutForm((previous) => ({ ...previous, category: savedName }));
      } else if (categoryModalSource === 'edit-product') {
        setEditCategory(savedName);
      }
      setShowCategoryModal(false);
      setNewCategoryName('');
      setCategoryError('');
      showBanner('success', 'Category added successfully.');
    } catch {
      setCategoryError('Network error while saving category.');
    } finally {
      categorySubmitLock.current = false;
      setSavingCategory(false);
    }
  };

  const openEditCategory = (category) => {
    setEditingCategory(category);
    setCategoryEditName(category.name);
    setCategoryEditError('');
  };

  const handleSaveCategoryEdit = async (e) => {
    e.preventDefault();
    if (categoryActionLock.current || !editingCategory) return;
    const name = categoryEditName.trim();
    if (!name) {
      setCategoryEditError('Please enter a category name.');
      return;
    }
    if (name.length > 50) {
      setCategoryEditError('Category names must be 50 characters or fewer.');
      return;
    }

    categoryActionLock.current = true;
    setSavingCategoryEdit(true);
    try {
      const res = await fetch(`${API_URL}/categories/${editingCategory.categoryID}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCategoryEditError(data.error?.message || 'Unable to update category.');
        return;
      }

      const oldName = editingCategory.name;
      setCategoryNames((previous) =>
        previous
          .map((category) => category.categoryID === data.categoryID ? data : category)
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setPosCategory((previous) => previous === oldName ? data.name : previous);
      setBoardCategory((previous) => previous === oldName ? data.name : previous);
      setEditingCategory(null);
      setCategoryEditError('');
      showBanner('success', 'Category updated successfully.');
      refreshAllData();
    } catch {
      setCategoryEditError('Network error while updating category.');
    } finally {
      categoryActionLock.current = false;
      setSavingCategoryEdit(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (categoryActionLock.current || !pendingCategoryDelete) return;
    categoryActionLock.current = true;
    setDeletingCategory(true);
    setCategoryDeleteError('');
    try {
      const res = await fetch(`${API_URL}/categories/${pendingCategoryDelete.categoryID}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setCategoryDeleteError(data.error?.message || 'Unable to delete category.');
        return;
      }

      const deletedName = pendingCategoryDelete.name;
      setCategoryNames((previous) =>
        previous.filter((category) => category.categoryID !== pendingCategoryDelete.categoryID)
      );
      setPosCategory((previous) => previous === deletedName ? '__all__' : previous);
      setBoardCategory((previous) => previous === deletedName ? '__all__' : previous);
      setPendingCategoryDelete(null);
      showBanner('success', 'Category deleted successfully.');
      refreshAllData();
    } catch {
      setCategoryDeleteError('Network error while deleting category.');
    } finally {
      categoryActionLock.current = false;
      setDeletingCategory(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (productDeleteLock.current || !pendingProductDelete) return;
    productDeleteLock.current = true;
    setDeletingProduct(true);
    setProductDeleteError('');
    try {
      const res = await fetch(`${API_URL}/products/${pendingProductDelete.productID}`, {
        method: 'DELETE',
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('json')) {
        await res.text();
        setProductDeleteError(
          res.status === 404
            ? 'The product deletion endpoint was not found. Restart the backend and try again.'
            : `The backend returned an unexpected response (HTTP ${res.status} ${res.statusText}).`
        );
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setProductDeleteError(data.error?.message || 'Unable to remove product.');
        return;
      }

      setPendingProductDelete(null);
      showBanner('success', 'Product removed from active catalog.');
      refreshAllData();
    } catch {
      setProductDeleteError('Network error while removing product.');
    } finally {
      productDeleteLock.current = false;
      setDeletingProduct(false);
    }
  };

  const handleCreateNewCut = async (e) => {
    e.preventDefault();
    if (creatingCut) return;
    setCreatingCut(true);
    try {
      const res = await fetch(`${API_URL}/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutName: newCutForm.cutName,
          category: newCutForm.category,
          unitPricePerKg: parseFloat(newCutForm.unitPricePerKg),
          initialWeightKg: newCutForm.initialWeightKg ? parseFloat(newCutForm.initialWeightKg) : 0,
          expirationDate: newCutForm.expirationDate,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Failed to add new meat cut.');
        return;
      }

      setShowNewCutModal(false);
      setNewCutForm({
        cutName: '',
        category: categoryNames[0]?.name || '',
        unitPricePerKg: '',
        initialWeightKg: '',
        expirationDate: getPlusDaysISO(7),
      });
      setSelectedProductId(String(data.productID));
      showBanner('success', `Added new meat cut "${data.cutName}" at ₱${Number(data.unitPricePerKg).toFixed(2)}/kg`);
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while creating meat cut.');
    } finally {
      setCreatingCut(false);
    }
  };

  // --- STORE MANAGER: BATCH & SPOILAGE HANDLERS ---
  const handleAddBatch = async (e) => {
    e.preventDefault();
    if (addingBatch) return;
    const weight = parseFloat(batchWeight);
    if (!batchProductId || !batchReceivedDate || !batchExpirationDate) {
      showBanner('error', 'Select a meat cut and enter both received and expiration dates.');
      return;
    }
    if (Number.isNaN(weight) || weight <= 0) {
      showBanner('error', 'Delivered weight must be greater than zero.');
      return;
    }
    if (new Date(batchExpirationDate) < new Date(batchReceivedDate)) {
      showBanner('error', 'Expiration date cannot be earlier than the received date.');
      return;
    }

    setAddingBatch(true);
    try {
      const res = await fetch(`${API_URL}/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: batchProductId,
          availableWeightKg: weight,
          receivedDate: batchReceivedDate,
          expirationDate: batchExpirationDate,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Failed to record batch delivery.');
        return;
      }

      showBanner(
        'success',
        `Batch #${data.batchID} logged: +${Number(data.availableWeightKg).toFixed(2)} kg of ${data.cutName}`
      );
      setBatchWeight('10.00');
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while adding batch.');
    } finally {
      setAddingBatch(false);
    }
  };

  const handleLogSpoilage = async (e) => {
    e.preventDefault();
    if (spoilageSubmitLock.current) return;
    const weight = Number(spoilageWeight);
    const reason = spoilageReason.trim();
    const selectedBatch = batches.find((batch) => String(batch.batchID) === String(spoilageBatchId));
    if (!spoilageBatchId) {
      showBanner('error', 'Select an inventory batch before recording a deduction.');
      return;
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      showBanner('error', 'Spoiled weight must be a number greater than zero.');
      return;
    }
    if (!selectedBatch || weight > Number(selectedBatch.availableWeightKg)) {
      showBanner('error', `Spoiled weight cannot exceed the selected batch's ${Number(selectedBatch?.availableWeightKg || 0).toFixed(3)} kg available.`);
      return;
    }
    if (!reason) {
      showBanner('error', 'Enter a reason for the spoilage deduction.');
      return;
    }

    spoilageSubmitLock.current = true;
    setRecordingSpoilage(true);
    try {
      const res = await fetch(`${API_URL}/spoilage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: spoilageBatchId,
          weightKg: weight,
          reason,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Failed to log spoilage.');
        return;
      }

      showBanner(
        'success',
        `Spoilage #${data.spoilageID} recorded: -${Number(data.weightKg).toFixed(2)} kg from Batch #${data.batchID} (${data.cutName})`
      );
      setSpoilageWeight('');
      setSpoilageReason('');
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while recording spoilage.');
    } finally {
      spoilageSubmitLock.current = false;
      setRecordingSpoilage(false);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    return getExpiryDateISO(dateStr) || '';
  };

  const getStockStatusBadge = (stockKg) => {
    const val = Number(stockKg);
    if (val <= 0) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200">
          Out of Stock
        </span>
      );
    }
    if (val <= 5) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
          Low Stock ({val.toFixed(2)} kg)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
        {val.toFixed(2)} kg in stock
      </span>
    );
  };

  const getExpiryBadge = (expDateStr) => {
    const expDate = getExpiryDateISO(expDateStr);
    const diffDays = expDate
      ? Math.round((Date.parse(`${expDate}T00:00:00Z`) - Date.parse(`${businessDate}T00:00:00Z`)) / 86400000)
      : -1;

    if (diffDays < 0) {
      return (
        <span className="bg-red-100 text-red-800 border border-red-200 px-2.5 py-0.5 rounded-full text-xs font-semibold">
          Expired
        </span>
      );
    }
    if (diffDays <= 2) {
      return (
        <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full text-xs font-semibold">
          Expiring Soon ({diffDays}d)
        </span>
      );
    }
    return (
      <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full text-xs font-semibold">
        Fresh ({diffDays}d)
      </span>
    );
  };

  const selectedProductObj = products.find((p) => String(p.productID) === String(selectedProductId));

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800">
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #printable-receipt, #printable-receipt * {
            visibility: visible;
          }
          #printable-receipt {
            position: fixed;
            left: 0;
            top: 0;
            width: 100%;
            max-width: 380px;
            box-shadow: none !important;
            border: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Top Retail Header Bar */}
      <header className="bg-white border-b border-slate-200 shadow-xs sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-700 text-white flex items-center justify-center font-extrabold text-lg shadow-sm">
              JD
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">JD&apos;s Meatshop</h1>
              <p className="text-xs text-slate-500 font-medium">Point of Sale &amp; FIFO Inventory Control</p>
            </div>
          </div>

          <nav className="flex flex-wrap bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1 self-start md:self-auto">
            <button
              onClick={() => setActiveTab('pos')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === 'pos'
                  ? 'bg-red-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              Cashier POS
            </button>
            <button
              onClick={() => setActiveTab('prices')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === 'prices'
                  ? 'bg-red-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              Price &amp; Catalog Board
            </button>
            <button
              onClick={() => setActiveTab('inventory')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === 'inventory'
                  ? 'bg-red-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              Batches &amp; Spoilage
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {/* Notification Toast Banner */}
        {banner.text && (
          <div
            className={`mb-6 px-4 py-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between shadow-xs ${
              banner.type === 'error'
                ? 'bg-red-50 border-red-300 text-red-800'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800'
            }`}
          >
            <span>{banner.text}</span>
            <button
              onClick={() => setBanner({ type: '', text: '' })}
              className="text-xs underline opacity-75 hover:opacity-100 ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
            Loading JD&apos;s Meatshop catalog and inventory...
          </div>
        ) : activeTab === 'pos' ? (
          /* ================= CASHIER POS VIEW ================= */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 8 Columns: Cut Selector Grid, Weigh-in Bar & Recent Receipts */}
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">1. Select Meat Cut</h2>
                    <p className="text-xs text-slate-500">Tap a cut below, then enter scale weight in kilograms</p>
                  </div>

                  <input
                    type="text"
                    value={posSearch}
                    onChange={(e) => setPosSearch(e.target.value)}
                    placeholder="Search cut name..."
                    className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-800 focus:outline-none focus:border-red-600"
                  />
                </div>

                {/* Category Filter Pills */}
                <div className="flex flex-wrap gap-2 mb-4">
                  {categoryFilters.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setPosCategory(value)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                        posCategory === value
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Clickable Meat Cut Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  {filteredPosProducts.map((p) => {
                    const isSelected = String(p.productID) === String(selectedProductId);
                    const sellableStock = getSellableStock(p);
                    const outOfStock = sellableStock <= 0;
                    const hasExpiredInventory = getExpiredStock(p) > 0;
                    return (
                      <button
                        key={p.productID}
                        type="button"
                        onClick={() => setSelectedProductId(String(p.productID))}
                        className={`text-left p-3 rounded-xl border transition-all ${
                          outOfStock
                            ? 'bg-slate-50 border-slate-200 opacity-50 cursor-not-allowed'
                            : isSelected
                            ? 'bg-red-50 border-red-600 ring-2 ring-red-600/20'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            {p.category}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              outOfStock
                                ? 'text-red-600'
                                : Number(p.totalStockKg) <= 5
                                ? 'text-amber-600'
                                : 'text-slate-500'
                            }`}
                          >
                            {sellableStock.toFixed(1)} kg
                          </span>
                        </div>
                        <p className="font-bold text-slate-900 text-sm truncate">{p.cutName}</p>
                        {outOfStock && (
                          <p className={`text-[10px] font-semibold mt-0.5 ${hasExpiredInventory ? 'text-red-700' : 'text-slate-500'}`}>
                            {hasExpiredInventory ? 'Expired stock' : 'Out of stock'}
                          </p>
                        )}
                        <p className="text-emerald-700 font-extrabold text-sm mt-1">
                          ₱{Number(p.unitPricePerKg).toFixed(2)}
                          <span className="text-xs font-normal text-slate-500">/kg</span>
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Weigh-In Scale Entry Form */}
                <form
                  onSubmit={handleAddToCart}
                  className="mt-5 pt-5 border-t border-slate-200 bg-slate-50 -mx-6 -mb-6 p-6 rounded-b-2xl"
                >
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="flex-1">
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                        2. Scale Weight (kg) for{' '}
                        <span className="text-red-700">
                          {selectedProductObj ? selectedProductObj.cutName : 'Selected Cut'}
                        </span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.05"
                          value={weightInput}
                          onChange={(e) => setWeightInput(e.target.value)}
                          className="w-32 bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-base font-bold text-slate-900 focus:outline-none focus:border-red-600"
                          required
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {['0.25', '0.50', '1.00', '1.50', '2.00'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setWeightInput(preset)}
                              className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold px-2.5 py-2 rounded-lg text-xs"
                            >
                              {preset} kg
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="bg-red-700 hover:bg-red-800 text-white font-bold px-6 py-3 rounded-xl text-sm shadow-sm transition-colors"
                    >
                      + Add to Order
                    </button>
                  </div>
                </form>
              </div>

              {/* Recent Sales Log with Clickable Receipt Review & Reprint */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Recent Sales &amp; Receipt References</h3>
                    <p className="text-xs text-slate-500">Click any receipt row to review line items or reprint</p>
                  </div>
                  <input
                    type="text"
                    value={receiptSearch}
                    onChange={(e) => setReceiptSearch(e.target.value)}
                    placeholder="Search Ref # (e.g. JDS-...)"
                    className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-red-600"
                  />
                </div>
                {filteredSales.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No matching receipts found.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                          <th className="py-3 px-6">Receipt Reference #</th>
                          <th className="py-3 px-4">Date &amp; Time</th>
                          <th className="py-3 px-4">Payment</th>
                          <th className="py-3 px-4 text-right">Total Paid</th>
                          <th className="py-3 px-6 text-right">Receipt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSales.map((s) => (
                          <tr
                            key={s.transactionID}
                            onClick={() => handleOpenReceipt(s.transactionID)}
                            className="hover:bg-red-50/60 cursor-pointer transition-colors group"
                          >
                            <td className="py-3 px-6 font-mono font-bold text-slate-900 group-hover:text-red-700">
                              {s.referenceNumber || `#${s.transactionID}`}
                            </td>
                            <td className="py-3 px-4 text-slate-500 text-xs">
                              {new Date(s.transactionDate).toLocaleString()}
                            </td>
                            <td className="py-3 px-4">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700">
                                {s.paymentType}
                              </span>
                              {s.paymentReference && (
                                <span className="block text-[11px] text-slate-400 font-mono mt-0.5">
                                  Ref: {s.paymentReference}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-bold text-emerald-700">
                              ₱{Number(s.totalAmount).toFixed(2)}
                            </td>
                            <td className="py-3 px-6 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReceipt(s.transactionID);
                                }}
                                disabled={loadingReceiptId === s.transactionID}
                                className="bg-white group-hover:bg-red-700 text-slate-700 group-hover:text-white border border-slate-300 group-hover:border-red-700 px-3 py-1 rounded-lg text-xs font-semibold transition-colors"
                              >
                                {loadingReceiptId === s.transactionID ? 'Loading...' : 'Review / Reprint'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Right 4 Columns: Customer Order Cart */}
            <div className="lg:col-span-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs sticky top-24">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 mb-4">
                  <h2 className="text-lg font-bold text-slate-900">Current Order</h2>
                  <span className="bg-slate-100 text-slate-700 text-xs font-bold px-2.5 py-1 rounded-full">
                    {cart.length} {cart.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                {cart.length === 0 ? (
                  <div className="py-10 text-center border-2 border-dashed border-slate-200 rounded-xl mb-5">
                    <p className="text-slate-500 text-sm font-medium">Cart is empty</p>
                    <p className="text-slate-400 text-xs mt-1">Select a meat cut and weight to begin</p>
                  </div>
                ) : (
                  <div className="space-y-2.5 mb-5 max-h-72 overflow-y-auto pr-1">
                    {cart.map((item) => (
                      <div
                        key={item.productID}
                        className="flex items-start justify-between bg-slate-50 p-3 rounded-xl border border-slate-200"
                      >
                        <div>
                          <p className="font-bold text-slate-900 text-sm">{item.cutName}</p>
                          <div className="flex items-center gap-1 mt-1">
                            <input
                              type="number"
                              step="0.01"
                              min="0.05"
                              value={item.itemWeight}
                              onChange={(e) => updateCartWeight(item.productID, e.target.value)}
                              aria-label={`Weight for ${item.cutName}`}
                              className="w-20 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold"
                            />
                            <span className="text-xs text-slate-500">
                              kg × ₱{item.unitPricePerKg.toFixed(2)}/kg
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-emerald-700 text-sm">
                            ₱{item.subtotal.toFixed(2)}
                          </p>
                          <button
                            onClick={() => removeFromCart(item.productID)}
                            className="text-xs font-semibold text-red-600 hover:text-red-800 mt-1"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t border-slate-200 pt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Payment Method
                    </label>
                    <select
                      value={paymentType}
                      onChange={(e) => setPaymentType(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800"
                    >
                      <option value="Cash">Cash</option>
                      <option value="GCash">GCash</option>
                      <option value="Maya">Maya</option>
                      <option value="Card">Card</option>
                    </select>
                  </div>

                  {paymentType !== 'Cash' && (
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                        {paymentType} Reference No. *
                      </label>
                      <input
                        type="text"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder={`Enter ${paymentType} Ref #`}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                      />
                    </div>
                  )}

                  <div className="bg-slate-900 text-white rounded-xl p-4 flex justify-between items-center">
                    <span className="text-sm font-medium text-slate-300">Total Amount Due</span>
                    <span className="text-2xl font-extrabold text-emerald-400">
                      ₱{cartTotal.toFixed(2)}
                    </span>
                  </div>

                  <button
                    onClick={handleCheckout}
                    disabled={cart.length === 0 || checkingOut}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold py-3.5 rounded-xl transition-colors shadow-sm"
                  >
                    {checkingOut ? 'Issuing Receipt...' : 'Complete Sale & Issue Receipt'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'prices' ? (
          /* ================= PRICE & CATALOG BOARD VIEW ================= */
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Meat Cut Catalog &amp; Live Pricing</h2>
                <p className="text-xs text-slate-500">
                  Add new meat cuts or adjust daily ₱/kg prices anytime without altering past receipts
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={boardSearch}
                  onChange={(e) => setBoardSearch(e.target.value)}
                  placeholder="Filter cuts..."
                  className="bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-red-600"
                />
                <button
                  type="button"
                  onClick={() => openCategoryModal()}
                  className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-semibold px-4 py-2 rounded-xl text-sm transition-colors"
                >
                  Manage Categories
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewCutModal(true)}
                  className="bg-red-700 hover:bg-red-800 text-white font-bold px-4 py-2 rounded-xl text-sm shadow-xs transition-colors"
                >
                  + Add Product
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 px-6 py-3 border-b border-slate-200">
              {categoryFilters.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setBoardCategory(value)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    boardCategory === value
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                    <th className="py-3.5 px-6">Meat Cut</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Available Stock</th>
                    <th className="py-3.5 px-4">Unit Price / kg</th>
                    <th className="py-3.5 px-6 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBoardProducts.map((item) => (
                    <tr key={item.productID} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-6 font-bold text-slate-900">{item.cutName}</td>
                      <td className="py-3.5 px-4">
                        {editingId === item.productID ? (
                          <select
                            aria-label={`Category for ${item.cutName}`}
                            value={editCategory}
                            onChange={(e) => {
                              if (e.target.value === '__add_new_category__') {
                                openCategoryModal('edit-product');
                              } else {
                                setEditCategory(e.target.value);
                              }
                            }}
                            className="max-w-40 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-800"
                          >
                            {!categoryNames.some((category) => category.name === item.category) && (
                              <option value={item.category}>{item.category}</option>
                            )}
                            {categoryNames.map((category) => (
                              <option key={category.categoryID} value={category.name}>{category.name}</option>
                            ))}
                            <option value="__add_new_category__">+ Add New Category</option>
                          </select>
                        ) : (
                          <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 rounded-md text-xs font-semibold">
                            {item.category}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">{getStockStatusBadge(item.totalStockKg)}</td>
                      <td className="py-3.5 px-4 font-extrabold text-emerald-700">
                        {editingId === item.productID ? (
                          <div className="flex items-center gap-1">
                            <span className="text-slate-600">₱</span>
                            <input
                              type="number"
                              step="0.01"
                              value={newPrice}
                              onChange={(e) => setNewPrice(e.target.value)}
                              className="w-28 bg-white border-2 border-red-600 rounded-lg px-2.5 py-1 text-slate-900 font-bold focus:outline-none"
                              autoFocus
                            />
                          </div>
                        ) : (
                          `₱${Number(item.unitPricePerKg).toFixed(2)}`
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        {editingId === item.productID ? (
                          <div className="inline-flex gap-2">
                            <button
                              onClick={() => savePrice(item)}
                              disabled={savingProduct}
                              className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold"
                            >
                              {savingProduct ? 'Saving...' : 'Save Changes'}
                            </button>
                            <button
                              onClick={() => {
                                setEditingId(null);
                                setEditCategory('');
                              }}
                              className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end gap-2">
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() => startEditing(item)}
                                className="bg-white hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-300 hover:border-red-300 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                              >
                                Edit Product
                              </button>
                              <button
                                type="button"
                                disabled={hasProductInventory(item) || deletingProduct}
                                onClick={() => {
                                  setPendingProductDelete(item);
                                  setProductDeleteError('');
                                }}
                                title={
                                  hasProductInventory(item)
                                    ? 'Products can only be removed when every inventory batch has zero remaining weight.'
                                    : 'Remove this product from the active catalog.'
                                }
                                className="rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                              >
                                Delete Product
                              </button>
                            </div>
                            {hasProductInventory(item) && (
                              <p className="max-w-64 text-right text-[11px] leading-4 text-slate-500">
                                {Number(item.expiredStockKg) > 0
                                  ? 'Please record remaining expired stock as spoilage before removing this product.'
                                  : 'This product cannot be deleted because it still has remaining inventory.'}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* ================= STORE MANAGER: BATCHES & SPOILAGE VIEW ================= */
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Form 1: Log Incoming Delivery Batch */}
              <form
                onSubmit={handleAddBatch}
                className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4"
              >
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Restock Existing Cut (New Batch)</h2>
                  <p className="text-xs text-slate-500">
                    Adds incoming supplier delivery weight into the FIFO expiration queue.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Meat Cut
                    </label>
                    <select
                      value={batchProductId}
                      onChange={(e) => setBatchProductId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-medium text-slate-800"
                    >
                      {products.map((p) => (
                        <option key={p.productID} value={p.productID}>
                          {p.cutName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Delivered Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={batchWeight}
                      onChange={(e) => setBatchWeight(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Received Date
                    </label>
                    <input
                      type="date"
                      value={batchReceivedDate}
                      onChange={(e) => setBatchReceivedDate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Expiration Date
                    </label>
                    <input
                      type="date"
                      value={batchExpirationDate}
                      onChange={(e) => setBatchExpirationDate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={addingBatch}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
                >
                  {addingBatch ? 'Adding Batch...' : '+ Add Stock Batch'}
                </button>
              </form>

              {/* Form 2: Record Spoilage */}
              <form
                onSubmit={handleLogSpoilage}
                className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4"
              >
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Record Spoilage / Wastage</h2>
                  <p className="text-xs text-slate-500">
                    Deducts spoiled or trimmed weight from a specific batch and logs accountability.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Target Batch
                    </label>
                    <select
                      value={spoilageBatchId}
                      onChange={(e) => setSpoilageBatchId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-medium text-slate-800"
                    >
                      {batches.map((b) => (
                        <option key={b.batchID} value={b.batchID}>
                          Batch #{b.batchID} — {b.cutName} ({Number(b.availableWeightKg).toFixed(2)} kg)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Spoiled Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      max={batches.find((batch) => String(batch.batchID) === String(spoilageBatchId))?.availableWeightKg}
                      value={spoilageWeight}
                      onChange={(e) => setSpoilageWeight(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Reason
                  </label>
                  <input
                    type="text"
                    value={spoilageReason}
                    onChange={(e) => setSpoilageReason(e.target.value)}
                    placeholder="e.g., Expired / Past shelf life, Trimming loss"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={batches.length === 0 || recordingSpoilage}
                  className="w-full bg-red-700 hover:bg-red-800 disabled:bg-slate-200 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
                >
                  {recordingSpoilage ? 'Processing...' : 'Log Deduction'}
                </button>
              </form>
            </div>

            {/* Active FIFO Batches Table */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center">
                <h3 className="text-base font-bold text-slate-900">Active Inventory Batches (FIFO Queue)</h3>
                <span className="text-xs text-slate-500 font-medium">Earliest expiration sells first</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                      <th className="py-3 px-6">Batch #</th>
                      <th className="py-3 px-4">Meat Cut</th>
                      <th className="py-3 px-4">Remaining (kg)</th>
                      <th className="py-3 px-4">Received</th>
                      <th className="py-3 px-4">Expiration</th>
                      <th className="py-3 px-6 text-right">Shelf Life</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.map((b) => (
                      <tr key={b.batchID} className="hover:bg-slate-50">
                        <td className="py-3 px-6 font-bold text-slate-900">#{b.batchID}</td>
                        <td className="py-3 px-4 font-medium text-slate-800">{b.cutName}</td>
                        <td className="py-3 px-4 font-bold text-emerald-700">
                          {Number(b.availableWeightKg).toFixed(2)} kg
                        </td>
                        <td className="py-3 px-4 text-slate-500 text-xs">{formatDate(b.receivedDate)}</td>
                        <td className="py-3 px-4 text-slate-700 text-xs font-medium">
                          {formatDate(b.expirationDate)}
                        </td>
                        <td className="py-3 px-6 text-right">{getExpiryBadge(b.expirationDate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Spoilage Audit Log */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">Spoilage &amp; Wastage Audit Log</h3>
              </div>
              {spoilageLogs.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No spoilage incidents logged yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                        <th className="py-3 px-6">Log #</th>
                        <th className="py-3 px-4">Batch &amp; Cut</th>
                        <th className="py-3 px-4">Weight Lost</th>
                        <th className="py-3 px-4">Reason</th>
                        <th className="py-3 px-4">Logged By</th>
                        <th className="py-3 px-6 text-right">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {spoilageLogs.map((log) => (
                        <tr key={log.spoilageID}>
                          <td className="py-3 px-6 font-bold text-slate-900">#{log.spoilageID}</td>
                          <td className="py-3 px-4 text-slate-800">
                            Batch #{log.batchID} ({log.cutName})
                          </td>
                          <td className="py-3 px-4 font-bold text-red-700">
                            -{Number(log.weightKg).toFixed(2)} kg
                          </td>
                          <td className="py-3 px-4 text-slate-600">{log.reason}</td>
                          <td className="py-3 px-4 text-slate-500 text-xs">{log.loggedByName}</td>
                          <td className="py-3 px-6 text-right text-slate-500 text-xs">
                            {new Date(log.loggedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {stockWarning && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="presentation"
          onClick={() => setStockWarning(null)}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="stock-warning-title"
            aria-describedby="stock-warning-message"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xl text-amber-800">!</span>
              <div>
                <h2 id="stock-warning-title" className="text-lg font-bold text-slate-900">{stockWarning.title}</h2>
                <p id="stock-warning-message" className="mt-2 text-sm leading-6 text-slate-600">{stockWarning.message}</p>
              </div>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => setStockWarning(null)}
              className="mt-5 w-full rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800"
            >
              Dismiss
            </button>
          </section>
        </div>
      )}

      {/* ================= MODAL 1: ADD NEW MEAT CUT ================= */}
      {showNewCutModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h3 className="text-lg font-bold text-slate-900">Add Product</h3>
              <button
                onClick={() => setShowNewCutModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateNewCut} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Pork Ribs, Tenderloin, Sisig Cut"
                  value={newCutForm.cutName}
                  onChange={(e) => setNewCutForm({ ...newCutForm, cutName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-red-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    required
                    value={newCutForm.category}
                    onChange={(e) => {
                      if (e.target.value === '__add_new_category__') {
                        openCategoryModal('new-product');
                      } else {
                        setNewCutForm({ ...newCutForm, category: e.target.value });
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-900"
                  >
                    <option value="">Select a category</option>
                    {categoryNames.map((category) => (
                      <option key={category.categoryID} value={category.name}>{category.name}</option>
                    ))}
                    <option value="__add_new_category__">+ Add New Category</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Price per kg (₱) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    placeholder="250.00"
                    value={newCutForm.unitPricePerKg}
                    onChange={(e) => setNewCutForm({ ...newCutForm, unitPricePerKg: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:border-red-600"
                  />
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
                <p className="text-xs font-bold text-slate-700">Optional Opening Batch Stock</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Initial Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={newCutForm.initialWeightKg}
                      onChange={(e) => setNewCutForm({ ...newCutForm, initialWeightKg: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Expiration Date
                    </label>
                    <input
                      type="date"
                      value={newCutForm.expirationDate}
                      onChange={(e) => setNewCutForm({ ...newCutForm, expirationDate: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCutModal(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingCut}
                  className="bg-red-700 hover:bg-red-800 text-white font-bold px-5 py-2.5 rounded-xl text-sm shadow-xs"
                >
                  {creatingCut ? 'Saving...' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCategoryModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-modal-title"
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <div>
                <h3 id="category-modal-title" className="text-lg font-bold text-slate-900">
                  {categoryModalSource === 'manage' ? 'Manage Categories' : 'Add New Category'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">Categories are shared by the catalog and POS.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                disabled={savingCategory}
                aria-label="Close category dialog"
                className="text-slate-400 hover:text-slate-700 text-sm font-bold disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="space-y-4">
              <div>
                <label htmlFor="new-category-name" className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Category Name
                </label>
                <input
                  id="new-category-name"
                  type="text"
                  required
                  maxLength={50}
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    setCategoryError('');
                  }}
                  placeholder="e.g., Beef, Chicken, Seafood"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-red-600"
                />
                <p className="mt-1 text-right text-[11px] text-slate-400">{newCategoryName.length}/50</p>
              </div>

              {categoryError && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {categoryError}
                </p>
              )}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Existing Categories</h4>
                {categoryNames.length === 0 ? (
                  <p className="text-sm text-slate-500">No categories have been created yet.</p>
                ) : (
                  <div className="max-h-44 space-y-2 overflow-y-auto">
                    {categoryNames.map((category) => (
                      <div
                        key={category.categoryID}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <span className="truncate text-sm font-semibold text-slate-700">{category.name}</span>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            disabled={!category.categoryID}
                            title={!category.categoryID ? 'Restart the backend to enable category editing.' : 'Edit category'}
                            onClick={() => openEditCategory(category)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={!category.categoryID}
                            title={!category.categoryID ? 'Restart the backend to enable category deletion.' : 'Delete category'}
                            onClick={() => {
                              setPendingCategoryDelete(category);
                              setCategoryDeleteError('');
                            }}
                            className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  disabled={savingCategory}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCategory}
                  className="bg-red-700 hover:bg-red-800 disabled:bg-slate-300 text-white font-bold px-5 py-2.5 rounded-xl text-sm shadow-xs"
                >
                  {savingCategory ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {editingCategory && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-category-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 id="edit-category-title" className="text-lg font-bold text-slate-900">Edit Category</h3>
            <form onSubmit={handleSaveCategoryEdit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-category-name" className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Category Name
                </label>
                <input
                  id="edit-category-name"
                  type="text"
                  required
                  maxLength={50}
                  autoFocus
                  value={categoryEditName}
                  onChange={(e) => {
                    setCategoryEditName(e.target.value);
                    setCategoryEditError('');
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
                />
              </div>
              {categoryEditError && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{categoryEditError}</p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingCategoryEdit}
                  onClick={() => setEditingCategory(null)}
                  className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCategoryEdit}
                  className="rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:bg-slate-300"
                >
                  {savingCategoryEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {pendingCategoryDelete && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-category-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 id="delete-category-title" className="text-lg font-bold text-slate-900">Delete Category?</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Are you sure you want to delete “{pendingCategoryDelete.name}”?
            </p>
            {categoryDeleteError && (
              <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{categoryDeleteError}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingCategory}
                onClick={() => setPendingCategoryDelete(null)}
                className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingCategory}
                onClick={handleDeleteCategory}
                className="rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:bg-slate-300"
              >
                {deletingCategory ? 'Deleting...' : 'Delete Category'}
              </button>
            </div>
          </section>
        </div>
      )}

      {pendingProductDelete && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 id="delete-product-title" className="text-lg font-bold text-slate-900">Delete Product?</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Are you sure you want to remove “{pendingProductDelete.cutName}” from the catalog? This product has no remaining inventory.
            </p>
            {productDeleteError && (
              <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{productDeleteError}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingProduct}
                onClick={() => setPendingProductDelete(null)}
                className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingProduct}
                onClick={handleDeleteProduct}
                className="rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:bg-slate-300"
              >
                {deletingProduct ? 'Removing...' : 'Confirm Delete'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ================= MODAL 2: OFFICIAL RECEIPT (REVIEW & REPRINT) ================= */}
      {activeReceipt && (
        <div
          onClick={() => setActiveReceipt(null)}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            id="printable-receipt"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-2xl"
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-4">
              {activeReceipt.isReprint ? (
                <span className="inline-block bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold px-3 py-1 rounded-full mb-2">
                  REPRINT COPY
                </span>
              ) : (
                <span className="inline-block bg-emerald-100 text-emerald-800 text-xs font-bold px-3 py-1 rounded-full mb-2">
                  PAYMENT CONFIRMED
                </span>
              )}

              <h3 className="text-xl font-extrabold text-slate-900">JD&apos;s Meatshop</h3>
              <p className="text-xs text-slate-500">Official Customer Sales Receipt</p>

              <div className="mt-3 bg-slate-100 border border-slate-200 rounded-xl py-2 px-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                  Receipt Reference No.
                </p>
                <p className="text-base font-mono font-extrabold text-slate-900 select-all">
                  {activeReceipt.referenceNumber}
                </p>
              </div>
            </div>

            <div className="py-3 border-b border-dashed border-slate-300 text-xs text-slate-600 space-y-1">
              <div className="flex justify-between">
                <span>Date &amp; Time:</span>
                <span className="font-medium text-slate-900">
                  {new Date(activeReceipt.transactionDate).toLocaleString()}
                </span>
              </div>
              {activeReceipt.cashierName && (
                <div className="flex justify-between">
                  <span>Cashier:</span>
                  <span className="font-medium text-slate-900">{activeReceipt.cashierName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Payment Method:</span>
                <span className="font-semibold text-slate-900">{activeReceipt.paymentType}</span>
              </div>
              {activeReceipt.paymentReference && (
                <div className="flex justify-between">
                  <span>E-Wallet Ref #:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {activeReceipt.paymentReference}
                  </span>
                </div>
              )}
            </div>

            <div className="py-3 border-b border-dashed border-slate-300 space-y-2 text-xs max-h-56 overflow-y-auto">
              {activeReceipt.lineItems?.map((li) => (
                <div key={li.lineItemID} className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-slate-900">{li.cutName}</p>
                    <p className="text-slate-500">
                      {li.itemWeight} kg × ₱{Number(li.unitPriceAtSale).toFixed(2)}/kg (Batch #{li.batchID})
                    </p>
                  </div>
                  <span className="font-bold text-slate-900">₱{Number(li.subtotal).toFixed(2)}</span>
                </div>
              ))}
            </div>

            <div className="py-4 flex justify-between items-center">
              <span className="text-sm font-bold text-slate-700">TOTAL PAID</span>
              <span className="text-2xl font-extrabold text-emerald-700">
                ₱{Number(activeReceipt.totalAmount).toFixed(2)}
              </span>
            </div>

            <div className="flex gap-2 pt-1 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
              >
                {activeReceipt.isReprint ? 'Reprint Receipt' : 'Print Receipt'}
              </button>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-sm transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}