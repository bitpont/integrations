'use client';

import { createElement, useEffect, useRef } from 'react';
import { mountGasReview, mountUsdcReview } from './source-panel.mjs';

function FundingPanel({ mode, accountId, network, asset, amount, expiresAt, read }) {
  const root = useRef(null);
  useEffect(() => {
    const mount = mode === 'gas' ? mountGasReview : mountUsdcReview;
    const terms = { accountId, network, asset, amount, expiresAt };
    const panel = mount(root.current, terms, signal => read(terms, signal));
    return panel.destroy;
  }, [mode, accountId, network, asset, amount, expiresAt, read]);

  return createElement('div', { ref: root });
}

// Use a different sourceRevision when the selected asset, network or input
// changes. An account or order change removes the old panel during the commit.
export function BitpontFundingReview({ enabled, mode, order, sourceRevision, read } = {}) {
  if (enabled !== true || (mode !== 'usdc' && mode !== 'gas') || !order || typeof read !== 'function') {
    return null;
  }

  const { accountId, network, asset, amount, expiresAt } = order;
  if (typeof accountId !== 'string' || typeof network !== 'string' || typeof asset !== 'string' ||
      typeof amount !== 'string' || !Number.isSafeInteger(expiresAt) ||
      (typeof sourceRevision !== 'string' && !Number.isSafeInteger(sourceRevision))) return null;

  const key = JSON.stringify([mode, accountId, network, asset, amount, expiresAt, sourceRevision]);
  return createElement(FundingPanel, { key, mode, accountId, network, asset, amount, expiresAt, read });
}
