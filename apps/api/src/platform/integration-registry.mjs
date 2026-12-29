const adapters = new Map();

export function registerAdapter(name, adapter) {
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) {
    throw new TypeError('Invalid adapter name.');
  }

  if (!adapter || typeof adapter !== 'object') {
    throw new TypeError('Adapter object required.');
  }

  if (adapters.has(name)) {
    throw new Error(`Adapter already registered: ${name}`);
  }

  adapters.set(name, adapter);
}

export function getAdapter(name) {
  return adapters.get(name) ?? null;
}

export function listAdapters() {
  return [...adapters.keys()];
}
