import React, { useState } from 'react';

export default function CreateStoreModal({ open, onClose, onSubmit, loading }) {
  const [name, setName] = useState('');
  const [engine, setEngine] = useState('medusa');
  const [template, setTemplate] = useState('default');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('Store name is required.');
      return;
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _-]*$/.test(name.trim())) {
      setError('Name must start with a letter/number and contain only letters, numbers, spaces, hyphens, or underscores.');
      return;
    }

    try {
      await onSubmit(name.trim(), engine, template);
      setName('');
      setEngine('medusa');
      setTemplate('default');
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md mx-4 overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-100">
          <h2 className="text-xl font-semibold text-gray-900">Create New Store</h2>
          <p className="text-sm text-gray-500 mt-1">Provision a new ecommerce store on Kubernetes</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Store name */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Store Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mojo Coffee"
              maxLength={100}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm
                         focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                         placeholder:text-gray-400 transition-colors"
              autoFocus
            />
          </div>

          {/* Engine selection */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Store Engine</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setEngine('medusa')}
                className={`relative p-4 rounded-xl border-2 text-left transition-all duration-150 ${
                  engine === 'medusa'
                    ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="font-semibold text-sm text-gray-900">MedusaJS</div>
                <div className="text-xs text-gray-500 mt-0.5">Headless commerce</div>
                {engine === 'medusa' && (
                  <div className="absolute top-2 right-2">
                    <svg className="w-5 h-5 text-primary-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setEngine('woocommerce')}
                className={`relative p-4 rounded-xl border-2 text-left transition-all duration-150 ${
                  engine === 'woocommerce'
                    ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="font-semibold text-sm text-gray-900">WooCommerce</div>
                <div className="text-xs text-gray-500 mt-0.5">WordPress + WC</div>
                <div className="text-[10px] text-orange-600 font-medium mt-1">Coming Soon</div>
                {engine === 'woocommerce' && (
                  <div className="absolute top-2 right-2">
                    <svg className="w-5 h-5 text-primary-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                  </div>
                )}
              </button>
            </div>
          </div>

          {/* Seed Template */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Seed Template</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { value: 'default', label: 'Default', desc: 'T-Shirt, Hoodie, Mug' },
                { value: 'electronics', label: 'Electronics', desc: 'Headphones, Keyboard, Hub' },
                { value: 'fashion', label: 'Fashion', desc: 'T-Shirt, Jeans, Sneakers' },
              ].map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTemplate(t.value)}
                  className={`p-3 rounded-lg border-2 text-left transition-all duration-150 ${
                    template === t.value
                      ? 'border-primary-500 bg-primary-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-medium text-xs text-gray-900">{t.label}</div>
                  <div className="text-[10px] text-gray-500 mt-0.5">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-sm text-red-700">{error}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg
                         hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg
                         hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2
                         disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? (
                <span className="flex items-center">
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Creating...
                </span>
              ) : (
                'Create Store'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
