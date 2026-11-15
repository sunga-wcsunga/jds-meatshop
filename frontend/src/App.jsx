import { useEffect, useState } from 'react';

const API_URL = 'http://localhost:5000';

export default function App() {
  const [products, setProducts] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [newPrice, setNewPrice] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchProducts = async () => {
    try {
      const res = await fetch(`${API_URL}/products`);
      const data = await res.json();
      setProducts(data);
    } catch (err) {
      setStatusMessage('Error: Cannot connect to backend server on port 5000.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const startEditing = (product) => {
    setEditingId(product.productID);
    setNewPrice(product.unitPricePerKg);
    setStatusMessage('');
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

      if (!res.ok) {
        const errData = await res.json();
        setStatusMessage(errData.error?.message || 'Failed to update price.');
        return;
      }

      setEditingId(null);
      setStatusMessage(`Updated ${product.cutName} to ₱${parseFloat(newPrice).toFixed(2)}/kg`);
      fetchProducts();
    } catch (err) {
      setStatusMessage('Network error while saving price.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6">
      <div className="max-w-4xl mx-auto">
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-800 pb-5 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-red-500">JD's Meatshop</h1>
            <p className="text-slate-400 text-sm">Live Price & Inventory Board</p>
          </div>
          {statusMessage && (
            <div className="mt-3 sm:mt-0 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm px-4 py-2 rounded-lg">
              {statusMessage}
            </div>
          )}
        </header>

        {loading ? (
          <p className="text-slate-400">Loading meat cuts from MySQL...</p>
        ) : (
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
        )}
      </div>
    </div>
  );
}