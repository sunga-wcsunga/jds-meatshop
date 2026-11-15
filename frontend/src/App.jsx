import { useEffect, useState } from 'react';

const API_URL = 'http://localhost:5000';

export default function App() {
  const [activeTab, setActiveTab] = useState('pos'); // 'pos' | 'prices' | 'inventory'
  const [products, setProducts] = useState([]);
  const [salesHistory, setSalesHistory] = useState([]);
  const [batches, setBatches] = useState([]);
  const [spoilageLogs, setSpoilageLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState({ type: '', text: '' });

  // POS Cart State
  const [selectedProductId, setSelectedProductId] = useState('');
  const [weightInput, setWeightInput] = useState('1.00');
  const [paymentType, setPaymentType] = useState('Cash');
  const [cart, setCart] = useState([]);
  const [checkingOut, setCheckingOut] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);

  // Price Editor State
  const [editingId, setEditingId] = useState(null);
  const [newPrice, setNewPrice] = useState('');

  // Store Manager: New Delivery Batch State
  const [batchProductId, setBatchProductId] = useState('');
  const [batchWeight, setBatchWeight] = useState('10.00');
  const [batchReceivedDate, setBatchReceivedDate] = useState('2026-11-16');
  const [batchExpirationDate, setBatchExpirationDate] = useState('2026-11-23');

  // Store Manager: Spoilage Log State
  const [spoilageBatchId, setSpoilageBatchId] = useState('');
  const [spoilageWeight, setSpoilageWeight] = useState('0.50');
  const [spoilageReason, setSpoilageReason] = useState('Expired / Past shelf life');

  const showBanner = (type, text) => {
    setBanner({ type, text });
    setTimeout(() => setBanner({ type: '', text: '' }), 5000);
  };

  const fetchProducts = async () => {
    try {
      const res = await fetch(`${API_URL}/products`);
      const data = await res.json();
      setProducts(data);
      if (data.length > 0) {
        setSelectedProductId((prev) => prev || String(data[0].productID));
        setBatchProductId((prev) => prev || String(data[0].productID));
      }
    } catch {
      showBanner('error', 'Cannot connect to backend server on port 5000.');
    } finally {
      setLoading(false);
    }
  };

  const fetchSales = async () => {
    try {
      const res = await fetch(`${API_URL}/sales`);
      if (res.ok) setSalesHistory(await res.json());
    } catch {
      // Ignore silent fetch errors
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
            const stillExists = data.some((b) => String(b.batchID) === String(prev));
            return stillExists ? prev : String(data[0].batchID);
          });
        } else {
          setSpoilageBatchId('');
        }
      }
    } catch {
      // Ignore silent fetch errors
    }
  };

  const fetchSpoilage = async () => {
    try {
      const res = await fetch(`${API_URL}/spoilage`);
      if (res.ok) setSpoilageLogs(await res.json());
    } catch {
      // Ignore silent fetch errors
    }
  };

  const refreshAllData = () => {
    fetchProducts();
    fetchSales();
    fetchBatches();
    fetchSpoilage();
  };

  useEffect(() => {
    refreshAllData();
  }, []);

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

    const alreadyInCartKg = cart
      .filter((c) => c.productID === product.productID)
      .reduce((sum, c) => sum + c.itemWeight, 0);

    if (alreadyInCartKg + weight > Number(product.totalStockKg)) {
      showBanner(
        'error',
        `Insufficient stock for ${product.cutName}. Only ${Number(product.totalStockKg).toFixed(2)} kg available.`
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

  const cartTotal = cart.reduce((sum, item) => sum + item.subtotal, 0);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setCheckingOut(true);

    try {
      const res = await fetch(`${API_URL}/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cashierID: 1,
          paymentType,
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
      setLastReceipt(data);
      showBanner('success', `Sale #${data.transactionID} completed! Total: ₱${Number(data.totalAmount).toFixed(2)}`);
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while processing sale.');
    } finally {
      setCheckingOut(false);
    }
  };

  // --- PRICE EDITOR HANDLERS ---
  const startEditing = (product) => {
    setEditingId(product.productID);
    setNewPrice(product.unitPricePerKg);
  };

  const savePrice = async (product) => {
    try {
      const res = await fetch(`${API_URL}/products/${product.productID}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutName: product.cutName,
          category: product.category,
          unitPricePerKg: parseFloat(newPrice),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showBanner('error', data.error?.message || 'Failed to update price.');
        return;
      }

      setEditingId(null);
      showBanner('success', `Updated ${product.cutName} to ₱${parseFloat(newPrice).toFixed(2)}/kg`);
      fetchProducts();
    } catch {
      showBanner('error', 'Network error while saving price.');
    }
  };

  // --- STORE MANAGER: BATCH & SPOILAGE HANDLERS ---
  const handleAddBatch = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_URL}/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productID: Number(batchProductId),
          availableWeightKg: parseFloat(batchWeight),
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
    }
  };

  const handleLogSpoilage = async (e) => {
    e.preventDefault();
    if (!spoilageBatchId) return;

    try {
      const res = await fetch(`${API_URL}/spoilage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchID: Number(spoilageBatchId),
          weightKg: parseFloat(spoilageWeight),
          reason: spoilageReason,
          loggedBy: 2, // manager1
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
      setSpoilageWeight('0.50');
      refreshAllData();
    } catch {
      showBanner('error', 'Network error while recording spoilage.');
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-CA'); // YYYY-MM-DD
  };

  const getExpiryBadge = (expDateStr) => {
    const today = new Date('2026-11-16T00:00:00');
    const expDate = new Date(expDateStr);
    const diffDays = Math.ceil((expDate - today) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      return (
        <span className="bg-red-500/20 text-red-300 border border-red-500/40 px-2 py-0.5 rounded-full text-xs">
          Expired
        </span>
      );
    }
    if (diffDays <= 2) {
      return (
        <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full text-xs">
          Expiring Soon ({diffDays}d)
        </span>
      );
    }
    return (
      <span className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full text-xs">
        Fresh ({diffDays}d)
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6">
      <div className="max-w-6xl mx-auto">
        {/* Top Header & Navigation */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-slate-800 pb-5 mb-6 gap-4">
          <div>
            <h1 className="text-2xl font-bold text-red-500">JD&apos;s Meatshop</h1>
            <p className="text-slate-400 text-sm">Integrated Sales &amp; FIFO Inventory System</p>
          </div>

          <div className="flex flex-wrap bg-slate-800 p-1 rounded-xl border border-slate-700 self-start gap-1">
            <button
              onClick={() => setActiveTab('pos')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'pos'
                  ? 'bg-red-600 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Cashier POS
            </button>
            <button
              onClick={() => setActiveTab('prices')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'prices'
                  ? 'bg-red-600 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Price &amp; Stock Board
            </button>
            <button
              onClick={() => setActiveTab('inventory')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'inventory'
                  ? 'bg-red-600 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Batches &amp; Spoilage
            </button>
          </div>
        </header>

        {/* Status Notification Banner */}
        {banner.text && (
          <div
            className={`mb-6 px-4 py-3 rounded-xl border text-sm font-medium ${
              banner.type === 'error'
                ? 'bg-red-500/10 border-red-500/40 text-red-300'
                : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {banner.text}
          </div>
        )}

        {loading ? (
          <p className="text-slate-400">Connecting to JD&apos;s Meatshop database...</p>
        ) : activeTab === 'pos' ? (
          /* ================= CASHIER POS VIEW ================= */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <form
                onSubmit={handleAddToCart}
                className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-xl"
              >
                <h2 className="text-lg font-semibold text-white mb-4">Weigh-In Item Entry</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Select Meat Cut
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
                    >
                      {products.map((p) => (
                        <option key={p.productID} value={p.productID}>
                          {p.cutName} — ₱{Number(p.unitPricePerKg).toFixed(2)}/kg ({Number(p.totalStockKg).toFixed(2)} kg left)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.05"
                      value={weightInput}
                      onChange={(e) => setWeightInput(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-700/60">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Quick kg:</span>
                    {['0.25', '0.50', '1.00', '1.50', '2.00'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWeightInput(preset)}
                        className="bg-slate-700 hover:bg-slate-600 text-slate-200 px-2.5 py-1 rounded text-xs"
                      >
                        {preset} kg
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    className="bg-red-600 hover:bg-red-500 text-white font-semibold px-5 py-2 rounded-lg text-sm transition-colors"
                  >
                    + Add to Order
                  </button>
                </div>
              </form>

              {lastReceipt && (
                <div className="bg-slate-800/80 border border-emerald-500/30 rounded-xl p-5">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="text-sm font-semibold text-emerald-400">
                      Official Receipt — Transaction #{lastReceipt.transactionID}
                    </h3>
                    <span className="text-xs text-slate-400">{lastReceipt.paymentType}</span>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-300 border-t border-slate-700 pt-3">
                    {lastReceipt.lineItems.map((li) => (
                      <div key={li.lineItemID} className="flex justify-between">
                        <span>
                          {li.cutName} ({li.itemWeight} kg @ ₱{Number(li.unitPriceAtSale).toFixed(2)}/kg) —{' '}
                          <span className="text-slate-400">Batch #{li.batchID}</span>
                        </span>
                        <span className="font-medium text-white">₱{Number(li.subtotal).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-center border-t border-slate-700 mt-3 pt-2.5 text-sm font-bold text-white">
                    <span>Total Paid</span>
                    <span className="text-emerald-400">₱{Number(lastReceipt.totalAmount).toFixed(2)}</span>
                  </div>
                </div>
              )}

              <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-xl">
                <div className="px-5 py-3.5 border-b border-slate-700 flex justify-between items-center">
                  <h3 className="text-sm font-semibold text-white">Recent Sales Log</h3>
                  <span className="text-xs text-slate-400">Locked Historical Prices</span>
                </div>
                {salesHistory.length === 0 ? (
                  <p className="p-5 text-sm text-slate-400">No sales recorded yet.</p>
                ) : (
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-slate-950/50 text-slate-400 text-xs uppercase border-b border-slate-700">
                        <th className="py-2.5 px-4">Receipt #</th>
                        <th className="py-2.5 px-4">Date &amp; Time</th>
                        <th className="py-2.5 px-4">Payment</th>
                        <th className="py-2.5 px-4 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/60">
                      {salesHistory.map((s) => (
                        <tr key={s.transactionID}>
                          <td className="py-2.5 px-4 font-medium text-white">#{s.transactionID}</td>
                          <td className="py-2.5 px-4 text-slate-400 text-xs">
                            {new Date(s.transactionDate).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-slate-300">{s.paymentType}</td>
                          <td className="py-2.5 px-4 text-right font-semibold text-emerald-400">
                            ₱{Number(s.totalAmount).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-xl flex flex-col justify-between h-fit">
              <div>
                <h2 className="text-lg font-semibold text-white border-b border-slate-700 pb-3 mb-4">
                  Current Order
                </h2>

                {cart.length === 0 ? (
                  <p className="text-slate-400 text-sm py-8 text-center">
                    No meat cuts weighed in yet.
                  </p>
                ) : (
                  <div className="space-y-3 mb-6">
                    {cart.map((item) => (
                      <div
                        key={item.productID}
                        className="flex items-start justify-between bg-slate-900/70 p-3 rounded-lg border border-slate-700/60"
                      >
                        <div>
                          <p className="font-medium text-white text-sm">{item.cutName}</p>
                          <p className="text-xs text-slate-400">
                            {item.itemWeight} kg × ₱{item.unitPricePerKg.toFixed(2)}/kg
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-emerald-400 text-sm">
                            ₱{item.subtotal.toFixed(2)}
                          </p>
                          <button
                            onClick={() => removeFromCart(item.productID)}
                            className="text-xs text-red-400 hover:text-red-300 mt-1"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-700 pt-4 space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                    Payment Method
                  </label>
                  <select
                    value={paymentType}
                    onChange={(e) => setPaymentType(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="GCash">GCash</option>
                    <option value="Maya">Maya</option>
                  </select>
                </div>

                <div className="flex justify-between items-center text-lg font-bold">
                  <span className="text-slate-300">Total Due</span>
                  <span className="text-emerald-400">₱{cartTotal.toFixed(2)}</span>
                </div>

                <button
                  onClick={handleCheckout}
                  disabled={cart.length === 0 || checkingOut}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 text-white font-semibold py-3 rounded-xl transition-colors shadow-lg"
                >
                  {checkingOut ? 'Processing FIFO Stock...' : 'Complete Sale'}
                </button>
              </div>
            </div>
          </div>
        ) : activeTab === 'prices' ? (
          /* ================= PRICE & STOCK BOARD VIEW ================= */
          <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase tracking-wider border-b border-slate-700">
                  <th className="py-3.5 px-4">Meat Cut</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4">Stock (kg)</th>
                  <th className="py-3.5 px-4">Price / kg</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/60 text-sm">
                {products.map((item) => (
                  <tr key={item.productID} className="hover:bg-slate-700/30 transition-colors">
                    <td className="py-3.5 px-4 font-medium text-white">{item.cutName}</td>
                    <td className="py-3.5 px-4">
                      <span className="bg-slate-700 text-slate-300 px-2.5 py-0.5 rounded-full text-xs">
                        {item.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-300">
                      {Number(item.totalStockKg).toFixed(2)} kg
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-emerald-400">
                      {editingId === item.productID ? (
                        <div className="flex items-center gap-1">
                          <span>₱</span>
                          <input
                            type="number"
                            step="0.01"
                            value={newPrice}
                            onChange={(e) => setNewPrice(e.target.value)}
                            className="w-24 bg-slate-900 border border-red-500 rounded px-2 py-1 text-white focus:outline-none"
                            autoFocus
                          />
                        </div>
                      ) : (
                        `₱${Number(item.unitPricePerKg).toFixed(2)}`
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {editingId === item.productID ? (
                        <div className="inline-flex gap-2">
                          <button
                            onClick={() => savePrice(item)}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1 rounded-md text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="bg-slate-600 hover:bg-slate-500 text-white px-3 py-1 rounded-md text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => startEditing(item)}
                          className="bg-slate-700 hover:bg-red-600 text-slate-200 hover:text-white px-3 py-1 rounded-md text-xs font-medium transition-colors"
                        >
                          Change Price
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* ================= STORE MANAGER: BATCHES & SPOILAGE VIEW ================= */
          <div className="space-y-6">
            {/* Top Forms Grid: Log New Delivery + Record Spoilage */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Form 1: Log Incoming Delivery Batch */}
              <form
                onSubmit={handleAddBatch}
                className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-xl space-y-4"
              >
                <div>
                  <h2 className="text-lg font-semibold text-white">Log Incoming Batch Delivery</h2>
                  <p className="text-xs text-slate-400">
                    Adds new stock into FIFO queue ordered by expiration date.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Meat Cut
                    </label>
                    <select
                      value={batchProductId}
                      onChange={(e) => setBatchProductId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                    >
                      {products.map((p) => (
                        <option key={p.productID} value={p.productID}>
                          {p.cutName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Delivered Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={batchWeight}
                      onChange={(e) => setBatchWeight(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Received Date
                    </label>
                    <input
                      type="date"
                      value={batchReceivedDate}
                      onChange={(e) => setBatchReceivedDate(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Expiration Date
                    </label>
                    <input
                      type="date"
                      value={batchExpirationDate}
                      onChange={(e) => setBatchExpirationDate(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
                >
                  + Add Stock Batch
                </button>
              </form>

              {/* Form 2: Record Spoilage / Wastage */}
              <form
                onSubmit={handleLogSpoilage}
                className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-xl space-y-4"
              >
                <div>
                  <h2 className="text-lg font-semibold text-white">Record Spoilage / Wastage</h2>
                  <p className="text-xs text-slate-400">
                    Deducts spoiled weight directly from the selected batch and logs accountability.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Target Batch
                    </label>
                    <select
                      value={spoilageBatchId}
                      onChange={(e) => setSpoilageBatchId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                    >
                      {batches.map((b) => (
                        <option key={b.batchID} value={b.batchID}>
                          Batch #{b.batchID} — {b.cutName} ({Number(b.availableWeightKg).toFixed(2)} kg)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                      Spoiled Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.05"
                      value={spoilageWeight}
                      onChange={(e) => setSpoilageWeight(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
                    Reason
                  </label>
                  <input
                    type="text"
                    value={spoilageReason}
                    onChange={(e) => setSpoilageReason(e.target.value)}
                    placeholder="e.g., Expired / Past shelf life, Trimming loss"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={batches.length === 0}
                  className="w-full bg-red-600 hover:bg-red-500 disabled:bg-slate-700 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
                >
                  Log Spoilage Deduction
                </button>
              </form>
            </div>

            {/* Active FIFO Batches Table */}
            <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-xl">
              <div className="px-5 py-3.5 border-b border-slate-700 flex justify-between items-center">
                <h3 className="text-sm font-semibold text-white">Active Inventory Batches (FIFO Queue)</h3>
                <span className="text-xs text-slate-400">Oldest expiration date sells first</span>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-b border-slate-700">
                    <th className="py-3 px-4">Batch #</th>
                    <th className="py-3 px-4">Meat Cut</th>
                    <th className="py-3 px-4">Remaining (kg)</th>
                    <th className="py-3 px-4">Received</th>
                    <th className="py-3 px-4">Expiration</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/60">
                  {batches.map((b) => (
                    <tr key={b.batchID} className="hover:bg-slate-700/30">
                      <td className="py-3 px-4 font-semibold text-white">#{b.batchID}</td>
                      <td className="py-3 px-4 text-slate-200">{b.cutName}</td>
                      <td className="py-3 px-4 font-medium text-emerald-400">
                        {Number(b.availableWeightKg).toFixed(2)} kg
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-xs">{formatDate(b.receivedDate)}</td>
                      <td className="py-3 px-4 text-slate-300 text-xs">{formatDate(b.expirationDate)}</td>
                      <td className="py-3 px-4 text-right">{getExpiryBadge(b.expirationDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Recent Spoilage Audit Log */}
            <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-xl">
              <div className="px-5 py-3.5 border-b border-slate-700">
                <h3 className="text-sm font-semibold text-white">Spoilage &amp; Wastage Audit Log</h3>
              </div>
              {spoilageLogs.length === 0 ? (
                <p className="p-5 text-sm text-slate-400">No spoilage incidents logged yet.</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-950/60 text-slate-400 text-xs uppercase border-b border-slate-700">
                      <th className="py-3 px-4">Log #</th>
                      <th className="py-3 px-4">Batch &amp; Cut</th>
                      <th className="py-3 px-4">Weight Lost</th>
                      <th className="py-3 px-4">Reason</th>
                      <th className="py-3 px-4">Logged By</th>
                      <th className="py-3 px-4 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/60">
                    {spoilageLogs.map((log) => (
                      <tr key={log.spoilageID}>
                        <td className="py-3 px-4 font-medium text-white">#{log.spoilageID}</td>
                        <td className="py-3 px-4 text-slate-200">
                          Batch #{log.batchID} ({log.cutName})
                        </td>
                        <td className="py-3 px-4 font-semibold text-red-400">
                          -{Number(log.weightKg).toFixed(2)} kg
                        </td>
                        <td className="py-3 px-4 text-slate-300">{log.reason}</td>
                        <td className="py-3 px-4 text-slate-400 text-xs">{log.loggedByName}</td>
                        <td className="py-3 px-4 text-right text-slate-400 text-xs">
                          {new Date(log.loggedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}