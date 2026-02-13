import React from 'react';

const STATUS_CONFIG = {
  Provisioning: {
    color: 'bg-yellow-100 text-yellow-800 border-yellow-200',
    dot: 'bg-yellow-500 animate-pulse-dot',
    label: 'Provisioning',
  },
  Ready: {
    color: 'bg-green-100 text-green-800 border-green-200',
    dot: 'bg-green-500',
    label: 'Ready',
  },
  Failed: {
    color: 'bg-red-100 text-red-800 border-red-200',
    dot: 'bg-red-500',
    label: 'Failed',
  },
  Deleting: {
    color: 'bg-gray-100 text-gray-800 border-gray-200',
    dot: 'bg-gray-500 animate-pulse-dot',
    label: 'Deleting',
  },
};

const ENGINE_LABELS = {
  medusa: { label: 'MedusaJS', color: 'bg-purple-100 text-purple-700' },
  woocommerce: { label: 'WooCommerce', color: 'bg-blue-100 text-blue-700' },
};

export default function StoreCard({ store, onDelete }) {
  const status = STATUS_CONFIG[store.status] || STATUS_CONFIG.Failed;
  const engine = ENGINE_LABELS[store.engine] || ENGINE_LABELS.medusa;
  const createdAt = new Date(store.created_at).toLocaleString();

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-shadow duration-200 overflow-hidden">
      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">{store.name}</h3>
            <span className={`inline-block mt-1 px-2 py-0.5 text-xs font-medium rounded-full ${engine.color}`}>
              {engine.label}
            </span>
          </div>
          <span className={`inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full border ${status.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${status.dot}`} />
            {status.label}
          </span>
        </div>

        {/* Details */}
        <div className="space-y-2 text-sm text-gray-600">
          <div className="flex items-center space-x-2">
            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
            </svg>
            {store.store_url ? (
              <a href={store.store_url} target="_blank" rel="noopener noreferrer"
                className="text-primary-600 hover:underline truncate max-w-[250px]">
                {store.store_url}
              </a>
            ) : (
              <span className="text-gray-400 italic">Generating URL...</span>
            )}
          </div>

          {store.admin_url && (
            <div className="flex items-center space-x-2">
              <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <a href={store.admin_url} target="_blank" rel="noopener noreferrer"
                className="text-primary-600 hover:underline truncate max-w-[250px]">
                Admin Panel
              </a>
            </div>
          )}

          <div className="flex items-center space-x-2">
            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{createdAt}</span>
          </div>

          <div className="flex items-center space-x-2">
            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
            </svg>
            <span className="font-mono text-xs text-gray-500">{store.namespace}</span>
          </div>
        </div>

        {/* Error message */}
        {store.error_message && (
          <div className="mt-3 p-2 bg-red-50 border border-red-100 rounded-lg">
            <p className="text-xs text-red-700 font-mono break-all">{store.error_message}</p>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex justify-end">
        <button
          onClick={() => onDelete(store.id, store.name)}
          disabled={store.status === 'Deleting'}
          className="inline-flex items-center px-3 py-1.5 text-sm font-medium text-red-600 bg-white border border-red-200
                     rounded-lg hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1
                     disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150"
        >
          <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          Delete
        </button>
      </div>
    </div>
  );
}
