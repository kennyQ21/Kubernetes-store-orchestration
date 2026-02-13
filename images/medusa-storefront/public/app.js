/**
 * Minimal Medusa Storefront — Vanilla JS
 * Implements: product listing, cart, checkout (manual payment), order confirmation
 */

// Same-origin: ingress routes /store/* and /admin/* to Medusa backend
const MEDUSA_BACKEND_URL = window.MEDUSA_BACKEND_URL ||
  (window.location.hostname === 'localhost'
    ? 'http://localhost:9000'
    : '');   // empty = same origin, routed by ingress

// Embedded admin panel — available at /panel.html on the same origin
const ADMIN_URL = '/panel.html';

let cartId = null;
let cartData = null;

// ─── API Helpers ───

async function api(path, options = {}) {
  const url = `${MEDUSA_BACKEND_URL}/store${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || `API error: ${res.status}`);
  }
  return res.json();
}

// ─── Products ───

async function loadProducts() {
  const grid = document.getElementById('products-grid');
  try {
    const { products } = await api('/products');
    if (!products || products.length === 0) {
      grid.innerHTML = '<p class="loading">No products found. The store may still be seeding.</p>';
      return;
    }

    grid.innerHTML = products.map(p => {
      const minPrice = Math.min(...p.variants.map(v =>
        v.prices?.find(pr => pr.currency_code === 'usd')?.amount || 0
      ));
      const priceStr = `$${(minPrice / 100).toFixed(2)}`;

      const variantOptions = p.variants.map(v =>
        `<option value="${v.id}">${v.title} - $${((v.prices?.find(pr => pr.currency_code === 'usd')?.amount || 0) / 100).toFixed(2)}</option>`
      ).join('');

      return `
        <div class="product-card">
          <h3>${p.title}</h3>
          <p class="description">${p.description || ''}</p>
          <p class="price">From ${priceStr}</p>
          <select class="variant-select" id="variant-${p.id}">
            ${variantOptions}
          </select>
          <button class="btn btn-primary btn-sm" onclick="addToCart('${p.id}')">Add to Cart</button>
        </div>
      `;
    }).join('');
  } catch (err) {
    grid.innerHTML = `<div class="error">Failed to load products: ${err.message}<br>Backend URL: ${MEDUSA_BACKEND_URL}</div>`;
  }
}

// ─── Cart ───

async function ensureCart() {
  if (!cartId) {
    // Fetch regions first — Medusa requires a valid region_id to create a cart
    const { regions } = await api('/regions');
    if (!regions || regions.length === 0) {
      throw new Error('No regions configured in this store.');
    }
    const { cart } = await api('/carts', {
      method: 'POST',
      body: JSON.stringify({ region_id: regions[0].id }),
    });
    cartId = cart.id;
    cartData = cart;
  }
  return cartId;
}

async function addToCart(productId) {
  try {
    await ensureCart();
    const variantId = document.getElementById(`variant-${productId}`).value;

    const { cart } = await api(`/carts/${cartId}/line-items`, {
      method: 'POST',
      body: JSON.stringify({ variant_id: variantId, quantity: 1 }),
    });
    cartData = cart;
    updateCartCount();
    alert('Added to cart!');
  } catch (err) {
    alert(`Failed to add to cart: ${err.message}`);
  }
}

function updateCartCount() {
  const count = cartData?.items?.reduce((sum, i) => sum + i.quantity, 0) || 0;
  document.getElementById('cart-count').textContent = count;
}

function showCart() {
  hideAll();
  document.getElementById('cart-section').classList.remove('hidden');

  if (!cartData || !cartData.items || cartData.items.length === 0) {
    document.getElementById('cart-items').innerHTML = '<p class="loading">Your cart is empty.</p>';
    document.getElementById('cart-total').textContent = '';
    return;
  }

  document.getElementById('cart-items').innerHTML = cartData.items.map(item => `
    <div class="cart-item">
      <div>
        <strong>${item.title}</strong> — ${item.description || item.variant?.title || ''}
        <br><small>Qty: ${item.quantity}</small>
      </div>
      <div class="price">$${(item.unit_price * item.quantity / 100).toFixed(2)}</div>
    </div>
  `).join('');

  const total = cartData.total || cartData.subtotal || 0;
  document.getElementById('cart-total').textContent = `Total: $${(total / 100).toFixed(2)}`;
}

function showProducts() {
  hideAll();
  document.getElementById('products-section').classList.remove('hidden');
}

// ─── Checkout ───

async function startCheckout() {
  if (!cartData || !cartData.items || cartData.items.length === 0) {
    alert('Cart is empty!');
    return;
  }
  hideAll();
  document.getElementById('checkout-section').classList.remove('hidden');
}

async function completeCheckout(event) {
  event.preventDefault();
  const btn = document.getElementById('complete-btn');
  btn.disabled = true;
  btn.textContent = 'Processing...';

  try {
    const shippingAddress = {
      first_name: document.getElementById('first_name').value,
      last_name: document.getElementById('last_name').value,
      address_1: document.getElementById('address_1').value,
      city: document.getElementById('city').value,
      country_code: document.getElementById('country_code').value,
      postal_code: document.getElementById('postal_code').value,
      phone: document.getElementById('phone').value,
    };

    // Step 1: Update cart with customer info + shipping address
    await api(`/carts/${cartId}`, {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('email').value,
        shipping_address: shippingAddress,
        billing_address: shippingAddress,
      }),
    });

    // Step 2: Add shipping method
    try {
      const { shipping_options } = await api(`/shipping-options/${cartId}`);
      if (shipping_options.length > 0) {
        await api(`/carts/${cartId}/shipping-methods`, {
          method: 'POST',
          body: JSON.stringify({ option_id: shipping_options[0].id }),
        });
      }
    } catch (e) {
      console.warn('Shipping method issue:', e.message);
    }

    // Step 3: Initialize payment sessions
    await api(`/carts/${cartId}/payment-sessions`, { method: 'POST' });

    // Step 4: Select manual payment
    await api(`/carts/${cartId}/payment-session`, {
      method: 'POST',
      body: JSON.stringify({ provider_id: 'manual' }),
    });

    // Step 5: Complete the order
    const { type, data } = await api(`/carts/${cartId}/complete`, { method: 'POST' });

    if (type === 'order') {
      showConfirmation(data);
    } else {
      throw new Error('Order was not completed. Cart may require additional info.');
    }
  } catch (err) {
    alert(`Checkout failed: ${err.message}`);
    btn.disabled = false;
    btn.textContent = 'Complete Order (Manual Payment)';
  }
}

function showConfirmation(order) {
  hideAll();
  document.getElementById('confirmation-section').classList.remove('hidden');

  const orderId = order.display_id || order.id;
  document.getElementById('order-details').innerHTML = `
    Order <strong>#${orderId}</strong> has been created.<br>
    Total: <strong>$${((order.total || 0) / 100).toFixed(2)}</strong><br>
    Items: ${order.items?.length || 0} item(s)
  `;

  document.getElementById('admin-link').href = ADMIN_URL;
  document.getElementById('admin-link').textContent = ADMIN_URL;
}

function resetStore() {
  cartId = null;
  cartData = null;
  updateCartCount();
  showProducts();
  loadProducts();
}

// ─── Navigation ───

function hideAll() {
  ['products-section', 'cart-section', 'checkout-section', 'confirmation-section']
    .forEach(id => document.getElementById(id).classList.add('hidden'));
}

// ─── Init ───
document.addEventListener('DOMContentLoaded', () => {
  showProducts();
  loadProducts();
});
