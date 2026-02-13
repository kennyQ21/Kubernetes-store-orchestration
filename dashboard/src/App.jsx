import React, { useState, useEffect, useCallback } from 'react';
import Header from './components/Header';
import StoreList from './components/StoreList';
import CreateStoreModal from './components/CreateStoreModal';
import { fetchStores, createStore, deleteStore, fetchHealth } from './api/stores';

const POLL_INTERVAL = 5000; // 5 seconds
const TERMINAL_STATES = ['Ready', 'Failed', 'Error'];

export default function App() {
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [healthy, setHealthy] = useState(false);
  const [toast, setToast] = useState(null);
  const [polling, setPolling] = useState(true); // smart polling flag

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadStores = useCallback(async () => {
    try {
      const data = await fetchStores();
      setStores(data.stores);
      // Stop polling if all stores are in a terminal state
      const allTerminal = data.stores.length > 0 &&
        data.stores.every(s => TERMINAL_STATES.includes(s.status));
      if (allTerminal) setPolling(false);
    } catch (err) {
      console.error('Failed to load stores:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const checkHealth = useCallback(async () => {
    try {
      await fetchHealth();
      setHealthy(true);
    } catch {
      setHealthy(false);
    }
  }, []);

  // Initial load and smart polling
  useEffect(() => {
    loadStores();
    checkHealth();
  }, [loadStores, checkHealth]);

  useEffect(() => {
    if (!polling) return;
    const interval = setInterval(() => {
      loadStores();
      checkHealth();
    }, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [polling, loadStores, checkHealth]);

  const handleCreate = async (name, engine, template) => {
    setCreating(true);
    try {
      await createStore(name, engine, template);
      showToast(`Store "${name}" is being provisioned...`);
      setPolling(true); // restart polling for new transitional store
      await loadStores();
    } catch (err) {
      showToast(err.message, 'error');
      throw err;
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (storeId, storeName) => {
    if (!window.confirm(`Are you sure you want to delete "${storeName}"? This will remove all resources.`)) {
      return;
    }
    try {
      await deleteStore(storeId);
      showToast(`Store "${storeName}" is being deleted...`);
      setPolling(true); // restart polling during deletion
      await loadStores();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Header onCreateClick={() => setModalOpen(true)} healthy={healthy} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Stats bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'Total Stores', value: stores.length, color: 'text-gray-900' },
            { label: 'Ready', value: stores.filter(s => s.status === 'Ready').length, color: 'text-green-600' },
            { label: 'Provisioning', value: stores.filter(s => s.status === 'Provisioning').length, color: 'text-yellow-600' },
            { label: 'Failed', value: stores.filter(s => s.status === 'Failed').length, color: 'text-red-600' },
          ].map((stat) => (
            <div key={stat.label} className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-sm text-gray-500">{stat.label}</p>
              <p className={`text-2xl font-bold ${stat.color}`}>{stat.value}</p>
            </div>
          ))}
        </div>

        <StoreList stores={stores} loading={loading} onDelete={handleDelete} />
      </main>

      <CreateStoreModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleCreate}
        loading={creating}
      />

      {/* Toast notification */}
      {toast && (
        <div className={`fixed bottom-4 right-4 z-50 px-5 py-3 rounded-xl shadow-lg text-sm font-medium
          ${toast.type === 'error' ? 'bg-red-600 text-white' : 'bg-gray-900 text-white'}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}
